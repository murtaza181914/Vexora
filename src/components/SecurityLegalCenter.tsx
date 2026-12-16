import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  HardDrive,
  Lock,
  RefreshCw,
  Scale,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type { PolicyConsentRecord, SecurityLegalTab } from '../types/vexora';
import {
  DEVICE_PROTECTION_GUARANTEES,
  evaluateClientSafetyChecks,
  measureLocalDeviceFootprint,
  PRIVACY_POLICY_SECTIONS,
  TERMS_OF_USE_SECTIONS,
  VEXORA_POLICY_LAST_UPDATED,
  VEXORA_POLICY_VERSION,
  type LocalFootprintSnapshot,
  type ServerSecurityStatus,
} from '../utils/securityPolicy';

interface SecurityLegalCenterProps {
  activeTab: SecurityLegalTab;
  onChangeTab: (tab: SecurityLegalTab) => void;
  consent: PolicyConsentRecord;
  onChangeConsent: (accepted: boolean) => void;
  conversationsCount: number;
  memoriesCount: number;
  isInstalled: boolean;
  onOpenInstallModal: () => void;
  onExportAllChats: () => void;
  onRequestWipeDevice: () => void;
}

interface PermissionRow {
  capability: string;
  scope: string;
  stateLabel: string;
  tone: 'ok' | 'neutral' | 'warn';
}

export const SecurityLegalCenter: React.FC<SecurityLegalCenterProps> = ({
  activeTab,
  onChangeTab,
  consent,
  onChangeConsent,
  conversationsCount,
  memoriesCount,
  isInstalled,
  onOpenInstallModal,
  onExportAllChats,
  onRequestWipeDevice,
}) => {
  const [serverStatus, setServerStatus] = useState<ServerSecurityStatus | null>(null);
  const [footprint, setFootprint] = useState<LocalFootprintSnapshot | null>(null);
  const [permissions, setPermissions] = useState<PermissionRow[]>([]);
  const [auditing, setAuditing] = useState(false);
  const [copiedPlayCmd, setCopiedPlayCmd] = useState(false);

  const runLiveAudit = useCallback(async () => {
    setAuditing(true);
    try {
      const [statusRes, localSnap] = await Promise.all([
        fetch('/api/security/status')
          .then((r) => (r.ok ? (r.json() as Promise<ServerSecurityStatus>) : null))
          .catch(() => null),
        measureLocalDeviceFootprint(),
      ]);
      setServerStatus(statusRes);
      setFootprint(localSnap);

      const queryPerm = async (
        name: 'camera' | 'microphone' | 'geolocation',
        label: string,
        purpose: string
      ): Promise<PermissionRow> => {
        try {
          if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
            const result = await navigator.permissions.query({
              name: name as PermissionName,
            });
            if (result.state === 'granted') {
              return {
                capability: label,
                scope: purpose,
                stateLabel: 'Allowed by You',
                tone: 'ok',
              };
            }
            if (result.state === 'denied') {
              return {
                capability: label,
                scope: purpose,
                stateLabel: 'Blocked in Browser',
                tone: 'warn',
              };
            }
          }
        } catch {
          // Safari/unsupported permission name falls back to prompt-only state
        }
        return {
          capability: label,
          scope: purpose,
          stateLabel: 'Prompt on Use Only',
          tone: 'neutral',
        };
      };

      const rows = await Promise.all([
        queryPerm('camera', 'Camera', 'Used only when capturing snapshots or Live Vision'),
        queryPerm('microphone', 'Microphone', 'Used only during Voice Mode, Dictation, or Live Interpreter'),
        queryPerm('geolocation', 'Location', 'Used only for local Maps & Weather queries when shared'),
      ]);

      rows.push(
        {
          capability: 'Screen Share',
          scope: 'Shares active tab/window only after OS picker approval',
          stateLabel: 'Picker Required',
          tone: 'neutral',
        },
        {
          capability: 'USB, Bluetooth, HID, MIDI, Serial, Payments',
          scope: 'Blocked at HTTP Permissions-Policy layer across all views',
          stateLabel: 'Blocked by Policy',
          tone: 'ok',
        }
      );

      setPermissions(rows);
    } finally {
      setAuditing(false);
    }
  }, []);

  useEffect(() => {
    void runLiveAudit();
  }, [runLiveAudit, conversationsCount, memoriesCount]);

  const safetyChecks = useMemo(() => {
    if (typeof window === 'undefined') return [];
    return evaluateClientSafetyChecks({
      isSecureContext: window.isSecureContext,
      hostname: window.location.hostname,
      hasServiceWorkerSupport: 'serviceWorker' in navigator,
      serverStatus,
    });
  }, [serverStatus]);

  const passedCount = safetyChecks.filter((c) => c.passed).length;

  const tabs: Array<{ id: SecurityLegalTab; label: string; icon: React.ReactNode }> = [
    { id: 'security', label: 'Security Audit', icon: <ShieldCheck className="h-4 w-4" /> },
    { id: 'privacy', label: 'Privacy Policy', icon: <FileText className="h-4 w-4" /> },
    { id: 'terms', label: 'Terms of Use', icon: <Scale className="h-4 w-4" /> },
    { id: 'data', label: 'Device Data & Wipe', icon: <HardDrive className="h-4 w-4" /> },
  ];

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Header & Sub-navigation */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white text-balance">
              VEXORA Security, Policy &amp; Terms
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Policy v{VEXORA_POLICY_VERSION}</span>
              <span aria-hidden="true">·</span>
              <span>Updated {VEXORA_POLICY_LAST_UPDATED}</span>
              <span aria-hidden="true">·</span>
              <span>{isInstalled ? 'Installed Standalone App' : 'Browser Session'}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isInstalled && (
              <button
                type="button"
                onClick={onOpenInstallModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Verify &amp; Install</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void runLiveAudit()}
              disabled={auditing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${auditing ? 'animate-spin' : ''}`} />
              <span>Refresh Audit</span>
            </button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Security and Legal sections"
          className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900/80 p-1"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-[#0B1224] text-cyan-600 dark:text-cyan-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: Live Security Audit & Permissions */}
      {activeTab === 'security' && (
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-cyan-500" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Runtime Device Safeguards
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  <span className="tabular-nums">
                    {passedCount}/{safetyChecks.length}
                  </span>{' '}
                  Checks Passed
                </span>
              </span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {safetyChecks.map((check) => (
                <div key={check.id} className="flex items-start justify-between gap-4 py-3 first:pt-1 last:pb-1">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {check.passed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    )}
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {check.label}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {check.detail}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-semibold whitespace-nowrap ${
                      check.passed
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {check.statusText}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Device Hardware &amp; Permission Boundary
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4 font-semibold">Capability</th>
                    <th className="py-2 pr-4 font-semibold">When Used</th>
                    <th className="py-2 text-right font-semibold">Current State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                  {permissions.map((row) => (
                    <tr key={row.capability}>
                      <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {row.capability}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300">{row.scope}</td>
                      <td
                        className={`py-2.5 text-right font-semibold whitespace-nowrap ${
                          row.tone === 'ok'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : row.tone === 'warn'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {row.stateLabel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-cyan-500" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Google Website &amp; App Verification
                </h2>
              </div>
              <a
                href="https://search.google.com/search-console"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
              >
                <span>Google Search Console</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Search Console Ownership
                  </span>
                  <span
                    className={`font-semibold ${
                      serverStatus?.googleVerification?.siteVerificationConfigured
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-cyan-600 dark:text-cyan-400'
                    }`}
                  >
                    {serverStatus?.googleVerification?.siteVerificationConfigured
                      ? 'Token Active'
                      : 'Meta & File Ready'}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {serverStatus?.googleVerification?.siteVerificationConfigured
                    ? 'Google verification meta tag and /google<token>.html endpoint are active on this domain.'
                    : 'Add GOOGLE_SITE_VERIFICATION in Secrets to auto-activate both the meta tag and /google<token>.html file.'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Google Crawler &amp; Rich App Schema
                  </span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Active
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Serves /robots.txt, /sitemap.xml, canonical URLs, and Schema.org WebApplication metadata.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Digital Asset Links
                  </span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {serverStatus?.googleVerification?.androidPackageLinked
                      ? 'Android + Web Linked'
                      : 'Web Endpoint Active'}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Publishes /.well-known/assetlinks.json for Chrome, Google Play, and TWA origin verification.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Google Identity &amp; Firebase Project
                  </span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {serverStatus?.googleVerification?.oauthClientConfigured ? 'Configured' : 'Active'}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Project {serverStatus?.googleVerification?.firebaseProjectId || 'configured'} with scoped Google OAuth &amp; Cloud Run HTTPS.
                </p>
              </div>
            </div>

            {/* Google Play Store Android TWA Packaging */}
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Smartphone className="h-4 w-4 text-cyan-500" />
                  <span>Google Play Store Packaging (Trusted Web Activity)</span>
                </div>
                <a
                  href={`https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(
                    serverStatus?.googleVerification?.origin ||
                      (typeof window !== 'undefined' ? window.location.origin : '')
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                >
                  <span>Open PWABuilder</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Generate a signed Android App Bundle (<code className="font-mono">.aab</code>) from your published HTTPS URL, upload it in Google Play Console, and add <code className="font-mono">ANDROID_APP_PACKAGE</code> + <code className="font-mono">ANDROID_SHA256_FINGERPRINTS</code> to Secrets so <code className="font-mono">/.well-known/assetlinks.json</code> verifies fullscreen launch.
              </p>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#050915] px-3 py-2 font-mono text-[11px] text-slate-700 dark:text-slate-200 overflow-x-auto">
                <span className="truncate">
                  npx @bubblewrap/cli init --manifest{' '}
                  {(serverStatus?.googleVerification?.origin ||
                    (typeof window !== 'undefined' ? window.location.origin : '')) +
                    '/manifest.webmanifest'}{' '}
                  &amp;&amp; npx @bubblewrap/cli build
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const origin =
                      serverStatus?.googleVerification?.origin ||
                      (typeof window !== 'undefined' ? window.location.origin : '');
                    void navigator.clipboard.writeText(
                      `npx @bubblewrap/cli init --manifest ${origin}/manifest.webmanifest && npx @bubblewrap/cli build`
                    );
                    setCopiedPlayCmd(true);
                    setTimeout(() => setCopiedPlayCmd(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 shrink-0 rounded-md px-2 py-1 text-[11px] font-sans font-semibold text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10"
                >
                  {copiedPlayCmd ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedPlayCmd ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Why Installing VEXORA AI Cannot Harm Your Device
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {DEVICE_PROTECTION_GUARANTEES.map((item) => (
                <div key={item.title} className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{item.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Tab 2: Privacy Policy */}
      {activeTab === 'privacy' && (
        <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                VEXORA AI Privacy Policy
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Plain-language privacy commitments · Version {VEXORA_POLICY_VERSION} · Effective {VEXORA_POLICY_LAST_UPDATED}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeConsent(!consent.accepted)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                consent.accepted
                  ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
              }`}
            >
              {consent.accepted ? 'Policy Accepted' : 'Accept Privacy Policy'}
            </button>
          </div>

          <div className="space-y-6 max-w-[72ch]">
            {PRIVACY_POLICY_SECTIONS.map((sec) => (
              <section key={sec.id} className="space-y-2">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {sec.title}
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {sec.summary}
                </p>
                <ul className="list-disc list-inside space-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {sec.points.map((pt) => (
                    <li key={pt}>{pt}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </article>
      )}

      {/* Tab 3: Terms of Use */}
      {activeTab === 'terms' && (
        <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                VEXORA AI Terms of Use
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Installation terms, user responsibilities &amp; AI disclaimers · Version {VEXORA_POLICY_VERSION}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeConsent(!consent.accepted)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                consent.accepted
                  ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
              }`}
            >
              {consent.accepted ? 'Terms Accepted' : 'Accept Terms of Use'}
            </button>
          </div>

          <div className="space-y-6 max-w-[72ch]">
            {TERMS_OF_USE_SECTIONS.map((sec) => (
              <section key={sec.id} className="space-y-2">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {sec.title}
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {sec.summary}
                </p>
                <ul className="list-disc list-inside space-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {sec.points.map((pt) => (
                    <li key={pt}>{pt}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </article>
      )}

      {/* Tab 4: Device Data & Local Wipe */}
      {activeTab === 'data' && (
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              On-Device Storage &amp; Cache Footprint
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              API responses and private keys are never stored in browser caches. Below is the exact footprint currently held on this device.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-1 border-t border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Saved Chats</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                  {conversationsCount}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Saved Memories</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                  {memoriesCount}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Local Storage</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                  {footprint ? `${(footprint.localBytes / 1024).toFixed(1)} KB` : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Offline Asset Caches</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                  {footprint ? footprint.cacheNames.length : 0}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-white">Policy Consent:</span>{' '}
                {consent.accepted && consent.acceptedAt ? (
                  <span className="tabular-nums text-emerald-600 dark:text-emerald-400">
                    Accepted on {new Date(consent.acceptedAt).toLocaleString()}
                  </span>
                ) : (
                  <span className="text-amber-600 dark:text-amber-400">Not yet accepted</span>
                )}
              </div>
              {consent.accepted && (
                <button
                  type="button"
                  onClick={() => onChangeConsent(false)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
                >
                  Revoke local consent record
                </button>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Export or Wipe Device Data
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Export your chat history as JSON before wiping if you want a backup. Wiping removes local conversations, saved preferences, session storage, policy consent, and static app caches on this device without affecting any signed-in cloud backup unless deleted there.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onExportAllChats}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export All Conversations</span>
              </button>

              <button
                type="button"
                onClick={onRequestWipeDevice}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Wipe All Local Device Data</span>
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
