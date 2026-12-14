'use client';

import React, { useState } from 'react';
import { apiClient, getApiErrorMessage } from '../../lib/api';
import {
  X,
  Dumbbell,
  Apple,
  Sparkles,
  Loader2,
  AlertCircle,
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function GeneratePlanModal({ isOpen, onClose, onSuccess }: Props) {
  const [tab, setTab] = useState<'workout' | 'diet'>('workout');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Workout state
  const [workoutGoal, setWorkoutGoal] = useState('Ipertrofia muscolare mirata con focus parte superiore');
  const [daysPerWeek, setDaysPerWeek] = useState(4);
  const [equipment, setEquipment] = useState('Palestra commerciale completa (bilancieri, manubri, cavi, macchine)');

  // Diet state
  const [dietGoal, setDietGoal] = useState('Deficit calorico moderato per ricomposizione corporea');
  const [targetKcal, setTargetKcal] = useState(2100);
  const [restrictions, setRestrictions] = useState('Nessuna intolleranza specifica');

  if (!isOpen) return null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      if (tab === 'workout') {
        await apiClient.post('/ai/generate-workout-plan', {
          userGoal: workoutGoal,
          daysPerWeek: Number(daysPerWeek),
          equipmentAvailable: equipment,
        });
      } else {
        await apiClient.post('/ai/generate-diet-plan', {
          userGoal: dietGoal,
          targetKcal: Number(targetKcal),
          dietaryRestrictions: restrictions,
        });
      }

      onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore durante la generazione AI.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-surface-container border border-outline-variant text-on-surface rounded-2xl max-w-lg w-full shadow-xl flex flex-col overflow-hidden max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-outline-variant flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-primary/10 border border-primary/20 text-primary rounded-xl shrink-0">
              <Sparkles size={18} />
            </div>
            <h3 className="text-sm font-semibold text-on-surface">
              Genera Bozza Piano AI
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded-xl transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab switch */}
        <div className="flex border-b border-outline-variant bg-surface-container-low">
          <button
            type="button"
            onClick={() => { setTab('workout'); setError(null); }}
            className={`flex-1 py-3 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              tab === 'workout'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Dumbbell size={15} /> Scheda Allenamento
          </button>
          <button
            type="button"
            onClick={() => { setTab('diet'); setError(null); }}
            className={`flex-1 py-3 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              tab === 'diet'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Apple size={15} /> Piano Nutrizionale
          </button>
        </div>

        <form onSubmit={handleGenerate} className="p-5 flex flex-col gap-4 overflow-y-auto">
          {error && (
            <div className="p-3 bg-error-container border border-error/30 text-on-error-container rounded-xl text-xs flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0 text-error" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'workout' ? (
            <>
              <div>
                <label className="text-xs font-medium text-on-surface-variant mb-1.5 block">
                  Obiettivo del periodo
                </label>
                <input
                  type="text"
                  value={workoutGoal}
                  onChange={(e) => setWorkoutGoal(e.target.value)}
                  className="w-full bg-surface-container-low border border-outline-variant text-on-surface text-xs rounded-xl p-3 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-on-surface-variant mb-1.5 block">
                    Frequenza settimanale
                  </label>
                  <select
                    value={daysPerWeek}
                    onChange={(e) => setDaysPerWeek(Number(e.target.value))}
                    className="w-full bg-surface-container-low border border-outline-variant text-on-surface text-xs rounded-xl p-3 focus:outline-none focus:border-primary"
                  >
                    {[2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} giorni alla settimana
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-on-surface-variant mb-1.5 block">
                    Attrezzatura disponibile
                  </label>
                  <input
                    type="text"
                    value={equipment}
                    onChange={(e) => setEquipment(e.target.value)}
                    className="w-full bg-surface-container-low border border-outline-variant text-on-surface text-xs rounded-xl p-3 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="text-xs font-medium text-on-surface-variant mb-1.5 block">
                  Obiettivo nutrizionale
                </label>
                <input
                  type="text"
                  value={dietGoal}
                  onChange={(e) => setDietGoal(e.target.value)}
                  className="w-full bg-surface-container-low border border-outline-variant text-on-surface text-xs rounded-xl p-3 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-on-surface-variant mb-1.5 block">
                    Calorie giornaliere stimate (kcal)
                  </label>
                  <input
                    type="number"
                    value={targetKcal}
                    onChange={(e) => setTargetKcal(Number(e.target.value))}
                    className="w-full bg-surface-container-low border border-outline-variant text-on-surface text-xs rounded-xl p-3 tabular-nums focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                    min={900}
                    max={6000}
                    required
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-on-surface-variant mb-1.5 block">
                    Preferenze o intolleranze
                  </label>
                  <input
                    type="text"
                    value={restrictions}
                    onChange={(e) => setRestrictions(e.target.value)}
                    className="w-full bg-surface-container-low border border-outline-variant text-on-surface text-xs rounded-xl p-3 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>
            </>
          )}

          <p className="text-[11px] text-on-surface-variant leading-relaxed">
            La proposta verrà salvata tra le bozze, così potrai rivederla con calma prima di attivarla.
          </p>

          <div className="flex justify-end gap-2 pt-2 border-t border-outline-variant">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface text-xs font-medium rounded-xl transition-colors cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-2 px-5 py-2 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Generazione in corso...
                </>
              ) : (
                <>
                  <Sparkles size={15} /> Crea Bozza
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

