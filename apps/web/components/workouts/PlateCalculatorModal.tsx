'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Disc3,
  Flame,
  Loader2,
  Minus,
  Plus,
  Save,
  X,
} from 'lucide-react';
import {
  calculateBarbellPlates,
  generateWarmupRamp,
  normalizeGymPlatePreferences,
  STANDARD_METRIC_PLATES_KG,
  type GymPlatePreferences,
  type PlateColorToken,
  type WarmupRampStep,
} from '@harukaizen/shared';
import { getApiErrorMessage } from '../../lib/api';
import { useExperienceMode } from '../../lib/experience-mode-context';

export interface PlateCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTargetWeightKg?: number;
  initialReps?: number;
  preferences: GymPlatePreferences;
  onSavePreferences?: (nextPrefs: GymPlatePreferences) => Promise<void> | void;
  onInsertWarmupSets?: (steps: WarmupRampStep[]) => void;
  exerciseName?: string;
}

const BARBELL_PRESETS_KG = [20, 15, 10] as const;

interface PlateVisualSpec {
  fill: string;
  stroke: string;
  textFill: string;
  dotClass: string;
  badgeClass: string;
  height: number;
  width: number;
}

function getPlateVisualSpec(
  weightKg: number,
  color: PlateColorToken,
): PlateVisualSpec {
  if (weightKg === 25 || color === 'red') {
    return {
      fill: '#E11D48',
      stroke: '#9F1239',
      textFill: '#FFFFFF',
      dotClass: 'bg-rose-600',
      badgeClass:
        'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
      height: 92,
      width: 18,
    };
  }
  if (weightKg === 20 || color === 'blue') {
    return {
      fill: '#2563EB',
      stroke: '#1E40AF',
      textFill: '#FFFFFF',
      dotClass: 'bg-blue-600',
      badgeClass:
        'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30',
      height: 92,
      width: 16,
    };
  }
  if (weightKg === 15 || color === 'yellow') {
    return {
      fill: '#D97706',
      stroke: '#92400E',
      textFill: '#FFFFFF',
      dotClass: 'bg-amber-500',
      badgeClass:
        'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
      height: 80,
      width: 14,
    };
  }
  if (weightKg === 10 || color === 'green') {
    return {
      fill: '#059669',
      stroke: '#065F46',
      textFill: '#FFFFFF',
      dotClass: 'bg-emerald-600',
      badgeClass:
        'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      height: 70,
      width: 13,
    };
  }
  if (weightKg === 5 || color === 'white') {
    return {
      fill: '#F1F5F9',
      stroke: '#64748B',
      textFill: '#1E293B',
      dotClass: 'bg-slate-200 border border-slate-500',
      badgeClass:
        'bg-slate-500/10 text-slate-700 dark:text-slate-200 border-slate-400/40',
      height: 54,
      width: 11,
    };
  }
  if (weightKg === 2.5 || color === 'charcoal') {
    return {
      fill: '#52525B',
      stroke: '#27272A',
      textFill: '#FAFAFA',
      dotClass: 'bg-zinc-600',
      badgeClass:
        'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border-zinc-500/35',
      height: 44,
      width: 10,
    };
  }
  if (weightKg === 1.25 || color === 'silver') {
    return {
      fill: '#9CA3AF',
      stroke: '#4B5563',
      textFill: '#111827',
      dotClass: 'bg-gray-400',
      badgeClass:
        'bg-gray-500/15 text-gray-700 dark:text-gray-300 border-gray-400/40',
      height: 34,
      width: 8,
    };
  }
  return {
    fill: '#64748B',
    stroke: '#334155',
    textFill: '#FFFFFF',
    dotClass: 'bg-slate-500',
    badgeClass:
      'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/30',
    height: 48,
    width: 10,
  };
}

function parseLocaleNumber(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return 0;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(1000, Math.round(parsed * 100) / 100);
}

function arePreferencesEqual(
  a: GymPlatePreferences,
  b: GymPlatePreferences,
): boolean {
  if (a.barbellWeightKg !== b.barbellWeightKg) return false;
  if (a.availablePlatesKg.length !== b.availablePlatesKg.length) return false;
  return a.availablePlatesKg.every(
    (val, idx) => val === b.availablePlatesKg[idx],
  );
}

function PlateCalculatorDialog({
  onClose,
  initialTargetWeightKg,
  initialReps,
  preferences,
  onSavePreferences,
  onInsertWarmupSets,
  exerciseName,
}: Omit<PlateCalculatorModalProps, 'isOpen'>) {
  const { isAdvanced } = useExperienceMode();
  const normalizedInitialPrefs = useMemo(
    () => normalizeGymPlatePreferences(preferences),
    [preferences],
  );

  const defaultWeight =
    typeof initialTargetWeightKg === 'number' &&
    Number.isFinite(initialTargetWeightKg) &&
    initialTargetWeightKg > 0
      ? Math.round(initialTargetWeightKg * 100) / 100
      : normalizedInitialPrefs.barbellWeightKg;
  const defaultReps =
    typeof initialReps === 'number' &&
    Number.isFinite(initialReps) &&
    initialReps >= 1
      ? Math.min(30, Math.round(initialReps))
      : 8;

  const [activeTab, setActiveTab] = useState<'PLATES' | 'WARMUP'>('PLATES');
  const [targetWeightInput, setTargetWeightInput] = useState<string>(
    String(defaultWeight),
  );
  const [workingRepsInput, setWorkingRepsInput] = useState<string>(
    String(defaultReps),
  );
  const [draftPrefs, setDraftPrefs] = useState<GymPlatePreferences>(
    normalizedInitialPrefs,
  );
  const [isSavingPrefs, setIsSavingPrefs] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSavingPrefs) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSavingPrefs, onClose]);

  const parsedTargetWeight = useMemo(
    () => parseLocaleNumber(targetWeightInput),
    [targetWeightInput],
  );

  const parsedWorkingReps = useMemo(() => {
    const parsed = parseInt(workingRepsInput, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return 8;
    return Math.min(30, parsed);
  }, [workingRepsInput]);

  const plateCalculation = useMemo(
    () => calculateBarbellPlates(parsedTargetWeight, draftPrefs),
    [parsedTargetWeight, draftPrefs],
  );

  const warmupSteps = useMemo(() => {
    const workingWeight =
      parsedTargetWeight > 0
        ? parsedTargetWeight
        : draftPrefs.barbellWeightKg;
    return generateWarmupRamp(workingWeight, parsedWorkingReps, draftPrefs);
  }, [parsedTargetWeight, parsedWorkingReps, draftPrefs]);

  const prefsChanged = useMemo(
    () => !arePreferencesEqual(draftPrefs, normalizedInitialPrefs),
    [draftPrefs, normalizedInitialPrefs],
  );

  const barbellOptions = useMemo(() => {
    const base = [...BARBELL_PRESETS_KG] as number[];
    if (!base.includes(draftPrefs.barbellWeightKg)) {
      base.push(draftPrefs.barbellWeightKg);
      base.sort((a, b) => b - a);
    }
    return base;
  }, [draftPrefs.barbellWeightKg]);

  const expandedSvgPlates = useMemo(() => {
    const list: Array<{
      key: string;
      weightKg: number;
      spec: PlateVisualSpec;
    }> = [];
    for (const allocation of plateCalculation.platesPerSide) {
      const spec = getPlateVisualSpec(allocation.weightKg, allocation.color);
      for (let i = 0; i < allocation.count; i += 1) {
        list.push({
          key: `${allocation.weightKg}-${i}`,
          weightKg: allocation.weightKg,
          spec,
        });
      }
    }
    return list;
  }, [plateCalculation.platesPerSide]);

  const svgLayout = useMemo(() => {
    const maxSleeveWidth = 144;
    const gap = 2.5;
    const rawTotal = expandedSvgPlates.reduce(
      (sum, item, idx) => sum + item.spec.width + (idx > 0 ? gap : 0),
      0,
    );
    const scale = rawTotal > maxSleeveWidth ? maxSleeveWidth / rawTotal : 1;

    const leftStart = 186;
    const rightStart = 454;
    let leftCursor = leftStart;
    let rightCursor = rightStart;

    return expandedSvgPlates.map((item) => {
      const w = Math.max(4, item.spec.width * scale);
      const h = item.spec.height;
      const y = 74 - h / 2;
      const leftX = leftCursor - w;
      const rightX = rightCursor;
      leftCursor = leftX - gap * scale;
      rightCursor = rightX + w + gap * scale;
      return {
        ...item,
        w,
        h,
        y,
        leftX,
        rightX,
      };
    });
  }, [expandedSvgPlates]);

  const handleAdjustWeight = (deltaKg: number) => {
    const next = Math.max(0, Math.round((parsedTargetWeight + deltaKg) * 100) / 100);
    setTargetWeightInput(String(next));
  };

  const handleSelectBarbell = (barbellKg: number) => {
    setSaveSuccess(false);
    setSaveError(null);
    setDraftPrefs((prev) => ({
      ...prev,
      barbellWeightKg: barbellKg,
    }));
  };

  const handleTogglePlate = (plateKg: number) => {
    setSaveSuccess(false);
    setSaveError(null);
    setDraftPrefs((prev) => {
      const exists = prev.availablePlatesKg.includes(plateKg);
      if (exists) {
        if (prev.availablePlatesKg.length <= 1) {
          return prev;
        }
        return {
          ...prev,
          availablePlatesKg: prev.availablePlatesKg.filter((p) => p !== plateKg),
        };
      }
      return {
        ...prev,
        availablePlatesKg: [...prev.availablePlatesKg, plateKg].sort(
          (a, b) => b - a,
        ),
      };
    });
  };

  const handleSavePrefs = async () => {
    if (!onSavePreferences || isSavingPrefs) return;
    setIsSavingPrefs(true);
    setSaveError(null);
    setSaveSuccess(false);
    try {
      const clean = normalizeGymPlatePreferences(draftPrefs);
      await onSavePreferences(clean);
      if (!isMountedRef.current) return;
      setSaveSuccess(true);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) setSaveSuccess(false);
      }, 2800);
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      setSaveError(
        getApiErrorMessage(err, 'Impossibile salvare le preferenze del rack.'),
      );
    } finally {
      if (isMountedRef.current) {
        setIsSavingPrefs(false);
      }
    }
  };

  const handleInsertWarmup = () => {
    if (!onInsertWarmupSets || warmupSteps.length === 0) return;
    onInsertWarmupSets(warmupSteps);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={() => {
        if (!isSavingPrefs) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plate-calculator-title"
        className="relative w-full max-w-2xl bg-surface-container border border-outline-variant text-on-surface rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-outline-variant bg-surface-container-low">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
              <Disc3 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="plate-calculator-title"
                className="font-display text-base sm:text-lg font-semibold text-on-surface truncate"
              >
                {exerciseName
                  ? `Dischi & Warm-up · ${exerciseName}`
                  : 'Calcolatore Dischi & Warm-up'}
              </h2>
              <p className="text-xs text-on-surface-variant">
                Bilanciere simmetrico e rampa di avvicinamento progressiva
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSavingPrefs}
            aria-label="Chiudi"
            className="p-1.5 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Calm Tab Switcher */}
        <div className="px-5 sm:px-6 pt-3 pb-2 bg-surface-container-low border-b border-outline-variant">
          <div className="inline-flex bg-surface-container border border-outline-variant p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('PLATES')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'PLATES'
                  ? 'bg-surface-container-low text-primary shadow-sm border border-outline-variant/60'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5" />
              <span>Calcolatore Dischi</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('WARMUP')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'WARMUP'
                  ? 'bg-surface-container-low text-primary shadow-sm border border-outline-variant/60'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Rampa Riscaldamento</span>
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {activeTab === 'PLATES' ? (
            <>
              {/* Target Weight & Barbell Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="plate-target-weight"
                    className="text-xs font-semibold text-on-surface-variant block"
                  >
                    Carico target totale (kg)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAdjustWeight(-2.5)}
                      aria-label="Riduci di 2.5 kg"
                      className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      id="plate-target-weight"
                      type="number"
                      step="0.5"
                      min="0"
                      max="1000"
                      value={targetWeightInput}
                      onChange={(e) => setTargetWeightInput(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant text-sm font-semibold text-on-surface text-center tabular-nums focus:outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => handleAdjustWeight(2.5)}
                      aria-label="Aumenta di 2.5 kg"
                      className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-on-surface-variant block">
                    Peso bilanciere
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {barbellOptions.map((kg) => {
                      const active = draftPrefs.barbellWeightKg === kg;
                      return (
                        <button
                          key={kg}
                          type="button"
                          onClick={() => handleSelectBarbell(kg)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors tabular-nums cursor-pointer ${
                            active
                              ? 'bg-primary text-on-primary border-primary shadow-sm'
                              : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                          }`}
                        >
                          {kg} kg
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Visual SVG Symmetric Barbell */}
              <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-on-surface">
                    Configurazione simmetrica
                  </span>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="px-2.5 py-0.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant">
                      {plateCalculation.achievedPerSideKg} kg / lato
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-primary/10 border border-primary/25 text-primary font-semibold">
                      Totale: {plateCalculation.achievedWeightKg} kg
                    </span>
                  </div>
                </div>

                <div className="w-full overflow-hidden rounded-xl bg-surface-container border border-outline-variant/70 px-2 py-3">
                  <svg
                    viewBox="0 0 640 148"
                    className="w-full h-32 sm:h-36"
                    role="img"
                    aria-label={`Bilanciere caricato a ${plateCalculation.achievedWeightKg} kg: ${plateCalculation.summaryText}`}
                  >
                    {/* Left & Right Sleeves */}
                    <rect
                      x="24"
                      y="67"
                      width="164"
                      height="14"
                      rx="3"
                      fill="rgb(var(--hk-dim))"
                      opacity="0.55"
                    />
                    <rect
                      x="452"
                      y="67"
                      width="164"
                      height="14"
                      rx="3"
                      fill="rgb(var(--hk-dim))"
                      opacity="0.55"
                    />

                    {/* Central Shaft */}
                    <rect
                      x="196"
                      y="69"
                      width="248"
                      height="10"
                      fill="rgb(var(--hk-dim))"
                      opacity="0.75"
                    />

                    {/* Inner Collars */}
                    <rect
                      x="186"
                      y="60"
                      width="10"
                      height="28"
                      rx="2"
                      fill="rgb(var(--hk-muted))"
                    />
                    <rect
                      x="444"
                      y="60"
                      width="10"
                      height="28"
                      rx="2"
                      fill="rgb(var(--hk-muted))"
                    />

                    {/* Center Barbell Weight Pill */}
                    <text
                      x="320"
                      y="54"
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      fill="rgb(var(--hk-muted))"
                    >
                      Bilanciere {plateCalculation.barbellWeightKg} kg
                    </text>

                    {/* Symmetric Plates */}
                    {svgLayout.map((plate) => (
                      <g key={plate.key}>
                        <rect
                          x={plate.leftX}
                          y={plate.y}
                          width={plate.w}
                          height={plate.h}
                          rx="2.5"
                          fill={plate.spec.fill}
                          stroke={plate.spec.stroke}
                          strokeWidth="1.2"
                        >
                          <title>{plate.weightKg} kg</title>
                        </rect>
                        <rect
                          x={plate.rightX}
                          y={plate.y}
                          width={plate.w}
                          height={plate.h}
                          rx="2.5"
                          fill={plate.spec.fill}
                          stroke={plate.spec.stroke}
                          strokeWidth="1.2"
                        >
                          <title>{plate.weightKg} kg</title>
                        </rect>
                        {plate.w >= 12 && plate.h >= 60 && (
                          <>
                            <text
                              x={plate.leftX + plate.w / 2}
                              y={77}
                              textAnchor="middle"
                              fontSize="8.5"
                              fontWeight="700"
                              fill={plate.spec.textFill}
                            >
                              {plate.weightKg}
                            </text>
                            <text
                              x={plate.rightX + plate.w / 2}
                              y={77}
                              textAnchor="middle"
                              fontSize="8.5"
                              fontWeight="700"
                              fill={plate.spec.textFill}
                            >
                              {plate.weightKg}
                            </text>
                          </>
                        )}
                      </g>
                    ))}
                  </svg>
                </div>

                {/* Per-Side Chips Summary */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-xs font-medium text-on-surface-variant">
                    {plateCalculation.summaryText}
                  </span>
                  {plateCalculation.platesPerSide.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {plateCalculation.platesPerSide.map((p) => {
                        const spec = getPlateVisualSpec(p.weightKg, p.color);
                        return (
                          <span
                            key={p.weightKg}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold tabular-nums ${spec.badgeClass}`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${spec.dotClass}`}
                            />
                            <span>
                              {p.count > 1
                                ? `${p.count}×${p.weightKg} kg`
                                : `${p.weightKg} kg`}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Remainder / Below Barbell Notices */}
                {plateCalculation.status === 'APPROXIMATE' && (
                  <div className="p-3 rounded-xl bg-tertiary-container border border-tertiary/30 text-on-tertiary-container text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        Carico approssimato con i dischi disponibili
                      </p>
                      <p className="tabular-nums opacity-90">
                        Target richiesto: {plateCalculation.targetWeightKg} kg •
                        Raggiunto: {plateCalculation.achievedWeightKg} kg (scarto
                        residuo: {plateCalculation.remainderKg > 0 ? '+' : ''}
                        {plateCalculation.remainderKg} kg).
                      </p>
                    </div>
                  </div>
                )}

                {plateCalculation.status === 'BELOW_BARBELL' && (
                  <div className="p-3 rounded-xl bg-surface-container border border-outline-variant text-on-surface-variant text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-primary" />
                    <p>
                      Il carico inserito ({plateCalculation.targetWeightKg} kg) è
                      inferiore al peso del bilanciere selezionato (
                      {plateCalculation.barbellWeightKg} kg).
                    </p>
                  </div>
                )}
              </div>

              {/* Available Plates Rack Configuration */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-on-surface-variant">
                    Dischi disponibili sul rack (kg)
                  </span>
                  <span className="text-[11px] text-outline">
                    Seleziona almeno un taglio disponibile
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {STANDARD_METRIC_PLATES_KG.map((plateKg) => {
                    const isEnabled =
                      draftPrefs.availablePlatesKg.includes(plateKg);
                    const spec = getPlateVisualSpec(plateKg, 'slate');
                    const isLastEnabled =
                      isEnabled && draftPrefs.availablePlatesKg.length <= 1;

                    return (
                      <button
                        key={plateKg}
                        type="button"
                        onClick={() => handleTogglePlate(plateKg)}
                        disabled={isLastEnabled}
                        aria-pressed={isEnabled}
                        title={
                          isLastEnabled
                            ? 'Almeno un disco deve restare attivo'
                            : undefined
                        }
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold tabular-nums transition-colors cursor-pointer disabled:cursor-not-allowed ${
                          isEnabled
                            ? 'bg-surface-container-low border-primary/50 text-on-surface shadow-sm'
                            : 'bg-surface-container border-outline-variant text-on-surface-variant opacity-55 hover:opacity-85'
                        }`}
                      >
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${spec.dotClass}`}
                        />
                        <span>{plateKg} kg</span>
                      </button>
                    );
                  })}
                </div>

                {onSavePreferences && (
                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                    {saveError ? (
                      <span className="text-xs text-error">{saveError}</span>
                    ) : saveSuccess ? (
                      <span className="text-xs text-primary font-medium flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        Preferenze rack salvate
                      </span>
                    ) : (
                      <span className="text-[11px] text-on-surface-variant">
                        {prefsChanged
                          ? 'Modifiche non salvate alle preferenze rack'
                          : 'Preferenze sincronizzate con il tuo profilo'}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleSavePrefs()}
                      disabled={isSavingPrefs}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-xs font-semibold text-on-surface transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isSavingPrefs ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5 text-primary" />
                      )}
                      <span>Salva preferenze rack</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* TAB 2: RAMPA RISCALDAMENTO */
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="warmup-working-weight"
                    className="text-xs font-semibold text-on-surface-variant block"
                  >
                    Carico serie allenante (kg)
                  </label>
                  <input
                    id="warmup-working-weight"
                    type="number"
                    step="0.5"
                    min="0"
                    max="1000"
                    value={targetWeightInput}
                    onChange={(e) => setTargetWeightInput(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant text-sm font-semibold text-on-surface tabular-nums focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="warmup-working-reps"
                    className="text-xs font-semibold text-on-surface-variant block"
                  >
                    Ripetizioni allenanti
                  </label>
                  <input
                    id="warmup-working-reps"
                    type="number"
                    step="1"
                    min="1"
                    max="30"
                    value={workingRepsInput}
                    onChange={(e) => setWorkingRepsInput(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant text-sm font-semibold text-on-surface tabular-nums focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs text-on-surface-variant">
                  <span className="font-semibold text-on-surface">
                    Progressione serie di riscaldamento
                  </span>
                  <span className="tabular-nums">
                    {warmupSteps.length}{' '}
                    {warmupSteps.length === 1 ? 'serie' : 'serie'}
                  </span>
                </div>

                <div className="space-y-2">
                  {warmupSteps.map((step) => (
                    <div
                      key={`${step.orderIndex}-${step.weightKg}`}
                      className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-tertiary-container text-on-tertiary-container border border-tertiary/25 text-xs font-bold flex items-center justify-center tabular-nums shrink-0">
                          W{step.orderIndex}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-on-surface">
                              {step.label}
                            </span>
                            {isAdvanced && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container border border-outline-variant text-on-surface-variant tabular-nums">
                                {step.percentOfWorking}% · Rec. {step.restSeconds}s
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-on-surface-variant mt-0.5">
                            {step.platesSummary}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <span className="text-sm font-bold text-primary">
                          {step.weightKg} kg
                        </span>
                        <span className="text-xs text-on-surface-variant ml-1.5">
                          × {step.reps} rip.
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isSavingPrefs}
            className="px-4 py-2 rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface bg-surface-container hover:bg-surface-container-high border border-outline-variant transition-colors cursor-pointer disabled:opacity-50"
          >
            Chiudi
          </button>

          {activeTab === 'WARMUP' && onInsertWarmupSets ? (
            <button
              type="button"
              onClick={handleInsertWarmup}
              disabled={warmupSteps.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-primary hover:bg-primary-container text-on-primary shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Inserisci serie riscaldamento</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab('WARMUP')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-secondary-container hover:bg-secondary/20 text-on-secondary-container border border-secondary/30 transition-colors cursor-pointer"
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Vedi Rampa Warm-up</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function PlateCalculatorModal({
  isOpen,
  ...rest
}: PlateCalculatorModalProps) {
  if (!isOpen) return null;

  return (
    <PlateCalculatorDialog
      key={rest.exerciseName ?? 'plate-dialog'}
      {...rest}
    />
  );
}
