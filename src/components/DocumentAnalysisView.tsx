import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Camera,
  Check,
  Copy,
  FileText,
  Film,
  Paperclip,
  Play,
  Volume2,
  X,
} from 'lucide-react';
import type { ChatAttachment, VexoraModelId } from '../types/vexora';
import { VEXORA_MODELS } from '../utils/vexoraLogic';
import { formatPlainReadableText, formatReadableMathMarkdown } from '../utils/mathEngine';
import { copyTextToClipboard } from '../utils/clipboard';
import { processFilesToAttachments } from '../utils/mediaAttachments';
import { CameraCaptureModal } from './CameraCaptureModal';
import { VexoraSynthesisingBanner } from './MessageList';

interface DocumentAnalysisViewProps {
  selectedModel: VexoraModelId;
  language: string;
  authToken: string | null;
  onSpeak: (text: string, id: string) => void;
}

export const DocumentAnalysisView: React.FC<DocumentAnalysisViewProps> = ({
  selectedModel,
  language,
  authToken,
  onSpeak,
}) => {
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [prompt, setPrompt] = useState(
    'Provide an executive summary, key facts, and any risks or action items.'
  );
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleFiles = async (files: FileList | File[] | null) => {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    setUploadingMedia(true);
    setError(null);
    try {
      const { attachments: next, errors } = await processFilesToAttachments(list, 4);
      if (next.length > 0) {
        setAttachments((prev) => [...prev, ...next]);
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

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (attachments.length === 0 && !prompt.trim()) return;
    setRunning(true);
    setError(null);
    setOutput('');

    const hasVideo = attachments.some((a) => a.mimeType.startsWith('video/'));
    const hasPdf = attachments.some((a) => a.mimeType === 'application/pdf');
    const toolId = hasVideo ? 'video-analyzer' : hasPdf ? 'pdf-reader' : 'document-analyzer';

    try {
      const res = await fetch('/api/tools/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          toolId,
          prompt,
          attachments,
          modelId: selectedModel,
          language,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Document analysis failed.');
      }
      const reader = res.body?.getReader();
      if (!reader) throw new Error('Stream unavailable');
      const decoder = new TextDecoder();
      let buf = '';
      let ev = 'chunk';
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
            if (ev === 'chunk' && p.text) setOutput((prev) => prev + p.text);
            if (ev === 'error' && p.error) throw new Error(p.error);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze document.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-cyan-500/15 p-2.5 text-cyan-500">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Document, Media &amp; PDF Analysis
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Engine: {VEXORA_MODELS[selectedModel].name} · Upload PDFs, CSVs, images, videos, or capture directly from camera
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCameraOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5 text-cyan-500" />
            <span>Camera Snapshot</span>
          </button>
        </div>

        <form onSubmit={handleAnalyze} className="mt-5 space-y-4">
          <label className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-6 cursor-pointer hover:border-cyan-500/60 transition-colors">
            <Paperclip className="h-6 w-6 text-cyan-500 mb-2" />
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {uploadingMedia
                ? 'Uploading media to VEXORA...'
                : 'Click to attach PDF, Video, Audio, CSV, TXT, Markdown, or Image'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Up to 4 files analyzed simultaneously (videos up to 75 MB)
            </span>
            <input
              type="file"
              multiple
              accept="video/*,audio/*,application/pdf,image/*,text/*,.md,.csv,.json"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files ? Array.from(e.target.files) : [];
                e.target.value = '';
                if (picked.length > 0) {
                  void handleFiles(picked);
                }
              }}
            />
          </label>

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
                >
                  {att.mimeType.startsWith('video/') && <Film className="h-3.5 w-3.5 text-cyan-500" />}
                  <span>{att.name}</span>
                  <span className="text-slate-400 tabular-nums">
                    {att.size >= 1024 * 1024
                      ? `${(att.size / (1024 * 1024)).toFixed(1)} MB`
                      : `${Math.max(1, Math.round(att.size / 1024))} KB`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                    aria-label={`Remove ${att.name}`}
                    className="text-slate-400 hover:text-rose-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div>
            <label htmlFor="doc-question" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Analysis Goal or Document Text
            </label>
            <textarea
              id="doc-question"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3.5 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={running || uploadingMedia || (attachments.length === 0 && !prompt.trim())}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              <span>{running ? 'Analyzing...' : 'Analyze File'}</span>
            </button>
          </div>
        </form>
      </div>

      {(running || output || error) && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Analysis Findings
            </span>
            {output && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSpeak(output, 'doc-analysis-output')}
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
        </div>
      )}

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onAttach={(att) => setAttachments((prev) => [...prev, att])}
      />
    </div>
  );
};
