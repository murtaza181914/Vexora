import React from 'react';
import {
  Camera,
  Code2,
  Globe,
  Languages,
  Mic,
  Sparkles,
  Zap,
  Activity,
} from 'lucide-react';
import type { AIState, RgbEffectLevel, SidebarSection } from '../types/vexora';
import { LazyVexoraLogo } from './LazyVexoraLogo';

interface HomeHeroProps {
  aiState: AIState;
  rgbEffects: RgbEffectLevel;
  onQuickPrompt: (prompt: string, quickAnswer?: boolean) => void;
  onNavigate: (section: SidebarSection) => void;
  onStartVoice: () => void;
  onOpenCamera?: () => void;
}

const QUICK_ANSWER_CHIPS = [
  'Show live Bitcoin, Ethereum, and Solana prices',
  'Latest tech & space headlines right now',
  'Summarize quantum computing in 3 sentences',
  'Compare REST vs GraphQL briefly',
];

export const HomeHero: React.FC<HomeHeroProps> = ({
  aiState,
  rgbEffects,
  onQuickPrompt,
  onNavigate,
  onStartVoice,
  onOpenCamera,
}) => {
  const quickCards: Array<{
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    accent: string;
    badge?: string;
    onClick: () => void;
  }> = [
    {
      title: 'Voice Translator & Captions',
      subtitle: 'Real-time 70+ language speech translation, live captions & meeting notes',
      icon: <Languages className="h-5 w-5" />,
      accent: 'text-cyan-500',
      badge: 'Live Audio',
      onClick: () => onNavigate('translator'),
    },
    {
      title: 'VEXORA Lab',
      subtitle: 'Live Audio & Vision, Voice 3.8, Decisions & Multimodal Embeddings',
      icon: <Sparkles className="h-5 w-5" />,
      accent: 'text-violet-500',
      badge: '5 Studios',
      onClick: () => onNavigate('gemini-lab'),
    },
    {
      title: 'Camera & Media Studio',
      subtitle: 'Snap photos or upload videos for AI analysis',
      icon: <Camera className="h-5 w-5" />,
      accent: 'text-blue-500',
      onClick: () => (onOpenCamera ? onOpenCamera() : onNavigate('tools')),
    },
    {
      title: 'Google Ecosystem Hub',
      subtitle: 'Maps, Weather, Gmail, Drive, Calendar & voice actions',
      icon: <Globe className="h-5 w-5" />,
      accent: 'text-cyan-500',
      badge: '15 Apps',
      onClick: () => onNavigate('google-apps'),
    },
    {
      title: 'Write Code',
      subtitle: 'Architect, debug, and optimize software',
      icon: <Code2 className="h-5 w-5" />,
      accent: 'text-indigo-500',
      onClick: () => onNavigate('code'),
    },
    {
      title: 'Live Web Pulse',
      subtitle: 'Real-time weather, AQI, crypto, FX rates, news, earthquakes & ISS orbit',
      icon: <Activity className="h-5 w-5" />,
      accent: 'text-emerald-500',
      badge: 'Free APIs',
      onClick: () => onNavigate('live-web'),
    },
    {
      title: 'Live Voice & Screen Vision',
      subtitle: 'Speak with VEXORA while sharing your Camera or Screen at 1 FPS',
      icon: <Mic className="h-5 w-5" />,
      accent: 'text-violet-500',
      onClick: onStartVoice,
    },
  ];

  return (
    <div className="w-full max-w-4xl mx-auto flex flex-col items-center text-center pt-2 pb-6 px-2">
      <div className="space-y-1">
        <p className="font-display text-xs font-semibold tracking-[0.22em] text-cyan-600 dark:text-cyan-400">
          VEXORA AI · INTELLIGENCE WITHOUT LIMITS.
        </p>
      </div>

      <div className="my-2">
        <LazyVexoraLogo aiState={aiState} size="md" rgbEffects={rgbEffects} />
      </div>

      <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
        Hello! I&apos;m VEXORA.
      </h1>
      <p className="mt-1.5 text-base sm:text-lg text-slate-600 dark:text-slate-300">
        What would you like to explore today?
      </p>

      {/* Quick Action Cards */}
      <div className="mt-7 grid w-full grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-left">
        {quickCards.map((card) => (
          <button
            key={card.title}
            type="button"
            onClick={card.onClick}
            className="group relative flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-[#0B1224]/85 p-4 hover:border-cyan-500/50 transition-all hover:-translate-y-0.5 shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className={`rounded-xl bg-slate-100 dark:bg-slate-900 p-2 ${card.accent}`}>
                {card.icon}
              </div>
              {card.badge && (
                <span className="text-[11px] font-semibold text-violet-600 dark:text-violet-400">
                  {card.badge}
                </span>
              )}
            </div>
            <div className="mt-3">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white group-hover:text-cyan-600 dark:group-hover:text-cyan-300 transition-colors">
                {card.title}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {card.subtitle}
              </p>
            </div>
          </button>
        ))}
      </div>

      {/* Quick Answers Row */}
      <div className="mt-5 w-full">
        <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
          <Zap className="h-3.5 w-3.5 text-cyan-500" />
          <span>Quick Answers</span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {QUICK_ANSWER_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => onQuickPrompt(chip, true)}
              className="rounded-full border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 px-3.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 hover:border-cyan-500/50 hover:text-cyan-700 dark:hover:text-cyan-300 transition-colors"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
