import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Camera,
  ChevronDown,
  Clock,
  Cpu,
  Crown,
  Film,
  Leaf,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Paperclip,
  Square,
  X,
  Zap,
} from 'lucide-react';
import type {
  ChatAttachment,
  MediaUploadStage,
  TokenEstimateSummary,
  VexoraModelId,
  VideoQuickAction,
} from '../types/vexora';
import {
  canUseModel,
  VEXORA_MODEL_LIST,
  VEXORA_MODELS,
  VIDEO_QUICK_ACTIONS,
} from '../utils/vexoraLogic';
import { formatMediaDuration } from '../utils/mediaAttachments';
import { useSpeechToText } from '../hooks/useSpeechToText';

interface ChatComposerProps {
  input: string;
  onChangeInput: (val: string) => void;
  onSend: () => void;
  onStopGenerating: () => void;
  isGenerating: boolean;
  selectedModel: VexoraModelId;
  onSelectModel: (modelId: VexoraModelId) => void;
  isAuthenticated: boolean;
  onRequestSignIn: () => void;
  quickAnswer: boolean;
  onToggleQuickAnswer: () => void;
  ecoMode: boolean;
  onToggleEcoMode: () => void;
  tokenEstimate: TokenEstimateSummary;
  cooldownSeconds?: number;
  rateLimitBanner?: string | null;
  onDismissRateLimitBanner?: () => void;
  attachments: ChatAttachment[];
  onAddAttachments: (files: FileList | File[]) => void;
  onRemoveAttachment: (id: string) => void;
  onOpenCamera: () => void;
  onRunVideoQuickAction?: (action: VideoQuickAction) => void;
  uploadingMedia?: boolean;
  uploadStage?: MediaUploadStage;
  language: string;
  onListeningChange?: (listening: boolean) => void;
  placeholder?: string;
}

const STAGE_LABEL: Record<MediaUploadStage, string> = {
  idle: '',
  validating: 'Checking video metadata & codec...',
  uploading: 'Uploading media to Gemini...',
  processing: 'Processing video frames on Gemini...',
  ready: 'Ready',
  failed: 'Upload failed',
};

export const ChatComposer: React.FC<ChatComposerProps> = ({
  input,
  onChangeInput,
  onSend,
  onStopGenerating,
  isGenerating,
  selectedModel,
  onSelectModel,
  isAuthenticated,
  onRequestSignIn,
  quickAnswer,
  onToggleQuickAnswer,
  ecoMode,
  onToggleEcoMode,
  tokenEstimate,
  cooldownSeconds = 0,
  rateLimitBanner = null,
  onDismissRateLimitBanner,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  onOpenCamera,
  onRunVideoQuickAction,
  uploadingMedia = false,
  uploadStage = 'idle',
  language,
  onListeningChange,
  placeholder = 'Ask VEXORA anything...',
}) => {
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const {
    isSupported: sttSupported,
    isListening,
    interimTranscript,
    error: sttError,
    startListening,
    stopListening,
  } = useSpeechToText(language);

  useEffect(() => {
    onListeningChange?.(isListening);
  }, [isListening, onListeningChange]);

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const isCoolingDown = cooldownSeconds > 0;
  const hasReadyVideo =
    !uploadingMedia && attachments.some((att) => att.mimeType.startsWith('video/'));
  const durationWarnings = attachments
    .map((att) => att.durationWarning)
    .filter((w): w is string => Boolean(w));

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (
        !isGenerating &&
        !uploadingMedia &&
        !isCoolingDown &&
        (input.trim() || attachments.length > 0)
      ) {
        onSend();
      }
    }
  };

  const handleMicToggle = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening((finalText) => {
        onChangeInput(input ? `${input.trimEnd()} ${finalText}` : finalText);
      });
    }
  };

  const currentModelSpec = VEXORA_MODELS[selectedModel];

  const getModelIcon = (id: VexoraModelId) => {
    if (id === 'titan') return <Crown className="h-3.5 w-3.5 text-violet-400" />;
    if (id === 'swift') return <Zap className="h-3.5 w-3.5 text-blue-400" />;
    return <Cpu className="h-3.5 w-3.5 text-cyan-400" />;
  };

  return (
    <div className="w-full max-w-3xl mx-auto">
      {sttError && (
        <div className="mb-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-300">
          {sttError}
        </div>
      )}

      {rateLimitBanner && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-300">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{rateLimitBanner}</span>
          </div>
          {onDismissRateLimitBanner && (
            <button
              type="button"
              onClick={onDismissRateLimitBanner}
              className="shrink-0 underline hover:opacity-80"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {isListening && interimTranscript && (
        <div className="mb-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-700 dark:text-cyan-300">
          Listening: &ldquo;{interimTranscript}&rdquo;
        </div>
      )}

      <div className="relative rounded-3xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-[#0B1224]/95 shadow-xl shadow-slate-900/5 dark:shadow-cyan-950/20 focus-within:border-cyan-500/60 transition-colors">
        {(attachments.length > 0 || uploadingMedia) && (
          <div className="space-y-2 px-4 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {attachments.map((att) => {
                const isVideo = att.mimeType.startsWith('video/');
                const isImage = att.mimeType.startsWith('image/');
                const dur = formatMediaDuration(att.durationSeconds);
                return (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                  >
                    {isImage && att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-6 w-6 rounded object-cover shrink-0"
                      />
                    ) : isVideo ? (
                      <Film className="h-3.5 w-3.5 text-cyan-500 shrink-0" />
                    ) : null}
                    <span className="max-w-[150px] truncate font-medium">{att.name}</span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {att.size >= 1024 * 1024
                        ? `${(att.size / (1024 * 1024)).toFixed(1)} MB`
                        : `${Math.max(1, Math.round(att.size / 1024))} KB`}
                      {dur ? ` · ${dur}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveAttachment(att.id)}
                      aria-label={`Remove attachment ${att.name}`}
                      className="text-slate-400 hover:text-rose-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}

              {uploadingMedia && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-600 dark:text-cyan-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{STAGE_LABEL[uploadStage] || 'Uploading media...'}</span>
                </span>
              )}
            </div>

            {durationWarnings.length > 0 && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{durationWarnings[0]}</span>
              </div>
            )}

            {hasReadyVideo && onRunVideoQuickAction && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                  Low-token video actions:
                </span>
                {VIDEO_QUICK_ACTIONS.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    disabled={isGenerating || isCoolingDown}
                    onClick={() => onRunVideoQuickAction(action)}
                    className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => onChangeInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Message VEXORA AI"
          className="w-full resize-none bg-transparent px-5 pt-4 pb-2 text-sm sm:text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* File & Video Attachment Button */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="video/*,audio/*,image/*,application/pdf,text/*,.md,.csv,.json,.ts,.tsx,.js,.py"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  const picked = Array.from(e.target.files);
                  e.target.value = '';
                  onAddAttachments(picked);
                } else {
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach files, videos, or documents"
              title="Attach video (max 25 MB), image, audio, PDF, or code file"
              className="flex items-center justify-center rounded-full p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <Paperclip className="h-4 w-4" />
            </button>

            {/* Camera Snapshot Button */}
            <button
              type="button"
              onClick={onOpenCamera}
              aria-label="Open camera snapshot"
              title="Camera snapshot or Live Vision"
              className="flex items-center justify-center rounded-full p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-cyan-500 transition-colors"
            >
              <Camera className="h-4 w-4" />
            </button>

            {/* Quick Answer Mode Toggle */}
            <button
              type="button"
              onClick={onToggleQuickAnswer}
              aria-pressed={quickAnswer}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                quickAnswer
                  ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/40'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Quick Answer</span>
            </button>

            {/* Model Changer Dropdown inside Chat Box */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setModelMenuOpen((prev) => !prev)}
                aria-haspopup="listbox"
                aria-expanded={modelMenuOpen}
                aria-label="Select VEXORA model"
                className="flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0"
              >
                {getModelIcon(selectedModel)}
                <span>{currentModelSpec.name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {modelMenuOpen && (
                <div
                  role="listbox"
                  aria-label="VEXORA AI Models"
                  className="absolute bottom-full left-0 mb-2 w-72 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D162B] p-1.5 shadow-2xl z-30"
                >
                  <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400">
                    Select VEXORA Model
                  </div>
                  {VEXORA_MODEL_LIST.map((model) => {
                    const allowed = canUseModel(model.id, isAuthenticated);
                    const active = selectedModel === model.id;
                    return (
                      <button
                        key={model.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          if (!allowed) {
                            setModelMenuOpen(false);
                            onRequestSignIn();
                            return;
                          }
                          onSelectModel(model.id);
                          setModelMenuOpen(false);
                        }}
                        className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                          active
                            ? 'bg-cyan-500/15 text-slate-900 dark:text-white'
                            : allowed
                              ? 'hover:bg-slate-100 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200'
                              : 'opacity-70 hover:bg-slate-100 dark:hover:bg-slate-800/40 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="mt-0.5 shrink-0">{getModelIcon(model.id)}</div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold">{model.name}</span>
                              <span className="text-[11px] text-slate-400">· {model.speedLabel}</span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                              {model.description}
                            </p>
                          </div>
                        </div>
                        {!allowed && (
                          <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-500 shrink-0 mt-0.5">
                            <Lock className="h-3 w-3" />
                            Sign in
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Microphone Speech-to-Text */}
            <button
              type="button"
              onClick={handleMicToggle}
              disabled={!sttSupported}
              aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
              title={
                sttSupported
                  ? isListening
                    ? 'Stop listening'
                    : 'Voice input (Speech-to-Text)'
                  : 'Speech recognition unavailable in this browser'
              }
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                isListening
                  ? 'bg-rose-500 text-white shadow-md shadow-rose-500/30'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-cyan-500 disabled:opacity-40'
              }`}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            {/* Send / Stop */}
            {isGenerating ? (
              <button
                type="button"
                onClick={onStopGenerating}
                aria-label="Stop generating"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 transition-opacity"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSend}
                disabled={
                  uploadingMedia ||
                  isCoolingDown ||
                  (!input.trim() && attachments.length === 0)
                }
                aria-label={
                  isCoolingDown
                    ? `Cooldown active (${cooldownSeconds}s remaining)`
                    : 'Send message'
                }
                title={
                  isCoolingDown
                    ? `RPM guard: wait ${cooldownSeconds}s before sending`
                    : 'Send message'
                }
                className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-md shadow-cyan-500/20 hover:opacity-95 disabled:opacity-35 disabled:shadow-none transition-all"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Compact Free-Tier Eco & Quota Footer Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 dark:border-slate-800/80 px-4 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onToggleEcoMode}
              aria-pressed={ecoMode}
              title={
                ecoMode
                  ? 'Eco Low-TPM Mode active: routes routine chats to Flash-Lite with 8-message sliding window and capped output tokens'
                  : 'Standard Mode: full model tier without Eco token caps'
              }
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap shrink-0 ${
                ecoMode
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Leaf className="h-3 w-3 shrink-0" />
              <span>
                {ecoMode
                  ? selectedModel === 'titan'
                    ? 'Eco · Cap'
                    : 'Eco · Flash-Lite'
                  : 'Standard'}
              </span>
            </button>

            <span className="font-mono tabular-nums whitespace-nowrap">
              ~{tokenEstimate.inputTokens.toLocaleString()} in · max{' '}
              {tokenEstimate.outputCapTokens.toLocaleString()} out
            </span>

            {ecoMode && tokenEstimate.droppedMessages > 0 && (
              <span className="whitespace-nowrap">
                · 8-msg window ({tokenEstimate.droppedMessages} trimmed)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 font-mono tabular-nums whitespace-nowrap shrink-0">
            {isCoolingDown ? (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-300">
                <Clock className="h-3 w-3" />
                <span>Cooldown {cooldownSeconds}s</span>
              </span>
            ) : (
              <span>{ecoMode ? 'Low-TPM active' : currentModelSpec.tagline}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
