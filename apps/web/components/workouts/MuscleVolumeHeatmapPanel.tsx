'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ANATOMICAL_MUSCLE_LABELS_IT,
  AnatomicalMuscleGroup,
  LEGACY_MACRO_CATEGORIES,
  LEGACY_MACRO_LABELS_IT,
  LegacyMacroCategory,
  MuscleVolumeBreakdownItem,
  MuscleVolumeStatus,
  MuscleVolumeThresholdValues,
  ThresholdResolutionSource,
} from '@harukaizen/shared';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Flame,
  Info,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { apiClient, getApiErrorMessage, isCanceledError } from '../../lib/api';
import { useExperienceMode } from '../../lib/experience-mode-context';
import {
  VolumeThresholdPlanOption,
  VolumeThresholdsModal,
} from './VolumeThresholdsModal';

export interface MuscleVolumeHeatmapEntryDto {
  muscleGroup: AnatomicalMuscleGroup;
  labelIt: string;
  legacyMacroCategory: LegacyMacroCategory;
  effectiveSets: number;
  primarySets: number;
  secondarySets: number;
  periodTotalEffectiveSets?: number;
  thresholds: MuscleVolumeThresholdValues;
  thresholdSource: ThresholdResolutionSource;
  status: MuscleVolumeStatus;
  inIdealMavRange: boolean;
  isZeroVolumeWithSessions: boolean;
  breakdown: MuscleVolumeBreakdownItem[];
}

export interface LegacyMacroSummaryDto {
  macroCategory: LegacyMacroCategory;
  labelIt: string;
  effectiveSets: number;
  primarySets: number;
  secondarySets: number;
  muscles: AnatomicalMuscleGroup[];
}

export interface HeatmapApiPayload {
  muscles: MuscleVolumeHeatmapEntryDto[];
  macroSummary: LegacyMacroSummaryDto[];
  periodStats: {
    totalSessions: number;
    totalValidWorkingSets: number;
    warmupSetsExcluded: number;
  };
  weeksCount: number;
  periodTotalEffectiveSets?: number;
  mesocycleKey: string;
}

export interface MuscleVolumeHeatmapPanelProps {
  plans?: readonly VolumeThresholdPlanOption[];
}

type PeriodWeeks = 1 | 4;
type MacroFilter = 'ALL' | LegacyMacroCategory;

const SOURCE_LABELS_IT: Record<ThresholdResolutionSource, string> = {
  DEFAULT: 'Default',
  USER: 'Utente',
  MESOCYCLE: 'Mesociclo',
};

function unwrapApiData<T>(payload: unknown): T | null {
  if (typeof payload === 'object' && payload !== null && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return (payload as T) ?? null;
}

function formatSets(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

interface StatusVisualConfig {
  badgeText: string;
  tileClasses: string;
  badgeClasses: string;
  barClasses: string;
}

function getStatusVisuals(entry: MuscleVolumeHeatmapEntryDto): StatusVisualConfig {
  switch (entry.status) {
    case MuscleVolumeStatus.NO_DATA:
      return {
        badgeText: 'Nessun dato nel periodo',
        tileClasses:
          'bg-surface-container/60 border-dashed border-outline-variant/80 text-on-surface-variant hover:border-outline',
        badgeClasses:
          'bg-surface-container-low text-on-surface-variant border-outline-variant border-dashed',
        barClasses: 'bg-outline-variant/40',
      };
    case MuscleVolumeStatus.BELOW_MEV:
      return {
        badgeText: entry.isZeroVolumeWithSessions
          ? '0 serie · Sotto MEV'
          : 'Sotto MEV',
        tileClasses: entry.isZeroVolumeWithSessions
          ? 'bg-slate-50/80 dark:bg-slate-900/35 border-amber-400/50 dark:border-amber-500/40 text-on-surface hover:border-amber-500/70'
          : 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300/70 dark:border-amber-700/50 text-on-surface hover:border-amber-400',
        badgeClasses:
          'bg-amber-100/80 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 border-amber-300/70 dark:border-amber-700/50',
        barClasses: 'bg-amber-400 dark:bg-amber-500',
      };
    case MuscleVolumeStatus.OPTIMAL_MAV:
      return {
        badgeText: entry.inIdealMavRange ? 'Zona Ideale MAV' : 'Ottimale (MAV)',
        tileClasses: entry.inIdealMavRange
          ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-500/60 dark:border-emerald-500/50 text-on-surface shadow-sm hover:border-emerald-600'
          : 'bg-primary/5 border-primary/40 text-on-surface hover:border-primary/70',
        badgeClasses: entry.inIdealMavRange
          ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 border-emerald-400/60 dark:border-emerald-600/50'
          : 'bg-primary/10 text-primary border-primary/30',
        barClasses: entry.inIdealMavRange
          ? 'bg-emerald-500 dark:bg-emerald-400'
          : 'bg-primary',
      };
    case MuscleVolumeStatus.APPROACHING_MRV:
      return {
        badgeText: 'Vicino a MRV',
        tileClasses:
          'bg-orange-50/80 dark:bg-orange-950/30 border-orange-300/80 dark:border-orange-700/60 text-on-surface hover:border-orange-500/70',
        badgeClasses:
          'bg-orange-100/90 dark:bg-orange-900/45 text-orange-800 dark:text-orange-200 border-orange-300/80 dark:border-orange-700/60',
        barClasses: 'bg-orange-500 dark:bg-orange-400',
      };
    case MuscleVolumeStatus.OVER_MRV:
      return {
        badgeText: 'Oltre MRV',
        tileClasses:
          'bg-rose-50/90 dark:bg-rose-950/35 border-rose-400/80 dark:border-rose-700/70 text-on-surface hover:border-rose-500',
        badgeClasses:
          'bg-rose-100 dark:bg-rose-900/55 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-700',
        barClasses: 'bg-rose-500 dark:bg-rose-400',
      };
  }
}

export function MuscleVolumeHeatmapPanel({
  plans = [],
}: MuscleVolumeHeatmapPanelProps) {
  const { isAdvanced } = useExperienceMode();

  const [weeks, setWeeks] = useState<PeriodWeeks>(1);
  const [macroFilter, setMacroFilter] = useState<MacroFilter>('ALL');
  const [selectedMesocycleKey, setSelectedMesocycleKey] = useState<string>('');
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [pinnedMuscle, setPinnedMuscle] =
    useState<AnatomicalMuscleGroup | null>(null);
  const [hoveredMuscle, setHoveredMuscle] =
    useState<AnatomicalMuscleGroup | null>(null);
  const [isThresholdModalOpen, setIsThresholdModalOpen] =
    useState<boolean>(false);

  const [heatmapState, setHeatmapState] = useState<{
    requestKey: string;
    data: HeatmapApiPayload | null;
    error: string | null;
  } | null>(null);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const effectiveMesocycleKey = isAdvanced ? selectedMesocycleKey : '';
  const currentRequestKey = `${weeks}::${effectiveMesocycleKey}::${reloadNonce}`;

  useEffect(() => {
    const controller = new AbortController();

    apiClient
      .get('/workout/volume/heatmap', {
        params: {
          weeks,
          mesocycleKey: effectiveMesocycleKey,
        },
        signal: controller.signal,
      })
      .then((res) => {
        if (!isMountedRef.current || controller.signal.aborted) return;
        const payload = unwrapApiData<HeatmapApiPayload>(res.data);
        setHeatmapState({
          requestKey: currentRequestKey,
          data: payload,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          isCanceledError(err)
        ) {
          return;
        }
        setHeatmapState({
          requestKey: currentRequestKey,
          data: null,
          error: getApiErrorMessage(
            err,
            'Impossibile caricare la heatmap del volume muscolare.',
          ),
        });
      });

    return () => controller.abort();
  }, [weeks, effectiveMesocycleKey, currentRequestKey]);

  const isLoading = heatmapState?.requestKey !== currentRequestKey;
  const heatmapData =
    heatmapState?.requestKey === currentRequestKey ? heatmapState.data : null;
  const heatmapError =
    heatmapState?.requestKey === currentRequestKey ? heatmapState.error : null;

  const muscles = useMemo(
    () => heatmapData?.muscles ?? [],
    [heatmapData?.muscles],
  );
  const macroSummary = useMemo(
    () => heatmapData?.macroSummary ?? [],
    [heatmapData?.macroSummary],
  );

  const macroEffectiveMap = useMemo(() => {
    const map = new Map<LegacyMacroCategory, number>();
    for (const item of macroSummary) {
      map.set(item.macroCategory, item.effectiveSets);
    }
    return map;
  }, [macroSummary]);

  const filteredMuscles = useMemo(() => {
    if (macroFilter === 'ALL') return muscles;
    return muscles.filter((m) => m.legacyMacroCategory === macroFilter);
  }, [muscles, macroFilter]);

  const activeMuscleGroup = pinnedMuscle ?? hoveredMuscle;
  const activeEntry = useMemo(
    () =>
      activeMuscleGroup
        ? muscles.find((m) => m.muscleGroup === activeMuscleGroup) ?? null
        : null,
    [muscles, activeMuscleGroup],
  );

  const handleRefresh = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  const handleThresholdsSaved = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  const periodStats = heatmapData?.periodStats;

  return (
    <section
      aria-label="Heatmap Volume Muscolare MEV MAV MRV"
      data-testid="volume-heatmap-panel"
      onMouseLeave={() => setHoveredMuscle(null)}
      className="bg-surface-container-low border border-outline-variant p-5 sm:p-6 rounded-2xl shadow-sm space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-semibold text-on-surface flex items-center gap-2">
            <Flame className="w-5 h-5 text-primary shrink-0" />
            <span>Heatmap Volume Muscolare (MEV / MAV / MRV)</span>
          </h2>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Serie effettive su 13 gruppi anatomici (1.0x primario · 0.5x secondario, warmup esclusi)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Period Switcher */}
          <div
            role="group"
            aria-label="Periodo heatmap"
            className="flex bg-surface-container border border-outline-variant p-1 rounded-xl"
          >
            <button
              type="button"
              onClick={() => setWeeks(1)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                weeks === 1
                  ? 'bg-surface-container-low text-primary shadow-sm font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Questa settimana (7g)
            </button>
            <button
              type="button"
              onClick={() => setWeeks(4)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                weeks === 4
                  ? 'bg-surface-container-low text-primary shadow-sm font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Media 4 settimane
            </button>
          </div>

          {/* Mesocycle Scope (Advanced Mode) */}
          {isAdvanced && (
            <select
              aria-label="Ambito mesociclo heatmap"
              value={effectiveMesocycleKey}
              onChange={(e) => setSelectedMesocycleKey(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-xs font-medium text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              <option value="">Globale</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                  {plan.isActive ? ' (Attiva)' : ''}
                </option>
              ))}
            </select>
          )}

          {/* Edit Thresholds CTA */}
          <button
            type="button"
            data-testid="heatmap-edit-thresholds-btn"
            onClick={() => setIsThresholdModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-xs font-semibold text-on-surface transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
            <span>Modifica Soglie</span>
          </button>
        </div>
      </div>

      {/* Legacy 6-Macro Rollup / Filter Bar + Period Stats */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filtro macro-categorie"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => setMacroFilter('ALL')}
            className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
              macroFilter === 'ALL'
                ? 'bg-primary text-on-primary border-primary font-semibold'
                : 'bg-surface-container text-on-surface-variant border-outline-variant hover:text-on-surface'
            }`}
          >
            Tutte (13)
          </button>
          {LEGACY_MACRO_CATEGORIES.map((macro) => {
            const macroSets = macroEffectiveMap.get(macro);
            const isSelected = macroFilter === macro;
            return (
              <button
                key={macro}
                type="button"
                onClick={() => setMacroFilter(macro)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                  isSelected
                    ? 'bg-primary text-on-primary border-primary font-semibold'
                    : 'bg-surface-container text-on-surface-variant border-outline-variant hover:text-on-surface'
                }`}
              >
                {LEGACY_MACRO_LABELS_IT[macro]}
                {macroSets !== undefined && (
                  <span
                    className={`ml-1.5 text-[11px] ${
                      isSelected ? 'opacity-90' : 'text-outline'
                    }`}
                  >
                    {formatSets(macroSets)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {periodStats && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-on-surface-variant tabular-nums">
            <span className="px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant">
              {periodStats.totalSessions}{' '}
              {periodStats.totalSessions === 1 ? 'sessione' : 'sessioni'}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant">
              {periodStats.totalValidWorkingSets} serie valide
            </span>
            {periodStats.warmupSetsExcluded > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant">
                {periodStats.warmupSetsExcluded} warmup esclusi
              </span>
            )}
          </div>
        )}
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="p-8 rounded-xl bg-surface-container border border-outline-variant text-xs text-on-surface-variant text-center animate-pulse">
          Calcolo del volume muscolare in corso...
        </div>
      ) : heatmapError ? (
        <div className="p-4 rounded-xl bg-error-container/70 border border-error/30 text-on-error-container text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-error shrink-0" />
            <span>{heatmapError}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant text-on-surface font-semibold hover:bg-surface-container transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Riprova</span>
          </button>
        </div>
      ) : (
        <>
          {/* 13-Muscle Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredMuscles.map((entry) => {
              const visuals = getStatusVisuals(entry);
              const isSelected = activeMuscleGroup === entry.muscleGroup;
              const isPinned = pinnedMuscle === entry.muscleGroup;
              const maxScale = Math.max(1, entry.thresholds.mrv * 1.15);
              const fillPct = Math.min(
                100,
                Math.max(0, (entry.effectiveSets / maxScale) * 100),
              );
              const mevPct = Math.min(
                100,
                Math.max(0, (entry.thresholds.mev / maxScale) * 100),
              );
              const mrvPct = Math.min(
                100,
                Math.max(0, (entry.thresholds.mrv / maxScale) * 100),
              );

              return (
                <button
                  key={entry.muscleGroup}
                  type="button"
                  data-testid={`heatmap-muscle-${entry.muscleGroup}`}
                  aria-pressed={isPinned}
                  onClick={() =>
                    setPinnedMuscle((prev) =>
                      prev === entry.muscleGroup ? null : entry.muscleGroup,
                    )
                  }
                  onMouseEnter={() => setHoveredMuscle(entry.muscleGroup)}
                  onFocus={() => setHoveredMuscle(entry.muscleGroup)}
                  className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2.5 cursor-pointer ${
                    visuals.tileClasses
                  } ${isSelected ? 'ring-2 ring-primary/50' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-on-surface truncate">
                        {entry.labelIt ||
                          ANATOMICAL_MUSCLE_LABELS_IT[entry.muscleGroup]}
                      </h3>
                      <p className="text-[11px] text-on-surface-variant">
                        {LEGACY_MACRO_LABELS_IT[entry.legacyMacroCategory]}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 inline-flex items-center gap-1 ${visuals.badgeClasses}`}
                    >
                      {entry.status === MuscleVolumeStatus.OPTIMAL_MAV &&
                        entry.inIdealMavRange && (
                          <Sparkles className="w-2.5 h-2.5 shrink-0" />
                        )}
                      {entry.status === MuscleVolumeStatus.OVER_MRV && (
                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                      )}
                      {entry.status === MuscleVolumeStatus.NO_DATA && (
                        <Info className="w-2.5 h-2.5 shrink-0" />
                      )}
                      <span>{visuals.badgeText}</span>
                    </span>
                  </div>

                  {/* Sets & Threshold Scale */}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                      <span className="text-base font-bold text-on-surface">
                        {entry.status === MuscleVolumeStatus.NO_DATA
                          ? '—'
                          : `${formatSets(entry.effectiveSets)} serie`}
                      </span>
                      <span className="text-[11px] text-on-surface-variant">
                        MEV {entry.thresholds.mev} · MRV {entry.thresholds.mrv}
                      </span>
                    </div>

                    {/* Progress bar with MEV & MRV markers */}
                    <div className="relative h-2 w-full rounded-full bg-surface-container-highest/70 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${visuals.barClasses}`}
                        style={{ width: `${fillPct}%` }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute top-0 bottom-0 w-0.5 bg-on-surface/35"
                        style={{ left: `${mevPct}%` }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute top-0 bottom-0 w-0.5 bg-error/65"
                        style={{ left: `${mrvPct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-on-surface-variant tabular-nums">
                      <span>
                        1.0x: {formatSets(entry.primarySets)} · 0.5x:{' '}
                        {formatSets(entry.secondarySets)}
                      </span>
                      {weeks === 4 &&
                        entry.periodTotalEffectiveSets !== undefined && (
                          <span>
                            Tot 4s: {formatSets(entry.periodTotalEffectiveSets)}
                          </span>
                        )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Interactive Breakdown Tooltip / Detail Card */}
          {activeEntry && (
            <div
              role="region"
              aria-label={`Dettaglio volume ${activeEntry.labelIt}`}
              data-testid="heatmap-breakdown-tooltip"
              className="rounded-xl bg-surface-container border border-primary/40 p-4 sm:p-5 shadow-md space-y-3.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-outline-variant/70">
                <div className="flex flex-wrap items-center gap-2">
                  <Activity className="w-4 h-4 text-primary shrink-0" />
                  <h3 className="font-display text-base font-semibold text-on-surface">
                    {activeEntry.labelIt}
                  </h3>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-surface-container-low border border-outline-variant text-on-surface-variant">
                    {LEGACY_MACRO_LABELS_IT[activeEntry.legacyMacroCategory]}
                  </span>
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${getStatusVisuals(activeEntry).badgeClasses}`}
                  >
                    {getStatusVisuals(activeEntry).badgeText}
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25">
                    Soglie: {SOURCE_LABELS_IT[activeEntry.thresholdSource]}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setPinnedMuscle(null);
                    setHoveredMuscle(null);
                  }}
                  aria-label="Chiudi dettaglio muscolo"
                  className="self-end sm:self-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-[11px] font-medium text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Chiudi</span>
                </button>
              </div>

              {/* Metrics Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                <div className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant">
                  <span className="block text-[10px] text-on-surface-variant">
                    Serie Effettive {weeks === 4 ? '(media/sett)' : ''}
                  </span>
                  <span className="text-sm font-bold text-primary">
                    {formatSets(activeEntry.effectiveSets)}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant">
                  <span className="block text-[10px] text-on-surface-variant">
                    Primario (1.0x)
                  </span>
                  <span className="text-sm font-bold text-on-surface">
                    {formatSets(activeEntry.primarySets)}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant">
                  <span className="block text-[10px] text-on-surface-variant">
                    Secondario (0.5x)
                  </span>
                  <span className="text-sm font-bold text-on-surface">
                    {formatSets(activeEntry.secondarySets)}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant">
                  <span className="block text-[10px] text-on-surface-variant">
                    Soglie (MEV / MAV / MRV)
                  </span>
                  <span className="text-xs font-semibold text-on-surface">
                    {activeEntry.thresholds.mev} /{' '}
                    {activeEntry.thresholds.mavMin}–
                    {activeEntry.thresholds.mavMax} /{' '}
                    {activeEntry.thresholds.mrv}
                  </span>
                </div>
              </div>

              {/* Per-exercise breakdown */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-on-surface">
                  Contributo per esercizio
                </p>
                {activeEntry.breakdown.length === 0 ? (
                  <p className="text-xs text-on-surface-variant italic py-2">
                    {activeEntry.status === MuscleVolumeStatus.NO_DATA
                      ? 'Nessun dato registrato nel periodo selezionato.'
                      : 'Nessun esercizio contribuente a questo gruppo muscolare nel periodo.'}
                  </p>
                ) : (
                  <div className="divide-y divide-outline-variant/60 rounded-xl bg-surface-container-low border border-outline-variant overflow-hidden">
                    {activeEntry.breakdown.map((item, idx) => (
                      <div
                        key={`${item.exerciseId ?? item.exerciseName}-${item.role}-${idx}`}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                              item.role === 'PRIMARY'
                                ? 'bg-primary/10 text-primary border-primary/25'
                                : 'bg-secondary-container text-on-secondary-container border-secondary/30'
                            }`}
                          >
                            {item.role === 'PRIMARY'
                              ? 'Primario (1.0x)'
                              : 'Secondario (0.5x)'}
                          </span>
                          <span className="font-medium text-on-surface truncate">
                            {item.exerciseName}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 tabular-nums">
                          <span className="text-on-surface-variant">
                            {formatSets(item.rawSets)}{' '}
                            {item.rawSets === 1 ? 'serie' : 'serie'}
                          </span>
                          <span className="font-bold text-on-surface">
                            +{formatSets(item.contribution)} eff.
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-on-surface-variant">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-outline-variant border border-dashed border-outline" />
                <span>Nessun dato</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                <span>Sotto MEV</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>Ottimale / Zona Ideale MAV</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-500" />
                <span>Vicino a MRV</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                <span>Oltre MRV</span>
              </span>
            </div>
            <span className="text-[11px] text-outline">
              Clicca o passa su un muscolo per il dettaglio
            </span>
          </div>
        </>
      )}

      {isThresholdModalOpen && (
        <VolumeThresholdsModal
          isOpen={isThresholdModalOpen}
          onClose={() => setIsThresholdModalOpen(false)}
          onSaved={handleThresholdsSaved}
          initialMesocycleKey={effectiveMesocycleKey}
          plans={plans}
          isAdvanced={isAdvanced}
        />
      )}
    </section>
  );
}
