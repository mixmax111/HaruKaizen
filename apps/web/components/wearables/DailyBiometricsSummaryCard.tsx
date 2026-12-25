'use client';

import React from 'react';
import Link from 'next/link';
import {
  Activity,
  Footprints,
  HeartPulse,
  Moon,
  Scale,
  Flame,
  Watch,
  ArrowRight,
} from 'lucide-react';
import type { DailyBiometricsResponse } from '../../lib/queries/telemetry';

interface DailyBiometricsSummaryCardProps {
  data?: DailyBiometricsResponse;
  isLoading?: boolean;
  showConfigureLink?: boolean;
}

const DEFAULT_DISCLAIMER =
  'Solo informativo — non sommato al bilancio calorico';

function formatSleep(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function DailyBiometricsSummaryCard({
  data,
  isLoading = false,
  showConfigureLink = true,
}: DailyBiometricsSummaryCardProps) {
  const latest = data?.latest;
  const hasAnyMetric = Boolean(
    latest &&
      (latest.steps !== null ||
        latest.sleepMinutes !== null ||
        latest.restingHeartRateBpm !== null ||
        latest.hrv.ms !== null ||
        latest.weightKg !== null ||
        latest.activeCalories.kcal !== null),
  );

  return (
    <section
      data-testid="web-biometrics-card"
      className="rounded-3xl bg-surface-container-low border border-outline-variant p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
            <Watch className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-on-surface">
              Biometria giornaliera
            </h2>
            <p className="text-xs text-on-surface-variant">
              {hasAnyMetric && latest?.dateKey
                ? `Dati sincronizzati · ${latest.dateKey}`
                : 'Collega Garmin, Open Wearables o l’app mobile'}
            </p>
          </div>
        </div>

        {showConfigureLink && (
          <Link
            href="/wearables"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-primary bg-primary/10 hover:bg-primary/15 transition-colors"
          >
            <span>{hasAnyMetric ? 'Gestisci Wearables' : 'Configura Wearables'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-20 rounded-2xl bg-surface-container animate-pulse border border-outline-variant/50"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-2xl bg-surface border border-outline-variant/70 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-on-surface-variant mb-1.5">
              <Footprints className="w-3.5 h-3.5 text-primary" />
              <span>Passi</span>
            </div>
            <p className="text-base font-bold text-on-surface">
              {latest?.steps !== null && latest?.steps !== undefined
                ? latest.steps.toLocaleString('it-IT')
                : '—'}
            </p>
          </div>

          <div className="rounded-2xl bg-surface border border-outline-variant/70 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-on-surface-variant mb-1.5">
              <Moon className="w-3.5 h-3.5 text-secondary" />
              <span>Sonno</span>
            </div>
            <p className="text-base font-bold text-on-surface">
              {formatSleep(latest?.sleepMinutes)}
            </p>
          </div>

          <div className="rounded-2xl bg-surface border border-outline-variant/70 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-on-surface-variant mb-1.5">
              <HeartPulse className="w-3.5 h-3.5 text-tertiary" />
              <span>FC Riposo</span>
            </div>
            <p className="text-base font-bold text-on-surface">
              {latest?.restingHeartRateBpm !== null &&
              latest?.restingHeartRateBpm !== undefined
                ? `${latest.restingHeartRateBpm} bpm`
                : '—'}
            </p>
          </div>

          <div className="rounded-2xl bg-surface border border-outline-variant/70 p-3.5">
            <div className="flex items-center justify-between gap-1 text-xs text-on-surface-variant mb-1.5">
              <span className="inline-flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-secondary" />
                HRV
              </span>
              {latest?.hrv.type && (
                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-secondary/15 text-secondary">
                  {latest.hrv.type}
                </span>
              )}
            </div>
            <p className="text-base font-bold text-on-surface">
              {latest?.hrv.ms !== null && latest?.hrv.ms !== undefined
                ? `${latest.hrv.ms} ms`
                : '—'}
            </p>
          </div>

          <div className="rounded-2xl bg-surface border border-outline-variant/70 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-on-surface-variant mb-1.5">
              <Scale className="w-3.5 h-3.5 text-primary" />
              <span>Peso</span>
            </div>
            <p className="text-base font-bold text-on-surface">
              {latest?.weightKg !== null && latest?.weightKg !== undefined
                ? `${latest.weightKg.toFixed(1)} kg`
                : '—'}
            </p>
          </div>

          <div className="rounded-2xl bg-surface border border-outline-variant/70 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-on-surface-variant mb-1.5">
              <Flame className="w-3.5 h-3.5 text-amber-500" />
              <span>Cal. attive</span>
            </div>
            <p className="text-base font-bold text-on-surface">
              {latest?.activeCalories.kcal !== null &&
              latest?.activeCalories.kcal !== undefined
                ? `${Math.round(latest.activeCalories.kcal)} kcal`
                : '—'}
            </p>
          </div>
        </div>
      )}

      <p
        data-testid="web-biometrics-disclaimer"
        className="mt-3 text-[11px] italic text-on-surface-variant"
      >
        {latest?.activeCalories.disclaimer ?? data?.activeCaloriesDisclaimer ?? DEFAULT_DISCLAIMER}
      </p>
    </section>
  );
}
