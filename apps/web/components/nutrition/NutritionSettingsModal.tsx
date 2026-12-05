'use client';

import React, { useState, useEffect } from 'react';
import { X, Sliders, Check, Loader2 } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { useExperienceMode } from '../../lib/experience-mode-context';

interface NutritionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function NutritionSettingsModal({
  isOpen,
  onClose,
  onSuccess,
}: NutritionSettingsModalProps) {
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

  // Manual targets
  const [targetCalories, setTargetCalories] = useState<string>('');
  const [targetProteinG, setTargetProteinG] = useState<string>('');
  const [targetCarbsG, setTargetCarbsG] = useState<string>('');
  const [targetFatG, setTargetFatG] = useState<string>('');
  const [targetFiberG, setTargetFiberG] = useState<string>('');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setIsLoading(true);
        setError(null);
      }
    });
    apiClient.get('/settings')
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
          setTargetCalories(
            s.targetCalories !== undefined && s.targetCalories !== null
              ? String(s.targetCalories)
              : ''
          );
          setTargetProteinG(
            s.targetProteinG !== undefined && s.targetProteinG !== null
              ? String(s.targetProteinG)
              : ''
          );
          setTargetCarbsG(
            s.targetCarbsG !== undefined && s.targetCarbsG !== null
              ? String(s.targetCarbsG)
              : ''
          );
          setTargetFatG(
            s.targetFatG !== undefined && s.targetFatG !== null
              ? String(s.targetFatG)
              : ''
          );
          setTargetFiberG(
            s.targetFiberG !== undefined && s.targetFiberG !== null
              ? String(s.targetFiberG)
              : ''
          );
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.response?.data?.message || 'Errore caricamento impostazioni.');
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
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
          }
        : {
            goalType,
            isPregnant,
            isLactating,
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
      const apiErr = err as { response?: { data?: { message?: string } } };
      setError(apiErr?.response?.data?.message || 'Errore salvataggio impostazioni.');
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
                disabled={isSubmitting}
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

