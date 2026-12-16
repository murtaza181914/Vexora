import React, { Suspense, lazy } from 'react';
import type { AIState, RgbEffectLevel } from '../types/vexora';
import { VexoraMark } from './VexoraMark';

const VexoraLogo3D = lazy(() =>
  import('./VexoraLogo3D').then((m) => ({ default: m.VexoraLogo3D }))
);

interface LazyVexoraLogoProps {
  aiState: AIState;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  rgbEffects?: RgbEffectLevel;
  interactive?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<LazyVexoraLogoProps['size']>, string> = {
  sm: 'w-20 h-20',
  md: 'w-40 h-40',
  lg: 'w-56 h-56 sm:w-64 sm:h-64',
  xl: 'w-64 h-64 sm:w-76 sm:h-76',
};

const MARK_SIZE_CLASSES: Record<NonNullable<LazyVexoraLogoProps['size']>, string> = {
  sm: 'w-11 h-11',
  md: 'w-20 h-20',
  lg: 'w-28 h-28 sm:w-32 sm:h-32',
  xl: 'w-32 h-32',
};

export const LazyVexoraLogo: React.FC<LazyVexoraLogoProps> = ({
  aiState,
  size = 'lg',
  rgbEffects = 'full',
  interactive = true,
  className = '',
}) => {
  return (
    <Suspense
      fallback={
        <div
          className={`${SIZE_CLASSES[size]} ${className} mx-auto flex items-center justify-center`}
        >
          <VexoraMark className={MARK_SIZE_CLASSES[size]} />
        </div>
      }
    >
      <VexoraLogo3D
        aiState={aiState}
        size={size}
        rgbEffects={rgbEffects}
        interactive={interactive}
        className={className}
      />
    </Suspense>
  );
};
