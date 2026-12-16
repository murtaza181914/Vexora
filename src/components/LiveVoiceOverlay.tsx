import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Mic, MicOff, Monitor, MonitorOff, Radio, Send, Square, Video, VideoOff, X } from 'lucide-react';
import type { AIState, RgbEffectLevel, VexoraModelId } from '../types/vexora';
import type { TTSStatus } from '../hooks/useTTS';
import { useSpeechToText } from '../hooks/useSpeechToText';
import { VEXORA_MODELS } from '../utils/vexoraLogic';
import { formatPlainReadableText } from '../utils/mathEngine';
import { copyTextToClipboard } from '../utils/clipboard';
import { VexoraLogo3D } from './VexoraLogo3D';

interface LiveVoiceOverlayProps {
  open: boolean;
  onClose: () => void;
  selectedModel: VexoraModelId;
  language: string;
  rgbEffects: RgbEffectLevel;
  authToken: string | null;
  ttsStatus: TTSStatus;
  onSpeak: (text: string, id: string) => Promise<void>;
  onStopTTS: () => void;
}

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

export const LiveVoiceOverlay: React.FC<LiveVoiceOverlayProps> = ({
  open,
  onClose,
  selectedModel,
  language,
  rgbEffects,
  authToken,
  ttsStatus,
  onSpeak,
  onStopTTS,
}) => {
  const [voiceMode, setVoiceMode] = useState<'realtime' | 'turn'>('realtime');
  const [transcript, setTranscript] = useState('');
  const [reply, setReply] = useState('');
  const [replyCopied, setReplyCopied] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Real-Time VEXORA Live 4 state
  const [wsConnected, setWsConnected] = useState(false);
  const [wsConnecting, setWsConnecting] = useState(false);
  const [wsSpeaking, setWsSpeaking] = useState(false);
  const [visionSource, setVisionSource] = useState<'none' | 'camera' | 'screen'>('none');
  const cameraOn = visionSource === 'camera';
  const screenOn = visionSource === 'screen';
  const anyVisionOn = visionSource !== 'none';

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const videoTimerRef = useRef<number | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const {
    isSupported,
    isListening,
    interimTranscript,
    error: sttError,
    startListening,
    stopListening,
  } = useSpeechToText(language);

  const stopPlaybackQueue = useCallback(() => {
    activeSourcesRef.current.forEach((s) => {
      try {
        s.stop();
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
    setWsSpeaking(false);
  }, []);

  const stopCamera = useCallback(() => {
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
    setVisionSource('none');
  }, []);

  const disconnectRealtime = useCallback(() => {
    stopCamera();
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
    setWsConnected(false);
    setWsConnecting(false);
    setWsSpeaking(false);
  }, [stopCamera, stopPlaybackQueue]);

  useEffect(() => {
    if (!open) {
      stopListening();
      onStopTTS();
      disconnectRealtime();
    }
  }, [open, stopListening, onStopTTS, disconnectRealtime]);

  if (!open) return null;

  const schedulePcmAudio = (base64Audio: string) => {
    const float32 = base64PcmToFloat32(base64Audio);
    if (float32.length === 0) return;

    if (!playCtxRef.current || playCtxRef.current.state === 'closed') {
      playCtxRef.current = new AudioContext({ sampleRate: 24000 });
      nextStartTimeRef.current = playCtxRef.current.currentTime;
    }
    const ctx = playCtxRef.current;
    if (ctx.state === 'suspended') void ctx.resume();

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    setWsSpeaking(true);

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setWsSpeaking(false);
      }
    };
  };

  const connectRealtime = async () => {
    disconnectRealtime();
    setError(null);
    setReply('');
    setTranscript('');
    setWsConnecting(true);

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      micStreamRef.current = micStream;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        mode: 'chat',
        voice: 'Zephyr',
        thinking: 'MINIMAL',
        proactiveVideo: 'true',
        systemInstruction: `You are VEXORA Live Voice & Vision assistant. Respond naturally and concisely in ${language} using plain readable text without LaTeX $, ^, or markdown symbols.`,
      });
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/live?${qs.toString()}`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            text?: string;
            audio?: string;
            error?: string;
          };
          if (msg.type === 'ready') {
            setWsConnecting(false);
            setWsConnected(true);
          } else if (msg.type === 'audio' && msg.audio) {
            schedulePcmAudio(msg.audio);
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
          } else if (msg.type === 'input_transcript' && msg.text) {
            setTranscript(msg.text);
          } else if (msg.type === 'output_transcript' && msg.text) {
            setReply((prev) => `${prev}${msg.text}`);
          } else if (msg.type === 'error') {
            setError(msg.error || 'VEXORA Live stream error.');
          } else if (msg.type === 'closed') {
            setWsConnected(false);
            setWsConnecting(false);
          }
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        setError('Live WebSocket connection error.');
        disconnectRealtime();
      };
      ws.onclose = () => {
        setWsConnected(false);
        setWsConnecting(false);
      };

      const micCtx = new AudioContext({ sampleRate: 16000 });
      micCtxRef.current = micCtx;
      const source = micCtx.createMediaStreamSource(micStream);
      const processor = micCtx.createScriptProcessor(4096, 1, 1);
      micProcessorRef.current = processor;

      processor.onaudioprocess = (e) => {
        if (mutedRef.current) return;
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const pcmBase64 = float32ToInt16Base64(e.inputBuffer.getChannelData(0));
        wsRef.current.send(JSON.stringify({ audio: pcmBase64 }));
      };

      source.connect(processor);
      processor.connect(micCtx.destination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Microphone permission required for Live Voice.');
      disconnectRealtime();
    }
  };

  const startVideoStreamLoop = (stream: MediaStream, sourceKind: 'camera' | 'screen') => {
    videoStreamRef.current = stream;
    setVisionSource(sourceKind);

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.onended = () => {
        stopCamera();
      };
    }

    window.setTimeout(() => {
      if (videoElRef.current) {
        videoElRef.current.srcObject = stream;
        void videoElRef.current.play().catch(() => undefined);
      }
    }, 40);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    videoTimerRef.current = window.setInterval(() => {
      const video = videoElRef.current;
      const ws = wsRef.current;
      if (!video || !ctx || !ws || ws.readyState !== WebSocket.OPEN) return;
      if (video.videoWidth === 0 || video.videoHeight === 0) return;
      const maxWidth = sourceKind === 'screen' ? 1280 : 640;
      const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const base64 = canvas.toDataURL('image/jpeg', 0.72).split(',')[1];
      if (base64) ws.send(JSON.stringify({ video: base64 }));
    }, 1000);
  };

  const toggleCameraVision = async () => {
    if (cameraOn) {
      stopCamera();
      return;
    }
    if (!wsConnected || !wsRef.current) {
      setError('Start Real-Time Live Voice first before turning on Camera Vision.');
      return;
    }
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'environment' },
        audio: false,
      });
      startVideoStreamLoop(stream, 'camera');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera permission denied.');
      stopCamera();
    }
  };

  const toggleScreenVision = async () => {
    if (screenOn) {
      stopCamera();
      return;
    }
    if (!wsConnected || !wsRef.current) {
      setError('Start Real-Time Live Voice first before sharing your screen.');
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('Screen sharing is not supported in this browser.');
      return;
    }
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 5, max: 10 } },
        audio: false,
      });
      startVideoStreamLoop(stream, 'screen');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Screen share was cancelled or denied.');
      stopCamera();
    }
  };

  const currentAiState: AIState = thinking
    ? 'thinking'
    : wsSpeaking || ttsStatus === 'playing' || ttsStatus === 'loading'
      ? 'speaking'
      : (wsConnected && !muted) || isListening
        ? 'listening'
        : 'idle';

  const sendVoiceTurn = async (spokenText: string) => {
    const clean = spokenText.trim();
    if (!clean) return;
    setError(null);
    setThinking(true);
    setReply('');
    onStopTTS();

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          modelId: selectedModel,
          messages: [{ role: 'user', content: clean }],
          quickAnswer: true,
          language,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Voice request failed.');
      }
      const reader = res.body?.getReader();
      if (!reader) throw new Error('Stream unavailable.');
      const decoder = new TextDecoder();
      let buf = '';
      let ev = 'chunk';
      let full = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const r of lines) {
          const l = r.trim();
          if (l.startsWith('event:')) ev = l.slice(6).trim();
          else if (l.startsWith('data:')) {
            const p = JSON.parse(l.slice(5).trim()) as { text?: string; error?: string };
            if (ev === 'chunk' && p.text) {
              full += p.text;
              setReply(full);
            }
            if (ev === 'error' && p.error) throw new Error(p.error);
          }
        }
      }
      setThinking(false);
      if (full.trim()) {
        await onSpeak(full, `voice-${Date.now()}`);
      }
    } catch (err) {
      setThinking(false);
      setError(err instanceof Error ? err.message : 'Unable to reach VEXORA Voice.');
    }
  };

  const handleToggleTurnMic = () => {
    if (isListening) {
      stopListening();
      if (transcript.trim()) {
        void sendVoiceTurn(transcript);
      }
    } else if (!muted) {
      onStopTTS();
      setTranscript('');
      startListening((finalChunk) => {
        setTranscript((prev) => (prev ? `${prev} ${finalChunk}` : finalChunk));
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-between bg-[#040711] text-white p-6"
      role="dialog"
      aria-modal="true"
      aria-label="VEXORA Live Voice Mode"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 max-w-4xl w-full mx-auto">
        <div>
          <p className="font-display text-lg font-bold tracking-tight">VEXORA Live Voice &amp; Vision</p>
          <p className="text-xs text-slate-400">
            {voiceMode === 'realtime' ? 'VEXORA Live 4 · Bidirectional Audio & 1 FPS Vision' : `${VEXORA_MODELS[selectedModel].name} · Turn Voice`} · {language}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-slate-900 p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                stopListening();
                onStopTTS();
                setVoiceMode('realtime');
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                voiceMode === 'realtime' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Real-Time Live
            </button>
            <button
              type="button"
              onClick={() => {
                disconnectRealtime();
                setVoiceMode('turn');
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                voiceMode === 'turn' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Turn Mode
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              stopListening();
              onStopTTS();
              disconnectRealtime();
              onClose();
            }}
            aria-label="Exit Live Voice Mode"
            className="rounded-full border border-slate-700 bg-slate-900/80 p-2.5 text-slate-300 hover:text-white hover:border-cyan-500/60 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="flex flex-col items-center justify-center text-center space-y-5 max-w-2xl mx-auto w-full">
        {anyVisionOn ? (
          <div className="w-full max-w-md rounded-2xl overflow-hidden border border-cyan-500/50 bg-black shadow-2xl">
            <video ref={videoElRef} autoPlay playsInline muted className="w-full aspect-video object-contain bg-black" />
          </div>
        ) : (
          <VexoraLogo3D aiState={currentAiState} size="xl" rgbEffects={rgbEffects} />
        )}

        <div className="space-y-1">
          <p className="font-display text-xl font-semibold text-cyan-300">
            {currentAiState === 'listening'
              ? screenOn
                ? 'Listening & watching your screen (1 FPS)...'
                : cameraOn
                  ? 'Listening & watching live camera (1 FPS)...'
                  : 'Listening to you...'
              : currentAiState === 'thinking'
                ? 'VEXORA is synthesising...'
                : currentAiState === 'speaking'
                  ? 'VEXORA is speaking...'
                  : voiceMode === 'realtime'
                    ? wsConnecting
                      ? 'Connecting VEXORA Live 4...'
                      : 'Tap Live Mic to start real-time session'
                    : 'Tap the microphone to speak'}
          </p>
          {(interimTranscript || transcript) && (
            <p className="text-sm text-slate-300 max-w-xl">
              &ldquo;{transcript} {interimTranscript}&rdquo;
            </p>
          )}
        </div>

        {reply && (
          <div className="w-full max-h-44 overflow-y-auto rounded-2xl border border-slate-800 bg-[#0B1224]/90 p-4 text-left text-sm text-slate-200 space-y-2">
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  void copyTextToClipboard(formatPlainReadableText(reply)).then((ok) => {
                    if (!ok) return;
                    setReplyCopied(true);
                    setTimeout(() => setReplyCopied(false), 1800);
                  });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
              >
                {replyCopied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{replyCopied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="whitespace-pre-wrap">{formatPlainReadableText(reply)}</p>
          </div>
        )}

        {(error || sttError) && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs text-rose-300">
            {error || sttError}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = transcript.trim();
            if (!clean) return;
            if (voiceMode === 'realtime') {
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ text: clean }));
                setReply('');
                setTranscript('');
              }
            } else {
              stopListening();
              void sendVoiceTurn(clean);
            }
          }}
          className="flex w-full max-w-md items-center gap-2"
        >
          <input
            type="text"
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder={
              voiceMode === 'realtime'
                ? 'Or type a prompt into live session...'
                : isSupported
                  ? 'Or edit / type spoken prompt...'
                  : 'Type prompt to hear VEXORA reply...'
            }
            aria-label="Editable voice transcript"
            className="flex-1 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!transcript.trim() || thinking || (voiceMode === 'realtime' && !wsConnected)}
            aria-label="Send voice prompt"
            className="rounded-xl bg-cyan-500 p-2 text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 max-w-xl mx-auto w-full pb-2">
        <button
          type="button"
          onClick={() => {
            const next = !muted;
            setMuted(next);
            if (next && voiceMode === 'turn') stopListening();
          }}
          className={`rounded-full border px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            muted
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
          }`}
        >
          {muted ? 'Unmute Mic' : 'Mute Mic'}
        </button>

        {voiceMode === 'realtime' ? (
          <>
            <button
              type="button"
              disabled={wsConnecting}
              onClick={() => (wsConnected ? disconnectRealtime() : void connectRealtime())}
              aria-label={wsConnected ? 'End real-time voice session' : 'Start real-time voice session'}
              className={`flex h-16 w-16 items-center justify-center rounded-full shadow-2xl transition-transform active:scale-95 ${
                wsConnected
                  ? 'bg-rose-500 text-white shadow-rose-500/40'
                  : 'bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-cyan-500/30 disabled:opacity-40'
              }`}
            >
              {wsConnected ? <MicOff className="h-7 w-7" /> : <Radio className="h-7 w-7" />}
            </button>

            <button
              type="button"
              onClick={() => void toggleCameraVision()}
              disabled={!wsConnected}
              className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2.5 text-xs font-semibold whitespace-nowrap ${
                cameraOn
                  ? 'border-cyan-500 bg-cyan-500/20 text-cyan-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white disabled:opacity-40'
              }`}
            >
              {cameraOn ? <VideoOff className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
              <span>{cameraOn ? 'Stop Camera' : 'Camera Vision'}</span>
            </button>

            <button
              type="button"
              onClick={() => void toggleScreenVision()}
              disabled={!wsConnected}
              className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2.5 text-xs font-semibold whitespace-nowrap ${
                screenOn
                  ? 'border-violet-500 bg-violet-500/20 text-violet-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white disabled:opacity-40'
              }`}
            >
              {screenOn ? <MonitorOff className="h-3.5 w-3.5" /> : <Monitor className="h-3.5 w-3.5" />}
              <span>{screenOn ? 'Stop Screen' : 'Share Screen'}</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={handleToggleTurnMic}
              disabled={muted || thinking}
              aria-label={isListening ? 'Finish speaking and send' : 'Start speaking'}
              className={`flex h-16 w-16 items-center justify-center rounded-full shadow-2xl transition-transform active:scale-95 ${
                isListening
                  ? 'bg-rose-500 text-white shadow-rose-500/40'
                  : 'bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-cyan-500/30 disabled:opacity-40'
              }`}
            >
              {isListening ? <MicOff className="h-7 w-7" /> : <Mic className="h-7 w-7" />}
            </button>

            <button
              type="button"
              onClick={() => {
                stopListening();
                onStopTTS();
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-white whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Stop</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
