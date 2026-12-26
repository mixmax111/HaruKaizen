'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { apiClient, getApiErrorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import {
  Layers,
  Dumbbell,
  Apple,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  ShieldAlert,
} from 'lucide-react';

interface ExerciseItem {
  id: string;
  orderIndex: number;
  sets: number;
  repsTarget: string;
  weightTarget?: string | null;
  restSeconds: number;
  notes?: string | null;
  exercise: {
    name: string;
    category: string;
  };
}

interface WorkoutDay {
  id: string;
  name: string;
  orderIndex: number;
  exercises: ExerciseItem[];
}

interface WorkoutDraft {
  id: string;
  name: string;
  origin: string;
  isAiIsolated: boolean;
  aiReasoning?: string | null;
  clinicalWarning?: string | null;
  createdAt: string;
  workoutDays: WorkoutDay[];
}

interface DietDayItem {
  id: string;
  mealType: string;
  quantityG: number;
  scheduledTime?: string | null;
  foodItem: {
    name: string;
    calories100g: number;
    protein100g: number;
    carbs100g: number;
    fat100g: number;
  };
}

interface DietDay {
  id: string;
  name: string;
  dietDayItems: DietDayItem[];
}

interface DietDraft {
  id: string;
  name: string;
  origin: string;
  isAiIsolated: boolean;
  aiReasoning?: string | null;
  clinicalWarning?: string | null;
  createdAt: string;
  dietDays: DietDay[];
}

export function AiSandboxDrafts({ onRefreshNeeded }: { onRefreshNeeded?: () => void }) {
  const { user, isLoading: authLoading } = useAuth();
  const [workoutDrafts, setWorkoutDrafts] = useState<WorkoutDraft[]>([]);
  const [dietDrafts, setDietDrafts] = useState<DietDraft[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'workout' | 'diet'>('workout');
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const fetchDrafts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/ai/sandbox-drafts');
      const data = (res.data?.data ?? res.data ?? {}) as {
        workoutDrafts?: WorkoutDraft[];
        dietDrafts?: DietDraft[];
      };
      setWorkoutDrafts(data.workoutDrafts || []);
      setDietDrafts(data.dietDrafts || []);
    } catch (err: unknown) {
      console.warn('Errore caricamento bozze:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    apiClient
      .get('/ai/sandbox-drafts')
      .then((res) => {
        if (!active) return;
        const data = (res.data?.data ?? res.data ?? {}) as {
          workoutDrafts?: WorkoutDraft[];
          dietDrafts?: DietDraft[];
        };
        setWorkoutDrafts(data.workoutDrafts || []);
        setDietDrafts(data.dietDrafts || []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        console.warn('Errore caricamento bozze:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  const handlePromoteWorkout = async (id: string) => {
    if (!confirm('Vuoi attivare questa bozza come scheda di allenamento?')) return;
    setPromotingId(id);
    setStatusMessage(null);
    try {
      await apiClient.patch(`/ai/workout-plans/${id}/promote`);
      setStatusMessage('Scheda di allenamento attivata con successo!');
      await fetchDrafts();
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err: unknown) {
      alert(getApiErrorMessage(err, "Errore durante l'attivazione del piano."));
    } finally {
      setPromotingId(null);
    }
  };

  const handlePromoteDiet = async (id: string) => {
    if (!confirm('Vuoi attivare questa bozza come piano alimentare?')) return;
    setPromotingId(id);
    setStatusMessage(null);
    try {
      await apiClient.patch(`/ai/diet-plans/${id}/promote`);
      setStatusMessage('Piano alimentare attivato con successo!');
      await fetchDrafts();
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err: unknown) {
      alert(getApiErrorMessage(err, "Errore durante l'attivazione del piano."));
    } finally {
      setPromotingId(null);
    }
  };

  const currentCount = activeTab === 'workout' ? workoutDrafts.length : dietDrafts.length;

  return (
    <div className="bg-surface-container-low border border-outline-variant p-5 sm:p-6 rounded-2xl flex flex-col gap-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-tertiary-container border border-tertiary/25 text-on-tertiary-container rounded-xl shrink-0">
            <Layers size={20} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-on-surface">
              Bozze Piani AI
            </h3>
            <p className="text-xs text-on-surface-variant">
              I piani proposti dal Coach restano in bozza finché non scegli esplicitamente di attivarli
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-surface-container p-1 rounded-xl border border-outline-variant self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('workout')}
            className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              activeTab === 'workout'
                ? 'bg-primary text-on-primary shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Dumbbell size={14} />
            <span className="tabular-nums">Allenamento ({workoutDrafts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('diet')}
            className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              activeTab === 'diet'
                ? 'bg-primary text-on-primary shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Apple size={14} />
            <span className="tabular-nums">Dieta ({dietDrafts.length})</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3 bg-primary/10 border border-primary/30 text-primary rounded-xl text-xs flex items-center gap-2">
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-xs text-on-surface-variant flex items-center justify-center gap-2">
          <Loader2 size={16} className="animate-spin text-primary" /> Caricamento bozze in corso...
        </div>
      ) : currentCount === 0 ? (
        <div className="py-8 text-center text-xs text-on-surface-variant bg-surface-container border border-dashed border-outline-variant rounded-xl px-4">
          Nessuna bozza di {activeTab === 'workout' ? 'allenamento' : 'nutrizione'} presente.
          Usa il pulsante &quot;Genera Bozza Piano&quot; in alto per creare la tua prima proposta.
        </div>
      ) : activeTab === 'workout' ? (
        /* Workout Drafts */
        <div className="flex flex-col gap-6">
          {workoutDrafts.map((draft) => (
            <div
              key={draft.id}
              className="bg-surface-container border border-outline-variant rounded-2xl p-4 sm:p-5 flex flex-col gap-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-outline-variant pb-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-semibold text-on-surface">{draft.name}</h4>
                    <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container border border-tertiary/30">
                      In bozza
                    </span>
                  </div>
                  <p className="text-[11px] text-on-surface-variant mt-0.5 tabular-nums">
                    Creato il {new Date(draft.createdAt).toLocaleString('it-IT')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handlePromoteWorkout(draft.id)}
                  disabled={promotingId === draft.id}
                  className="flex items-center justify-center gap-2 px-4 py-2 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {promotingId === draft.id ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> Attivazione in corso...
                    </>
                  ) : (
                    <>
                      <ArrowUpRight size={14} /> Attiva Scheda
                    </>
                  )}
                </button>
              </div>

              {/* Clinical Warning Banner */}
              {draft.clinicalWarning && (
                <div className="p-4 rounded-xl bg-error-container border border-error/40 text-on-error-container flex items-start gap-3">
                  <ShieldAlert size={20} className="shrink-0 mt-0.5 text-error" />
                  <div className="text-xs">
                    <p className="font-semibold uppercase tracking-wider text-[11px] mb-1">
                      Avviso Clinico di Sicurezza
                    </p>
                    <p className="leading-relaxed">{draft.clinicalWarning}</p>
                  </div>
                </div>
              )}

              {/* AI Reasoning */}
              {draft.aiReasoning && (
                <div className="p-3.5 bg-surface-container-low border border-outline-variant rounded-xl text-xs text-on-surface-variant">
                  <span className="font-semibold text-primary block mb-1">Motivazione del Coach:</span>
                  <p className="leading-relaxed whitespace-pre-line text-xs text-on-surface-variant">{draft.aiReasoning}</p>
                </div>
              )}

              {/* Giorni ed Esercizi */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {draft.workoutDays.map((day) => (
                  <div
                    key={day.id}
                    className="bg-surface-container-low border border-outline-variant p-3.5 rounded-xl flex flex-col gap-2.5"
                  >
                    <div className="flex items-center justify-between border-b border-outline-variant/70 pb-2">
                      <span className="text-xs font-semibold text-on-surface tabular-nums">
                        Giorno {day.orderIndex}: {day.name}
                      </span>
                      <span className="text-[11px] text-on-surface-variant tabular-nums">
                        {day.exercises.length} esercizi
                      </span>
                    </div>

                    <div className="flex flex-col gap-2">
                      {day.exercises.map((ex) => (
                        <div
                          key={ex.id}
                          className="p-2.5 bg-surface-container border border-outline-variant/80 rounded-xl text-xs flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-on-surface">{ex.exercise.name}</span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant uppercase shrink-0">
                              {ex.exercise.category}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-on-surface-variant tabular-nums">
                            <span>{ex.sets} serie × {ex.repsTarget}</span>
                            {ex.weightTarget && <span>• {ex.weightTarget}</span>}
                            <span>• Riposo: {ex.restSeconds}s</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Diet Drafts */
        <div className="flex flex-col gap-6">
          {dietDrafts.map((draft) => (
            <div
              key={draft.id}
              className="bg-surface-container border border-outline-variant rounded-2xl p-4 sm:p-5 flex flex-col gap-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-outline-variant pb-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-semibold text-on-surface">{draft.name}</h4>
                    <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container border border-tertiary/30">
                      In bozza
                    </span>
                  </div>
                  <p className="text-[11px] text-on-surface-variant mt-0.5 tabular-nums">
                    Creato il {new Date(draft.createdAt).toLocaleString('it-IT')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handlePromoteDiet(draft.id)}
                  disabled={promotingId === draft.id}
                  className="flex items-center justify-center gap-2 px-4 py-2 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {promotingId === draft.id ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> Attivazione in corso...
                    </>
                  ) : (
                    <>
                      <ArrowUpRight size={14} /> Attiva Piano
                    </>
                  )}
                </button>
              </div>

              {/* Clinical Warning Banner */}
              {draft.clinicalWarning && (
                <div className="p-4 rounded-xl bg-error-container border border-error/40 text-on-error-container flex items-start gap-3">
                  <ShieldAlert size={20} className="shrink-0 mt-0.5 text-error" />
                  <div className="text-xs">
                    <p className="font-semibold uppercase tracking-wider text-[11px] mb-1">
                      Avviso Clinico di Sicurezza
                    </p>
                    <p className="leading-relaxed">{draft.clinicalWarning}</p>
                  </div>
                </div>
              )}

              {/* AI Reasoning */}
              {draft.aiReasoning && (
                <div className="p-3.5 bg-surface-container-low border border-outline-variant rounded-xl text-xs text-on-surface-variant">
                  <span className="font-semibold text-primary block mb-1">Strategia Nutrizionale del Coach:</span>
                  <p className="leading-relaxed whitespace-pre-line text-xs text-on-surface-variant">{draft.aiReasoning}</p>
                </div>
              )}

              {/* Pasti ed Alimenti */}
              <div className="flex flex-col gap-4">
                {draft.dietDays.map((day) => (
                  <div key={day.id} className="bg-surface-container-low border border-outline-variant p-4 rounded-xl flex flex-col gap-3">
                    <h5 className="text-xs font-semibold text-on-surface border-b border-outline-variant/70 pb-2">
                      {day.name}
                    </h5>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {day.dietDayItems.map((item) => {
                        const kcal = Math.round((item.foodItem.calories100g * item.quantityG) / 100);
                        const prot = ((item.foodItem.protein100g * item.quantityG) / 100).toFixed(1);
                        const carb = ((item.foodItem.carbs100g * item.quantityG) / 100).toFixed(1);
                        const fat = ((item.foodItem.fat100g * item.quantityG) / 100).toFixed(1);

                        return (
                          <div
                            key={item.id}
                            className="p-3 bg-surface-container border border-outline-variant/80 rounded-xl text-xs flex flex-col justify-between gap-2"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1.5">
                                <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container">
                                  {item.mealType}
                                </span>
                                {item.scheduledTime && (
                                  <span className="text-[11px] text-on-surface-variant tabular-nums">
                                    {item.scheduledTime}
                                  </span>
                                )}
                              </div>
                              <p className="font-semibold text-on-surface leading-snug">{item.foodItem.name}</p>
                              <p className="text-[11px] text-on-surface-variant mt-0.5 tabular-nums">{item.quantityG}g</p>
                            </div>

                            <div className="pt-2 border-t border-outline-variant/60 flex items-center justify-between text-[11px] text-on-surface-variant tabular-nums">
                              <span className="text-primary font-semibold">{kcal} kcal</span>
                              <span>P: {prot}g</span>
                              <span>C: {carb}g</span>
                              <span>G: {fat}g</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

