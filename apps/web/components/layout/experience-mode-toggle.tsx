'use client';

import React, { useSyncExternalStore } from 'react';
import { Leaf, SlidersHorizontal } from 'lucide-react';
import {
  DEFAULT_EXPERIENCE_MODE,
  EXPERIENCE_MODE_METADATA,
  ExperienceMode,
} from '@harukaizen/shared';
import { useExperienceMode } from '../../lib/experience-mode-context';

interface ExperienceModeToggleProps {
  variant?: 'pill' | 'compact' | 'sidebar';
  className?: string;
}

const emptySubscribe = () => () => {};

export function ExperienceModeToggle({
  variant = 'compact',
  className = '',
}: ExperienceModeToggleProps) {
  const { experienceMode, toggleExperienceMode, isUpdating } = useExperienceMode();
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const activeMode = isHydrated ? experienceMode : DEFAULT_EXPERIENCE_MODE;
  const isAdvancedMode = activeMode === ExperienceMode.ADVANCED;
  const label = EXPERIENCE_MODE_METADATA[activeMode].label;
  const ariaLabel = isAdvancedMode
    ? 'Modalità Avanzata attiva: passa a Semplice'
    : 'Modalità Semplice attiva: passa ad Avanzata';

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={() => void toggleExperienceMode()}
        disabled={isUpdating}
        aria-label={ariaLabel}
        title={EXPERIENCE_MODE_METADATA[activeMode].description}
        data-testid="experience-mode-toggle-sidebar"
        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/80 text-on-surface transition-colors cursor-pointer disabled:opacity-70 ${className}`}
      >
        <span className="flex items-center gap-2.5 text-sm font-medium">
          {isAdvancedMode ? (
            <SlidersHorizontal className="w-4 h-4 text-primary" />
          ) : (
            <Leaf className="w-4 h-4 text-primary" />
          )}
          <span>Modalità</span>
        </span>
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-semibold ${
            isAdvancedMode
              ? 'bg-primary/15 border-primary/30 text-primary'
              : 'bg-surface-container-low border-outline-variant text-on-surface-variant'
          }`}
        >
          {label}
        </span>
      </button>
    );
  }

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={() => void toggleExperienceMode()}
        disabled={isUpdating}
        aria-label={ariaLabel}
        title={ariaLabel}
        data-testid="experience-mode-toggle-header"
        className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer disabled:opacity-70 ${
          isAdvancedMode
            ? 'bg-primary/10 hover:bg-primary/15 border-primary/30 text-primary'
            : 'bg-surface-container hover:bg-surface-container-high border-outline-variant text-on-surface'
        } ${className}`}
      >
        {isAdvancedMode ? (
          <SlidersHorizontal className="w-3.5 h-3.5 text-primary shrink-0" />
        ) : (
          <Leaf className="w-3.5 h-3.5 text-primary shrink-0" />
        )}
        <span className="hidden sm:inline">{label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void toggleExperienceMode()}
      disabled={isUpdating}
      aria-label={ariaLabel}
      title={ariaLabel}
      data-testid="experience-mode-toggle-pill"
      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant text-on-surface text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-70 ${className}`}
    >
      {isAdvancedMode ? (
        <SlidersHorizontal className="w-3.5 h-3.5 text-primary shrink-0" />
      ) : (
        <Leaf className="w-3.5 h-3.5 text-primary shrink-0" />
      )}
      <span>{label}</span>
    </button>
  );
}
