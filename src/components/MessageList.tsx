import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Activity,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Film,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { ChatMessage } from '../types/vexora';
import type { TTSStatus } from '../hooks/useTTS';
import { VEXORA_MODELS } from '../utils/vexoraLogic';
import { formatPlainReadableText, formatReadableMathMarkdown } from '../utils/mathEngine';
import { copyTextToClipboard } from '../utils/clipboard';
import { isSafeExternalUrl } from '../utils/securityPolicy';
import { VexoraMark } from './VexoraMark';

interface MessageListProps {
  messages: ChatMessage[];
  isGenerating: boolean;
  onRegenerate: (assistantMsgId: string) => void;
  onEditMessage: (userMsgId: string, newContent: string) => void;
  ttsStatus: TTSStatus;
  ttsActiveId: string | null;
  onSpeak: (text: string, msgId: string) => void;
  onPauseTTS: () => void;
  onResumeTTS: () => void;
  onStopTTS: () => void;
}

const CodeBlock: React.FC<{ className?: string; children?: React.ReactNode }> = ({
  className,
  children,
}) => {
  const [copied, setCopied] = useState(false);
  const raw = String(children || '').replace(/\n$/, '');
  const langMatch = /language-(\w+)/.exec(className || '');
  const isInline = !className && !raw.includes('\n');

  if (isInline) {
    return (
      <code className="rounded-md bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 text-[0.84em] font-mono text-cyan-700 dark:text-cyan-300">
        {children}
      </code>
    );
  }

  const handleCopy = () => {
    void copyTextToClipboard(raw).then((ok) => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3.5 py-1.5 text-xs text-slate-400">
        <span className="font-mono">{langMatch?.[1] || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-xs text-slate-300 hover:text-cyan-400 transition-colors"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-xs sm:text-[13px] leading-relaxed font-mono">
        <code>{raw}</code>
      </pre>
    </div>
  );
};

export const VexoraSynthesisingBanner: React.FC = () => (
  <div
    data-testid="vexora-synthesising"
    className="flex items-center gap-3 py-2"
    aria-live="polite"
  >
    <div className="relative flex h-7 w-7 items-center justify-center">
      <span className="vexora-orbit-spin absolute inset-0 rounded-full border-2 border-transparent border-t-cyan-400 border-r-violet-500" />
      <VexoraMark className="h-4 w-4" />
    </div>
    <div className="flex items-center gap-2.5">
      <span className="vexora-shimmer-text font-display text-sm font-semibold tracking-wide">
        VEXORA is synthesising...
      </span>
      <span className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
        <span className="vexora-wave-bar w-0.5 h-full rounded-full bg-cyan-400" style={{ animationDelay: '0ms' }} />
        <span className="vexora-wave-bar w-0.5 h-full rounded-full bg-blue-400" style={{ animationDelay: '160ms' }} />
        <span className="vexora-wave-bar w-0.5 h-full rounded-full bg-violet-400" style={{ animationDelay: '320ms' }} />
        <span className="vexora-wave-bar w-0.5 h-full rounded-full bg-cyan-400" style={{ animationDelay: '480ms' }} />
      </span>
    </div>
  </div>
);

const VideoAttachmentPreview: React.FC<{ src: string; name: string }> = ({ src, name }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-cyan-500/25 bg-slate-100 dark:bg-slate-900/75 px-3 py-2.5 text-xs text-slate-700 dark:text-slate-200">
        <Film className="h-4 w-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
        <div className="min-w-0">
          <p className="truncate font-medium">{name}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Preview unavailable — video processed for AI
          </p>
        </div>
      </div>
    );
  }

  return (
    <video
      src={src}
      controls
      playsInline
      preload="metadata"
      onError={() => setFailed(true)}
      className="max-h-48 w-full rounded-xl bg-slate-950"
    />
  );
};

export const MessageList: React.FC<MessageListProps> = ({
  messages,
  isGenerating,
  onRegenerate,
  onEditMessage,
  ttsStatus,
  ttsActiveId,
  onSpeak,
  onPauseTTS,
  onResumeTTS,
  onStopTTS,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const handleCopyMessage = (msg: ChatMessage) => {
    const textToCopy =
      msg.role === 'assistant' ? formatPlainReadableText(msg.content) : msg.content;
    void copyTextToClipboard(textToCopy).then((ok) => {
      if (!ok) return;
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((curr) => (curr === msg.id ? null : curr)), 1800);
    });
  };

  return (
    <div className="w-full max-w-3xl mx-auto space-y-6 py-4">
      {messages.map((msg, idx) => {
        const isLastAssistant =
          msg.role === 'assistant' && idx === messages.length - 1;
        const isSynthesising = isGenerating && isLastAssistant && !msg.content;
        const isThisSpeaking = ttsActiveId === msg.id;

        if (msg.role === 'user') {
          return (
            <div key={msg.id} className="flex flex-col items-end gap-1.5">
              {editingId === msg.id ? (
                <div className="w-full max-w-xl rounded-2xl border border-cyan-500/40 bg-white dark:bg-[#0E172E] p-3 space-y-2 shadow-lg">
                  <textarea
                    rows={3}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    aria-label="Edit your prompt"
                    className="w-full resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editDraft.trim()) {
                          onEditMessage(msg.id, editDraft.trim());
                        }
                        setEditingId(null);
                      }}
                      className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-600"
                    >
                      Save &amp; Resend
                    </button>
                  </div>
                </div>
              ) : (
                <div className="group max-w-[85%] sm:max-w-[78%]">
                  <div className="rounded-3xl rounded-tr-md bg-gradient-to-br from-cyan-500/15 via-blue-500/15 to-violet-500/15 border border-cyan-500/25 px-4 py-3 text-sm sm:text-[15px] text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mb-2.5 space-y-2">
                        {msg.attachments.map((att) => {
                          const isVideo = att.mimeType.startsWith('video/');
                          const isImage = att.mimeType.startsWith('image/');
                          const imgSrc =
                            att.previewUrl ||
                            (isImage && att.dataBase64
                              ? `data:${att.mimeType};base64,${att.dataBase64}`
                              : null);
                          return (
                            <div key={att.id} className="space-y-1">
                              {isVideo && att.previewUrl && (
                                <VideoAttachmentPreview src={att.previewUrl} name={att.name} />
                              )}
                              {isImage && imgSrc && (
                                <img
                                  src={imgSrc}
                                  alt={att.name}
                                  className="max-h-44 rounded-xl object-contain"
                                />
                              )}
                              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-700 dark:text-cyan-300">
                                {isVideo && <Film className="h-3.5 w-3.5" />}
                                <span>Attached: {att.name}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {msg.content}
                  </div>
                  <div className="mt-1 flex justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(msg.id);
                        setEditDraft(msg.content);
                      }}
                      aria-label="Edit message"
                      className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-slate-400 hover:text-cyan-500"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        }

        const safeSources = (msg.sources || []).filter((s) => isSafeExternalUrl(s.uri));
        const hasMapSources = safeSources.some(
          (s) => s.kind === 'maps' || s.kind === 'review'
        );

        return (
          <div key={msg.id} className="flex items-start gap-3.5">
            <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-cyan-500/30 bg-slate-900/5 dark:bg-slate-900">
              <VexoraMark className="h-5 w-5" />
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display font-semibold text-slate-800 dark:text-slate-200">
                    {VEXORA_MODELS[msg.modelId || 'core']?.name || 'VEXORA Core'}
                  </span>
                  {msg.quickAnswerMode && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Quick Answer</span>
                    </>
                  )}
                  {(msg.usedLiveData || (!hasMapSources && safeSources.length > 0)) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                        <Activity className="h-3 w-3" />
                        <span>Live Data</span>
                      </span>
                    </>
                  )}
                </div>

                {!isSynthesising && msg.content && (
                  <button
                    type="button"
                    onClick={() => handleCopyMessage(msg)}
                    aria-label="Copy answer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/70 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-cyan-500/50 hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors"
                  >
                    {copiedId === msg.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
              </div>

              {isSynthesising ? (
                <VexoraSynthesisingBanner />
              ) : (
                <div
                  className={`rounded-2xl px-1 py-0.5 ${
                    msg.isError
                      ? 'border border-rose-500/30 bg-rose-500/10 p-3.5 text-rose-700 dark:text-rose-300 text-sm'
                      : 'text-slate-800 dark:text-slate-100 vexora-markdown'
                  }`}
                >
                  {msg.isError ? (
                    <p>{msg.content}</p>
                  ) : (
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        code({ className, children }) {
                          return <CodeBlock className={className}>{children}</CodeBlock>;
                        },
                        a({ href, children }) {
                          if (!href || !isSafeExternalUrl(href)) {
                            return <span className="underline decoration-dotted">{children}</span>;
                          }
                          return (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-cyan-600 dark:text-cyan-400 hover:underline"
                            >
                              {children}
                            </a>
                          );
                        },
                      }}
                    >
                      {formatReadableMathMarkdown(msg.content)}
                    </ReactMarkdown>
                  )}
                  {isGenerating && isLastAssistant && msg.content && (
                    <div className="mt-2">
                      <VexoraSynthesisingBanner />
                    </div>
                  )}
                </div>
              )}

              {/* Grounded Web & Maps Sources */}
              {safeSources.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                    {hasMapSources ? (
                      <MapPin className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Activity className="h-3.5 w-3.5 text-emerald-500" />
                    )}
                    <span>{hasMapSources ? 'Grounded Maps & Real-Time Sources' : 'Real-Time Sources'}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    {safeSources.map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-cyan-600 dark:text-cyan-400 hover:underline max-w-[260px]"
                      >
                        {src.kind === 'maps' || src.kind === 'review' ? (
                          <MapPin className="h-3 w-3 shrink-0 text-emerald-500" />
                        ) : null}
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Action Bar */}
              {!isSynthesising && msg.content && (
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  <button
                    type="button"
                    onClick={() => handleCopyMessage(msg)}
                    aria-label="Copy response"
                    className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
                  >
                    {copiedId === msg.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRegenerate(msg.id)}
                    disabled={isGenerating}
                    aria-label={msg.isError ? 'Retry response' : 'Regenerate response'}
                    className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 transition-colors"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{msg.isError ? 'Retry' : 'Regenerate'}</span>
                  </button>

                  {!msg.isError && !isThisSpeaking && (
                    <button
                      type="button"
                      onClick={() => onSpeak(formatReadableMathMarkdown(msg.content), msg.id)}
                      aria-label="Read response aloud"
                      className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-cyan-500 transition-colors"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Read Aloud</span>
                    </button>
                  )}

                  {isThisSpeaking && (
                    <div className="flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-xs text-cyan-700 dark:text-cyan-300">
                      {ttsStatus === 'loading' ? (
                        <span className="px-1">Preparing audio...</span>
                      ) : ttsStatus === 'playing' ? (
                        <button
                          type="button"
                          onClick={onPauseTTS}
                          aria-label="Pause audio"
                          className="flex items-center gap-1 px-1 hover:text-white"
                        >
                          <Pause className="h-3 w-3" />
                          <span>Pause</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onResumeTTS}
                          aria-label="Resume audio"
                          className="flex items-center gap-1 px-1 hover:text-white"
                        >
                          <Play className="h-3 w-3" />
                          <span>Resume</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onStopTTS}
                        aria-label="Stop audio"
                        className="flex items-center gap-1 px-1 text-rose-500 hover:text-rose-400"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        <span>Stop</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
