import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Alert,
  Modal,
  ScrollView,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import { apiClient } from '../../src/services/api';
import { isDatabaseInitialized } from '../../src/db/client';
import {
  listExercises,
  searchExercises,
  type LocalExerciseRecord,
} from '../../src/db/repositories/exerciseRepository';
import { listMeasurements } from '../../src/db/repositories/measurementRepository';
import { getProfile } from '../../src/db/repositories/profileRepository';
import {
  buildSettingsSyncPayload,
  getSettings,
  updateLocalSettings,
} from '../../src/db/repositories/settingsRepository';
import {
  createWorkoutLog,
  createWorkoutPlan,
  getExerciseGhostBatch,
  listWorkoutLogs,
  listWorkoutPlans,
  markWorkoutPlanSynced,
  parsePrescribedWeightKg,
  setActiveWorkoutPlan,
  softDeleteWorkoutLog,
  upsertWorkoutPlanFromServer,
  type LocalWorkoutLogRecord,
  type LocalWorkoutPlanRecord,
  type SessionExercisePrSummary,
} from '../../src/db/repositories/workoutRepository';
import { useAuthStore } from '../../src/stores/authStore';
import { hapticFeedback } from '../../src/utils/haptics';
import { useOfflineSyncStore, generateClientSideId } from '../../src/services/offlineSyncQueue';
import { LocalWorkoutExercise, LocalWorkoutSet } from '../../src/types/sync';
import { useRestTimer } from '../../src/hooks/useRestTimer';
import { CollapsibleExerciseCard } from '../../src/components/CollapsibleExerciseCard';
import { PlateCalculatorModal } from '../../src/components/PlateCalculatorModal';
import { ExerciseProgressionModal } from '../../src/components/ExerciseProgressionModal';
import { RestTimerBanner } from '../../src/components/workout/RestTimerBanner';
import { MuscleVolumeHeatmapModal } from '../../src/components/workout/MuscleVolumeHeatmapModal';
import { ThemeColors, useThemeColors } from '../../src/stores/themeStore';
import { useExperienceModeStore } from '../../src/stores/experienceModeStore';
import { generateUuid } from '../../src/utils/uuid';
import { DumbbellIcon, FlameIcon } from '../../src/components/ZenIcons';
import {
  DEFAULT_GYM_PLATE_PREFERENCES,
  assignBlockLabels,
  calculateWorkoutExpenditure,
  createBlockFromExercises,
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
  type GymPlatePreferences,
  type LiveSessionState,
  type WarmupRampStep,
} from '@harukaizen/shared';

function cloneDefaultFreeExercises(): LocalWorkoutExercise[] {
  return [
    {
      id: generateUuid(),
      exerciseId: 'seed-ex-bench-press',
      exerciseName: 'Panca Piana con Bilanciere',
      notes: 'RPE 8 target, fermo al petto 1s',
      sets: [
        { id: generateUuid(), setNumber: 1, setType: 'WORKING', weightKg: 80, repsCompleted: 8, rpe: 8, completed: false },
        { id: generateUuid(), setNumber: 2, setType: 'WORKING', weightKg: 82.5, repsCompleted: 8, rpe: 8.5, completed: false },
        { id: generateUuid(), setNumber: 3, setType: 'WORKING', weightKg: 85, repsCompleted: 6, rpe: 9, completed: false },
      ],
    },
    {
      id: generateUuid(),
      exerciseId: 'seed-ex-incline-db-press',
      exerciseName: 'Spinte Manubri su Panca Inclinata',
      notes: 'Inclinazione 30 gradi',
      sets: [
        { id: generateUuid(), setNumber: 1, setType: 'WORKING', weightKg: 28, repsCompleted: 10, rpe: 8, completed: false },
        { id: generateUuid(), setNumber: 2, setType: 'WORKING', weightKg: 28, repsCompleted: 10, rpe: 8.5, completed: false },
        { id: generateUuid(), setNumber: 3, setType: 'FAILURE', weightKg: 28, repsCompleted: 9, rpe: 10, completed: false },
      ],
    },
  ];
}

export default function WorkoutScreen() {
  const colors = useThemeColors();
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const appMode = useAuthStore((state) => state.appMode);
  const isStandalone = appMode === 'STANDALONE';

  // 1. Schermo sempre attivo per tutta la sessione di palestra
  useKeepAwake();

  // 2. Offline Store unificato (Outbox idempotente)
  const { enqueueMutation: enqueueOfflineMutation, flushQueue: flushOfflineQueue } =
    useOfflineSyncStore();

  // 3. Rest Timer Hook matematico
  const {
    secondsRemaining,
    isRunning,
    formattedTime,
    progress,
    restKind,
    contextLabel,
    startTimer,
    addSeconds,
    subtractSeconds,
    cancelTimer,
  } = useRestTimer(90);

  // Piani di allenamento e storico
  const [plans, setPlans] = useState<LocalWorkoutPlanRecord[]>([]);
  const [historyLogs, setHistoryLogs] = useState<LocalWorkoutLogRecord[]>([]);
  const [selectedPlanDayId, setSelectedPlanDayId] = useState<string>('FREE');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [sessionStartTime] = useState<number>(() => Date.now());

  // Profilo utente per idoneità stima calorie
  const [userBirthDate, setUserBirthDate] = useState<string | null>(null);
  const [userMeasurements, setUserMeasurements] = useState<any[]>([]);

  // Stato Sessione Attiva
  const [workoutTitle, setWorkoutTitle] = useState('Sessione Spinta · Push');
  const [notes, setNotes] = useState('');
  const [exercises, setExercises] = useState<LocalWorkoutExercise[]>(() =>
    cloneDefaultFreeExercises()
  );
  const [focusedSetId, setFocusedSetId] = useState<string | null>(null);

  const labeledExercises = useMemo(() => assignBlockLabels(exercises), [exercises]);

  const buildMobileLiveSessionState = useCallback(
    (
      list: LocalWorkoutExercise[],
      overrideToggle?: { exIdx: number; sIdx: number },
    ): LiveSessionState => ({
      exercises: list.map((ex, exIdx) => ({
        id: ex.id,
        exerciseName: ex.exerciseName,
        orderIndex: ex.orderIndex ?? exIdx,
        isSkipped: Boolean(ex.isSkipped),
        restSeconds: ex.restSeconds ?? 90,
        blockId: ex.blockId ?? null,
        blockType: ex.blockType ?? null,
        blockPosition: ex.blockPosition ?? null,
        roundRestSeconds: ex.roundRestSeconds ?? null,
        intraBlockRestSeconds: ex.intraBlockRestSeconds ?? null,
        autoAdvanceEnabled: ex.autoAdvanceEnabled ?? true,
        sets: ex.sets.map((s, sIdx) => ({
          id: s.id,
          setType: s.setType,
          isWarmup: s.setType === 'WARMUP',
          orderIndex: s.setNumber,
          isCompleted:
            overrideToggle && overrideToggle.exIdx === exIdx && overrideToggle.sIdx === sIdx
              ? !s.completed
              : Boolean(s.completed),
        })),
      })),
    }),
    [],
  );

  const handleMergeWithNext = useCallback((exIdx: number) => {
    void hapticFeedback.light();
    setExercises((prev) => {
      if (exIdx < 0 || exIdx >= prev.length - 1) return prev;
      const current = prev[exIdx];
      const next = prev[exIdx + 1];
      const blockId = current.blockId || next.blockId || generateUuid();
      const selectors = prev
        .map((ex, idx) => (ex.blockId === blockId || idx === exIdx || idx === exIdx + 1 ? idx : -1))
        .filter((idx) => idx >= 0);
      return createBlockFromExercises(prev, selectors, {
        blockId,
        roundRestSeconds: current.roundRestSeconds ?? current.restSeconds ?? 90,
        intraBlockRestSeconds: current.intraBlockRestSeconds ?? 0,
      }).map((ex, idx) => ({ ...ex, orderIndex: idx }));
    });
  }, []);

  const handleRemoveFromBlock = useCallback((exIdx: number) => {
    void hapticFeedback.light();
    setExercises((prev) =>
      removeExerciseFromBlock(prev, exIdx).map((ex, idx) => ({ ...ex, orderIndex: idx })),
    );
  }, []);

  const handleToggleSkip = useCallback((exIdx: number) => {
    void hapticFeedback.light();
    setExercises((prev) =>
      prev.map((ex, idx) => (idx === exIdx ? { ...ex, isSkipped: !ex.isSkipped } : ex)),
    );
  }, []);

  const handleMoveExercise = useCallback((exIdx: number, dir: -1 | 1) => {
    void hapticFeedback.light();
    setExercises((prev) => {
      const targetIdx = exIdx + dir;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const temp = next[exIdx];
      next[exIdx] = next[targetIdx];
      next[targetIdx] = temp;
      return normalizeExerciseBlocks(next).map((ex, idx) => ({ ...ex, orderIndex: idx }));
    });
  }, []);

  const handleToggleAutoAdvance = useCallback((blockId: string) => {
    void hapticFeedback.light();
    setExercises((prev) => {
      const member = prev.find((ex) => ex.blockId === blockId);
      const nextVal = !(member?.autoAdvanceEnabled ?? true);
      return prev.map((ex) =>
        ex.blockId === blockId ? { ...ex, autoAdvanceEnabled: nextVal } : ex,
      );
    });
  }, []);

  const handleAdjustBlockRest = useCallback(
    (blockId: string, field: 'roundRestSeconds' | 'intraBlockRestSeconds', delta: number) => {
      void hapticFeedback.light();
      const maxVal = field === 'roundRestSeconds' ? 600 : 300;
      const fallback = field === 'roundRestSeconds' ? 90 : 0;
      setExercises((prev) =>
        prev.map((ex) => {
          if (ex.blockId !== blockId) return ex;
          const current = ex[field] ?? fallback;
          return { ...ex, [field]: Math.max(0, Math.min(maxVal, current + delta)) };
        }),
      );
    },
    [],
  );

  // Modali aggiunta esercizio, nuova scheda e storico
  const [isAddModalVisible, setIsAddModalVisible] = useState(false);
  const [newExName, setNewExName] = useState('');
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isHeatmapOpen, setIsHeatmapOpen] = useState(false);
  const [isCreatePlanOpen, setIsCreatePlanOpen] = useState(false);
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanDayName, setNewPlanDayName] = useState('Giorno A');
  const [newPlanDraftExercises, setNewPlanDraftExercises] = useState<
    { exerciseId: string; exerciseName: string; sets: string; reps: string; weightKg: string }[]
  >([]);
  const [planExQuery, setPlanExQuery] = useState('');

  // Sprint 7 Gym Pro State (Ghost, Overload, Plate Calculator, PRs & Progression)
  const [gymPlatePreferences, setGymPlatePreferences] = useState<GymPlatePreferences>(() =>
    normalizeGymPlatePreferences(DEFAULT_GYM_PLATE_PREFERENCES),
  );
  const [ghostRevision, setGhostRevision] = useState(0);
  const [postWorkoutPrs, setPostWorkoutPrs] = useState<SessionExercisePrSummary[]>([]);
  const [plateModalState, setPlateModalState] = useState<{
    visible: boolean;
    exerciseIndex: number | null;
    exerciseName: string;
    targetWeightKg: number;
    workingReps: number;
  }>({
    visible: false,
    exerciseIndex: null,
    exerciseName: '',
    targetWeightKg: 60,
    workingReps: 8,
  });
  const [progressionModalState, setProgressionModalState] = useState<{
    visible: boolean;
    exerciseId: string | null;
    exerciseName: string | null;
    repsTarget: string | null;
  }>({
    visible: false,
    exerciseId: null,
    exerciseName: null,
    repsTarget: null,
  });

  const refreshLocalWorkoutState = useCallback(() => {
    if (!isDatabaseInitialized()) return;
    try {
      const localPlans = listWorkoutPlans();
      setPlans(localPlans);
      setHistoryLogs(listWorkoutLogs(30));

      const settings = getSettings();
      if (settings.gymPlatePreferences) {
        setGymPlatePreferences(normalizeGymPlatePreferences(settings.gymPlatePreferences));
      }

      const profile = getProfile();
      setUserBirthDate(profile.birthDate);

      const measurements = listMeasurements(100);
      setUserMeasurements(
        measurements.map((m) => ({
          weightKg: m.weightKg,
          recordedAt: m.recordedAt,
          createdAt: m.createdAt,
        })),
      );
      setGhostRevision((prev) => prev + 1);
    } catch (err) {
      console.warn('[Workout] Errore caricamento SQLite:', err);
    }
  }, []);

  const ghostMap = useMemo<Record<string, GhostAndOverloadResult>>(() => {
    void ghostRevision;
    if (!isDatabaseInitialized() || exercises.length === 0) return {};
    try {
      const ids: string[] = [];
      const repsTargets: Record<string, string> = {};
      const exerciseNames: Record<string, string> = {};
      for (const ex of exercises) {
        if (!ex.exerciseId) continue;
        ids.push(ex.exerciseId);
        if (ex.repsTarget) repsTargets[ex.exerciseId] = ex.repsTarget;
        if (ex.exerciseName) exerciseNames[ex.exerciseId] = ex.exerciseName;
      }
      if (ids.length === 0) return {};
      return getExerciseGhostBatch(ids, { repsTargets, exerciseNames });
    } catch {
      return {};
    }
  }, [exercises, ghostRevision]);

  const handleSavePlatePreferences = useCallback(
    async (nextPrefs: GymPlatePreferences) => {
      const clean = normalizeGymPlatePreferences(nextPrefs);
      setGymPlatePreferences(clean);
      if (!isDatabaseInitialized()) return;
      try {
        const updated = updateLocalSettings(
          { gymPlatePreferences: clean },
          { syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING' },
        );
        if (!isStandalone) {
          const payload = buildSettingsSyncPayload(updated);
          if (payload) {
            await enqueueOfflineMutation('UPDATE_SETTINGS', payload, 'sync-settings-local');
          }
        }
      } catch (err) {
        console.warn('[Workout] Errore salvataggio preferenze dischi:', err);
      }
    },
    [enqueueOfflineMutation, isStandalone],
  );

  const handleInsertWarmupSets = useCallback(
    (steps: WarmupRampStep[]) => {
      const targetIdx = plateModalState.exerciseIndex;
      if (targetIdx === null || steps.length === 0) return;
      setExercises((prev) =>
        prev.map((ex, ei) => {
          if (ei !== targetIdx) return ex;
          const warmupRows: LocalWorkoutSet[] = steps.map((step, idx) => ({
            id: generateUuid(),
            setNumber: idx + 1,
            setType: 'WARMUP',
            weightKg: step.weightKg,
            repsCompleted: step.reps,
            rpe: 5,
            completed: false,
          }));
          const combined = [...warmupRows, ...ex.sets].map((s, sIdx) => ({
            ...s,
            setNumber: sIdx + 1,
          }));
          return { ...ex, sets: combined };
        }),
      );
    },
    [plateModalState.exerciseIndex],
  );

  const handleApplyOverload = useCallback((exIdx: number, weightKg: number, reps: number) => {
    setExercises((prev) =>
      prev.map((ex, ei) => {
        if (ei !== exIdx) return ex;
        return {
          ...ex,
          sets: ex.sets.map((s) =>
            s.completed || s.setType === 'WARMUP'
              ? s
              : { ...s, weightKg, repsCompleted: reps },
          ),
        };
      }),
    );
  }, []);

  const handlePrefillGhost = useCallback(
    (exIdx: number) => {
      setExercises((prev) =>
        prev.map((ex, ei) => {
          if (ei !== exIdx) return ex;
          const ghostSets = ghostMap[ex.exerciseId]?.ghostSets ?? [];
          if (ghostSets.length === 0) return ex;
          return {
            ...ex,
            sets: ex.sets.map((s, sIdx) => {
              if (s.completed) return s;
              const match = ghostSets[sIdx];
              if (!match) return s;
              return {
                ...s,
                weightKg: match.weightKg > 0 ? match.weightKg : s.weightKg,
                repsCompleted: match.repsCompleted > 0 ? match.repsCompleted : s.repsCompleted,
                rpe: match.rpe ?? s.rpe,
              };
            }),
          };
        }),
      );
    },
    [ghostMap],
  );

  useFocusEffect(
    useCallback(() => {
      refreshLocalWorkoutState();
    }, [refreshLocalWorkoutState]),
  );

  useEffect(() => {
    let active = true;
    (async () => {
      await Promise.resolve();
      if (!active) return;
      refreshLocalWorkoutState();
      if (isStandalone) return;

      try {
        const [plansRes, userRes, measRes] = await Promise.all([
          apiClient.get('/workout/plans').catch(() => ({ data: { data: [] } })),
          apiClient.get('/users/me').catch(() => ({ data: null })),
          apiClient.get('/measurements').catch(() => ({ data: { data: [] } })),
        ]);
        if (!active) return;

        const list = plansRes.data?.data || plansRes.data;
        if (Array.isArray(list) && list.length > 0 && isDatabaseInitialized()) {
          for (const p of list) {
            upsertWorkoutPlanFromServer(p);
          }
        }

        const user = userRes.data?.data || userRes.data;
        if (user?.birthDate) {
          setUserBirthDate(user.birthDate);
        }

        const measurements = measRes.data?.data || measRes.data;
        if (Array.isArray(measurements) && measurements.length > 0) {
          setUserMeasurements(measurements);
        }
        refreshLocalWorkoutState();
      } catch {
        // Fallback silenzioso sui dati SQLite
      }
    })();
    return () => {
      active = false;
    };
  }, [isStandalone, refreshLocalWorkoutState]);

  const catalogMatches = useMemo<LocalExerciseRecord[]>(() => {
    if (!isAddModalVisible || !isDatabaseInitialized()) return [];
    if (newExName.trim().length >= 2) {
      return searchExercises(newExName.trim(), undefined, 15);
    }
    return listExercises().slice(0, 12);
  }, [newExName, isAddModalVisible]);

  // Seleziona un giorno da un piano assegnato o sessione libera
  const handleSelectDay = (dayId: string, dayName: string, dayExercises?: any[], planId?: string) => {
    setSelectedPlanDayId(dayId);
    setSelectedPlanId(planId || null);
    setWorkoutTitle(dayName);

    if (dayId === 'FREE' || !dayExercises || dayExercises.length === 0) {
      setExercises(cloneDefaultFreeExercises());
      return;
    }

    // Mappa esercizi dal piano strutturato risolvendo pesi testuali tipo "80kg" senza NaN (NEW-03)
    const mapped: LocalWorkoutExercise[] = dayExercises.map((dex: any, idx: number) => {
      const setsCount = Number(dex.sets || dex.setsCount || dex.targetSets || 3);
      const rawReps = String(dex.repsTarget || dex.targetReps || '10');
      const targetRepsNum = parseInt(rawReps.match(/\d+/)?.[0] || '10', 10);
      const targetWeightNum = parsePrescribedWeightKg(
        dex.weightTargetKg ?? dex.targetWeightKg,
        dex.weightTarget,
      );
      const targetRpeNum = Number(dex.rpeTarget ?? dex.targetRpe ?? 8);
      const restSec = Number(dex.restSeconds ?? 90);

      const sets: LocalWorkoutSet[] = [];
      for (let s = 1; s <= setsCount; s++) {
        sets.push({
          id: generateUuid(),
          setNumber: s,
          setType: 'WORKING',
          weightKg: targetWeightNum,
          repsCompleted: targetRepsNum,
          rpe: targetRpeNum,
          completed: false,
          prescribedWeightKg: targetWeightNum,
          prescribedReps: targetRepsNum,
        });
      }

      return {
        id: generateUuid(),
        exerciseId: dex.exerciseId || dex.id || generateUuid(),
        exerciseName: dex.exercise?.name || dex.name || `Esercizio ${idx + 1}`,
        notes: dex.notes || dex.exercise?.instructions || '',
        isExtraExercise: false,
        restSeconds: restSec,
        repsTarget: rawReps,
        weightTarget: targetWeightNum,
        orderIndex: idx,
        blockId: dex.blockId ?? null,
        blockType: dex.blockType ?? 'STRAIGHT',
        blockPosition: dex.blockPosition ?? null,
        roundRestSeconds: dex.roundRestSeconds ?? null,
        intraBlockRestSeconds: dex.intraBlockRestSeconds ?? null,
        sets,
      };
    });

    setExercises(mapped);
  };

  // Azioni sulle Serie: Toggle completamento con Haptics Medium & Rest Timer automatico
  const handleToggleSet = async (exIdx: number, sIdx: number) => {
    const targetEx = exercises[exIdx];
    const targetSet = targetEx?.sets[sIdx];
    if (!targetEx || !targetSet) return;

    const nextCompleted = !targetSet.completed;
    setExercises((prev) =>
      prev.map((ex, ei) =>
        ei !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, si) =>
                si !== sIdx ? s : { ...s, completed: !s.completed }
              ),
            }
      )
    );

    if (nextCompleted) {
      // Feedback aptico Medium conforme alle specifiche
      try {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch {}

      // Rest Timer contestuale Superset/Circuito (Spec A2: INTRA_BLOCK vs END_OF_ROUND)
      const decision = getNextActiveSet(
        buildMobileLiveSessionState(exercises, { exIdx, sIdx }),
        targetSet.id,
      );
      if (decision.reason === 'SET_NOT_FOUND') {
        startTimer(targetEx.restSeconds || 90, targetEx.exerciseName);
      } else {
        if (decision.autoAdvanceApplied || decision.nextSetId) {
          setFocusedSetId(decision.nextSetId);
        }
        if (decision.timerAction !== 'NONE' && decision.restSeconds > 0) {
          startTimer(decision.restSeconds, decision.bannerLabel ?? targetEx.exerciseName, {
            restKind: decision.timerAction,
            contextLabel: decision.bannerLabel,
          });
        } else if (isRunning && restKind === 'INTRA_BLOCK') {
          cancelTimer();
        }
      }
    } else {
      await hapticFeedback.light();
      const effect = resolveUndoSetEffect(
        buildMobileLiveSessionState(exercises),
        targetSet.id,
        {
          isActive: isRunning,
          restKind,
          exerciseId: targetEx.id,
          blockId: targetEx.blockId ?? null,
        },
      );
      setFocusedSetId(effect.focusSetId);
      if (effect.cancelRestTimer) {
        cancelTimer();
      }
    }
  };

  const handleUpdateWeight = async (exIdx: number, sIdx: number, delta: number) => {
    await hapticFeedback.light();
    setExercises((prev) =>
      prev.map((ex, ei) =>
        ei !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, si) =>
                si !== sIdx
                  ? s
                  : { ...s, weightKg: Math.max(0, +(s.weightKg + delta).toFixed(1)) }
              ),
            }
      )
    );
  };

  const handleUpdateReps = async (exIdx: number, sIdx: number, delta: number) => {
    await hapticFeedback.light();
    setExercises((prev) =>
      prev.map((ex, ei) =>
        ei !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, si) =>
                si !== sIdx
                  ? s
                  : { ...s, repsCompleted: Math.max(0, s.repsCompleted + delta) }
              ),
            }
      )
    );
  };

  const handleUpdateSetType = (exIdx: number, sIdx: number) => {
    hapticFeedback.light();
    const order: ('WORKING' | 'WARMUP' | 'DROPSET' | 'FAILURE')[] = [
      'WORKING',
      'WARMUP',
      'DROPSET',
      'FAILURE',
    ];
    setExercises((prev) =>
      prev.map((ex, ei) =>
        ei !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, si) => {
                if (si !== sIdx) return s;
                const current = s.setType || 'WORKING';
                const nextIdx = (order.indexOf(current) + 1) % order.length;
                return { ...s, setType: order[nextIdx] };
              }),
            }
      )
    );
  };

  const handleUpdateRpe = (exIdx: number, sIdx: number, delta: number) => {
    hapticFeedback.light();
    setExercises((prev) =>
      prev.map((ex, ei) =>
        ei !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, si) => {
                if (si !== sIdx) return s;
                let currentRpe = s.rpe || 8;
                currentRpe += delta;
                if (currentRpe > 10) currentRpe = 5;
                return { ...s, rpe: +currentRpe.toFixed(1) };
              }),
            }
      )
    );
  };

  const handleAddSet = (exIdx: number) => {
    setExercises((prev) =>
      prev.map((ex, ei) => {
        if (ei !== exIdx) return ex;
        const last = ex.sets[ex.sets.length - 1];
        const newSet: LocalWorkoutSet = {
          id: generateUuid(),
          setNumber: ex.sets.length + 1,
          setType: isAdvanced && last?.setType ? last.setType : 'WORKING',
          weightKg: last ? last.weightKg : 50,
          repsCompleted: last ? last.repsCompleted : 10,
          rpe: isAdvanced && last ? last.rpe : 8,
          completed: false,
        };
        return {
          ...ex,
          sets: [...ex.sets, newSet],
        };
      })
    );
  };

  const handleAddExerciseSubmit = (selectedCatalog?: LocalExerciseRecord) => {
    const chosenName = selectedCatalog?.name ?? newExName.trim();
    if (!chosenName) return;
    const newExercise: LocalWorkoutExercise = {
      id: generateUuid(),
      exerciseId: selectedCatalog?.id ?? generateUuid(),
      exerciseName: chosenName,
      isExtraExercise: true,
      restSeconds: 90,
      sets: [
        { id: generateUuid(), setNumber: 1, setType: 'WORKING', weightKg: 20, repsCompleted: 10, rpe: 8, completed: false },
      ],
    };
    setExercises((prev) => [...prev, newExercise]);
    setNewExName('');
    setIsAddModalVisible(false);
  };

  // Helper messaggio per idoneità stima calorie
  const getEligibilityMessage = (eligibility: string): string | null => {
    switch (eligibility) {
      case 'MINOR':
        return 'Non disp. per minorenni';
      case 'AGE_UNKNOWN':
        return 'Data nascita mancante';
      case 'WEIGHT_UNKNOWN':
        return 'Peso mancante';
      default:
        return null;
    }
  };

  // Risoluzione pura fisiologica del peso utente (packages/shared)
  const weightResolution = React.useMemo(() => {
    return resolveUserWeightKg({
      measurements: userMeasurements,
      workoutDate: sessionStartTime ? new Date(sessionStartTime) : new Date(),
    });
  }, [userMeasurements, sessionStartTime]);
  const userWeightKg = weightResolution.weightKg;

  // Calcolo volume e calorie stimate fisiologiche
  const { totalVolumeKg, completedSetsCount, estimatedCalories, eligibilityMessage, weightWarning } = React.useMemo(() => {
    let setsCount = 0;
    const setsInput: BiomechanicalSetInput[] = [];

    exercises.forEach((ex) => {
      ex.sets.forEach((s) => {
        if (s.completed) {
          setsCount++;
          setsInput.push({
            setType: s.setType,
            repsCompleted: s.repsCompleted,
            weightKg: s.weightKg,
            rpe: s.rpe,
            exerciseName: ex.exerciseName,
          });
        }
      });
    });

    const eligibility = getCalorieEstimateEligibility({
      birthDate: userBirthDate,
      weightKg: userWeightKg,
      referenceDate: new Date(sessionStartTime),
    });

    const isEligible = isEligibleForCalorieEstimate(eligibility);

    const result = calculateWorkoutExpenditure({
      sets: setsInput,
      userWeightKg: userWeightKg ?? 75,
    });

    return {
      totalVolumeKg: result.totalWorkingVolumeKg,
      completedSetsCount: setsCount,
      estimatedCalories: isEligible ? result.caloriesBurned : null,
      eligibilityMessage: getEligibilityMessage(eligibility),
      weightWarning: weightResolution.weightWarning,
    };
  }, [exercises, userBirthDate, userWeightKg, sessionStartTime, weightResolution.weightWarning]);

  // Fine Allenamento: salvataggio SQLite + eventuale sync server se CLOUD_PAIRED
  const handleFinishWorkout = async () => {
    const completedSetsOnly = exercises
      .map((ex, exIdx) => ({
        exerciseId: ex.exerciseId,
        exerciseName: ex.exerciseName,
        notes: ex.notes || undefined,
        isExtraExercise: Boolean(ex.isExtraExercise),
        orderIndex: ex.orderIndex ?? exIdx,
        isSkipped: Boolean(ex.isSkipped),
        blockId: ex.blockId ?? null,
        blockType: ex.blockType ?? 'STRAIGHT',
        blockPosition: ex.blockPosition ?? null,
        roundRestSeconds: ex.roundRestSeconds ?? null,
        intraBlockRestSeconds: ex.intraBlockRestSeconds ?? null,
        sets: ex.sets
          .filter((s) => s.completed)
          .map((s) => ({
            setNumber: s.setNumber,
            setType: s.setType || 'WORKING',
            weightKg: s.weightKg,
            repsCompleted: s.repsCompleted,
            rpe: s.rpe,
          })),
      }))
      .filter((ex) => ex.sets.length > 0);

    if (completedSetsOnly.length === 0) {
      Alert.alert(
        'Nessuna serie completata',
        'Spunta almeno una serie completata prima di salvare l’allenamento.',
      );
      return;
    }

    await hapticFeedback.success();

    const clientSyncId = generateClientSideId();
    const clientCapturedAt = new Date().toISOString();
    const startedAtIso = new Date(sessionStartTime).toISOString();
    const durationMinutes = Math.max(1, Math.round((Date.now() - sessionStartTime) / 60000));

    let savedNewPrs: SessionExercisePrSummary[] = [];

    if (isDatabaseInitialized()) {
      try {
        const savedLog = createWorkoutLog({
          id: clientSyncId,
          clientSideId: clientSyncId,
          planId: selectedPlanId ?? null,
          date: clientCapturedAt,
          dayNameSnapshot: workoutTitle,
          startedAt: startedAtIso,
          finishedAt: clientCapturedAt,
          durationMinutes,
          caloriesBurned: estimatedCalories ?? null,
          notes: notes.trim() || null,
          exercises: completedSetsOnly.map((ex) => ({
            exerciseId: ex.exerciseId,
            exerciseNameSnapshot: ex.exerciseName,
            notes: ex.notes ?? null,
            isExtraExercise: ex.isExtraExercise,
            orderIndex: ex.orderIndex,
            blockId: ex.blockId,
            blockType: ex.blockType,
            blockPosition: ex.blockPosition,
            roundRestSeconds: ex.roundRestSeconds,
            intraBlockRestSeconds: ex.intraBlockRestSeconds,
            sets: ex.sets.map((s) => ({
              orderIndex: s.setNumber,
              setOrder: s.setNumber,
              setType: s.setType,
              repsCompleted: s.repsCompleted,
              weightKg: s.weightKg,
              rpe: s.rpe ?? null,
            })),
          })),
          syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        });
        savedNewPrs = savedLog.newPRs ?? [];
        setPostWorkoutPrs(savedNewPrs);
        refreshLocalWorkoutState();
      } catch (err) {
        console.warn('[Workout] Errore salvataggio SQLite sessione:', err);
      }
    }

    const prNotice =
      savedNewPrs.length > 0
        ? `\n\n🏆 Nuovi PR: ${savedNewPrs.map((p) => `${p.exerciseName} (${p.currentBestWeightKg} kg)`).join(', ')}`
        : '';

    if (isStandalone) {
      Alert.alert(
        'Allenamento salvato',
        `La sessione è stata salvata localmente sul tuo telefono.${prNotice}`,
      );
      return;
    }

    const payload = {
      clientSideId: clientSyncId,
      clientUpdatedAt: clientCapturedAt,
      planId: selectedPlanId || undefined,
      dayNameSnapshot: workoutTitle,
      workoutName: workoutTitle,
      name: workoutTitle,
      startedAt: startedAtIso,
      finishedAt: clientCapturedAt,
      clientCapturedAt,
      notes,
      durationMinutes,
      caloriesBurned: estimatedCalories ?? undefined,
      exercises: completedSetsOnly,
    };

    await enqueueOfflineMutation('CREATE_WORKOUT_LOG', payload, clientSyncId);

    Alert.alert(
      'Allenamento registrato',
      `La sessione è stata salvata sul dispositivo ed è pronta per la sincronizzazione con il tuo server.${prNotice}`,
      [
        {
          text: 'Sincronizza ora',
          onPress: async () => {
            const res = await flushOfflineQueue();
            refreshLocalWorkoutState();
            Alert.alert('Sincronizzazione completata', `${res.synced} inviati, ${res.failed} in attesa.`);
          },
        },
        { text: 'OK', style: 'cancel' },
      ]
    );
  };

  const handleSaveNewPlan = async () => {
    const trimmedName = newPlanName.trim();
    if (!trimmedName) {
      Alert.alert('Nome scheda mancante', 'Inserisci un nome per la scheda.');
      return;
    }
    if (newPlanDraftExercises.length === 0) {
      Alert.alert('Nessun esercizio', 'Aggiungi almeno un esercizio alla scheda.');
      return;
    }
    if (!isDatabaseInitialized()) return;

    const created = createWorkoutPlan({
      name: trimmedName,
      isActive: true,
      syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
      days: [
        {
          name: newPlanDayName.trim() || 'Giorno A',
          orderIndex: 1,
          exercises: newPlanDraftExercises.map((ex, idx) => ({
            exerciseId: ex.exerciseId,
            exerciseName: ex.exerciseName,
            orderIndex: idx + 1,
            sets: Math.max(1, parseInt(ex.sets, 10) || 3),
            repsTarget: ex.reps.trim() || '8-12',
            weightTargetKg: parsePrescribedWeightKg(ex.weightKg, ex.weightKg) || null,
            weightTarget: ex.weightKg.trim() || null,
            restSeconds: 90,
          })),
        },
      ],
    });

    if (!isStandalone) {
      const cid = created.clientSideId || created.id;
      const planPayload = {
        clientSideId: cid,
        name: created.name,
        isActive: created.isActive,
        days: created.days.map((d) => ({
          name: d.name,
          orderIndex: d.orderIndex,
          exercises: d.exercises.map((ex) => ({
            exerciseId: ex.exerciseId,
            orderIndex: ex.orderIndex,
            sets: ex.sets,
            repsTarget: ex.repsTarget,
            weightTarget: ex.weightTarget,
            weightTargetKg: ex.weightTargetKg,
            restSeconds: ex.restSeconds,
          })),
        })),
      };
      try {
        const res = await apiClient.post('/workout/plans', planPayload);
        const srv = res.data?.data ?? res.data;
        if (srv?.id) markWorkoutPlanSynced(created.id, srv.id);
      } catch {
        await enqueueOfflineMutation('CREATE_WORKOUT_PLAN', planPayload, cid);
      }
    }

    setNewPlanName('');
    setNewPlanDayName('Giorno A');
    setNewPlanDraftExercises([]);
    setPlanExQuery('');
    setIsCreatePlanOpen(false);
    refreshLocalWorkoutState();

    const firstDay = created.days[0];
    if (firstDay) {
      handleSelectDay(firstDay.id, `${created.name} - ${firstDay.name}`, firstDay.exercises, created.id);
    }
    await hapticFeedback.success();
  };

  const planCatalogCandidates = useMemo(() => {
    if (!isDatabaseInitialized() || !isCreatePlanOpen) return [];
    if (planExQuery.trim().length >= 2) {
      return searchExercises(planExQuery.trim(), undefined, 10);
    }
    return listExercises().slice(0, 10);
  }, [planExQuery, isCreatePlanOpen]);

  return (
    <View testID="workout-screen" style={styles.container}>
      <FlatList
        data={exercises}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View style={styles.headerArea}>
            <View style={styles.topActionHeader}>
              <View style={[styles.liveBadge, { marginBottom: 0 }]}>
                <View style={styles.liveDot} />
                <Text style={styles.liveBadgeText}>Sessione attiva · Schermo acceso</Text>
              </View>
              <View style={styles.topMiniActions}>
                <TouchableOpacity
                  style={styles.miniHeaderBtn}
                  onPress={() =>
                    setProgressionModalState({
                      visible: true,
                      exerciseId: exercises[0]?.exerciseId ?? null,
                      exerciseName: exercises[0]?.exerciseName ?? null,
                      repsTarget: exercises[0]?.repsTarget ?? null,
                    })
                  }
                >
                  <Text style={styles.miniHeaderBtnText}>PR & Grafici</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="workout-create-plan-btn"
                  style={styles.miniHeaderBtn}
                  onPress={() => setIsCreatePlanOpen(true)}
                >
                  <Text style={styles.miniHeaderBtnText}>+ Scheda</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.miniHeaderBtn}
                  onPress={() => {
                    refreshLocalWorkoutState();
                    setIsHistoryOpen(true);
                  }}
                >
                  <Text style={styles.miniHeaderBtnText}>Storico ({historyLogs.length})</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="workout-open-heatmap-btn"
                  accessibilityLabel="Apri heatmap volume muscolare"
                  style={styles.miniHeaderBtn}
                  onPress={() => setIsHeatmapOpen(true)}
                >
                  <Text style={styles.miniHeaderBtnText}>Volume</Text>
                </TouchableOpacity>
              </View>
            </View>

            {postWorkoutPrs.length > 0 && (
              <View style={styles.prCelebrationCard}>
                <View style={styles.prCelebrationHeader}>
                  <Text style={styles.prCelebrationTitle}>Nuovi Record Personali (PR)!</Text>
                  <TouchableOpacity onPress={() => setPostWorkoutPrs([])}>
                    <Text style={styles.prCelebrationDismiss}>Chiudi</Text>
                  </TouchableOpacity>
                </View>
                {postWorkoutPrs.map((pr, idx) => (
                  <Text key={`${pr.exerciseId ?? pr.exerciseName}-${idx}`} style={styles.prCelebrationLine}>
                    • {pr.exerciseName}: {pr.currentBestWeightKg} kg · 1RM {pr.currentBest1RmKg} kg ({pr.newPrTypes.join(', ')})
                  </Text>
                ))}
              </View>
            )}

            {/* Riepilogo Sessione */}
            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <View style={styles.statLabelRow}>
                  <DumbbellIcon size={13} color={colors.primary} />
                  <Text style={styles.statLabel}>Volume</Text>
                </View>
                <Text style={styles.statValue}>{totalVolumeKg} kg</Text>
              </View>

              <View style={styles.statBox}>
                <Text style={styles.statLabel}>Serie</Text>
                <Text style={styles.statValue}>{completedSetsCount}</Text>
              </View>

              <View style={styles.statBox}>
                <View style={styles.statLabelRow}>
                  <FlameIcon size={13} color={colors.secondary} />
                  <Text style={styles.statLabel}>Calorie stimate</Text>
                </View>
                <Text style={styles.statValueSecondary}>
                  {estimatedCalories !== null ? `~${estimatedCalories} kcal` : '— kcal'}
                </Text>
                {isAdvanced && <Text style={styles.statSubHint}>Al netto del basale</Text>}
                {estimatedCalories === null && eligibilityMessage ? (
                  <Text style={styles.statWarningHint}>{eligibilityMessage}</Text>
                ) : weightWarning ? (
                  <Text style={styles.statWarningHint}>{weightWarning}</Text>
                ) : null}
              </View>
            </View>

            {/* Selettore Schede / Sessione Libera */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.planPillRow}
            >
              <TouchableOpacity
                style={[
                  styles.planPill,
                  selectedPlanDayId === 'FREE' && styles.planPillActive,
                ]}
                onPress={() => handleSelectDay('FREE', 'Sessione Libera')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.planPillText,
                    selectedPlanDayId === 'FREE' && styles.planPillTextActive,
                  ]}
                >
                  Sessione libera
                </Text>
              </TouchableOpacity>

              {plans.map((p) =>
                (p.days || []).map((d) => (
                  <TouchableOpacity
                    key={d.id}
                    style={[
                      styles.planPill,
                      selectedPlanDayId === d.id && styles.planPillActive,
                    ]}
                    onPress={() => {
                      if (!p.isActive && isDatabaseInitialized()) {
                        setActiveWorkoutPlan(p.id, isStandalone ? 'LOCAL_ONLY' : 'PENDING');
                      }
                      handleSelectDay(
                        d.id,
                        `${p.name} - ${d.name}`,
                        d.exercises,
                        p.id
                      );
                    }}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.planPillText,
                        selectedPlanDayId === d.id && styles.planPillTextActive,
                      ]}
                    >
                      {p.isActive ? `★ ${d.name}` : d.name}
                    </Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>

            <TextInput
              style={styles.titleInput}
              value={workoutTitle}
              onChangeText={setWorkoutTitle}
              placeholder="Nome della sessione"
              placeholderTextColor={colors.textDim}
            />
          </View>
        }
        renderItem={({ item, index }) => {
          const labeled = labeledExercises[index];
          const prevLabel = index > 0 ? labeledExercises[index - 1]?.blockLabel : null;
          const isFirstInBlock = Boolean(labeled?.blockLabel && labeled.blockLabel !== prevLabel);
          const card = (
            <CollapsibleExerciseCard
              exercise={item}
              exerciseIndex={index}
              isAdvanced={isAdvanced}
              blockLabel={labeled?.blockLabel ?? null}
              blockSlotLabel={labeled?.blockSlotLabel ?? null}
              focusedSetId={focusedSetId}
              canMergeWithNext={index < exercises.length - 1}
              canMoveDown={index < exercises.length - 1}
              ghostInfo={ghostMap[item.exerciseId] ?? null}
              onMergeWithNext={handleMergeWithNext}
              onRemoveFromBlock={handleRemoveFromBlock}
              onToggleSkip={handleToggleSkip}
              onMoveUp={(exIdx) => handleMoveExercise(exIdx, -1)}
              onMoveDown={(exIdx) => handleMoveExercise(exIdx, 1)}
              onToggleAutoAdvance={handleToggleAutoAdvance}
              onAdjustRoundRest={(blockId, delta) =>
                handleAdjustBlockRest(blockId, 'roundRestSeconds', delta)
              }
              onAdjustIntraRest={(blockId, delta) =>
                handleAdjustBlockRest(blockId, 'intraBlockRestSeconds', delta)
              }
              onOpenPlateCalculator={(exIdx, suggestedWeightKg) => {
                const targetEx = exercises[exIdx];
                const firstWorkingReps =
                  targetEx?.sets.find((s) => s.setType !== 'WARMUP')?.repsCompleted ?? 8;
                setPlateModalState({
                  visible: true,
                  exerciseIndex: exIdx,
                  exerciseName: targetEx?.exerciseName ?? 'Bilanciere',
                  targetWeightKg: suggestedWeightKg ?? 60,
                  workingReps: firstWorkingReps,
                });
              }}
              onOpenProgression={(exIdx) => {
                const targetEx = exercises[exIdx];
                if (!targetEx) return;
                setProgressionModalState({
                  visible: true,
                  exerciseId: targetEx.exerciseId,
                  exerciseName: targetEx.exerciseName,
                  repsTarget: targetEx.repsTarget ?? null,
                });
              }}
              onApplyOverload={handleApplyOverload}
              onPrefillGhost={handlePrefillGhost}
              onToggleSet={handleToggleSet}
              onUpdateWeight={handleUpdateWeight}
              onUpdateReps={handleUpdateReps}
              onUpdateSetType={handleUpdateSetType}
              onUpdateRpe={handleUpdateRpe}
              onAddSet={handleAddSet}
            />
          );
          if (isFirstInBlock && labeled?.blockLabel) {
            return <View testID={`superset-block-${labeled.blockLabel}`}>{card}</View>;
          }
          return card;
        }}
        ListFooterComponent={
          <View style={styles.footerArea}>
            <TouchableOpacity
              style={styles.btnAddEx}
              onPress={() => {
                void hapticFeedback.light();
                setIsAddModalVisible(true);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.btnAddExText}>+ Aggiungi esercizio</Text>
            </TouchableOpacity>

            <View style={styles.notesCard}>
              <Text style={styles.notesLabel}>Note della sessione</Text>
              <TextInput
                style={styles.notesInput}
                value={notes}
                onChangeText={setNotes}
                placeholder="Es. Ottimo feeling, carichi controllati, recuperi regolari a 90s..."
                placeholderTextColor={colors.textDim}
                multiline
                numberOfLines={3}
              />
            </View>

            <TouchableOpacity
              testID="workout-finish-btn"
              style={styles.btnFinish}
              onPress={handleFinishWorkout}
              activeOpacity={0.85}
            >
              <Text style={styles.btnFinishText}>Completa e salva allenamento</Text>
            </TouchableOpacity>
          </View>
        }
      />

      {/* Banner Persistente Timer di Recupero */}
      <RestTimerBanner
        isRunning={isRunning}
        formattedTime={formattedTime}
        progress={progress}
        secondsRemaining={secondsRemaining}
        restKind={restKind}
        contextLabel={contextLabel}
        onAddSeconds={addSeconds}
        onSubtractSeconds={subtractSeconds}
        onSkip={cancelTimer}
      />

      {/* Modale Aggiunta Esercizio (Catalogo FTS5 + Custom) */}
      <Modal visible={isAddModalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Aggiungi esercizio</Text>
            <TextInput
              style={styles.modalInput}
              value={newExName}
              onChangeText={setNewExName}
              placeholder="Cerca nel catalogo o scrivi nome custom..."
              placeholderTextColor={colors.textDim}
              autoFocus
            />
            {catalogMatches.length > 0 && (
              <ScrollView style={styles.catalogScroll} keyboardShouldPersistTaps="handled">
                {catalogMatches.map((ex) => (
                  <TouchableOpacity
                    key={ex.id}
                    style={styles.catalogRow}
                    onPress={() => handleAddExerciseSubmit(ex)}
                  >
                    <Text style={styles.catalogRowTitle}>{ex.name}</Text>
                    <Text style={styles.catalogRowMeta}>
                      {ex.category}{ex.equipment ? ` · ${ex.equipment}` : ''}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => setIsAddModalVisible(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.modalBtnCancelText}>Annulla</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnConfirm]}
                onPress={() => handleAddExerciseSubmit()}
                activeOpacity={0.85}
              >
                <Text style={styles.modalBtnConfirmText}>Aggiungi custom</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modale Crea Nuova Scheda */}
      <Modal visible={isCreatePlanOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalBox, { maxHeight: '85%' }]}>
            <Text style={styles.modalTitle}>Nuova scheda allenamento</Text>
            <TextInput
              style={[styles.modalInput, { marginBottom: 10 }]}
              value={newPlanName}
              onChangeText={setNewPlanName}
              placeholder="Nome scheda (es. Push Pull Legs)"
              placeholderTextColor={colors.textDim}
            />
            <TextInput
              style={[styles.modalInput, { marginBottom: 10 }]}
              value={newPlanDayName}
              onChangeText={setNewPlanDayName}
              placeholder="Nome giorno (es. Giorno A - Spinta)"
              placeholderTextColor={colors.textDim}
            />
            <TextInput
              style={[styles.modalInput, { marginBottom: 8 }]}
              value={planExQuery}
              onChangeText={setPlanExQuery}
              placeholder="Cerca esercizi da aggiungere..."
              placeholderTextColor={colors.textDim}
            />
            <ScrollView style={[styles.catalogScroll, { maxHeight: 150 }]} keyboardShouldPersistTaps="handled">
              {planCatalogCandidates.map((ex) => (
                <TouchableOpacity
                  key={ex.id}
                  style={styles.catalogRow}
                  onPress={() =>
                    setNewPlanDraftExercises((prev) => [
                      ...prev,
                      {
                        exerciseId: ex.id,
                        exerciseName: ex.name,
                        sets: '3',
                        reps: '8-12',
                        weightKg: '',
                      },
                    ])
                  }
                >
                  <Text style={styles.catalogRowTitle}>+ {ex.name}</Text>
                  <Text style={styles.catalogRowMeta}>{ex.category}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {newPlanDraftExercises.length > 0 && (
              <Text style={styles.draftSummaryText}>
                Selezionati ({newPlanDraftExercises.length}):{' '}
                {newPlanDraftExercises.map((e) => e.exerciseName).join(', ')}
              </Text>
            )}
            <View style={[styles.modalButtons, { marginTop: 12 }]}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => setIsCreatePlanOpen(false)}
              >
                <Text style={styles.modalBtnCancelText}>Chiudi</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnConfirm]}
                onPress={handleSaveNewPlan}
              >
                <Text style={styles.modalBtnConfirmText}>Salva scheda</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modale Storico Allenamenti */}
      <Modal visible={isHistoryOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalBox, { maxHeight: '80%' }]}>
            <Text style={styles.modalTitle}>Storico allenamenti ({historyLogs.length})</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {historyLogs.length === 0 ? (
                <Text style={styles.catalogRowMeta}>
                  Nessun allenamento salvato sul dispositivo.
                </Text>
              ) : (
                historyLogs.map((log) => (
                  <TouchableOpacity
                    key={log.id}
                    style={styles.catalogRow}
                    onLongPress={() => {
                      Alert.alert('Elimina sessione', `Rimuovere "${log.dayNameSnapshot}"?`, [
                        { text: 'Annulla', style: 'cancel' },
                        {
                          text: 'Elimina',
                          style: 'destructive',
                          onPress: () => {
                            softDeleteWorkoutLog(log.id);
                            refreshLocalWorkoutState();
                          },
                        },
                      ]);
                    }}
                  >
                    <Text style={styles.catalogRowTitle}>{log.dayNameSnapshot}</Text>
                    <Text style={styles.catalogRowMeta}>
                      {new Date(log.date).toLocaleDateString('it-IT')} ·{' '}
                      {log.durationMinutes ?? 0} min
                      {log.caloriesBurned ? ` · ~${Math.round(log.caloriesBurned)} kcal` : ''} ·{' '}
                      {log.exercises.length} esercizi
                    </Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
            <View style={[styles.modalButtons, { marginTop: 12 }]}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnConfirm]}
                onPress={() => setIsHistoryOpen(false)}
              >
                <Text style={styles.modalBtnConfirmText}>Chiudi</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <MuscleVolumeHeatmapModal
        visible={isHeatmapOpen}
        onClose={() => setIsHeatmapOpen(false)}
        plans={plans.map((p) => ({ id: p.id, name: p.name }))}
      />

      <PlateCalculatorModal
        visible={plateModalState.visible}
        onClose={() => setPlateModalState((prev) => ({ ...prev, visible: false }))}
        exerciseName={plateModalState.exerciseName}
        initialTargetWeightKg={plateModalState.targetWeightKg}
        initialWorkingReps={plateModalState.workingReps}
        preferences={gymPlatePreferences}
        onSavePreferences={(nextPrefs) => {
          void handleSavePlatePreferences(nextPrefs);
        }}
        onInsertWarmupSets={handleInsertWarmupSets}
      />

      <ExerciseProgressionModal
        visible={progressionModalState.visible}
        onClose={() => setProgressionModalState((prev) => ({ ...prev, visible: false }))}
        initialExerciseId={progressionModalState.exerciseId}
        initialExerciseName={progressionModalState.exerciseName}
        initialRepsTarget={progressionModalState.repsTarget}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    listContent: {
      padding: 18,
      paddingBottom: 120,
    },
    headerArea: {
      marginBottom: 16,
    },
    liveBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      alignSelf: 'flex-start',
      marginBottom: 14,
    },
    liveDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: colors.primary,
      marginRight: 8,
    },
    liveBadgeText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
    },
    statsRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 14,
    },
    statBox: {
      flex: 1,
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: colors.isDark ? 0.22 : 0.75,
      shadowRadius: 6,
      elevation: 1,
    },
    statLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginBottom: 3,
    },
    statLabel: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    statValue: {
      color: colors.primary,
      fontSize: 16,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    statValueSecondary: {
      color: colors.secondary,
      fontSize: 15,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    statSubHint: {
      fontSize: 10,
      color: colors.textDim,
      marginTop: 2,
      textAlign: 'center',
    },
    statWarningHint: {
      fontSize: 10,
      color: colors.tertiary,
      marginTop: 2,
      textAlign: 'center',
      fontWeight: '600',
    },
    planPillRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 14,
      paddingVertical: 2,
    },
    planPill: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      backgroundColor: colors.card,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    planPillActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    planPillText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    planPillTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    titleInput: {
      backgroundColor: colors.card,
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 13,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    footerArea: {
      marginTop: 8,
      gap: 14,
    },
    btnAddEx: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.outlineVariant,
      borderStyle: 'dashed',
      borderRadius: 16,
      paddingVertical: 14,
      alignItems: 'center',
    },
    btnAddExText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    notesCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: colors.isDark ? 0.22 : 0.75,
      shadowRadius: 6,
      elevation: 1,
    },
    notesLabel: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
      marginBottom: 8,
    },
    notesInput: {
      color: colors.text,
      fontSize: 14,
      minHeight: 68,
      textAlignVertical: 'top',
      lineHeight: 20,
    },
    btnFinish: {
      backgroundColor: colors.primary,
      borderRadius: 16,
      paddingVertical: 16,
      alignItems: 'center',
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: colors.isDark ? 0.28 : 0.22,
      shadowRadius: 8,
      elevation: 2,
    },
    btnFinishText: {
      color: colors.onPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 20, 18, 0.55)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
    },
    modalBox: {
      backgroundColor: colors.card,
      borderRadius: 24,
      padding: 22,
      width: '100%',
      borderWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: colors.isDark ? 0.35 : 0.9,
      shadowRadius: 16,
      elevation: 6,
    },
    modalTitle: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
      marginBottom: 14,
    },
    modalInput: {
      backgroundColor: colors.surface,
      color: colors.text,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 14,
      fontSize: 15,
      marginBottom: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    modalButtons: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
    },
    modalBtn: {
      paddingHorizontal: 18,
      paddingVertical: 11,
      borderRadius: 14,
    },
    modalBtnCancel: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    modalBtnCancelText: {
      color: colors.textMuted,
      fontWeight: '600',
      fontSize: 13,
    },
    modalBtnConfirm: {
      backgroundColor: colors.primary,
    },
    modalBtnConfirmText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 13,
    },
    topActionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 14,
    },
    topMiniActions: {
      flexDirection: 'row',
      gap: 6,
    },
    miniHeaderBtn: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
    },
    miniHeaderBtnText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    catalogScroll: {
      maxHeight: 210,
      marginBottom: 14,
    },
    catalogRow: {
      paddingVertical: 9,
      paddingHorizontal: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.cardBorder,
    },
    catalogRowTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    catalogRowMeta: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    draftSummaryText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
      marginTop: 6,
    },
    prCelebrationCard: {
      backgroundColor: colors.secondaryContainer,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 16,
      padding: 12,
      marginBottom: 14,
    },
    prCelebrationHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 6,
    },
    prCelebrationTitle: {
      color: colors.secondary,
      fontSize: 13,
      fontWeight: '700',
    },
    prCelebrationDismiss: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    prCelebrationLine: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 18,
    },
  });

