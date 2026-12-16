import React, { useState } from 'react';
import { Clapperboard, Clock, Image as ImageIcon, Music, Sparkles, Globe2 } from 'lucide-react';
import type { VexoraModelId } from '../types/vexora';

interface ComingSoonStudioProps {
  selectedModel: VexoraModelId;
  onDraftPromptInChat: (prompt: string) => void;
}

export const ComingSoonStudio: React.FC<ComingSoonStudioProps> = ({
  onDraftPromptInChat,
}) => {
  const [idea, setIdea] = useState('');

  const upcomingSuites = [
    {
      title: 'VEXORA Vision — AI Image Generator',
      status: 'Coming Soon · Paid Media Tier',
      description:
        'Photorealistic 4K generation, style transfer, and iterative image editing powered by next-gen multimodal image engines.',
      icon: <ImageIcon className="h-6 w-6 text-cyan-400" />,
    },
    {
      title: 'VEXORA Cinema — AI Video Creation',
      status: 'Coming Soon · Paid Media Tier',
      description:
        'Cinematic text-to-video synthesis, motion extension, and storyboard rendering.',
      icon: <Clapperboard className="h-6 w-6 text-violet-400" />,
    },
    {
      title: 'VEXORA Lyria — AI Music Studio',
      status: 'Coming Soon · Paid Audio Tier',
      description:
        'Studio-grade instrumental scoring and adaptive soundtrack generation.',
      icon: <Music className="h-6 w-6 text-blue-400" />,
    },
    {
      title: 'VEXORA Worlds — Interactive 3D Streams',
      status: 'Coming Soon · Paid World Tier',
      description:
        'Real-time 720p interactive spatial world simulation.',
      icon: <Globe2 className="h-6 w-6 text-indigo-400" />,
    },
  ];

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="rounded-3xl border border-violet-500/30 bg-gradient-to-br from-cyan-500/10 via-blue-600/10 to-violet-600/15 p-6 sm:p-8">
        <div className="flex items-center gap-2 text-xs font-semibold text-violet-600 dark:text-violet-300">
          <Clock className="h-4 w-4" />
          <span>Coming Soon · Paid API Media Suites</span>
        </div>
        <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          Image &amp; Video Creation Studio
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
          VEXORA currently runs exclusively on our free, highest-strength text, reasoning, code, document, and voice engines. Paid-tier media generation (Image Creation, Video Creation, Music, and Interactive Worlds) is marked Coming Soon so every feature you click stays transparent and reliable.
        </p>

        <div className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#080E1E]/90 p-4 space-y-3">
          <label
            htmlFor="prompt-architect-input"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            Draft a Cinematic Image or Video Prompt with VEXORA Today
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="prompt-architect-input"
              type="text"
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="Describe your scene concept (e.g., orbital solar station at sunrise)..."
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() =>
                onDraftPromptInChat(
                  `Craft a detailed cinematic image and video prompt (camera lens, lighting, composition, motion) for: ${
                    idea.trim() || 'a futuristic orbital observatory above Earth at dawn'
                  }`
                )
              }
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap"
            >
              <Sparkles className="h-4 w-4" />
              <span>Craft Prompt in Chat</span>
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {upcomingSuites.map((suite) => (
          <div
            key={suite.title}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <div className="rounded-xl bg-slate-100 dark:bg-slate-900 p-2.5">
                {suite.icon}
              </div>
              <span className="text-xs font-semibold text-violet-600 dark:text-violet-400">
                {suite.status}
              </span>
            </div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {suite.title}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {suite.description}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
};
