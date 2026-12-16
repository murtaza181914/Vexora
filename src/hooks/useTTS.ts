import { useCallback, useEffect, useRef, useState } from 'react';
import { formatPlainReadableText } from '../utils/mathEngine';

export type TTSStatus = 'idle' | 'loading' | 'playing' | 'paused';

export function useTTS(defaultVoice: string, defaultSpeed: number) {
  const [status, setStatus] = useState<TTSStatus>('idle');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const usingNativeRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      setBrowserVoices(window.speechSynthesis.getVoices());
    };
    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    usingNativeRef.current = false;
    setStatus('idle');
    setActiveId(null);
  }, []);

  const pause = useCallback(() => {
    if (status !== 'playing') return;
    if (usingNativeRef.current && 'speechSynthesis' in window) {
      window.speechSynthesis.pause();
      setStatus('paused');
    } else if (audioRef.current) {
      audioRef.current.pause();
      setStatus('paused');
    }
  }, [status]);

  const resume = useCallback(() => {
    if (status !== 'paused') return;
    if (usingNativeRef.current && 'speechSynthesis' in window) {
      window.speechSynthesis.resume();
      setStatus('playing');
    } else if (audioRef.current) {
      void audioRef.current.play();
      setStatus('playing');
    }
  }, [status]);

  const speakWithBrowser = useCallback(
    (text: string, speed: number, voiceName?: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setStatus('idle');
        setActiveId(null);
        return;
      }
      const clean = formatPlainReadableText(text)
        .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
        .replace(/[#*_`>~]/g, '')
        .trim();
      if (!clean) {
        setStatus('idle');
        setActiveId(null);
        return;
      }
      usingNativeRef.current = true;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.rate = Math.min(2, Math.max(0.5, speed));
      if (voiceName) {
        const match = window.speechSynthesis
          .getVoices()
          .find((v) => v.name === voiceName);
        if (match) utterance.voice = match;
      }
      utterance.onstart = () => setStatus('playing');
      utterance.onend = () => {
        setStatus('idle');
        setActiveId(null);
      };
      utterance.onerror = () => {
        setStatus('idle');
        setActiveId(null);
      };
      setStatus('playing');
      window.speechSynthesis.speak(utterance);
    },
    []
  );

  const speak = useCallback(
    async (
      text: string,
      itemId: string,
      options?: { voiceName?: string; speed?: number }
    ): Promise<void> => {
      const voice = options?.voiceName || defaultVoice;
      const speed = options?.speed || defaultSpeed;
      stop();
      setActiveId(itemId);

      const isNeuralVoice = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'].includes(voice);
      if (!isNeuralVoice) {
        speakWithBrowser(text, speed, voice);
        return;
      }

      setStatus('loading');
      const controller = new AbortController();
      abortRef.current = controller;

      const spokenText = formatPlainReadableText(text);
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: spokenText, voiceName: voice }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error('Neural TTS unavailable');
        }
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (!data.audioBase64) throw new Error('No audio returned');

        const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
        audio.playbackRate = Math.min(2, Math.max(0.5, speed));
        audioRef.current = audio;
        usingNativeRef.current = false;

        audio.onended = () => {
          setStatus('idle');
          setActiveId(null);
        };
        audio.onerror = () => {
          speakWithBrowser(text, speed);
        };

        await audio.play();
        setStatus('playing');
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        speakWithBrowser(text, speed);
      }
    },
    [defaultSpeed, defaultVoice, speakWithBrowser, stop]
  );

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = Math.min(2, Math.max(0.5, defaultSpeed));
    }
  }, [defaultSpeed]);

  useEffect(() => stop, [stop]);

  return {
    status,
    activeId,
    browserVoices,
    speak,
    pause,
    resume,
    stop,
  };
}
