import React from 'react';
import { AlertTriangle, Check, ShieldAlert, X } from 'lucide-react';

export interface PendingWorkspaceAction {
  id: string;
  serviceName: string;
  actionTitle: string;
  description: string;
  details: Array<{ label: string; value: string }>;
  isDestructive?: boolean;
  execute: () => Promise<void>;
}

interface ConfirmActionModalProps {
  action: PendingWorkspaceAction | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  action,
  busy,
  onCancel,
  onConfirm,
}) => {
  if (!action) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vexora-confirm-action-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-2xl border border-cyan-500/35 bg-white dark:bg-[#090F20] p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                action.isDestructive
                  ? 'bg-rose-500/15 text-rose-500'
                  : 'bg-cyan-500/15 text-cyan-500'
              }`}
            >
              {action.isDestructive ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <ShieldAlert className="h-5 w-5" />
              )}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                {action.serviceName} · Explicit Confirmation Required
              </p>
              <h3
                id="vexora-confirm-action-title"
                className="font-display text-lg font-bold text-slate-900 dark:text-white"
              >
                {action.actionTitle}
              </h3>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Cancel action"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300">{action.description}</p>

        {action.details.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3.5 space-y-2 max-h-56 overflow-y-auto">
            {action.details.map((item, idx) => (
              <div key={`${item.label}-${idx}`} className="text-xs">
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {item.label}:{' '}
                </span>
                <span className="text-slate-900 dark:text-slate-100 break-words whitespace-pre-wrap">
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-md transition-opacity disabled:opacity-60 ${
              action.isDestructive
                ? 'bg-rose-600 hover:bg-rose-500'
                : 'bg-gradient-to-r from-cyan-500 to-violet-600 hover:opacity-95'
            }`}
          >
            <Check className="h-3.5 w-3.5" />
            <span>{busy ? 'Executing...' : 'Confirm & Execute'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
