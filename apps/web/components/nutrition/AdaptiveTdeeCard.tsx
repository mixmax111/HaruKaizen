'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Flame,
  History,
  Loader2,
  Scale,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { ADAPTIVE_TDEE_CONSTANTS } from '@harukaizen/shared';
import { apiClient, getApiErrorMessage, isCanceledError } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useExperienceMode } from '../../lib/experience-mode-context';
import type {
  AdaptiveCheckInHistoryEntry,
  AdaptiveConfidence,
  AdaptiveTdeeResponse,
  WeightTrendPoint,
} from '../../lib/nutrition-types';

interface AdaptiveTdeeCardProps {
  refreshKey: number;
  onTargetsUpdated: () => void;
}

function getConfidenceLabel(confidence: AdaptiveConfidence | string): {
  label: string;
  className: string;
} {
  if (confidence === 'HIGH') {
    return {
      label: 'Affidabilità Alta',
      className: 'bg-primary/15 text-primary border border-primary/30',
    };
  }
  if (confidence === 'MEDIUM') {
    return {
      label: 'Affidabilità Media',
      className: 'bg-tertiary-container text-on-tertiary-container border border-tertiary/30',
    };
  }
  return {
    label: 'Affidabilità Bassa',
    className: 'bg-surface-container text-on-surface-variant border border-outline-variant',
  };
}

function getDecisionLabel(decision: AdaptiveCheckInHistoryEntry['decision']): {
  label: string;
  className: string;
} {
  if (decision === 'ACCEPTED') {
    return {
      label: 'Accettato',
      className: 'bg-primary/15 text-primary border border-primary/25',
    };
  }
  if (decision === 'DISMISSED') {
    return {
      label: 'Ignorato',
      className: 'bg-surface-container text-on-surface-variant border border-outline-variant',
    };
  }
  if (decision === 'BLOCKED') {
    return {
      label: 'Bloccato',
      className: 'bg-tertiary-container text-on-tertiary-container border border-tertiary/30',
    };
  }
  return {
    label: 'In attesa',
    className: 'bg-secondary-container text-on-secondary-container border border-secondary/30',
  };
}

function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr.length === 10 ? `${dateStr}T12:00:00Z` : dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr.slice(0, 10);
  return parsed.toLocaleDateString('it-IT', {
    day: '2-digit',
    month: 'short',
  });
}

function WeightTrendSparkline({ series }: { series: WeightTrendPoint[] }) {
  const gradientId = useId();
  if (series.length < 2) {
    return (
      <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-3 text-[11px] text-on-surface-variant text-center">
        Servono almeno 2 pesate nella finestra per visualizzare la curva EWMA.
      </div>
    );
  }

  const width = 420;
  const height = 104;
  const padX = 12;
  const padY = 14;

  const allValues = series.flatMap((p) => [p.rawWeightKg, p.trendWeightKg]);
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = rawMax - rawMin;
  const padVal = span < 0.2 ? 0.5 : span * 0.18;
  const minY = rawMin - padVal;
  const maxY = rawMax + padVal;
  const rangeY = maxY - minY || 1;

  const toX = (idx: number) =>
    padX + (idx / Math.max(1, series.length - 1)) * (width - padX * 2);
  const toY = (val: number) =>
    height - padY - ((val - minY) / rangeY) * (height - padY * 2);

  const trendPoints = series.map((p, idx) => `${toX(idx).toFixed(1)},${toY(p.trendWeightKg).toFixed(1)}`);
  const polylinePoints = trendPoints.join(' ');
  const baselineY = height - padY;
  const areaPoints = `${toX(0).toFixed(1)},${baselineY} ${polylinePoints} ${toX(series.length - 1).toFixed(1)},${baselineY}`;

  return (
    <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-3 space-y-2">
      <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
        <span className="font-medium text-on-surface">Andamento Peso (EWMA vs Pesate)</span>
        <span className="tabular-nums">
          {formatShortDate(series[0].date)} – {formatShortDate(series[series.length - 1].date)}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-24 overflow-visible"
        role="img"
        aria-label="Grafico trend peso EWMA ultimi 14 giorni"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="rgb(var(--hk-primary))" stopOpacity={0.22} />
            <stop offset="100%" stopColor="rgb(var(--hk-primary))" stopOpacity={0} />
          </linearGradient>
        </defs>

        <polygon points={areaPoints} fill={`url(#${gradientId})`} />

        <polyline
          fill="none"
          stroke="rgb(var(--hk-primary))"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polylinePoints}
        />

        {series.map((point, idx) => (
          <circle
            key={point.date}
            cx={toX(idx)}
            cy={toY(point.rawWeightKg)}
            r="2.6"
            fill="rgb(var(--hk-card))"
            stroke="rgb(var(--hk-dim))"
            strokeWidth="1.4"
          />
        ))}
      </svg>

      <div className="flex items-center justify-between text-[11px] text-on-surface-variant tabular-nums">
        <span>Min: {rawMin.toFixed(1)} kg</span>
        <span className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-primary rounded-full" />
            Trend EWMA
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full border border-outline bg-surface-container-low" />
            Pesata
          </span>
        </span>
        <span>Max: {rawMax.toFixed(1)} kg</span>
      </div>
    </div>
  );
}

export function AdaptiveTdeeCard({ refreshKey, onTargetsUpdated }: AdaptiveTdeeCardProps) {
  const { user, isLoading: authLoading } = useAuth();
  const { isAdvanced } = useExperienceMode();
  const [data, setData] = useState<AdaptiveTdeeResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const fetchSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  const loadAdaptiveTdee = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++fetchSeqRef.current;

    try {
      const res = await apiClient.get('/nutrition/adaptive-tdee?windowDays=14', {
        signal: controller.signal,
      });
      if (!isMountedRef.current || controller.signal.aborted || seq !== fetchSeqRef.current) {
        return;
      }
      const payload = (res.data?.data ?? res.data) as AdaptiveTdeeResponse | null;
      if (payload && payload.proposal && payload.weightTrend) {
        setData(payload);
        setErrorMessage(null);
      } else {
        setData(null);
      }
    } catch (err: unknown) {
      if (
        !isMountedRef.current ||
        controller.signal.aborted ||
        seq !== fetchSeqRef.current ||
        isCanceledError(err)
      ) {
        return;
      }
      setErrorMessage(
        getApiErrorMessage(err, 'Analisi adattiva momentaneamente non disponibile.'),
      );
    } finally {
      if (isMountedRef.current && !controller.signal.aborted && seq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    if (authLoading || !user) {
      return () => {
        isMountedRef.current = false;
      };
    }
    const timer = setTimeout(() => {
      void loadAdaptiveTdee();
    }, 0);

    return () => {
      isMountedRef.current = false;
      clearTimeout(timer);
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, [authLoading, user, refreshKey, loadAdaptiveTdee]);

  const handleCheckInDecision = async (decision: 'ACCEPT' | 'DISMISS') => {
    setIsSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.post('/nutrition/adaptive-tdee/check-in', { decision });
      if (!isMountedRef.current) return;
      setFeedbackMessage(
        decision === 'ACCEPT'
          ? 'Nuovi target adattivi applicati al tuo piano quotidiano.'
          : 'Proposta settimanale ignorata. I target correnti restano invariati.',
      );
      onTargetsUpdated();
      await loadAdaptiveTdee();
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setErrorMessage(
          getApiErrorMessage(err, 'Impossibile completare il check-in adattivo.'),
        );
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  if (isLoading && !data) {
    return (
      <div className="bg-surface-container-low border border-outline-variant rounded-2xl p-5 shadow-sm flex items-center gap-3 text-xs text-on-surface-variant">
        <Loader2 size={16} className="animate-spin text-primary shrink-0" />
        <span>Calcolo tendenza peso e dispendio energetico adattivo...</span>
      </div>
    );
  }

  if (!data && errorMessage) {
    return (
      <div className="bg-surface-container-low border border-outline-variant rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-on-surface-variant">
          <Activity size={16} className="text-outline shrink-0" />
          <span>{errorMessage}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadAdaptiveTdee()}
          className="px-3 py-1.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface font-medium transition-colors cursor-pointer"
        >
          Riprova
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { weightTrend, proposal, activeAdaptiveTdeeKcal, history } = data;
  const isBlocked =
    proposal.status === 'BLOCKED_AGE_UNKNOWN' ||
    proposal.status === 'BLOCKED_SPECIAL_GROUP';
  const isInsufficient = proposal.status === 'INSUFFICIENT_DATA';

  const weighInRequired = ADAPTIVE_TDEE_CONSTANTS.MIN_WEIGH_IN_DAYS;
  const nutritionDaysRequired = ADAPTIVE_TDEE_CONSTANTS.MIN_NUTRITION_DAYS;
  const weighInPct = Math.min(100, Math.round((proposal.weighInDaysCount / weighInRequired) * 100));
  const nutritionPct = Math.min(
    100,
    Math.round((proposal.nutritionDaysCount / nutritionDaysRequired) * 100),
  );

  const displayedAdaptiveTdee = activeAdaptiveTdeeKcal ?? proposal.estimatedTdeeKcal;
  const confidenceBadge = getConfidenceLabel(proposal.confidence);
  const respondedHistory = (history || []).filter(
    (entry) => entry.decision === 'ACCEPTED' || entry.decision === 'DISMISSED',
  );

  const deltaSign = weightTrend.weeklyDeltaKg > 0 ? '+' : '';
  const weeklyDeltaText = `${deltaSign}${weightTrend.weeklyDeltaKg.toFixed(2)} kg/sett`;

  return (
    <section
      aria-label="Bilancio Adattivo e Trend Peso"
      className="bg-surface-container-low border border-outline-variant rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col gap-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
            <Activity size={17} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-on-surface flex items-center gap-2 flex-wrap">
              <span>TDEE Adattivo e Trend Peso (EWMA)</span>
              {activeAdaptiveTdeeKcal !== null && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/15 text-primary border border-primary/25">
                  TDEE Adattivo attivo
                </span>
              )}
            </h3>
            <p className="text-[11px] text-on-surface-variant">
              Stima basata su peso medio esponenziale e apporto calorico degli ultimi 14 giorni
            </p>
          </div>
        </div>

        {isAdvanced && (
          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${confidenceBadge.className}`}>
            {confidenceBadge.label}
          </span>
        )}
      </div>

      {feedbackMessage && (
        <div className="p-3 rounded-xl bg-primary/10 border border-primary/25 text-primary text-xs flex items-center gap-2">
          <CheckCircle2 size={15} className="shrink-0" />
          <span>{feedbackMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs">
          {errorMessage}
        </div>
      )}

      {/* Metriche Principali: Peso Trend (EWMA) + TDEE Adattivo vs Baseline Mifflin */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Peso Trend EWMA */}
        <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-3.5 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-on-surface-variant flex items-center justify-between">
            <span>Peso Trend (EWMA)</span>
            <Scale size={13} className="text-primary" />
          </span>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-lg font-bold text-on-surface">
              {weightTrend.currentTrendWeightKg !== null
                ? `${weightTrend.currentTrendWeightKg.toFixed(1)} kg`
                : '—'}
            </span>
            {weightTrend.weighInDaysCount >= 2 && (
              <span
                className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${
                  weightTrend.weeklyDeltaKg < 0
                    ? 'text-primary'
                    : weightTrend.weeklyDeltaKg > 0
                    ? 'text-on-tertiary-container'
                    : 'text-on-surface-variant'
                }`}
              >
                {weightTrend.weeklyDeltaKg < 0 ? (
                  <TrendingDown size={12} />
                ) : weightTrend.weeklyDeltaKg > 0 ? (
                  <TrendingUp size={12} />
                ) : null}
                {weeklyDeltaText}
              </span>
            )}
          </div>
          <span className="text-[11px] text-on-surface-variant mt-1 tabular-nums">
            {weightTrend.weighInDaysCount}{' '}
            {weightTrend.weighInDaysCount === 1 ? 'pesata' : 'pesate'} in {weightTrend.spanDays} giorni
          </span>
        </div>

        {/* TDEE Adattivo vs Mifflin */}
        <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-3.5 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-on-surface-variant flex items-center justify-between">
            <span>TDEE Adattivo Stimato</span>
            <Flame size={13} className="text-tertiary" />
          </span>
          <div className="mt-1.5 tabular-nums">
            <span className="text-lg font-bold text-primary">
              {displayedAdaptiveTdee !== null ? `${displayedAdaptiveTdee} kcal` : 'In raccolta'}
            </span>
          </div>
          <span className="text-[11px] text-on-surface-variant mt-1 tabular-nums">
            Baseline Mifflin:{' '}
            {proposal.baselineMifflinTdeeKcal !== null
              ? `${proposal.baselineMifflinTdeeKcal} kcal`
              : '—'}
          </span>
        </div>

        {/* Media Assunzione */}
        <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-3.5 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-on-surface-variant flex items-center justify-between">
            <span>Media Assunta</span>
            <Sparkles size={13} className="text-primary" />
          </span>
          <div className="mt-1.5 tabular-nums">
            <span className="text-lg font-bold text-on-surface">
              {proposal.avgDailyIntakeKcal !== null ? `${proposal.avgDailyIntakeKcal} kcal` : '—'}
            </span>
          </div>
          <span className="text-[11px] text-on-surface-variant mt-1 tabular-nums">
            Target attuale: {proposal.previousTargetKcal} kcal
          </span>
        </div>
      </div>

      {/* Stato: BLOCCATO (Tutela Clinica o Età Sconosciuta) */}
      {isBlocked && (
        <div className="rounded-xl bg-tertiary-container border border-tertiary/40 p-3.5 space-y-2.5 text-xs text-on-tertiary-container">
          <div className="flex items-start gap-2.5">
            <ShieldAlert size={16} className="text-tertiary shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">
                {proposal.status === 'BLOCKED_AGE_UNKNOWN'
                  ? 'Dati biometrici incompleti per il check-in adattivo'
                  : 'Check-in adattivo sospeso per tutela clinica'}
              </p>
              <p className="text-[11px] leading-relaxed opacity-90">
                {proposal.clinicalDisclaimer || proposal.rationale}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled
              className="px-3 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-outline text-[11px] font-semibold cursor-not-allowed opacity-60"
            >
              Ignora
            </button>
            <button
              type="button"
              disabled
              className="px-3 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-outline text-[11px] font-semibold cursor-not-allowed opacity-60"
            >
              Accetta
            </button>
          </div>
        </div>
      )}

      {/* Stato: INSUFFICIENT_DATA Onboarding Progress */}
      {isInsufficient && (
        <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-3.5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-on-surface">
              Raccolta dati per il primo check-in adattivo
            </span>
            <span className="text-[11px] text-on-surface-variant tabular-nums">
              Finestra minima: 7 giorni
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex justify-between text-[11px] text-on-surface-variant mb-1 tabular-nums">
                <span>Pesate registrate</span>
                <span className="font-semibold text-on-surface">
                  {proposal.weighInDaysCount} / {weighInRequired}
                </span>
              </div>
              <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
                <div
                  className="bg-primary h-full rounded-full transition-all"
                  style={{ width: `${weighInPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-on-surface-variant mb-1 tabular-nums">
                <span>Giorni pasto completi</span>
                <span className="font-semibold text-on-surface">
                  {proposal.nutritionDaysCount} / {nutritionDaysRequired}
                </span>
              </div>
              <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
                <div
                  className="bg-secondary h-full rounded-full transition-all"
                  style={{ width: `${nutritionPct}%` }}
                />
              </div>
            </div>
          </div>

          <p className="text-[11px] text-on-surface-variant leading-relaxed">
            {proposal.rationale}
          </p>
        </div>
      )}

      {/* Stato: Check-in Settimanale Pronto */}
      {proposal.canPropose && !isBlocked && (
        <div className="rounded-xl bg-primary/5 border border-primary/30 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-primary shrink-0" />
              <span className="font-semibold text-on-surface">Check-in Settimanale Pronto</span>
            </div>
            <div className="flex items-center gap-2 tabular-nums">
              <span className="text-sm font-bold text-primary">
                {proposal.proposedTargetKcal} kcal/giorno
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  proposal.calorieDeltaFromPrevious >= 0
                    ? 'bg-primary/15 text-primary'
                    : 'bg-tertiary-container text-on-tertiary-container'
                }`}
              >
                {proposal.calorieDeltaFromPrevious >= 0 ? '+' : ''}
                {proposal.calorieDeltaFromPrevious} kcal
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-on-surface-variant tabular-nums">
            <span className="px-2.5 py-1 rounded-lg bg-surface-container border border-outline-variant">
              Proteine: <b className="text-on-surface">{proposal.proposedProteinG}g</b>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-surface-container border border-outline-variant">
              Carboidrati: <b className="text-on-surface">{proposal.proposedCarbsG}g</b>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-surface-container border border-outline-variant">
              Grassi: <b className="text-on-surface">{proposal.proposedFatG}g</b>
            </span>
            {isAdvanced && (
              <span className="px-2.5 py-1 rounded-lg bg-surface-container border border-outline-variant">
                Fibre: <b className="text-on-surface">{proposal.proposedFiberG}g</b>
              </span>
            )}
          </div>

          <p className="text-[11px] text-on-surface-variant leading-relaxed">
            {proposal.rationale}
          </p>

          {proposal.advisoryWarnings && proposal.advisoryWarnings.length > 0 && (
            <div className="rounded-lg bg-tertiary-container/70 border border-tertiary/30 p-2.5 text-[11px] text-on-tertiary-container space-y-1">
              {proposal.advisoryWarnings.map((warn, idx) => (
                <p key={idx}>{warn}</p>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleCheckInDecision('DISMISS')}
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface font-medium transition-colors cursor-pointer disabled:opacity-50"
            >
              <X size={13} />
              <span>Ignora</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCheckInDecision('ACCEPT')}
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-semibold transition-colors shadow-sm cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Check size={13} />
              )}
              <span>Accetta</span>
            </button>
          </div>
        </div>
      )}

      {/* Progressive Disclosure: Grafico Sparkline EWMA e Storico Check-in (solo Avanzata) */}
      {isAdvanced && (
        <div className="space-y-3 pt-1 border-t border-outline-variant/60">
          <WeightTrendSparkline series={weightTrend.series} />

          <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-on-surface flex items-center gap-1.5">
                <History size={14} className="text-primary" />
                Storico Check-in Recenti
              </span>
              <span className="text-[11px] text-on-surface-variant tabular-nums">
                {respondedHistory.length}{' '}
                {respondedHistory.length === 1 ? 'decisione' : 'decisioni'}
              </span>
            </div>

            {respondedHistory.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead>
                    <tr className="text-on-surface-variant border-b border-outline-variant/70">
                      <th className="py-1.5 pr-3 font-medium">Data</th>
                      <th className="py-1.5 pr-3 font-medium">TDEE Stimato</th>
                      <th className="py-1.5 pr-3 font-medium">Target Proposto</th>
                      <th className="py-1.5 font-medium text-right">Esito</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/50 tabular-nums">
                    {respondedHistory.slice(0, 6).map((item) => {
                      const badge = getDecisionLabel(item.decision);
                      return (
                        <tr key={item.id}>
                          <td className="py-2 pr-3 text-on-surface">
                            {formatShortDate(item.respondedAt || item.windowEnd)}
                          </td>
                          <td className="py-2 pr-3 text-on-surface-variant">
                            {item.estimatedTdeeKcal} kcal
                          </td>
                          <td className="py-2 pr-3 font-semibold text-on-surface">
                            {item.proposedTargetKcal} kcal
                          </td>
                          <td className="py-2 text-right">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-[11px] text-on-surface-variant italic">
                Nessun check-in completato finora.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
