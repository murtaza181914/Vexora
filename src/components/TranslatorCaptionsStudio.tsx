import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Check,
  ClipboardList,
  Copy,
  Download,
  FileAudio,
  Languages,
  Mic,
  MicOff,
  Radio,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { processFileToAttachment } from '../utils/mediaAttachments';

type StudioMode = 'interpreter' | 'captions' | 'audio-file';

interface TranscriptEntry {
  id: string;
  timeLabel: string;
  sourceText: string;
  translatedText?: string;
}

interface MeetingNotesResult {
  summary: string;
  keyDecisions: string[];
  actionItems: string[];
  topics: string[];
}

const TARGET_LANGUAGES = [
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'ja', name: 'Japanese' },
  { code: 'hi', name: 'Hindi' },
  { code: 'ar', name: 'Arabic' },
  { code: 'zh', name: 'Chinese (Mandarin)' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'ko', name: 'Korean' },
  { code: 'en', name: 'English' },
  { code: 'it', name: 'Italian' },
  { code: 'tr', name: 'Turkish' },
  { code: 'ru', name: 'Russian' },
  { code: 'id', name: 'Indonesian' },
  { code: 'nl', name: 'Dutch' },
  { code: 'vi', name: 'Vietnamese' },
];

const CAPTION_LANG_FILTERS = [
  { value: '', label: 'Auto-Detect Any Language' },
  { value: 'en-US', label: 'English (US)' },
  { value: 'es-ES', label: 'Spanish' },
  { value: 'fr-FR', label: 'French' },
  { value: 'de-DE', label: 'German' },
  { value: 'ja-JP', label: 'Japanese' },
  { value: 'hi-IN', label: 'Hindi' },
  { value: 'ar-XA', label: 'Arabic' },
];

const VOICE_OPTIONS = [
  { id: 'mirror', label: 'Mirror Speaker Voice' },
  { id: 'Zephyr', label: 'Zephyr (Warm)' },
  { id: 'Kore', label: 'Kore (Balanced)' },
  { id: 'Puck', label: 'Puck (Bright)' },
  { id: 'Charon', label: 'Charon (Measured)' },
  { id: 'Fenrir', label: 'Fenrir (Crisp)' },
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
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(new ArrayBuffer(int16.length * 4));
  for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;
  return float32;
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const TranslatorCaptionsStudio: React.FC = () => {
  const [studioMode, setStudioMode] = useState<StudioMode>('interpreter');

  // Interpreter & Captions Live Session State
  const [targetLang, setTargetLang] = useState('es');
  const [voiceOption, setVoiceOption] = useState('mirror');
  const [glossaryHint, setGlossaryHint] = useState('');
  const [captionLangFilter, setCaptionLangFilter] = useState('');
  const [stageCaptions, setStageCaptions] = useState(true);

  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [interimText, setInterimText] = useState('');

  // File / Clip Transcription + Dubbing State
  const [audioFileName, setAudioFileName] = useState('');
  const [audioBase64, setAudioBase64] = useState('');
  const [audioMimeType, setAudioMimeType] = useState('audio/webm');
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [clipRecording, setClipRecording] = useState(false);
  const [clipTranscribing, setClipTranscribing] = useState(false);
  const [clipTranscript, setClipTranscript] = useState('');
  const [translatedClipText, setTranslatedClipText] = useState('');
  const [translatingText, setTranslatingText] = useState(false);
  const [dubAudioUrl, setDubAudioUrl] = useState<string | null>(null);
  const [dubLoading, setDubLoading] = useState(false);

  // Structured Meeting Notes State
  const [notesLoading, setNotesLoading] = useState(false);
  const [meetingNotes, setMeetingNotes] = useState<MeetingNotesResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const clipChunksRef = useRef<Blob[]>([]);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const targetLangName = useMemo(
    () => TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang,
    [targetLang]
  );

  useEffect(() => {
    if (!isConnected) return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isConnected]);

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

  const disconnectSession = useCallback(() => {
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
    setIsConnected(false);
    setIsConnecting(false);
    setInterimText('');
  }, [stopPlaybackQueue]);

  useEffect(() => {
    return () => {
      disconnectSession();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, [disconnectSession]);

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

  const connectLiveSession = async () => {
    if (studioMode === 'audio-file') return;
    disconnectSession();
    setLiveError(null);
    setElapsedSec(0);
    setIsConnecting(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      micStreamRef.current = stream;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams();
      if (studioMode === 'interpreter') {
        params.set('mode', 'translate');
        params.set('targetLang', targetLang);
        params.set('voice', voiceOption);
        if (glossaryHint.trim()) {
          params.set('glossary', glossaryHint.trim());
        }
      } else {
        params.set('mode', 'transcribe');
        if (captionLangFilter) {
          params.set('languageCodes', captionLangFilter);
        }
      }

      const ws = new WebSocket(`${proto}//${window.location.host}/ws/live?${params.toString()}`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            text?: string;
            audio?: string;
            error?: string;
          };

          const nowLabel = new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });

          if (msg.type === 'ready') {
            setIsConnecting(false);
            setIsConnected(true);
          } else if (msg.type === 'audio' && msg.audio) {
            schedulePcmAudio(msg.audio);
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
          } else if (msg.type === 'interim_transcript' && msg.text) {
            setInterimText(msg.text);
          } else if (msg.type === 'transcript' && msg.text) {
            const clean = msg.text.trim();
            if (clean) {
              setInterimText('');
              setEntries((prev) => [
                ...prev,
                { id: `cap_${Date.now()}_${Math.random()}`, timeLabel: nowLabel, sourceText: clean },
              ]);
            }
          } else if (msg.type === 'input_transcript' && msg.text) {
            const clean = msg.text.trim();
            if (clean) {
              setEntries((prev) => [
                ...prev,
                { id: `tr_${Date.now()}_${Math.random()}`, timeLabel: nowLabel, sourceText: clean },
              ]);
            }
          } else if (msg.type === 'output_transcript' && msg.text) {
            const clean = msg.text.trim();
            if (clean) {
              setEntries((prev) => {
                if (prev.length === 0) {
                  return [
                    {
                      id: `out_${Date.now()}`,
                      timeLabel: nowLabel,
                      sourceText: 'Spoken input',
                      translatedText: clean,
                    },
                  ];
                }
                const last = prev[prev.length - 1];
                if (!last.translatedText) {
                  return [
                    ...prev.slice(0, -1),
                    { ...last, translatedText: clean },
                  ];
                }
                return [
                  ...prev.slice(0, -1),
                  { ...last, translatedText: `${last.translatedText} ${clean}` },
                ];
              });
            }
          } else if (msg.type === 'error') {
            setLiveError(msg.error || 'VEXORA live audio stream encountered an error.');
          } else if (msg.type === 'closed') {
            setIsConnected(false);
            setIsConnecting(false);
          }
        } catch {
          // Ignore malformed JSON frames
        }
      };

      ws.onerror = () => {
        setLiveError('Unable to reach VEXORA live translation service.');
        disconnectSession();
      };
      ws.onclose = () => {
        setIsConnected(false);
        setIsConnecting(false);
      };

      const micCtx = new AudioContext({ sampleRate: 16000 });
      micCtxRef.current = micCtx;
      const source = micCtx.createMediaStreamSource(stream);
      const processor = micCtx.createScriptProcessor(4096, 1, 1);
      micProcessorRef.current = processor;

      processor.onaudioprocess = (e) => {
        if (isMutedRef.current) return;
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const pcmBase64 = float32ToInt16Base64(e.inputBuffer.getChannelData(0));
        wsRef.current.send(JSON.stringify({ audio: pcmBase64 }));
      };

      source.connect(processor);
      processor.connect(micCtx.destination);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Microphone access is required.');
      disconnectSession();
    }
  };

  const activeTranscriptPlain = useMemo(() => {
    if (studioMode === 'audio-file') {
      return clipTranscript.trim();
    }
    return entries
      .map((e) =>
        e.translatedText
          ? `[${e.timeLabel}] Source: ${e.sourceText}\nTranslation (${targetLangName}): ${e.translatedText}`
          : `[${e.timeLabel}] ${e.sourceText}`
      )
      .join('\n\n');
  }, [clipTranscript, entries, studioMode, targetLangName]);

  const wordCount = useMemo(() => {
    if (!activeTranscriptPlain) return 0;
    return activeTranscriptPlain.split(/\s+/).filter(Boolean).length;
  }, [activeTranscriptPlain]);

  const handleGenerateNotes = async () => {
    if (!activeTranscriptPlain) return;
    setNotesLoading(true);
    setLiveError(null);
    try {
      const res = await fetch('/api/gemini/meeting-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'notes',
          transcript: activeTranscriptPlain,
        }),
      });
      const data = (await res.json()) as MeetingNotesResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to generate meeting notes.');
      setMeetingNotes({
        summary: data.summary || '',
        keyDecisions: data.keyDecisions || [],
        actionItems: data.actionItems || [],
        topics: data.topics || [],
      });
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Failed to generate meeting notes.');
    } finally {
      setNotesLoading(false);
    }
  };

  const handleTranslateTranscript = async (sourceText: string) => {
    if (!sourceText.trim()) return;
    setTranslatingText(true);
    setLiveError(null);
    try {
      const res = await fetch('/api/gemini/meeting-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'translate',
          transcript: sourceText,
          targetLanguage: targetLangName,
        }),
      });
      const data = (await res.json()) as { translatedText?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Translation failed.');
      setTranslatedClipText(data.translatedText || '');
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setTranslatingText(false);
    }
  };

  const handleSynthesizeDub = async (textToSpeak: string) => {
    if (!textToSpeak.trim()) return;
    setDubLoading(true);
    setLiveError(null);
    try {
      const res = await fetch('/api/gemini/tts-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'standard',
          text: textToSpeak.slice(0, 2200),
          voiceName: voiceOption === 'mirror' ? 'Kore' : voiceOption,
          stylePrompt: `Clear, natural narrator speaking ${targetLangName}`,
        }),
      });
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string; error?: string };
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Audio synthesis failed.');
      }
      setDubAudioUrl(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to generate spoken dub.');
    } finally {
      setDubLoading(false);
    }
  };

  const handleAudioFileSelected = async (file: File) => {
    setLiveError(null);
    setClipTranscript('');
    setTranslatedClipText('');
    setDubAudioUrl(null);
    try {
      const att = await processFileToAttachment(file);
      if (!att.dataBase64) {
        throw new Error('Selected audio file is too large for inline transcription. Keep clips under 14 MB.');
      }
      setAudioFileName(att.name);
      setAudioBase64(att.dataBase64);
      setAudioMimeType(att.mimeType);
      setAudioPreviewUrl(att.previewUrl || URL.createObjectURL(file));
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to load audio file.');
    }
  };

  const handleToggleClipRecord = async () => {
    if (clipRecording) {
      mediaRecorderRef.current?.stop();
      setClipRecording(false);
      return;
    }

    setLiveError(null);
    setClipTranscript('');
    setTranslatedClipText('');
    setDubAudioUrl(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      clipChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) clipChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(clipChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const recordedFile = new File([blob], `vexora-clip-${Date.now()}.webm`, {
          type: blob.type || 'audio/webm',
        });
        await handleAudioFileSelected(recordedFile);
      };

      recorder.start(250);
      setClipRecording(true);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Microphone permission required.');
    }
  };

  const handleTranscribeClip = async () => {
    if (!audioBase64) return;
    setClipTranscribing(true);
    setLiveError(null);
    try {
      const res = await fetch('/api/gemini/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: audioMimeType,
          instruction: 'Transcribe this audio verbatim with accurate punctuation and speaker breaks if multiple speakers appear.',
        }),
      });
      const data = (await res.json()) as { transcript?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Transcription failed.');
      setClipTranscript(data.transcript || '');
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
    } finally {
      setClipTranscribing(false);
    }
  };

  const copyText = (text: string, key: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const exportMarkdown = () => {
    const sections: string[] = [
      `# VEXORA Translator & Captions Export`,
      `Target Language: ${targetLangName} · Words: ${wordCount}`,
      '',
    ];
    if (activeTranscriptPlain) {
      sections.push('## Transcript', '', activeTranscriptPlain, '');
    }
    if (translatedClipText) {
      sections.push(`## Translation (${targetLangName})`, '', translatedClipText, '');
    }
    if (meetingNotes) {
      sections.push('## Meeting Summary', '', meetingNotes.summary, '');
      if (meetingNotes.keyDecisions.length > 0) {
        sections.push('### Key Decisions', ...meetingNotes.keyDecisions.map((d) => `- ${d}`), '');
      }
      if (meetingNotes.actionItems.length > 0) {
        sections.push('### Action Items', ...meetingNotes.actionItems.map((a) => `- [ ] ${a}`), '');
      }
    }
    const blob = new Blob([sections.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vexora-transcript-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Studio Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-cyan-600 dark:text-cyan-400">
            VEXORA Real-Time Language Studio · 70+ Languages · Free Tier
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            Bilingual Voice Translator &amp; Live Captions
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Speak naturally for live speech-to-speech interpretation, display real-time accessible captions, or transcribe audio into structured meeting notes.
          </p>
        </div>

        {/* Interactive Mode Segmented Switch */}
        <div className="flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/80 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              if (studioMode === 'captions') disconnectSession();
              setStudioMode('interpreter');
            }}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              studioMode === 'interpreter'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Languages className="h-3.5 w-3.5 text-cyan-500" />
            <span>Live Interpreter</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (studioMode === 'interpreter') disconnectSession();
              setStudioMode('captions');
            }}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              studioMode === 'captions'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Captions className="h-3.5 w-3.5 text-blue-500" />
            <span>Live Captions</span>
          </button>
          <button
            type="button"
            onClick={() => {
              disconnectSession();
              setStudioMode('audio-file');
            }}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              studioMode === 'audio-file'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileAudio className="h-3.5 w-3.5 text-violet-500" />
            <span>Audio File &amp; Dub</span>
          </button>
        </div>
      </div>

      {liveError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
          <span>{liveError}</span>
          <button
            type="button"
            onClick={() => setLiveError(null)}
            className="font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1 & TAB 2: LIVE INTERPRETER & LIVE CAPTIONS */}
      {studioMode !== 'audio-file' && (
        <div className="space-y-5">
          {/* Controls Surface */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {studioMode === 'interpreter' ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Translate Spoken Audio Into
                    </label>
                    <select
                      value={targetLang}
                      disabled={isConnected}
                      onChange={(e) => setTargetLang(e.target.value)}
                      aria-label="Target translation language"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                    >
                      {TARGET_LANGUAGES.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Translated Output Voice
                    </label>
                    <select
                      value={voiceOption}
                      disabled={isConnected}
                      onChange={(e) => setVoiceOption(e.target.value)}
                      aria-label="Translated voice selection"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                    >
                      {VOICE_OPTIONS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Optional Glossary / Terminology Hint
                    </label>
                    <input
                      type="text"
                      value={glossaryHint}
                      disabled={isConnected}
                      onChange={(e) => setGlossaryHint(e.target.value)}
                      placeholder="e.g., VEXORA, Kubernetes, medical triage"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Caption Input Language
                    </label>
                    <select
                      value={captionLangFilter}
                      disabled={isConnected}
                      onChange={(e) => setCaptionLangFilter(e.target.value)}
                      aria-label="Caption input language"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                    >
                      {CAPTION_LANG_FILTERS.map((item) => (
                        <option key={item.value || 'auto'} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Caption Display Size
                    </label>
                    <div className="flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => setStageCaptions(false)}
                        className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          !stageCaptions
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Standard
                      </button>
                      <button
                        type="button"
                        onClick={() => setStageCaptions(true)}
                        className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          stageCaptions
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Large Stage
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Notes Target Language
                    </label>
                    <select
                      value={targetLang}
                      onChange={(e) => setTargetLang(e.target.value)}
                      aria-label="Target language for transcript translation"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
                    >
                      {TARGET_LANGUAGES.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>

            {/* Session Action Row & Tabular Metrics */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2.5">
                {isConnected ? (
                  <button
                    type="button"
                    onClick={disconnectSession}
                    className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>End Session</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isConnecting}
                    onClick={() => void connectLiveSession()}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 transition-opacity whitespace-nowrap shrink-0"
                  >
                    <Radio className="h-3.5 w-3.5" />
                    <span>
                      {isConnecting
                        ? 'Connecting...'
                        : studioMode === 'interpreter'
                          ? 'Start Live Translation'
                          : 'Start Live Captions'}
                    </span>
                  </button>
                )}

                {isConnected && (
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
                      isMuted
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500/50'
                    }`}
                  >
                    {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5 text-cyan-500" />}
                    <span>{isMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
                  </button>
                )}

                {entries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setEntries([]);
                      setMeetingNotes(null);
                      setInterimText('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-500 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {/* Clean Zero-Pill Status & Tabular Readout */}
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {isConnected && (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-emerald-600 dark:text-emerald-400">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                      {isMuted ? 'Paused' : 'Streaming Mic'}
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>{formatElapsed(elapsedSec)}</span>
                <span aria-hidden="true">·</span>
                <span>{entries.length} turns</span>
                <span aria-hidden="true">·</span>
                <span>{wordCount} words</span>
              </div>
            </div>
          </div>

          {/* Live Stage Captions Preview */}
          {studioMode === 'captions' && (isConnected || interimText || entries.length > 0) && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-white p-5 sm:p-6 space-y-2">
              <p className="text-xs font-medium text-cyan-400">
                Live Caption Stream · {captionLangFilter || 'Auto-Detect'}
              </p>
              <p
                className={`font-display leading-snug text-white ${
                  stageCaptions ? 'text-xl sm:text-2xl font-semibold' : 'text-base sm:text-lg'
                }`}
              >
                {interimText ||
                  entries[entries.length - 1]?.sourceText ||
                  'Listening for speech...'}
              </p>
            </div>
          )}

          {/* Transcript Feed */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                {studioMode === 'interpreter'
                  ? `Bilingual Transcript · Auto Input → ${targetLangName}`
                  : 'Timestamped Caption Log'}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!activeTranscriptPlain || notesLoading}
                  onClick={() => void handleGenerateNotes()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-40 whitespace-nowrap"
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  <span>{notesLoading ? 'Summarizing...' : 'Generate Meeting Notes'}</span>
                </button>
                <button
                  type="button"
                  disabled={!activeTranscriptPlain}
                  onClick={() => copyText(activeTranscriptPlain, 'transcript')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 whitespace-nowrap"
                >
                  {copiedKey === 'transcript' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === 'transcript' ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  disabled={!activeTranscriptPlain}
                  onClick={exportMarkdown}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Markdown</span>
                </button>
              </div>
            </div>

            {entries.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  {studioMode === 'interpreter'
                    ? 'Ready for live speech-to-speech translation'
                    : 'Ready for real-time speech captions'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Start a live session above and speak naturally into your microphone.
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                {entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/60 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                      <span>{entry.timeLabel}</span>
                      {entry.translatedText && <span>{targetLangName}</span>}
                    </div>
                    <div
                      className={
                        studioMode === 'interpreter'
                          ? 'grid grid-cols-1 md:grid-cols-2 gap-3'
                          : ''
                      }
                    >
                      <p className="text-sm text-slate-700 dark:text-slate-300">
                        {entry.sourceText}
                      </p>
                      {studioMode === 'interpreter' && (
                        <p className="text-sm font-medium text-slate-900 dark:text-white">
                          {entry.translatedText || 'Translating audio...'}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: AUDIO FILE UPLOAD, RECORDING & DUBBING */}
      {studioMode === 'audio-file' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Upload Audio or Record Voice Clip
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Transcribe recordings, translate into {targetLangName}, generate a spoken WAV dub, or extract meeting action items.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleAudioFileSelected(f);
                  }}
                />
                <button
                  type="button"
                  onClick={() => audioInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5 text-cyan-500" />
                  <span>Choose Audio File</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleClipRecord()}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap ${
                    clipRecording
                      ? 'bg-rose-600 text-white'
                      : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-cyan-500/50'
                  }`}
                >
                  {clipRecording ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current" />
                      <span>Stop Recording</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5 text-rose-500" />
                      <span>Record Clip</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {audioPreviewUrl && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {audioFileName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {audioMimeType}
                  </p>
                </div>
                <audio src={audioPreviewUrl} controls className="h-9 max-w-xs" />
                <button
                  type="button"
                  disabled={clipTranscribing || !audioBase64}
                  onClick={() => void handleTranscribeClip()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{clipTranscribing ? 'Transcribing...' : 'Transcribe Audio'}</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Source Transcript (Editable)
                  </label>
                  <select
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    aria-label="Target language for translation and dubbing"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200"
                  >
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        Target: {l.name}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={6}
                  value={clipTranscript}
                  onChange={(e) => setClipTranscript(e.target.value)}
                  placeholder="Upload or record audio above, or paste any transcript/text here to translate, dub, or extract meeting notes..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!clipTranscript.trim() || translatingText}
                    onClick={() => void handleTranslateTranscript(clipTranscript)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                  >
                    <Languages className="h-3.5 w-3.5" />
                    <span>{translatingText ? 'Translating...' : `Translate to ${targetLangName}`}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!clipTranscript.trim() || notesLoading}
                    onClick={() => void handleGenerateNotes()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-700 dark:text-cyan-300 disabled:opacity-40 whitespace-nowrap"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    <span>{notesLoading ? 'Summarizing...' : 'Meeting Notes'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Translated Output &amp; Spoken Dub ({targetLangName})
                  </label>
                  {translatedClipText && (
                    <button
                      type="button"
                      onClick={() => copyText(translatedClipText, 'translated')}
                      className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline"
                    >
                      {copiedKey === 'translated' ? 'Copied' : 'Copy Translation'}
                    </button>
                  )}
                </div>
                <textarea
                  rows={6}
                  value={translatedClipText}
                  onChange={(e) => setTranslatedClipText(e.target.value)}
                  placeholder={`Translated ${targetLangName} text will appear here...`}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={!(translatedClipText || clipTranscript).trim() || dubLoading}
                    onClick={() => void handleSynthesizeDub(translatedClipText || clipTranscript)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/10 px-3.5 py-2 text-xs font-semibold text-violet-700 dark:text-violet-300 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>{dubLoading ? 'Generating WAV...' : 'Synthesize Spoken Dub'}</span>
                  </button>
                  {dubAudioUrl && (
                    <div className="flex items-center gap-2">
                      <audio src={dubAudioUrl} controls className="h-8 max-w-[220px]" />
                      <a
                        href={dubAudioUrl}
                        download="vexora-dub.wav"
                        className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
                      >
                        Download WAV
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STRUCTURED MEETING NOTES & ACTION ITEMS PANEL */}
      {meetingNotes && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Structured Meeting Notes &amp; Action Items
              </h2>
              {meetingNotes.topics.length > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Topics: {meetingNotes.topics.join(' · ')}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={exportMarkdown}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-cyan-500" />
              <span>Download Notes (.md)</span>
            </button>
          </div>

          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {meetingNotes.summary}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Key Decisions ({meetingNotes.keyDecisions.length})
              </h3>
              {meetingNotes.keyDecisions.length === 0 ? (
                <p className="text-xs text-slate-400">No explicit decisions detected.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {meetingNotes.keyDecisions.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Action Items ({meetingNotes.actionItems.length})
              </h3>
              {meetingNotes.actionItems.length === 0 ? (
                <p className="text-xs text-slate-400">No explicit follow-up actions detected.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {meetingNotes.actionItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
