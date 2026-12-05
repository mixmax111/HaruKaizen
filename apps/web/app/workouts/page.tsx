'use client';

import React, { useEffect, useState } from 'react';
import { AppLayout } from '../../components/layout/app-layout';
import { apiClient } from '../../lib/api';
import { Dumbbell, Plus, Play, UploadCloud, AlertCircle } from 'lucide-react';
import { SmartImportModal } from '../../components/modals/smart-import-modal';
import { CsvPortabilityModal } from '../../components/portability/CsvPortabilityModal';

export default function WorkoutsPage() {
  const [plans, setPlans] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPortabilityModalOpen, setIsPortabilityModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchWorkouts = async () => {
    try {
      const [plansRes, logsRes] = await Promise.all([
        apiClient.get('/workout/plans'),
        apiClient.get('/workout/logs'),
      ]);
      setErrorMessage(null);
      setPlans(plansRes.data?.data || plansRes.data || []);
      setLogs(logsRes.data?.data || logsRes.data || []);
    } catch (err: any) {
      console.error('Failed to fetch workouts:', err);
      setErrorMessage(
        err?.response?.data?.message ||
          err?.message ||
          'Impossibile caricare le schede di allenamento.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchWorkouts();
  }, []);

  const handleActivatePlan = async (planId: string) => {
    setErrorMessage(null);
    try {
      await apiClient.post(`/workout/plans/${planId}/activate`);
      await fetchWorkouts();
    } catch (err: any) {
      console.error('Failed to activate workout plan:', err);
      setErrorMessage(
        err?.response?.data?.message ||
          err?.message ||
          'Errore durante l\'attivazione della scheda.'
      );
    }
  };

  const handleSaveImportedPlan = async (parsedData: any[]) => {
    setErrorMessage(null);
    try {
      const exercisesRes = await apiClient.get('/exercises');
      const catalog: Array<{ id: string; name: string }> =
        exercisesRes.data?.data || exercisesRes.data || [];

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
          const created = createdRes.data?.data || createdRes.data;
          if (created?.id) {
            exerciseLookup.set(normalized, created.id);
            catalog.push({ id: created.id, name: created.name || cleanName });
            return created.id;
          }
        } catch (createErr) {
          console.warn(`Impossibile creare esercizio "${cleanName}":`, createErr);
        }

        if (catalog[0]?.id) {
          return catalog[0].id;
        }

        throw new Error(
          `Impossibile risolvere l'esercizio "${cleanName}" dal catalogo.`
        );
      };

      // Raggruppa per giorno con orderIndex sequenziale
      const daysMap: Record<string, any[]> = {};
      for (const row of parsedData) {
        const dayName = String(row.day || 'Giorno A').trim() || 'Giorno A';
        if (!daysMap[dayName]) daysMap[dayName] = [];
        const exerciseId = await resolveExerciseId(row.exercise);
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
    } catch (err: any) {
      console.error('Failed to save imported workout plan:', err);
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Errore durante il salvataggio della scheda importata.';
      setErrorMessage(msg);
      throw err;
    }
  };

  return (
    <AppLayout breadcrumbs={['HaruKaizen', 'Allenamenti']}>
      <div className="flex flex-col gap-6 max-w-6xl mx-auto pb-12">
        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0 text-error" />
            <span>{errorMessage}</span>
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
              onClick={() => (window.location.href = '/workouts/live')}
              className="flex items-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Play size={15} className="fill-current" /> Avvia Sessione Live
            </button>
            <button
              type="button"
              onClick={() => setIsPortabilityModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant rounded-xl text-xs font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <UploadCloud size={15} className="text-primary" /> Importa o Esporta
            </button>
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-secondary-container hover:bg-secondary/20 text-on-secondary-container border border-secondary/30 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus size={16} /> Nuova Scheda
            </button>
          </div>
        </div>

        {/* Schede Utente */}
        {loading ? (
          <div className="p-8 text-center bg-surface-container-low border border-outline-variant rounded-2xl text-on-surface-variant text-xs animate-pulse shadow-sm">
            Caricamento schede di allenamento...
          </div>
        ) : plans.length === 0 ? (
          <div className="p-8 text-center bg-surface-container-low border border-outline-variant rounded-2xl text-on-surface-variant text-xs shadow-sm">
            Nessuna scheda presente. Crea una nuova scheda o importa un file CSV o Excel per iniziare.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className={`bg-surface-container-low border rounded-2xl p-5 flex flex-col justify-between shadow-sm transition-colors ${
                  plan.isActive ? 'border-primary/60' : 'border-outline-variant'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="font-semibold text-on-surface text-base">{plan.name}</h3>
                    {plan.isActive && (
                      <span className="text-[11px] font-semibold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full border border-primary/25 shrink-0">
                        Attiva
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-on-surface-variant mb-4 tabular-nums">
                    {plan.workoutDays?.length || 0} Giorni di Allenamento
                  </p>

                  <div className="flex flex-col gap-2">
                    {plan.workoutDays?.map((d: any) => (
                      <div
                        key={d.id}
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

                {!plan.isActive && (
                  <button
                    type="button"
                    onClick={() => handleActivatePlan(plan.id)}
                    className="mt-5 w-full py-2.5 bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface rounded-xl text-xs font-medium transition-colors cursor-pointer"
                  >
                    Imposta come Attiva
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Storico Recente Sessioni */}
        <div className="bg-surface-container-low border border-outline-variant p-5 sm:p-6 rounded-2xl mt-2 shadow-sm">
          <h3 className="text-sm font-semibold text-on-surface mb-1">Storico Sessioni Concluse</h3>
          <p className="text-xs text-on-surface-variant mb-4">Registro delle ultime sessioni con durata e calorie stimate</p>

          {logs.length === 0 ? (
            <p className="text-xs text-on-surface-variant py-4 text-center italic">
              Nessuna sessione conclusa finora.
            </p>
          ) : (
            <div className="divide-y divide-outline-variant/60">
              {logs.map((log) => (
                <div key={log.id} className="py-3.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-on-surface truncate">{log.dayNameSnapshot}</p>
                    <p className="text-on-surface-variant mt-0.5 tabular-nums">
                      {new Date(log.createdAt).toLocaleDateString('it-IT')}
                    </p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p className="font-semibold text-primary">{log.durationMinutes} min</p>
                    <p className="text-on-surface-variant">{log.caloriesBurned ?? 0} kcal stimate</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <SmartImportModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          title="Crea Nuova Scheda di Allenamento"
          onSave={handleSaveImportedPlan}
        />

        <CsvPortabilityModal
          isOpen={isPortabilityModalOpen}
          onClose={() => setIsPortabilityModalOpen(false)}
          initialTarget="WORKOUT_LOGS"
          onSuccess={fetchWorkouts}
        />
      </div>
    </AppLayout>
  );
}
