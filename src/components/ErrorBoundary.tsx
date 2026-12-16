import React from 'react';
import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  inline?: boolean;
  onReset?: () => void;
  onClearAttachments?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error || 'Unexpected error');
    let friendly = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        friendly = parsed.error.includes('Missing or insufficient permissions')
          ? 'Your session permissions changed or expired. Please reload or sign in again.'
          : parsed.error;
      }
    } catch {
      // keep raw
    }
    if (/dynamically imported module|ChunkLoadError|Loading chunk/i.test(friendly)) {
      friendly = 'A workspace module failed to load. Click Retry to recover cleanly.';
    }
    return { hasError: true, message: friendly };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className={
            this.props.inline
              ? 'flex-1 flex items-center justify-center p-6 bg-[#F8FAFC] dark:bg-[#040711] text-slate-900 dark:text-slate-100'
              : 'min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#040711] text-slate-900 dark:text-slate-100 p-6'
          }
        >
          <div className="max-w-md w-full rounded-2xl border border-rose-500/30 bg-white dark:bg-[#0B1224] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-500 dark:text-rose-400">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h1 className="font-display text-lg font-bold">VEXORA AI encountered an issue</h1>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {this.state.message}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {this.props.onClearAttachments && (
                <button
                  type="button"
                  onClick={() => {
                    this.props.onClearAttachments?.();
                    this.setState({ hasError: false, message: '' });
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Attachment &amp; Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  this.props.onReset?.();
                  this.setState({ hasError: false, message: '' });
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{this.props.onReset ? 'Retry Workspace' : 'Retry'}</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Reload Page</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
