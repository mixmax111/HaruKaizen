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
    <AppLayout>
      <div className="flex flex-col gap-6">
        {errorMessage && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
              Schede di Allenamento <Dumbbell size={22} className="text-pink-400" />
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Organizza la tua routine settimanale e monitora il progressive overload
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => (window.location.href = '/workouts/live')}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-semibold shadow-lg shadow-emerald-500/20 transition cursor-pointer"
            >
              <Play size={15} className="fill-current" /> Live Gym Logger
            </button>
            <button
              onClick={() => setIsPortabilityModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold shadow transition cursor-pointer"
            >
              <UploadCloud size={15} className="text-emerald-400" /> Importa CSV/XLSX & Template
            </button>
            <button
              onClick={() => setIsModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2 bg-pink-500 hover:bg-pink-600 text-white rounded-xl text-xs font-semibold shadow-lg shadow-pink-500/20 transition cursor-pointer"
            >
              <Plus size={16} /> Nuova Scheda / CSV
            </button>
          </div>
        </div>

        {/* Schede Utente */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className={`bg-[#131b26] border rounded-2xl p-5 flex flex-col justify-between transition ${
                plan.isActive ? 'border-pink-500/40 shadow-lg shadow-pink-500/5' : 'border-[#1f2b3d]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-slate-100 text-base">{plan.name}</h3>
                  {plan.isActive && (
                    <span className="text-[10px] uppercase font-bold text-pink-400 bg-pink-500/10 px-2.5 py-1 rounded-full border border-pink-500/20">
                      Attiva
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mb-4">
                  {plan.workoutDays?.length || 0} Giorni di Allenamento
                </p>

                <div className="flex flex-col gap-2">
                  {plan.workoutDays?.map((d: any) => (
                    <div key={d.id} className="text-xs bg-[#0b0f17] p-2.5 rounded-xl border border-slate-800 text-slate-300">
                      <span className="font-semibold text-slate-200">{d.name}</span>
                      <span className="text-slate-500 ml-2">({d.exercises?.length || 0} esercizi)</span>
                    </div>
                  ))}
                </div>
              </div>

              {!plan.isActive && (
                <button
                  onClick={() => handleActivatePlan(plan.id)}
                  className="mt-5 w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium transition"
                >
                  Imposta come Attiva
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Storico Recente Sessioni */}
        <div className="bg-[#131b26] border border-[#1f2b3d] p-6 rounded-2xl mt-4">
          <h3 className="text-sm font-bold text-slate-200 mb-1">Storico Sessioni Concluse</h3>
          <p className="text-xs text-slate-400 mb-4">Registro delle ultime esecuzioni con carichi e volume</p>

          <div className="divide-y divide-slate-800">
            {logs.map((log) => (
              <div key={log.id} className="py-3.5 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-slate-200">{log.dayNameSnapshot}</p>
                  <p className="text-slate-500 mt-0.5">{new Date(log.createdAt).toLocaleDateString('it-IT')}</p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-pink-400">{log.durationMinutes} min</p>
                  <p className="text-slate-500">{log.caloriesBurned} kcal bruciate</p>
                </div>
              </div>
            ))}
          </div>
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
