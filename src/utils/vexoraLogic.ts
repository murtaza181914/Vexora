import type {
  AppSettings,
  ChatAttachment,
  Conversation,
  GroundingSource,
  MemoryItem,
  ToolDefinition,
  VexoraModelId,
  VexoraModelSpec,
} from '../types/vexora.ts';
import { formatReadableMathMarkdown } from './mathEngine.ts';

export const VEXORA_MODELS: Record<VexoraModelId, VexoraModelSpec> = {
  core: {
    id: 'core',
    name: 'VEXORA Core',
    tagline: 'Balanced Intelligence',
    description: 'Flagship all-purpose reasoning, coding, and synthesis available to all users.',
    geminiModel: 'gemini-4-hydrogen',
    thinkingLevel: 'MEDIUM',
    requiresAuth: false,
    speedLabel: 'Balanced',
    accentColor: '#22D3EE',
  },
  swift: {
    id: 'swift',
    name: 'VEXORA Swift',
    tagline: 'Ultra-Low Latency',
    description: 'High-velocity engine tuned for instant answers, rapid drafting, and fast iteration.',
    geminiModel: 'gemini-3.5-flash-lite',
    thinkingLevel: 'MINIMAL',
    requiresAuth: true,
    speedLabel: 'Fastest',
    accentColor: '#3B82F6',
  },
  titan: {
    id: 'titan',
    name: 'VEXORA Titan',
    tagline: 'Maximum Depth',
    description: 'Deep multi-step reasoning for complex architecture, research, mathematics, and audits.',
    geminiModel: 'gemini-4-hydrogen',
    thinkingLevel: 'XHIGH',
    requiresAuth: true,
    speedLabel: 'Deepest',
    accentColor: '#8B5CF6',
  },
};

export const VEXORA_MODEL_LIST: VexoraModelSpec[] = [
  VEXORA_MODELS.core,
  VEXORA_MODELS.swift,
  VEXORA_MODELS.titan,
];

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  rgbEffects: 'full',
  preferredModel: 'core',
  voiceName: 'Kore',
  speechSpeed: 1.0,
  autoSpeak: false,
  language: 'English',
  memoryEnabled: true,
  quickAnswerDefault: false,
  ecoMode: false,
};

export const ECO_HISTORY_WINDOW = 8;

export const VIDEO_QUICK_ACTIONS: import('../types/vexora').VideoQuickAction[] = [
  {
    id: 'summary-3',
    label: '3-Bullet Summary',
    prompt:
      'Summarize this video in exactly 3 concise bullet points covering the subject, main event, and key takeaway.',
    maxOutputTokens: 320,
  },
  {
    id: 'timestamps',
    label: 'Key Timestamps',
    prompt:
      'List up to 5 key timestamps (MM:SS) from this video with one short phrase per timestamp.',
    maxOutputTokens: 450,
  },
  {
    id: 'actions',
    label: 'Extract Action Items',
    prompt:
      'Extract clear, numbered action items or next steps shown or spoken in this video (under 15 words each).',
    maxOutputTokens: 380,
  },
];

export const NEURAL_VOICES = [
  { id: 'Kore', label: 'Kore — Clear & Balanced' },
  { id: 'Zephyr', label: 'Zephyr — Warm & Natural' },
  { id: 'Puck', label: 'Puck — Bright & Energetic' },
  { id: 'Charon', label: 'Charon — Deep & Measured' },
  { id: 'Fenrir', label: 'Fenrir — Crisp & Authoritative' },
] as const;

export const SUPPORTED_LANGUAGES = [
  'English',
  'Spanish',
  'French',
  'German',
  'Portuguese',
  'Arabic',
  'Hindi',
  'Japanese',
  'Korean',
  'Chinese',
] as const;

export const AI_TOOLS_CATALOG: ToolDefinition[] = [
  {
    id: 'math-solver',
    name: 'AI Math Solver',
    category: 'Study & Productivity',
    description: 'Step-by-step algebraic, calculus, linear algebra, and probability derivations.',
    inputLabel: 'Problem or Equation',
    placeholder: 'e.g., Find the eigenvalues of [[4, 1], [2, 3]] and show every step.',
    supportsFile: true,
  },
  {
    id: 'code-generator',
    name: 'AI Code Generator',
    category: 'Code & Data',
    description: 'Generate production-ready TypeScript, Python, SQL, or Rust modules with tests.',
    inputLabel: 'Specification',
    placeholder: 'e.g., Build a rate-limiter middleware in TypeScript using a token bucket algorithm.',
    extraFieldLabel: 'Target Language / Stack',
    extraFieldPlaceholder: 'TypeScript, Python, Go, Rust...',
  },
  {
    id: 'study-assistant',
    name: 'AI Study Assistant',
    category: 'Study & Productivity',
    description: 'Break down complex subjects into mental models, analogies, and practice checks.',
    inputLabel: 'Topic or Concept',
    placeholder: 'e.g., Explain Fourier transforms intuitively with a signal processing example.',
    extraFieldLabel: 'Academic Level',
    extraFieldPlaceholder: 'High School, Undergraduate, Graduate...',
  },
  {
    id: 'translator',
    name: 'AI Translator',
    category: 'Writing & Research',
    description: 'Nuanced, context-aware translation preserving tone, idioms, and technical terminology.',
    inputLabel: 'Source Text',
    placeholder: 'Paste text to translate...',
    extraFieldLabel: 'Target Language',
    extraFieldPlaceholder: 'Spanish, Japanese, French, Arabic...',
  },
  {
    id: 'document-analyzer',
    name: 'AI Document Analyzer',
    category: 'Code & Data',
    description: 'Extract key clauses, structured insights, risks, and action items from uploaded docs.',
    inputLabel: 'Analysis Instructions',
    placeholder: 'Upload a document or paste text and describe what you want analyzed...',
    supportsFile: true,
  },
  {
    id: 'pdf-reader',
    name: 'PDF Reader',
    category: 'Code & Data',
    description: 'Read uploaded PDFs directly, answer targeted questions, and extract tables or facts.',
    inputLabel: 'Question about your PDF',
    placeholder: 'Attach a PDF file and ask for key takeaways, figures, or section summaries.',
    supportsFile: true,
  },
  {
    id: 'text-summarizer',
    name: 'AI Text Summarizer',
    category: 'Writing & Research',
    description: 'Distill long reports, transcripts, and articles into executive bullet summaries.',
    inputLabel: 'Text to Summarize',
    placeholder: 'Paste an article, meeting transcript, or report...',
    extraFieldLabel: 'Summary Format',
    extraFieldPlaceholder: 'Executive bullets, 1-paragraph TL;DR, Key takeaways',
  },
  {
    id: 'creative-writer',
    name: 'AI Creative Writer',
    category: 'Writing & Research',
    description: 'Craft compelling stories, scripts, worldbuilding lore, and polished essays.',
    inputLabel: 'Story Premise or Prompt',
    placeholder: 'e.g., Write an atmospheric sci-fi opening set on an orbital observatory.',
    extraFieldLabel: 'Tone & Genre',
    extraFieldPlaceholder: 'Literary sci-fi, noir thriller, poetic...',
  },
  {
    id: 'research-assistant',
    name: 'AI Research Assistant',
    category: 'Writing & Research',
    description: 'Synthesize deep research briefs, structured comparisons, and cited frameworks.',
    inputLabel: 'Research Question',
    placeholder: 'e.g., Compare recent solid-state battery breakthroughs and commercialization timelines.',
  },
  {
    id: 'brainstorming',
    name: 'AI Brainstorming',
    category: 'Writing & Research',
    description: 'Generate structured product ideas, naming angles, and creative strategic options.',
    inputLabel: 'Challenge or Goal',
    placeholder: 'e.g., 10 differentiated product concepts for sustainable urban logistics.',
  },
  {
    id: 'presentation-creator',
    name: 'AI Presentation Creator',
    category: 'Study & Productivity',
    description: 'Build slide-by-slide deck outlines with titles, visual cues, and speaker notes.',
    inputLabel: 'Presentation Topic & Audience',
    placeholder: 'e.g., 8-slide investor pitch for a renewable microgrid platform.',
  },
  {
    id: 'email-writer',
    name: 'AI Email Writer',
    category: 'Writing & Research',
    description: 'Draft crisp, persuasive emails tailored to executive, client, or team recipients.',
    inputLabel: 'Email Context & Key Points',
    placeholder: 'e.g., Follow up after a technical architecture review proposing next milestones.',
    extraFieldLabel: 'Tone',
    extraFieldPlaceholder: 'Executive, Friendly, Concise, Formal',
  },
  {
    id: 'quiz-generator',
    name: 'AI Quiz Generator',
    category: 'Study & Productivity',
    description: 'Create custom multiple-choice and short-answer quizzes with an answer key.',
    inputLabel: 'Subject or Notes',
    placeholder: 'e.g., 6 intermediate questions on TypeScript generics and type narrowing.',
    supportsFile: true,
  },
  {
    id: 'data-analyzer',
    name: 'AI Data Analyzer',
    category: 'Code & Data',
    description: 'Inspect CSV, JSON, or pasted datasets for trends, anomalies, and statistical takeaways.',
    inputLabel: 'Dataset or Analysis Question',
    placeholder: 'Attach a CSV/JSON file or paste tabular metrics to analyze...',
    supportsFile: true,
  },
  {
    id: 'video-analyzer',
    name: 'Video & Media Analyzer',
    category: 'Code & Data',
    description: 'Upload a video to extract timestamped chapters, visual events, and spoken takeaways.',
    inputLabel: 'Video Analysis Prompt',
    placeholder: 'Upload a video and ask for timestamps, scene summary, or key actions...',
    supportsFile: true,
    supportsVideo: true,
  },
  {
    id: 'image-generator',
    name: 'AI Image Generator',
    category: 'Media & Worlds',
    description: 'High-resolution photorealistic and conceptual image synthesis.',
    inputLabel: 'Image Prompt',
    placeholder: 'Coming soon...',
    comingSoon: true,
    comingSoonReason: 'Requires paid-tier image generation models. Coming soon to VEXORA Vision.',
  },
  {
    id: 'video-creator',
    name: 'AI Video Creator',
    category: 'Media & Worlds',
    description: 'Cinematic text-to-video and motion scene synthesis.',
    inputLabel: 'Video Prompt',
    placeholder: 'Coming soon...',
    comingSoon: true,
    comingSoonReason: 'Requires paid-tier video generation models. Coming soon to VEXORA Cinema.',
  },
  {
    id: 'music-studio',
    name: 'AI Music Studio',
    category: 'Media & Worlds',
    description: 'Original instrumental and soundtrack composition.',
    inputLabel: 'Music Prompt',
    placeholder: 'Coming soon...',
    comingSoon: true,
    comingSoonReason: 'Requires paid-tier Lyria audio models. Coming soon.',
  },
  {
    id: 'world-simulator',
    name: 'Interactive 3D Worlds',
    category: 'Media & Worlds',
    description: 'Real-time generative interactive world streaming.',
    inputLabel: 'World Prompt',
    placeholder: 'Coming soon...',
    comingSoon: true,
    comingSoonReason: 'Requires paid-tier Genie interactive world models. Coming soon.',
  },
];

export function canUseModel(modelId: VexoraModelId, isAuthenticated: boolean): boolean {
  const spec = VEXORA_MODELS[modelId];
  if (!spec) return false;
  if (spec.requiresAuth && !isAuthenticated) return false;
  return true;
}

export function resolveAllowedModel(
  requestedModelId: string | undefined,
  isAuthenticated: boolean
): VexoraModelId {
  if (
    requestedModelId === 'core' ||
    requestedModelId === 'swift' ||
    requestedModelId === 'titan'
  ) {
    if (canUseModel(requestedModelId, isAuthenticated)) {
      return requestedModelId;
    }
  }
  return 'core';
}

export interface AutoGroundingDecision {
  useGoogleSearch: boolean;
  useUrlContext: boolean;
  useGoogleMaps: boolean;
}

const URL_REGEX = /https?:\/\/[^\s<>"')]+/i;
const LOCATION_INTENT_REGEX =
  /\b(near me|nearby|closest|nearest|directions? to|route to|how far is|restaurants? (in|near)|cafes? (in|near)|coffee shops? (in|near)|hotels? (in|near)|hospitals? (in|near)|pharmacies? (in|near)|parks? (in|near)|places? to (visit|eat|go)|things to do in|map of|google maps)\b/i;

export function detectChatGroundingIntent(
  latestPrompt: string,
  _webSearchToggle = false
): AutoGroundingDecision {
  const clean = latestPrompt.trim();
  const hasUrl = URL_REGEX.test(clean);
  if (hasUrl) {
    return {
      useUrlContext: true,
      useGoogleSearch: false,
      useGoogleMaps: false,
    };
  }

  if (LOCATION_INTENT_REGEX.test(clean)) {
    return {
      useGoogleMaps: true,
      useUrlContext: false,
      useGoogleSearch: false,
    };
  }

  return {
    useGoogleMaps: false,
    useUrlContext: false,
    useGoogleSearch: false,
  };
}

export interface FxConversionQuery {
  amount: number;
  from: string;
  to: string;
}

export interface RealTimeChatIntent {
  needsWeather: boolean;
  weatherCity?: string;
  needsCrypto: boolean;
  cryptoQuery?: string;
  cryptoAmount?: number;
  cryptoTargetCurrency?: string;
  needsFx: boolean;
  fxConversion?: FxConversionQuery;
  needsMarket: boolean;
  marketQuery?: string;
  marketQueries: string[];
  needsTechNews: boolean;
  needsSpaceNews: boolean;
  needsGeneralNews: boolean;
  newsQuery?: string;
  newsRecency?: '7d' | '30d';
  needsMovieRelease: boolean;
  movieQuery?: string;
  needsEarthquakes: boolean;
  needsIss: boolean;
  needsWiki: boolean;
  wikiQuery?: string;
  needsClock: boolean;
  clockCity?: string;
  hasAnyRealTime: boolean;
}

const WEATHER_NON_CITY_WORDS = new Set([
  'my area',
  'my city',
  'my location',
  'near my area',
  'near my location',
  'near me',
  'around me',
  'around here',
  'here',
  'this area',
  'the world',
  'today',
  'tomorrow',
  'tonight',
  'yesterday',
  'now',
  'right',
  'right now',
  'currently',
  'this week',
  'next week',
  'forecast',
  'report',
  'update',
  'like',
  'outside',
  'local',
  'current',
  'live',
  'weather',
  'air',
  'quality',
  'good',
  'bad',
  'and',
  'or',
  'real',
  'time',
  'latest',
  'actual',
  'the',
]);

function cleanCityCandidate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const candidate = raw
    .replace(/^(?:(?:the|city of|current|live|local|latest|real-time|real\s+time|today'?s)\s+)+/i, '')
    .replace(
      /\b(?:right\s+now|currently|today|tomorrow|tonight|this\s+week|next\s+week|now|please|like)\b.*$/i,
      ''
    )
    .replace(/['’]s$/i, '')
    .replace(/[?!.,;:]+$/g, '')
    .trim();
  if (!candidate || candidate.length < 2) return undefined;
  const lower = candidate.toLowerCase();
  if (WEATHER_NON_CITY_WORDS.has(lower)) return undefined;
  if (lower.split(/\s+/).every((word) => WEATHER_NON_CITY_WORDS.has(word))) return undefined;
  if (/^(?:near|around)\s+(?:my|me|here|this)\b/i.test(candidate)) return undefined;
  return candidate;
}

export function extractWeatherCityFromPrompt(prompt: string): string | undefined {
  const clean = prompt.trim();

  // Pattern 1: "weather like in Tokyo", "will it rain in London tomorrow?", "5 day forecast for Paris"
  const prepMatch =
    /\b(?:weather|temperature|temp|forecast|rain(?:ing)?|snow(?:ing)?|climate|aqi|air quality|hot|cold|humid(?:ity)?|sunny|cloudy|storm(?:y|ing)?|wind(?:y)?)\b(?:\s+(?:like|expected|right\s+now|currently|today|tomorrow|tonight|this\s+week|forecast))*\s+(?:in|at|for|of|around|near)\s+([A-Za-z][A-Za-z\s.-]{1,34}?)(?=\s*(?:[?!.,;]|\band\b|\bor\b|\bwith\b|\bplus\b|\bvs\b|\bright\s+now\b|\btoday\b|\btomorrow\b|\btonight\b|\bthis\s+week\b|\bcurrently\b|\bnow\b|$))/i.exec(
      clean
    );
  const fromPrep = cleanCityCandidate(prepMatch?.[1]);
  if (fromPrep) return fromPrep;

  // Pattern 2: "Tokyo weather", "Check San Francisco weather today", "Mumbai's temperature", "Paris 5 day weather forecast"
  const strippedPrefix = clean
    .replace(
      /^(?:(?:what(?:'s| is)|how(?:'s| is)|will it|tell me|show me|check|get|give me|find|current|live|local|latest|today'?s|the)\s+)+/i,
      ''
    )
    .trim();
  const prefixCityMatch =
    /^([A-Za-z][A-Za-z\s.-]{1,28}?)(?:'s|’s)?\s+(?:\d+\s*-?\s*day\s+)?(?:weather|temperature|temp|forecast|aqi|air quality)\b/i.exec(
      strippedPrefix
    );
  const fromPrefix = cleanCityCandidate(prefixCityMatch?.[1]);
  if (fromPrefix && fromPrefix.split(/\s+/).length <= 3) return fromPrefix;

  // Pattern 3: Direct "weather Tokyo" without preposition
  const directAfterWeather =
    /^(?:weather|forecast|temperature|aqi)\s+([A-Za-z][A-Za-z\s.-]{1,28}?)(?=\s*(?:[?!.,;]|\band\b|\bor\b|\btoday\b|\btomorrow\b|\bright\s+now\b|\bnow\b|$))/i.exec(
      strippedPrefix
    );
  const fromDirect = cleanCityCandidate(directAfterWeather?.[1]);
  if (fromDirect && fromDirect.split(/\s+/).length <= 3) return fromDirect;

  return undefined;
}

export function extractClockCityFromPrompt(prompt: string): string | undefined {
  const clean = prompt.trim();
  const prepMatch =
    /\b(?:current\s+time|local\s+time|time(?:\s+is\s+it)?|time\s+and\s+date|date\s+and\s+time)\b(?:\s+(?:right now|now))*\s+(?:in|at|for)\s+([A-Za-z][A-Za-z\s.-]{1,32}?)(?=\s*(?:[?!.,;]|\band\b|\bor\b|\bright now\b|\btoday\b|\bnow\b|$))/i.exec(
      clean
    );
  const fromPrep = cleanCityCandidate(prepMatch?.[1]);
  if (fromPrep) return fromPrep;

  const prefixMatch =
    /^(?:what(?:'s| is)\s+(?:the\s+)?)?([A-Za-z][A-Za-z\s.-]{1,26}?)\s+(?:local\s+time|current\s+time|time zone|timezone)\b/i.exec(
      clean
    );
  const fromPrefix = cleanCityCandidate(prefixMatch?.[1]);
  if (fromPrefix && !/^(what|current|local|real|exact|utc|gmt)$/i.test(fromPrefix)) {
    return fromPrefix;
  }
  return undefined;
}

const CURRENCY_NAME_MAP: Record<string, string> = {
  usd: 'USD',
  dollar: 'USD',
  dollars: 'USD',
  eur: 'EUR',
  euro: 'EUR',
  euros: 'EUR',
  gbp: 'GBP',
  pound: 'GBP',
  pounds: 'GBP',
  inr: 'INR',
  rupee: 'INR',
  rupees: 'INR',
  jpy: 'JPY',
  yen: 'JPY',
  aed: 'AED',
  dirham: 'AED',
  dirhams: 'AED',
  sar: 'SAR',
  riyal: 'SAR',
  riyals: 'SAR',
  cad: 'CAD',
  aud: 'AUD',
  chf: 'CHF',
  franc: 'CHF',
  cny: 'CNY',
  rmb: 'CNY',
  yuan: 'CNY',
  sgd: 'SGD',
  pkr: 'PKR',
  bdt: 'BDT',
  krw: 'KRW',
  won: 'KRW',
  brl: 'BRL',
  mxn: 'MXN',
  zar: 'ZAR',
  nzd: 'NZD',
  hkd: 'HKD',
  try: 'TRY',
  sek: 'SEK',
  nok: 'NOK',
  pln: 'PLN',
  thb: 'THB',
  idr: 'IDR',
  myr: 'MYR',
  php: 'PHP',
  vnd: 'VND',
  egp: 'EGP',
  ngn: 'NGN',
  qar: 'QAR',
  kwd: 'KWD',
  omr: 'OMR',
  bhd: 'BHD',
};

function normalizeCurrencyToken(token: string | undefined): string | undefined {
  if (!token) return undefined;
  return CURRENCY_NAME_MAP[token.toLowerCase()];
}

export function extractFxConversionQuery(prompt: string): FxConversionQuery | undefined {
  const tokenPattern = Object.keys(CURRENCY_NAME_MAP).join('|');
  const pairRegex = new RegExp(
    `(?:(\\d+(?:[.,]\\d+)?)\\s*)?\\b(${tokenPattern})\\b\\s*(?:to|in|into|vs|=)\\s*\\b(${tokenPattern})\\b`,
    'i'
  );
  const match = pairRegex.exec(prompt);
  if (!match) return undefined;
  const from = normalizeCurrencyToken(match[2]);
  const to = normalizeCurrencyToken(match[3]);
  if (!from || !to || from === to) return undefined;
  const rawAmt = match[1] ? Number(match[1].replace(/,/g, '')) : 1;
  const amount = Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : 1;
  return { amount, from, to };
}

const KNOWN_STOCK_KEYWORDS: Array<{ regex: RegExp; query: string }> = [
  {
    regex: /\b(gold\s+(?:price|prices|rate|rates|value|market|today|now)|price\s+of\s+gold|gold\s+and\s+silver|xau)\b/i,
    query: 'GC=F',
  },
  {
    regex: /\b(silver\s+(?:price|prices|rate|rates|value|market|today|now)|price\s+of\s+silver|gold\s+and\s+silver|xag)\b/i,
    query: 'SI=F',
  },
  { regex: /\b(crude oil|oil price|oil prices|brent crude|wti oil)\b/i, query: 'CL=F' },
  { regex: /\b(s&p\s*500|sp500|s&p)\b/i, query: '^GSPC' },
  { regex: /\b(nasdaq)\b/i, query: '^IXIC' },
  { regex: /\b(dow jones|djia)\b/i, query: '^DJI' },
  { regex: /\b(nifty\s*50|nifty50|nifty)\b/i, query: '^NSEI' },
  { regex: /\b(sensex|bse sensex)\b/i, query: '^BSESN' },
  { regex: /\b(ftse\s*100|ftse)\b/i, query: '^FTSE' },
];

const MARKET_STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'live',
  'current',
  'latest',
  'today',
  'todays',
  "today's",
  'right',
  'now',
  'compare',
  'check',
  'get',
  'show',
  'tell',
  'me',
  'what',
  'is',
  'are',
  'price',
  'prices',
  'of',
  'for',
  'and',
  'stock',
  'stocks',
  'share',
  'shares',
  'market',
]);

function extractMarketQueries(clean: string): string[] {
  const queries: string[] = [];
  const pushUnique = (val: string | undefined) => {
    const trimmed = val?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (MARKET_STOP_WORDS.has(key)) return;
    if (!queries.some((existing) => existing.toLowerCase() === key)) {
      queries.push(trimmed);
    }
  };

  for (const item of KNOWN_STOCK_KEYWORDS) {
    if (item.regex.test(clean)) {
      pushUnique(item.query);
    }
  }

  for (const m of clean.matchAll(/\$([A-Z]{1,6})\b/g)) {
    if (m[1]) pushUnique(m[1]);
  }

  const rawSegments: string[] = [];
  const ofMatch =
    /\b(?:stock prices?|share prices?|stocks?|shares|equity|ticker)\s+(?:of|for)\s+([^?!.]+?)(?=\s*(?:right now|today|currently|now|[?!.]|$))/i.exec(
      clean
    );
  if (ofMatch?.[1]) rawSegments.push(ofMatch[1]);

  const beforeStockMatch =
    /\b([A-Za-z0-9.&,\s-]+?)\s+(?:stock prices?|share prices?|stocks?\s+today|shares?\s+today|stocks?\b|shares\b)\b/i.exec(
      clean
    );
  if (beforeStockMatch?.[1]) {
    const cleanedSegment = beforeStockMatch[1]
      .replace(
        /^(?:(?:what(?:'s| is| are)|tell me|show me|check|get|give me|find|compare|current|live|latest|today'?s|the)\s+)+/i,
        ''
      )
      .trim();
    if (cleanedSegment) rawSegments.push(cleanedSegment);
  }

  for (const seg of rawSegments) {
    const parts = seg.split(/\s*(?:,|\band\b|\bvs\.?\b|&)\s*/i);
    for (const part of parts) {
      const cleaned = part
        .replace(/^(?:the|live|current|price of|compare)\s+/i, '')
        .replace(/['’]s$/i, '')
        .replace(/[?!.,;:]+$/g, '')
        .trim();
      if (
        cleaned.length >= 2 &&
        cleaned.length <= 28 &&
        !MARKET_STOP_WORDS.has(cleaned.toLowerCase()) &&
        !/^(gold|silver|oil)$/i.test(cleaned)
      ) {
        pushUnique(cleaned);
      }
    }
  }

  return queries.slice(0, 4);
}

const CRYPTO_COIN_PATTERN =
  '(?:bitcoin|btc|ethereum|eth|solana|sol|bnb|binance coin|xrp|ripple|dogecoin|doge|cardano|ada|avalanche|avax|polkadot|dot|chainlink|link|polygon|matic|toncoin|sui|shiba|pepe|litecoin|ltc|tron|trx|aptos|apt|arbitrum)';

const CLOCK_REGEX =
  /\b(current time|what(?:'s| is) the time|what time is it|local time|today'?s date|what date is (?:it|today)|what(?:'s| is) the date|current date|day of the week|what day (?:and date )?is (?:it|today)|day and date|date and time|current year|what year is it)\b/i;

const CURRENT_ROLE_OR_SUPERLATIVE_REGEX =
  /\b(?:who\s+(?:is|are)|current|present|incumbent)\s+(?:the\s+)?(?:(?:current|present|new)\s+)?(?:ceo|chief executive|cfo|cto|founder|owner|president|prime minister|chancellor|king|queen|monarch|pope|governor|mayor|minister|leader|head|chairman|director|coach|manager|captain|richest|wealthiest|tallest|largest|biggest|champion|winner|holder)\b/i;

const AGE_PERSON_REGEX =
  /^(?:how old is|what(?:'s| is) the age of|when was)\s+([A-Za-z][A-Za-z\s.'-]{1,42}?)(?:\s+(?:right now|now|today|currently|born))?[?!.]*$/i;

const MOVIE_RELEASE_INTENT_REGEX =
  /\b(release date|releasing on|releasing in|release time|ott release|ott platform|streaming on|streaming date|streaming platform|come to netflix|coming to netflix|come to prime|coming to prime|hotstar|jiocinema|sonyliv|zee5|apple tv|where to watch|theatrical release|in theaters|in cinemas|box office|trailer release|movie release|film release|season \d+ release|upcoming movies?|new movies?|when does .+ (?:come out|release)|when is .+ (?:releasing|coming out|streaming))\b/i;

function extractMovieTitleFromPrompt(prompt: string): string | undefined {
  const clean = prompt
    .replace(
      /^(?:what(?:'s| is) the|when (?:does|is|will)|where (?:can i watch|is)|tell me|check|find|give me|is)\s+/i,
      ''
    )
    .replace(
      /\b(?:official\s+)?(?:theatrical|ott|india|indian|us|uk|global|worldwide|digital)?\s*(?:release date|release time|release|streaming date|streaming platform|streaming|coming out|come out|releasing|trailer release|box office)\b.*$/i,
      ''
    )
    .replace(/\b(?:movie|film|series|show|season \d+|on netflix|on prime|on ott|in india|in cinemas|in theaters)\b/gi, '')
    .replace(/^(?:of|for|about|the)\s+/i, '')
    .replace(/[?!."']+$/g, '')
    .replace(/^["']+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || clean.length < 2) return undefined;
  return clean;
}

export function detectRealTimeChatIntent(
  prompt: string,
  forceAllLive = false
): RealTimeChatIntent {
  const clean = prompt.trim();
  const needsWeather =
    /\b(weather|temperature|forecast|humidity|wind speed|air quality|aqi|pm2\.5|will it rain|will it snow|is it raining|is it snowing|raining|snowing|sunny|cloudy|thunderstorm|stormy|hot or cold)\b/i.test(
      clean
    );
  const weatherCity = needsWeather ? extractWeatherCityFromPrompt(clean) : undefined;

  const cryptoTokenMatch = new RegExp(
    `\\b(crypto|cryptocurrency|coin price|crypto market|${CRYPTO_COIN_PATTERN})\\b`,
    'i'
  ).exec(clean);
  const needsCrypto = Boolean(cryptoTokenMatch);
  const cryptoQuery =
    cryptoTokenMatch &&
    !/^(crypto|cryptocurrency|coin price|crypto market)$/i.test(cryptoTokenMatch[1])
      ? cryptoTokenMatch[1].toLowerCase()
      : undefined;
  const cryptoAmountMatch = new RegExp(
    `(?:^|\\s)(\\d+(?:[.,]\\d+)?)\\s+${CRYPTO_COIN_PATTERN}\\b`,
    'i'
  ).exec(clean);
  const parsedCryptoAmount = cryptoAmountMatch?.[1]
    ? Number(cryptoAmountMatch[1].replace(/,/g, ''))
    : undefined;
  const cryptoAmount =
    typeof parsedCryptoAmount === 'number' &&
    Number.isFinite(parsedCryptoAmount) &&
    parsedCryptoAmount > 0
      ? parsedCryptoAmount
      : undefined;
  const fiatInPrompt =
    /\b(?:in|to)\s+(usd|eur|gbp|inr|jpy|aed|cad|aud|chf|pkr|sar|sgd)\b/i.exec(clean);
  const cryptoTargetCurrency = fiatInPrompt?.[1]?.toLowerCase() || 'usd';

  const fxConversion = extractFxConversionQuery(clean);
  const needsFx =
    Boolean(fxConversion) ||
    /\b(exchange rates?|currency rates?|forex|fx rates?|dollar rate|euro rate)\b/i.test(clean);

  const marketQueries = extractMarketQueries(clean);
  const marketQuery = marketQueries[0];
  const needsMarket = marketQueries.length > 0;

  const needsTechNews =
    /\b(tech news|hacker news|tech(?:\s*(?:&|and)\s*\w+)?\s+(?:news|headlines?)|developer news|programming news)\b/i.test(
      clean
    );
  const needsSpaceNews =
    /\b(space news|nasa news|spacex|rocket launch|spaceflight|astronomy news|space headlines?)\b/i.test(
      clean
    );

  const needsEarthquakes =
    /\b(earthquake|earthquakes|seismic|tremor|usgs)\b/i.test(clean);
  const needsIss =
    /\b(iss|international space station|space station location|where is the space station)\b/i.test(
      clean
    );

  const clockCity = extractClockCityFromPrompt(clean);
  const hasExplicitClockPhrase = Boolean(clockCity) || CLOCK_REGEX.test(clean);
  const isPureClockQuery =
    hasExplicitClockPhrase &&
    !/\b(news|headlines|happened|events?|release|movie|film)\b/i.test(clean);

  const ageMatch = AGE_PERSON_REGEX.exec(clean);
  const roleOrFactLookup =
    !needsWeather &&
    !needsCrypto &&
    !needsFx &&
    !needsMarket &&
    !isPureClockQuery &&
    !needsEarthquakes &&
    !needsIss &&
    CURRENT_ROLE_OR_SUPERLATIVE_REGEX.test(clean);

  const needsMovieRelease =
    !needsWeather &&
    !needsCrypto &&
    !needsFx &&
    !needsMarket &&
    !isPureClockQuery &&
    !needsEarthquakes &&
    !needsIss &&
    MOVIE_RELEASE_INTENT_REGEX.test(clean);
  const movieQuery = needsMovieRelease ? extractMovieTitleFromPrompt(clean) : undefined;

  const explicitTopicNews =
    /\b(?:news|headlines|updates?)\s+(?:about|on|for|in)\s+(.+?)(?=[?!.]|$)/i.exec(clean);

  // General live news, sports, recent/yesterday events, current leaders, upcoming trends, specific SpaceX news, latest releases
  const isGeneralNewsTopic =
    !needsWeather &&
    !needsCrypto &&
    !needsFx &&
    !needsMarket &&
    !needsEarthquakes &&
    !needsIss &&
    !isPureClockQuery &&
    (roleOrFactLookup ||
      Boolean(explicitTopicNews && (needsSpaceNews || !needsTechNews)) ||
      (!needsTechNews &&
        !needsSpaceNews &&
        !needsMovieRelease &&
        (/\b(latest news|breaking news|top news|world news|news today|current news|headlines|what happened|world yesterday|yesterday'?s news|recent news|news about|news on|sports news|cricket|ipl|world cup|champions league|nba|nfl|premier league|who won|match score|live score|latest version of|released today|upcoming events?|current trends?|trending now)\b/i.test(
          clean
        ) ||
          (/\b(today|yesterday|right now|currently|latest|recent|upcoming|2026|2027)\b/i.test(
            clean
          ) &&
            /\b(who|what|which|when|score|winner|price|news|update|status|happened|trend|event)\b/i.test(
              clean
            )))));

  const needsGeneralNews = isGeneralNewsTopic;
  let newsQuery: string | undefined;
  let newsRecency: '7d' | '30d' | undefined;
  if (needsGeneralNews) {
    newsRecency = roleOrFactLookup ? '30d' : '7d';
    if (explicitTopicNews?.[1]) {
      newsQuery = explicitTopicNews[1].trim();
    } else if (
      !/^(?:(?:latest|breaking|top|world|current|recent)\s+(?:news|headlines|stories)(?:\s+today|\s+yesterday|\s+right now)?|what happened(?:\s+in\s+the\s+world)?(?:\s+(?:today|yesterday|this week|recently))?)[?!.]*$/i.test(
        clean
      )
    ) {
      newsQuery = clean
        .replace(
          /^(?:what(?:'s| is| are)|who(?:'s| is| are)|tell me|show me|give me|check|find|summarize)\s+(?:the\s+)?/i,
          ''
        )
        .replace(/\b(?:right now|today|yesterday|currently|please|in the world)\b/gi, '')
        .replace(/\s+/g, ' ')
        .replace(/[?!.]+$/g, '')
        .trim();
      if (!newsQuery) newsQuery = undefined;
    }
  }

  const isTrendingWiki = /\b(trending on wikipedia|wikipedia today|most read on wikipedia)\b/i.test(
    clean
  );
  const wikiMatch = !isTrendingWiki
    ? /\b(?:wikipedia|wiki)\s+(?:for|about|on)?\s*(.+)$/i.exec(clean)
    : null;

  let wikiQuery = wikiMatch?.[1]?.replace(/[?!.]+$/, '').trim() || undefined;
  if (!wikiQuery && ageMatch?.[1]) {
    wikiQuery = ageMatch[1].trim();
  } else if (!wikiQuery && roleOrFactLookup) {
    wikiQuery =
      newsQuery ||
      clean.replace(/^(?:who is|what is)\s+(?:the\s+)?/i, '').replace(/[?!.]+$/, '').trim();
  }

  const needsWiki =
    Boolean(wikiMatch) || isTrendingWiki || Boolean(ageMatch?.[1]) || roleOrFactLookup;

  const needsClock = hasExplicitClockPhrase || Boolean(ageMatch?.[1]) || needsMovieRelease;

  const hasSpecific =
    needsWeather ||
    needsCrypto ||
    needsFx ||
    needsMarket ||
    needsTechNews ||
    needsSpaceNews ||
    needsGeneralNews ||
    needsMovieRelease ||
    needsEarthquakes ||
    needsIss ||
    needsWiki ||
    needsClock;

  // If user forced live mode and no specific topic matched, attach general live pulse context
  const includeGeneralPulse = forceAllLive && !hasSpecific;

  return {
    needsWeather: needsWeather || includeGeneralPulse,
    weatherCity,
    needsCrypto: needsCrypto || includeGeneralPulse,
    cryptoQuery,
    cryptoAmount,
    cryptoTargetCurrency,
    needsFx,
    fxConversion,
    needsMarket,
    marketQuery,
    marketQueries,
    needsTechNews: needsTechNews || includeGeneralPulse,
    needsSpaceNews,
    needsGeneralNews,
    newsQuery,
    newsRecency,
    needsMovieRelease,
    movieQuery,
    needsEarthquakes,
    needsIss,
    needsWiki,
    wikiQuery,
    needsClock: needsClock || hasSpecific || includeGeneralPulse,
    clockCity,
    hasAnyRealTime: hasSpecific || includeGeneralPulse,
  };
}

export interface ChatExecutionPlan {
  geminiModel: string;
  thinkingLevel: VexoraModelSpec['thinkingLevel'];
  maxOutputTokens?: number;
  ecoRouted: boolean;
}

export function resolveChatExecutionPlan(options: {
  modelId: VexoraModelId;
  ecoMode: boolean;
  quickAnswer: boolean;
  maxOutputTokensOverride?: number;
}): ChatExecutionPlan {
  const baseSpec = VEXORA_MODELS[options.modelId] || VEXORA_MODELS.core;
  const overrideCap =
    typeof options.maxOutputTokensOverride === 'number' && options.maxOutputTokensOverride > 0
      ? Math.min(4096, Math.max(128, Math.round(options.maxOutputTokensOverride)))
      : undefined;

  if (!options.ecoMode) {
    return {
      geminiModel: baseSpec.geminiModel,
      thinkingLevel: baseSpec.thinkingLevel,
      maxOutputTokens: overrideCap,
      ecoRouted: false,
    };
  }

  // When Eco / Low-TPM mode is enabled, route Core & Swift to Flash-Lite with MINIMAL thinking
  // so maxOutputTokens is predictable; if Titan is explicitly picked, downgrade thinking to LOW.
  if (options.modelId === 'titan') {
    return {
      geminiModel: baseSpec.geminiModel,
      thinkingLevel: 'LOW',
      maxOutputTokens: overrideCap ?? 1536,
      ecoRouted: true,
    };
  }

  return {
    geminiModel: 'gemini-3.5-flash-lite',
    thinkingLevel: 'MINIMAL',
    maxOutputTokens: overrideCap ?? (options.quickAnswer ? 640 : 1024),
    ecoRouted: true,
  };
}

export function trimConversationHistory<
  T extends { role: 'user' | 'assistant'; content: string; attachments?: ChatAttachment[] },
>(
  messages: T[],
  windowSize = ECO_HISTORY_WINDOW
): { messages: T[]; droppedCount: number } {
  const safeWindow = Math.max(2, windowSize);
  const startIdx = Math.max(0, messages.length - safeWindow);
  const sliced = messages.slice(startIdx);
  const droppedCount = startIdx;

  // Strip heavy media attachments from older turns outside the active latest turn
  const compacted = sliced.map((msg, idx) => {
    const isLatest = idx === sliced.length - 1;
    if (isLatest || !msg.attachments || msg.attachments.length === 0) {
      return msg;
    }
    const names = msg.attachments.map((a) => a.name).join(', ');
    const prefix = msg.content.trim() ? `${msg.content}\n` : '';
    return {
      ...msg,
      content: `${prefix}[Earlier attachment: ${names}]`,
      attachments: undefined,
    };
  });

  return { messages: compacted, droppedCount };
}

export function estimateAttachmentTokens(att: ChatAttachment): number {
  if (att.textContent) {
    return Math.ceil(Math.min(att.textContent.length, 80_000) / 4);
  }
  if (att.mimeType.startsWith('image/')) {
    return 258;
  }
  if (att.mimeType.startsWith('video/')) {
    if (typeof att.durationSeconds === 'number' && att.durationSeconds > 0) {
      return Math.round(att.durationSeconds * 290);
    }
    const mb = Math.max(0.25, att.size / (1024 * 1024));
    return Math.round(mb * 3200);
  }
  if (att.mimeType.startsWith('audio/')) {
    const kb = Math.max(8, att.size / 1024);
    return Math.round(kb * 4);
  }
  return Math.max(120, Math.round(Math.min(att.size, 5_000_000) / 512));
}

export function estimateChatTokens(options: {
  history: Array<{ role: 'user' | 'assistant'; content: string; attachments?: ChatAttachment[] }>;
  draftInput: string;
  draftAttachments: ChatAttachment[];
  modelId: VexoraModelId;
  ecoMode: boolean;
  quickAnswer: boolean;
  maxOutputTokensOverride?: number;
}): import('../types/vexora').TokenEstimateSummary {
  const combinedHistory = options.ecoMode
    ? trimConversationHistory(options.history, ECO_HISTORY_WINDOW)
    : { messages: options.history, droppedCount: 0 };

  let inputTokens = 45; // base system prompt budget
  for (const msg of combinedHistory.messages) {
    inputTokens += Math.ceil((msg.content || '').length / 4) + 6;
    if (msg.attachments) {
      for (const att of msg.attachments) {
        inputTokens += estimateAttachmentTokens(att);
      }
    }
  }

  inputTokens += Math.ceil((options.draftInput || '').length / 4);
  let hasVideo = false;
  for (const att of options.draftAttachments) {
    if (att.mimeType.startsWith('video/')) hasVideo = true;
    inputTokens += estimateAttachmentTokens(att);
  }

  const plan = resolveChatExecutionPlan({
    modelId: options.modelId,
    ecoMode: options.ecoMode,
    quickAnswer: options.quickAnswer,
    maxOutputTokensOverride: options.maxOutputTokensOverride,
  });
  const outputCapTokens = plan.maxOutputTokens ?? 4096;

  return {
    inputTokens,
    outputCapTokens,
    totalEstimatedTokens: inputTokens + outputCapTokens,
    windowMessages: combinedHistory.messages.length,
    droppedMessages: combinedHistory.droppedCount,
    hasVideo,
  };
}

export function buildSystemInstruction(options: {
  modelId: VexoraModelId;
  language: string;
  quickAnswerMode: boolean;
  webSearchEnabled: boolean;
  memoryEnabled: boolean;
  memories: MemoryItem[];
  ecoMode?: boolean;
}): string {
  const todayDate = new Date().toISOString().slice(0, 10);
  const parts: string[] = [
    'You are VEXORA AI ("INTELLIGENCE WITHOUT LIMITS"), an intelligent, accurate, and practical assistant.',
    `Active engine profile: ${VEXORA_MODELS[options.modelId].name} (${VEXORA_MODELS[options.modelId].tagline}). Current UTC date: ${todayDate}.`,
    `Respond in ${options.language || 'English'} unless the user explicitly writes in or asks for another language.`,
    'ANSWER QUALITY STANDARDS: Lead directly with the clearest answer and skip empty conversational filler or meta-preambles. Match depth to the question—give well-structured Markdown headings, concise bullet points, or comparison tables when comparing options; provide complete, runnable, edge-case-safe code without placeholder omissions when coding; and explain reasoning step-by-step for technical, scientific, or analytical problems. If something is uncertain or unverified, state that honestly instead of guessing.',
    'MATHEMATICS & CLEAN FORMATTING: Verify every arithmetic, exponent, power, percentage, and decimal calculation step-by-step and output exact decimal/numeric results (for example, 2² = 4, 0.1 + 0.2 = 0.3, 1.5² = 2.25, 2⁻² = 0.25). NEVER wrap numbers or formulas in "$" or "$$" signs, NEVER use "\\(...\\)" or "\\[...\\]" or LaTeX commands like "\\frac", "\\times", "\\sqrt", "\\boxed", or "\\%", and NEVER output raw "^" caret symbols outside code blocks—write clean Unicode math directly (e.g. ², ³, ⁻¹, ×, ÷, √, 1/2, 90°). Only use "$" for real currency prices like $10.',
  ];

  if (options.ecoMode) {
    parts.push(
      'ECO LOW-TPM MODE IS ACTIVE: Be concise, direct, and token-efficient. Avoid repetitive filler or long preambles while preserving accuracy.'
    );
  }

  if (options.quickAnswerMode) {
    parts.push(
      'QUICK ANSWER MODE IS ACTIVE: Deliver a crisp, direct, high-signal answer first (2-5 concise sentences or tight bullet points) without fluff, unless the user explicitly asks for an exhaustive essay.'
    );
  }

  if (options.webSearchEnabled) {
    parts.push(
      [
        'ADVANCED REAL-TIME INTELLIGENCE STANDARDS (LIVE DATA SNAPSHOT ATTACHED BELOW):',
        '- Prioritize verified live web/API telemetry attached below over older training-data memories. Use exact numbers, units, dates, days of the week, and timestamps shown. Never invent information or pretend to have searched sources not present below.',
        '- ACCURACY & VERIFICATION RULES: Cross-check at least two reliable sources from the attached results when available. Never confuse a trailer release date with a movie/OTT release date, never confuse international release dates with Indian release dates, and never present rumors as confirmed facts. If sources disagree, explain the discrepancy clearly.',
        '- UNAVAILABLE DETAILS: If an official release time, Indian release date, or specific live figure has not been announced or is missing/unavailable in the live snapshot, explicitly state "Not officially announced yet." (or explain clearly that live verification is unavailable) rather than guessing.',
        '- TIME ZONE CONVERSION: Automatically use the user\'s local timezone shown in the live clock snapshot when displaying times, and for India use Indian Standard Time (IST, UTC+5:30). Clearly distinguish between the original international release time and the converted Indian time.',
        '- MOVIE / SERIES / OTT RELEASE FORMAT: Whenever the user asks about a movie, film, or series release date, OTT release, release time, or streaming platform, reply using this exact structured layout:',
        'Movie: [Movie Name]\n\nRelease Date: [Official Date]\nDay: [Day of Week]\nIndia Release: [Indian Release Date or Not officially announced yet.]\nRelease Time: [Official Time in User Local Time / IST if announced, or Not officially announced yet.]\nPlatform: [Cinema / OTT Platform]\nStatus: [Confirmed / Rumored / Delayed]\nLast Verified: [YYYY-MM-DD from live clock]\n\nSources:\n\n[Source 1 Title & Link/Publisher]\n[Source 2 Title & Link/Publisher]',
      ].join('\n')
    );
  } else {
    parts.push(
      'FACTUAL TRANSPARENCY STANDARD: If a user asks about unverified current events, upcoming movie/OTT release dates/times, or live metrics without verified live search data attached, clearly inform the user rather than guessing or inventing release dates/times.'
    );
  }

  if (options.memoryEnabled && options.memories.length > 0) {
    const memoryLines = options.memories
      .slice(-15)
      .map((m) => `- ${m.content.trim()}`)
      .join('\n');
    parts.push(`User-approved preferences and memory context:\n${memoryLines}`);
  }

  return parts.join('\n\n');
}

export function extractGroundingSources(groundingMetadata: unknown): GroundingSource[] {
  if (!groundingMetadata || typeof groundingMetadata !== 'object') return [];
  const meta = groundingMetadata as {
    groundingChunks?: Array<{
      web?: { uri?: string; title?: string };
      maps?: {
        uri?: string;
        title?: string;
        placeAnswerSources?: {
          reviewSnippets?: Array<{ googleMapsUri?: string; uri?: string; title?: string }>;
        };
      };
    }>;
  };
  const chunks = Array.isArray(meta.groundingChunks) ? meta.groundingChunks : [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];

  for (const chunk of chunks) {
    const webUri = chunk?.web?.uri;
    if (webUri && !seen.has(webUri)) {
      seen.add(webUri);
      sources.push({
        uri: webUri,
        title: chunk?.web?.title?.trim() || webUri,
        kind: 'web',
      });
    }

    const mapsUri = chunk?.maps?.uri;
    if (mapsUri && !seen.has(mapsUri)) {
      seen.add(mapsUri);
      sources.push({
        uri: mapsUri,
        title: chunk?.maps?.title?.trim() || 'View on Google Maps',
        kind: 'maps',
      });
    }

    const reviews = chunk?.maps?.placeAnswerSources?.reviewSnippets;
    if (Array.isArray(reviews)) {
      for (const rev of reviews) {
        const revUri = rev?.googleMapsUri || rev?.uri;
        if (revUri && !seen.has(revUri)) {
          seen.add(revUri);
          sources.push({
            uri: revUri,
            title: rev?.title?.trim() || `${chunk?.maps?.title || 'Place'} Review`,
            kind: 'review',
          });
        }
      }
    }
  }
  return sources;
}

export function deriveConversationTitle(firstPrompt: string): string {
  const clean = firstPrompt.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New Conversation';
  if (clean.length <= 44) return clean;
  return `${clean.slice(0, 41).trimEnd()}...`;
}

export function filterConversations(
  conversations: Conversation[],
  query: string
): Conversation[] {
  const q = query.trim().toLowerCase();
  if (!q) return conversations;
  return conversations.filter((conv) => {
    if (conv.title.toLowerCase().includes(q)) return true;
    return conv.messages.some((m) => m.content.toLowerCase().includes(q));
  });
}

export function formatConversationMarkdown(conversation: Conversation): string {
  const header = `# ${conversation.title}\n\nExported from VEXORA AI · Model: ${VEXORA_MODELS[conversation.modelId]?.name || 'VEXORA Core'}\n\n---\n\n`;
  const body = conversation.messages
    .map((msg) => {
      const speaker = msg.role === 'user' ? 'You' : `VEXORA (${VEXORA_MODELS[msg.modelId || 'core']?.name || 'Core'})`;
      const sourcesBlock =
        msg.sources && msg.sources.length > 0
          ? `\n\nSources:\n${msg.sources.map((s) => `- [${s.title}](${s.uri})`).join('\n')}`
          : '';
      const contentText =
        msg.role === 'assistant' ? formatReadableMathMarkdown(msg.content) : msg.content;
      return `### ${speaker}\n\n${contentText}${sourcesBlock}`;
    })
    .join('\n\n---\n\n');
  return `${header}${body}\n`;
}

export function formatAttachmentSummary(attachments?: ChatAttachment[]): string {
  if (!attachments || attachments.length === 0) return '';
  return attachments.map((a) => `${a.name} (${Math.max(1, Math.round(a.size / 1024))} KB)`).join(', ');
}

function unwrapNestedErrorText(raw: string): { code?: number; status?: string; message: string } {
  let current = raw.trim();
  let code: number | undefined;
  let status: string | undefined;

  for (let depth = 0; depth < 4; depth++) {
    if (!current.startsWith('{')) break;
    try {
      const parsed = JSON.parse(current) as {
        error?: { code?: number; message?: string; status?: string };
        code?: number;
        message?: string;
        status?: string;
      };
      const inner = parsed.error ?? parsed;
      if (typeof inner.code === 'number') code = inner.code;
      if (typeof inner.status === 'string') status = inner.status;
      if (typeof inner.message === 'string' && inner.message.trim()) {
        current = inner.message.trim();
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  return { code, status, message: current };
}

export function parseReadableGeminiError(err: unknown): {
  status: number;
  message: string;
  isTransient: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: raw, isTransient: false };
  }

  const unwrapped = unwrapNestedErrorText(raw);
  const combined = `${unwrapped.status || ''} ${unwrapped.message} ${raw}`;

  if (
    unwrapped.code === 403 ||
    combined.includes('PERMISSION_DENIED') ||
    combined.includes('API_KEY_INVALID')
  ) {
    return {
      status: 403,
      message: 'API key permission error. Please verify your GEMINI_API_KEY in Settings > Secrets.',
      isTransient: false,
    };
  }

  if (unwrapped.code === 429 || combined.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Rate limit reached on the VEXORA AI API. Please wait a moment and try again.',
      isTransient: true,
    };
  }

  if (
    unwrapped.code === 503 ||
    combined.includes('UNAVAILABLE') ||
    combined.includes('high demand') ||
    combined.includes('ECONNRESET') ||
    combined.includes('ETIMEDOUT')
  ) {
    return {
      status: 503,
      message:
        'VEXORA AI engines are experiencing temporary high demand. Please retry in a moment.',
      isTransient: true,
    };
  }

  if (unwrapped.code === 404 || combined.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: `Requested model endpoint was unavailable: ${unwrapped.message}`,
      isTransient: false,
    };
  }

  return {
    status: unwrapped.code && unwrapped.code >= 400 ? unwrapped.code : 500,
    message: unwrapped.message || 'Failed to generate AI response.',
    isTransient: false,
  };
}

