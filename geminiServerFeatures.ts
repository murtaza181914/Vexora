import http from 'node:http';
import {
  Behavior,
  type FunctionDeclaration,
  GoogleGenAI,
  InteractionStatus,
  type LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import express, { type Express, type Request, type Response } from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseReadableGeminiError } from './src/utils/vexoraLogic.ts';
import { validateSafeUploadFile } from './src/utils/securityPolicy.ts';

let sharedAi: GoogleGenAI | null = null;
let sharedBetaAi: GoogleGenAI | null = null;

export function getDefaultAi(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.');
  }
  if (!sharedAi) {
    sharedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAi;
}

export function getBetaAi(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.');
  }
  if (!sharedBetaAi) {
    sharedBetaAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedBetaAi;
}

// Safe recursive-descent arithmetic evaluator (no eval/Function)
export function safeEvaluateMath(expr: string): number {
  const sanitized = expr.replace(/\s+/g, '');
  let pos = 0;

  function peek(): string {
    return sanitized[pos] || '';
  }

  function consume(expected?: string): string {
    const ch = sanitized[pos] || '';
    if (expected && ch !== expected) {
      throw new Error(`Expected '${expected}' near position ${pos}`);
    }
    pos++;
    return ch;
  }

  function parseExpression(): number {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const rhs = parsePower();
      if (op === '*') val *= rhs;
      else if (op === '/') {
        if (rhs === 0) throw new Error('Division by zero');
        val /= rhs;
      } else {
        val %= rhs;
      }
    }
    return val;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek() === '^') {
      consume('^');
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === '-') {
      consume('-');
      return -parseUnary();
    }
    if (peek() === '+') {
      consume('+');
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (peek() === '(') {
      consume('(');
      const val = parseExpression();
      consume(')');
      return val;
    }

    const numMatch = /^[0-9]+(\.[0-9]+)?/.exec(sanitized.slice(pos));
    if (numMatch) {
      pos += numMatch[0].length;
      return Number(numMatch[0]);
    }

    const idMatch = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(sanitized.slice(pos));
    if (idMatch) {
      const name = idMatch[0].toLowerCase();
      pos += idMatch[0].length;
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      if (peek() === '(') {
        consume('(');
        const args: number[] = [parseExpression()];
        while (peek() === ',') {
          consume(',');
          args.push(parseExpression());
        }
        consume(')');
        switch (name) {
          case 'sqrt':
            return Math.sqrt(args[0]);
          case 'abs':
            return Math.abs(args[0]);
          case 'sin':
            return Math.sin(args[0]);
          case 'cos':
            return Math.cos(args[0]);
          case 'tan':
            return Math.tan(args[0]);
          case 'log':
            return Math.log(args[0]);
          case 'log10':
            return Math.log10(args[0]);
          case 'exp':
            return Math.exp(args[0]);
          case 'round':
            return Math.round(args[0]);
          case 'floor':
            return Math.floor(args[0]);
          case 'ceil':
            return Math.ceil(args[0]);
          case 'pow':
            return Math.pow(args[0], args[1] ?? 1);
          case 'min':
            return Math.min(...args);
          case 'max':
            return Math.max(...args);
          default:
            throw new Error(`Unsupported math function: ${name}`);
        }
      }
      throw new Error(`Unknown identifier: ${name}`);
    }

    throw new Error(`Unexpected token near '${sanitized.slice(pos, pos + 8)}'`);
  }

  const result = parseExpression();
  if (pos < sanitized.length) {
    throw new Error(`Unexpected trailing expression '${sanitized.slice(pos)}'`);
  }
  if (!Number.isFinite(result)) {
    throw new Error('Expression did not produce a finite number');
  }
  return result;
}

const LENGTH_TO_METERS: Record<string, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  in: 0.0254,
  ft: 0.3048,
  yd: 0.9144,
  mi: 1609.344,
};

const MASS_TO_GRAMS: Record<string, number> = {
  mg: 0.001,
  g: 1,
  kg: 1000,
  oz: 28.349523125,
  lb: 453.59237,
};

const DATA_TO_BYTES: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 ** 2,
  gb: 1024 ** 3,
  tb: 1024 ** 4,
};

export function convertUnitValue(value: number, fromUnitRaw: string, toUnitRaw: string) {
  const from = fromUnitRaw.trim().toLowerCase();
  const to = toUnitRaw.trim().toLowerCase();

  // Temperature
  const tempUnits = new Set(['c', 'celsius', 'f', 'fahrenheit', 'k', 'kelvin']);
  if (tempUnits.has(from) && tempUnits.has(to)) {
    const norm = (u: string) => u[0];
    const f = norm(from);
    const t = norm(to);
    const celsius = f === 'c' ? value : f === 'f' ? ((value - 32) * 5) / 9 : value - 273.15;
    const out = t === 'c' ? celsius : t === 'f' ? (celsius * 9) / 5 + 32 : celsius + 273.15;
    return { value: Number(out.toFixed(6)), unit: toUnitRaw };
  }

  if (from in LENGTH_TO_METERS && to in LENGTH_TO_METERS) {
    const meters = value * LENGTH_TO_METERS[from];
    return { value: Number((meters / LENGTH_TO_METERS[to]).toFixed(6)), unit: toUnitRaw };
  }
  if (from in MASS_TO_GRAMS && to in MASS_TO_GRAMS) {
    const grams = value * MASS_TO_GRAMS[from];
    return { value: Number((grams / MASS_TO_GRAMS[to]).toFixed(6)), unit: toUnitRaw };
  }
  if (from in DATA_TO_BYTES && to in DATA_TO_BYTES) {
    const bytes = value * DATA_TO_BYTES[from];
    return { value: Number((bytes / DATA_TO_BYTES[to]).toFixed(6)), unit: toUnitRaw };
  }
  throw new Error(`Unsupported unit conversion from '${fromUnitRaw}' to '${toUnitRaw}'.`);
}

export const LIVE_UTILITY_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'calculate_math',
    description:
      'Evaluate a precise mathematical expression supporting +, -, *, /, ^, parentheses, pi, e, sqrt, sin, cos, tan, log, exp, pow, min, max.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        expression: {
          type: Type.STRING,
          description: 'Arithmetic or scientific math expression, e.g. "12500 * pow(1 + 0.075, 8)"',
        },
      },
      required: ['expression'],
    },
  },
  {
    name: 'convert_units',
    description: 'Convert values accurately between length (mm, cm, m, km, in, ft, yd, mi), mass (mg, g, kg, oz, lb), temperature (C, F, K), and digital data (B, KB, MB, GB, TB).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        value: { type: Type.NUMBER, description: 'Numeric value to convert' },
        fromUnit: { type: Type.STRING, description: 'Source unit, e.g. km, lb, C, GB' },
        toUnit: { type: Type.STRING, description: 'Target unit, e.g. mi, kg, F, MB' },
      },
      required: ['value', 'fromUnit', 'toUnit'],
    },
  },
  {
    name: 'calculate_date_offset',
    description: 'Add or subtract days from a base ISO date (defaults to today UTC) and return the resulting calendar date and weekday.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        baseDateIso: {
          type: Type.STRING,
          description: 'Optional ISO date string (YYYY-MM-DD). Omit or pass "today" for current UTC date.',
        },
        offsetDays: {
          type: Type.NUMBER,
          description: 'Number of days to add (positive) or subtract (negative).',
        },
      },
      required: ['offsetDays'],
    },
  },
  {
    name: 'compute_dataset_stats',
    description: 'Compute exact count, sum, mean, median, min, max, and standard deviation for a numeric dataset.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        numbers: {
          type: Type.ARRAY,
          items: { type: Type.NUMBER },
          description: 'Array of numeric values to analyze.',
        },
      },
      required: ['numbers'],
    },
  },
];

export function executeLiveUtilityFunction(
  name: string,
  args: Record<string, unknown>
): { ok: boolean; data: Record<string, unknown>; summary: string } {
  try {
    if (name === 'calculate_math') {
      const expr = String(args.expression || '');
      const result = safeEvaluateMath(expr);
      return {
        ok: true,
        data: { expression: expr, result },
        summary: `${expr} = ${result}`,
      };
    }

    if (name === 'convert_units') {
      const value = Number(args.value);
      const fromUnit = String(args.fromUnit || '');
      const toUnit = String(args.toUnit || '');
      if (!Number.isFinite(value)) throw new Error('Invalid numeric value');
      const converted = convertUnitValue(value, fromUnit, toUnit);
      return {
        ok: true,
        data: { input: value, fromUnit, ...converted },
        summary: `${value} ${fromUnit} = ${converted.value} ${converted.unit}`,
      };
    }

    if (name === 'calculate_date_offset') {
      const rawBase = String(args.baseDateIso || '').trim();
      const offsetDays = Number(args.offsetDays || 0);
      const baseDate =
        !rawBase || rawBase.toLowerCase() === 'today' ? new Date() : new Date(rawBase);
      if (Number.isNaN(baseDate.getTime())) throw new Error('Invalid base date');
      const target = new Date(baseDate.getTime() + offsetDays * 86400000);
      const isoDate = target.toISOString().slice(0, 10);
      const weekday = target.toLocaleDateString('en-US', {
        weekday: 'long',
        timeZone: 'UTC',
      });
      return {
        ok: true,
        data: {
          baseDate: baseDate.toISOString().slice(0, 10),
          offsetDays,
          resultDate: isoDate,
          weekday,
        },
        summary: `${isoDate} (${weekday})`,
      };
    }

    if (name === 'compute_dataset_stats') {
      const nums = Array.isArray(args.numbers)
        ? args.numbers.map(Number).filter((n) => Number.isFinite(n))
        : [];
      if (nums.length === 0) throw new Error('Provide at least one valid number');
      const sorted = [...nums].sort((a, b) => a - b);
      const sum = nums.reduce((acc, v) => acc + v, 0);
      const mean = sum / nums.length;
      const mid = Math.floor(sorted.length / 2);
      const median =
        sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      const variance =
        nums.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / nums.length;
      const stdDev = Math.sqrt(variance);
      const result = {
        count: nums.length,
        sum: Number(sum.toFixed(6)),
        mean: Number(mean.toFixed(6)),
        median: Number(median.toFixed(6)),
        min: sorted[0],
        max: sorted[sorted.length - 1],
        stdDev: Number(stdDev.toFixed(6)),
      };
      return {
        ok: true,
        data: result,
        summary: `n=${result.count}, mean=${result.mean}, median=${result.median}`,
      };
    }

    return {
      ok: false,
      data: { error: `Unknown utility tool '${name}'` },
      summary: `Unknown tool: ${name}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Tool execution error';
    return {
      ok: false,
      data: { error: msg },
      summary: `Error: ${msg}`,
    };
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function registerGeminiFreeRoutes(app: Express): void {
  // 1. Dynamic Preset Voice List from Gemini Live API (v1beta)
  app.get('/api/gemini/voices', async (req: Request, res: Response) => {
    const search = String(req.query.search || '').trim();
    const gender = String(req.query.gender || '').trim();
    const languageCode = String(req.query.language_code || '').trim();
    try {
      const liveAi = getBetaAi();
      const result = await liveAi.voices.list({
        type: ['prebuilt'],
        page_size: 100,
        ...(search ? { search } : {}),
        ...(gender ? { gender: [gender] } : {}),
        ...(languageCode ? { language_code: [languageCode] } : {}),
      });
      res.json({
        voices: result.voices || [],
        nextPageToken: result.next_page_token || null,
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. Expressive TTS & Dual-Speaker Podcast Studio (gemini-3.8-flash-tts & gemini-3.8-flash-lite-tts)
  app.post('/api/gemini/tts-studio', async (req: Request, res: Response) => {
    const {
      mode = 'voice-design',
      text = '',
      voiceName = 'Kore',
      stylePrompt = 'Warm, articulate, engaging narrator',
      speakerA = { name: 'Alex', voice: 'Puck', style: 'Enthusiastic, bright podcast host' },
      speakerB = { name: 'Sam', voice: 'Kore', style: 'Curious, analytical co-host' },
      dialogueTurns = [],
    } = req.body as {
      mode?: 'standard' | 'voice-design' | 'dual-speaker';
      text?: string;
      voiceName?: string;
      stylePrompt?: string;
      speakerA?: { name: string; voice: string; style: string };
      speakerB?: { name: string; voice: string; style: string };
      dialogueTurns?: Array<{ speaker: 'A' | 'B'; text: string }>;
    };

    const allowedVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
    const safeVoice = allowedVoices.includes(voiceName) ? voiceName : 'Kore';

    try {
      const ttsAi = getBetaAi();

      if (mode === 'dual-speaker') {
        const cleanTurns = (Array.isArray(dialogueTurns) ? dialogueTurns : [])
          .filter((t) => t && typeof t.text === 'string' && t.text.trim())
          .slice(0, 12);

        if (cleanTurns.length === 0) {
          res.status(400).json({ error: 'Provide at least one dialogue line for dual-speaker audio.' });
          return;
        }

        const nameA = (speakerA.name || 'Alex').trim().slice(0, 32);
        const nameB = (speakerB.name || 'Sam').trim().slice(0, 32);
        const voiceA = allowedVoices.includes(speakerA.voice) ? speakerA.voice : 'Puck';
        const voiceB = allowedVoices.includes(speakerB.voice) ? speakerB.voice : 'Kore';

        const parts = cleanTurns.map((turn) => {
          const isA = turn.speaker === 'A';
          const spkName = isA ? nameA : nameB;
          const spkStyle = (isA ? speakerA.style : speakerB.style) || 'Natural conversational tone';
          return {
            text: `${spkName}: ${turn.text.trim().slice(0, 600)}`,
            speechMetadata: {
              speaker: spkName,
              style: spkStyle.slice(0, 200),
            },
          };
        });

        const response = await ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-tts',
          contents: [{ role: 'user', parts }],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              multiSpeakerVoiceConfig: {
                speakerVoiceConfigs: [
                  {
                    speaker: nameA,
                    voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceA } },
                  },
                  {
                    speaker: nameB,
                    voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceB } },
                  },
                ],
              },
            },
          },
        });

        const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (!base64Audio) {
          res.status(502).json({ error: 'Gemini TTS returned no audio data.' });
          return;
        }
        res.json({
          audioBase64: base64Audio,
          mimeType: 'audio/wav',
          model: 'gemini-3.8-flash-tts',
        });
        return;
      }

      const cleanText = String(text || '').trim().slice(0, 2400);
      if (!cleanText) {
        res.status(400).json({ error: 'Text script is required.' });
        return;
      }

      const model = mode === 'standard' ? 'gemini-3.8-flash-lite-tts' : 'gemini-3.8-flash-tts';
      const response = await ttsAi.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style: stylePrompt.trim().slice(0, 240) || 'Natural expressive voice',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'Gemini TTS returned no audio data.' });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
        model,
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Audio Transcription Endpoint (gemini-3.5-transcribe)
  app.post('/api/gemini/transcribe', async (req: Request, res: Response) => {
    const { audioBase64 = '', mimeType = 'audio/webm', instruction = 'Transcribe this audio accurately with punctuation.' } =
      req.body as {
        audioBase64?: string;
        mimeType?: string;
        instruction?: string;
      };

    if (!audioBase64.trim()) {
      res.status(400).json({ error: 'Audio data is required for transcription.' });
      return;
    }

    const audioPart = {
      inlineData: {
        mimeType: mimeType || 'audio/webm',
        data: audioBase64.trim(),
      },
    };

    try {
      const ai = getDefaultAi();
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [audioPart, { text: instruction.trim() || 'Transcribe this audio.' }],
        },
      });
      res.json({
        transcript: response.text || '',
        model: 'gemini-3.5-transcribe',
      });
    } catch (err) {
      // Fallback to v1beta if v1 endpoint returns 404 for transcribe
      const formatted = parseReadableGeminiError(err);
      if (formatted.status === 404) {
        try {
          const betaAi = getBetaAi();
          const betaResp = await betaAi.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [audioPart, { text: instruction.trim() || 'Transcribe this audio.' }],
            },
          });
          res.json({
            transcript: betaResp.text || '',
            model: 'gemini-3.5-transcribe',
          });
          return;
        } catch (betaErr) {
          const betaFormatted = parseReadableGeminiError(betaErr);
          res.status(betaFormatted.status).json({ error: betaFormatted.message });
          return;
        }
      }
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Calibrated Decisions API (gemini-decision-1, v1beta, zero output tokens)
  app.post('/api/gemini/decisions', async (req: Request, res: Response) => {
    const {
      inputText = '',
      attachment,
      questions,
    } = req.body as {
      inputText?: string;
      attachment?: { dataBase64?: string; fileUri?: string; mimeType: string };
      questions?: Record<
        string,
        {
          type: 'noul' | 'choice' | 'score';
          instructions: string;
          criteria?: unknown;
        }
      >;
    };

    if (!inputText.trim() && !attachment?.dataBase64 && !attachment?.fileUri) {
      res.status(400).json({ error: 'Provide input text or an image/video/PDF/audio file for decision analysis.' });
      return;
    }

    if (!questions || typeof questions !== 'object' || Object.keys(questions).length === 0) {
      res.status(400).json({ error: 'At least one decision question is required.' });
      return;
    }

    const inputBlocks: Array<Record<string, unknown>> = [];
    if (inputText.trim()) {
      inputBlocks.push({
        type: 'text',
        text: inputText.trim() + (attachment?.dataBase64 || attachment?.fileUri ? '\n' : ''),
      });
    }
    if (attachment?.mimeType && (attachment.dataBase64 || attachment.fileUri)) {
      const baseBlock = attachment.fileUri
        ? { uri: attachment.fileUri, mime_type: attachment.mimeType }
        : { data: attachment.dataBase64, mime_type: attachment.mimeType };

      if (attachment.mimeType === 'application/pdf') {
        inputBlocks.push({ type: 'document', ...baseBlock });
      } else if (attachment.mimeType.startsWith('image/')) {
        inputBlocks.push({ type: 'image', ...baseBlock, resolution: 'medium' });
      } else if (attachment.mimeType.startsWith('video/')) {
        inputBlocks.push({ type: 'video', ...baseBlock, resolution: 'low' });
      } else if (attachment.mimeType.startsWith('audio/')) {
        inputBlocks.push({ type: 'audio', ...baseBlock });
      }
    }

    try {
      const decisionsAi = getBetaAi();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-1',
        input: inputBlocks as never,
        questions: questions as never,
      });

      if (!result.answers) {
        res.status(400).json({
          error: 'Decision evaluation returned no answers (input may have been blocked by safety filters).',
          promptFeedback: result.prompt_feedback,
        });
        return;
      }

      res.json({
        model: 'gemini-decision-1',
        answers: result.answers,
        usage: result.usage,
        promptFeedback: result.prompt_feedback,
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5. Stateful Interactions API Endpoint (ai.interactions.create with previous_interaction_id + tools + JSON schema)
  app.post('/api/gemini/interactions', async (req: Request, res: Response) => {
    const {
      input = '',
      model = 'gemini-4-hydrogen',
      thinkingLevel = 'medium',
      previousInteractionId,
      systemInstruction = '',
      useGoogleSearch = false,
      useUrlContext = false,
      responseFormatJson,
    } = req.body as {
      input?: string;
      model?: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
      thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
      previousInteractionId?: string;
      systemInstruction?: string;
      useGoogleSearch?: boolean;
      useUrlContext?: boolean;
      responseFormatJson?: Record<string, unknown> | null;
    };

    if (!input.trim()) {
      res.status(400).json({ error: 'Input prompt is required.' });
      return;
    }

    const safeModel = model === 'gemini-3.5-flash-lite' ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen';
    const validLevel =
      safeModel === 'gemini-3.5-flash-lite'
        ? 'minimal'
        : ['low', 'medium', 'high', 'xhigh'].includes(thinkingLevel)
          ? thinkingLevel
          : 'medium';

    const tools: Array<Record<string, unknown>> = [];
    if (useGoogleSearch) tools.push({ type: 'google_search' });
    if (useUrlContext) tools.push({ type: 'url_context' });

    try {
      const ai = getDefaultAi();
      const interactionRaw = await ai.interactions.create({
        model: safeModel,
        input: input.trim(),
        ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
        ...(systemInstruction.trim() ? { system_instruction: systemInstruction.trim() } : {}),
        ...(tools.length > 0 ? { tools: tools as never } : {}),
        ...(responseFormatJson ? { response_format: responseFormatJson as never } : {}),
        generation_config: {
          thinking_level: validLevel as never,
        },
      });

      const interaction = interactionRaw as unknown as {
        id: string;
        status?: string;
        outputs?: Array<{
          type: string;
          text?: string;
          summary?: Array<{ text?: string }>;
        }>;
        usage?: unknown;
      };

      const outputs = Array.isArray(interaction.outputs) ? interaction.outputs : [];
      const stepsSummary = outputs.map((out, idx) => ({
        index: idx,
        type: out.type,
        text: typeof out.text === 'string' ? out.text : undefined,
        summary: Array.isArray(out.summary)
          ? out.summary
              .map((s) => (typeof s === 'object' && s && 'text' in s ? String(s.text || '') : ''))
              .join('')
          : undefined,
      }));

      // Extract combined output text cleanly
      const textParts = outputs
        .filter((o) => o.type === 'text' && typeof o.text === 'string')
        .map((o) => String(o.text || ''));

      res.json({
        id: interaction.id,
        status: interaction.status,
        model: safeModel,
        thinkingLevel: validLevel,
        outputText: textParts.join('\n\n') || '',
        outputs: stepsSummary,
        usage: interaction.usage,
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. Multimodal Embeddings & Cosine Similarity Ranking (gemini-embedding-2)
  app.post('/api/gemini/embed', async (req: Request, res: Response) => {
    const {
      queryText = '',
      candidates = [],
      mediaAttachment,
    } = req.body as {
      queryText?: string;
      candidates?: string[];
      mediaAttachment?: { dataBase64?: string; fileUri?: string; mimeType: string; name: string };
    };

    const cleanCandidates = (Array.isArray(candidates) ? candidates : [])
      .map((c) => String(c).trim())
      .filter(Boolean)
      .slice(0, 12);

    if (!queryText.trim() && !mediaAttachment?.dataBase64 && !mediaAttachment?.fileUri) {
      res.status(400).json({ error: 'Provide a query text or attach an image, audio, or video file to embed.' });
      return;
    }

    try {
      const ai = getDefaultAi();
      const queryContents: Array<
        | string
        | { inlineData: { data: string; mimeType: string } }
        | { fileData: { fileUri: string; mimeType: string } }
      > = [];
      if (queryText.trim()) queryContents.push(queryText.trim());
      if (mediaAttachment?.fileUri && mediaAttachment?.mimeType) {
        queryContents.push({
          fileData: {
            fileUri: mediaAttachment.fileUri,
            mimeType: mediaAttachment.mimeType,
          },
        });
      } else if (mediaAttachment?.dataBase64 && mediaAttachment?.mimeType) {
        queryContents.push({
          inlineData: {
            data: mediaAttachment.dataBase64,
            mimeType: mediaAttachment.mimeType,
          },
        });
      }

      const queryEmbedRes = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: queryContents,
      });
      const queryVector = queryEmbedRes.embeddings?.[0]?.values || [];
      if (queryVector.length === 0) {
        res.status(502).json({ error: 'Embedding model returned empty vector.' });
        return;
      }

      const ranked: Array<{ text: string; similarity: number; preview: number[] }> = [];
      if (cleanCandidates.length > 0) {
        const candRes = await Promise.all(
          cleanCandidates.map((cand) =>
            ai.models.embedContent({
              model: 'gemini-embedding-2',
              contents: cand,
            })
          )
        );

        candRes.forEach((cr, idx) => {
          const vec = cr.embeddings?.[0]?.values || [];
          ranked.push({
            text: cleanCandidates[idx],
            similarity: Number(cosineSimilarity(queryVector, vec).toFixed(4)),
            preview: vec.slice(0, 8).map((n) => Number(n.toFixed(4))),
          });
        });

        ranked.sort((a, b) => b.similarity - a.similarity);
      }

      res.json({
        model: 'gemini-embedding-2',
        dimensions: queryVector.length,
        queryPreview: queryVector.slice(0, 12).map((n) => Number(n.toFixed(4))),
        rankedCandidates: ranked,
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 7. Binary Video & Large File Upload via Gemini Files API
  app.post(
    '/api/media/upload',
    express.raw({ type: '*/*', limit: '26mb' }),
    async (req: Request, res: Response) => {
      const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : null;
      if (!bodyBuffer || bodyBuffer.length === 0) {
        res.status(400).json({ error: 'Empty file upload received.' });
        return;
      }

      if (bodyBuffer.length > 25 * 1024 * 1024) {
        res.status(413).json({
          error: 'File exceeds the 25 MB free-tier upload limit. Please trim or compress the clip.',
        });
        return;
      }

      const rawName = String(req.headers['x-file-name'] || 'upload-media');
      let displayName = rawName;
      try {
        displayName = decodeURIComponent(rawName);
      } catch {
        displayName = rawName;
      }
      const mimeType =
        String(req.headers['x-mime-type'] || req.headers['content-type'] || 'application/octet-stream')
          .split(';')[0]
          .trim() || 'application/octet-stream';

      const safetyCheck = validateSafeUploadFile(
        displayName,
        mimeType,
        bodyBuffer.subarray(0, 8)
      );
      if (!safetyCheck.safe) {
        res.status(415).json({ error: safetyCheck.reason || 'Unsupported executable file.' });
        return;
      }

      try {
        const ai = getDefaultAi();
        const blob = new Blob(
          [
            new Uint8Array(
              bodyBuffer.buffer,
              bodyBuffer.byteOffset,
              bodyBuffer.byteLength
            ) as BlobPart,
          ],
          { type: mimeType }
        );
        let uploaded = await ai.files.upload({
          file: blob,
          config: {
            mimeType,
            displayName: displayName.slice(0, 120),
          },
        });

        // Poll until video/media file transitions from PROCESSING -> ACTIVE
        for (let attempt = 0; attempt < 40; attempt++) {
          if (uploaded.state === 'ACTIVE' || !uploaded.name) break;
          if (uploaded.state === 'FAILED') {
            res.status(422).json({
              error: `Gemini could not process "${displayName}". Check the file format and try again.`,
            });
            return;
          }
          await new Promise((r) => setTimeout(r, 1200));
          uploaded = await ai.files.get({ name: uploaded.name });
        }

        if (uploaded.state === 'PROCESSING') {
          res.status(504).json({
            error: `Video "${displayName}" is still processing. Please try a shorter clip under 25 MB or retry in a moment.`,
          });
          return;
        }

        if (!uploaded.uri) {
          res.status(502).json({ error: 'File upload succeeded without a valid Gemini file URI.' });
          return;
        }

        res.json({
          fileUri: uploaded.uri,
          mimeType: uploaded.mimeType || mimeType,
          fileName: uploaded.name || displayName,
        });
      } catch (err) {
        const formatted = parseReadableGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    },
    (err: unknown, _req: Request, res: Response, next: (e?: unknown) => void) => {
      if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.too.large') {
        res.status(413).json({
          error: 'Video file exceeds the 25 MB free-tier upload limit. Please select a smaller clip.',
        });
        return;
      }
      next(err);
    }
  );

  // 6b. Structured Meeting Notes, Action Items & Transcript Translation (gemini-4-hydrogen)
  app.post('/api/gemini/meeting-notes', async (req: Request, res: Response) => {
    const {
      transcript = '',
      targetLanguage = '',
      mode = 'notes',
    } = req.body as {
      transcript?: string;
      targetLanguage?: string;
      mode?: 'notes' | 'translate';
    };

    const cleanTranscript = String(transcript || '').trim().slice(0, 40000);
    if (!cleanTranscript) {
      res.status(400).json({ error: 'Provide a transcript before generating notes or translations.' });
      return;
    }

    try {
      const ai = getDefaultAi();

      if (mode === 'translate') {
        const lang = String(targetLanguage || 'English').trim() || 'English';
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Translate the following spoken transcript cleanly and naturally into ${lang}, preserving speaker labels and timestamps if present:\n\n${cleanTranscript}`,
        });
        res.json({
          translatedText: (response.text || '').trim(),
          targetLanguage: lang,
          model: 'gemini-4-hydrogen',
        });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analyze this conversation or meeting transcript and extract a concise summary, key decisions, concrete action items (with owners if mentioned), main topics${targetLanguage ? `, plus a natural translation of the executive summary in ${targetLanguage}` : ''}:\n\n${cleanTranscript}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: 'Concise 2-4 sentence executive summary of the conversation.',
              },
              keyDecisions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Decisions agreed upon or key conclusions reached.',
              },
              actionItems: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Follow-up tasks or next steps mentioned.',
              },
              topics: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Short topic headings discussed.',
              },
            },
          },
        },
      });

      const rawJson = (response.text || '{}').trim();
      let parsed: {
        summary?: string;
        keyDecisions?: string[];
        actionItems?: string[];
        topics?: string[];
      } = {};
      try {
        parsed = JSON.parse(rawJson) as typeof parsed;
      } catch {
        parsed = { summary: rawJson, keyDecisions: [], actionItems: [], topics: [] };
      }

      res.json({
        summary: parsed.summary || '',
        keyDecisions: Array.isArray(parsed.keyDecisions) ? parsed.keyDecisions : [],
        actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
        topics: Array.isArray(parsed.topics) ? parsed.topics : [],
        model: 'gemini-4-hydrogen',
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });
}

// 7. WebSocket Bridge for Gemini Live API (gemini-4-live, gemini-4-live-translate, gemini-3.5-transcribe-live)
export function attachLiveWebSocketServer(httpServer: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqPath = (req.url || '').split('?')[0];
    if (reqPath !== '/ws/live') {
      return;
    }
    wss.handleUpgrade(req, socket, head, (wsClient) => {
      wss.emit('connection', wsClient, req);
    });
  });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const url = new URL(req.url || '/ws/live', 'http://localhost');
    const mode = url.searchParams.get('mode') || 'chat';
    const voiceName = url.searchParams.get('voice') || 'Zephyr';
    const thinkingParam = (url.searchParams.get('thinking') || 'MINIMAL').toUpperCase();
    const targetLang = url.searchParams.get('targetLang') || 'es';
    const glossary = (url.searchParams.get('glossary') || '').trim().slice(0, 300);
    const languageCodesParam = (url.searchParams.get('languageCodes') || '').trim();
    const languageCodes = languageCodesParam
      ? languageCodesParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 4)
      : [];
    const proactiveVideo = url.searchParams.get('proactiveVideo') === 'true';
    const customInstruction =
      url.searchParams.get('systemInstruction') ||
      'You are VEXORA Live, a crisp, futuristic, helpful real-time voice & vision assistant.';

    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      const liveAi = getBetaAi();

      if (mode === 'translate') {
        session = await liveAi.live.connect({
          model: 'gemini-4-live-translate',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            translationConfig: {
              targetLanguageCode: targetLang,
              echoTargetLanguage: false,
            },
            ...(glossary
              ? {
                  systemInstruction: `Translation glossary / domain guidance: ${glossary}`,
                }
              : {}),
            ...(voiceName && voiceName !== 'mirror'
              ? {
                  speechConfig: {
                    voiceConfig: { prebuiltVoiceConfig: { voiceName } },
                  },
                }
              : {}),
          },
          callbacks: {
            onopen: () => {
              sendSafe({ type: 'ready', model: 'gemini-4-live-translate', mode });
            },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendSafe({ type: 'input_transcript', text: content.inputTranscription.text });
              }
              if (content?.outputTranscription?.text) {
                sendSafe({ type: 'output_transcript', text: content.outputTranscription.text });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendSafe({ type: 'audio', audio: part.inlineData.data });
                }
              }
              if (content?.interrupted) {
                sendSafe({ type: 'interrupted' });
              }
            },
            onerror: (e) => {
              sendSafe({ type: 'error', error: e.message || 'Live translate stream error' });
            },
            onclose: () => {
              sendSafe({ type: 'closed' });
            },
          },
        });
      } else if (mode === 'transcribe') {
        session = await liveAi.live.connect({
          model: 'gemini-3.5-transcribe-live',
          config: {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: {
              languageCodes,
            },
          },
          callbacks: {
            onopen: () => {
              sendSafe({ type: 'ready', model: 'gemini-3.5-transcribe-live', mode });
            },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.interimInputTranscription?.text) {
                sendSafe({
                  type: 'interim_transcript',
                  text: content.interimInputTranscription.text,
                });
              }
              if (content?.inputTranscription?.text) {
                sendSafe({ type: 'transcript', text: content.inputTranscription.text });
              }
            },
            onerror: (e) => {
              sendSafe({ type: 'error', error: e.message || 'Live transcription error' });
            },
            onclose: () => {
              sendSafe({ type: 'closed' });
            },
          },
        });
      } else {
        // Default: gemini-4-live (supports optional thinking LOW/MEDIUM/HIGH + non-blocking tools + proactive video)
        const useThinking =
          thinkingParam === 'LOW' || thinkingParam === 'MEDIUM' || thinkingParam === 'HIGH';
        const thinkingEnum =
          thinkingParam === 'HIGH'
            ? ThinkingLevel.HIGH
            : thinkingParam === 'MEDIUM'
              ? ThinkingLevel.MEDIUM
              : thinkingParam === 'LOW'
                ? ThinkingLevel.LOW
                : ThinkingLevel.MINIMAL;

        const nonBlockingTools: FunctionDeclaration[] = LIVE_UTILITY_DECLARATIONS.map((fn) => ({
          ...fn,
          behavior: Behavior.NON_BLOCKING,
        }));

        session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: voiceName || 'Zephyr' },
              },
            },
            ...(useThinking
              ? {
                  thinkingConfig: { thinkingLevel: thinkingEnum },
                  tools: [{ functionDeclarations: nonBlockingTools }],
                }
              : {}),
            ...(proactiveVideo
              ? {
                  proactivity: {
                    proactiveAudio: true,
                    proactiveVideo: true,
                  },
                }
              : {}),
            systemInstruction: customInstruction,
          },
          callbacks: {
            onopen: () => {
              sendSafe({
                type: 'ready',
                model: 'gemini-4-live',
                mode,
                thinking: thinkingParam,
              });
            },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendSafe({ type: 'input_transcript', text: content.inputTranscription.text });
              }
              if (content?.outputTranscription?.text) {
                sendSafe({ type: 'output_transcript', text: content.outputTranscription.text });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendSafe({ type: 'audio', audio: part.inlineData.data });
                }
              }
              if (content?.interrupted) {
                sendSafe({ type: 'interrupted' });
              }
              if (content?.interactionStatus) {
                sendSafe({
                  type: 'interaction_status',
                  status:
                    content.interactionStatus === InteractionStatus.IN_PROGRESS
                      ? 'IN_PROGRESS'
                      : 'IDLE',
                });
              }

              for (const call of message.toolCall?.functionCalls ?? []) {
                if (!call.name) continue;
                const execResult = executeLiveUtilityFunction(
                  call.name,
                  (call.args || {}) as Record<string, unknown>
                );
                sendSafe({
                  type: 'tool_call',
                  name: call.name,
                  summary: execResult.summary,
                });
                session?.sendToolResponse({
                  functionResponses: [
                    {
                      id: call.id,
                      name: call.name,
                      response: { result: execResult.data },
                    },
                  ],
                });
              }
            },
            onerror: (e) => {
              sendSafe({ type: 'error', error: e.message || 'Gemini Live connection error' });
            },
            onclose: () => {
              sendSafe({ type: 'closed' });
            },
          },
        });
      }
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      sendSafe({ type: 'error', error: formatted.message });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          video?: string;
          text?: string;
          systemInstruction?: string;
        };
        if (msg.audio) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.video && mode === 'chat') {
          session.sendRealtimeInput({
            video: { data: msg.video, mimeType: 'image/jpeg' },
          });
        } else if (msg.text && mode === 'chat') {
          session.sendRealtimeInput({ text: msg.text });
        } else if (msg.type === 'context_update' && msg.systemInstruction && mode === 'chat') {
          session.sendContextUpdate({ systemInstruction: msg.systemInstruction });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // Ignore cleanup errors
      }
    });
  });
}
