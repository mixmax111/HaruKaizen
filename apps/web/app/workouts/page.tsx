'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppLayout } from '../../components/layout/app-layout';
import { apiClient } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useExperienceMode } from '../../lib/experience-mode-context';
import {
  Dumbbell,
  Plus,
  Play,
  UploadCloud,
  AlertCircle,
  Pencil,
  Trash2,
  CheckCircle2,
  Sparkles,
  FileSpreadsheet,
  Loader2,
  Check,
} from 'lucide-react';
import { SmartImportModal } from '../../components/modals/smart-import-modal';
import { CsvPortabilityModal } from '../../components/portability/CsvPortabilityModal';
import { GeneratePlanModal } from '../../components/ai/GeneratePlanModal';
import {
  WorkoutPlanBuilderModal,
  WorkoutPlanItem,
} from '../../components/workouts/WorkoutPlanBuilderModal';
import { ExerciseProgressionPanel } from '../../components/workouts/ExerciseProgressionPanel';
import { MuscleVolumeHeatmapPanel } from '../../components/workouts/MuscleVolumeHeatmapPanel';

interface WorkoutLogSummary {
  id: string;
  dayNameSnapshot: string;
  createdAt: string;
  durationMinutes?: number | null;
  caloriesBurned?: number | null;
}

interface ImportedWorkoutRow {
  id?: number;
  day?: string;
  exercise?: string;
  sets?: number | string;
  reps?: string;
  weight?: string;
}

interface CatalogLookupItem {
  id: string;
  name: string;
}

interface ImportedExercisePayload {
  exerciseId: string;
  orderIndex: number;
  sets: number;
  repsTarget: string;
  weightTarget?: string;
  restSeconds: number;
}

function unwrapApiData<T>(payload: unknown): T | null {
  if (typeof payload === 'object' && payload !== null && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return (payload as T) ?? null;
}

function extractApiError(err: unknown, fallback: string): string {
  if (typeof err === 'object' && err !== null) {
    const maybeErr = err as {
      response?: { data?: { message?: string | string[]; error?: { message?: string } } };
      message?: string;
    };
    const apiMessage = maybeErr.response?.data?.message;
    if (Array.isArray(apiMessage) && apiMessage.length > 0) {
      return apiMessage.join(', ');
    }
    if (typeof apiMessage === 'string' && apiMessage.trim()) {
      return apiMessage;
    }
    const nestedMessage = maybeErr.response?.data?.error?.message;
    if (typeof nestedMessage === 'string' && nestedMessage.trim()) {
      return nestedMessage;
    }
    if (typeof maybeErr.message === 'string' && maybeErr.message.trim()) {
      return maybeErr.message;
    }
  }
  return fallback;
}

export default function WorkoutsPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const { isAdvanced } = useExperienceMode();

  const [plans, setPlans] = useState<WorkoutPlanItem[]>([]);
  const [logs, setLogs] = useState<WorkoutLogSummary[]>([]);

  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<WorkoutPlanItem | null>(null);
  const [isSmartImportOpen, setIsSmartImportOpen] = useState(false);
  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false);
  const [isPortabilityModalOpen, setIsPortabilityModalOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [activatingPlanId, setActivatingPlanId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingPlanId, setDeletingPlanId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showAiLink, setShowAiLink] = useState(false);

  const fetchWorkouts = useCallback(async () => {
    try {
      const [plansRes, logsRes] = await Promise.all([
        apiClient.get('/workout/plans'),
        apiClient.get('/workout/logs'),
      ]);
      const plansData = unwrapApiData<WorkoutPlanItem[]>(plansRes.data) ?? [];
      const logsData = unwrapApiData<WorkoutLogSummary[]>(logsRes.data) ?? [];
      setErrorMessage(null);
      setPlans(Array.isArray(plansData) ? plansData : []);
      setLogs(Array.isArray(logsData) ? logsData : []);
    } catch (err: unknown) {
      console.error('Failed to fetch workouts:', err);
      setErrorMessage(
        extractApiError(err, 'Impossibile caricare le schede di allenamento.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;

    Promise.all([
      apiClient.get('/workout/plans'),
      apiClient.get('/workout/logs'),
    ])
      .then(([plansRes, logsRes]) => {
        if (!active) return;
        const plansData = unwrapApiData<WorkoutPlanItem[]>(plansRes.data) ?? [];
        const logsData = unwrapApiData<WorkoutLogSummary[]>(logsRes.data) ?? [];
        setErrorMessage(null);
        setPlans(Array.isArray(plansData) ? plansData : []);
        setLogs(Array.isArray(logsData) ? logsData : []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        console.error('Failed to fetch workouts:', err);
        setErrorMessage(
          extractApiError(err, 'Impossibile caricare le schede di allenamento.')
        );
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [authLoading, user]);

  const handleOpenCreateModal = () => {
    setEditingPlan(null);
    setErrorMessage(null);
    setIsBuilderOpen(true);
  };

  const handleOpenEditModal = (plan: WorkoutPlanItem) => {
    setEditingPlan(plan);
    setErrorMessage(null);
    setIsBuilderOpen(true);
  };

  const handleBuilderSuccess = async () => {
    const wasEditing = Boolean(editingPlan?.id);
    setShowAiLink(false);
    await fetchWorkouts();
    setSuccessMessage(
      wasEditing
        ? 'Scheda aggiornata con successo.'
        : 'Nuova scheda creata con successo.'
    );
  };

  const handleActivatePlan = async (planId: string) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowAiLink(false);
    setActivatingPlanId(planId);
    try {
      await apiClient.post(`/workout/plans/${planId}/activate`);
      await fetchWorkouts();
      setSuccessMessage('Scheda impostata come attiva.');
    } catch (err: unknown) {
      console.error('Failed to activate workout plan:', err);
      setErrorMessage(
        extractApiError(err, "Errore durante l'attivazione della scheda.")
      );
    } finally {
      setActivatingPlanId(null);
    }
  };

  const handleDeletePlan = async (planId: string) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowAiLink(false);
    setDeletingPlanId(planId);
    try {
      await apiClient.delete(`/workout/plans/${planId}`);
      setConfirmDeleteId(null);
      await fetchWorkouts();
      setSuccessMessage('Scheda eliminata con successo.');
    } catch (err: unknown) {
      console.error('Failed to delete workout plan:', err);
      setErrorMessage(
        extractApiError(err, "Errore durante l'eliminazione della scheda.")
      );
    } finally {
      setDeletingPlanId(null);
    }
  };

  const handleSaveImportedPlan = async (parsedData: ImportedWorkoutRow[]) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowAiLink(false);
    try {
      const exercisesRes = await apiClient.get('/exercises');
      const catalog =
        unwrapApiData<CatalogLookupItem[]>(exercisesRes.data) ?? [];

      const exerciseLookup = new Map<string, string>();
      for (const ex of catalog) {
        if (ex?.name && ex?.id) {
          exerciseLookup.set(ex.name.trim().toLowerCase(), ex.id);
        }
      }

      const resolveExerciseId = async (rawName: string): Promise<string> => {
        const cleanName = String(rawName || '').trim() || 'Esercizio';
        const normalized = cleanName.toLowerCase();

        const exact = exerciseLookup.get(normalized);
        if (exact) return exact;

        const partial = catalog.find((ex) => {
          const catalogName = ex.name?.trim().toLowerCase() || '';
          return (
            catalogName.includes(normalized) || normalized.includes(catalogName)
          );
        });
        if (partial?.id) {
          exerciseLookup.set(normalized, partial.id);
          return partial.id;
        }

        try {
          const createdRes = await apiClient.post('/exercises', {
            name: cleanName,
            category: 'CHEST',
            defaultMetValue: 5.0,
          });
          const created = unwrapApiData<CatalogLookupItem>(createdRes.data);
          if (created?.id) {
            exerciseLookup.set(normalized, created.id);
            catalog.push({ id: created.id, name: created.name || cleanName });
            return created.id;
          }
        } catch (createErr) {
          console.warn(
            `Impossibile creare esercizio "${cleanName}":`,
            createErr
          );
        }

        if (catalog[0]?.id) {
          return catalog[0].id;
        }

        throw new Error(
          `Impossibile risolvere l'esercizio "${cleanName}" dal catalogo.`
        );
      };

      // Raggruppa per giorno con orderIndex sequenziale
      const daysMap: Record<string, ImportedExercisePayload[]> = {};
      for (const row of parsedData) {
        const dayName = String(row.day || 'Giorno A').trim() || 'Giorno A';
        if (!daysMap[dayName]) daysMap[dayName] = [];
        const exerciseId = await resolveExerciseId(row.exercise || 'Esercizio');
        daysMap[dayName].push({
          exerciseId,
          orderIndex: daysMap[dayName].length + 1,
          sets: Math.min(50, Math.max(1, Math.round(Number(row.sets) || 3))),
          repsTarget: String(row.reps || '8-12'),
          weightTarget: row.weight ? String(row.weight) : undefined,
          restSeconds: 90,
        });
      }

      const workoutDays = Object.keys(daysMap).map((dayName, idx) => ({
        name: dayName,
        orderIndex: idx + 1,
        exercises: daysMap[dayName],
      }));

      await apiClient.post('/workout/plans', {
        name: 'Nuova Scheda Importata',
        isActive: true,
        workoutDays,
      });

      await fetchWorkouts();
      setSuccessMessage('Scheda CSV importata e attivata con successo.');
    } catch (err: unknown) {
      console.error('Failed to save imported workout plan:', err);
      setErrorMessage(
        extractApiError(
          err,
          'Errore durante il salvataggio della scheda importata.'
        )
      );
      throw err;
    }
  };

  const handleAiPlanGenerated = async () => {
    await fetchWorkouts();
    setShowAiLink(true);
    setSuccessMessage(
      'Bozza generata dal Coach AI! Puoi rivederla e attivarla dalla sezione Coach AI.'
    );
  };

  return (
    <AppLayout breadcrumbs={['HaruKaizen', 'Allenamenti']}>
      <div className="flex flex-col gap-6 max-w-6xl mx-auto pb-12">
        {errorMessage && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0 text-error" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-[11px] font-semibold hover:underline cursor-pointer shrink-0"
            >
              Chiudi
            </button>
          </div>
        )}

        {successMessage && (
          <div className="p-3.5 rounded-xl bg-primary/10 border border-primary/25 text-primary text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={16} className="shrink-0" />
              <span>{successMessage}</span>
              {showAiLink && (
                <Link
                  href="/insights"
                  className="font-semibold underline hover:text-primary-container"
                >
                  Vai a Coach AI
                </Link>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setSuccessMessage(null);
                setShowAiLink(false);
              }}
              className="text-[11px] font-semibold hover:underline cursor-pointer shrink-0"
            >
              Chiudi
            </button>
          </div>
        )}

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-on-surface flex items-center gap-2.5">
              <span>Schede di Allenamento</span>
              <Dumbbell size={22} className="text-primary shrink-0" />
            </h1>
            <p className="text-sm text-on-surface-variant mt-1">
              Organizza la tua routine settimanale e segui la progressione dei carichi
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="flex items-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Plus size={16} /> Nuova scheda
            </button>
            <button
              type="button"
              onClick={() => router.push('/workouts/live')}
              className="flex items-center gap-2 px-4 py-2.5 bg-secondary-container hover:bg-secondary/20 text-on-secondary-container border border-secondary/30 rounded-xl text-xs font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Play size={15} className="fill-current" /> Avvia Sessione Live
            </button>
            {isAdvanced && (
              <>
                <button
                  type="button"
                  onClick={() => setIsGenerateModalOpen(true)}
                  className="flex items-center gap-2 px-4 py-2.5 bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant rounded-xl text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                >
                  <Sparkles size={15} className="text-primary" /> Genera con AI
                </button>
                <button
                  type="button"
                  onClick={() => setIsSmartImportOpen(true)}
                  className="flex items-center gap-2 px-4 py-2.5 bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant rounded-xl text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                >
                  <FileSpreadsheet size={15} className="text-primary" /> Importa CSV
                </button>
                <button
                  type="button"
                  onClick={() => setIsPortabilityModalOpen(true)}
                  className="flex items-center gap-2 px-4 py-2.5 bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant rounded-xl text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                >
                  <UploadCloud size={15} className="text-primary" /> Importa o Esporta
                </button>
              </>
            )}
          </div>
        </div>

        {/* Schede Utente */}
        {loading ? (
          <div className="p-8 text-center bg-surface-container-low border border-outline-variant rounded-2xl text-on-surface-variant text-xs animate-pulse shadow-sm">
            Caricamento schede di allenamento...
          </div>
        ) : plans.length === 0 ? (
          <div className="p-8 text-center bg-surface-container-low border border-outline-variant rounded-2xl text-on-surface-variant text-xs shadow-sm flex flex-col items-center gap-3">
            <p>
              Nessuna scheda presente. Crea una nuova scheda manuale, genera una bozza con il Coach AI o importa un file CSV.
            </p>
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Plus size={15} /> Crea la tua prima scheda
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {plans.map((plan) => {
              const isOwnPlan = Boolean(
                plan.userId && (!user?.id || plan.userId === user.id)
              );
              const isDraft = Boolean(
                plan.isAiIsolated || plan.origin === 'AI_DRAFT'
              );
              const sortedDays = [...(plan.workoutDays || [])].sort(
                (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)
              );

              return (
                <div
                  key={plan.id}
                  className={`bg-surface-container-low border rounded-2xl p-5 flex flex-col justify-between shadow-sm transition-colors ${
                    plan.isActive ? 'border-primary/60' : 'border-outline-variant'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <h3 className="font-semibold text-on-surface text-base leading-snug">
                        {plan.name}
                      </h3>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {plan.isActive && (
                          <span className="text-[11px] font-semibold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full border border-primary/25">
                            Attiva
                          </span>
                        )}
                        {isDraft && (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container border border-tertiary/30">
                            Bozza AI
                          </span>
                        )}
                        {!isOwnPlan && plan.isPublic && (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-surface-container text-on-surface-variant border border-outline-variant">
                            Pubblica
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-on-surface-variant mb-4 tabular-nums">
                      {sortedDays.length} Giorni di Allenamento
                    </p>

                    <div className="flex flex-col gap-2">
                      {sortedDays.map((d, idx) => (
                        <div
                          key={d.id ?? `${plan.id}-day-${idx}`}
                          className="text-xs bg-surface-container p-2.5 rounded-xl border border-outline-variant/70 text-on-surface flex items-center justify-between gap-2"
                        >
                          <span className="font-medium truncate">{d.name}</span>
                          <span className="text-on-surface-variant shrink-0 tabular-nums">
                            {d.exercises?.length || 0} esercizi
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="mt-5 pt-4 border-t border-outline-variant/70 flex flex-col gap-2">
                    {confirmDeleteId === plan.id ? (
                      <div className="p-3 rounded-xl bg-error-container/70 border border-error/30 space-y-2.5 text-xs">
                        <p className="font-semibold text-on-error-container">
                          Eliminare la scheda &quot;{plan.name}&quot;?
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={deletingPlanId === plan.id}
                            className="px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-on-surface font-medium transition-colors cursor-pointer"
                          >
                            Annulla
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePlan(plan.id)}
                            disabled={deletingPlanId === plan.id}
                            className="px-3 py-1.5 rounded-lg bg-error hover:bg-error/90 text-on-error font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          >
                            {deletingPlanId === plan.id && (
                              <Loader2 size={12} className="animate-spin" />
                            )}
                            <span>Conferma</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {plan.isActive ? (
                          <button
                            type="button"
                            onClick={() => router.push('/workouts/live')}
                            className="w-full py-2 bg-primary/10 hover:bg-primary/15 border border-primary/30 text-primary rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Play size={13} className="fill-current" />
                            <span>Avvia</span>
                          </button>
                        ) : (
                          isOwnPlan && (
                            <button
                              type="button"
                              onClick={() => void handleActivatePlan(plan.id)}
                              disabled={activatingPlanId === plan.id}
                              className="w-full py-2 bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                            >
                              {activatingPlanId === plan.id ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : (
                                <Check size={13} className="text-primary" />
                              )}
                              <span>Attiva</span>
                            </button>
                          )
                        )}

                        {isOwnPlan && (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(plan)}
                              className="py-2 px-3 bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Pencil size={13} className="text-primary" />
                              <span>Modifica</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(plan.id)}
                              className="py-2 px-3 bg-surface-container hover:bg-error-container/70 border border-outline-variant hover:border-error/30 text-on-surface-variant hover:text-error rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Trash2 size={13} />
                              <span>Elimina</span>
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Heatmap Volume Muscolare MEV / MAV / MRV */}
        <MuscleVolumeHeatmapPanel plans={plans} />

        {/* Record Personali e Progressione Esercizi */}
        <ExerciseProgressionPanel />

        {/* Storico Recente Sessioni */}
        <div className="bg-surface-container-low border border-outline-variant p-5 sm:p-6 rounded-2xl shadow-sm">
          <h3 className="text-sm font-semibold text-on-surface mb-1">
            Storico Sessioni Concluse
          </h3>
          <p className="text-xs text-on-surface-variant mb-4">
            Registro delle ultime sessioni con durata e calorie stimate
          </p>

          {logs.length === 0 ? (
            <p className="text-xs text-on-surface-variant py-4 text-center italic">
              Nessuna sessione conclusa finora.
            </p>
          ) : (
            <div className="divide-y divide-outline-variant/60">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="py-3.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-on-surface truncate">
                      {log.dayNameSnapshot}
                    </p>
                    <p className="text-on-surface-variant mt-0.5 tabular-nums">
                      {new Date(log.createdAt).toLocaleDateString('it-IT')}
                    </p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p className="font-semibold text-primary">
                      {log.durationMinutes ?? 0} min
                    </p>
                    <p className="text-on-surface-variant">
                      {log.caloriesBurned ?? 0} kcal stimate
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <WorkoutPlanBuilderModal
          isOpen={isBuilderOpen}
          onClose={() => {
            setIsBuilderOpen(false);
            setEditingPlan(null);
          }}
          onSuccess={handleBuilderSuccess}
          initialPlan={editingPlan}
        />

        {isAdvanced && (
          <>
            <SmartImportModal
              isOpen={isSmartImportOpen}
              onClose={() => setIsSmartImportOpen(false)}
              title="Importa Scheda di Allenamento (CSV)"
              onSave={handleSaveImportedPlan}
            />

            <GeneratePlanModal
              isOpen={isGenerateModalOpen}
              onClose={() => setIsGenerateModalOpen(false)}
              onSuccess={handleAiPlanGenerated}
            />

            <CsvPortabilityModal
              isOpen={isPortabilityModalOpen}
              onClose={() => setIsPortabilityModalOpen(false)}
              initialTarget="WORKOUT_LOGS"
              onSuccess={fetchWorkouts}
            />
          </>
        )}
      </div>
    </AppLayout>
  );
}
