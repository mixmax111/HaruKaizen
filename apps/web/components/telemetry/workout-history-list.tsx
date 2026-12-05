'use client';

import React from 'react';
import { History, Star, Check, HeartPulse, ArrowRight, Dumbbell } from 'lucide-react';
import Link from 'next/link';

export interface WorkoutSessionItem {
  id: string;
  name: string;
  badge?: {
    text: string;
    isPR?: boolean;
    className?: string;
  };
  metrics: string[];
  topAchievement: {
    icon?: 'check' | 'heart';
    text: string;
  };
}

interface WorkoutHistoryListProps {
  title?: string;
  subtitle?: string;
  workouts?: WorkoutSessionItem[];
  viewAllLink?: string;
  viewAllText?: string;
}

export function WorkoutHistoryList({
  title = 'Allenamenti recenti',
  subtitle = 'Ultime sessioni',
  workouts = [],
  viewAllLink = '/workouts',
  viewAllText = 'Visualizza tutte le sessioni',
}: WorkoutHistoryListProps) {
  return (
    <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 flex flex-col gap-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
            <History className="w-4 h-4" />
          </div>
          <h3 className="font-display text-lg font-semibold text-on-surface">
            {title}
          </h3>
        </div>
        <span className="font-sans text-xs text-on-surface-variant">
          {subtitle}
        </span>
      </div>

      {/* Workout Entries or Empty State */}
      {workouts.length === 0 ? (
        <div className="py-7 px-4 rounded-xl bg-surface-container border border-dashed border-outline-variant text-center flex flex-col items-center justify-center gap-2">
          <Dumbbell className="w-6 h-6 text-primary/50" />
          <p className="font-sans text-sm text-on-surface font-semibold">
            Nessuna sessione registrata
          </p>
          <p className="font-sans text-xs text-on-surface-variant max-w-xs leading-relaxed">
            Inizia un allenamento guidato per tenere traccia di serie, carichi e progressi nel tempo.
          </p>
          <Link
            href="/workouts/live"
            className="mt-2 px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors shadow-sm"
          >
            Inizia allenamento
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {workouts.map((workout) => (
            <div
              key={workout.id}
              className="p-3.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/60 transition-colors flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-sm font-semibold text-on-surface truncate">
                  {workout.name}
                </span>
                {workout.badge && (
                  <span
                    className={`px-2 py-0.5 rounded-full font-sans text-[11px] font-semibold flex items-center gap-1 shrink-0 ${workout.badge.className}`}
                  >
                    {workout.badge.isPR && <Star className="w-3 h-3 fill-current" />}
                    {workout.badge.text}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 font-label-data-sm text-xs text-on-surface-variant">
                {workout.metrics.map((metric, idx) => (
                  <React.Fragment key={idx}>
                    {idx > 0 && <span className="text-outline">•</span>}
                    <span>{metric}</span>
                  </React.Fragment>
                ))}
              </div>

              <div className="pt-0.5 font-sans text-xs flex items-center gap-1.5">
                {workout.topAchievement.icon === 'heart' ? (
                  <HeartPulse className="text-secondary w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Check className="text-primary w-3.5 h-3.5 shrink-0" />
                )}
                <span
                  className={
                    workout.topAchievement.icon === 'heart'
                      ? 'text-on-surface-variant truncate'
                      : 'text-primary font-medium truncate'
                  }
                >
                  {workout.topAchievement.text}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {workouts.length > 0 && (
        <Link
          href={viewAllLink}
          className="flex items-center justify-between pt-2.5 border-t border-outline-variant/60 text-on-surface-variant hover:text-primary font-sans text-xs font-medium transition-colors"
        >
          <span>{viewAllText}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      )}
    </div>
  );
}

