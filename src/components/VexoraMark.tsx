import React from 'react';

interface VexoraMarkProps {
  className?: string;
}

export const VexoraMark: React.FC<VexoraMarkProps> = ({ className = 'w-7 h-7' }) => {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="vexora-crest-grad" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="50%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
        <linearGradient id="vexora-inner-grad" x1="32" y1="12" x2="32" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="100%" stopColor="#A78BFA" />
        </linearGradient>
      </defs>
      <circle
        cx="32"
        cy="32"
        r="28"
        stroke="url(#vexora-crest-grad)"
        strokeOpacity="0.35"
        strokeWidth="1.5"
        strokeDasharray="6 4"
      />
      <path
        d="M13 15L32 52L51 15H41.5L32 34.5L22.5 15H13Z"
        fill="url(#vexora-crest-grad)"
      />
      <path
        d="M25.5 17.5L32 30.5L38.5 17.5H34.2L32 22.2L29.8 17.5H25.5Z"
        fill="url(#vexora-inner-grad)"
      />
    </svg>
  );
};
