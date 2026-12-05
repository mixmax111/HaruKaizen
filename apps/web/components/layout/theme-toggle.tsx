'use client';

import React, { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../lib/theme-context';

interface ThemeToggleProps {
  variant?: 'pill' | 'compact' | 'sidebar';
  className?: string;
}

const emptySubscribe = () => () => {};

export function ThemeToggle({ variant = 'pill', className = '' }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const activeTheme = isHydrated ? theme : 'light';
  const isDark = activeTheme === 'dark';
  const label = isDark ? 'Scuro' : 'Chiaro';
  const ariaLabel = isDark ? 'Passa al tema chiaro' : 'Passa al tema scuro';

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/80 text-on-surface transition-colors cursor-pointer ${className}`}
      >
        <span className="flex items-center gap-2.5 text-sm font-medium">
          {isDark ? (
            <Moon className="w-4 h-4 text-primary" />
          ) : (
            <Sun className="w-4 h-4 text-tertiary" />
          )}
          <span>Aspetto</span>
        </span>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface-variant">
          {label}
        </span>
      </button>
    );
  }

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface text-xs font-medium transition-colors cursor-pointer ${className}`}
      >
        {isDark ? (
          <Moon className="w-3.5 h-3.5 text-primary shrink-0" />
        ) : (
          <Sun className="w-3.5 h-3.5 text-tertiary shrink-0" />
        )}
        <span className="hidden sm:inline">{label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={ariaLabel}
      title={ariaLabel}
      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant text-on-surface text-xs font-semibold shadow-sm transition-colors cursor-pointer ${className}`}
    >
      {isDark ? (
        <Moon className="w-3.5 h-3.5 text-primary shrink-0" />
      ) : (
        <Sun className="w-3.5 h-3.5 text-tertiary shrink-0" />
      )}
      <span>{label}</span>
    </button>
  );
}
