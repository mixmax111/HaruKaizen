'use client';

import React, { useState, useEffect } from 'react';
import { X, Sliders, Check, Loader2, Dumbbell, RotateCcw, AlertTriangle } from 'lucide-react';
import {
  DEFAULT_TARGET_MODE_SETTINGS,
  HYDRATION_LIMITS,
  getMinSafeCaloricFloorKcal,
  normalizeTargetModeSettings,
  type TargetModeSettings,
} from '@harukaizen/shared';
import { apiClient, getApiErrorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useExperienceMode } from '../../lib/experience-mode-context';

interface NutritionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const WEEKDAYS: ReadonlyArray<{ iso: number; label: string }> = [
  { iso: 1, label: 'Lun' },
  { iso: 2, label: 'Mar' },
  { iso: 3, label: 'Mer' },
  { iso: 4, label: 'Gio' },
  { iso: 5, label: 'Ven' },
  { iso: 6, label: 'Sab' },
  { iso: 7, label: 'Dom' },
];

export function NutritionSettingsModal({
  isOpen,
  onClose,
  onSuccess,
}: NutritionSettingsModalProps) {
  const { user } = useAuth();
  const { isAdvanced } = useExperienceMode();
  const [targetMode, setTargetMode] = useState<'AUTO' | 'MANUAL'>('AUTO');
  const [goalType, setGoalType] = useState<'CUT' | 'MAINTENANCE' | 'BULK'>('MAINTENANCE');
  const [deficitPct, setDeficitPct] = useState<number>(15);
  const [surplusPct, setSurplusPct] = useState<number>(10);
  const [proteinPerKg, setProteinPerKg] = useState<number>(1.8);
  const [fatPct, setFatPct] = useState<number>(25);
  const [calorieBalanceMode, setCalorieBalanceMode] = useState<'SIMPLE' | 'ACTIVE'>('SIMPLE');
  const [burnedCalorieRecoveryPct, setBurnedCalorieRecoveryPct] = useState<number>(50);
  const [isPregnant, setIsPregnant] = useState<boolean>(false);
  const [isLactating, setIsLactating] = useState<boolean>(false);
  const [dailyWaterTargetMl, setDailyWaterTargetMl] = useState<string>('');
  const [targetModeSettings, setTargetModeSettings] = useState<TargetModeSettings>(
    DEFAULT_TARGET_MODE_SETTINGS,
  );
  const [adaptiveResetNotice, setAdaptiveResetNotice] = useState<boolean>(false);

  // Manual targets
  const [targetCalories, setTargetCalories] = useState<string>('');
  const [targetProteinG, setTargetProteinG] = useState<string>('');
  const [targetCarbsG, setTargetCarbsG] = useState<string>('');
  const [targetFatG, setTargetFatG] = useState<string>('');
  const [targetFiberG, setTargetFiberG] = useState<string>('');
  const [manualFloorConfirmed, setManualFloorConfirmed] = useState<boolean>(false);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const minSafeFloorKcal = getMinSafeCaloricFloorKcal(user?.sex);
  const parsedManualCalories = Number(targetCalories);
  const isManualBelowFloor =
    isAdvanced &&
    targetMode === 'MANUAL' &&
    targetCalories.trim().length > 0 &&
    Number.isFinite(parsedManualCalories) &&
    parsedManualCalories > 0 &&
    parsedManualCalories < minSafeFloorKcal;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setIsLoading(true);
        setError(null);
        setAdaptiveResetNotice(false);
        setManualFloorConfirmed(false);
      }
    });
    apiClient
      .get('/settings')
      .then((res) => {
        if (cancelled) return;
        const s = res.data?.data ?? res.data;
        if (s) {
          if (s.targetMode !== undefined && s.targetMode !== null) setTargetMode(s.targetMode);
          if (s.goalType !== undefined && s.goalType !== null) setGoalType(s.goalType);
          if (s.deficitPct !== undefined && s.deficitPct !== null) setDeficitPct(Number(s.deficitPct));
          if (s.surplusPct !== undefined && s.surplusPct !== null) setSurplusPct(Number(s.surplusPct));
          if (s.proteinPerKg !== undefined && s.proteinPerKg !== null) setProteinPerKg(Number(s.proteinPerKg));
          if (s.fatPct !== undefined && s.fatPct !== null) setFatPct(Number(s.fatPct));
          if (s.calorieBalanceMode !== undefined && s.calorieBalanceMode !== null) setCalorieBalanceMode(s.calorieBalanceMode);
          if (s.burnedCalorieRecoveryPct !== undefined && s.burnedCalorieRecoveryPct !== null) {
            setBurnedCalorieRecoveryPct(Number(s.burnedCalorieRecoveryPct));
          }
          if (s.isPregnant !== undefined) setIsPregnant(Boolean(s.isPregnant));
          if (s.isLactating !== undefined) setIsLactating(Boolean(s.isLactating));
          setDailyWaterTargetMl(
            s.dailyWaterTargetMl != null ? String(s.dailyWaterTargetMl) : '',
          );
          setTargetModeSettings(normalizeTargetModeSettings(s.targetModeSettings));
          setTargetCalories(
            s.targetCalories !== undefined && s.targetCalories !== null
              ? String(s.targetCalories)
              : '',
          );
          setTargetProteinG(
            s.targetProteinG !== undefined && s.targetProteinG !== null
              ? String(s.targetProteinG)
              : '',
          );
          setTargetCarbsG(
            s.targetCarbsG !== undefined && s.targetCarbsG !== null
              ? String(s.targetCarbsG)
              : '',
          );
          setTargetFatG(
            s.targetFatG !== undefined && s.targetFatG !== null
              ? String(s.targetFatG)
              : '',
          );
          setTargetFiberG(
            s.targetFiberG !== undefined && s.targetFiberG !== null
              ? String(s.targetFiberG)
              : '',
          );
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(getApiErrorMessage(err, 'Errore caricamento impostazioni.'));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleScheduledWeekday = (isoDay: number) => {
    setTargetModeSettings((prev) => {
      const exists = prev.scheduledWorkoutDays.includes(isoDay);
      const nextDays = exists
        ? prev.scheduledWorkoutDays.filter((d) => d !== isoDay)
        : [...prev.scheduledWorkoutDays, isoDay].sort((a, b) => a - b);
      return {
        ...prev,
        scheduledWorkoutDays: nextDays,
      };
    });
  };

  const handleResetAdaptiveTdee = () => {
    setTargetModeSettings((prev) => ({
      ...prev,
      activeAdaptiveTdeeKcal: null,
    }));
    setAdaptiveResetNotice(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawWater = dailyWaterTargetMl.trim();
    if (rawWater) {
      const numericWater = Number(rawWater);
      if (
        !Number.isFinite(numericWater) ||
        numericWater < HYDRATION_LIMITS.MIN_TARGET_ML ||
        numericWater > HYDRATION_LIMITS.MAX_TARGET_ML
      ) {
        setError(
          `L'obiettivo acqua deve essere compreso tra ${HYDRATION_LIMITS.MIN_TARGET_ML} e ${HYDRATION_LIMITS.MAX_TARGET_ML} ml, oppure lasciato vuoto per il calcolo automatico.`,
        );
        return;
      }
    }

    if (isManualBelowFloor && !manualFloorConfirmed) {
      setError(
        `Conferma l'avviso di sicurezza prima di salvare un target manuale inferiore a ${minSafeFloorKcal} kcal/die.`,
      );
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const normalizedCycling = normalizeTargetModeSettings(targetModeSettings);
      const waterTargetPayload = rawWater ? Number(rawWater) : null;
      const payload: Record<string, unknown> = isAdvanced
        ? {
            targetMode,
            goalType,
            deficitPct: Number(deficitPct),
            surplusPct: Number(surplusPct),
            proteinPerKg: Number(proteinPerKg),
            fatPct: Number(fatPct),
            calorieBalanceMode,
            burnedCalorieRecoveryPct: Number(burnedCalorieRecoveryPct),
            isPregnant,
            isLactating,
            dailyWaterTargetMl: waterTargetPayload,
            targetModeSettings: normalizedCycling,
          }
        : {
            goalType,
            isPregnant,
            isLactating,
            dailyWaterTargetMl: waterTargetPayload,
            targetModeSettings: normalizedCycling,
          };

      if (isAdvanced && targetMode === 'MANUAL') {
        if (targetCalories) payload.targetCalories = Number(targetCalories);
        if (targetProteinG) payload.targetProteinG = Number(targetProteinG);
        if (targetCarbsG) payload.targetCarbsG = Number(targetCarbsG);
        if (targetFatG) payload.targetFatG = Number(targetFatG);
        if (targetFiberG) payload.targetFiberG = Number(targetFiberG);
      }

      await apiClient.patch('/settings', payload);
      onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore salvataggio impostazioni.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg max-h-[90vh] bg-surface-container border border-outline-variant rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col gap-4 text-on-surface overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-outline-variant pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-primary/10 text-primary rounded-xl">
              <Sliders size={18} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-on-surface">Impostazioni Calorie e Target</h3>
              <p className="text-xs text-on-surface-variant">Configura i tuoi obiettivi nutrizionali quotidiani</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="p-1.5 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs">
            {error}
          </div>
        )}

        {isLoading ? (
          <div className="p-10 flex justify-center items-center">
            <Loader2 size={24} className="animate-spin text-primary" />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            {/* Modalità Target: AUTO vs MANUAL (solo Avanzata) */}
            {isAdvanced && (
              <div>
                <label className="block text-on-surface font-medium mb-1.5">Modalità Target Nutrizionali</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTargetMode('AUTO')}
                    className={`p-2.5 rounded-xl border text-center transition-colors font-semibold cursor-pointer ${
                      targetMode === 'AUTO'
                        ? 'bg-primary/10 border-primary text-primary'
                        : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Automatico (Calcolo guidato)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetMode('MANUAL')}
                    className={`p-2.5 rounded-xl border text-center transition-colors font-semibold cursor-pointer ${
                      targetMode === 'MANUAL'
                        ? 'bg-primary/10 border-primary text-primary'
                        : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Manuale (Target fissi)
                  </button>
                </div>
              </div>
            )}

            {/* Impostazioni Modalità AUTOMATICA (o preset goalType in Semplice) */}
            {(!isAdvanced || targetMode === 'AUTO') ? (
              <div className="space-y-3 bg-surface-container-low border border-outline-variant p-3.5 rounded-xl">
                <div>
                  <label className="block text-on-surface-variant mb-1.5 font-medium">Obiettivo Fisiologico</label>
                  <select
                    value={goalType}
                    onChange={(e) => setGoalType(e.target.value as 'CUT' | 'MAINTENANCE' | 'BULK')}
                    className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="MAINTENANCE">Mantenimento (Equilibrio)</option>
                    <option value="CUT">Deficit Calorico (Dimagrimento)</option>
                    <option value="BULK">Surplus Calorico (Massa Muscolare)</option>
                  </select>
                </div>

                {!isAdvanced && targetMode === 'MANUAL' && (
                  <p className="text-[11px] text-on-surface-variant leading-relaxed">
                    I tuoi target manuali personalizzati restano attivi e invariati (modificabili in modalità Avanzata).
                  </p>
                )}

                {isAdvanced && goalType === 'CUT' && (
                  <div>
                    <div className="flex justify-between text-on-surface-variant mb-1">
                      <span>Percentuale di Deficit</span>
                      <span className="font-semibold text-primary tabular-nums">{deficitPct}%</span>
                    </div>
                    <input
                      type="range"
                      min="10"
                      max="25"
                      value={deficitPct}
                      onChange={(e) => setDeficitPct(Number(e.target.value))}
                      className="w-full accent-primary"
                    />
                    <span className="text-[11px] text-on-surface-variant tabular-nums">
                      Intervallo consigliato: 10% - 25% (predefinito 15%)
                    </span>
                  </div>
                )}

                {isAdvanced && goalType === 'BULK' && (
                  <div>
                    <div className="flex justify-between text-on-surface-variant mb-1">
                      <span>Percentuale di Surplus</span>
                      <span className="font-semibold text-primary tabular-nums">+{surplusPct}%</span>
                    </div>
                    <input
                      type="range"
                      min="5"
                      max="10"
                      value={surplusPct}
                      onChange={(e) => setSurplusPct(Number(e.target.value))}
                      className="w-full accent-primary"
                    />
                    <span className="text-[11px] text-on-surface-variant tabular-nums">
                      Intervallo consigliato: 5% - 10% (predefinito 10%)
                    </span>
                  </div>
                )}

                {isAdvanced && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-on-surface-variant mb-1">Proteine (g / kg)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="1.6"
                        max="2.2"
                        value={proteinPerKg}
                        onChange={(e) => setProteinPerKg(Number(e.target.value))}
                        className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface tabular-nums focus:outline-none focus:border-primary"
                      />
                      <span className="text-[11px] text-on-surface-variant tabular-nums">1.6 - 2.2 g/kg peso</span>
                    </div>
                    <div>
                      <label className="block text-on-surface-variant mb-1">Grassi (% kcal)</label>
                      <input
                        type="number"
                        min="20"
                        max="35"
                        value={fatPct}
                        onChange={(e) => setFatPct(Number(e.target.value))}
                        className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface tabular-nums focus:outline-none focus:border-primary"
                      />
                      <span className="text-[11px] text-on-surface-variant tabular-nums">20% - 35% calorie totali</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Impostazioni Modalità MANUALE */
              <div className="space-y-3 bg-surface-container-low border border-outline-variant p-3.5 rounded-xl">
                <div>
                  <label className="block text-on-surface-variant mb-1 font-medium">Target Calorie (kcal) *</label>
                  <input
                    type="number"
                    required
                    min="800"
                    max="6000"
                    placeholder="es. 2200"
                    value={targetCalories}
                    onChange={(e) => setTargetCalories(e.target.value)}
                    className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-semibold tabular-nums focus:outline-none focus:border-primary"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-on-surface-variant text-[11px] mb-1">Proteine (g)</label>
                    <input
                      type="number"
                      value={targetProteinG}
                      onChange={(e) => setTargetProteinG(e.target.value)}
                      className="w-full bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-on-surface-variant text-[11px] mb-1">Carb (g)</label>
                    <input
                      type="number"
                      value={targetCarbsG}
                      onChange={(e) => setTargetCarbsG(e.target.value)}
                      className="w-full bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-on-surface-variant text-[11px] mb-1">Grassi (g)</label>
                    <input
                      type="number"
                      value={targetFatG}
                      onChange={(e) => setTargetFatG(e.target.value)}
                      className="w-full bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-on-surface-variant text-[11px] mb-1">Fibre (g)</label>
                    <input
                      type="number"
                      value={targetFiberG}
                      onChange={(e) => setTargetFiberG(e.target.value)}
                      className="w-full bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Modalità Bilancio Energetico: SIMPLE vs ACTIVE (solo Avanzata) */}
            {isAdvanced && (
              <div className="space-y-2">
                <label className="block text-on-surface font-medium">Modalità Bilancio Energetico</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCalorieBalanceMode('SIMPLE')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      calorieBalanceMode === 'SIMPLE'
                        ? 'bg-primary/10 border-primary text-primary'
                        : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <p className="font-semibold text-xs">Semplice (Consigliata)</p>
                    <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                      Gli allenamenti non modificano il target giornaliero per evitare doppi conteggi.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalorieBalanceMode('ACTIVE')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      calorieBalanceMode === 'ACTIVE'
                        ? 'bg-primary/10 border-primary text-primary'
                        : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <p className="font-semibold text-xs">Attiva (Sportivi)</p>
                    <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                      Recupera una quota delle calorie bruciate durante gli allenamenti nel target del giorno.
                    </p>
                  </button>
                </div>

                {calorieBalanceMode === 'ACTIVE' && (
                  <div className="bg-surface-container-low border border-outline-variant p-3 rounded-xl mt-2">
                    <div className="flex justify-between text-on-surface-variant mb-1">
                      <span>Percentuale recupero calorie bruciate:</span>
                      <span className="font-semibold text-tertiary tabular-nums">{burnedCalorieRecoveryPct}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={burnedCalorieRecoveryPct}
                      onChange={(e) => setBurnedCalorieRecoveryPct(Number(e.target.value))}
                      className="w-full accent-primary"
                    />
                    <span className="text-[11px] text-on-surface-variant tabular-nums">
                      Target effettivo = Target base + (Bruciate × {burnedCalorieRecoveryPct}%)
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Ciclizzazione Giorno Allenamento / Riposo (V3) & Reset TDEE Adattivo */}
            <div className="space-y-3 bg-surface-container-low border border-outline-variant p-3.5 rounded-xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <Dumbbell size={15} className="text-primary shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-semibold text-on-surface text-xs">
                      Ciclizzazione Giorno Allenamento / Riposo (V3)
                    </h4>
                    <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                      {isAdvanced
                        ? 'Modula energia e carboidrati in base ai giorni di allenamento e riposo.'
                        : `Adatta automaticamente energia e carboidrati (+${targetModeSettings.workoutDayCalorieDeltaPct}% allenamento / ${targetModeSettings.restDayCalorieDeltaPct}% riposo).`}
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={targetModeSettings.dayTypeCyclingEnabled}
                    onChange={(e) =>
                      setTargetModeSettings((prev) => ({
                        ...prev,
                        dayTypeCyclingEnabled: e.target.checked,
                      }))
                    }
                    className="rounded border-outline-variant accent-primary w-4 h-4"
                    aria-label="Attiva ciclizzazione giorno allenamento e riposo"
                  />
                </label>
              </div>

              {isAdvanced && targetModeSettings.dayTypeCyclingEnabled && (
                <div className="space-y-3 pt-2 border-t border-outline-variant/60">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-on-surface-variant mb-1 tabular-nums">
                        <span>Giorno Allenamento</span>
                        <span className="font-semibold text-primary">
                          +{targetModeSettings.workoutDayCalorieDeltaPct}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="25"
                        step="1"
                        value={targetModeSettings.workoutDayCalorieDeltaPct}
                        onChange={(e) =>
                          setTargetModeSettings((prev) => ({
                            ...prev,
                            workoutDayCalorieDeltaPct: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-primary"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-on-surface-variant mb-1 tabular-nums">
                        <span>Giorno Riposo</span>
                        <span className="font-semibold text-on-secondary-container">
                          {targetModeSettings.restDayCalorieDeltaPct}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="-20"
                        max="0"
                        step="1"
                        value={targetModeSettings.restDayCalorieDeltaPct}
                        onChange={(e) =>
                          setTargetModeSettings((prev) => ({
                            ...prev,
                            restDayCalorieDeltaPct: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-primary"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-[11px] text-on-surface-variant mb-1.5 font-medium">
                      Giorni di allenamento programmati
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAYS.map((day) => {
                        const isSelected = targetModeSettings.scheduledWorkoutDays.includes(day.iso);
                        return (
                          <button
                            key={day.iso}
                            type="button"
                            onClick={() => toggleScheduledWeekday(day.iso)}
                            aria-pressed={isSelected}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-primary text-on-primary border-primary'
                                : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface'
                            }`}
                          >
                            {day.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 pt-1">
                    <label className="flex items-center gap-2 cursor-pointer text-on-surface text-[11px]">
                      <input
                        type="checkbox"
                        checked={targetModeSettings.carbsModulationPriority}
                        onChange={(e) =>
                          setTargetModeSettings((prev) => ({
                            ...prev,
                            carbsModulationPriority: e.target.checked,
                          }))
                        }
                        className="rounded border-outline-variant accent-primary"
                      />
                      <span>Priorità modulazione sui carboidrati (proteine stabili)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-on-surface text-[11px]">
                      <input
                        type="checkbox"
                        checked={targetModeSettings.autoDetectFromWorkoutLogs}
                        onChange={(e) =>
                          setTargetModeSettings((prev) => ({
                            ...prev,
                            autoDetectFromWorkoutLogs: e.target.checked,
                          }))
                        }
                        className="rounded border-outline-variant accent-primary"
                      />
                      <span>Rileva giorno allenamento dai log di sessione</span>
                    </label>
                  </div>
                </div>
              )}

              {targetModeSettings.activeAdaptiveTdeeKcal !== null && (
                <div className="pt-2 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-on-surface-variant tabular-nums">
                    TDEE Adattivo attivo:{' '}
                    <b className="text-primary">{targetModeSettings.activeAdaptiveTdeeKcal} kcal</b>
                  </span>
                  <button
                    type="button"
                    onClick={handleResetAdaptiveTdee}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high border border-outline-variant text-[11px] font-medium text-on-surface transition-colors cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>Ripristina stima standard</span>
                  </button>
                </div>
              )}

              {adaptiveResetNotice && (
                <p className="text-[11px] text-primary leading-relaxed">
                  TDEE adattivo rimosso: salva le impostazioni per tornare al calcolo standard.
                </p>
              )}
            </div>

            {/* Obiettivo Idratazione Giornaliero */}
            <div className="space-y-2 bg-surface-container-low border border-outline-variant p-3.5 rounded-xl">
              <label
                htmlFor="daily-water-target-ml"
                className="block text-on-surface font-medium"
              >
                Obiettivo acqua giornaliero (ml, opzionale)
              </label>
              <input
                id="daily-water-target-ml"
                type="number"
                min={HYDRATION_LIMITS.MIN_TARGET_ML}
                max={HYDRATION_LIMITS.MAX_TARGET_ML}
                step={1}
                placeholder="Auto (~35 ml/kg + allenamento)"
                value={dailyWaterTargetMl}
                onChange={(e) => setDailyWaterTargetMl(e.target.value)}
                className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface tabular-nums placeholder:text-outline focus:outline-none focus:border-primary"
              />
              <p className="text-[11px] text-on-surface-variant leading-relaxed">
                Lascia vuoto per il calcolo automatico oppure inserisci un valore tra{' '}
                <span className="tabular-nums">
                  {HYDRATION_LIMITS.MIN_TARGET_ML} e {HYDRATION_LIMITS.MAX_TARGET_ML} ml
                </span>
                .
              </p>
            </div>

            {/* Condizioni Fisiologiche Speciali */}
            <div className="space-y-2 pt-2 border-t border-outline-variant">
              <label className="block text-on-surface font-medium">Condizioni Speciali</label>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2 cursor-pointer text-on-surface">
                  <input
                    type="checkbox"
                    checked={isPregnant}
                    onChange={(e) => setIsPregnant(e.target.checked)}
                    className="rounded border-outline-variant accent-primary"
                  />
                  <span>Gravidanza</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-on-surface">
                  <input
                    type="checkbox"
                    checked={isLactating}
                    onChange={(e) => setIsLactating(e.target.checked)}
                    className="rounded border-outline-variant accent-primary"
                  />
                  <span>Allattamento</span>
                </label>
              </div>
              {(isPregnant || isLactating) && (
                <p className="text-[11px] text-on-tertiary-container bg-tertiary-container border border-tertiary/30 rounded-xl p-2.5 leading-relaxed">
                  Per tutelare la salute materno-fetale o neonatale, i deficit e surplus automatici sono disabilitati ed è consentito solo l&apos;inserimento manuale.
                </p>
              )}
            </div>

            {isManualBelowFloor && (
              <div
                data-testid="manual-floor-warning"
                className="p-3.5 rounded-xl bg-error-container/60 border border-error/40 text-on-error-container space-y-2.5"
              >
                <div className="flex items-start gap-2 text-xs">
                  <AlertTriangle size={15} className="text-error shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Attenzione clinica:</strong> il target manuale inserito (
                    <span className="tabular-nums">{Math.round(parsedManualCalories)} kcal</span>)
                    è inferiore al minimo consigliato di{' '}
                    <span className="tabular-nums">{minSafeFloorKcal} kcal/die</span>. Puoi
                    procedere solo se prescritto e monitorato da un medico o nutrizionista.
                  </p>
                </div>
                <label className="flex items-start gap-2 cursor-pointer text-xs font-medium">
                  <input
                    type="checkbox"
                    data-testid="manual-floor-confirm-checkbox"
                    checked={manualFloorConfirmed}
                    onChange={(e) => setManualFloorConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-error/60 accent-error"
                  />
                  <span>
                    Confermo che questo target inferiore a {minSafeFloorKcal} kcal/die è stato
                    indicato da un professionista sanitario.
                  </span>
                </label>
              </div>
            )}

            <div className="pt-3 border-t border-outline-variant flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-xl font-medium transition-colors cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={isSubmitting || (isManualBelowFloor && !manualFloorConfirmed)}
                className="px-4 py-2 bg-primary hover:bg-primary-container text-on-primary font-semibold rounded-xl transition-colors flex items-center gap-1.5 disabled:opacity-50 shadow-sm cursor-pointer"
              >
                {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                Salva Impostazioni
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}


