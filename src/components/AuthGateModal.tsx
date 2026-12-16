import React, { useState } from 'react';
import { Cloud, ShieldCheck, X, Zap } from 'lucide-react';
import type { RgbEffectLevel } from '../types/vexora';
import { formatFirebaseAuthError } from '../utils/syncStorage';
import { loadFirebaseModule } from '../utils/firebaseBridge';
import { LazyVexoraLogo } from './LazyVexoraLogo';
import { VexoraMark } from './VexoraMark';

interface AuthGateModalProps {
  mode: 'landing' | 'modal';
  rgbEffects: RgbEffectLevel;
  onSuccess: () => void;
  onContinueAsGuest: () => void;
  onClose?: () => void;
}

export const AuthGateModal: React.FC<AuthGateModalProps> = ({
  mode,
  rgbEffects,
  onSuccess,
  onContinueAsGuest,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      const { signInWithGooglePopup } = await loadFirebaseModule();
      await signInWithGooglePopup();
      onSuccess();
    } catch (err) {
      const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
      setError(formatFirebaseAuthError(err, hostname));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={
        mode === 'landing'
          ? 'min-h-screen w-full flex flex-col lg:flex-row items-center justify-center bg-[#F8FAFC] dark:bg-[#040711] px-4 py-8 relative overflow-hidden'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm'
      }
      role="dialog"
      aria-modal="true"
      aria-labelledby="vexora-auth-heading"
    >
      {mode === 'landing' && rgbEffects !== 'off' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div className="absolute -top-32 -left-24 h-96 w-96 rounded-full bg-cyan-500/15 blur-3xl" />
          <div className="absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-violet-600/15 blur-3xl" />
        </div>
      )}

      <div
        className={`relative z-10 w-full ${
          mode === 'landing' ? 'max-w-5xl grid grid-cols-1 lg:grid-cols-2 gap-8 items-center' : 'max-w-md'
        }`}
      >
        {mode === 'landing' && (
          <div className="flex flex-col items-center lg:items-start text-center lg:text-left space-y-5 px-2">
            <div className="flex items-center gap-3">
              <VexoraMark className="w-9 h-9" />
              <span className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                VEXORA AI
              </span>
            </div>

            <div className="my-1">
              <LazyVexoraLogo aiState="idle" size="lg" rgbEffects={rgbEffects} />
            </div>

            <div className="space-y-2 max-w-md">
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                INTELLIGENCE WITHOUT LIMITS.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
                One AI. Infinite Possibilities. Real-time reasoning, voice interaction, and specialized tools in one unified workspace.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-md pt-1 text-left">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0B1224]/80 p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                  <Zap className="w-3.5 h-3.5" />
                  <span>Guest Access</span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Instant access to <strong>VEXORA Core</strong> with tools, voice, and live vision.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0B1224]/80 p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-violet-600 dark:text-violet-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Google Account</span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Unlocks <strong>VEXORA Titan</strong>, <strong>VEXORA Swift</strong>, and Cloud Firestore sync.
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224]/95 p-6 sm:p-7 shadow-2xl space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2
                id="vexora-auth-heading"
                className="font-display text-xl font-bold text-slate-900 dark:text-white"
              >
                Sign In to VEXORA AI
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Unlock VEXORA Titan, VEXORA Swift &amp; Cloud Firestore conversation sync
              </p>
            </div>
            {mode === 'modal' && onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close sign in modal"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-4 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
              <Cloud className="h-4 w-4 text-cyan-500" />
              <span>Included with your signed-in workspace</span>
            </div>
            <ul className="space-y-1.5 pl-1">
              <li>• Full access to VEXORA Core, VEXORA Swift, and VEXORA Titan</li>
              <li>• Real-time Cloud Firestore sync for chat history, preferences &amp; memory</li>
              <li>• Installable across desktop &amp; mobile devices</li>
            </ul>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGoogleSignIn()}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-cyan-500 via-blue-600 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-cyan-500/20 hover:opacity-95 disabled:opacity-60 transition-opacity"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>{loading ? 'Connecting with Google...' : 'Sign In with Google'}</span>
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              <span className="mx-3 shrink-0 text-[11px] font-medium text-slate-400">or</span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            </div>

            <button
              type="button"
              onClick={onContinueAsGuest}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <span>Continue as Guest (VEXORA Core)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
