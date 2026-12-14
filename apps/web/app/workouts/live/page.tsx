'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { AppLayout } from '../../../components/layout/app-layout';
import { apiClient, getApiErrorMessage } from '../../../lib/api';
import { useAuth } from '../../../lib/auth-context';
import { useExperienceMode } from '../../../lib/experience-mode-context';
import {
  calculateWorkoutExpenditure,
  getCalorieEstimateEligibility,
  isEligibleForCalorieEstimate,
  resolveUserWeightKg,
  BiomechanicalSetInput,
  MeasurementRecord,
} from '@harukaizen/shared';
import {
  Dumbbell,
  Play,
  Check,
  CheckCircle2,
  Plus,
  Timer,
  Pause,
  Trophy,
  Search,
  X,
  Loader2,
  ArrowLeft,
} from 'lucide-react';

type SetType = 'WARMUP' | 'WORKING' | 'DROPSET' | 'FAILURE';

interface SetRowState {
  id?: string;
  clientSideId: string;
  setOrder: number;
  setType: SetType;
  weightKg: number;
  repsCompleted: number;
  rpe?: number;
  isSaved: boolean;
}

interface ExerciseItem {
  id: string;
  name: string;
  category: string;
  primaryMuscleGroup: string;
  equipment?: string;
}

interface LivePrescribedExercise {
  exerciseId?: string;
  exercise?: {
    id?: string;
    name?: string;
  };
  notes?: string | null;
  sets?: number;
  weightTargetKg?: number;
  repsTarget?: string;
  rpeTarget?: number;
  restSeconds?: number;
}

interface LiveWorkoutDay {
  id: string;
  name: string;
  exercises?: LivePrescribedExercise[];
}

interface LiveWorkoutPlan {
  id: string;
  name: string;
  isActive?: boolean;
  workoutDays?: LiveWorkoutDay[];
}

interface WorkoutLogSetApi {
  id?: string;
  clientSideId?: string;
  setOrder?: number;
  setType?: string;
  weightKg?: number;
  repsCompleted?: number;
  rpe?: number | null;
}

interface WorkoutLogExerciseApi {
  id: string;
  exerciseId?: string;
  exerciseNameSnapshot: string;
  isExtraExercise?: boolean;
  notes?: string | null;
  logSets?: WorkoutLogSetApi[];
}

interface WorkoutLogApi {
  id: string;
  planId?: string;
  dayNameSnapshot?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  logExercises?: WorkoutLogExerciseApi[];
}

interface ActiveLogExercise {
  id: string; // WorkoutLogExercise ID
  exerciseId?: string;
  exerciseNameSnapshot: string;
  isExtraExercise: boolean;
  notes?: string;
  restSeconds?: number;
  sets: SetRowState[];
}

interface ActiveWorkoutSession {
  id: string;
  planId?: string;
  dayNameSnapshot: string;
  startedAt: string;
  exercises: ActiveLogExercise[];
}

function playRestChime(ctxRef: React.MutableRefObject<AudioContext | null>) {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextClass) return;

    if (!ctxRef.current || ctxRef.current.state === 'closed') {
      ctxRef.current = new AudioContextClass();
    }
    const ctx = ctxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime); // A5
    osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.3);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // Audio context non disponibile
  }
}

export default function LiveGymLoggerPage() {
  const router = useRouter();

  // Loading & State
  const [isLoading, setIsLoading] = useState(true);
  const [plans, setPlans] = useState<LiveWorkoutPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [selectedDayId, setSelectedDayId] = useState<string>('');
  const [customDayName, setCustomDayName] = useState<string>('Sessione Libera Hypertrophy');

  // Active Live Workout Session
  const [session, setSession] = useState<ActiveWorkoutSession | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Rest Timer HUD State
  const [restTimerSeconds, setRestTimerSeconds] = useState<number>(0);
  const [isRestTimerRunning, setIsRestTimerRunning] = useState(false);
  const restRemainingRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Exercise Catalog Modal for Extra Exercises
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [catalogExercises, setCatalogExercises] = useState<ExerciseItem[]>([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState<string>('ALL');

  // Auth & Profile state
  const { user } = useAuth();
  const { isAdvanced } = useExperienceMode();
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);

  // Session Finish Modal
  const [finishSummary, setFinishSummary] = useState<{
    durationMinutes: number;
    caloriesBurned: number | null;
    totalWorkingVolumeKg: number;
    totalSets: number;
  } | null>(null);

  // 1. Initial Data Fetch: Check for unfinished session or load plans
  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        setIsLoading(true);
        const [plansRes, logsRes, measRes] = await Promise.all([
          apiClient.get('/workout/plans').catch(() => ({ data: { data: [] } })),
          apiClient.get('/workout/logs').catch(() => ({ data: { data: [] } })),
          apiClient.get('/measurements').catch(() => ({ data: { data: [] } })),
        ]);

        if (!mounted) return;

        const measData = (measRes.data?.data ?? measRes.data ?? []) as MeasurementRecord[];
        if (Array.isArray(measData)) {
          setMeasurements(measData);
        }

        const rawPlans = plansRes.data?.data ?? plansRes.data ?? [];
        const availablePlans = Array.isArray(rawPlans) ? (rawPlans as LiveWorkoutPlan[]) : [];
        setPlans(availablePlans);

        // Seleziona di default il piano attivo se presente
        const activePlan = availablePlans.find((p) => p.isActive) || availablePlans[0];
        if (activePlan) {
          setSelectedPlanId(activePlan.id);
          if (activePlan.workoutDays && activePlan.workoutDays.length > 0) {
            setSelectedDayId(activePlan.workoutDays[0].id);
          }
        }

        // Verifica se c'è una sessione ancora aperta (senza finishedAt)
        const rawLogs = logsRes.data?.data ?? logsRes.data ?? [];
        const allLogs = Array.isArray(rawLogs) ? (rawLogs as WorkoutLogApi[]) : [];
        const unfinished = allLogs.find((l) => !l.finishedAt);

        if (unfinished) {
          // Ricostruisci lo stato della sessione attiva
          const fullSessionRes = await apiClient.get(`/workout/logs/${unfinished.id}`);
          const logData = (fullSessionRes.data?.data ?? fullSessionRes.data) as WorkoutLogApi;

          const restoredExercises: ActiveLogExercise[] = (logData.logExercises || []).map((le) => {
            const sets: SetRowState[] = (le.logSets || []).map((s, idx) => ({
              id: s.id,
              clientSideId: s.clientSideId || crypto.randomUUID(),
              setOrder: s.setOrder || idx + 1,
              setType: (s.setType as SetType) || 'WORKING',
              weightKg: Number(s.weightKg) || 0,
              repsCompleted: Number(s.repsCompleted) || 0,
              rpe: s.rpe ? Number(s.rpe) : undefined,
              isSaved: true,
            }));

            // Se non ci sono set salvati, aggiungi una riga vuota
            if (sets.length === 0) {
              sets.push({
                clientSideId: crypto.randomUUID(),
                setOrder: 1,
                setType: 'WORKING',
                weightKg: 0,
                repsCompleted: 10,
                rpe: 8,
                isSaved: false,
              });
            }

            return {
              id: le.id,
              exerciseId: le.exerciseId,
              exerciseNameSnapshot: le.exerciseNameSnapshot,
              isExtraExercise: Boolean(le.isExtraExercise),
              notes: le.notes || '',
              restSeconds: 90,
              sets,
            };
          });

          setSession({
            id: logData.id,
            planId: logData.planId,
            dayNameSnapshot: logData.dayNameSnapshot || 'Allenamento Live',
            startedAt: logData.startedAt || new Date().toISOString(),
            exercises: restoredExercises,
          });

          // Calcola secondi trascorsi
          if (logData.startedAt) {
            const startMs = new Date(logData.startedAt).getTime();
            const nowMs = Date.now();
            setElapsedSeconds(Math.max(0, Math.floor((nowMs - startMs) / 1000)));
          }
        }
      } catch (err) {
        console.error('Errore inizializzazione live logger:', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    init();
    return () => {
      mounted = false;
    };
  }, []);

  // 2. Timer allenamento continuo (derivato da startedAt per evitare drift o reset)
  const sessionId = session?.id;
  const sessionStartedAt = session?.startedAt;
  useEffect(() => {
    if (!sessionId || !sessionStartedAt) return;
    const startMs = Date.parse(sessionStartedAt);
    if (Number.isNaN(startMs)) return;

    const updateElapsed = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };

    const initialTick = setTimeout(updateElapsed, 0);
    const interval = setInterval(updateElapsed, 1000);
    return () => {
      clearTimeout(initialTick);
      clearInterval(interval);
    };
  }, [sessionId, sessionStartedAt]);

  // 3. Rest Timer Countdown & Audio Feedback
  useEffect(() => {
    if (!isRestTimerRunning) return;
    if (restRemainingRef.current <= 0) {
      const timer = setTimeout(() => setIsRestTimerRunning(false), 0);
      return () => clearTimeout(timer);
    }

    const interval = setInterval(() => {
      const next = Math.max(0, restRemainingRef.current - 1);
      restRemainingRef.current = next;
      setRestTimerSeconds(next);
      if (next <= 0) {
        clearInterval(interval);
        setIsRestTimerRunning(false);
        playRestChime(audioCtxRef);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isRestTimerRunning]);

  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const startRestTimer = (seconds: number = 90) => {
    restRemainingRef.current = seconds;
    setRestTimerSeconds(seconds);
    setIsRestTimerRunning(true);
  };

  // 4. Avvia Nuova Sessione Live
  const handleStartSession = async () => {
    try {
      setIsLoading(true);

      const chosenPlan = plans.find((p) => p.id === selectedPlanId);
      const chosenDay = chosenPlan?.workoutDays?.find((d) => d.id === selectedDayId);
      const dayName = chosenDay?.name || customDayName;

      // 1. Crea la sessione su backend
      const res = await apiClient.post('/workout/logs/start', {
        planId: selectedPlanId || undefined,
        dayNameSnapshot: dayName,
        date: new Date().toISOString(),
      });

      const newLog = (res.data?.data ?? res.data) as WorkoutLogApi;
      const initialExercises: ActiveLogExercise[] = [];

      // 2. Se ci sono esercizi prescritti nel giorno scelto, popolali
      if (chosenDay && chosenDay.exercises && chosenDay.exercises.length > 0) {
        for (const prescribed of chosenDay.exercises) {
          const exRes = await apiClient.post(`/workout/logs/${newLog.id}/exercises`, {
            exerciseId: prescribed.exerciseId || prescribed.exercise?.id,
            exerciseNameSnapshot: prescribed.exercise?.name || 'Esercizio Prescritto',
            notes: prescribed.notes || '',
            isExtraExercise: false,
          });
          const createdEx = (exRes.data?.data ?? exRes.data) as WorkoutLogExerciseApi;

          const setsCount = prescribed.sets || 3;
          const initialSets: SetRowState[] = [];
          for (let i = 1; i <= setsCount; i++) {
            initialSets.push({
              clientSideId: crypto.randomUUID(),
              setOrder: i,
              setType: 'WORKING',
              weightKg: prescribed.weightTargetKg || 0,
              repsCompleted: parseInt(prescribed.repsTarget || '10', 10) || 10,
              rpe: prescribed.rpeTarget || 8,
              isSaved: false,
            });
          }

          initialExercises.push({
            id: createdEx.id,
            exerciseId: prescribed.exerciseId || prescribed.exercise?.id,
            exerciseNameSnapshot: prescribed.exercise?.name || 'Esercizio Prescritto',
            isExtraExercise: false,
            notes: prescribed.notes || '',
            restSeconds: prescribed.restSeconds || 90,
            sets: initialSets,
          });
        }
      }

      setSession({
        id: newLog.id,
        planId: selectedPlanId || undefined,
        dayNameSnapshot: dayName,
        startedAt: newLog.startedAt || new Date().toISOString(),
        exercises: initialExercises,
      });

      setElapsedSeconds(0);
    } catch (err: unknown) {
      alert(`Errore avvio sessione: ${getApiErrorMessage(err, 'Impossibile avviare il workout')}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 5. Apri Modale Catalogo Esercizi (Fuori Scheda)
  const handleOpenCatalog = async () => {
    setIsCatalogOpen(true);
    if (catalogExercises.length === 0) {
      try {
        const res = await apiClient.get('/exercises');
        const list = (res.data?.data ?? res.data ?? []) as ExerciseItem[];
        setCatalogExercises(Array.isArray(list) ? list : []);
      } catch (err) {
        console.error('Errore recupero catalogo esercizi:', err);
      }
    }
  };

  // 6. Aggiungi Esercizio Extra alla Sessione
  const handleAddExtraExercise = async (exercise: ExerciseItem) => {
    if (!session) return;
    try {
      const res = await apiClient.post(`/workout/logs/${session.id}/exercises`, {
        exerciseId: exercise.id,
        exerciseNameSnapshot: exercise.name,
        notes: '',
        isExtraExercise: true,
      });

      const createdEx = (res.data?.data ?? res.data) as WorkoutLogExerciseApi;

      const newEx: ActiveLogExercise = {
        id: createdEx.id,
        exerciseId: exercise.id,
        exerciseNameSnapshot: exercise.name,
        isExtraExercise: true,
        notes: '',
        restSeconds: 90,
        sets: [
          {
            clientSideId: crypto.randomUUID(),
            setOrder: 1,
            setType: 'WORKING',
            weightKg: 0,
            repsCompleted: 10,
            rpe: 8,
            isSaved: false,
          },
        ],
      };

      setSession((prev) => (prev ? { ...prev, exercises: [...prev.exercises, newEx] } : null));
      setIsCatalogOpen(false);
    } catch (err: unknown) {
      alert(`Errore aggiunta esercizio: ${getApiErrorMessage(err, 'Riprova')}`);
    }
  };

  // 7. Modifica Campi di un Set
  const handleUpdateSetField = <K extends keyof SetRowState>(
    exerciseIndex: number,
    setIndex: number,
    field: K,
    value: SetRowState[K]
  ) => {
    if (!session) return;
    setSession((prev) => {
      if (!prev) return null;
      const newExercises = [...prev.exercises];
      const targetEx = { ...newExercises[exerciseIndex] };
      const newSets = [...targetEx.sets];
      newSets[setIndex] = {
        ...newSets[setIndex],
        [field]: value,
      };
      targetEx.sets = newSets;
      newExercises[exerciseIndex] = targetEx;
      return { ...prev, exercises: newExercises };
    });
  };

  // 8. Commit di una Serie (Salvataggio Idempotente & Avvio Rest Timer)
  const handleToggleCommitSet = async (exerciseIndex: number, setIndex: number) => {
    if (!session) return;
    const targetExercise = session.exercises[exerciseIndex];
    const targetSet = targetExercise.sets[setIndex];

    try {
      const payload = {
        orderIndex: targetSet.setOrder,
        setOrder: targetSet.setOrder,
        setType: targetSet.setType,
        weightKg: Number(targetSet.weightKg) || 0,
        repsCompleted: Number(targetSet.repsCompleted) || 0,
        rpe: targetSet.rpe ? Number(targetSet.rpe) : undefined,
        clientSideId: targetSet.clientSideId,
      };

      const res = await apiClient.post(`/workout/logs/exercises/${targetExercise.id}/sets`, payload);
      const savedSet = (res.data?.data ?? res.data) as { id?: string };

      // Aggiorna stato locale come salvato
      setSession((prev) => {
        if (!prev) return null;
        const newExercises = [...prev.exercises];
        const ex = { ...newExercises[exerciseIndex] };
        const sets = [...ex.sets];
        sets[setIndex] = {
          ...sets[setIndex],
          id: savedSet.id,
          isSaved: true,
        };
        ex.sets = sets;
        newExercises[exerciseIndex] = ex;
        return { ...prev, exercises: newExercises };
      });

      // Avvia timer di recupero (default 90 secondi o specifico)
      startRestTimer(targetExercise.restSeconds || 90);
    } catch (err: unknown) {
      alert(`Errore salvataggio serie: ${getApiErrorMessage(err, 'Verifica connessione')}`);
    }
  };

  // 9. Aggiungi Nuova Riga di Serie
  const handleAddSetRow = (exerciseIndex: number) => {
    if (!session) return;
    setSession((prev) => {
      if (!prev) return null;
      const newExercises = [...prev.exercises];
      const targetEx = { ...newExercises[exerciseIndex] };
      const prevSet = targetEx.sets[targetEx.sets.length - 1];

      const newSet: SetRowState = {
        clientSideId: crypto.randomUUID(),
        setOrder: targetEx.sets.length + 1,
        setType: isAdvanced && prevSet ? prevSet.setType : 'WORKING',
        weightKg: prevSet ? prevSet.weightKg : 0,
        repsCompleted: prevSet ? prevSet.repsCompleted : 10,
        rpe: isAdvanced && prevSet ? prevSet.rpe : 8,
        isSaved: false,
      };

      targetEx.sets = [...targetEx.sets, newSet];
      newExercises[exerciseIndex] = targetEx;
      return { ...prev, exercises: newExercises };
    });
  };

  // 10. Aggiorna Note Esercizio con Debounce o onBlur
  const handleSaveNotes = async (exerciseId: string, notes: string) => {
    try {
      await apiClient.patch(`/workout/logs/exercises/${exerciseId}/notes`, { notes });
    } catch (err) {
      console.error('Errore aggiornamento note:', err);
    }
  };

  // 11. Conclusione Sessione (POST /workout/logs/:id/finish)
  const handleFinishWorkout = async () => {
    if (!session) return;
    const confirmFinish = window.confirm(
      'Vuoi terminare la sessione di allenamento e consolidare il volume nel database?'
    );
    if (!confirmFinish) return;

    try {
      setIsLoading(true);
      const res = await apiClient.post(`/workout/logs/${session.id}/finish`);
      const finishData = (res.data?.data ?? res.data) as {
        summary?: {
          durationMinutes?: number;
          caloriesBurned?: number | null;
          totalWorkingVolumeKg?: number;
        };
      };

      // Conta totale serie completate
      let totalCompletedSets = 0;
      session.exercises.forEach((ex) => {
        totalCompletedSets += ex.sets.filter((s) => s.isSaved).length;
      });

      setFinishSummary({
        durationMinutes: finishData.summary?.durationMinutes || Math.max(1, Math.round(elapsedSeconds / 60)),
        caloriesBurned: finishData.summary?.caloriesBurned ?? null,
        totalWorkingVolumeKg: finishData.summary?.totalWorkingVolumeKg || calculateCurrentVolume(),
        totalSets: totalCompletedSets,
      });

      setSession(null);
      restRemainingRef.current = 0;
      setIsRestTimerRunning(false);
      setRestTimerSeconds(0);
    } catch (err: unknown) {
      alert(`Errore chiusura sessione: ${getApiErrorMessage(err, 'Riprova')}`);
    } finally {
      setIsLoading(false);
    }
  };

  // Calcolo volume totale corrente in tempo reale
  const calculateCurrentVolume = (): number => {
    if (!session) return 0;
    let vol = 0;
    session.exercises.forEach((ex) => {
      ex.sets.forEach((s) => {
        if (s.isSaved && s.setType !== 'WARMUP') {
          vol += (s.weightKg || 0) * (s.repsCompleted || 0);
        }
      });
    });
    return vol;
  };

  // Helper messaggio per idoneità stima calorie
  const getEligibilityMessage = (eligibility: string): string | null => {
    switch (eligibility) {
      case 'MINOR':
        return 'Stima non disponibile per minorenni';
      case 'AGE_UNKNOWN':
        return 'Data di nascita mancante nel profilo';
      case 'WEIGHT_UNKNOWN':
        return 'Misurazione peso mancante';
      default:
        return null;
    }
  };

  // Risoluzione pura fisiologica del peso utente (packages/shared)
  const weightResolution = useMemo(() => {
    return resolveUserWeightKg({
      measurements,
      workoutDate: sessionStartedAt ? new Date(sessionStartedAt) : new Date(),
    });
  }, [measurements, sessionStartedAt]);
  const userWeightKg = weightResolution.weightKg;

  // Stima fisiologica biomeccanica calorie bruciate in tempo reale
  const liveExpenditure = useMemo(() => {
    if (!session) return { caloriesBurned: null, grossCaloriesBurned: null, eligibility: 'AGE_UNKNOWN', eligibilityMessage: null, effectiveDurationMinutes: 0, totalVolumeKg: 0, weightWarning: null };
    const savedSets: BiomechanicalSetInput[] = [];
    session.exercises.forEach((ex) => {
      ex.sets.forEach((s) => {
        if (s.isSaved) {
          savedSets.push({
            setType: s.setType,
            repsCompleted: Number(s.repsCompleted) || 0,
            weightKg: Number(s.weightKg) || 0,
            rpe: s.rpe ? Number(s.rpe) : 8,
            restSeconds: ex.restSeconds || 90,
            exerciseName: ex.exerciseNameSnapshot,
          });
        }
      });
    });

    const eligibility = getCalorieEstimateEligibility({
      birthDate: user?.birthDate,
      weightKg: userWeightKg,
      referenceDate: session.startedAt ? new Date(session.startedAt) : new Date(),
    });

    const isEligible = isEligibleForCalorieEstimate(eligibility);

    const result = calculateWorkoutExpenditure({
      sets: savedSets,
      userWeightKg: userWeightKg || 75,
    });

    return {
      caloriesBurned: isEligible ? result.caloriesBurned : null,
      grossCaloriesBurned: isEligible ? result.grossCaloriesBurned : null,
      eligibility,
      eligibilityMessage: getEligibilityMessage(eligibility),
      weightWarning: weightResolution.weightWarning,
      effectiveDurationMinutes: result.effectiveDurationMinutes,
      totalVolumeKg: result.totalWorkingVolumeKg,
    };
  }, [session, user, userWeightKg, weightResolution.weightWarning]);

  // Formatta Secondi in MM:SS o HH:MM:SS
  const formatTime = (totalSec: number) => {
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds
        .toString()
        .padStart(2, '0')}`;
    }
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  };

  // Filtra catalogo esercizi per modale
  const filteredCatalog = useMemo(() => {
    return catalogExercises.filter((ex) => {
      const matchSearch =
        ex.name.toLowerCase().includes(catalogSearch.toLowerCase()) ||
        ex.primaryMuscleGroup?.toLowerCase().includes(catalogSearch.toLowerCase());
      const matchCat =
        catalogCategory === 'ALL' ||
        ex.category?.toLowerCase() === catalogCategory.toLowerCase() ||
        ex.primaryMuscleGroup?.toLowerCase() === catalogCategory.toLowerCase();
      return matchSearch && matchCat;
    });
  }, [catalogExercises, catalogSearch, catalogCategory]);

  return (
    <AppLayout breadcrumbs={['HaruKaizen', 'Allenamenti', 'Sessione Live']}>
      <div className="w-full flex flex-col gap-6 pb-20 max-w-5xl mx-auto">
        {/* SE NESSUNA SESSIONE ATTIVA: INTERFACCIA AVVIO */}
        {!session && !finishSummary && (
          <div className="bg-surface-container-low border border-outline-variant rounded-2xl p-5 sm:p-8 flex flex-col gap-6 shadow-sm animate-in fade-in">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
                    <Dumbbell className="w-6 h-6" />
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-semibold text-on-surface">
                    Sessione di Allenamento
                  </h1>
                </div>
                <p className="text-xs sm:text-sm text-on-surface-variant">
                  Registra le serie in tempo reale con timer di recupero e calcolo automatico del volume.
                </p>
              </div>

              <button
                type="button"
                onClick={() => router.push('/workouts')}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-outline-variant bg-surface-container text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors self-start cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Torna alle Schede</span>
              </button>
            </div>

            {/* Selezione Scheda & Giorno */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant block">
                  1. Scheda di Allenamento
                </label>
                <select
                  value={selectedPlanId}
                  onChange={(e) => {
                    setSelectedPlanId(e.target.value);
                    const chosen = plans.find((p) => p.id === e.target.value);
                    if (chosen?.workoutDays && chosen.workoutDays.length > 0) {
                      setSelectedDayId(chosen.workoutDays[0].id);
                    }
                  }}
                  className="w-full px-4 py-3 rounded-xl bg-surface-container border border-outline-variant text-on-surface text-sm focus:outline-none focus:border-primary font-medium"
                >
                  <option value="">Sessione libera (senza scheda)</option>
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name} {plan.isActive ? '• Attiva' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant block">
                  2. Routine del Giorno
                </label>
                {selectedPlanId ? (
                  <select
                    value={selectedDayId}
                    onChange={(e) => setSelectedDayId(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-surface-container border border-outline-variant text-on-surface text-sm focus:outline-none focus:border-primary font-medium"
                  >
                    {plans
                      .find((p) => p.id === selectedPlanId)
                      ?.workoutDays?.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.exercises?.length || 0} esercizi)
                        </option>
                      ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={customDayName}
                    onChange={(e) => setCustomDayName(e.target.value)}
                    placeholder="Nome sessione (es. Full Body, Parte Alta...)"
                    className="w-full px-4 py-3 rounded-xl bg-surface-container border border-outline-variant text-on-surface placeholder:text-outline text-sm focus:outline-none focus:border-primary"
                  />
                )}
              </div>
            </div>

            {/* Pulsante Avvio Sessione */}
            <div className="pt-4 border-t border-outline-variant flex items-center justify-end">
              <button
                type="button"
                onClick={handleStartSession}
                disabled={isLoading}
                className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-semibold text-sm transition-colors flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Preparazione sessione...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>Inizia Sessione</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* MODALE DI COMPLETAMENTO SESSIONE */}
        {finishSummary && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
            <div className="relative w-full max-w-md bg-surface-container border border-outline-variant text-on-surface rounded-2xl p-6 sm:p-8 text-center flex flex-col items-center gap-5 shadow-xl">
              <div className="w-16 h-16 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
                <Trophy className="w-8 h-8" />
              </div>

              <div>
                <span className="text-xs uppercase tracking-wider text-primary font-semibold">
                  Sessione Conclusa
                </span>
                <h2 className="font-display text-2xl font-semibold text-on-surface mt-1">
                  Ottimo lavoro!
                </h2>
                <p className="text-xs text-on-surface-variant mt-1">
                  Tutti i dati della sessione sono stati salvati nel tuo diario.
                </p>
              </div>

              {/* Grid Riepilogo Metric */}
              <div className="grid grid-cols-2 gap-3 w-full py-1">
                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant">
                  <span className="text-[11px] font-medium text-on-surface-variant block">
                    Durata
                  </span>
                  <span className="text-lg font-bold text-on-surface tabular-nums">
                    {finishSummary.durationMinutes} min
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant">
                  <span className="text-[11px] font-medium text-on-surface-variant block">
                    Volume Totale
                  </span>
                  <span className="text-lg font-bold text-primary tabular-nums">
                    {finishSummary.totalWorkingVolumeKg.toLocaleString()} kg
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant">
                  <span
                    className={`text-[11px] font-medium text-on-surface-variant block ${
                      isAdvanced ? 'cursor-help' : ''
                    }`}
                    title={
                      isAdvanced
                        ? 'Valore stimato al netto del metabolismo basale (formula ACSM)'
                        : undefined
                    }
                  >
                    {isAdvanced ? 'Calorie attive (stima) ⓘ' : 'Calorie attive'}
                  </span>
                  <span className="text-lg font-bold text-on-secondary-container tabular-nums">
                    {finishSummary.caloriesBurned !== null
                      ? `~${finishSummary.caloriesBurned} kcal`
                      : '— kcal'}
                  </span>
                  {isAdvanced && (
                    <span className="text-[10px] text-on-surface-variant block mt-0.5">
                      Al netto del metabolismo basale
                      {liveExpenditure.grossCaloriesBurned !== null
                        ? ` · Lordo ~${liveExpenditure.grossCaloriesBurned} kcal`
                        : ''}
                    </span>
                  )}
                  {finishSummary.caloriesBurned === null && liveExpenditure.eligibilityMessage && (
                    <span className="text-[10px] text-on-tertiary-container block mt-0.5">
                      {liveExpenditure.eligibilityMessage}
                    </span>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant">
                  <span className="text-[11px] font-medium text-on-surface-variant block">
                    Serie Completate
                  </span>
                  <span className="text-lg font-bold text-on-tertiary-container tabular-nums">
                    {finishSummary.totalSets} serie
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 w-full mt-1">
                <button
                  type="button"
                  onClick={() => router.push('/dashboard')}
                  className="w-full py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors shadow-sm cursor-pointer"
                >
                  Torna alla Panoramica
                </button>
                <button
                  type="button"
                  onClick={() => router.push('/workouts')}
                  className="w-full py-3 rounded-xl bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                >
                  Vedi Schede e Storico
                </button>
              </div>
            </div>
          </div>
        )}

        {/* INTERFACCIA LIVE RUNNING SESSION */}
        {session && (
          <>
            {/* Top Bar Sessione (Sticky Header Live) */}
            <div className="sticky top-18 z-30 bg-surface-container-low/95 backdrop-blur-md border border-outline-variant rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse shrink-0" />
                  <h2 className="font-display text-base sm:text-lg font-semibold text-on-surface truncate">
                    {session.dayNameSnapshot}
                  </h2>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-on-surface-variant mt-1 flex-wrap tabular-nums">
                  <span>
                    Tempo: <strong className="text-on-surface">{formatTime(elapsedSeconds)}</strong>
                  </span>
                  <span>•</span>
                  <span>
                    Volume: <strong className="text-primary">{calculateCurrentVolume().toLocaleString()} kg</strong>
                  </span>
                  <span>•</span>
                  <span>
                    Calorie attive:{' '}
                    <strong
                      className={`text-on-secondary-container font-semibold ${
                        isAdvanced ? 'cursor-help' : ''
                      }`}
                      title={
                        isAdvanced
                          ? 'Valore stimato al netto del metabolismo basale (formula ACSM)'
                          : undefined
                      }
                    >
                      {liveExpenditure.caloriesBurned !== null
                        ? `~${liveExpenditure.caloriesBurned} kcal`
                        : '— kcal'}
                    </strong>
                    {isAdvanced && liveExpenditure.grossCaloriesBurned !== null && (
                      <span className="text-[11px] text-on-surface-variant ml-1">
                        (lordo ~{liveExpenditure.grossCaloriesBurned} kcal · {liveExpenditure.effectiveDurationMinutes}m attivi)
                      </span>
                    )}
                    {liveExpenditure.caloriesBurned === null && liveExpenditure.eligibilityMessage && (
                      <span className="text-[11px] text-on-tertiary-container ml-1">
                        ({liveExpenditure.eligibilityMessage})
                      </span>
                    )}
                    {liveExpenditure.weightWarning && (
                      <span className="text-[11px] text-on-tertiary-container ml-1">
                        ({liveExpenditure.weightWarning})
                      </span>
                    )}
                  </span>
                </div>
              </div>

              {/* Pulsanti Controllo Sessione */}
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenCatalog}
                  className="px-3.5 py-2 rounded-xl bg-secondary-container hover:bg-secondary/20 text-on-secondary-container border border-secondary/30 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Aggiungi Esercizio</span>
                  <span className="sm:hidden">Esercizio</span>
                </button>

                <button
                  type="button"
                  onClick={handleFinishWorkout}
                  className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Termina Allenamento</span>
                </button>
              </div>
            </div>

            {/* REST TIMER (Visual Countdown Bar) */}
            {(isRestTimerRunning || restTimerSeconds > 0) && (
              <div className="bg-surface-container-low border border-primary/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-sm animate-in slide-in-from-top-2">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-primary/10 text-primary border border-primary/20">
                    <Timer className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[11px] uppercase font-semibold text-primary tracking-wider">
                      Recupero in corso
                    </span>
                    <div className="text-2xl font-bold text-on-surface tabular-nums">
                      {formatTime(restTimerSeconds)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = restRemainingRef.current + 30;
                      restRemainingRef.current = next;
                      setRestTimerSeconds(next);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-xs font-semibold text-on-surface hover:bg-surface-container-high transition-colors tabular-nums cursor-pointer"
                  >
                    +30s
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsRestTimerRunning(!isRestTimerRunning)}
                    aria-label={isRestTimerRunning ? 'Pausa timer' : 'Avvia timer'}
                    className="p-2 rounded-xl bg-surface-container border border-outline-variant text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                  >
                    {isRestTimerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      restRemainingRef.current = 0;
                      setIsRestTimerRunning(false);
                      setRestTimerSeconds(0);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-xs font-medium text-on-surface-variant hover:text-error transition-colors cursor-pointer"
                  >
                    Salta
                  </button>
                </div>
              </div>
            )}

            {/* LISTA ESERCIZI ATTIVI */}
            <div className="flex flex-col gap-5">
              {session.exercises.length === 0 ? (
                <div className="p-8 text-center rounded-2xl bg-surface-container-low border border-outline-variant shadow-sm">
                  <Dumbbell className="w-8 h-8 text-outline mx-auto mb-2 opacity-60" />
                  <p className="text-sm font-semibold text-on-surface">Nessun esercizio nella sessione</p>
                  <p className="text-xs text-on-surface-variant mt-1 mb-4">
                    Aggiungi gli esercizi che intendi eseguire oggi dal catalogo.
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenCatalog}
                    className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors cursor-pointer"
                  >
                    + Aggiungi Primo Esercizio
                  </button>
                </div>
              ) : (
                session.exercises.map((ex, exIdx) => (
                  <div
                    key={ex.id || `ex-${exIdx}`}
                    className="bg-surface-container-low border border-outline-variant rounded-2xl p-4 sm:p-5 flex flex-col gap-4 shadow-sm"
                  >
                    {/* Exercise Card Header */}
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-lg bg-surface-container text-on-surface-variant border border-outline-variant text-xs font-semibold flex items-center justify-center tabular-nums shrink-0">
                          {exIdx + 1}
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-semibold text-on-surface truncate">
                            {ex.exerciseNameSnapshot}
                          </h3>
                          {ex.isExtraExercise && (
                            <span className="text-[10px] font-semibold text-on-secondary-container bg-secondary-container px-2 py-0.5 rounded-full border border-secondary/25 inline-block mt-0.5">
                              Fuori Scheda
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => startRestTimer(ex.restSeconds || 90)}
                          className="px-2.5 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-[11px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors flex items-center gap-1.5 tabular-nums cursor-pointer"
                        >
                          <Timer className="w-3.5 h-3.5 text-primary" />
                          <span>Recupero {ex.restSeconds || 90}s</span>
                        </button>
                      </div>
                    </div>

                    {/* Set Execution Matrix (Table) */}
                    <div className="overflow-x-auto">
                      <table
                        className={`w-full ${
                          isAdvanced ? 'min-w-[520px]' : 'min-w-[340px]'
                        } text-left text-xs border-collapse`}
                      >
                        <thead>
                          <tr className="border-b border-outline-variant text-[11px] text-on-surface-variant uppercase font-semibold">
                            <th className="py-2 px-2 w-12 text-center">Set</th>
                            {isAdvanced && <th className="py-2 px-2 w-32">Tipo</th>}
                            <th className="py-2 px-2 w-24">Kg</th>
                            <th className="py-2 px-2 w-20">Reps</th>
                            {isAdvanced && <th className="py-2 px-2 w-16">RPE</th>}
                            <th className="py-2 px-2 w-20 text-center">Fatto</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-variant/50">
                          {ex.sets.map((set, setIdx) => (
                            <tr
                              key={set.clientSideId}
                              className={`transition-colors ${
                                set.isSaved
                                  ? 'bg-primary/5 hover:bg-primary/10'
                                  : 'hover:bg-surface-container/60'
                              }`}
                            >
                              {/* Set Order */}
                              <td className="py-2.5 px-2 text-center font-semibold text-on-surface-variant tabular-nums">
                                #{set.setOrder}
                              </td>

                              {/* Set Type Dropdown (Avanzata) */}
                              {isAdvanced && (
                                <td className="py-2.5 px-2">
                                  <select
                                    value={set.setType}
                                    onChange={(e) =>
                                      handleUpdateSetField(
                                        exIdx,
                                        setIdx,
                                        'setType',
                                        e.target.value as SetType
                                      )
                                    }
                                    className="w-full min-w-[105px] py-1.5 px-2 rounded-lg bg-surface-container border border-outline-variant text-[11px] font-medium text-on-surface focus:outline-none focus:border-primary"
                                  >
                                    <option value="WORKING">Serie Allenante</option>
                                    <option value="WARMUP">Riscaldamento</option>
                                    <option value="DROPSET">Dropset</option>
                                    <option value="FAILURE">Cedimento</option>
                                  </select>
                                </td>
                              )}

                              {/* Weight Input */}
                              <td className="py-2.5 px-2">
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  value={set.weightKg || ''}
                                  placeholder="0"
                                  onChange={(e) =>
                                    handleUpdateSetField(
                                      exIdx,
                                      setIdx,
                                      'weightKg',
                                      parseFloat(e.target.value) || 0
                                    )
                                  }
                                  className="w-full min-w-[68px] py-1.5 px-2 rounded-lg bg-surface-container border border-outline-variant text-xs font-semibold text-on-surface focus:outline-none focus:border-primary tabular-nums"
                                />
                              </td>

                              {/* Reps Input */}
                              <td className="py-2.5 px-2">
                                <input
                                  type="number"
                                  step="1"
                                  min="0"
                                  value={set.repsCompleted || ''}
                                  placeholder="0"
                                  onChange={(e) =>
                                    handleUpdateSetField(
                                      exIdx,
                                      setIdx,
                                      'repsCompleted',
                                      parseInt(e.target.value, 10) || 0
                                    )
                                  }
                                  className="w-full min-w-[60px] py-1.5 px-2 rounded-lg bg-surface-container border border-outline-variant text-xs font-semibold text-on-surface focus:outline-none focus:border-primary tabular-nums"
                                />
                              </td>

                              {/* RPE Input (Avanzata) */}
                              {isAdvanced && (
                                <td className="py-2.5 px-2">
                                  <input
                                    type="number"
                                    step="0.5"
                                    min="5"
                                    max="10"
                                    value={set.rpe || ''}
                                    placeholder="8"
                                    onChange={(e) =>
                                      handleUpdateSetField(
                                        exIdx,
                                        setIdx,
                                        'rpe',
                                        parseFloat(e.target.value) || undefined
                                      )
                                    }
                                    className="w-full min-w-[54px] py-1.5 px-2 rounded-lg bg-surface-container border border-outline-variant text-xs font-medium text-on-surface focus:outline-none focus:border-primary tabular-nums"
                                  />
                                </td>
                              )}

                              {/* Done Button / Status Checkbox */}
                              <td className="py-2.5 px-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleToggleCommitSet(exIdx, setIdx)}
                                  className={`w-8 h-8 rounded-xl flex items-center justify-center mx-auto transition-colors cursor-pointer ${
                                    set.isSaved
                                      ? 'bg-primary text-on-primary shadow-sm'
                                      : 'bg-surface-container border border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary'
                                  }`}
                                  title={set.isSaved ? 'Serie completata (clicca per aggiornare)' : 'Segna come eseguita'}
                                >
                                  <Check className="w-4 h-4 stroke-[2.5]" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Actions Card Footer: Aggiungi Serie & Note Personali */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => handleAddSetRow(exIdx)}
                        className="py-2 px-3.5 rounded-xl bg-surface-container hover:bg-surface-container-high text-xs font-semibold text-on-surface border border-outline-variant transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-primary" />
                        <span>Aggiungi Serie</span>
                      </button>

                      {/* Note Personali Input */}
                      <div className="flex-1 max-w-md">
                        <input
                          type="text"
                          placeholder="Note personali (es. presa più larga, ritmo lento)..."
                          value={ex.notes || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSession((prev) => {
                              if (!prev) return null;
                              const newExercises = [...prev.exercises];
                              newExercises[exIdx] = { ...newExercises[exIdx], notes: val };
                              return { ...prev, exercises: newExercises };
                            });
                          }}
                          onBlur={(e) => handleSaveNotes(ex.id, e.target.value)}
                          className="w-full py-2 px-3 rounded-xl bg-surface-container border border-outline-variant text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary transition-colors"
                        />
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Bottom Floating Bar per Aggiungi Esercizio Rapido */}
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={handleOpenCatalog}
                className="px-6 py-3 rounded-2xl bg-surface-container-low border border-outline-variant hover:border-primary text-xs font-semibold text-on-surface hover:text-primary transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Aggiungi Esercizio (Fuori Scheda)</span>
              </button>
            </div>
          </>
        )}

        {/* MODALE CATALOGO ESERCIZI (FUORI SCHEDA) */}
        {isCatalogOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
            onClick={() => setIsCatalogOpen(false)}
          >
            <div
              className="relative w-full max-w-2xl bg-surface-container border border-outline-variant text-on-surface rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[85vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-outline-variant bg-surface-container-low">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-secondary-container text-on-secondary-container border border-secondary/25">
                    <Dumbbell className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-on-surface">Catalogo Esercizi</h2>
                    <p className="text-xs text-on-surface-variant">Seleziona un esercizio da aggiungere alla sessione</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCatalogOpen(false)}
                  aria-label="Chiudi"
                  className="p-1.5 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Search & Filter Strip */}
              <div className="p-4 border-b border-outline-variant flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-outline" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Cerca per nome o muscolo..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl bg-surface-container-low border border-outline-variant text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                  {[
                    { id: 'ALL', label: 'Tutti' },
                    { id: 'CHEST', label: 'Petto' },
                    { id: 'BACK', label: 'Schiena' },
                    { id: 'LEGS', label: 'Gambe' },
                    { id: 'SHOULDERS', label: 'Spalle' },
                    { id: 'ARMS', label: 'Braccia' },
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCatalogCategory(cat.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors shrink-0 cursor-pointer ${
                        catalogCategory === cat.id
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Exercises List */}
              <div className="p-4 overflow-y-auto space-y-2 flex-1">
                {filteredCatalog.length === 0 ? (
                  <div className="py-12 text-center text-on-surface-variant text-xs">
                    Nessun esercizio trovato per &quot;{catalogSearch}&quot;.
                  </div>
                ) : (
                  filteredCatalog.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => handleAddExtraExercise(item)}
                      className="p-3.5 rounded-xl bg-surface-container-low hover:bg-surface-container-high border border-outline-variant transition-colors flex items-center justify-between gap-2 cursor-pointer group"
                    >
                      <div className="min-w-0">
                        <h4 className="text-xs font-semibold text-on-surface group-hover:text-primary transition-colors truncate">
                          {item.name}
                        </h4>
                        <div className="flex items-center gap-2 text-[11px] text-on-surface-variant mt-0.5">
                          <span className="font-medium text-on-secondary-container">
                            {item.primaryMuscleGroup}
                          </span>
                          {item.equipment && (
                            <>
                              <span>•</span>
                              <span>{item.equipment}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        aria-label={`Aggiungi ${item.name}`}
                        className="p-2 rounded-xl bg-surface-container group-hover:bg-primary group-hover:text-on-primary text-on-surface-variant transition-colors shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}

