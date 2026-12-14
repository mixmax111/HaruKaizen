'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Dumbbell,
  Minus,
  Play,
  RefreshCw,
  Star,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import type {
  ExercisePersonalRecordsSummary,
  ExerciseProgressionPoint,
  ExerciseProgressionSeriesResult,
  GhostAndOverloadResult,
  OneRmFormula,
} from '@harukaizen/shared';
import { apiClient, getApiErrorMessage, isCanceledError } from '../../lib/api';
import { useExperienceMode } from '../../lib/experience-mode-context';

export interface ExerciseRecordItem {
  exerciseId: string;
  exerciseName: string;
  category?: string | null;
  equipment?: string | null;
  personalRecords: ExercisePersonalRecordsSummary;
  totalSessions: number;
  lastPerformedAt: string | null;
}

interface ExerciseRecordsPayload {
  records?: ExerciseRecordItem[];
}

interface ExerciseHistoryPayload {
  exercise: {
    id: string;
    name: string;
    category?: string | null;
    equipment?: string | null;
  };
  progression: ExerciseProgressionSeriesResult;
  ghostAndOverload: GhostAndOverloadResult;
}

type ProgressionMetric = 'E1RM' | 'WEIGHT' | 'VOLUME';

const CATEGORY_LABELS_IT: Record<string, string> = {
  CHEST: 'Petto',
  BACK: 'Schiena',
  LEGS: 'Gambe',
  SHOULDERS: 'Spalle',
  ARMS: 'Braccia',
  CORE: 'Core',
  CARDIO: 'Cardio',
};

const EQUIPMENT_LABELS_IT: Record<string, string> = {
  BARBELL: 'Bilanciere',
  DUMBBELL: 'Manubri',
  CABLE: 'Cavi',
  MACHINE: 'Macchina',
  BODYWEIGHT: 'Corpo libero',
  KETTLEBELL: 'Kettlebell',
};

const FORMULA_OPTIONS: ReadonlyArray<{ value: OneRmFormula; label: string }> = [
  { value: 'EPLEY', label: 'Epley' },
  { value: 'BRZYCKI', label: 'Brzycki' },
  { value: 'AVERAGE', label: 'Media' },
];

const METRIC_OPTIONS: ReadonlyArray<{ value: ProgressionMetric; label: string }> = [
  { value: 'E1RM', label: '1RM Stimato' },
  { value: 'WEIGHT', label: 'Carico Max' },
  { value: 'VOLUME', label: 'Volume' },
];

function unwrapApiData<T>(payload: unknown): T | null {
  if (typeof payload === 'object' && payload !== null && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return (payload as T) ?? null;
}

function formatCategoryIt(category?: string | null): string | null {
  if (!category) return null;
  const upper = category.trim().toUpperCase();
  return CATEGORY_LABELS_IT[upper] || category;
}

function formatEquipmentIt(equipment?: string | null): string | null {
  if (!equipment) return null;
  const upper = equipment.trim().toUpperCase();
  return EQUIPMENT_LABELS_IT[upper] || equipment;
}

function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'short',
  });
}

function formatFullDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatKg(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function getPointMetricValue(
  point: ExerciseProgressionPoint,
  metric: ProgressionMetric,
): number {
  if (metric === 'WEIGHT') return point.maxWeightKg;
  if (metric === 'VOLUME') return point.totalVolumeKg;
  return point.estimated1RmKg;
}

function isPointPrForMetric(
  point: ExerciseProgressionPoint,
  metric: ProgressionMetric,
): boolean {
  if (metric === 'WEIGHT') return point.isPrWeight;
  if (metric === 'VOLUME') return point.isPrVolume;
  return point.isPr1Rm;
}

export function ExerciseProgressionPanel() {
  const { isAdvanced } = useExperienceMode();
  const gradientId = useId();

  const [records, setRecords] = useState<ExerciseRecordItem[]>([]);
  const [recordsLoading, setRecordsLoading] = useState<boolean>(true);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [showAllExercises, setShowAllExercises] = useState<boolean>(false);

  const [selectedExerciseId, setSelectedExerciseId] = useState<string | null>(null);
  const [selectedMetric, setSelectedMetric] = useState<ProgressionMetric>('E1RM');
  const [selectedFormula, setSelectedFormula] = useState<OneRmFormula>('EPLEY');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [historyRetryNonce, setHistoryRetryNonce] = useState<number>(0);

  const [historyState, setHistoryState] = useState<{
    requestKey: string;
    data: ExerciseHistoryPayload | null;
    error: string | null;
  } | null>(null);

  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const effectiveFormula: OneRmFormula = isAdvanced ? selectedFormula : 'EPLEY';
  const currentHistoryKey = selectedExerciseId
    ? `${selectedExerciseId}:${effectiveFormula}:${historyRetryNonce}`
    : null;

  const parseRecordsResponse = (raw: unknown): ExerciseRecordItem[] => {
    const unwrapped = unwrapApiData<ExerciseRecordsPayload | ExerciseRecordItem[]>(raw);
    if (Array.isArray(unwrapped)) return unwrapped;
    if (unwrapped && Array.isArray(unwrapped.records)) return unwrapped.records;
    return [];
  };

  useEffect(() => {
    const controller = new AbortController();

    apiClient
      .get('/workout/logs/records', { signal: controller.signal })
      .then((res) => {
        if (!isMountedRef.current || controller.signal.aborted) return;
        const list = parseRecordsResponse(res.data);
        setRecords(list);
        setRecordsError(null);
        setSelectedExerciseId((prev) => {
          if (prev && list.some((item) => item.exerciseId === prev)) {
            return prev;
          }
          return list[0]?.exerciseId ?? null;
        });
      })
      .catch((err: unknown) => {
        if (!isMountedRef.current || controller.signal.aborted || isCanceledError(err)) {
          return;
        }
        setRecordsError(
          getApiErrorMessage(err, 'Impossibile caricare i record personali.'),
        );
      })
      .finally(() => {
        if (isMountedRef.current && !controller.signal.aborted) {
          setRecordsLoading(false);
        }
      });

    return () => controller.abort();
  }, []);

  const handleRetryRecords = useCallback(async () => {
    setRecordsLoading(true);
    setRecordsError(null);
    try {
      const res = await apiClient.get('/workout/logs/records');
      if (!isMountedRef.current) return;
      const list = parseRecordsResponse(res.data);
      setRecords(list);
      setSelectedExerciseId((prev) => {
        if (prev && list.some((item) => item.exerciseId === prev)) {
          return prev;
        }
        return list[0]?.exerciseId ?? null;
      });
    } catch (err: unknown) {
      if (!isMountedRef.current || isCanceledError(err)) return;
      setRecordsError(
        getApiErrorMessage(err, 'Impossibile caricare i record personali.'),
      );
    } finally {
      if (isMountedRef.current) {
        setRecordsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!selectedExerciseId || !currentHistoryKey) return;
    const controller = new AbortController();

    apiClient
      .get(`/workout/logs/exercises/${selectedExerciseId}/history`, {
        params: { limit: 24, formula: effectiveFormula },
        signal: controller.signal,
      })
      .then((res) => {
        if (!isMountedRef.current || controller.signal.aborted) return;
        const payload = unwrapApiData<ExerciseHistoryPayload>(res.data);
        setHistoryState({
          requestKey: currentHistoryKey,
          data: payload,
          error: null,
        });
        setHoverIndex(null);
      })
      .catch((err: unknown) => {
        if (!isMountedRef.current || controller.signal.aborted || isCanceledError(err)) {
          return;
        }
        setHistoryState({
          requestKey: currentHistoryKey,
          data: null,
          error: getApiErrorMessage(
            err,
            'Impossibile caricare la progressione dell’esercizio.',
          ),
        });
      });

    return () => controller.abort();
  }, [selectedExerciseId, effectiveFormula, currentHistoryKey]);

  const visibleRecords = useMemo(() => {
    if (showAllExercises || records.length <= 6) return records;
    return records.slice(0, 6);
  }, [records, showAllExercises]);

  const selectedRecord = useMemo(
    () => records.find((r) => r.exerciseId === selectedExerciseId) ?? null,
    [records, selectedExerciseId],
  );

  const isHistoryLoading =
    Boolean(currentHistoryKey) && historyState?.requestKey !== currentHistoryKey;
  const activeHistoryData =
    currentHistoryKey && historyState?.requestKey === currentHistoryKey
      ? historyState.data
      : null;
  const activeHistoryError =
    currentHistoryKey && historyState?.requestKey === currentHistoryKey
      ? historyState.error
      : null;

  const progression = activeHistoryData?.progression ?? null;
  const points = useMemo(() => progression?.points ?? [], [progression?.points]);
  const hasChartData = points.length >= 2;
  const singlePoint = points.length === 1 ? points[0] : null;

  const svgWidth = 700;
  const svgHeight = 210;
  const paddingX = 34;
  const paddingY = 26;

  const chartGeometry = useMemo(() => {
    if (!hasChartData) {
      return {
        minY: 0,
        maxY: 100,
        coords: [] as Array<{
          x: number;
          y: number;
          val: number;
          point: ExerciseProgressionPoint;
          isPr: boolean;
        }>,
        polylinePoints: '',
        polygonPoints: '',
      };
    }

    const values = points.map((p) => getPointMetricValue(p, selectedMetric));
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const span = rawMax - rawMin;
    const buffer = span === 0 ? Math.max(2, rawMax * 0.08) : span * 0.16;
    const minY = Math.max(0, Math.floor((rawMin - buffer) * 10) / 10);
    const maxY = Math.ceil((rawMax + buffer) * 10) / 10;
    const rangeY = maxY - minY || 1;
    const baselineY = svgHeight - paddingY;

    const coords = points.map((point, idx) => {
      const val = getPointMetricValue(point, selectedMetric);
      const x =
        paddingX +
        (idx / Math.max(1, points.length - 1)) * (svgWidth - paddingX * 2);
      const y =
        svgHeight -
        paddingY -
        ((val - minY) / rangeY) * (svgHeight - paddingY * 2);
      return {
        x,
        y,
        val,
        point,
        isPr: isPointPrForMetric(point, selectedMetric),
      };
    });

    const polylinePoints = coords
      .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const polygonPoints =
      coords.length >= 2
        ? `${coords[0].x.toFixed(1)},${baselineY} ${polylinePoints} ${coords[coords.length - 1].x.toFixed(1)},${baselineY}`
        : '';

    return {
      minY,
      maxY,
      coords,
      polylinePoints,
      polygonPoints,
    };
  }, [hasChartData, points, selectedMetric]);

  const activeCoord =
    hoverIndex !== null && chartGeometry.coords[hoverIndex]
      ? chartGeometry.coords[hoverIndex]
      : chartGeometry.coords[chartGeometry.coords.length - 1] ?? null;

  const recentSessionsDesc = useMemo(
    () => [...points].reverse().slice(0, 8),
    [points],
  );

  const trendDeltaPct = progression?.trendDelta1RmPct ?? null;

  return (
    <section
      aria-label="Progressione esercizi e record personali"
      className="bg-surface-container-low border border-outline-variant p-5 sm:p-6 rounded-2xl shadow-sm space-y-5"
    >
      {/* Panel Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-semibold text-on-surface flex items-center gap-2">
            <Trophy className="w-5 h-5 text-primary shrink-0" />
            <span>Record Personali & Progressione</span>
          </h2>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Massimali stimati, record storici e andamento dei carichi per esercizio
          </p>
        </div>

        {records.length > 6 && (
          <button
            type="button"
            onClick={() => setShowAllExercises((prev) => !prev)}
            className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-xs font-semibold text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            {showAllExercises
              ? 'Mostra principali'
              : `Vedi tutti (${records.length})`}
          </button>
        )}
      </div>

      {/* Records List State */}
      {recordsLoading ? (
        <div className="p-6 rounded-xl bg-surface-container border border-outline-variant text-xs text-on-surface-variant text-center animate-pulse">
          Caricamento record personali...
        </div>
      ) : recordsError ? (
        <div className="p-4 rounded-xl bg-error-container/70 border border-error/30 text-on-error-container text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-error shrink-0" />
            <span>{recordsError}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleRetryRecords()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant text-on-surface font-semibold hover:bg-surface-container transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Riprova</span>
          </button>
        </div>
      ) : records.length === 0 ? (
        <div className="p-7 rounded-xl bg-surface-container border border-dashed border-outline-variant text-center flex flex-col items-center gap-2.5">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
            <Dumbbell className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-on-surface">
            Nessun record personale registrato finora
          </h3>
          <p className="text-xs text-on-surface-variant max-w-md leading-relaxed">
            Completa almeno una sessione di allenamento live per sbloccare i tuoi Record Personali (PR) e osservare con calma la curva di progressione.
          </p>
          <Link
            href="/workouts/live"
            className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors shadow-sm"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Avvia la prima sessione</span>
          </Link>
        </div>
      ) : (
        <>
          {/* PR Exercise Selector Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleRecords.map((rec) => {
              const isSelected = rec.exerciseId === selectedExerciseId;
              const categoryLabel = formatCategoryIt(rec.category);
              const equipmentLabel = formatEquipmentIt(rec.equipment);

              return (
                <button
                  key={rec.exerciseId}
                  type="button"
                  onClick={() => {
                    setSelectedExerciseId(rec.exerciseId);
                    setHoverIndex(null);
                  }}
                  aria-pressed={isSelected}
                  className={`text-left p-4 rounded-xl border transition-colors flex flex-col gap-3 cursor-pointer ${
                    isSelected
                      ? 'bg-primary/5 border-primary/60 shadow-sm'
                      : 'bg-surface-container border-outline-variant hover:border-primary/40 hover:bg-surface-container-high/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-on-surface truncate">
                        {rec.exerciseName}
                      </h3>
                      {(categoryLabel || equipmentLabel) && (
                        <p className="text-[11px] text-on-surface-variant mt-0.5 truncate">
                          {[categoryLabel, equipmentLabel]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container-low border border-outline-variant text-on-surface-variant tabular-nums shrink-0">
                      {rec.totalSessions}{' '}
                      {rec.totalSessions === 1 ? 'seduta' : 'sedute'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-outline-variant/60 tabular-nums">
                    <div>
                      <span className="text-[10px] text-on-surface-variant block">
                        Carico Max
                      </span>
                      <span className="text-xs font-bold text-on-surface">
                        {formatKg(rec.personalRecords.bestWeightKg)} kg
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-on-surface-variant block">
                        1RM Stimato
                      </span>
                      <span className="text-xs font-bold text-primary">
                        {formatKg(rec.personalRecords.best1RmKg)} kg
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-on-surface-variant block">
                        Volume Max
                      </span>
                      <span className="text-xs font-bold text-on-surface">
                        {Math.round(
                          rec.personalRecords.bestSessionVolumeKg,
                        ).toLocaleString('it-IT')}{' '}
                        kg
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Exercise Progression Chart & Details */}
          {selectedRecord && (
            <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-4 sm:p-5 space-y-4">
              {/* Chart Header Controls */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="font-display text-base sm:text-lg font-semibold text-on-surface">
                    {progression?.exerciseName || selectedRecord.exerciseName}
                  </h3>

                  {trendDeltaPct !== null && (
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums ${
                        trendDeltaPct > 0
                          ? 'bg-primary/10 text-primary border-primary/25'
                          : trendDeltaPct < 0
                            ? 'bg-tertiary-container text-on-tertiary-container border-tertiary/30'
                            : 'bg-surface-container-low text-on-surface-variant border-outline-variant'
                      }`}
                    >
                      {trendDeltaPct > 0 ? (
                        <TrendingUp className="w-3.5 h-3.5" />
                      ) : trendDeltaPct < 0 ? (
                        <TrendingDown className="w-3.5 h-3.5" />
                      ) : (
                        <Minus className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {trendDeltaPct > 0 ? '+' : ''}
                        {trendDeltaPct.toFixed(1)}% 1RM
                      </span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Metric Switcher */}
                  <div className="flex bg-surface-container-low border border-outline-variant p-1 rounded-xl">
                    {METRIC_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setSelectedMetric(opt.value);
                          setHoverIndex(null);
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          selectedMetric === opt.value
                            ? 'bg-surface-container text-primary shadow-sm font-semibold'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Formula Selector (Advanced Only) */}
                  {isAdvanced && (
                    <div
                      aria-label="Formula 1RM"
                      className="flex bg-surface-container-low border border-outline-variant p-1 rounded-xl"
                    >
                      {FORMULA_OPTIONS.map((formulaOpt) => (
                        <button
                          key={formulaOpt.value}
                          type="button"
                          onClick={() => {
                            setSelectedFormula(formulaOpt.value);
                            setHoverIndex(null);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            selectedFormula === formulaOpt.value
                              ? 'bg-surface-container text-on-surface shadow-sm font-semibold'
                              : 'text-on-surface-variant hover:text-on-surface'
                          }`}
                        >
                          {formulaOpt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Chart Content */}
              {isHistoryLoading ? (
                <div className="py-12 text-center text-xs text-on-surface-variant animate-pulse">
                  Caricamento andamento esercizio...
                </div>
              ) : activeHistoryError ? (
                <div className="p-4 rounded-xl bg-error-container/70 border border-error/30 text-on-error-container text-xs flex flex-wrap items-center justify-between gap-2">
                  <span>{activeHistoryError}</span>
                  <button
                    type="button"
                    onClick={() => setHistoryRetryNonce((n) => n + 1)}
                    className="px-3 py-1 rounded-lg bg-surface-container-low border border-outline-variant text-on-surface font-semibold cursor-pointer"
                  >
                    Riprova
                  </button>
                </div>
              ) : points.length === 0 ? (
                <div className="py-10 text-center text-xs text-on-surface-variant">
                  Nessuna serie allenante registrata per questo esercizio.
                </div>
              ) : singlePoint ? (
                <div className="p-6 rounded-xl bg-surface-container-low border border-dashed border-outline-variant text-center space-y-2">
                  <div className="text-xl font-bold text-primary tabular-nums">
                    {formatKg(getPointMetricValue(singlePoint, selectedMetric))} kg
                  </div>
                  <p className="text-xs font-semibold text-on-surface">
                    Prima sessione registrata il {formatFullDate(singlePoint.date)}
                  </p>
                  <p className="text-xs text-on-surface-variant">
                    Registra una seconda sessione per visualizzare il grafico di progressione nel tempo.
                  </p>
                </div>
              ) : (
                <>
                  {/* Legend */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-1 rounded-full bg-primary" />
                        <span>
                          {METRIC_OPTIONS.find((m) => m.value === selectedMetric)
                            ?.label || '1RM Stimato'}{' '}
                          (kg)
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px]">
                        <Star className="w-3.5 h-3.5 text-tertiary fill-tertiary" />
                        <span>Sessione con PR</span>
                      </span>
                    </div>
                    <span className="text-xs text-outline tabular-nums">
                      {points.length} sessioni analizzate
                    </span>
                  </div>

                  {/* Chart Surface */}
                  <div className="rounded-xl bg-surface-container-low border border-outline-variant/80 p-4 flex flex-col gap-3">
                    {/* Inspection Pill */}
                    {activeCoord && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-outline-variant/60">
                        <div className="text-xs">
                          <span className="font-semibold text-on-surface">
                            {formatFullDate(activeCoord.point.date)}
                          </span>
                          <span className="text-on-surface-variant ml-2">
                            {activeCoord.point.dayNameSnapshot} ·{' '}
                            {activeCoord.point.workingSetsCount} serie ·{' '}
                            {activeCoord.point.totalWorkingReps} rip.
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          {(activeCoord.point.isPr1Rm ||
                            activeCoord.point.isPrWeight ||
                            activeCoord.point.isPrVolume) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-tertiary-container text-on-tertiary-container border border-tertiary/30">
                              <Star className="w-3 h-3 fill-current" />
                              <span>PR</span>
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-container border border-outline-variant text-xs font-bold text-primary tabular-nums">
                            {formatKg(activeCoord.val)} kg
                          </span>
                        </div>
                      </div>
                    )}

                    {/* SVG + Interactive Dots */}
                    <div className="relative w-full h-52 flex items-stretch">
                      {/* Y-Axis Labels */}
                      <div className="flex flex-col justify-between py-4 pr-3 text-right shrink-0 pointer-events-none select-none tabular-nums">
                        <span className="text-[11px] text-outline">
                          {formatKg(chartGeometry.maxY)} kg
                        </span>
                        <span className="text-[11px] text-outline">
                          {formatKg(
                            (chartGeometry.maxY + chartGeometry.minY) / 2,
                          )}{' '}
                          kg
                        </span>
                        <span className="text-[11px] text-outline">
                          {formatKg(chartGeometry.minY)} kg
                        </span>
                      </div>

                      {/* Responsive Chart Area */}
                      <div className="relative flex-1 min-w-0 h-full">
                        <svg
                          className="w-full h-full overflow-visible"
                          preserveAspectRatio="none"
                          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                          aria-label={`Andamento ${selectedRecord.exerciseName}`}
                        >
                          <defs>
                            <linearGradient
                              id={gradientId}
                              x1="0"
                              x2="0"
                              y1="0"
                              y2="1"
                            >
                              <stop
                                offset="0%"
                                stopColor="rgb(var(--hk-primary))"
                                stopOpacity={0.24}
                              />
                              <stop
                                offset="100%"
                                stopColor="rgb(var(--hk-primary))"
                                stopOpacity={0}
                              />
                            </linearGradient>
                          </defs>

                          {/* Horizontal Grid */}
                          {[paddingY, svgHeight / 2, svgHeight - paddingY].map(
                            (yPos, idx) => (
                              <line
                                key={idx}
                                x1={paddingX}
                                x2={svgWidth - paddingX}
                                y1={yPos}
                                y2={yPos}
                                stroke="rgb(var(--hk-border))"
                                strokeDasharray="4,4"
                                strokeWidth="1"
                                vectorEffect="non-scaling-stroke"
                                opacity={0.85}
                              />
                            ),
                          )}

                          {/* Shaded Area */}
                          {chartGeometry.polygonPoints && (
                            <polygon
                              fill={`url(#${gradientId})`}
                              points={chartGeometry.polygonPoints}
                            />
                          )}

                          {/* Active Vertical Crosshair */}
                          {activeCoord && (
                            <line
                              x1={activeCoord.x}
                              x2={activeCoord.x}
                              y1={paddingY}
                              y2={svgHeight - paddingY}
                              stroke="rgb(var(--hk-primary))"
                              strokeDasharray="3,3"
                              strokeWidth="1.2"
                              vectorEffect="non-scaling-stroke"
                              opacity={0.45}
                            />
                          )}

                          {/* Line */}
                          <polyline
                            fill="none"
                            stroke="rgb(var(--hk-primary))"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                            points={chartGeometry.polylinePoints}
                          />
                        </svg>

                        {/* Interactive Point Markers & PR Stars */}
                        <div className="absolute inset-0">
                          {chartGeometry.coords.map((coord, idx) => {
                            const isActive =
                              hoverIndex === idx ||
                              (hoverIndex === null &&
                                idx === chartGeometry.coords.length - 1);
                            const leftPct = (coord.x / svgWidth) * 100;
                            const topPct = (coord.y / svgHeight) * 100;

                            return (
                              <React.Fragment key={coord.point.logId || idx}>
                                {coord.isPr && (
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      left: `${leftPct}%`,
                                      top: `calc(${topPct}% - 15px)`,
                                    }}
                                    className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none z-20"
                                  >
                                    <Star className="w-3.5 h-3.5 text-tertiary fill-tertiary drop-shadow-sm" />
                                  </span>
                                )}
                                <button
                                  type="button"
                                  aria-label={`${formatShortDate(coord.point.date)}: ${formatKg(coord.val)} kg${coord.isPr ? ' (Record Personale)' : ''}`}
                                  onMouseEnter={() => setHoverIndex(idx)}
                                  onMouseLeave={() => setHoverIndex(null)}
                                  onFocus={() => setHoverIndex(idx)}
                                  onBlur={() => setHoverIndex(null)}
                                  onClick={() => setHoverIndex(idx)}
                                  style={{
                                    left: `${leftPct}%`,
                                    top: `${topPct}%`,
                                  }}
                                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-150 cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                                    isActive
                                      ? 'w-3.5 h-3.5 border-2 bg-primary border-surface-container-low shadow-sm z-20'
                                      : 'w-2.5 h-2.5 border-2 bg-surface-container-low border-primary hover:scale-125 z-10'
                                  }`}
                                />
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* X-Axis Dates */}
                    <div className="flex justify-between items-center pl-12 pr-3 pt-1 text-[11px] text-on-surface-variant tabular-nums">
                      <span>{formatShortDate(points[0].date)}</span>
                      {points.length > 2 && (
                        <span>
                          {formatShortDate(
                            points[Math.floor(points.length / 2)].date,
                          )}
                        </span>
                      )}
                      <span className="text-primary font-semibold">
                        {formatShortDate(points[points.length - 1].date)}
                      </span>
                    </div>
                  </div>
                </>
              )}

              {/* Compact Recent Sessions Breakdown Table (Advanced Only) */}
              {isAdvanced && recentSessionsDesc.length > 0 && !isHistoryLoading && (
                <div className="rounded-xl bg-surface-container-low border border-outline-variant/80 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-outline-variant/60 flex items-center justify-between text-xs">
                    <span className="font-semibold text-on-surface">
                      Ultime sessioni ({selectedFormula})
                    </span>
                    <span className="text-[11px] text-on-surface-variant">
                      Dettaglio serie allenanti
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-outline-variant/60 text-[11px] text-on-surface-variant uppercase font-semibold">
                          <th className="py-2 px-3">Data</th>
                          <th className="py-2 px-3">Sessione</th>
                          <th className="py-2 px-3 text-right">Serie / Rip.</th>
                          <th className="py-2 px-3 text-right">Carico Max</th>
                          <th className="py-2 px-3 text-right">1RM Stimato</th>
                          <th className="py-2 px-3 text-right">Volume</th>
                          <th className="py-2 px-3 text-center">PR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant/50 tabular-nums">
                        {recentSessionsDesc.map((pt) => {
                          const prLabels: string[] = [];
                          if (pt.isPrWeight) prLabels.push('Kg');
                          if (pt.isPr1Rm) prLabels.push('1RM');
                          if (pt.isPrVolume) prLabels.push('Vol');

                          return (
                            <tr
                              key={pt.logId}
                              className="hover:bg-surface-container/60 transition-colors"
                            >
                              <td className="py-2 px-3 text-on-surface-variant whitespace-nowrap">
                                {formatShortDate(pt.date)}
                              </td>
                              <td className="py-2 px-3 font-medium text-on-surface truncate max-w-[160px]">
                                {pt.dayNameSnapshot}
                              </td>
                              <td className="py-2 px-3 text-right text-on-surface-variant">
                                {pt.workingSetsCount} × {pt.totalWorkingReps}
                              </td>
                              <td className="py-2 px-3 text-right font-semibold text-on-surface">
                                {formatKg(pt.maxWeightKg)} kg
                              </td>
                              <td className="py-2 px-3 text-right font-semibold text-primary">
                                {formatKg(pt.estimated1RmKg)} kg
                              </td>
                              <td className="py-2 px-3 text-right text-on-surface-variant">
                                {Math.round(pt.totalVolumeKg).toLocaleString(
                                  'it-IT',
                                )}{' '}
                                kg
                              </td>
                              <td className="py-2 px-3 text-center">
                                {prLabels.length > 0 ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-tertiary-container text-on-tertiary-container border border-tertiary/30">
                                    <Star className="w-2.5 h-2.5 fill-current" />
                                    {prLabels.join(' · ')}
                                  </span>
                                ) : (
                                  <span className="text-outline">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
