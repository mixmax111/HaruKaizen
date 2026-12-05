'use client';

import React from 'react';
import { Apple, CheckCircle2, ArrowRight } from 'lucide-react';

export interface MacroItem {
  label: string;
  calPerG: string;
  currentG: number;
  targetG: number;
  percentage: number;
  totalKcal: number;
  remainingG: number;
  colorClass: string;
  barBgClass: string;
}

interface MacroPartitionProps {
  title?: string;
  subtitle?: string;
  macros?: MacroItem[];
  footerNote?: string;
  onLogMeal?: () => void;
}

function formatMacroGrams(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function MacroPartition({
  title = 'Ripartizione Macronutrienti',
  subtitle = 'Obiettivi giornalieri',
  macros = [
    {
      label: 'Proteine',
      calPerG: '4 kcal/g',
      currentG: 0,
      targetG: 160,
      percentage: 0,
      totalKcal: 0,
      remainingG: 160,
      colorClass: 'text-primary',
      barBgClass: 'bg-primary',
    },
    {
      label: 'Carboidrati',
      calPerG: '4 kcal/g',
      currentG: 0,
      targetG: 220,
      percentage: 0,
      totalKcal: 0,
      remainingG: 220,
      colorClass: 'text-secondary',
      barBgClass: 'bg-secondary',
    },
    {
      label: 'Grassi',
      calPerG: '9 kcal/g',
      currentG: 0,
      targetG: 60,
      percentage: 0,
      totalKcal: 0,
      remainingG: 60,
      colorClass: 'text-tertiary',
      barBgClass: 'bg-tertiary',
    },
  ],
  footerNote = 'Calcolato sui pasti registrati oggi',
  onLogMeal,
}: MacroPartitionProps) {
  return (
    <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 sm:p-6 flex flex-col gap-5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
            <Apple className="w-4 h-4" />
          </div>
          <h2 className="font-display text-lg sm:text-xl font-semibold text-on-surface tracking-tight">
            {title}
          </h2>
        </div>
        <span className="font-sans text-xs text-on-surface-variant">
          {subtitle}
        </span>
      </div>

      {/* Grid of 3 Macros */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {macros.map((macro, idx) => {
          const pct = Math.min(100, Math.max(0, macro.percentage));
          return (
            <div
              key={idx}
              className="p-4 rounded-xl bg-surface-container border border-outline-variant/70 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-xs font-semibold text-on-surface-variant">
                  {macro.label}
                </span>
                <span
                  className={`font-label-data-sm text-xs font-semibold ${macro.colorClass}`}
                >
                  {macro.percentage.toFixed(0)}%
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <span className="font-label-data-md text-lg font-semibold text-on-surface">
                  {formatMacroGrams(macro.currentG)} g
                </span>
                <span className="font-label-data-sm text-xs text-on-surface-variant">
                  / {macro.targetG} g
                </span>
              </div>

              <div className="w-full bg-surface-container-highest h-2 rounded-full overflow-hidden">
                <div
                  className={`${macro.barBgClass} h-full rounded-full transition-all duration-500`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              <div className="flex justify-between font-label-data-sm text-[11px] text-on-surface-variant">
                <span>{Math.round(macro.totalKcal)} kcal</span>
                <span>Restanti: {formatMacroGrams(macro.remainingG)} g</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Log Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-outline-variant/60 font-sans text-xs text-on-surface-variant">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
          <span>{footerNote}</span>
        </div>
        {onLogMeal && (
          <button
            type="button"
            onClick={onLogMeal}
            className="text-primary hover:text-primary-container flex items-center gap-1.5 font-semibold transition-colors cursor-pointer"
          >
            <span>Registra pasto o spuntino</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
