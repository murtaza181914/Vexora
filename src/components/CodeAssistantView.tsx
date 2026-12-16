import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Code2, Play, Copy, Check, Volume2 } from 'lucide-react';
import type { VexoraModelId } from '../types/vexora';
import { VEXORA_MODELS } from '../utils/vexoraLogic';
import { formatReadableMathMarkdown } from '../utils/mathEngine';
import { copyTextToClipboard } from '../utils/clipboard';
import { VexoraSynthesisingBanner } from './MessageList';

interface CodeAssistantViewProps {
  selectedModel: VexoraModelId;
  language: string;
  authToken: string | null;
  onSpeak: (text: string, id: string) => void;
}

const CODE_MODES = ['Generate', 'Debug', 'Refactor', 'Explain', 'Write Unit Tests'] as const;

export const CodeAssistantView: React.FC<CodeAssistantViewProps> = ({
  selectedModel,
  language,
  authToken,
  onSpeak,
}) => {
  const [mode, setMode] = useState<(typeof CODE_MODES)[number]>('Generate');
  const [stack, setStack] = useState('TypeScript');
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setRunning(true);
    setError(null);
    setOutput('');

    try {
      const res = await fetch('/api/tools/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          toolId: 'code-generator',
          extraInput: `${mode} in ${stack}`,
          prompt,
          modelId: selectedModel,
          language,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Code assistant request failed.');
      }
      const reader = res.body?.getReader();
      if (!reader) throw new Error('Stream unavailable.');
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
      setError(err instanceof Error ? err.message : 'Failed to run code assistant.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-500/15 p-2.5 text-blue-500">
              <Code2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                VEXORA Code Assistant
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Engine: {VEXORA_MODELS[selectedModel].name} · Generate, debug, refactor &amp; test
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1">
            {CODE_MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  mode === m
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleRun} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1">
              <label htmlFor="code-stack" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Language / Stack
              </label>
              <input
                id="code-stack"
                type="text"
                value={stack}
                onChange={(e) => setStack(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="code-prompt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Specification or Code Snippet
            </label>
            <textarea
              id="code-prompt"
              rows={6}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Paste code to debug/refactor or describe the module you want VEXORA to build..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3.5 font-mono text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={running || !prompt.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              <span>{running ? 'Synthesising...' : `${mode} Code`}</span>
            </button>
          </div>
        </form>
      </div>

      {(running || output || error) && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Output
            </span>
            {output && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSpeak(output, 'code-assistant-output')}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Read Aloud</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void copyTextToClipboard(formatReadableMathMarkdown(output)).then((ok) => {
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
    </div>
  );
};
