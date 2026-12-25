'use client';

import React, { useCallback, useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { AppLayout } from '../../../components/layout/app-layout';
import { apiClient, getApiErrorMessage } from '../../../lib/api';
import { useAuth } from '../../../lib/auth-context';
import { useExperienceMode } from '../../../lib/experience-mode-context';
import {
  assignBlockLabels,
  calculateEstimated1RM,
  calculateWorkoutExpenditure,
  createBlockFromExercises,
  DEFAULT_GYM_PLATE_PREFERENCES,
  getCalorieEstimateEligibility,
  getNextActiveSet,
  isEligibleForCalorieEstimate,
  normalizeExerciseBlocks,
  normalizeGymPlatePreferences,
  removeExerciseFromBlock,
  resolveUndoSetEffect,
  resolveUserWeightKg,
  type BiomechanicalSetInput,
  type GhostAndOverloadResult,
  type GhostSetEntry,
  type GymPlatePreferences,
  type LiveSessionState,
  type MeasurementRecord,
  type OverloadRecommendation,
  type PrType,
  type RestTimerKind,
  type WarmupRampStep,
} from '@harukaizen/shared';
import { PlateCalculatorModal } from '../../../components/workouts/PlateCalculatorModal';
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
  Disc3,
  TrendingUp,
  Award,
  Link2,
  Unlink,
  ArrowUp,
  ArrowDown,
  SkipForward,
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
  blockId?: string | null;
  blockType?: string | null;
  blockPosition?: number | null;
  roundRestSeconds?: number | null;
  intraBlockRestSeconds?: number | null;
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
  orderIndex?: number;
  isSkipped?: boolean;
  blockId?: string | null;
  blockType?: string | null;
  blockPosition?: number | null;
  roundRestSeconds?: number | null;
  intraBlockRestSeconds?: number | null;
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
  repsTarget?: string;
  orderIndex?: number;
  isSkipped?: boolean;
  blockId?: string | null;
  blockType?: string | null;
  blockPosition?: number | null;
  roundRestSeconds?: number | null;
  intraBlockRestSeconds?: number | null;
  autoAdvanceEnabled?: boolean;
  sets: SetRowState[];
}

interface ActiveWorkoutSession {
  id: string;
  planId?: string;
  dayNameSnapshot: string;
  startedAt: string;
  exercises: ActiveLogExercise[];
}

interface FinishSummaryNewPr {
  exerciseId: string | null;
  exerciseName: string;
  newPrTypes: PrType[];
  bestWeightKg: number;
  best1RmKg: number;
  sessionVolumeKg: number;
}

function unwrapApiData<T>(payload: unknown): T | null {
  if (typeof payload === 'object' && payload !== null && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return (payload as T) ?? null;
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

function clearPersistedLiveTimer(targetSessionId?: string) {
  if (typeof window === 'undefined' || !targetSessionId) return;
  try {
    window.sessionStorage.removeItem(`harukaizen:live-timer:${targetSessionId}`);
  } catch {
    // Ignore storage quota/access errors
  }
}

function persistLiveTimer(
  targetSessionId: string | undefined,
  seconds: number,
  kind: RestTimerKind,
  bannerLabel: string | null,
  nextFocusClientId: string | null,
) {
  if (typeof window === 'undefined' || !targetSessionId) return;
  try {
    window.sessionStorage.setItem(
      `harukaizen:live-timer:${targetSessionId}`,
      JSON.stringify({
        endTimeMs: Date.now() + seconds * 1000,
        restTimerKind: kind,
        restBannerLabel: bannerLabel,
        focusedSetClientId: nextFocusClientId,
      }),
    );
  } catch {
    // Ignore storage quota/access errors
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

  // Gym Pro: Ghost / Overload, Plate Preferences & Plate Modal
  const [platePreferences, setPlatePreferences] = useState<GymPlatePreferences>(
    DEFAULT_GYM_PLATE_PREFERENCES,
  );
  const [ghostMap, setGhostMap] = useState<Record<string, GhostAndOverloadResult>>({});
  const [plateModalExerciseIdx, setPlateModalExerciseIdx] = useState<number | null>(null);

  const isMountedRef = useRef(true);
  const ghostEpochRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Rest Timer HUD State
  const [restTimerSeconds, setRestTimerSeconds] = useState<number>(0);
  const [isRestTimerRunning, setIsRestTimerRunning] = useState(false);
  const [restTimerKind, setRestTimerKind] = useState<RestTimerKind>('STANDARD');
  const [restBannerLabel, setRestBannerLabel] = useState<string | null>(null);
  const [focusedSetClientId, setFocusedSetClientId] = useState<string | null>(null);
  const restRemainingRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Exercise Catalog Modal for Extra Exercises
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [catalogExercises, setCatalogExercises] = useState<ExerciseItem[]>([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState<string>('ALL');

  // Auth & Profile state
  const { user, isLoading: authLoading } = useAuth();
  const { isAdvanced } = useExperienceMode();
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);

  // Session Finish Modal
  const [finishSummary, setFinishSummary] = useState<{
    durationMinutes: number;
    caloriesBurned: number | null;
    totalWorkingVolumeKg: number;
    totalSets: number;
    newPRs: FinishSummaryNewPr[];
  } | null>(null);

  // Helper batch fetch ghost & overload data (graceful non-blocking)
  const fetchGhostBatch = useCallback(
    async (
      exercises: Array<{ exerciseId?: string; repsTarget?: string }>,
      excludeLogId?: string,
      options?: { replace?: boolean },
    ) => {
      const exerciseIds = Array.from(
        new Set(
          exercises
            .map((ex) => ex.exerciseId)
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
        ),
      );
      if (exerciseIds.length === 0) return;

      const repsTargets: Record<string, string> = {};
      for (const ex of exercises) {
        if (ex.exerciseId && ex.repsTarget && ex.repsTarget.trim()) {
          repsTargets[ex.exerciseId] = ex.repsTarget.trim();
        }
      }

      const epoch = ++ghostEpochRef.current;

      try {
        const res = await apiClient.post('/workout/logs/ghost-batch', {
          exerciseIds,
          ...(Object.keys(repsTargets).length > 0 ? { repsTargets } : {}),
          ...(excludeLogId ? { excludeLogId } : {}),
        });
        if (!isMountedRef.current) return;
        if (options?.replace && ghostEpochRef.current !== epoch) return;

        const payload = unwrapApiData<{
          byExerciseId?: Record<
            string,
            GhostAndOverloadResult & { exerciseId?: string; exerciseName?: string }
          >;
        }>(res.data);

        const byExerciseId = payload?.byExerciseId;
        if (!byExerciseId || typeof byExerciseId !== 'object') return;

        setGhostMap((prev) =>
          options?.replace ? { ...byExerciseId } : { ...prev, ...byExerciseId },
        );
      } catch {
        // Non-blocking: live workout logging continues uninterrupted
      }
    },
    [],
  );

  // 1. Initial Data Fetch: Check for unfinished session, load plans, measurements & settings
  useEffect(() => {
    if (authLoading || !user) return;
    let mounted = true;

    async function init() {
      try {
        setIsLoading(true);
        const [plansRes, logsRes, measRes, settingsRes] = await Promise.all([
          apiClient.get('/workout/plans').catch(() => ({ data: { data: [] } })),
          apiClient.get('/workout/logs').catch(() => ({ data: { data: [] } })),
          apiClient.get('/measurements').catch(() => ({ data: { data: [] } })),
          apiClient.get('/settings').catch(() => ({ data: { data: null } })),
        ]);

        if (!mounted || !isMountedRef.current) return;

        const measData = (measRes.data?.data ?? measRes.data ?? []) as MeasurementRecord[];
        if (Array.isArray(measData)) {
          setMeasurements(measData);
        }

        const settingsData = unwrapApiData<{ gymPlatePreferences?: unknown }>(settingsRes.data);
        setPlatePreferences(normalizeGymPlatePreferences(settingsData?.gymPlatePreferences));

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
          if (!mounted || !isMountedRef.current) return;

          const logData = (fullSessionRes.data?.data ?? fullSessionRes.data) as WorkoutLogApi;
          const matchingPlan = availablePlans.find((p) => p.id === logData.planId);
          const repsByExerciseId = new Map<string, string>();
          if (matchingPlan?.workoutDays) {
            for (const day of matchingPlan.workoutDays) {
              for (const prescribed of day.exercises || []) {
                const exId = prescribed.exerciseId || prescribed.exercise?.id;
                if (exId && prescribed.repsTarget && !repsByExerciseId.has(exId)) {
                  repsByExerciseId.set(exId, prescribed.repsTarget);
                }
              }
            }
          }

          const restoredExercises: ActiveLogExercise[] = [...(logData.logExercises || [])]
            .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
            .map((le, idx) => {
              const sets: SetRowState[] = (le.logSets || []).map((s, sIdx) => ({
                id: s.id,
                clientSideId: s.clientSideId || crypto.randomUUID(),
                setOrder: s.setOrder || sIdx + 1,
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
                restSeconds: le.roundRestSeconds ?? 90,
                repsTarget: le.exerciseId ? repsByExerciseId.get(le.exerciseId) : undefined,
                orderIndex: le.orderIndex ?? idx,
                isSkipped: Boolean(le.isSkipped),
                blockId: le.blockId ?? null,
                blockType: le.blockType ?? 'STRAIGHT',
                blockPosition: le.blockPosition ?? null,
                roundRestSeconds: le.roundRestSeconds ?? null,
                intraBlockRestSeconds: le.intraBlockRestSeconds ?? null,
                autoAdvanceEnabled: true,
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

          // Ripristina rest timer attivo e focus dopo reload pagina
          if (typeof window !== 'undefined') {
            try {
              const rawTimer = window.sessionStorage.getItem(`harukaizen:live-timer:${logData.id}`);
              if (rawTimer) {
                const parsed = JSON.parse(rawTimer) as {
                  endTimeMs?: number;
                  restTimerKind?: RestTimerKind;
                  restBannerLabel?: string | null;
                  focusedSetClientId?: string | null;
                };
                if (typeof parsed.endTimeMs === 'number' && parsed.endTimeMs > Date.now()) {
                  const remaining = Math.ceil((parsed.endTimeMs - Date.now()) / 1000);
                  restRemainingRef.current = remaining;
                  setRestTimerSeconds(remaining);
                  setRestTimerKind(parsed.restTimerKind ?? 'STANDARD');
                  setRestBannerLabel(parsed.restBannerLabel ?? null);
                  setIsRestTimerRunning(true);
                } else {
                  window.sessionStorage.removeItem(`harukaizen:live-timer:${logData.id}`);
                }
                if (parsed.focusedSetClientId) {
                  setFocusedSetClientId(parsed.focusedSetClientId);
                }
              }
            } catch {
              // Ignore corrupted storage
            }
          }

          // Calcola secondi trascorsi
          if (logData.startedAt) {
            const startMs = new Date(logData.startedAt).getTime();
            const nowMs = Date.now();
            setElapsedSeconds(Math.max(0, Math.floor((nowMs - startMs) / 1000)));
          }

          void fetchGhostBatch(restoredExercises, logData.id, { replace: true });
        }
      } catch (err) {
        console.error('Errore inizializzazione live logger:', err);
      } finally {
        if (mounted && isMountedRef.current) setIsLoading(false);
      }
    }

    init();
    return () => {
      mounted = false;
    };
  }, [authLoading, user, fetchGhostBatch]);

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
        if (typeof window !== 'undefined' && sessionId) {
          try {
            window.sessionStorage.removeItem(`harukaizen:live-timer:${sessionId}`);
          } catch {
            // Ignore storage errors
          }
        }
        playRestChime(audioCtxRef);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isRestTimerRunning, sessionId]);

  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const startRestTimer = (
    seconds: number = 90,
    kind: RestTimerKind = 'STANDARD',
    bannerLabel: string | null = null,
    nextFocusClientId: string | null = focusedSetClientId,
  ) => {
    restRemainingRef.current = seconds;
    setRestTimerKind(kind);
    setRestBannerLabel(bannerLabel);
    setRestTimerSeconds(seconds);
    setIsRestTimerRunning(true);
    persistLiveTimer(session?.id, seconds, kind, bannerLabel, nextFocusClientId);
  };

  const cancelRestTimer = () => {
    restRemainingRef.current = 0;
    setRestTimerSeconds(0);
    setIsRestTimerRunning(false);
    setRestTimerKind('STANDARD');
    setRestBannerLabel(null);
    clearPersistedLiveTimer(session?.id);
  };

  const labeledExercises = useMemo(
    () => (session ? assignBlockLabels(session.exercises) : []),
    [session],
  );

  const buildLiveSessionState = (
    exercises: ActiveLogExercise[],
    markSaved?: { exerciseIndex: number; setIndex: number },
  ): LiveSessionState => ({
    exercises: exercises.map((ex, exIdx) => ({
      id: ex.id,
      exerciseName: ex.exerciseNameSnapshot,
      orderIndex: exIdx,
      isSkipped: Boolean(ex.isSkipped),
      restSeconds: ex.restSeconds ?? 90,
      blockId: ex.blockId ?? null,
      blockType: ex.blockType ?? null,
      blockPosition: ex.blockPosition ?? null,
      roundRestSeconds: ex.roundRestSeconds ?? null,
      intraBlockRestSeconds: ex.intraBlockRestSeconds ?? null,
      autoAdvanceEnabled: ex.autoAdvanceEnabled ?? true,
      sets: ex.sets.map((s, sIdx) => ({
        id: s.clientSideId,
        setType: s.setType,
        isWarmup: s.setType === 'WARMUP',
        orderIndex: s.setOrder,
        isCompleted:
          s.isSaved ||
          (markSaved !== undefined &&
            markSaved.exerciseIndex === exIdx &&
            markSaved.setIndex === sIdx),
      })),
    })),
  });

  const persistLiveReorder = async (nextExercises: ActiveLogExercise[]) => {
    if (!session) return;
    const normalized = normalizeExerciseBlocks(nextExercises).map((ex, idx) => ({
      ...ex,
      orderIndex: idx,
    }));
    setSession((prev) => (prev ? { ...prev, exercises: normalized } : null));
    try {
      await apiClient.patch(`/workout/logs/${session.id}/exercises/reorder`, {
        exercises: normalized.map((ex, idx) => ({
          id: ex.id,
          orderIndex: idx,
          blockId: ex.blockId ?? null,
          blockType: ex.blockType ?? 'STRAIGHT',
          blockPosition: ex.blockPosition ?? null,
          roundRestSeconds: ex.roundRestSeconds ?? null,
          intraBlockRestSeconds: ex.intraBlockRestSeconds ?? null,
        })),
      });
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      console.error('Errore salvataggio ordine/blocchi:', err);
    }
  };

  const handleMergeWithNext = async (exIdx: number) => {
    if (!session || exIdx < 0 || exIdx >= session.exercises.length - 1) return;
    const current = session.exercises[exIdx];
    const next = session.exercises[exIdx + 1];
    const blockId = current.blockId || next.blockId || crypto.randomUUID();
    const selectors = session.exercises
      .map((ex, idx) => (ex.blockId === blockId || idx === exIdx || idx === exIdx + 1 ? idx : -1))
      .filter((idx) => idx >= 0);
    const updated = createBlockFromExercises(session.exercises, selectors, {
      blockId,
      roundRestSeconds: current.roundRestSeconds ?? current.restSeconds ?? 90,
      intraBlockRestSeconds: current.intraBlockRestSeconds ?? 0,
    });
    await persistLiveReorder(updated);
  };

  const handleRemoveFromBlock = async (exIdx: number) => {
    if (!session || !session.exercises[exIdx]) return;
    const updated = removeExerciseFromBlock(session.exercises, exIdx);
    await persistLiveReorder(updated);
  };

  const handleToggleSkipExercise = async (exIdx: number) => {
    if (!session || !session.exercises[exIdx]) return;
    const ex = session.exercises[exIdx];
    const nextSkipped = !ex.isSkipped;
    setSession((prev) => {
      if (!prev) return null;
      const list = [...prev.exercises];
      list[exIdx] = { ...list[exIdx], isSkipped: nextSkipped };
      return { ...prev, exercises: list };
    });
    try {
      await apiClient.patch(`/workout/logs/exercises/${ex.id}/skip`, {
        isSkipped: nextSkipped,
      });
    } catch (err: unknown) {
      console.error('Errore aggiornamento skip esercizio:', err);
    }
  };

  const handleMoveExercise = async (exIdx: number, dir: -1 | 1) => {
    if (!session) return;
    const targetIdx = exIdx + dir;
    if (targetIdx < 0 || targetIdx >= session.exercises.length) return;
    const next = [...session.exercises];
    const temp = next[exIdx];
    next[exIdx] = next[targetIdx];
    next[targetIdx] = temp;
    await persistLiveReorder(next);
  };

  const handleUpdateBlockTiming = async (
    blockId: string,
    field: 'roundRestSeconds' | 'intraBlockRestSeconds',
    value: number,
  ) => {
    if (!session) return;
    const updated = session.exercises.map((ex) =>
      ex.blockId === blockId ? { ...ex, [field]: value } : ex,
    );
    await persistLiveReorder(updated);
  };

  const handleToggleBlockAutoAdvance = (blockId: string) => {
    if (!session) return;
    setSession((prev) => {
      if (!prev) return null;
      const currentMember = prev.exercises.find((ex) => ex.blockId === blockId);
      const nextVal = !(currentMember?.autoAdvanceEnabled ?? true);
      return {
        ...prev,
        exercises: prev.exercises.map((ex) =>
          ex.blockId === blockId ? { ...ex, autoAdvanceEnabled: nextVal } : ex,
        ),
      };
    });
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
      if (!isMountedRef.current) return;

      const newLog = (res.data?.data ?? res.data) as WorkoutLogApi;
      const initialExercises: ActiveLogExercise[] = [];

      // 2. Se ci sono esercizi prescritti nel giorno scelto, popolali
      if (chosenDay && chosenDay.exercises && chosenDay.exercises.length > 0) {
        for (const [prescribedIdx, prescribed] of chosenDay.exercises.entries()) {
          const blockMeta = {
            blockId: prescribed.blockId ?? null,
            blockType: prescribed.blockType ?? 'STRAIGHT',
            blockPosition: prescribed.blockPosition ?? null,
            roundRestSeconds: prescribed.roundRestSeconds ?? null,
            intraBlockRestSeconds: prescribed.intraBlockRestSeconds ?? null,
          };
          const exRes = await apiClient.post(`/workout/logs/${newLog.id}/exercises`, {
            exerciseId: prescribed.exerciseId || prescribed.exercise?.id,
            exerciseNameSnapshot: prescribed.exercise?.name || 'Esercizio Prescritto',
            notes: prescribed.notes || '',
            isExtraExercise: false,
            orderIndex: Math.min(prescribedIdx, 100),
            ...(blockMeta.blockId ? blockMeta : {}),
          });
          if (!isMountedRef.current) return;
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
            repsTarget: prescribed.repsTarget,
            ...blockMeta,
            sets: initialSets,
          });
        }
      }

      setGhostMap({});
      setSession({
        id: newLog.id,
        planId: selectedPlanId || undefined,
        dayNameSnapshot: dayName,
        startedAt: newLog.startedAt || new Date().toISOString(),
        exercises: initialExercises,
      });

      setElapsedSeconds(0);
      void fetchGhostBatch(initialExercises, newLog.id, { replace: true });
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      alert(`Errore avvio sessione: ${getApiErrorMessage(err, 'Impossibile avviare il workout')}`);
    } finally {
      if (isMountedRef.current) setIsLoading(false);
    }
  };

  // 5. Apri Modale Catalogo Esercizi (Fuori Scheda)
  const handleOpenCatalog = async () => {
    setIsCatalogOpen(true);
    if (catalogExercises.length === 0) {
      try {
        const res = await apiClient.get('/exercises');
        if (!isMountedRef.current) return;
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
    const currentSessionId = session.id;
    try {
      const res = await apiClient.post(`/workout/logs/${currentSessionId}/exercises`, {
        exerciseId: exercise.id,
        exerciseNameSnapshot: exercise.name,
        notes: '',
        isExtraExercise: true,
      });
      if (!isMountedRef.current) return;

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
      void fetchGhostBatch([newEx], currentSessionId);
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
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

  // 7b. Applica Progressive Overload alle serie allenanti non salvate
  const handleApplyOverload = (exerciseIndex: number, overload: OverloadRecommendation) => {
    if (!session) return;
    if (overload.recommendedWeightKg === null && overload.recommendedReps === null) return;
    setSession((prev) => {
      if (!prev || !prev.exercises[exerciseIndex]) return prev;
      const newExercises = [...prev.exercises];
      const targetEx = { ...newExercises[exerciseIndex] };
      targetEx.sets = targetEx.sets.map((s) => {
        if (s.isSaved || s.setType !== 'WORKING') return s;
        return {
          ...s,
          weightKg: overload.recommendedWeightKg ?? s.weightKg,
          repsCompleted: overload.recommendedReps ?? s.repsCompleted,
        };
      });
      newExercises[exerciseIndex] = targetEx;
      return { ...prev, exercises: newExercises };
    });
  };

  // 7c. Copia la serie precedente (Ghost) in una riga non salvata
  const handleApplyGhostSet = (
    exerciseIndex: number,
    setIndex: number,
    ghostSet: GhostSetEntry,
  ) => {
    if (!session) return;
    setSession((prev) => {
      if (!prev || !prev.exercises[exerciseIndex]) return prev;
      const newExercises = [...prev.exercises];
      const targetEx = { ...newExercises[exerciseIndex] };
      const targetSet = targetEx.sets[setIndex];
      if (!targetSet || targetSet.isSaved) return prev;
      const newSets = [...targetEx.sets];
      newSets[setIndex] = {
        ...targetSet,
        weightKg: ghostSet.weightKg,
        repsCompleted: ghostSet.repsCompleted,
        ...(isAdvanced && ghostSet.rpe !== null ? { rpe: ghostSet.rpe } : {}),
      };
      targetEx.sets = newSets;
      newExercises[exerciseIndex] = targetEx;
      return { ...prev, exercises: newExercises };
    });
  };

  // 7d. Salva preferenze rack su backend & aggiorna stato locale
  const handleSavePlatePreferences = async (nextPrefs: GymPlatePreferences) => {
    const clean = normalizeGymPlatePreferences(nextPrefs);
    const res = await apiClient.patch('/settings', {
      gymPlatePreferences: clean,
    });
    if (!isMountedRef.current) return;
    const updated = unwrapApiData<{ gymPlatePreferences?: unknown }>(res.data);
    setPlatePreferences(normalizeGymPlatePreferences(updated?.gymPlatePreferences ?? clean));
  };

  // 7e. Inserisci serie di riscaldamento all'inizio dell'esercizio rinumerando setOrder 1..N
  const handleInsertWarmupSets = (steps: WarmupRampStep[]) => {
    if (plateModalExerciseIdx === null || steps.length === 0) return;
    const targetIdx = plateModalExerciseIdx;
    setSession((prev) => {
      if (!prev || !prev.exercises[targetIdx]) return prev;
      const newExercises = [...prev.exercises];
      const targetEx = { ...newExercises[targetIdx] };
      const warmupRows: SetRowState[] = steps.map((step) => ({
        clientSideId: crypto.randomUUID(),
        setOrder: 1,
        setType: 'WARMUP',
        weightKg: step.weightKg,
        repsCompleted: step.reps,
        rpe: undefined,
        isSaved: false,
      }));
      targetEx.sets = [...warmupRows, ...targetEx.sets].map((s, idx) => ({
        ...s,
        setOrder: idx + 1,
      }));
      newExercises[targetIdx] = targetEx;
      return { ...prev, exercises: newExercises };
    });
    setPlateModalExerciseIdx(null);
  };

  // 8. Commit di una Serie (Salvataggio Idempotente & Avvio Rest Timer contestuale Superset/Circuito)
  const handleToggleCommitSet = async (exerciseIndex: number, setIndex: number) => {
    if (!session) return;
    const targetExercise = session.exercises[exerciseIndex];
    const targetSet = targetExercise?.sets[setIndex];
    if (!targetExercise || !targetSet) return;

    // 8a. Undo: deseleziona una serie già salvata (DELETE persistito + cancel timer)
    if (targetSet.isSaved) {
      try {
        if (targetSet.id) {
          await apiClient.delete(
            `/workout/logs/exercises/${targetExercise.id}/sets/${targetSet.id}`,
          );
          if (!isMountedRef.current) return;
        }
        const effect = resolveUndoSetEffect(
          buildLiveSessionState(session.exercises),
          targetSet.clientSideId,
          {
            isActive: isRestTimerRunning,
            restKind: restTimerKind,
            blockId: targetExercise.blockId ?? null,
            exerciseId: targetExercise.id,
          },
        );
        if (effect.cancelRestTimer) cancelRestTimer();
        setFocusedSetClientId(effect.focusSetId);
        setSession((prev) => {
          if (!prev) return null;
          const newExercises = [...prev.exercises];
          const ex = newExercises[exerciseIndex] ? { ...newExercises[exerciseIndex] } : null;
          if (!ex || !ex.sets[setIndex]) return prev;
          const sets = [...ex.sets];
          sets[setIndex] = { ...sets[setIndex], id: undefined, isSaved: false };
          ex.sets = sets;
          newExercises[exerciseIndex] = ex;
          return { ...prev, exercises: newExercises };
        });
      } catch (err: unknown) {
        if (!isMountedRef.current) return;
        alert(`Errore annullamento serie: ${getApiErrorMessage(err, 'Verifica connessione')}`);
      }
      return;
    }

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
      if (!isMountedRef.current) return;
      const savedSet = (res.data?.data ?? res.data) as { id?: string };

      // Calcola serie successiva & azione timer (Spec A2 §2-§3) prima dell'aggiornamento di stato
      const decision = getNextActiveSet(
        buildLiveSessionState(session.exercises, { exerciseIndex, setIndex }),
        targetSet.clientSideId,
      );

      // Aggiorna stato locale come salvato
      setSession((prev) => {
        if (!prev) return null;
        const newExercises = [...prev.exercises];
        const ex = newExercises[exerciseIndex] ? { ...newExercises[exerciseIndex] } : null;
        if (!ex) return prev;
        const sets = [...ex.sets];
        if (!sets[setIndex]) return prev;
        sets[setIndex] = {
          ...sets[setIndex],
          id: savedSet.id,
          isSaved: true,
        };
        ex.sets = sets;
        newExercises[exerciseIndex] = ex;
        return { ...prev, exercises: newExercises };
      });

      if (decision.reason === 'SET_NOT_FOUND') {
        startRestTimer(targetExercise.restSeconds || 90);
        return;
      }
      if (decision.autoAdvanceApplied || decision.nextSetId) {
        setFocusedSetClientId(decision.nextSetId);
      }
      if (decision.timerAction !== 'NONE' && decision.restSeconds > 0) {
        startRestTimer(
          decision.restSeconds,
          decision.timerAction,
          decision.bannerLabel,
          decision.nextSetId,
        );
      } else if (isRestTimerRunning && restTimerKind === 'INTRA_BLOCK') {
        cancelRestTimer();
      }
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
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

    const sessionSnapshot = session;

    try {
      setIsLoading(true);
      const res = await apiClient.post(`/workout/logs/${sessionSnapshot.id}/finish`);
      if (!isMountedRef.current) return;
      const finishData = (res.data?.data ?? res.data) as {
        summary?: {
          durationMinutes?: number;
          caloriesBurned?: number | null;
          totalWorkingVolumeKg?: number;
          newPRs?: FinishSummaryNewPr[];
        };
      };

      // Conta totale serie completate
      let totalCompletedSets = 0;
      sessionSnapshot.exercises.forEach((ex) => {
        totalCompletedSets += ex.sets.filter((s) => s.isSaved).length;
      });

      const rawNewPrs = Array.isArray(finishData.summary?.newPRs)
        ? finishData.summary.newPRs
        : [];

      setFinishSummary({
        durationMinutes: finishData.summary?.durationMinutes || Math.max(1, Math.round(elapsedSeconds / 60)),
        caloriesBurned: finishData.summary?.caloriesBurned ?? null,
        totalWorkingVolumeKg: finishData.summary?.totalWorkingVolumeKg || calculateCurrentVolume(),
        totalSets: totalCompletedSets,
        newPRs: rawNewPrs,
      });

      clearPersistedLiveTimer(sessionSnapshot.id);
      setSession(null);
      setGhostMap({});
      setPlateModalExerciseIdx(null);
      setFocusedSetClientId(null);
      restRemainingRef.current = 0;
      setIsRestTimerRunning(false);
      setRestTimerSeconds(0);
      setRestTimerKind('STANDARD');
      setRestBannerLabel(null);
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      alert(`Errore chiusura sessione: ${getApiErrorMessage(err, 'Riprova')}`);
    } finally {
      if (isMountedRef.current) setIsLoading(false);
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

  const plateModalTarget = useMemo(() => {
    if (plateModalExerciseIdx === null || !session?.exercises[plateModalExerciseIdx]) {
      return null;
    }
    const ex = session.exercises[plateModalExerciseIdx];
    const working = ex.sets.filter((s) => s.setType !== 'WARMUP');
    const candidates = working.length > 0 ? working : ex.sets;
    const topSet = candidates.reduce<SetRowState | null>((best, cur) => {
      if (!best) return cur;
      return (cur.weightKg || 0) > (best.weightKg || 0) ? cur : best;
    }, null);
    const ghost = ex.exerciseId ? ghostMap[ex.exerciseId] : undefined;
    const targetWeight =
      topSet && topSet.weightKg > 0
        ? topSet.weightKg
        : ghost?.overload?.recommendedWeightKg ?? platePreferences.barbellWeightKg;
    const targetReps =
      topSet && topSet.repsCompleted > 0
        ? topSet.repsCompleted
        : ghost?.overload?.recommendedReps ?? 8;

    return {
      exerciseName: ex.exerciseNameSnapshot,
      initialTargetWeightKg: targetWeight,
      initialReps: targetReps,
    };
  }, [plateModalExerciseIdx, session, ghostMap, platePreferences.barbellWeightKg]);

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
            <div className="relative w-full max-w-md bg-surface-container border border-outline-variant text-on-surface rounded-2xl p-6 sm:p-8 text-center flex flex-col items-center gap-5 shadow-xl max-h-[90vh] overflow-y-auto">
              <div className="w-16 h-16 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-primary shrink-0">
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

              {/* Nuovi Record Personali (PR) */}
              {finishSummary.newPRs.length > 0 && (
                <div className="w-full p-3.5 rounded-xl bg-tertiary-container/60 border border-tertiary/30 text-left space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-on-tertiary-container">
                    <Award className="w-4 h-4 shrink-0" />
                    <span>Nuovi Record Personali!</span>
                  </div>
                  <div className="space-y-2">
                    {finishSummary.newPRs.map((pr, idx) => (
                      <div
                        key={pr.exerciseId || `${pr.exerciseName}-${idx}`}
                        className="p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/80 flex flex-col gap-1.5"
                      >
                        <span className="text-xs font-semibold text-on-surface">
                          {pr.exerciseName}
                        </span>
                        <div className="flex flex-wrap gap-1.5 tabular-nums">
                          {pr.newPrTypes.map((prType) => {
                            const label =
                              prType === 'WEIGHT_PR'
                                ? `Carico Max · ${pr.bestWeightKg} kg`
                                : prType === 'E1RM_PR'
                                  ? `1RM Stimato · ${pr.best1RmKg} kg`
                                  : `Volume · ${Math.round(pr.sessionVolumeKg).toLocaleString('it-IT')} kg`;
                            return (
                              <span
                                key={prType}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/10 text-primary border border-primary/25"
                              >
                                <Trophy className="w-2.5 h-2.5" />
                                <span>{label}</span>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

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
                    <span
                      data-testid="rest-timer-kind"
                      className="text-[11px] uppercase font-semibold text-primary tracking-wider"
                    >
                      {restTimerKind === 'INTRA_BLOCK'
                        ? 'Micro-pausa nel blocco (facoltativa)'
                        : restTimerKind === 'END_OF_ROUND'
                          ? 'Recupero fine giro'
                          : 'Recupero in corso'}
                      {restBannerLabel ? ` · ${restBannerLabel}` : ''}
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
                    onClick={cancelRestTimer}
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
                session.exercises.map((ex, exIdx) => {
                  const ghost = ex.exerciseId ? ghostMap[ex.exerciseId] : undefined;
                  const overload = ghost?.overload;
                  const hasUnsavedWorkingSets = ex.sets.some(
                    (s) => !s.isSaved && s.setType === 'WORKING',
                  );
                  const canApplyOverload =
                    Boolean(overload) &&
                    (overload!.recommendedWeightKg !== null ||
                      overload!.recommendedReps !== null) &&
                    hasUnsavedWorkingSets;

                  let overloadBadgeText = '';
                  let overloadBadgeClass =
                    'bg-surface-container-low text-on-surface-variant border-outline-variant';
                  if (overload) {
                    if (overload.action === 'INCREASE_WEIGHT') {
                      overloadBadgeText = `+${overload.weightIncrementKg} kg → ${overload.recommendedWeightKg} kg × ${overload.recommendedReps}`;
                      overloadBadgeClass =
                        'bg-primary/10 text-primary border-primary/25';
                    } else if (overload.action === 'ADD_REP') {
                      overloadBadgeText = `Progressione · ${overload.recommendedWeightKg} kg × ${overload.recommendedReps} rip.`;
                      overloadBadgeClass =
                        'bg-primary/10 text-primary border-primary/25';
                    } else if (overload.action === 'HOLD_AND_CONSOLIDATE') {
                      overloadBadgeText = `Mantieni ${overload.recommendedWeightKg} kg · ${overload.recommendedReps} rip.`;
                      overloadBadgeClass =
                        'bg-tertiary-container text-on-tertiary-container border-tertiary/30';
                    } else {
                      overloadBadgeText = `Base iniziale · ${overload.recommendedReps ?? 10} rip.`;
                    }
                  }

                  const slotLabel = labeledExercises[exIdx]?.blockSlotLabel ?? null;
                  const isBlockMember = slotLabel !== null;

                  return (
                    <div
                      key={ex.id || `ex-${exIdx}`}
                      data-testid={isBlockMember ? `live-block-slot-${slotLabel}` : undefined}
                      className={`bg-surface-container-low border border-outline-variant rounded-2xl p-4 sm:p-5 flex flex-col gap-4 shadow-sm ${
                        isBlockMember ? 'border-l-4 border-l-primary' : ''
                      }`}
                    >
                      {/* Exercise Card Header */}
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-lg bg-surface-container text-on-surface-variant border border-outline-variant text-xs font-semibold flex items-center justify-center tabular-nums shrink-0">
                            {exIdx + 1}
                          </span>
                          {isBlockMember && (
                            <span
                              className="px-2 py-0.5 rounded-lg bg-primary/10 text-primary border border-primary/25 text-[11px] font-bold tabular-nums shrink-0"
                              title={ex.blockType === 'CIRCUIT' ? 'Circuito' : 'Superset'}
                            >
                              {slotLabel}
                            </span>
                          )}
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

                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                          {isAdvanced && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={exIdx === 0}
                                onClick={() => void handleMoveExercise(exIdx, -1)}
                                aria-label="Sposta esercizio su"
                                className="p-1.5 rounded-lg bg-surface-container border border-outline-variant text-on-surface-variant hover:text-primary disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={exIdx === session.exercises.length - 1}
                                onClick={() => void handleMoveExercise(exIdx, 1)}
                                aria-label="Sposta esercizio giù"
                                className="p-1.5 rounded-lg bg-surface-container border border-outline-variant text-on-surface-variant hover:text-primary disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          {isBlockMember && ex.blockId ? (
                            <button
                              type="button"
                              data-testid={`live-block-unmerge-${exIdx}`}
                              onClick={() => void handleRemoveFromBlock(exIdx)}
                              className="px-2.5 py-1.5 rounded-xl bg-surface-container border border-primary/30 text-[11px] font-medium text-primary hover:bg-primary/10 transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                              <span>Separa</span>
                            </button>
                          ) : (
                            exIdx < session.exercises.length - 1 && (
                              <button
                                type="button"
                                data-testid={`live-block-merge-${exIdx}`}
                                onClick={() => void handleMergeWithNext(exIdx)}
                                className="px-2.5 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-[11px] font-medium text-on-surface-variant hover:text-primary hover:border-primary/40 transition-colors flex items-center gap-1.5 cursor-pointer"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                <span>Collega in Superset</span>
                              </button>
                            )
                          )}

                          <button
                            type="button"
                            data-testid={`live-exercise-skip-${exIdx}`}
                            onClick={() => void handleToggleSkipExercise(exIdx)}
                            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                              ex.isSkipped
                                ? 'bg-secondary-container text-on-secondary-container border-secondary/40'
                                : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface'
                            }`}
                          >
                            <SkipForward className="w-3.5 h-3.5" />
                            <span>{ex.isSkipped ? 'Riprendi' : 'Salta'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setPlateModalExerciseIdx(exIdx)}
                            className="px-2.5 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-[11px] font-medium text-on-surface-variant hover:text-primary hover:border-primary/40 hover:bg-surface-container-high transition-colors flex items-center gap-1.5 cursor-pointer"
                          >
                            <Disc3 className="w-3.5 h-3.5 text-primary" />
                            <span>Dischi / Warm-up</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              startRestTimer(
                                isBlockMember
                                  ? ex.roundRestSeconds ?? ex.restSeconds ?? 90
                                  : ex.restSeconds || 90,
                                isBlockMember ? 'END_OF_ROUND' : 'STANDARD',
                                isBlockMember ? `Recupero ${slotLabel}` : null,
                              )
                            }
                            className="px-2.5 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-[11px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors flex items-center gap-1.5 tabular-nums cursor-pointer"
                          >
                            <Timer className="w-3.5 h-3.5 text-primary" />
                            <span>
                              Recupero{' '}
                              {isBlockMember
                                ? `${ex.roundRestSeconds ?? ex.restSeconds ?? 90}s giro`
                                : `${ex.restSeconds || 90}s`}
                            </span>
                          </button>
                        </div>
                      </div>

                      {isBlockMember && ex.blockId && (
                        <div className="rounded-xl bg-primary/5 border border-primary/20 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-primary">
                              {ex.blockType === 'CIRCUIT' ? 'Circuito' : 'Superset'} · Slot {slotLabel}
                            </span>
                            <label className="inline-flex items-center gap-1 text-on-surface-variant">
                              <span>Fine giro:</span>
                              <input
                                type="number"
                                min={0}
                                max={600}
                                step={15}
                                value={ex.roundRestSeconds ?? 90}
                                onChange={(e) => {
                                  const nextVal = Math.max(0, Math.min(600, Number(e.target.value) || 0));
                                  void handleUpdateBlockTiming(ex.blockId!, 'roundRestSeconds', nextVal);
                                }}
                                className="w-14 px-1.5 py-0.5 rounded-lg bg-surface-container border border-outline-variant text-on-surface tabular-nums"
                              />
                              <span>s</span>
                            </label>
                            {isAdvanced && (
                              <label className="inline-flex items-center gap-1 text-on-surface-variant">
                                <span>Intra-blocco:</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={300}
                                  step={5}
                                  value={ex.intraBlockRestSeconds ?? 0}
                                  onChange={(e) => {
                                    const nextVal = Math.max(0, Math.min(300, Number(e.target.value) || 0));
                                    void handleUpdateBlockTiming(ex.blockId!, 'intraBlockRestSeconds', nextVal);
                                  }}
                                  className="w-14 px-1.5 py-0.5 rounded-lg bg-surface-container border border-outline-variant text-on-surface tabular-nums"
                                />
                                <span>s</span>
                              </label>
                            )}
                          </div>
                          {isAdvanced && (
                            <label className="inline-flex items-center gap-1.5 text-on-surface-variant cursor-pointer">
                              <input
                                type="checkbox"
                                checked={ex.autoAdvanceEnabled ?? true}
                                onChange={() => handleToggleBlockAutoAdvance(ex.blockId!)}
                                className="accent-primary"
                              />
                              <span>Auto-avanza</span>
                            </label>
                          )}
                        </div>
                      )}

                      {/* Progressive Overload Recommendation Chip */}
                      {overload && (
                        <div className="rounded-xl bg-surface-container border border-outline-variant/80 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5 min-w-0">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold tabular-nums self-start sm:self-auto shrink-0 ${overloadBadgeClass}`}
                            >
                              <TrendingUp className="w-3 h-3 shrink-0" />
                              <span>{overloadBadgeText}</span>
                            </span>
                            <span className="text-[11px] text-on-surface-variant leading-snug">
                              {overload.rationale}
                              {isAdvanced && ghost?.lastSessionDate && (
                                <span className="text-outline ml-1.5 tabular-nums">
                                  · Ultima:{' '}
                                  {new Date(ghost.lastSessionDate).toLocaleDateString('it-IT', {
                                    day: 'numeric',
                                    month: 'short',
                                  })}
                                </span>
                              )}
                            </span>
                          </div>

                          {(overload.recommendedWeightKg !== null ||
                            overload.recommendedReps !== null) && (
                            <button
                              type="button"
                              onClick={() => handleApplyOverload(exIdx, overload)}
                              disabled={!canApplyOverload}
                              title={
                                hasUnsavedWorkingSets
                                  ? 'Applica carico e ripetizioni consigliati alle serie allenanti non ancora salvate'
                                  : 'Tutte le serie allenanti sono già salvate'
                              }
                              className="px-3 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 border border-primary/25 text-primary text-[11px] font-semibold transition-colors shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              Applica
                            </button>
                          )}
                        </div>
                      )}

                      {/* Set Execution Matrix (Table) */}
                      <div className="overflow-x-auto">
                        <table
                          className={`w-full ${
                            isAdvanced ? 'min-w-[600px]' : 'min-w-[420px]'
                          } text-left text-xs border-collapse`}
                        >
                          <thead>
                            <tr className="border-b border-outline-variant text-[11px] text-on-surface-variant uppercase font-semibold">
                              <th className="py-2 px-2 w-14 text-center">Set</th>
                              {isAdvanced && <th className="py-2 px-2 w-32">Tipo</th>}
                              <th className="py-2 px-2 w-24">Precedente</th>
                              <th className="py-2 px-2 w-24">Kg</th>
                              <th className="py-2 px-2 w-20">Reps</th>
                              {isAdvanced && <th className="py-2 px-2 w-16">RPE</th>}
                              <th className="py-2 px-2 w-20 text-center">Fatto</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-outline-variant/50">
                            {ex.sets.map((set, setIdx) => {
                              const ghostSet = ghost?.ghostSets?.find(
                                (g) => g.setOrder === set.setOrder,
                              );
                              const prSummary = ghost?.personalRecords;
                              const numericWeight = Number(set.weightKg) || 0;
                              const numericReps = Number(set.repsCompleted) || 0;
                              const isWorkingRow = set.setType !== 'WARMUP';
                              const beatsWeight = Boolean(
                                prSummary &&
                                  prSummary.bestWeightKg > 0 &&
                                  numericWeight > prSummary.bestWeightKg,
                              );
                              const epley1Rm =
                                isWorkingRow && numericWeight > 0 && numericReps > 0
                                  ? calculateEstimated1RM(numericWeight, numericReps, 'EPLEY')
                                      .estimated1RmKg
                                  : 0;
                              const beats1Rm = Boolean(
                                prSummary &&
                                  prSummary.best1RmKg > 0 &&
                                  epley1Rm > prSummary.best1RmKg,
                              );
                              const isLivePr =
                                isWorkingRow &&
                                numericWeight > 0 &&
                                numericReps > 0 &&
                                (beatsWeight || beats1Rm);

                              return (
                                <tr
                                  key={set.clientSideId}
                                  className={`transition-colors ${
                                    set.isSaved
                                      ? 'bg-primary/5 hover:bg-primary/10'
                                      : 'hover:bg-surface-container/60'
                                  }`}
                                >
                                  {/* Set Order + Live PR! badge */}
                                  <td className="py-2.5 px-2 text-center font-semibold text-on-surface-variant tabular-nums">
                                    <div className="flex flex-col items-center gap-0.5">
                                      <span>#{set.setOrder}</span>
                                      {isLivePr && (
                                        <span
                                          title="Supera il tuo record personale di carico o 1RM stimato"
                                          className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-tertiary-container text-on-tertiary-container border border-tertiary/40 leading-none"
                                        >
                                          PR!
                                        </span>
                                      )}
                                    </div>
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
                                            e.target.value as SetType,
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

                                  {/* Ghost / Precedente Column */}
                                  <td className="py-2.5 px-2 tabular-nums">
                                    {ghostSet ? (
                                      !set.isSaved ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleApplyGhostSet(exIdx, setIdx, ghostSet)
                                          }
                                          title="Copia carico e ripetizioni dalla sessione precedente"
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-container hover:bg-primary/10 border border-outline-variant hover:border-primary/40 text-[11px] font-medium text-on-surface-variant hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
                                        >
                                          <span>
                                            {ghostSet.weightKg} × {ghostSet.repsCompleted}
                                          </span>
                                          {isAdvanced && ghostSet.rpe !== null && (
                                            <span className="text-[10px] opacity-75">
                                              @{ghostSet.rpe}
                                            </span>
                                          )}
                                        </button>
                                      ) : (
                                        <span className="text-[11px] text-on-surface-variant/75 whitespace-nowrap">
                                          {ghostSet.weightKg} × {ghostSet.repsCompleted}
                                          {isAdvanced && ghostSet.rpe !== null
                                            ? ` @${ghostSet.rpe}`
                                            : ''}
                                        </span>
                                      )
                                    ) : (
                                      <span className="text-[11px] text-outline">—</span>
                                    )}
                                  </td>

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
                                          parseFloat(e.target.value) || 0,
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
                                          parseInt(e.target.value, 10) || 0,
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
                                            parseFloat(e.target.value) || undefined,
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
                                      data-testid={`live-set-commit-${exIdx}-${setIdx}`}
                                      className={`w-8 h-8 rounded-xl flex items-center justify-center mx-auto transition-colors cursor-pointer ${
                                        set.isSaved
                                          ? 'bg-primary text-on-primary shadow-sm'
                                          : 'bg-surface-container border border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary'
                                      } ${
                                        !set.isSaved && focusedSetClientId === set.clientSideId
                                          ? 'ring-2 ring-primary ring-offset-1'
                                          : ''
                                      }`}
                                      title={
                                        set.isSaved
                                          ? 'Serie completata (clicca per annullare)'
                                          : 'Segna come eseguita'
                                      }
                                    >
                                      <Check className="w-4 h-4 stroke-[2.5]" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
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
                  );
                })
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

        {/* MODALE CALCOLATORE DISCHI & RAMPA WARM-UP */}
        <PlateCalculatorModal
          isOpen={plateModalTarget !== null}
          onClose={() => setPlateModalExerciseIdx(null)}
          initialTargetWeightKg={plateModalTarget?.initialTargetWeightKg}
          initialReps={plateModalTarget?.initialReps}
          preferences={platePreferences}
          onSavePreferences={handleSavePlatePreferences}
          onInsertWarmupSets={handleInsertWarmupSets}
          exerciseName={plateModalTarget?.exerciseName}
        />
      </div>
    </AppLayout>
  );
}

