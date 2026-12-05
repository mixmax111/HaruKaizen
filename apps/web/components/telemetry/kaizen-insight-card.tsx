'use client';

import React from 'react';
import { Sparkles } from 'lucide-react';

interface KaizenInsightCardProps {
  engineVersion?: string;
  generatedAgo?: string;
  title?: string;
  summary?: string;
  prescription?: string;
  onApply?: () => void;
  onDismiss?: () => void;
}

export function KaizenInsightCard({
  engineVersion = 'Coach Kaizen',
  generatedAgo = 'Aggiornato oggi',
  title = 'Equilibrio e continuità',
  summary = 'Mantieni un ritmo costante tra allenamento, alimentazione e riposo. I tuoi progressi quotidiani guidano i suggerimenti personalizzati.',
  prescription = 'Registra peso, allenamenti e pasti per ricevere indicazioni su misura per i tuoi obiettivi.',
  onApply,
  onDismiss,
}: KaizenInsightCardProps) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-surface-container-low border border-outline-variant p-5 flex flex-col gap-3.5 shadow-sm">
      {/* Gentle Sakura Accent */}
      <div
        className="absolute -top-16 -right-16 w-36 h-36 bg-secondary/10 rounded-full blur-2xl pointer-events-none"
        aria-hidden="true"
      />

      <div className="relative z-10 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary-container text-on-secondary-container font-sans text-xs font-semibold">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{engineVersion}</span>
        </div>
        {generatedAgo && (
          <span className="font-sans text-xs text-outline truncate">
            {generatedAgo}
          </span>
        )}
      </div>

      <div className="relative z-10 flex flex-col gap-2 pt-0.5">
        <h3 className="font-display text-lg font-semibold text-on-surface leading-snug">
          {title}
        </h3>
        <p className="font-sans text-sm text-on-surface-variant leading-relaxed">
          {summary}
        </p>
        <div className="p-3.5 rounded-xl bg-surface-container border border-outline-variant/70 font-sans text-xs sm:text-sm text-on-surface leading-relaxed mt-0.5">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-primary mb-1">
            Consiglio pratico
          </span>
          <span>{prescription}</span>
        </div>
      </div>

      {(onApply || onDismiss) && (
        <div className="relative z-10 flex items-center gap-2 pt-1">
          {onApply && (
            <button
              type="button"
              onClick={onApply}
              className="flex-1 py-2 px-3 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 font-sans text-xs font-semibold transition-colors text-center cursor-pointer"
            >
              Applica consiglio
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="py-2 px-3 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container font-sans text-xs font-medium transition-colors cursor-pointer"
            >
              Archivia
            </button>
          )}
        </div>
      )}
    </div>
  );
}

