import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Copy,
  Film,
  Paperclip,
  Play,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { ChatAttachment, GroundingSource, ToolDefinition, VexoraModelId } from '../types/vexora';
import { AI_TOOLS_CATALOG, VEXORA_MODELS } from '../utils/vexoraLogic';
import { formatPlainReadableText, formatReadableMathMarkdown } from '../utils/mathEngine';
import { copyTextToClipboard } from '../utils/clipboard';
import { processFilesToAttachments } from '../utils/mediaAttachments';
import { CameraCaptureModal } from './CameraCaptureModal';
import { VexoraSynthesisingBanner } from './MessageList';

interface AIToolsDashboardProps {
  selectedModel: VexoraModelId;
  language: string;
  authToken: string | null;
  onSpeak: (text: string, id: string) => void;
}

const CATEGORIES = [
  'All',
  'Writing & Research',
  'Code & Data',
  'Study & Productivity',
  'Media & Worlds',
] as const;

const VIDEO_PROMPT_CHIPS = [
  'Timestamped chapter summary (MM:SS)',
  'Extract spoken quotes & visual cues',
  'List key actions, people & objects',
];

export const AIToolsDashboard: React.FC<AIToolsDashboardProps> = ({
  selectedModel,
  language,
  authToken,
  onSpeak,
}) => {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [activeTool, setActiveTool] = useState<ToolDefinition | null>(null);
  const [prompt, setPrompt] = useState('');
  const [extraInput, setExtraInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [output, setOutput] = useState('');
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const filteredTools = useMemo(() => {
    if (category === 'All') return AI_TOOLS_CATALOG;
    return AI_TOOLS_CATALOG.filter((t) => t.category === category);
  }, [category]);

  const handleFileChange = async (files: FileList | File[] | null) => {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    setUploadingMedia(true);
    setError(null);
    try {
      const { attachments: loaded, errors } = await processFilesToAttachments(list, 4);
      if (loaded.length > 0) {
        setAttachments((prev) => [...prev, ...loaded]);
      }
      if (errors.length > 0) {
        setError(errors.join(' '));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload selected media.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleRunTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTool || activeTool.comingSoon) return;
    setError(null);
    setOutput('');
    setSources([]);
    setRunning(true);

    try {
      const res = await fetch('/api/tools/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          toolId: activeTool.id,
          prompt,
          extraInput,
          modelId: selectedModel,
          language,
          attachments,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Tool error (${res.status})`);
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('Streaming unavailable');

      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'chunk';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const payload = JSON.parse(line.slice(5).trim()) as {
              text?: string;
              error?: string;
              sources?: GroundingSource[];
            };
            if (currentEvent === 'chunk' && payload.text) {
              setOutput((prev) => prev + payload.text);
            } else if (currentEvent === 'sources' && payload.sources) {
              setSources(payload.sources);
            } else if (currentEvent === 'error' && payload.error) {
              throw new Error(payload.error);
            }
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run tool.');
    } finally {
      setRunning(false);
    }
  };

  if (activeTool) {
    const hasVideoAttachment = attachments.some((a) => a.mimeType.startsWith('video/'));
    const showMediaControls = Boolean(activeTool.supportsFile || activeTool.supportsVideo);
    const showVideoChips = activeTool.id === 'video-analyzer' || hasVideoAttachment;

    return (
      <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
        <button
          type="button"
          onClick={() => {
            setActiveTool(null);
            setOutput('');
            setError(null);
            setSources([]);
            setAttachments([]);
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-cyan-500 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to All AI Tools</span>
        </button>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{activeTool.category}</span>
                <span aria-hidden="true">·</span>
                <span>{VEXORA_MODELS[selectedModel].name}</span>
              </div>
              <h2 className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
                {activeTool.name}
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                {activeTool.description}
              </p>
            </div>
          </div>

          {activeTool.comingSoon ? (
            <div className="mt-6 rounded-xl border border-violet-500/30 bg-violet-500/10 p-5 text-sm text-violet-800 dark:text-violet-200 space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <Clock className="h-4 w-4" />
                <span>Coming Soon</span>
              </div>
              <p>{activeTool.comingSoonReason}</p>
            </div>
          ) : (
            <form onSubmit={handleRunTool} className="mt-5 space-y-4">
              {activeTool.extraFieldLabel && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {activeTool.extraFieldLabel}
                  </label>
                  <input
                    type="text"
                    value={extraInput}
                    onChange={(e) => setExtraInput(e.target.value)}
                    placeholder={activeTool.extraFieldPlaceholder}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {activeTool.inputLabel}
                </label>
                <textarea
                  rows={5}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder={activeTool.placeholder}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none"
                />

                {showVideoChips && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {VIDEO_PROMPT_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setPrompt(chip)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300 hover:border-cyan-500/60 hover:text-cyan-600 dark:hover:text-cyan-300"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {showMediaControls && (
                    <>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500/50">
                        <Paperclip className="h-3.5 w-3.5" />
                        <span>
                          {uploadingMedia ? 'Uploading media...' : 'Attach Video / PDF / File'}
                        </span>
                        <input
                          type="file"
                          multiple
                          accept="video/*,audio/*,image/*,application/pdf,text/*,.md,.csv,.json"
                          className="hidden"
                          onChange={(e) => {
                            const picked = e.target.files ? Array.from(e.target.files) : [];
                            e.target.value = '';
                            if (picked.length > 0) {
                              void handleFileChange(picked);
                            }
                          }}
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => setCameraOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 whitespace-nowrap"
                      >
                        <Camera className="h-3.5 w-3.5 text-cyan-500" />
                        <span>Camera Snapshot</span>
                      </button>
                    </>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={running || uploadingMedia || (!prompt.trim() && attachments.length === 0)}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md hover:opacity-95 disabled:opacity-50"
                >
                  <Play className="h-4 w-4" />
                  <span>{running ? 'Running...' : `Run ${activeTool.name}`}</span>
                </button>
              </div>

              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => {
                    const isVideo = att.mimeType.startsWith('video/');
                    return (
                      <div
                        key={att.id}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
                      >
                        {isVideo && <Film className="h-3.5 w-3.5 text-cyan-500 shrink-0" />}
                        <span className="max-w-[180px] truncate font-medium">{att.name}</span>
                        {att.fileUri && (
                          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            Uploaded
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                          }
                          aria-label={`Remove ${att.name}`}
                          className="text-slate-400 hover:text-rose-500"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </form>
          )}
        </div>

        {(running || output || error) && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Result
              </span>
              {output && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSpeak(output, `tool-${activeTool.id}`)}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Read Aloud</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextToClipboard(formatPlainReadableText(output)).then((ok) => {
                        if (!ok) return;
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
                {error}
              </div>
            )}

            {running && !output && <VexoraSynthesisingBanner />}

            {output && (
              <div className="vexora-markdown text-slate-800 dark:text-slate-100">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {formatReadableMathMarkdown(output)}
                </ReactMarkdown>
              </div>
            )}

            {sources.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                <p className="text-xs font-semibold text-slate-500">Web Sources</p>
                <div className="flex flex-wrap gap-3">
                  {sources.map((s) => (
                    <a
                      key={s.uri}
                      href={s.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline"
                    >
                      {s.title}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <CameraCaptureModal
          open={cameraOpen}
          onClose={() => setCameraOpen(false)}
          onAttach={(att) => setAttachments((prev) => [...prev, att])}
        />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            VEXORA AI Tools Suite
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            15 live VEXORA specialist tools including Video &amp; Media Analysis plus upcoming Vision &amp; Cinema studios.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                category === cat
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredTools.map((tool) => (
          <button
            key={tool.id}
            type="button"
            onClick={() => {
              setActiveTool(tool);
              setPrompt('');
              setExtraInput('');
              setAttachments([]);
              setOutput('');
              setError(null);
            }}
            className="group flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 text-left hover:border-cyan-500/50 transition-all hover:-translate-y-0.5"
          >
            <div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">{tool.category}</span>
                {tool.comingSoon ? (
                  <span className="font-semibold text-violet-600 dark:text-violet-400">
                    Coming Soon
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400">
                    <Sparkles className="h-3 w-3" />
                    Active
                  </span>
                )}
              </div>
              <h3 className="mt-2 font-display text-base font-semibold text-slate-900 dark:text-white group-hover:text-cyan-600 dark:group-hover:text-cyan-300 transition-colors">
                {tool.name}
              </h3>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {tool.description}
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs font-semibold text-cyan-600 dark:text-cyan-400">
              {tool.comingSoon ? 'Preview Roadmap' : 'Launch Tool'} &rarr;
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
