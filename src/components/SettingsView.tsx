import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import type {
  AppSettings,
  AuthUser,
  MemoryItem,
  PolicyConsentRecord,
  RgbEffectLevel,
  SecurityLegalTab,
  ThemeMode,
  VexoraModelId,
} from '../types/vexora';
import {
  canUseModel,
  NEURAL_VOICES,
  SUPPORTED_LANGUAGES,
  VEXORA_MODEL_LIST,
} from '../utils/vexoraLogic';

import type { WorkspaceStorageMode } from '../utils/syncStorage';

interface SettingsViewProps {
  section: 'settings' | 'profile';
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  memories: MemoryItem[];
  onAddMemory: (content: string) => void;
  onDeleteMemory: (id: string) => void;
  onClearHistory: () => void;
  onExportAllChats: () => void;
  browserVoices: SpeechSynthesisVoice[];
  onTestVoice: () => void;
  user: AuthUser | null;
  storageMode?: WorkspaceStorageMode;
  onOpenAuth: () => void;
  onSignOut: () => void;
  policyConsent?: PolicyConsentRecord;
  onOpenSecurityCenter?: (tab: SecurityLegalTab) => void;
  onRequestWipeDevice?: () => void;
}

interface HealthResponse {
  ok: boolean;
  geminiConfigured: boolean;
  firebaseConfigured?: boolean;
  firebaseProjectId?: string;
  mapsConfigured?: boolean;
  youtubeKeyConfigured?: boolean;
  models: Record<string, string>;
  ttsModel: string;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  section,
  settings,
  onUpdateSettings,
  memories,
  onAddMemory,
  onDeleteMemory,
  onClearHistory,
  onExportAllChats,
  browserVoices,
  onTestVoice,
  user,
  storageMode = 'local-fallback',
  onOpenAuth,
  onSignOut,
  policyConsent,
  onOpenSecurityCenter,
  onRequestWipeDevice,
}) => {
  const [newMemory, setNewMemory] = useState('');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);

  const checkHealth = async () => {
    setHealthLoading(true);
    try {
      const res = await fetch('/api/health');
      const data = (await res.json()) as HealthResponse;
      setHealth(data);
    } catch {
      setHealth(null);
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    void checkHealth();
  }, []);

  if (section === 'profile') {
    return (
      <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-6">
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            User Profile &amp; Model Access
          </h1>
          {user ? (
            <div className="mt-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500 to-violet-600 font-display text-xl font-bold text-white">
                    {user.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      {user.name}
                    </p>
                    <p className="text-sm text-slate-500 dark:text-slate-400">{user.email}</p>
                    <p className="mt-0.5 text-xs font-medium text-cyan-600 dark:text-cyan-400">
                      Signed-In Member · VEXORA Core, Swift &amp; Titan Unlocked
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Workspace Storage:{' '}
                      {storageMode === 'cloud'
                        ? 'Cloud Firestore Active'
                        : 'Local Browser Persistence (Firestore database not provisioned)'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                You are currently exploring as a <strong>Guest</strong>. Guest access includes <strong>VEXORA Core</strong> with local browser history. Sign in to unlock <strong>VEXORA Titan</strong>, <strong>VEXORA Swift</strong>, and cloud-synced history.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95"
              >
                Sign In with Google
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          Settings, Voice &amp; Memory
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Customize appearance, RGB ambiance, voice output, model defaults, and privacy controls.
        </p>
      </div>

      {/* Appearance & RGB */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Appearance &amp; Visual Effects
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              Theme Selection
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['dark', 'light'] as ThemeMode[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: t })}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold capitalize transition-colors ${
                    settings.theme === t
                      ? 'border-cyan-500 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t} Theme
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              RGB Lighting &amp; Glow Effects
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['full', 'subtle', 'off'] as RgbEffectLevel[]).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => onUpdateSettings({ rgbEffects: level })}
                  className={`rounded-xl border px-2.5 py-2 text-xs font-semibold capitalize transition-colors ${
                    settings.rgbEffects === level
                      ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* AI Model & Language */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          AI Model &amp; Language Preferences
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              Default VEXORA Model
            </label>
            <div className="space-y-2">
              {VEXORA_MODEL_LIST.map((m) => {
                const allowed = canUseModel(m.id, Boolean(user));
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (!allowed) {
                        onOpenAuth();
                        return;
                      }
                      onUpdateSettings({ preferredModel: m.id as VexoraModelId });
                    }}
                    className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2 text-left text-xs transition-colors ${
                      settings.preferredModel === m.id
                        ? 'border-cyan-500 bg-cyan-500/15 text-slate-900 dark:text-white font-semibold'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span>
                      {m.name} · {m.tagline}
                    </span>
                    {!allowed && (
                      <span className="inline-flex items-center gap-1 text-amber-500">
                        <Lock className="h-3 w-3" />
                        Sign in
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="settings-language"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2"
              >
                Response &amp; Speech Language
              </label>
              <select
                id="settings-language"
                value={settings.language}
                onChange={(e) => onUpdateSettings({ language: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center justify-between gap-3 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <div>
                  <span className="block">Eco / Low-TPM Mode (Free-Tier Saver)</span>
                  <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                    Routes routine chats to Flash-Lite, keeps an 8-message window, and caps output tokens.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.ecoMode}
                  onChange={(e) => onUpdateSettings({ ecoMode: e.target.checked })}
                  className="h-4 w-4 shrink-0 accent-emerald-500"
                />
              </label>

              <label className="flex items-center justify-between gap-3 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <span>Enable Quick Answer mode by default</span>
                <input
                  type="checkbox"
                  checked={settings.quickAnswerDefault}
                  onChange={(e) => onUpdateSettings({ quickAnswerDefault: e.target.checked })}
                  className="h-4 w-4 shrink-0 accent-cyan-500"
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Voice Settings */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Voice &amp; Speech Synthesis
          </h2>
          <button
            type="button"
            onClick={onTestVoice}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20"
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>Test Voice</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="settings-voice"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2"
            >
              Voice Selection
            </label>
            <select
              id="settings-voice"
              value={settings.voiceName}
              onChange={(e) => onUpdateSettings({ voiceName: e.target.value })}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
            >
              <optgroup label="VEXORA Neural Voices">
                {NEURAL_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </optgroup>
              {browserVoices.length > 0 && (
                <optgroup label="System Voices">
                  {browserVoices.slice(0, 15).map((bv) => (
                    <option key={bv.name} value={bv.name}>
                      {bv.name} ({bv.lang})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              <label htmlFor="speech-speed">Speech Speed</label>
              <span className="font-mono tabular-nums">{settings.speechSpeed.toFixed(2)}x</span>
            </div>
            <input
              id="speech-speed"
              type="range"
              min="0.75"
              max="1.75"
              step="0.05"
              value={settings.speechSpeed}
              onChange={(e) => onUpdateSettings({ speechSpeed: parseFloat(e.target.value) })}
              className="w-full accent-cyan-500"
            />
            <label className="mt-3 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <span>Auto-read AI responses aloud</span>
              <input
                type="checkbox"
                checked={settings.autoSpeak}
                onChange={(e) => onUpdateSettings({ autoSpeak: e.target.checked })}
                className="h-4 w-4 accent-cyan-500"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Memory & Privacy Controls */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-cyan-500" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Conversation Memory &amp; Privacy
            </h2>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.memoryEnabled}
              onChange={(e) => onUpdateSettings({ memoryEnabled: e.target.checked })}
              className="h-4 w-4 accent-cyan-500"
            />
            <span>Memory {settings.memoryEnabled ? 'Enabled' : 'Paused'}</span>
          </label>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newMemory.trim()) {
              onAddMemory(newMemory.trim());
              setNewMemory('');
            }
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={newMemory}
            onChange={(e) => setNewMemory(e.target.value)}
            placeholder="Add a preference for VEXORA to remember (e.g., Always explain math step by step)..."
            aria-label="Add memory preference"
            className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newMemory.trim()}
            className="inline-flex items-center gap-1 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
            <span>Save</span>
          </button>
        </form>

        {memories.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No saved preferences yet. Add one above to personalize VEXORA responses.
          </p>
        ) : (
          <div className="space-y-2">
            {memories.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3.5 py-2 text-xs text-slate-700 dark:text-slate-200"
              >
                <span>{m.content}</span>
                <button
                  type="button"
                  onClick={() => onDeleteMemory(m.id)}
                  aria-label="Remove saved memory"
                  className="text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onExportAllChats}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export All Conversations</span>
          </button>

          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Conversation History</span>
          </button>
        </div>
      </section>

      {/* Install Security, Privacy Policy & Terms */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Device Safety, Privacy Policy &amp; Terms
            </h2>
          </div>
          <span
            className={`text-xs font-semibold ${
              policyConsent?.accepted
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {policyConsent?.accepted
              ? `Consent Verified${
                  policyConsent.acceptedAt
                    ? ` · ${new Date(policyConsent.acceptedAt).toLocaleDateString()}`
                    : ''
                }`
              : 'Review Pending'}
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          VEXORA AI runs strictly inside your browser&apos;s sandbox with server-isolated API keys, NetworkOnly API privacy, and explicit permission prompts for Camera, Microphone, Screen Share, and Location.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenSecurityCenter && (
            <>
              <button
                type="button"
                onClick={() => onOpenSecurityCenter('security')}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors"
              >
                Live Security Audit
              </button>
              <button
                type="button"
                onClick={() => onOpenSecurityCenter('privacy')}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => onOpenSecurityCenter('terms')}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors"
              >
                Terms of Use
              </button>
            </>
          )}
          {onRequestWipeDevice && (
            <button
              type="button"
              onClick={onRequestWipeDevice}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Wipe Local Device Data</span>
            </button>
          )}
        </div>
      </section>

      {/* API Connection Status */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            API Connection Status
          </h2>
          <button
            type="button"
            onClick={() => void checkHealth()}
            disabled={healthLoading}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
            <span>Test Connection</span>
          </button>
        </div>

        {health ? (
          <div className="space-y-2 text-xs">
            <div className="flex items-center gap-2">
              {health.geminiConfigured ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-500" />
              )}
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {health.geminiConfigured
                  ? 'Connected to VEXORA AI Server-Side Gateway'
                  : 'VEXORA AI server key not detected in Settings > Secrets'}
              </span>
            </div>
            {health.firebaseConfigured && (
              <div className="flex items-center gap-2">
                {storageMode === 'cloud' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-cyan-500" />
                )}
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {storageMode === 'cloud'
                    ? `Cloud Firestore & Firebase Auth active (${health.firebaseProjectId})`
                    : `Firebase Auth configured (${health.firebaseProjectId}) · Using automatic local workspace storage`}
                </span>
              </div>
            )}
            <div className="flex items-center gap-2">
              {health.mapsConfigured ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-500" />
              )}
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {health.mapsConfigured
                  ? 'Google Maps Platform Key active (Maps, Places, Routes & Weather)'
                  : 'Google Maps API Key not configured'}
              </span>
            </div>
            <p className="text-slate-500 dark:text-slate-400 font-mono">
              Core: {health.models.core} · Swift: {health.models.swift} · Titan: {health.models.titan} · TTS: {health.ttsModel}
            </p>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Checking backend health...</p>
        )}
      </section>
    </div>
  );
};
