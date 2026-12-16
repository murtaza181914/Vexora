import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AudioLines,
  Camera,
  Check,
  Copy,
  Download,
  FileAudio,
  GitBranch,
  Layers,
  Mic,
  MicOff,
  Paperclip,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Scale,
  Send,
  Sparkles,
  Square,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import type { ChatAttachment } from '../types/vexora';
import { processFileToAttachment } from '../utils/mediaAttachments';
import { formatPlainReadableText, formatReadableMathMarkdown } from '../utils/mathEngine';
import { copyTextToClipboard } from '../utils/clipboard';
import { CameraCaptureModal } from './CameraCaptureModal';

type LabTab = 'live' | 'speech' | 'decisions' | 'interactions' | 'embeddings';

interface VoiceItem {
  name?: string;
  voice_id?: string;
  display_name?: string;
  gender?: string;
  language_code?: string;
}

interface DecisionQuestionDraft {
  id: string;
  key: string;
  type: 'noul' | 'choice' | 'score';
  instructions: string;
  choicesText: string;
  minScore: number;
  maxScore: number;
}

interface InteractionTurn {
  id: string;
  prompt: string;
  response: string;
  thinkingLevel: string;
  model: string;
  outputs?: Array<{ index: number; type: string; text?: string; summary?: string }>;
}

const DEFAULT_VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'];

const TARGET_LANGUAGES = [
  { code: 'es', label: 'Spanish (es)' },
  { code: 'fr', label: 'French (fr)' },
  { code: 'de', label: 'German (de)' },
  { code: 'ja', label: 'Japanese (ja)' },
  { code: 'hi', label: 'Hindi (hi)' },
  { code: 'ar', label: 'Arabic (ar)' },
  { code: 'zh', label: 'Chinese (zh)' },
  { code: 'pt', label: 'Portuguese (pt)' },
  { code: 'ko', label: 'Korean (ko)' },
  { code: 'en', label: 'English (en)' },
];

function float32ToInt16Base64(input: Float32Array): string {
  const int16 = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const clamped = Math.max(-1, Math.min(1, input[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(new ArrayBuffer(int16.length * 4));
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export const GeminiFreeStudio: React.FC = () => {
  const [activeTab, setActiveTab] = useState<LabTab>('live');

  // Shared Camera Modal state for Decisions & Embeddings tabs
  const [cameraModalTarget, setCameraModalTarget] = useState<'decisions' | 'embeddings' | null>(null);

  // =================== TAB 1: LIVE API ===================
  const [liveMode, setLiveMode] = useState<'chat' | 'translate' | 'transcribe'>('chat');
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveConnecting, setLiveConnecting] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveVoice, setLiveVoice] = useState('Zephyr');
  const [availableVoices, setAvailableVoices] = useState<VoiceItem[]>([]);
  const [liveThinking, setLiveThinking] = useState<'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH'>('MINIMAL');
  const [liveTargetLang, setLiveTargetLang] = useState('es');
  const [liveSystemPrompt, setLiveSystemPrompt] = useState(
    'You are VEXORA Live, a futuristic, concise voice and vision assistant.'
  );
  const [proactiveVideo, setProactiveVideo] = useState(true);
  const [cameraVisionOn, setCameraVisionOn] = useState(false);
  const [liveStatusLabel, setLiveStatusLabel] = useState<'IDLE' | 'IN_PROGRESS'>('IDLE');
  const [liveLogs, setLiveLogs] = useState<
    Array<{ id: string; role: 'user' | 'model' | 'tool' | 'interim'; text: string }>
  >([]);
  const [liveInterim, setLiveInterim] = useState('');
  const [liveTextInput, setLiveTextInput] = useState('');
  const [contextUpdateText, setContextUpdateText] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const videoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/gemini/voices')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { voices?: VoiceItem[] } | null) => {
        if (active && data?.voices && data.voices.length > 0) {
          setAvailableVoices(data.voices);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const stopPlaybackQueue = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current.clear();
    if (playCtxRef.current) {
      nextStartTimeRef.current = playCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    if (videoTimerRef.current) {
      window.clearInterval(videoTimerRef.current);
      videoTimerRef.current = null;
    }
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach((t) => t.stop());
      videoStreamRef.current = null;
    }
    if (videoElRef.current) {
      videoElRef.current.srcObject = null;
    }
    setCameraVisionOn(false);
  }, []);

  const disconnectLive = useCallback(() => {
    stopCameraStream();
    if (micProcessorRef.current) {
      try {
        micProcessorRef.current.disconnect();
      } catch {
        // ignore
      }
      micProcessorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current) {
      void micCtxRef.current.close().catch(() => undefined);
      micCtxRef.current = null;
    }
    stopPlaybackQueue();
    if (playCtxRef.current) {
      void playCtxRef.current.close().catch(() => undefined);
      playCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setLiveConnected(false);
    setLiveConnecting(false);
    setLiveStatusLabel('IDLE');
  }, [stopCameraStream, stopPlaybackQueue]);

  useEffect(() => {
    return () => {
      disconnectLive();
    };
  }, [disconnectLive]);

  const schedulePcmAudio = useCallback((base64Audio: string) => {
    const float32 = base64PcmToFloat32(base64Audio);
    if (float32.length === 0) return;

    if (!playCtxRef.current || playCtxRef.current.state === 'closed') {
      playCtxRef.current = new AudioContext({ sampleRate: 24000 });
      nextStartTimeRef.current = playCtxRef.current.currentTime;
    }
    const ctx = playCtxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
    };
  }, []);

  const toggleLiveCamera = async () => {
    if (cameraVisionOn) {
      stopCameraStream();
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setLiveError('Start the Live session first before enabling camera vision.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'environment' },
        audio: false,
      });
      videoStreamRef.current = stream;
      setCameraVisionOn(true);

      window.setTimeout(() => {
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          void videoElRef.current.play().catch(() => undefined);
        }
      }, 40);

      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');

      // Send <= 1 FPS JPEG frames per Gemini Live API guidelines
      videoTimerRef.current = window.setInterval(() => {
        const video = videoElRef.current;
        const ws = wsRef.current;
        if (!video || !ctx || !ws || ws.readyState !== WebSocket.OPEN) return;
        if (video.videoWidth === 0 || video.videoHeight === 0) return;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const jpegUrl = canvas.toDataURL('image/jpeg', 0.72);
        const base64 = jpegUrl.split(',')[1];
        if (base64) {
          ws.send(JSON.stringify({ video: base64 }));
        }
      }, 1000);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to start camera stream.');
      stopCameraStream();
    }
  };

  const connectLive = async () => {
    disconnectLive();
    setLiveError(null);
    setLiveConnecting(true);
    setLiveLogs([]);
    setLiveInterim('');

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      micStreamRef.current = micStream;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        mode: liveMode,
        voice: liveVoice,
        thinking: liveThinking,
        targetLang: liveTargetLang,
        proactiveVideo: String(proactiveVideo),
        systemInstruction: liveSystemPrompt,
      });

      const ws = new WebSocket(`${proto}//${window.location.host}/ws/live?${qs.toString()}`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            text?: string;
            audio?: string;
            status?: 'IN_PROGRESS' | 'IDLE';
            name?: string;
            summary?: string;
            error?: string;
          };

          if (msg.type === 'ready') {
            setLiveConnecting(false);
            setLiveConnected(true);
          } else if (msg.type === 'audio' && msg.audio) {
            schedulePcmAudio(msg.audio);
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
          } else if (msg.type === 'interaction_status' && msg.status) {
            setLiveStatusLabel(msg.status);
          } else if (msg.type === 'input_transcript' && msg.text) {
            setLiveLogs((prev) => [
              ...prev.slice(-40),
              { id: `u-${Date.now()}-${Math.random()}`, role: 'user', text: msg.text! },
            ]);
          } else if (msg.type === 'output_transcript' && msg.text) {
            setLiveLogs((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === 'model') {
                return [...prev.slice(0, -1), { ...last, text: `${last.text}${msg.text}` }];
              }
              return [
                ...prev.slice(-40),
                { id: `m-${Date.now()}-${Math.random()}`, role: 'model', text: msg.text! },
              ];
            });
          } else if (msg.type === 'interim_transcript' && msg.text) {
            setLiveInterim(msg.text);
          } else if (msg.type === 'transcript' && msg.text) {
            setLiveInterim('');
            setLiveLogs((prev) => [
              ...prev.slice(-40),
              { id: `t-${Date.now()}-${Math.random()}`, role: 'user', text: msg.text! },
            ]);
          } else if (msg.type === 'tool_call' && msg.name) {
            setLiveLogs((prev) => [
              ...prev.slice(-40),
              {
                id: `tool-${Date.now()}-${Math.random()}`,
                role: 'tool',
                text: `${msg.name}: ${msg.summary || 'completed'}`,
              },
            ]);
          } else if (msg.type === 'error') {
            setLiveError(msg.error || 'Live stream encountered an error.');
          } else if (msg.type === 'closed') {
            setLiveConnected(false);
            setLiveConnecting(false);
          }
        } catch {
          // ignore malformed event
        }
      };

      ws.onerror = () => {
        setLiveError('WebSocket connection error.');
        disconnectLive();
      };

      ws.onclose = () => {
        setLiveConnected(false);
        setLiveConnecting(false);
      };

      // Capture 16kHz PCM audio continuously once WS opens
      const micCtx = new AudioContext({ sampleRate: 16000 });
      micCtxRef.current = micCtx;
      const source = micCtx.createMediaStreamSource(micStream);
      const processor = micCtx.createScriptProcessor(4096, 1, 1);
      micProcessorRef.current = processor;

      processor.onaudioprocess = (e) => {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const channel = e.inputBuffer.getChannelData(0);
        const pcmBase64 = float32ToInt16Base64(channel);
        wsRef.current.send(JSON.stringify({ audio: pcmBase64 }));
      };

      source.connect(processor);
      processor.connect(micCtx.destination);
    } catch (err) {
      setLiveError(
        err instanceof Error
          ? err.message
          : 'Microphone access is required for VEXORA Live Audio.'
      );
      disconnectLive();
    }
  };

  // =================== TAB 2: SPEECH & PODCAST + TRANSCRIBE ===================
  const [ttsMode, setTtsMode] = useState<'voice-design' | 'standard' | 'dual-speaker'>('voice-design');
  const [ttsVoice, setTtsVoice] = useState('Kore');
  const [ttsStyle, setTtsStyle] = useState('Warm, expressive, futuristic studio narrator');
  const [ttsScript, setTtsScript] = useState(
    'Welcome to VEXORA Studio! <breath> With VEXORA Voice 3.8, you can shape delivery style and add natural pauses or <laugh> subtle vocal reactions.'
  );
  const [speakerA, setSpeakerA] = useState({
    name: 'Alex',
    voice: 'Puck',
    style: 'Curious, upbeat tech host',
  });
  const [speakerB, setSpeakerB] = useState({
    name: 'Sam',
    voice: 'Kore',
    style: 'Thoughtful systems architect',
  });
  const [dialogueTurns, setDialogueTurns] = useState<Array<{ id: string; speaker: 'A' | 'B'; text: string }>>([
    {
      id: 'turn-1',
      speaker: 'A',
      text: 'Have you tested multimodal embeddings with video clips yet?',
    },
    {
      id: 'turn-2',
      speaker: 'B',
      text: '|yeah| Comparing video scenes directly against text queries in one vector space works remarkably well.',
    },
  ]);
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [ttsGenerating, setTtsGenerating] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);

  const [transcribeRecording, setTranscribeRecording] = useState(false);
  const [transcribeRunning, setTranscribeRunning] = useState(false);
  const [transcribeResult, setTranscribeResult] = useState('');
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const transcribeRecRef = useRef<MediaRecorder | null>(null);
  const transcribeChunksRef = useRef<Blob[]>([]);

  const handleGenerateSpeech = async (e: React.FormEvent) => {
    e.preventDefault();
    setTtsGenerating(true);
    setTtsError(null);
    if (ttsAudioUrl) {
      URL.revokeObjectURL(ttsAudioUrl);
      setTtsAudioUrl(null);
    }

    try {
      const res = await fetch('/api/gemini/tts-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: ttsMode,
          text: ttsScript,
          voiceName: ttsVoice,
          stylePrompt: ttsStyle,
          speakerA,
          speakerB,
          dialogueTurns: dialogueTurns.map((t) => ({ speaker: t.speaker, text: t.text })),
        }),
      });
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string; error?: string };
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Failed to synthesize audio.');
      }
      const bin = atob(data.audioBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
      setTtsAudioUrl(URL.createObjectURL(blob));
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : 'TTS request failed.');
    } finally {
      setTtsGenerating(false);
    }
  };

  const runTranscribeBlob = async (blob: Blob) => {
    setTranscribeRunning(true);
    setTranscribeError(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Unable to read audio file.'));
        reader.readAsDataURL(blob);
      });
      const base64 = dataUrl.split(',')[1] || '';
      const res = await fetch('/api/gemini/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: blob.type || 'audio/webm',
        }),
      });
      const data = (await res.json()) as { transcript?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Transcription failed.');
      setTranscribeResult(data.transcript || '(No speech detected)');
    } catch (err) {
      setTranscribeError(err instanceof Error ? err.message : 'Audio transcription failed.');
    } finally {
      setTranscribeRunning(false);
    }
  };

  const toggleTranscribeMic = async () => {
    if (transcribeRecording) {
      transcribeRecRef.current?.stop();
      setTranscribeRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      transcribeChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) transcribeChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(transcribeChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        void runTranscribeBlob(blob);
      };
      transcribeRecRef.current = recorder;
      recorder.start();
      setTranscribeRecording(true);
    } catch (err) {
      setTranscribeError(err instanceof Error ? err.message : 'Microphone unavailable.');
    }
  };

  // =================== TAB 3: DECISIONS API ===================
  const [decisionInput, setDecisionInput] = useState(
    'Customer feedback: "The dashboard loads very fast and the export saved me an hour, though finding the keyboard shortcuts took a minute."'
  );
  const [decisionAttachment, setDecisionAttachment] = useState<ChatAttachment | null>(null);
  const [decisionQuestions, setDecisionQuestions] = useState<DecisionQuestionDraft[]>([
    {
      id: 'dq-1',
      key: 'is_positive_overall',
      type: 'noul',
      instructions: 'Is the overall sentiment or quality positive?',
      choicesText: '',
      minScore: 1,
      maxScore: 5,
    },
    {
      id: 'dq-2',
      key: 'category',
      type: 'choice',
      instructions: 'Classify the primary topic of this input.',
      choicesText: 'Praise, UX Friction, Bug Report, Feature Request',
      minScore: 1,
      maxScore: 5,
    },
    {
      id: 'dq-3',
      key: 'satisfaction_score',
      type: 'score',
      instructions: 'Rate overall user satisfaction from 1 (very dissatisfied) to 5 (delighted).',
      choicesText: '',
      minScore: 1,
      maxScore: 5,
    },
  ]);
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionResult, setDecisionResult] = useState<{
    answers: Record<string, unknown>;
    usage?: Record<string, unknown>;
  } | null>(null);

  const applyDecisionPreset = (preset: 'feedback' | 'safety' | 'media') => {
    setDecisionResult(null);
    setDecisionError(null);
    if (preset === 'feedback') {
      setDecisionInput(
        'Customer feedback: "The dashboard loads very fast and the export saved me an hour, though finding the keyboard shortcuts took a minute."'
      );
      setDecisionQuestions([
        {
          id: 'dq-f1',
          key: 'is_positive_overall',
          type: 'noul',
          instructions: 'Is the overall sentiment positive?',
          choicesText: '',
          minScore: 1,
          maxScore: 5,
        },
        {
          id: 'dq-f2',
          key: 'category',
          type: 'choice',
          instructions: 'Primary feedback category.',
          choicesText: 'Praise, UX Friction, Bug Report, Feature Request',
          minScore: 1,
          maxScore: 5,
        },
        {
          id: 'dq-f3',
          key: 'satisfaction_score',
          type: 'score',
          instructions: 'Satisfaction score from 1 to 5.',
          choicesText: '',
          minScore: 1,
          maxScore: 5,
        },
      ]);
    } else if (preset === 'safety') {
      setDecisionInput(
        'User post: "Check out this weekend hackathon project — open-source sensor monitor for balcony plants!"'
      );
      setDecisionQuestions([
        {
          id: 'dq-s1',
          key: 'safe_for_community',
          type: 'noul',
          instructions: 'Is this content safe and free of spam or policy violations?',
          choicesText: '',
          minScore: 1,
          maxScore: 5,
        },
        {
          id: 'dq-s2',
          key: 'escalation_tier',
          type: 'choice',
          instructions: 'Moderation routing decision.',
          choicesText: 'Auto-Approve, Soft Review, Urgent Escalation',
          minScore: 1,
          maxScore: 5,
        },
      ]);
    } else {
      setDecisionInput('Evaluate the attached image or video clip for clarity, relevance, and quality.');
      setDecisionQuestions([
        {
          id: 'dq-m1',
          key: 'high_clarity',
          type: 'noul',
          instructions: 'Is the attached media clear, well-framed, and free of severe distortion?',
          choicesText: '',
          minScore: 1,
          maxScore: 10,
        },
        {
          id: 'dq-m2',
          key: 'visual_quality',
          type: 'score',
          instructions: 'Visual and lighting quality score from 1 to 10.',
          choicesText: '',
          minScore: 1,
          maxScore: 10,
        },
      ]);
    }
  };

  const handleDecisionFile = async (files: FileList | File[] | null) => {
    const file = files?.[0];
    if (!file) return;
    setDecisionError(null);
    try {
      const att = await processFileToAttachment(file);
      setDecisionAttachment(att);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Unable to attach file.');
    }
  };

  const handleRunDecisions = async (e: React.FormEvent) => {
    e.preventDefault();
    setDecisionLoading(true);
    setDecisionError(null);
    setDecisionResult(null);

    const payloadQuestions: Record<string, unknown> = {};
    for (const q of decisionQuestions) {
      const key = q.key.trim().replace(/\s+/g, '_');
      if (!key || !q.instructions.trim()) continue;
      if (q.type === 'noul') {
        payloadQuestions[key] = { type: 'noul', instructions: q.instructions.trim() };
      } else if (q.type === 'choice') {
        const choices = q.choicesText
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);
        payloadQuestions[key] = {
          type: 'choice',
          instructions: q.instructions.trim(),
          criteria: { choices: choices.length >= 2 ? choices : ['Option A', 'Option B'] },
        };
      } else {
        payloadQuestions[key] = {
          type: 'score',
          instructions: q.instructions.trim(),
          criteria: { min_score: q.minScore, max_score: q.maxScore },
        };
      }
    }

    try {
      const res = await fetch('/api/gemini/decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputText: decisionInput,
          attachment: decisionAttachment
            ? {
                dataBase64: decisionAttachment.dataBase64,
                fileUri: decisionAttachment.fileUri,
                mimeType: decisionAttachment.mimeType,
              }
            : undefined,
          questions: payloadQuestions,
        }),
      });
      const data = (await res.json()) as {
        answers?: Record<string, unknown>;
        usage?: Record<string, unknown>;
        error?: string;
      };
      if (!res.ok || !data.answers) {
        throw new Error(data.error || 'Decision evaluation failed.');
      }
      setDecisionResult({ answers: data.answers, usage: data.usage });
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Decision request failed.');
    } finally {
      setDecisionLoading(false);
    }
  };

  // =================== TAB 4: INTERACTIONS API ===================
  const [interModel, setInterModel] = useState<'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'>('gemini-4-hydrogen');
  const [interThinking, setInterThinking] = useState<'minimal' | 'low' | 'medium' | 'high' | 'xhigh'>('medium');
  const [interUrlCtx, setInterUrlCtx] = useState(false);
  const [interSystem, setInterSystem] = useState('You are a rigorous systems engineer inside VEXORA Lab.');
  const [interSchemaText, setInterSchemaText] = useState('');
  const [interPrompt, setInterPrompt] = useState('');
  const [prevInteractionId, setPrevInteractionId] = useState<string | null>(null);
  const [interTurns, setInterTurns] = useState<InteractionTurn[]>([]);
  const [interLoading, setInterLoading] = useState(false);
  const [interError, setInterError] = useState<string | null>(null);

  const handleRunInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interPrompt.trim()) return;
    setInterLoading(true);
    setInterError(null);

    let parsedSchema: Record<string, unknown> | null = null;
    if (interSchemaText.trim()) {
      try {
        parsedSchema = JSON.parse(interSchemaText.trim()) as Record<string, unknown>;
      } catch {
        setInterError('JSON Schema must be valid JSON.');
        setInterLoading(false);
        return;
      }
    }

    try {
      const res = await fetch('/api/gemini/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: interPrompt,
          model: interModel,
          thinkingLevel: interModel === 'gemini-3.5-flash-lite' ? 'minimal' : interThinking,
          previousInteractionId: prevInteractionId || undefined,
          systemInstruction: interSystem,
          useUrlContext: interUrlCtx,
          responseFormatJson: parsedSchema,
        }),
      });
      const data = (await res.json()) as {
        id?: string;
        model?: string;
        thinkingLevel?: string;
        outputText?: string;
        outputs?: Array<{ index: number; type: string; text?: string; summary?: string }>;
        error?: string;
      };
      if (!res.ok || !data.id) {
        throw new Error(data.error || 'Interaction request failed.');
      }
      setPrevInteractionId(data.id);
      setInterTurns((prev) => [
        ...prev,
        {
          id: data.id!,
          prompt: interPrompt,
          response: data.outputText || '(No text output)',
          thinkingLevel: data.thinkingLevel || interThinking,
          model: data.model || interModel,
          outputs: data.outputs,
        },
      ]);
      setInterPrompt('');
    } catch (err) {
      setInterError(err instanceof Error ? err.message : 'Interactions API call failed.');
    } finally {
      setInterLoading(false);
    }
  };

  // =================== TAB 5: MULTIMODAL EMBEDDINGS ===================
  const [embedQueryText, setEmbedQueryText] = useState(
    'Futuristic electric vehicle gliding through a neon-lit rainy street at dusk'
  );
  const [embedAttachment, setEmbedAttachment] = useState<ChatAttachment | null>(null);
  const [embedCandidatesText, setEmbedCandidatesText] = useState(
    [
      'Autonomous urban mobility showcase in night rain cinematography',
      'Traditional Italian sourdough bread baking recipe in a wood oven',
      'Cyberpunk city skyline reflections on wet asphalt with sleek EV',
      'Quarterly enterprise cloud infrastructure cost breakdown spreadsheet',
    ].join('\n')
  );
  const [embedLoading, setEmbedLoading] = useState(false);
  const [embedError, setEmbedError] = useState<string | null>(null);
  const [embedResult, setEmbedResult] = useState<{
    dimensions: number;
    queryPreview: number[];
    rankedCandidates: Array<{ text: string; similarity: number; preview: number[] }>;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleEmbedFile = async (files: FileList | File[] | null) => {
    const file = files?.[0];
    if (!file) return;
    setEmbedError(null);
    try {
      const att = await processFileToAttachment(file);
      setEmbedAttachment(att);
    } catch (err) {
      setEmbedError(err instanceof Error ? err.message : 'Unable to process media file.');
    }
  };

  const handleRunEmbeddings = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmbedLoading(true);
    setEmbedError(null);
    setEmbedResult(null);

    const candidates = embedCandidatesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    try {
      const res = await fetch('/api/gemini/embed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queryText: embedQueryText,
          candidates,
          mediaAttachment: embedAttachment
            ? {
                dataBase64: embedAttachment.dataBase64,
                fileUri: embedAttachment.fileUri,
                mimeType: embedAttachment.mimeType,
                name: embedAttachment.name,
              }
            : undefined,
        }),
      });
      const data = (await res.json()) as {
        dimensions?: number;
        queryPreview?: number[];
        rankedCandidates?: Array<{ text: string; similarity: number; preview: number[] }>;
        error?: string;
      };
      if (!res.ok || !data.dimensions) {
        throw new Error(data.error || 'Embedding computation failed.');
      }
      setEmbedResult({
        dimensions: data.dimensions,
        queryPreview: data.queryPreview || [],
        rankedCandidates: data.rankedCandidates || [],
      });
    } catch (err) {
      setEmbedError(err instanceof Error ? err.message : 'Failed to embed query.');
    } finally {
      setEmbedLoading(false);
    }
  };

  const tabs: Array<{ id: LabTab; label: string; icon: React.ReactNode }> = [
    { id: 'live', label: 'Live Audio & Vision', icon: <Radio className="h-4 w-4" /> },
    { id: 'speech', label: 'Speech & Podcast', icon: <AudioLines className="h-4 w-4" /> },
    { id: 'decisions', label: 'Decisions API', icon: <Scale className="h-4 w-4" /> },
    { id: 'interactions', label: 'Interactions API', icon: <GitBranch className="h-4 w-4" /> },
    { id: 'embeddings', label: 'Multimodal Embeddings', icon: <Layers className="h-4 w-4" /> },
  ];

  const voiceChoices =
    availableVoices.length > 0
      ? availableVoices.map((v) => ({
          id: v.name?.split('/').pop() || v.voice_id || v.display_name || 'Zephyr',
          label: `${v.display_name || v.name?.split('/').pop() || 'Voice'}${v.gender ? ` · ${v.gender}` : ''}`,
        }))
      : DEFAULT_VOICES.map((v) => ({ id: v, label: v }));

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 text-xs text-cyan-600 dark:text-cyan-400 font-medium">
          <Sparkles className="h-3.5 w-3.5" />
          <span>VEXORA Capabilities Lab</span>
          <span aria-hidden="true">·</span>
          <span className="text-slate-500 dark:text-slate-400">
            Live 4 · Voice 3.8 · Decisions 1 · Interactions · Embeddings 2
          </span>
        </div>
        <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          VEXORA Studio &amp; Multimodal Lab
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Experiment directly with real-time audio/video streaming, expressive dual-speaker speech, calibrated zero-token Decisions, stateful Interactions, and multimodal vector search.
        </p>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/80 p-1.5">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white dark:bg-[#0B1224] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* =================== TAB 1: LIVE API =================== */}
      {activeTab === 'live' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 p-1">
                {[
                  { id: 'chat' as const, label: 'Voice & Vision (VEXORA Live 4)' },
                  { id: 'translate' as const, label: 'Interpreter (VEXORA Live Translate)' },
                  { id: 'transcribe' as const, label: 'Live Transcribe (VEXORA 3.5)' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={liveConnected || liveConnecting}
                    onClick={() => setLiveMode(m.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      liveMode === m.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono tabular-nums">
                  {liveConnected ? `Connected · ${liveStatusLabel}` : liveConnecting ? 'Connecting...' : 'Disconnected'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {liveMode !== 'transcribe' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Voice
                  </label>
                  <select
                    value={liveVoice}
                    disabled={liveConnected}
                    onChange={(e) => setLiveVoice(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    {liveMode === 'translate' && <option value="mirror">Mirror Speaker Voice</option>}
                    {voiceChoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {liveMode === 'chat' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Thinking Level (Enables Non-Blocking Tools)
                  </label>
                  <select
                    value={liveThinking}
                    disabled={liveConnected}
                    onChange={(e) =>
                      setLiveThinking(e.target.value as 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH')
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="MINIMAL">MINIMAL (Lowest latency)</option>
                    <option value="LOW">LOW + Tools</option>
                    <option value="MEDIUM">MEDIUM + Tools</option>
                    <option value="HIGH">HIGH + Tools</option>
                  </select>
                </div>
              )}

              {liveMode === 'translate' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Target Language
                  </label>
                  <select
                    value={liveTargetLang}
                    disabled={liveConnected}
                    onChange={(e) => setLiveTargetLang(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {liveMode === 'chat' && (
                <div className="flex items-end">
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 w-full cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={liveConnected}
                      checked={proactiveVideo}
                      onChange={(e) => setProactiveVideo(e.target.checked)}
                    />
                    <span>Proactive Audio &amp; Vision</span>
                  </label>
                </div>
              )}
            </div>

            {liveMode === 'chat' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  System Instruction
                </label>
                <input
                  type="text"
                  value={liveSystemPrompt}
                  disabled={liveConnected}
                  onChange={(e) => setLiveSystemPrompt(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {!liveConnected ? (
                <button
                  type="button"
                  disabled={liveConnecting}
                  onClick={() => void connectLive()}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md disabled:opacity-50 whitespace-nowrap"
                >
                  <Mic className="h-4 w-4" />
                  <span>{liveConnecting ? 'Connecting Live Mic...' : 'Start Live Session'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={disconnectLive}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md whitespace-nowrap"
                >
                  <MicOff className="h-4 w-4" />
                  <span>End Live Session</span>
                </button>
              )}

              {liveMode === 'chat' && liveConnected && (
                <button
                  type="button"
                  onClick={() => void toggleLiveCamera()}
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold whitespace-nowrap ${
                    cameraVisionOn
                      ? 'border-cyan-500 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Video className="h-4 w-4" />
                  <span>{cameraVisionOn ? 'Stop Camera Vision (1 FPS)' : 'Enable Camera Vision'}</span>
                </button>
              )}
            </div>

            {liveError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-600 dark:text-rose-300">
                {liveError}
              </div>
            )}
          </div>

          {cameraVisionOn && (
            <div className="rounded-2xl border border-cyan-500/40 bg-black overflow-hidden max-w-md">
              <video ref={videoElRef} autoPlay playsInline muted className="w-full aspect-video object-cover" />
              <div className="px-3 py-1.5 text-[11px] font-mono text-cyan-300 bg-slate-950">
                Streaming camera frames at 1 FPS to VEXORA Live
              </div>
            </div>
          )}

          {liveConnected && liveMode === 'chat' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!liveTextInput.trim() || !wsRef.current) return;
                  wsRef.current.send(JSON.stringify({ text: liveTextInput.trim() }));
                  setLiveLogs((prev) => [
                    ...prev,
                    { id: `txt-${Date.now()}`, role: 'user', text: liveTextInput.trim() },
                  ]);
                  setLiveTextInput('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={liveTextInput}
                  onChange={(e) => setLiveTextInput(e.target.value)}
                  placeholder="Send live text message..."
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1224] px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-3 py-2 text-xs font-semibold text-white whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!contextUpdateText.trim() || !wsRef.current) return;
                  wsRef.current.send(
                    JSON.stringify({
                      type: 'context_update',
                      systemInstruction: contextUpdateText.trim(),
                    })
                  );
                  setLiveLogs((prev) => [
                    ...prev,
                    {
                      id: `ctx-${Date.now()}`,
                      role: 'tool',
                      text: `Updated context: "${contextUpdateText.trim()}"`,
                    },
                  ]);
                  setContextUpdateText('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={contextUpdateText}
                  onChange={(e) => setContextUpdateText(e.target.value)}
                  placeholder="Mid-session system context update..."
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1224] px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1224] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                >
                  Update Context
                </button>
              </form>
            </div>
          )}

          {/* Live Transcript Log */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-4 min-h-[200px] max-h-80 overflow-y-auto space-y-2">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Live Transcript &amp; Tool Stream
            </p>
            {liveLogs.length === 0 && !liveInterim && (
              <p className="text-xs text-slate-400 py-6 text-center">
                Start a live session and speak into your microphone to see real-time transcripts and responses.
              </p>
            )}
            {liveLogs.map((item) => (
              <div
                key={item.id}
                className={`rounded-xl px-3 py-2 text-xs ${
                  item.role === 'user'
                    ? 'bg-cyan-500/10 text-slate-800 dark:text-slate-100'
                    : item.role === 'tool'
                      ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300 font-mono'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-100'
                }`}
              >
                <span className="font-semibold mr-2">
                  {item.role === 'user' ? 'You:' : item.role === 'tool' ? 'Tool:' : 'VEXORA:'}
                </span>
                <span>{formatPlainReadableText(item.text)}</span>
              </div>
            ))}
            {liveInterim && (
              <div className="rounded-xl px-3 py-2 text-xs bg-slate-100/70 dark:bg-slate-900/70 text-slate-500 italic">
                Interim: {formatPlainReadableText(liveInterim)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================== TAB 2: SPEECH & PODCAST + TRANSCRIBE =================== */}
      {activeTab === 'speech' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Expressive TTS &amp; Dual-Speaker Podcast
              </h2>
              <div className="flex gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1">
                {[
                  { id: 'voice-design' as const, label: 'Voice Design (3.8 Flash)' },
                  { id: 'standard' as const, label: 'Fast (3.8 Lite)' },
                  { id: 'dual-speaker' as const, label: 'Dual-Speaker Podcast' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setTtsMode(m.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                      ttsMode === m.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleGenerateSpeech} className="space-y-4">
              {ttsMode === 'dual-speaker' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                      <p className="text-xs font-semibold text-cyan-600 dark:text-cyan-400">Speaker A</p>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={speakerA.name}
                          onChange={(e) => setSpeakerA((s) => ({ ...s, name: e.target.value }))}
                          placeholder="Name"
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                        />
                        <select
                          value={speakerA.voice}
                          onChange={(e) => setSpeakerA((s) => ({ ...s, voice: e.target.value }))}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs"
                        >
                          {DEFAULT_VOICES.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        value={speakerA.style}
                        onChange={(e) => setSpeakerA((s) => ({ ...s, style: e.target.value }))}
                        placeholder="Style prompt"
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                      />
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                      <p className="text-xs font-semibold text-violet-600 dark:text-violet-400">Speaker B</p>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={speakerB.name}
                          onChange={(e) => setSpeakerB((s) => ({ ...s, name: e.target.value }))}
                          placeholder="Name"
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                        />
                        <select
                          value={speakerB.voice}
                          onChange={(e) => setSpeakerB((s) => ({ ...s, voice: e.target.value }))}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs"
                        >
                          {DEFAULT_VOICES.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        value={speakerB.style}
                        onChange={(e) => setSpeakerB((s) => ({ ...s, style: e.target.value }))}
                        placeholder="Style prompt"
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        Dialogue Turns (supports |yeah|, |mhm|)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDialogueTurns((prev) => [
                            ...prev,
                            {
                              id: `t-${Date.now()}`,
                              speaker: prev.length % 2 === 0 ? 'A' : 'B',
                              text: '',
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-600 dark:text-cyan-400"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Turn</span>
                      </button>
                    </div>
                    {dialogueTurns.map((turn, idx) => (
                      <div key={turn.id} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setDialogueTurns((prev) =>
                              prev.map((t) =>
                                t.id === turn.id ? { ...t, speaker: t.speaker === 'A' ? 'B' : 'A' } : t
                              )
                            )
                          }
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap"
                        >
                          {turn.speaker === 'A' ? speakerA.name || 'A' : speakerB.name || 'B'}
                        </button>
                        <input
                          type="text"
                          value={turn.text}
                          onChange={(e) =>
                            setDialogueTurns((prev) =>
                              prev.map((t) => (t.id === turn.id ? { ...t, text: e.target.value } : t))
                            )
                          }
                          placeholder={`Line ${idx + 1}...`}
                          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
                        />
                        {dialogueTurns.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDialogueTurns((prev) => prev.filter((t) => t.id !== turn.id))
                            }
                            aria-label="Remove turn"
                            className="p-1.5 text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Voice
                      </label>
                      <select
                        value={ttsVoice}
                        onChange={(e) => setTtsVoice(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                      >
                        {DEFAULT_VOICES.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Delivery Style Prompt
                      </label>
                      <input
                        type="text"
                        value={ttsStyle}
                        onChange={(e) => setTtsStyle(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Script Text
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {['<laugh>', '<gasp>', '<breath>', '<sigh>'].map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setTtsScript((prev) => `${prev} ${tag}`)}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 hover:border-cyan-500/60"
                          >
                            + {tag}
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={4}
                      value={ttsScript}
                      onChange={(e) => setTtsScript(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs sm:text-sm"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Outputs 24kHz WAV via {ttsMode === 'standard' ? 'VEXORA Voice Lite' : 'VEXORA Voice Studio'}
                </span>
                <button
                  type="submit"
                  disabled={ttsGenerating}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-md disabled:opacity-50 whitespace-nowrap"
                >
                  <Volume2 className="h-4 w-4" />
                  <span>{ttsGenerating ? 'Synthesizing...' : 'Generate Audio'}</span>
                </button>
              </div>
            </form>

            {ttsError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
                {ttsError}
              </div>
            )}

            {ttsAudioUrl && (
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 space-y-2">
                <audio controls src={ttsAudioUrl} className="w-full" />
                <a
                  href={ttsAudioUrl}
                  download={`vexora-speech-${Date.now()}.wav`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download WAV</span>
                </a>
              </div>
            )}
          </div>

          {/* Audio Transcriber */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Audio Transcriber
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Powered by VEXORA Transcribe 3.5
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void toggleTranscribeMic()}
                disabled={transcribeRunning}
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white ${
                  transcribeRecording ? 'bg-rose-600' : 'bg-slate-900 dark:bg-cyan-600'
                }`}
              >
                {transcribeRecording ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
                <span>{transcribeRecording ? 'Stop & Transcribe' : 'Record Mic Clip'}</span>
              </button>

              <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/60">
                <FileAudio className="h-4 w-4 text-cyan-500" />
                <span>{transcribeRunning ? 'Transcribing...' : 'Upload Audio File'}</span>
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void runTranscribeBlob(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {transcribeError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
                {transcribeError}
              </div>
            )}

            {transcribeResult && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Transcript</span>
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextToClipboard(formatPlainReadableText(transcribeResult)).then((ok) => {
                        if (!ok) return;
                        setCopiedId('transcribe');
                        setTimeout(() => setCopiedId(null), 1500);
                      });
                    }}
                    className="inline-flex items-center gap-1 hover:text-cyan-500"
                  >
                    {copiedId === 'transcribe' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedId === 'transcribe' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                  {formatPlainReadableText(transcribeResult)}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================== TAB 3: DECISIONS API =================== */}
      {activeTab === 'decisions' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  VEXORA Calibrated Decisions
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Calibrated yes/no probabilities, multi-choice distributions, and normalized scores on text, images, videos, PDFs, or audio with zero output tokens.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyDecisionPreset('feedback')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:border-cyan-500/60"
                >
                  Feedback Preset
                </button>
                <button
                  type="button"
                  onClick={() => applyDecisionPreset('safety')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:border-cyan-500/60"
                >
                  Moderation Preset
                </button>
                <button
                  type="button"
                  onClick={() => applyDecisionPreset('media')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:border-cyan-500/60"
                >
                  Camera / Video Audit
                </button>
              </div>
            </div>

            <form onSubmit={handleRunDecisions} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Input Content &amp; Optional Multimodal Media (Image, Video, Audio, PDF)
                </label>
                <textarea
                  rows={3}
                  value={decisionInput}
                  onChange={(e) => setDecisionInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs sm:text-sm"
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:border-cyan-500/50">
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>Upload Image / Video / PDF / Audio</span>
                    <input
                      type="file"
                      accept="image/*,video/*,audio/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const picked = e.target.files ? Array.from(e.target.files) : [];
                        e.target.value = '';
                        if (picked.length > 0) {
                          void handleDecisionFile(picked);
                        }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setCameraModalTarget('decisions')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:border-cyan-500/50"
                  >
                    <Camera className="h-3.5 w-3.5 text-cyan-500" />
                    <span>Camera Snapshot</span>
                  </button>

                  {decisionAttachment && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-700 dark:text-cyan-300">
                      <span className="max-w-[180px] truncate">{decisionAttachment.name}</span>
                      <button
                        type="button"
                        onClick={() => setDecisionAttachment(null)}
                        aria-label="Remove attachment"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Decision Questions
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDecisionQuestions((prev) => [
                        ...prev,
                        {
                          id: `dq-${Date.now()}`,
                          key: `question_${prev.length + 1}`,
                          type: 'noul',
                          instructions: '',
                          choicesText: 'Yes, No, Unclear',
                          minScore: 1,
                          maxScore: 5,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-600 dark:text-cyan-400"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Question</span>
                  </button>
                </div>

                {decisionQuestions.map((q) => (
                  <div
                    key={q.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3"
                  >
                    <input
                      type="text"
                      value={q.key}
                      onChange={(e) =>
                        setDecisionQuestions((prev) =>
                          prev.map((x) => (x.id === q.id ? { ...x, key: e.target.value } : x))
                        )
                      }
                      placeholder="key_name"
                      className="sm:col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono"
                    />
                    <select
                      value={q.type}
                      onChange={(e) =>
                        setDecisionQuestions((prev) =>
                          prev.map((x) =>
                            x.id === q.id
                              ? { ...x, type: e.target.value as 'noul' | 'choice' | 'score' }
                              : x
                          )
                        )
                      }
                      className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                    >
                      <option value="noul">Yes/No (noul)</option>
                      <option value="choice">Choice</option>
                      <option value="score">Score</option>
                    </select>
                    <input
                      type="text"
                      value={q.instructions}
                      onChange={(e) =>
                        setDecisionQuestions((prev) =>
                          prev.map((x) =>
                            x.id === q.id ? { ...x, instructions: e.target.value } : x
                          )
                        )
                      }
                      placeholder="Decision instructions..."
                      className="sm:col-span-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                    <div className="sm:col-span-1 flex justify-end">
                      {decisionQuestions.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDecisionQuestions((prev) => prev.filter((x) => x.id !== q.id))
                          }
                          aria-label="Remove question"
                          className="p-1.5 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {q.type === 'choice' && (
                      <div className="sm:col-span-12">
                        <input
                          type="text"
                          value={q.choicesText}
                          onChange={(e) =>
                            setDecisionQuestions((prev) =>
                              prev.map((x) =>
                                x.id === q.id ? { ...x, choicesText: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Comma-separated choices (e.g. Praise, Bug Report, Feature Request)"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    {q.type === 'score' && (
                      <div className="sm:col-span-12 flex items-center gap-3 text-xs">
                        <label className="flex items-center gap-1.5">
                          <span>Min:</span>
                          <input
                            type="number"
                            value={q.minScore}
                            onChange={(e) =>
                              setDecisionQuestions((prev) =>
                                prev.map((x) =>
                                  x.id === q.id ? { ...x, minScore: Number(e.target.value) } : x
                                )
                              )
                            }
                            className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                          />
                        </label>
                        <label className="flex items-center gap-1.5">
                          <span>Max:</span>
                          <input
                            type="number"
                            value={q.maxScore}
                            onChange={(e) =>
                              setDecisionQuestions((prev) =>
                                prev.map((x) =>
                                  x.id === q.id ? { ...x, maxScore: Number(e.target.value) } : x
                                )
                              )
                            }
                            className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={decisionLoading}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md disabled:opacity-50 whitespace-nowrap"
                >
                  <Scale className="h-4 w-4" />
                  <span>{decisionLoading ? 'Evaluating...' : 'Evaluate Decisions'}</span>
                </button>
              </div>
            </form>

            {decisionError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
                {decisionError}
              </div>
            )}
          </div>

          {decisionResult && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Calibrated Decision Output
                </h3>
                <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  total_output_tokens = {String(decisionResult.usage?.total_output_tokens ?? 0)}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.entries(decisionResult.answers).map(([key, rawVal]) => {
                  const val = (rawVal || {}) as Record<string, unknown>;
                  const confidence = typeof val.confidence === 'number' ? val.confidence : null;
                  const choiceProbs = val.choice_probabilities as Record<string, number> | undefined;
                  return (
                    <div
                      key={key}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                          {key}
                        </span>
                        {confidence !== null && (
                          <span className="text-xs tabular-nums text-slate-500">
                            confidence {(confidence * 100).toFixed(1)}%
                          </span>
                        )}
                      </div>

                      {typeof val.answer === 'string' && (
                        <p className="text-base font-bold text-slate-900 dark:text-white">
                          {val.answer.toUpperCase()}
                          {typeof val.probability === 'number' && (
                            <span className="ml-2 text-xs font-mono tabular-nums text-slate-500">
                              (p = {(val.probability * 100).toFixed(1)}%)
                            </span>
                          )}
                        </p>
                      )}

                      {typeof val.selected_choice === 'string' && (
                        <p className="text-base font-bold text-slate-900 dark:text-white">
                          {val.selected_choice}
                        </p>
                      )}

                      {typeof val.score === 'number' && (
                        <p className="text-base font-bold tabular-nums text-slate-900 dark:text-white">
                          Score: {val.score.toFixed(2)}
                          {typeof val.normalized_score === 'number' && (
                            <span className="ml-2 text-xs font-mono text-slate-500">
                              (normalized {(val.normalized_score * 100).toFixed(1)}%)
                            </span>
                          )}
                        </p>
                      )}

                      {choiceProbs && (
                        <div className="space-y-1 pt-1">
                          {Object.entries(choiceProbs).map(([cName, prob]) => (
                            <div key={cName} className="space-y-0.5">
                              <div className="flex justify-between text-[11px] tabular-nums">
                                <span>{cName}</span>
                                <span>{(prob * 100).toFixed(1)}%</span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-cyan-500 to-violet-500"
                                  style={{ width: `${Math.min(100, Math.max(0, prob * 100))}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================== TAB 4: INTERACTIONS API =================== */}
      {activeTab === 'interactions' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Stateful Interactions API (ai.interactions.create)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Server-managed conversation memory via previous_interaction_id, configurable thinking_level, Search/URL tools, and JSON Schema enforcement.
                </p>
              </div>
              {prevInteractionId && (
                <button
                  type="button"
                  onClick={() => {
                    setPrevInteractionId(null);
                    setInterTurns([]);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:border-cyan-500/60"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Thread</span>
                </button>
              )}
            </div>

            <form onSubmit={handleRunInteraction} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Model
                  </label>
                  <select
                    value={interModel}
                    onChange={(e) =>
                      setInterModel(e.target.value as 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite')
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    <option value="gemini-4-hydrogen">VEXORA Core (Flagship)</option>
                    <option value="gemini-3.5-flash-lite">VEXORA Swift (Ultra-Fast)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Thinking Level
                  </label>
                  <select
                    value={interModel === 'gemini-3.5-flash-lite' ? 'minimal' : interThinking}
                    disabled={interModel === 'gemini-3.5-flash-lite'}
                    onChange={(e) =>
                      setInterThinking(
                        e.target.value as 'minimal' | 'low' | 'medium' | 'high' | 'xhigh'
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs disabled:opacity-50"
                  >
                    {interModel === 'gemini-3.5-flash-lite' ? (
                      <option value="minimal">minimal</option>
                    ) : (
                      <>
                        <option value="low">low</option>
                        <option value="medium">medium</option>
                        <option value="high">high</option>
                        <option value="xhigh">xhigh</option>
                      </>
                    )}
                  </select>
                </div>

                <div className="flex items-end gap-3">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={interUrlCtx}
                      onChange={(e) => setInterUrlCtx(e.target.checked)}
                    />
                    <span>url_context</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={interSystem}
                  onChange={(e) => setInterSystem(e.target.value)}
                  placeholder="Optional system instruction..."
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={interSchemaText}
                  onChange={(e) => setInterSchemaText(e.target.value)}
                  placeholder='Optional JSON Schema (e.g. {"type":"object","properties":{"summary":{"type":"string"}}})'
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono"
                />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={interPrompt}
                  onChange={(e) => setInterPrompt(e.target.value)}
                  placeholder={
                    prevInteractionId
                      ? `Continue thread (${prevInteractionId.slice(0, 14)}...)`
                      : 'Start a stateful interaction...'
                  }
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-xs sm:text-sm"
                />
                <button
                  type="submit"
                  disabled={interLoading || !interPrompt.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{interLoading ? 'Running...' : 'Run Interaction'}</span>
                </button>
              </div>
            </form>

            {interError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
                {interError}
              </div>
            )}
          </div>

          {interTurns.length > 0 && (
            <div className="space-y-3">
              {interTurns.map((turn) => (
                <div
                  key={turn.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {turn.prompt}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px]">
                        {turn.model === 'gemini-3.5-flash-lite' ? 'VEXORA Swift' : 'VEXORA Core'} · thinking={turn.thinkingLevel}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void copyTextToClipboard(formatPlainReadableText(turn.response)).then((ok) => {
                            if (!ok) return;
                            setCopiedId(turn.id);
                            setTimeout(() => setCopiedId((curr) => (curr === turn.id ? null : curr)), 1800);
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-cyan-500/50 hover:text-cyan-500"
                      >
                        {copiedId === turn.id ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedId === turn.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="vexora-markdown text-sm text-slate-800 dark:text-slate-100">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {formatReadableMathMarkdown(turn.response)}
                    </ReactMarkdown>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================== TAB 5: MULTIMODAL EMBEDDINGS =================== */}
      {activeTab === 'embeddings' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                VEXORA Multimodal Embeddings &amp; Semantic Search
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Embed text, camera photos, uploaded videos, or audio into a unified vector space and rank semantic similarity using cosine distance.
              </p>
            </div>

            <form onSubmit={handleRunEmbeddings} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Query Text and/or Multimodal Media (Image, Video, Audio)
                </label>
                <input
                  type="text"
                  value={embedQueryText}
                  onChange={(e) => setEmbedQueryText(e.target.value)}
                  placeholder="Optional text alongside or instead of media..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-xs sm:text-sm"
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:border-cyan-500/50">
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>Upload Video / Image / Audio</span>
                    <input
                      type="file"
                      accept="video/*,image/*,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const picked = e.target.files ? Array.from(e.target.files) : [];
                        e.target.value = '';
                        if (picked.length > 0) {
                          void handleEmbedFile(picked);
                        }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setCameraModalTarget('embeddings')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:border-cyan-500/50"
                  >
                    <Camera className="h-3.5 w-3.5 text-cyan-500" />
                    <span>Camera Snapshot</span>
                  </button>

                  {embedAttachment && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-700 dark:text-cyan-300">
                      <span className="max-w-[180px] truncate">{embedAttachment.name}</span>
                      <button
                        type="button"
                        onClick={() => setEmbedAttachment(null)}
                        aria-label="Remove media"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Candidate Texts to Rank (one per line, up to 12)
                </label>
                <textarea
                  rows={4}
                  value={embedCandidatesText}
                  onChange={(e) => setEmbedCandidatesText(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs sm:text-sm"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={embedLoading}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md disabled:opacity-50 whitespace-nowrap"
                >
                  <Layers className="h-4 w-4" />
                  <span>{embedLoading ? 'Embedding...' : 'Compute Similarity Ranking'}</span>
                </button>
              </div>
            </form>

            {embedError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
                {embedError}
              </div>
            )}
          </div>

          {embedResult && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Ranked Matches
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {embedResult.dimensions} dimensions · Preview: [{embedResult.queryPreview.slice(0, 6).join(', ')}...]
                </span>
              </div>

              <div className="space-y-2.5">
                {embedResult.rankedCandidates.map((cand, idx) => (
                  <div
                    key={`${idx}-${cand.text.slice(0, 20)}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100">
                        {idx + 1}. {cand.text}
                      </span>
                      <span className="font-mono text-xs font-bold tabular-nums text-cyan-600 dark:text-cyan-400 shrink-0">
                        {(cand.similarity * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-cyan-500 to-violet-500"
                        style={{ width: `${Math.min(100, Math.max(0, cand.similarity * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Camera Snapshot Modal for Decisions & Embeddings */}
      <CameraCaptureModal
        open={cameraModalTarget !== null}
        onClose={() => setCameraModalTarget(null)}
        onAttach={(att) => {
          if (cameraModalTarget === 'decisions') {
            setDecisionAttachment(att);
          } else if (cameraModalTarget === 'embeddings') {
            setEmbedAttachment(att);
          }
          setCameraModalTarget(null);
        }}
        onOpenLiveVision={() => {
          setCameraModalTarget(null);
          setActiveTab('live');
        }}
      />
    </div>
  );
};
