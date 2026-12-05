'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Dumbbell,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiClient } from '../../lib/api';

export type ExerciseCategory =
  | 'CHEST'
  | 'BACK'
  | 'LEGS'
  | 'SHOULDERS'
  | 'ARMS'
  | 'CORE'
  | 'CARDIO';

export interface CatalogExercise {
  id: string;
  name: string;
  category: string;
  equipment?: string | null;
  defaultMetValue?: number;
  isVerified?: boolean;
}

export interface WorkoutDayExerciseItem {
  id?: string;
  exerciseId: string;
  orderIndex: number;
  sets: number;
  repsTarget: string;
  weightTarget?: string | null;
  restSeconds: number;
  notes?: string | null;
  exercise?: CatalogExercise;
}

export interface WorkoutDayItem {
  id?: string;
  name: string;
  orderIndex: number;
  exercises: WorkoutDayExerciseItem[];
}

export interface WorkoutPlanItem {
  id: string;
  userId?: string;
  name: string;
  origin?: string;
  isAiIsolated?: boolean;
  isActive?: boolean;
  isPublic?: boolean;
  createdAt?: string;
  updatedAt?: string;
  workoutDays: WorkoutDayItem[];
}

export interface WorkoutPlanBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
  initialPlan?: WorkoutPlanItem | null;
}

interface DraftExercise {
  localId: string;
  exerciseId: string;
  exerciseName: string;
  category: string;
  equipment: string | null;
  sets: string;
  repsTarget: string;
  weightTarget: string;
  restSeconds: string;
  notes: string;
}

interface DraftDay {
  localId: string;
  name: string;
  exercises: DraftExercise[];
}

interface WorkoutPlanExercisePayload {
  exerciseId: string;
  orderIndex: number;
  sets: number;
  repsTarget: string;
  weightTarget?: string;
  restSeconds: number;
  notes?: string;
}

interface WorkoutPlanDayPayload {
  name: string;
  orderIndex: number;
  exercises: WorkoutPlanExercisePayload[];
}

interface WorkoutPlanPayload {
  name: string;
  isActive: boolean;
  workoutDays: WorkoutPlanDayPayload[];
}

const EXERCISE_CATEGORIES: ReadonlyArray<{
  value: ExerciseCategory;
  label: string;
  defaultMet: number;
}> = [
  { value: 'CHEST', label: 'Petto', defaultMet: 5.5 },
  { value: 'BACK', label: 'Schiena', defaultMet: 6.0 },
  { value: 'LEGS', label: 'Gambe', defaultMet: 6.0 },
  { value: 'SHOULDERS', label: 'Spalle', defaultMet: 5.0 },
  { value: 'ARMS', label: 'Braccia', defaultMet: 4.5 },
  { value: 'CORE', label: 'Core', defaultMet: 4.2 },
  { value: 'CARDIO', label: 'Cardio', defaultMet: 8.0 },
];

const EQUIPMENT_LABELS: Record<string, string> = {
  BARBELL: 'Bilanciere',
  DUMBBELL: 'Manubri',
  CABLE: 'Cavi',
  MACHINE: 'Macchina',
  BODYWEIGHT: 'Corpo libero',
  KETTLEBELL: 'Kettlebell',
};

let fallbackIdCounter = 0;

function createLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  fallbackIdCounter += 1;
  return `${prefix}-${Date.now()}-${fallbackIdCounter}`;
}

function getCategoryLabel(category: string): string {
  const match = EXERCISE_CATEGORIES.find((item) => item.value === category);
  return match ? match.label : category || 'Altro';
}

function getDefaultMetForCategory(category: ExerciseCategory): number {
  const match = EXERCISE_CATEGORIES.find((item) => item.value === category);
  return match ? match.defaultMet : 5.0;
}

function formatEquipmentLabel(equipment?: string | null): string | null {
  if (!equipment || !equipment.trim()) return null;
  const upper = equipment.trim().toUpperCase();
  return EQUIPMENT_LABELS[upper] || equipment.trim();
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

function buildInitialDays(initialPlan?: WorkoutPlanItem | null): DraftDay[] {
  if (!initialPlan || !Array.isArray(initialPlan.workoutDays) || initialPlan.workoutDays.length === 0) {
    return [
      {
        localId: createLocalId('day'),
        name: 'Giorno A',
        exercises: [],
      },
    ];
  }

  const sortedDays = [...initialPlan.workoutDays].sort(
    (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)
  );

  return sortedDays.map((day, idx) => {
    const sortedExercises = [...(day.exercises || [])].sort(
      (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)
    );

    return {
      localId: createLocalId(`day-${idx}`),
      name: day.name || `Giorno ${idx + 1}`,
      exercises: sortedExercises.map((item, exIdx) => ({
        localId: createLocalId(`ex-${idx}-${exIdx}`),
        exerciseId: item.exerciseId || item.exercise?.id || '',
        exerciseName: item.exercise?.name || 'Esercizio',
        category: item.exercise?.category || '',
        equipment: item.exercise?.equipment ?? null,
        sets: String(item.sets ?? 3),
        repsTarget: item.repsTarget || '8-12',
        weightTarget: item.weightTarget ?? '',
        restSeconds: String(item.restSeconds ?? 90),
        notes: item.notes ?? '',
      })),
    };
  });
}

function getNextDefaultDayName(currentCount: number): string {
  if (currentCount < 26) {
    return `Giorno ${String.fromCharCode(65 + currentCount)}`;
  }
  return `Giorno ${currentCount + 1}`;
}

interface WorkoutPlanBuilderDialogProps {
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
  initialPlan?: WorkoutPlanItem | null;
}

function WorkoutPlanBuilderDialog({
  onClose,
  onSuccess,
  initialPlan,
}: WorkoutPlanBuilderDialogProps) {
  const isEditing = Boolean(initialPlan?.id);

  const [planName, setPlanName] = useState<string>(initialPlan?.name ?? '');
  const [isActive, setIsActive] = useState<boolean>(
    initialPlan ? Boolean(initialPlan.isActive) : true
  );
  const [days, setDays] = useState<DraftDay[]>(() => buildInitialDays(initialPlan));

  const [catalogExercises, setCatalogExercises] = useState<CatalogExercise[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState<boolean>(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Picker state for adding exercises to a day
  const [activePickerDayId, setActivePickerDayId] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState<string>('');
  const [pickerCategory, setPickerCategory] = useState<'ALL' | ExerciseCategory>('ALL');

  // Inline custom exercise creation state
  const [showCustomForm, setShowCustomForm] = useState<boolean>(false);
  const [customExerciseName, setCustomExerciseName] = useState<string>('');
  const [customExerciseCategory, setCustomExerciseCategory] =
    useState<ExerciseCategory>('CHEST');
  const [customExerciseEquipment, setCustomExerciseEquipment] = useState<string>('');
  const [isCreatingExercise, setIsCreatingExercise] = useState<boolean>(false);
  const [customExerciseError, setCustomExerciseError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadCatalog = useCallback(async () => {
    setIsLoadingCatalog(true);
    setCatalogError(null);
    try {
      const res = await apiClient.get('/exercises');
      const list = unwrapApiData<CatalogExercise[]>(res.data) ?? [];
      setCatalogExercises(Array.isArray(list) ? list : []);
    } catch (err: unknown) {
      setCatalogError(
        extractApiError(err, 'Impossibile caricare il catalogo esercizi.')
      );
    } finally {
      setIsLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .get('/exercises', { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const list = unwrapApiData<CatalogExercise[]>(res.data) ?? [];
        setCatalogExercises(Array.isArray(list) ? list : []);
        setCatalogError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setCatalogError(
          extractApiError(err, 'Impossibile caricare il catalogo esercizi.')
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingCatalog(false);
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        if (activePickerDayId) {
          setActivePickerDayId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSubmitting, activePickerDayId, onClose]);

  const filteredCatalog = useMemo(() => {
    const query = pickerSearch.trim().toLowerCase();
    return catalogExercises.filter((ex) => {
      const matchesCategory =
        pickerCategory === 'ALL' || ex.category === pickerCategory;
      if (!matchesCategory) return false;
      if (!query) return true;
      const nameMatch = ex.name.toLowerCase().includes(query);
      const catLabel = getCategoryLabel(ex.category).toLowerCase();
      const eqLabel = (formatEquipmentLabel(ex.equipment) || '').toLowerCase();
      return (
        nameMatch ||
        catLabel.includes(query) ||
        ex.category.toLowerCase().includes(query) ||
        eqLabel.includes(query)
      );
    });
  }, [catalogExercises, pickerSearch, pickerCategory]);

  const totalExercisesCount = useMemo(
    () => days.reduce((acc, day) => acc + day.exercises.length, 0),
    [days]
  );

  const handleAddDay = () => {
    setDays((prev) => [
      ...prev,
      {
        localId: createLocalId('day'),
        name: getNextDefaultDayName(prev.length),
        exercises: [],
      },
    ]);
  };

  const handleRenameDay = (dayLocalId: string, name: string) => {
    setDays((prev) =>
      prev.map((day) => (day.localId === dayLocalId ? { ...day, name } : day))
    );
  };

  const handleMoveDay = (index: number, direction: -1 | 1) => {
    setDays((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleDeleteDay = (dayLocalId: string) => {
    if (days.length <= 1) return;
    if (activePickerDayId === dayLocalId) {
      setActivePickerDayId(null);
    }
    setDays((prev) => prev.filter((day) => day.localId !== dayLocalId));
  };

  const handleOpenPicker = (dayLocalId: string) => {
    if (activePickerDayId === dayLocalId) {
      setActivePickerDayId(null);
      return;
    }
    setActivePickerDayId(dayLocalId);
    setPickerSearch('');
    setPickerCategory('ALL');
    setShowCustomForm(false);
    setCustomExerciseName('');
    setCustomExerciseCategory('CHEST');
    setCustomExerciseEquipment('');
    setCustomExerciseError(null);
  };

  const handleAddExerciseToDay = (dayLocalId: string, exercise: CatalogExercise) => {
    setDays((prev) =>
      prev.map((day) => {
        if (day.localId !== dayLocalId) return day;
        const newExercise: DraftExercise = {
          localId: createLocalId('ex'),
          exerciseId: exercise.id,
          exerciseName: exercise.name,
          category: exercise.category,
          equipment: exercise.equipment ?? null,
          sets: '3',
          repsTarget: '8-12',
          weightTarget: '',
          restSeconds: '90',
          notes: '',
        };
        return { ...day, exercises: [...day.exercises, newExercise] };
      })
    );
    setActivePickerDayId(null);
    setPickerSearch('');
    setShowCustomForm(false);
    setErrorMessage(null);
  };

  const handleUpdateExercise = (
    dayLocalId: string,
    exLocalId: string,
    field: keyof Pick<
      DraftExercise,
      'sets' | 'repsTarget' | 'weightTarget' | 'restSeconds' | 'notes'
    >,
    value: string
  ) => {
    setDays((prev) =>
      prev.map((day) => {
        if (day.localId !== dayLocalId) return day;
        return {
          ...day,
          exercises: day.exercises.map((ex) =>
            ex.localId === exLocalId ? { ...ex, [field]: value } : ex
          ),
        };
      })
    );
  };

  const handleMoveExercise = (
    dayLocalId: string,
    index: number,
    direction: -1 | 1
  ) => {
    setDays((prev) =>
      prev.map((day) => {
        if (day.localId !== dayLocalId) return day;
        const target = index + direction;
        if (target < 0 || target >= day.exercises.length) return day;
        const nextExercises = [...day.exercises];
        const [moved] = nextExercises.splice(index, 1);
        nextExercises.splice(target, 0, moved);
        return { ...day, exercises: nextExercises };
      })
    );
  };

  const handleRemoveExercise = (dayLocalId: string, exLocalId: string) => {
    setDays((prev) =>
      prev.map((day) => {
        if (day.localId !== dayLocalId) return day;
        return {
          ...day,
          exercises: day.exercises.filter((ex) => ex.localId !== exLocalId),
        };
      })
    );
  };

  const handleOpenCustomForm = () => {
    setShowCustomForm(true);
    setCustomExerciseError(null);
    if (!customExerciseName.trim() && pickerSearch.trim()) {
      setCustomExerciseName(pickerSearch.trim());
    }
    if (pickerCategory !== 'ALL') {
      setCustomExerciseCategory(pickerCategory);
    }
  };

  const handleCreateCustomExercise = async (dayLocalId: string) => {
    const cleanName = customExerciseName.trim();
    if (!cleanName) {
      setCustomExerciseError('Inserisci il nome del nuovo esercizio.');
      return;
    }

    setIsCreatingExercise(true);
    setCustomExerciseError(null);

    try {
      const res = await apiClient.post('/exercises', {
        name: cleanName,
        category: customExerciseCategory,
        equipment: customExerciseEquipment.trim() || undefined,
        defaultMetValue: getDefaultMetForCategory(customExerciseCategory),
      });

      const created = unwrapApiData<CatalogExercise>(res.data);
      if (!created?.id) {
        throw new Error('Risposta non valida durante la creazione esercizio.');
      }

      setCatalogExercises((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'it'))
      );

      handleAddExerciseToDay(dayLocalId, created);
      setCustomExerciseName('');
      setCustomExerciseEquipment('');
      setShowCustomForm(false);
    } catch (err: unknown) {
      setCustomExerciseError(
        extractApiError(err, 'Impossibile creare l’esercizio personalizzato.')
      );
    } finally {
      setIsCreatingExercise(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanPlanName = planName.trim();
    if (!cleanPlanName) {
      setErrorMessage('Inserisci il nome della scheda di allenamento.');
      return;
    }

    if (days.length === 0) {
      setErrorMessage('Aggiungi almeno un giorno di allenamento.');
      return;
    }

    const workoutDaysPayload: WorkoutPlanDayPayload[] = [];

    for (let dayIdx = 0; dayIdx < days.length; dayIdx++) {
      const day = days[dayIdx];
      const cleanDayName = day.name.trim();
      if (!cleanDayName) {
        setErrorMessage(`Inserisci un nome valido per il Giorno ${dayIdx + 1}.`);
        return;
      }

      if (day.exercises.length === 0) {
        setErrorMessage(
          `Aggiungi almeno un esercizio al giorno "${cleanDayName}".`
        );
        return;
      }

      const exercisesPayload: WorkoutPlanExercisePayload[] = [];

      for (let exIdx = 0; exIdx < day.exercises.length; exIdx++) {
        const ex = day.exercises[exIdx];
        if (!ex.exerciseId) {
          setErrorMessage(
            `Esercizio non valido nel giorno "${cleanDayName}". Rimuovilo e selezionalo dal catalogo.`
          );
          return;
        }

        const setsValue = Number(ex.sets);
        if (!Number.isInteger(setsValue) || setsValue < 1 || setsValue > 50) {
          setErrorMessage(
            `Il numero di serie per "${ex.exerciseName}" (${cleanDayName}) deve essere un intero tra 1 e 50.`
          );
          return;
        }

        const cleanReps = ex.repsTarget.trim();
        if (!cleanReps) {
          setErrorMessage(
            `Specifica il target ripetizioni per "${ex.exerciseName}" (${cleanDayName}).`
          );
          return;
        }

        const restValue = ex.restSeconds.trim() === '' ? 90 : Number(ex.restSeconds);
        if (!Number.isInteger(restValue) || restValue < 0 || restValue > 600) {
          setErrorMessage(
            `Il recupero per "${ex.exerciseName}" (${cleanDayName}) deve essere compreso tra 0 e 600 secondi.`
          );
          return;
        }

        const cleanWeight = ex.weightTarget.trim();
        const cleanNotes = ex.notes.trim();

        exercisesPayload.push({
          exerciseId: ex.exerciseId,
          orderIndex: exIdx + 1,
          sets: setsValue,
          repsTarget: cleanReps,
          ...(cleanWeight ? { weightTarget: cleanWeight } : {}),
          restSeconds: restValue,
          ...(cleanNotes ? { notes: cleanNotes } : {}),
        });
      }

      workoutDaysPayload.push({
        name: cleanDayName,
        orderIndex: dayIdx + 1,
        exercises: exercisesPayload,
      });
    }

    const payload: WorkoutPlanPayload = {
      name: cleanPlanName,
      isActive,
      workoutDays: workoutDaysPayload,
    };

    setIsSubmitting(true);

    try {
      if (isEditing && initialPlan) {
        await apiClient.patch(`/workout/plans/${initialPlan.id}`, payload);
      } else {
        await apiClient.post('/workout/plans', payload);
      }
      await onSuccess();
      onClose();
    } catch (err: unknown) {
      setErrorMessage(
        extractApiError(
          err,
          isEditing
            ? 'Errore durante l’aggiornamento della scheda.'
            : 'Errore durante la creazione della scheda.'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40 dark:bg-black/65 backdrop-blur-sm"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workout-builder-title"
        className="relative w-full max-w-4xl max-h-[92vh] bg-surface-container border border-outline-variant text-on-surface rounded-2xl shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-outline-variant bg-surface-container-low">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
              <Dumbbell className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="workout-builder-title"
                className="font-display text-lg font-semibold text-on-surface truncate"
              >
                {isEditing
                  ? 'Modifica Scheda di Allenamento'
                  : 'Nuova Scheda di Allenamento'}
              </h2>
              <p className="text-xs text-on-surface-variant truncate">
                {isEditing
                  ? 'Aggiorna giorni, esercizi, serie, carichi target e recuperi'
                  : 'Componi la tua routine settimanale scegliendo dal catalogo esercizi'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Chiudi editor scheda"
            className="p-2 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Form */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
            {errorMessage && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs font-medium flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error" />
                <span>{errorMessage}</span>
              </div>
            )}

            {catalogError && (
              <div className="p-3.5 rounded-xl bg-tertiary-container border border-tertiary/30 text-on-tertiary-container text-xs flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{catalogError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void loadCatalog()}
                  className="px-3 py-1 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-semibold hover:bg-surface-container transition-colors cursor-pointer shrink-0"
                >
                  Riprova
                </button>
              </div>
            )}

            {/* Plan Name & Active Toggle */}
            <div className="bg-surface-container-low border border-outline-variant rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div className="md:col-span-2">
                  <label
                    htmlFor="plan-name-input"
                    className="block text-xs font-semibold text-on-surface mb-1.5"
                  >
                    Nome della scheda *
                  </label>
                  <input
                    id="plan-name-input"
                    type="text"
                    required
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    placeholder="es. Push / Pull / Legs · 4 Giorni"
                    disabled={isSubmitting}
                    className="w-full bg-surface-container border border-outline-variant rounded-xl px-3.5 py-2.5 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
                  />
                </div>

                <div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isActive}
                    onClick={() => setIsActive((prev) => !prev)}
                    disabled={isSubmitting}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                      isActive
                        ? 'bg-primary/10 border-primary/40 text-primary'
                        : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <span>Imposta come scheda attiva</span>
                    <span
                      className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                        isActive ? 'bg-primary justify-end' : 'bg-surface-container-highest justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-surface-container-low shadow-sm" />
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Days Builder */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
                  Giorni di Allenamento ({days.length})
                </h3>
                <button
                  type="button"
                  onClick={handleAddDay}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-secondary-container hover:bg-secondary/20 text-on-secondary-container border border-secondary/30 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Aggiungi giorno</span>
                </button>
              </div>

              {days.map((day, dayIdx) => {
                const isPickerOpen = activePickerDayId === day.localId;

                return (
                  <div
                    key={day.localId}
                    className="bg-surface-container-low border border-outline-variant rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm"
                  >
                    {/* Day Header */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 pb-3 border-b border-outline-variant/80">
                      <span className="px-2.5 py-1 rounded-lg bg-primary/10 border border-primary/20 text-primary text-[11px] font-semibold tabular-nums shrink-0">
                        Giorno {dayIdx + 1}
                      </span>
                      <input
                        type="text"
                        value={day.name}
                        onChange={(e) => handleRenameDay(day.localId, e.target.value)}
                        aria-label={`Nome giorno ${dayIdx + 1}`}
                        placeholder="Nome del giorno (es. Giorno A - Spinta)"
                        disabled={isSubmitting}
                        className="flex-1 min-w-[180px] bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-sm font-medium text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
                      />
                      <div className="flex items-center gap-1 shrink-0">
                        {days.length > 1 && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleMoveDay(dayIdx, -1)}
                              disabled={dayIdx === 0 || isSubmitting}
                              aria-label={`Sposta ${day.name} su`}
                              title="Sposta su"
                              className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container disabled:opacity-30 transition-colors cursor-pointer"
                            >
                              <ChevronUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveDay(dayIdx, 1)}
                              disabled={dayIdx === days.length - 1 || isSubmitting}
                              aria-label={`Sposta ${day.name} giù`}
                              title="Sposta giù"
                              className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container disabled:opacity-30 transition-colors cursor-pointer"
                            >
                              <ChevronDown className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteDay(day.localId)}
                          disabled={days.length <= 1 || isSubmitting}
                          aria-label={`Elimina ${day.name}`}
                          title={
                            days.length <= 1
                              ? 'Serve almeno un giorno nella scheda'
                              : 'Elimina giorno'
                          }
                          className="p-1.5 rounded-lg text-outline hover:text-error hover:bg-error-container/60 disabled:opacity-30 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Exercises in Day */}
                    {day.exercises.length === 0 ? (
                      <div className="p-4 rounded-xl bg-surface-container/60 border border-dashed border-outline-variant text-center text-xs text-on-surface-variant">
                        Nessun esercizio aggiunto. Scegli gli esercizi dal catalogo qui sotto.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {day.exercises.map((ex, exIdx) => {
                          const equipmentLabel = formatEquipmentLabel(ex.equipment);

                          return (
                            <div
                              key={ex.localId}
                              className="p-3.5 rounded-xl bg-surface-container border border-outline-variant/80 space-y-3"
                            >
                              {/* Exercise Row Title */}
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center flex-wrap gap-2 min-w-0">
                                  <span className="text-[11px] font-semibold text-on-surface-variant tabular-nums">
                                    #{exIdx + 1}
                                  </span>
                                  <span className="text-xs sm:text-sm font-semibold text-on-surface truncate">
                                    {ex.exerciseName}
                                  </span>
                                  {ex.category && (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                                      {getCategoryLabel(ex.category)}
                                    </span>
                                  )}
                                  {equipmentLabel && (
                                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-surface-container-low text-on-surface-variant border border-outline-variant">
                                      {equipmentLabel}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {day.exercises.length > 1 && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleMoveExercise(day.localId, exIdx, -1)
                                        }
                                        disabled={exIdx === 0 || isSubmitting}
                                        aria-label={`Sposta ${ex.exerciseName} su`}
                                        className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low disabled:opacity-30 transition-colors cursor-pointer"
                                      >
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleMoveExercise(day.localId, exIdx, 1)
                                        }
                                        disabled={
                                          exIdx === day.exercises.length - 1 || isSubmitting
                                        }
                                        aria-label={`Sposta ${ex.exerciseName} giù`}
                                        className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low disabled:opacity-30 transition-colors cursor-pointer"
                                      >
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRemoveExercise(day.localId, ex.localId)
                                    }
                                    disabled={isSubmitting}
                                    aria-label={`Rimuovi ${ex.exerciseName}`}
                                    className="p-1 rounded-lg text-outline hover:text-error hover:bg-error-container/60 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Exercise Parameters */}
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                <div>
                                  <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                                    Serie *
                                  </label>
                                  <input
                                    type="number"
                                    min={1}
                                    max={50}
                                    value={ex.sets}
                                    onChange={(e) =>
                                      handleUpdateExercise(
                                        day.localId,
                                        ex.localId,
                                        'sets',
                                        e.target.value
                                      )
                                    }
                                    disabled={isSubmitting}
                                    className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5 text-xs text-on-surface tabular-nums focus:outline-none focus:border-primary"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                                    Ripetizioni *
                                  </label>
                                  <input
                                    type="text"
                                    value={ex.repsTarget}
                                    onChange={(e) =>
                                      handleUpdateExercise(
                                        day.localId,
                                        ex.localId,
                                        'repsTarget',
                                        e.target.value
                                      )
                                    }
                                    placeholder="es. 8-12"
                                    disabled={isSubmitting}
                                    className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5 text-xs text-on-surface placeholder:text-outline tabular-nums focus:outline-none focus:border-primary"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                                    Carico (opz.)
                                  </label>
                                  <input
                                    type="text"
                                    value={ex.weightTarget}
                                    onChange={(e) =>
                                      handleUpdateExercise(
                                        day.localId,
                                        ex.localId,
                                        'weightTarget',
                                        e.target.value
                                      )
                                    }
                                    placeholder="es. 80kg / RPE 8"
                                    disabled={isSubmitting}
                                    className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5 text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                                    Recupero (sec)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={600}
                                    value={ex.restSeconds}
                                    onChange={(e) =>
                                      handleUpdateExercise(
                                        day.localId,
                                        ex.localId,
                                        'restSeconds',
                                        e.target.value
                                      )
                                    }
                                    disabled={isSubmitting}
                                    className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5 text-xs text-on-surface tabular-nums focus:outline-none focus:border-primary"
                                  />
                                </div>
                              </div>

                              <div>
                                <input
                                  type="text"
                                  value={ex.notes}
                                  onChange={(e) =>
                                    handleUpdateExercise(
                                      day.localId,
                                      ex.localId,
                                      'notes',
                                      e.target.value
                                    )
                                  }
                                  placeholder="Note esecuzione o progressione (opzionale)"
                                  disabled={isSubmitting}
                                  className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5 text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Searchable Exercise Picker + Inline Custom Exercise Creator */}
                    <div>
                      <button
                        type="button"
                        onClick={() => handleOpenPicker(day.localId)}
                        disabled={isSubmitting}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                          isPickerOpen
                            ? 'bg-primary/10 border-primary/40 text-primary'
                            : 'bg-surface-container hover:bg-surface-container-high border-outline-variant text-on-surface'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>
                          {isPickerOpen
                            ? 'Chiudi catalogo esercizi'
                            : 'Aggiungi esercizio'}
                        </span>
                      </button>

                      {isPickerOpen && (
                        <div className="mt-3 p-4 rounded-xl bg-surface-container border border-outline-variant space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-on-surface">
                              Scegli un esercizio per {day.name || `Giorno ${dayIdx + 1}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => setActivePickerDayId(null)}
                              aria-label="Chiudi selezione esercizio"
                              className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          {/* Search Bar */}
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-outline" />
                            <input
                              type="text"
                              value={pickerSearch}
                              onChange={(e) => setPickerSearch(e.target.value)}
                              placeholder="Cerca per nome, gruppo muscolare o attrezzo..."
                              className="w-full bg-surface-container-low border border-outline-variant rounded-xl pl-9 pr-3 py-2 text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                            />
                          </div>

                          {/* Category Pills */}
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPickerCategory('ALL')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                pickerCategory === 'ALL'
                                  ? 'bg-primary text-on-primary border-primary'
                                  : 'bg-surface-container-low text-on-surface-variant border-outline-variant hover:text-on-surface'
                              }`}
                            >
                              Tutti
                            </button>
                            {EXERCISE_CATEGORIES.map((cat) => (
                              <button
                                key={cat.value}
                                type="button"
                                onClick={() => setPickerCategory(cat.value)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                  pickerCategory === cat.value
                                    ? 'bg-primary text-on-primary border-primary'
                                    : 'bg-surface-container-low text-on-surface-variant border-outline-variant hover:text-on-surface'
                                }`}
                              >
                                {cat.label}
                              </button>
                            ))}
                          </div>

                          {/* Catalog List */}
                          {isLoadingCatalog ? (
                            <div className="py-6 text-center text-xs text-on-surface-variant flex items-center justify-center gap-2">
                              <Loader2 className="w-4 h-4 animate-spin text-primary" />
                              <span>Caricamento catalogo esercizi...</span>
                            </div>
                          ) : filteredCatalog.length === 0 ? (
                            <div className="py-4 px-3 rounded-xl bg-surface-container-low border border-dashed border-outline-variant text-center space-y-2">
                              <p className="text-xs text-on-surface-variant">
                                Nessun esercizio trovato con i filtri attuali.
                              </p>
                              {!showCustomForm && (
                                <button
                                  type="button"
                                  onClick={handleOpenCustomForm}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/15 text-primary border border-primary/25 text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>
                                    {pickerSearch.trim()
                                      ? `Crea "${pickerSearch.trim()}" come esercizio personalizzato`
                                      : 'Crea esercizio personalizzato'}
                                  </span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="max-h-52 overflow-y-auto divide-y divide-outline-variant/60 rounded-xl border border-outline-variant bg-surface-container-low">
                              {filteredCatalog.map((catalogEx) => {
                                const eqLabel = formatEquipmentLabel(
                                  catalogEx.equipment
                                );
                                return (
                                  <button
                                    key={catalogEx.id}
                                    type="button"
                                    onClick={() =>
                                      handleAddExerciseToDay(day.localId, catalogEx)
                                    }
                                    className="w-full text-left px-3 py-2.5 hover:bg-surface-container flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
                                  >
                                    <div className="min-w-0">
                                      <p className="font-semibold text-on-surface truncate">
                                        {catalogEx.name}
                                      </p>
                                      <p className="text-[11px] text-on-surface-variant mt-0.5">
                                        {getCategoryLabel(catalogEx.category)}
                                        {eqLabel ? ` • ${eqLabel}` : ''}
                                      </p>
                                    </div>
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-[11px] font-semibold shrink-0">
                                      <Plus className="w-3 h-3" />
                                      <span>Aggiungi</span>
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Inline Quick-Add Custom Exercise */}
                          <div className="pt-2 border-t border-outline-variant/70">
                            {!showCustomForm ? (
                              <button
                                type="button"
                                onClick={handleOpenCustomForm}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:text-primary-container transition-colors cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Non trovi l&apos;esercizio? Crealo al volo</span>
                              </button>
                            ) : (
                              <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant space-y-3">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-semibold text-on-surface">
                                    Nuovo esercizio personalizzato
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setShowCustomForm(false);
                                      setCustomExerciseError(null);
                                    }}
                                    className="text-[11px] text-on-surface-variant hover:text-on-surface cursor-pointer"
                                  >
                                    Annulla
                                  </button>
                                </div>

                                {customExerciseError && (
                                  <div className="p-2.5 rounded-lg bg-error-container border border-error/30 text-on-error-container text-[11px] flex items-center gap-1.5">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0 text-error" />
                                    <span>{customExerciseError}</span>
                                  </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  <div>
                                    <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                                      Nome esercizio *
                                    </label>
                                    <input
                                      type="text"
                                      value={customExerciseName}
                                      onChange={(e) =>
                                        setCustomExerciseName(e.target.value)
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          void handleCreateCustomExercise(day.localId);
                                        }
                                      }}
                                      placeholder="es. Pendlay Row"
                                      disabled={isCreatingExercise}
                                      className="w-full bg-surface-container border border-outline-variant rounded-xl px-2.5 py-1.5 text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                                      Categoria *
                                    </label>
                                    <select
                                      value={customExerciseCategory}
                                      onChange={(e) =>
                                        setCustomExerciseCategory(
                                          e.target.value as ExerciseCategory
                                        )
                                      }
                                      disabled={isCreatingExercise}
                                      className="w-full bg-surface-container border border-outline-variant rounded-xl px-2.5 py-1.5 text-xs text-on-surface focus:outline-none focus:border-primary"
                                    >
                                      {EXERCISE_CATEGORIES.map((cat) => (
                                        <option key={cat.value} value={cat.value}>
                                          {cat.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  <div>
                                    <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                                      Attrezzo (opzionale)
                                    </label>
                                    <input
                                      type="text"
                                      value={customExerciseEquipment}
                                      onChange={(e) =>
                                        setCustomExerciseEquipment(e.target.value)
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          void handleCreateCustomExercise(day.localId);
                                        }
                                      }}
                                      placeholder="es. Bilanciere, Manubri"
                                      disabled={isCreatingExercise}
                                      className="w-full bg-surface-container border border-outline-variant rounded-xl px-2.5 py-1.5 text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary"
                                    />
                                  </div>
                                </div>

                                <div className="flex justify-end">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCreateCustomExercise(day.localId)
                                    }
                                    disabled={isCreatingExercise}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                                  >
                                    {isCreatingExercise ? (
                                      <>
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        <span>Creazione...</span>
                                      </>
                                    ) : (
                                      <>
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Crea e aggiungi al giorno</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={handleAddDay}
                disabled={isSubmitting}
                className="w-full py-3 rounded-2xl border border-dashed border-outline-variant hover:border-primary/50 bg-surface-container-low hover:bg-surface-container text-xs font-semibold text-on-surface-variant hover:text-primary flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                <span>Aggiungi giorno</span>
              </button>
            </div>
          </div>

          {/* Modal Footer */}
          <div className="px-5 py-4 border-t border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-on-surface-variant tabular-nums">
              {days.length} {days.length === 1 ? 'giorno' : 'giorni'} •{' '}
              {totalExercisesCount}{' '}
              {totalExercisesCount === 1 ? 'esercizio' : 'esercizi'}
            </span>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface bg-surface-container hover:bg-surface-container-high border border-outline-variant transition-colors cursor-pointer disabled:opacity-50"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 rounded-xl text-xs font-semibold bg-primary hover:bg-primary-container text-on-primary shadow-sm transition-colors flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Salvataggio...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{isEditing ? 'Salva modifiche' : 'Crea scheda'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function WorkoutPlanBuilderModal({
  isOpen,
  onClose,
  onSuccess,
  initialPlan,
}: WorkoutPlanBuilderModalProps) {
  if (!isOpen) return null;

  return (
    <WorkoutPlanBuilderDialog
      key={initialPlan?.id ?? 'new-plan'}
      onClose={onClose}
      onSuccess={onSuccess}
      initialPlan={initialPlan}
    />
  );
}
