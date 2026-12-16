import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  LogIn,
  Menu,
  Mic,
  Moon,
  RefreshCw,
  Share2,
  Sun,
  UserCheck,
} from 'lucide-react';
import type { AuthUser, SidebarSection, ThemeMode } from '../types/vexora';
import type { PWAUpdateStatus } from '../utils/pwaUpdater';

interface HeaderProps {
  onToggleSidebar: () => void;
  activeSection: SidebarSection;
  theme: ThemeMode;
  onToggleTheme: () => void;
  isInstalled: boolean;
  onOpenInstall: () => void;
  updateAvailable: boolean;
  updateStatus: PWAUpdateStatus;
  onCheckOrApplyUpdate: () => void;
  onOpenVoiceMode: () => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
}

const SECTION_TITLES: Record<SidebarSection, string> = {
  chat: 'VEXORA Workspace',
  'live-web': 'Live Web Pulse',
  translator: 'Translator & Captions',
  'gemini-lab': 'VEXORA Lab',
  'google-apps': 'Google Ecosystem Hub',
  tools: 'AI Tools Hub',
  'image-gen': 'Image & Video Studio',
  code: 'Code Assistant',
  documents: 'Document Analysis',
  security: 'Security, Policy & Terms',
  settings: 'Settings & Memory',
  profile: 'User Profile',
};

export const Header: React.FC<HeaderProps> = ({
  onToggleSidebar,
  activeSection,
  theme,
  onToggleTheme,
  isInstalled,
  onOpenInstall,
  updateAvailable,
  updateStatus,
  onCheckOrApplyUpdate,
  onOpenVoiceMode,
  user,
  onOpenAuth,
}) => {
  const [sharedRecently, setSharedRecently] = useState(false);

  const handleShareApp = async () => {
    const shareUrl = window.location.origin;
    const shareData = {
      title: 'VEXORA AI — Intelligence Without Limits',
      text: 'Try VEXORA AI for multimodal chat, exact math, live voice & vision, coding, and Google Workspace tools.',
      url: shareUrl,
    };

    try {
      if (typeof navigator.share === 'function') {
        await navigator.share(shareData);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setSharedRecently(true);
      window.setTimeout(() => setSharedRecently(false), 2200);
    } catch {
      // User dismissed native share sheet or clipboard was unavailable
    }
  };

  const showUpdateButton = isInstalled || updateAvailable;
  const isUpdating = updateStatus === 'updating';
  const isChecking = updateStatus === 'checking';
  const isUpToDate = updateStatus === 'up-to-date';

  const updateAriaLabel = updateAvailable
    ? 'Update VEXORA AI to the latest version'
    : isUpdating
      ? 'Updating VEXORA AI'
      : isChecking
        ? 'Checking for app updates'
        : isUpToDate
          ? 'VEXORA AI is up to date'
          : 'Check for app updates';

  return (
    <header className="flex items-center justify-between gap-2 sm:gap-4 border-b border-slate-200 dark:border-slate-800/80 bg-white/80 dark:bg-[#050915]/80 px-3 sm:px-4 py-3 backdrop-blur-md">
      {/* Left Zone: Sidebar toggle & Workspace title */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Open navigation menu"
          className="rounded-xl p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <span className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate block">
            {SECTION_TITLES[activeSection]}
          </span>
        </div>
      </div>

      {/* Right Zone: Install / Update App, Voice Mode, Share, Theme, Account */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {showUpdateButton && (
          <button
            type="button"
            onClick={onCheckOrApplyUpdate}
            disabled={isChecking || isUpdating}
            aria-label={updateAriaLabel}
            title={updateAriaLabel}
            className={`relative flex items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-70 ${
              updateAvailable || isUpdating
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                : isUpToDate
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-slate-700 dark:text-slate-200 hover:border-cyan-500/50'
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              {isUpToDate && !updateAvailable ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    updateAvailable || isUpdating ? 'text-emerald-500' : 'text-cyan-500'
                  } ${isChecking || isUpdating ? 'animate-spin' : ''}`}
                />
              )}
              {updateAvailable && !isUpdating && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#050915] animate-pulse"
                />
              )}
            </span>
            {updateAvailable ? (
              <span className="hidden sm:inline">Update Ready</span>
            ) : isUpdating ? (
              <span className="hidden sm:inline">Updating...</span>
            ) : isUpToDate ? (
              <span className="hidden sm:inline">Up to date</span>
            ) : (
              <span className="hidden sm:inline">Update</span>
            )}
          </button>
        )}

        {!isInstalled && (
          <button
            type="button"
            onClick={onOpenInstall}
            aria-label="Install VEXORA AI app"
            className="flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Install App</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenVoiceMode}
          aria-label="Open Live Voice Mode"
          className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0"
        >
          <Mic className="h-3.5 w-3.5 text-cyan-500" />
          <span className="hidden sm:inline">Live Voice</span>
        </button>

        <button
          type="button"
          onClick={() => void handleShareApp()}
          aria-label={sharedRecently ? 'App link copied' : 'Share VEXORA AI'}
          title={sharedRecently ? 'Link copied' : 'Share VEXORA AI'}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 p-2 text-slate-600 dark:text-slate-300 hover:border-cyan-500/50 transition-colors shrink-0"
        >
          {sharedRecently ? (
            <Check className="h-4 w-4 text-emerald-500" />
          ) : (
            <Share2 className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 p-2 text-slate-600 dark:text-slate-300 hover:border-cyan-500/50 transition-colors shrink-0"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        {user ? (
          <button
            type="button"
            onClick={onOpenAuth}
            aria-label={`Signed in as ${user.name}`}
            className="hidden sm:flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            <UserCheck className="h-3.5 w-3.5 text-violet-500" />
            <span className="max-w-[110px] truncate">{user.name}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-2.5 sm:px-3 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
};
