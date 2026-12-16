import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Monitor,
  RefreshCw,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import type { PolicyConsentRecord, SecurityLegalTab } from '../types/vexora';
import type { PWAUpdateStatus } from '../utils/pwaUpdater';
import {
  DEVICE_PROTECTION_GUARANTEES,
  evaluateClientSafetyChecks,
  VEXORA_POLICY_LAST_UPDATED,
  VEXORA_POLICY_VERSION,
  type ServerSecurityStatus,
} from '../utils/securityPolicy';

interface PWAInstallModalProps {
  open: boolean;
  onClose: () => void;
  isIOS: boolean;
  isInstalled: boolean;
  canNativeInstall: boolean;
  onTriggerNativeInstall: () => Promise<void> | void;
  updateAvailable?: boolean;
  updateStatus?: PWAUpdateStatus;
  onCheckOrApplyUpdate?: () => void;
  consent: PolicyConsentRecord;
  onChangeConsent: (accepted: boolean) => void;
  onOpenSecurityCenter: (tab: SecurityLegalTab) => void;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({
  open,
  onClose,
  isIOS,
  isInstalled,
  canNativeInstall,
  onTriggerNativeInstall,
  updateAvailable = false,
  updateStatus = 'idle',
  onCheckOrApplyUpdate,
  consent,
  onChangeConsent,
  onOpenSecurityCenter,
}) => {
  const [serverStatus, setServerStatus] = useState<ServerSecurityStatus | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch('/api/security/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ServerSecurityStatus | null) => {
        if (active && data) setServerStatus(data);
      })
      .catch(() => {
        if (active) setServerStatus(null);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const safetyChecks = useMemo(() => {
    if (typeof window === 'undefined') return [];
    return evaluateClientSafetyChecks({
      isSecureContext: window.isSecureContext,
      hostname: window.location.hostname,
      hasServiceWorkerSupport: 'serviceWorker' in navigator,
      serverStatus,
    });
  }, [serverStatus]);

  if (!open) return null;

  const allChecksPassed = safetyChecks.every((c) => c.passed);

  const handleInstallAction = async () => {
    if (!consent.accepted || installing) return;
    setInstalling(true);
    try {
      await onTriggerNativeInstall();
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-install-title"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
              <img
                src="/pwa-192x192.png"
                alt="VEXORA AI installed app icon"
                className="h-12 w-12 rounded-xl border border-cyan-500/35 object-cover shadow-md shadow-cyan-500/15"
              />
              <span
                className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-white dark:border-[#0B1224] bg-emerald-500 text-white"
                aria-hidden="true"
              >
                <ShieldCheck className="h-3 w-3" />
              </span>
            </div>
            <div>
              <h2 id="pwa-install-title" className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Install VEXORA AI Safely
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sandboxed browser PWA · Zero executable binaries · Policy v{VEXORA_POLICY_VERSION}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Live Pre-Install Device Safety Checklist */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-white">
              Device Safety Verification
            </span>
            <span
              className={`inline-flex items-center gap-1 text-xs font-semibold ${
                allChecksPassed
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {allChecksPassed ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              <span>
                <span className="tabular-nums">
                  {safetyChecks.filter((c) => c.passed).length}/{safetyChecks.length}
                </span>{' '}
                Verified
              </span>
            </span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {safetyChecks.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <div className="flex items-start gap-2 min-w-0">
                  {item.passed ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {item.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                </div>
                <span
                  className={`shrink-0 text-[11px] font-medium whitespace-nowrap ${
                    item.passed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {item.statusText}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Expandable Device Protection & Policy Summary */}
        <div className="border-t border-b border-slate-200 dark:border-slate-800 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors"
            >
              <Lock className="h-3.5 w-3.5 text-cyan-500" />
              <span>How VEXORA protects your device</span>
              {showDetails ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSecurityCenter('privacy');
                }}
                className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
              >
                <FileText className="h-3 w-3" />
                <span>Privacy Policy</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSecurityCenter('terms');
                }}
                className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
              >
                <ExternalLink className="h-3 w-3" />
                <span>Terms of Use</span>
              </button>
            </div>
          </div>

          {showDetails && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
              {DEVICE_PROTECTION_GUARANTEES.map((g) => (
                <div
                  key={g.title}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-2.5 space-y-1"
                >
                  <p className="font-semibold text-slate-800 dark:text-slate-100">{g.title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {g.description}
                  </p>
                </div>
              ))}
              <p className="sm:col-span-2 text-[11px] text-slate-500 dark:text-slate-400">
                Policy updated {VEXORA_POLICY_LAST_UPDATED}. You can export or wipe all local device data anytime from Security &amp; Legal.
              </p>
            </div>
          )}
        </div>

        {/* Consent Gate */}
        {!isInstalled && (
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={consent.accepted}
              onChange={(e) => onChangeConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-cyan-500"
            />
            <span className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
              I have reviewed VEXORA AI&apos;s{' '}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onClose();
                  onOpenSecurityCenter('privacy');
                }}
                className="font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
              >
                Privacy Policy
              </button>{' '}
              and{' '}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onClose();
                  onOpenSecurityCenter('terms');
                }}
                className="font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
              >
                Terms of Use
              </button>
              , and understand the app installs safely inside my browser&apos;s sandbox.
            </span>
          </label>
        )}

        {isInstalled ? (
          <div className="space-y-3">
            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>VEXORA AI is installed and running inside a sandboxed standalone window.</span>
            </div>
            {onCheckOrApplyUpdate && (
              <button
                type="button"
                onClick={onCheckOrApplyUpdate}
                disabled={updateStatus === 'checking' || updateStatus === 'updating'}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-60 transition-colors"
              >
                <RefreshCw
                  className={`h-4 w-4 ${
                    updateStatus === 'checking' || updateStatus === 'updating' ? 'animate-spin' : ''
                  }`}
                />
                <span>
                  {updateAvailable
                    ? 'Update Available — Install & Reload Now'
                    : updateStatus === 'updating'
                      ? 'Applying Update...'
                      : updateStatus === 'checking'
                        ? 'Checking for Updates...'
                        : updateStatus === 'up-to-date'
                          ? 'You Are on the Latest Version'
                          : 'Check for App Updates'}
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {canNativeInstall && (
              <button
                type="button"
                disabled={!consent.accepted || installing}
                onClick={() => void handleInstallAction()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-cyan-500/20 hover:opacity-95 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
              >
                <Download className="h-4 w-4" />
                <span>
                  {installing
                    ? 'Preparing Secure Install...'
                    : consent.accepted
                      ? 'Install VEXORA AI Now'
                      : 'Accept Policy & Terms Above to Install'}
                </span>
              </button>
            )}

            {!consent.accepted && !canNativeInstall && (
              <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                Check the consent box above to unlock step-by-step installation instructions for your device.
              </p>
            )}

            {consent.accepted &&
              (isIOS ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 text-sm text-slate-700 dark:text-slate-300 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                    <Smartphone className="h-4 w-4 text-cyan-500" />
                    <span>iPhone &amp; iPad (Safari)</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
                    <li>
                      Tap the{' '}
                      <span className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400">
                        <Share className="h-3.5 w-3.5" /> Share
                      </span>{' '}
                      button in Safari&apos;s toolbar.
                    </li>
                    <li>
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </li>
                    <li>
                      Tap <strong>Add</strong> to launch VEXORA AI in its isolated standalone container.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-300">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-1.5">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                      <Monitor className="h-4 w-4 text-cyan-500" />
                      <span>Desktop Browser</span>
                    </div>
                    <p className="leading-relaxed">
                      Click the install icon in your address bar, or open browser menu &rarr;{' '}
                      <strong>Install VEXORA AI</strong>.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-1.5">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                      <Smartphone className="h-4 w-4 text-violet-500" />
                      <span>Mobile Device</span>
                    </div>
                    <p className="leading-relaxed">
                      Android Chrome: menu &rarr; <strong>Install app</strong>. iOS Safari: <strong>Share &rarr; Add to Home Screen</strong>.
                    </p>
                  </div>
                </div>
              ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSecurityCenter('security');
            }}
            className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors"
          >
            Open Security &amp; Legal Center
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
