import {
  AnatomicalMuscleGroup,
  WorkoutBlockType,
  buildExerciseGhostAndOverload,
  buildExerciseProgressionSeries,
  calculateWorkoutExpenditure,
  detectExercisePRs,
  getCalorieEstimateEligibility,
  isEligibleForCalorieEstimate,
  normalizeExerciseBlocks,
  normalizeSecondaryMuscleGroups,
  parseAnatomicalMuscleGroup,
  resolveUserWeightKg,
  type ExerciseHistorySession,
  type ExerciseProgressionSeriesResult,
  type ExerciseSetSample,
  type GhostAndOverloadResult,
  type GhostSetEntry,
  type OneRmFormula,
  type OverloadRecommendation,
  type PrType,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';
import { listMeasurements } from './measurementRepository';
import { getProfile } from './profileRepository';

/**
 * Parses prescribed target weight safely without turning strings like "RPE 8" or "BW" into bogus numbers.
 * Fixes NEW-03 ("80kg" -> 80, "82,5 kg" -> 82.5, "RPE 8" -> 0).
 */
export function parsePrescribedWeightKg(
  weightTargetKg?: unknown,
  weightTarget?: unknown,
): number {
  if (weightTargetKg !== undefined && weightTargetKg !== null && weightTargetKg !== '') {
    const num = Number(weightTargetKg);
    if (Number.isFinite(num) && num >= 0) {
      return Math.round(num * 100) / 100;
    }
  }

  if (typeof weightTarget === 'number') {
    return Number.isFinite(weightTarget) && weightTarget >= 0
      ? Math.round(weightTarget * 100) / 100
      : 0;
  }

  if (typeof weightTarget !== 'string') {
    return 0;
  }

  const trimmed = weightTarget.trim();
  if (!trimmed) return 0;

  // Reject explicit non-kg directives (RPE, RIR, %, BW, bodyweight)
  if (/^(?:rpe|rir|bw|bodyweight|corpo\s*libero|amrap|max)/i.test(trimmed)) {
    return 0;
  }

  const normalized = trimmed.replace(',', '.');
  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*(?:kg|kgs|kilo|chili)?(?:\s|$)/i);
  if (!match) return 0;

  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100) / 100;
}

function parseWorkoutBlockType(raw: unknown): WorkoutBlockType {
  if (raw === WorkoutBlockType.SUPERSET) return WorkoutBlockType.SUPERSET;
  if (raw === WorkoutBlockType.CIRCUIT) return WorkoutBlockType.CIRCUIT;
  return WorkoutBlockType.STRAIGHT;
}

function parseOptionalInt(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function parseSecondaryJson(
  rawJson: string | null | undefined,
  primary: AnatomicalMuscleGroup | null,
): AnatomicalMuscleGroup[] {
  if (!rawJson || typeof rawJson !== 'string') {
    return [];
  }
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return normalizeSecondaryMuscleGroups(
      primary,
      parsed.filter((item): item is string => typeof item === 'string'),
    );
  } catch {
    return [];
  }
}

export interface LocalWorkoutDayExerciseRecord {
  id: string;
  workoutDayId: string;
  exerciseId: string;
  serverId: string | null;
  orderIndex: number;
  sets: number;
  repsTarget: string;
  weightTarget: string | null;
  weightTargetKg: number | null;
  parsedWeightTargetKg: number;
  rpeTarget: number | null;
  restSeconds: number;
  notes: string | null;
  blockId: string | null;
  blockType: WorkoutBlockType;
  blockPosition: number | null;
  roundRestSeconds: number | null;
  intraBlockRestSeconds: number | null;
  exercise: {
    id: string;
    name: string;
    category: string;
    equipment: string | null;
    defaultMetValue: number;
    primaryMuscleGroup: AnatomicalMuscleGroup | null;
    secondaryMuscleGroups: AnatomicalMuscleGroup[];
    isUnilateral: boolean;
  };
}

export type LocalWorkoutDayExercise = LocalWorkoutDayExerciseRecord;

export interface LocalWorkoutDayRecord {
  id: string;
  workoutPlanId: string;
  serverId: string | null;
  name: string;
  orderIndex: number;
  dayOrder: number | null;
  exercises: LocalWorkoutDayExerciseRecord[];
}

export interface LocalWorkoutPlanRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  name: string;
  origin: string;
  isAiIsolated: boolean;
  aiReasoning: string | null;
  clinicalWarning: string | null;
  isActive: boolean;
  isPublic: boolean;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  days: LocalWorkoutDayRecord[];
}

export interface LocalWorkoutLogSetRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  workoutLogExerciseId: string;
  orderIndex: number;
  setOrder: number | null;
  setType: string;
  repsCompleted: number | null;
  weightKg: number | null;
  rpe: number | null;
  notes: string | null;
}

export interface LocalWorkoutLogExerciseRecord {
  id: string;
  workoutLogId: string;
  exerciseId: string | null;
  serverId: string | null;
  orderIndex: number;
  exerciseNameSnapshot: string;
  notes: string | null;
  isExtraExercise: boolean;
  isSkipped: boolean;
  blockId: string | null;
  blockType: WorkoutBlockType;
  blockPosition: number | null;
  roundRestSeconds: number | null;
  intraBlockRestSeconds: number | null;
  defaultMetValue: number;
  primaryMuscleGroup: AnatomicalMuscleGroup | null;
  secondaryMuscleGroups: AnatomicalMuscleGroup[];
  isUnilateral: boolean;
  sets: LocalWorkoutLogSetRecord[];
}

export type LocalWorkoutLogExercise = LocalWorkoutLogExerciseRecord;

export interface SessionExercisePrSummary {
  exerciseId: string | null;
  exerciseName: string;
  newPrTypes: PrType[];
  priorBestWeightKg: number;
  priorBest1RmKg: number;
  priorBestSessionVolumeKg: number;
  currentBestWeightKg: number;
  currentBest1RmKg: number;
  currentSessionVolumeKg: number;
  perSetPrFlags: Record<number, PrType[]>;
}

export interface LocalWorkoutLogRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  planId: string | null;
  date: string;
  dayNameSnapshot: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMinutes: number | null;
  caloriesBurned: number | null;
  manualCaloriesBurned: number | null;
  calorieModelVersion: number;
  grossCaloriesBurned: number | null;
  notes: string | null;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  exercises: LocalWorkoutLogExerciseRecord[];
  newPRs?: SessionExercisePrSummary[];
}

interface RawPlanRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  name: string;
  origin: string;
  is_ai_isolated: number;
  ai_reasoning: string | null;
  clinical_warning: string | null;
  is_active: number;
  is_public: number;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface RawDayRow {
  id: string;
  workout_plan_id: string;
  server_id: string | null;
  name: string;
  order_index: number;
  day_order: number | null;
}

interface RawDayExerciseRow {
  id: string;
  workout_day_id: string;
  exercise_id: string;
  server_id: string | null;
  order_index: number;
  sets: number;
  reps_target: string;
  weight_target: string | null;
  weight_target_kg: number | null;
  rpe_target: number | null;
  rest_seconds: number;
  notes: string | null;
  block_id: string | null;
  block_type: string | null;
  block_position: number | null;
  round_rest_seconds: number | null;
  intra_block_rest_seconds: number | null;
  ex_name: string | null;
  ex_category: string | null;
  ex_equipment: string | null;
  ex_met: number | null;
  ex_primary_muscle_group: string | null;
  ex_secondary_muscle_groups_json: string | null;
  ex_is_unilateral: number | null;
}

interface RawLogRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  plan_id: string | null;
  date: string;
  day_name_snapshot: string;
  started_at: string | null;
  finished_at: string | null;
  duration_minutes: number | null;
  calories_burned: number | null;
  manual_calories_burned: number | null;
  calorie_model_version: number;
  gross_calories_burned: number | null;
  notes: string | null;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface RawLogExerciseRow {
  id: string;
  workout_log_id: string;
  exercise_id: string | null;
  server_id: string | null;
  order_index: number | null;
  exercise_name_snapshot: string;
  notes: string | null;
  is_extra_exercise: number;
  is_skipped: number;
  block_id: string | null;
  block_type: string | null;
  block_position: number | null;
  round_rest_seconds: number | null;
  intra_block_rest_seconds: number | null;
  ex_met: number | null;
  ex_primary_muscle_group: string | null;
  ex_secondary_muscle_groups_json: string | null;
  ex_is_unilateral: number | null;
}

interface RawLogSetRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  workout_log_exercise_id: string;
  order_index: number;
  set_order: number | null;
  set_type: string;
  reps_completed: number | null;
  weight_kg: number | null;
  rpe: number | null;
  notes: string | null;
}

function hydratePlan(row: RawPlanRow, db: SQLiteExecutor): LocalWorkoutPlanRecord {
  const dayRows = db.getAllSync<RawDayRow>(
    `SELECT * FROM local_workout_days
     WHERE workout_plan_id = ?
     ORDER BY COALESCE(day_order, order_index) ASC, order_index ASC, id ASC`,
    [row.id],
  );

  const days: LocalWorkoutDayRecord[] = dayRows.map((d) => {
    const exRows = db.getAllSync<RawDayExerciseRow>(
      `SELECT
         de.*,
         e.name AS ex_name,
         e.category AS ex_category,
         e.equipment AS ex_equipment,
         e.default_met_value AS ex_met,
         e.primary_muscle_group AS ex_primary_muscle_group,
         e.secondary_muscle_groups_json AS ex_secondary_muscle_groups_json,
         e.is_unilateral AS ex_is_unilateral
       FROM local_workout_day_exercises de
       LEFT JOIN local_exercises e ON e.id = de.exercise_id
       WHERE de.workout_day_id = ?
       ORDER BY de.order_index ASC, de.id ASC`,
      [d.id],
    );

    const exercises: LocalWorkoutDayExerciseRecord[] = exRows.map((ex) => {
      const primaryMuscleGroup = parseAnatomicalMuscleGroup(ex.ex_primary_muscle_group);
      const secondaryMuscleGroups = parseSecondaryJson(
        ex.ex_secondary_muscle_groups_json,
        primaryMuscleGroup,
      );
      return {
        id: ex.id,
        workoutDayId: ex.workout_day_id,
        exerciseId: ex.exercise_id,
        serverId: ex.server_id,
        orderIndex: ex.order_index,
        sets: ex.sets,
        repsTarget: ex.reps_target,
        weightTarget: ex.weight_target,
        weightTargetKg: ex.weight_target_kg,
        parsedWeightTargetKg: parsePrescribedWeightKg(ex.weight_target_kg, ex.weight_target),
        rpeTarget: ex.rpe_target,
        restSeconds: ex.rest_seconds,
        notes: ex.notes,
        blockId: ex.block_id ?? null,
        blockType: parseWorkoutBlockType(ex.block_type),
        blockPosition: ex.block_position ?? null,
        roundRestSeconds: ex.round_rest_seconds ?? null,
        intraBlockRestSeconds: ex.intra_block_rest_seconds ?? null,
        exercise: {
          id: ex.exercise_id,
          name: ex.ex_name || 'Esercizio',
          category: ex.ex_category || 'STRENGTH',
          equipment: ex.ex_equipment ?? null,
          defaultMetValue: ex.ex_met ?? 5.5,
          primaryMuscleGroup,
          secondaryMuscleGroups,
          isUnilateral: Boolean(ex.ex_is_unilateral),
        },
      };
    });

    return {
      id: d.id,
      workoutPlanId: d.workout_plan_id,
      serverId: d.server_id,
      name: d.name,
      orderIndex: d.order_index,
      dayOrder: d.day_order,
      exercises,
    };
  });

  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    name: row.name,
    origin: row.origin || 'USER',
    isAiIsolated: Boolean(row.is_ai_isolated),
    aiReasoning: row.ai_reasoning,
    clinicalWarning: row.clinical_warning,
    isActive: Boolean(row.is_active),
    isPublic: Boolean(row.is_public),
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    days,
  };
}

function hydrateLog(row: RawLogRow, db: SQLiteExecutor): LocalWorkoutLogRecord {
  const exRows = db.getAllSync<RawLogExerciseRow>(
    `SELECT
       le.*,
       e.default_met_value AS ex_met,
       e.primary_muscle_group AS ex_primary_muscle_group,
       e.secondary_muscle_groups_json AS ex_secondary_muscle_groups_json,
       e.is_unilateral AS ex_is_unilateral
     FROM local_workout_log_exercises le
     LEFT JOIN local_exercises e ON e.id = le.exercise_id
     WHERE le.workout_log_id = ?
     ORDER BY le.order_index ASC, le.id ASC`,
    [row.id],
  );

  const exercises: LocalWorkoutLogExerciseRecord[] = exRows.map((ex, idx) => {
    const setRows = db.getAllSync<RawLogSetRow>(
      `SELECT * FROM local_workout_log_sets
       WHERE workout_log_exercise_id = ?
       ORDER BY COALESCE(set_order, order_index) ASC, order_index ASC, id ASC`,
      [ex.id],
    );

    const primaryMuscleGroup = parseAnatomicalMuscleGroup(ex.ex_primary_muscle_group);
    const secondaryMuscleGroups = parseSecondaryJson(
      ex.ex_secondary_muscle_groups_json,
      primaryMuscleGroup,
    );

    return {
      id: ex.id,
      workoutLogId: ex.workout_log_id,
      exerciseId: ex.exercise_id,
      serverId: ex.server_id,
      orderIndex: ex.order_index ?? idx + 1,
      exerciseNameSnapshot: ex.exercise_name_snapshot,
      notes: ex.notes,
      isExtraExercise: Boolean(ex.is_extra_exercise),
      isSkipped: Boolean(ex.is_skipped),
      blockId: ex.block_id ?? null,
      blockType: parseWorkoutBlockType(ex.block_type),
      blockPosition: ex.block_position ?? null,
      roundRestSeconds: ex.round_rest_seconds ?? null,
      intraBlockRestSeconds: ex.intra_block_rest_seconds ?? null,
      defaultMetValue: ex.ex_met ?? 5.5,
      primaryMuscleGroup,
      secondaryMuscleGroups,
      isUnilateral: Boolean(ex.ex_is_unilateral),
      sets: setRows.map((s) => ({
        id: s.id,
        clientSideId: s.client_side_id,
        serverId: s.server_id,
        workoutLogExerciseId: s.workout_log_exercise_id,
        orderIndex: s.order_index,
        setOrder: s.set_order,
        setType: s.set_type || 'WORKING',
        repsCompleted: s.reps_completed,
        weightKg: s.weight_kg,
        rpe: s.rpe,
        notes: s.notes,
      })),
    };
  });

  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    planId: row.plan_id,
    date: row.date,
    dayNameSnapshot: row.day_name_snapshot,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    durationMinutes: row.duration_minutes,
    caloriesBurned: row.calories_burned,
    manualCaloriesBurned: row.manual_calories_burned,
    calorieModelVersion: row.calorie_model_version,
    grossCaloriesBurned: row.gross_calories_burned,
    notes: row.notes,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    exercises,
  };
}

function findExistingExerciseRow(
  exerciseId: string | null | undefined,
  exerciseName: string | null | undefined,
  db: SQLiteExecutor,
): { id: string; name: string; default_met_value: number } | null {
  if (exerciseId && exerciseId.trim()) {
    const trimmed = exerciseId.trim();
    const byId = db.getFirstSync<{ id: string; name: string; default_met_value: number }>(
      `SELECT id, name, default_met_value FROM local_exercises
       WHERE id = ? OR server_id = ? OR client_side_id = ?
       LIMIT 1`,
      [trimmed, trimmed, trimmed],
    );
    if (byId) return byId;
  }

  if (exerciseName && exerciseName.trim()) {
    const byName = db.getFirstSync<{ id: string; name: string; default_met_value: number }>(
      `SELECT id, name, default_met_value FROM local_exercises
       WHERE deleted_at IS NULL AND LOWER(TRIM(name)) = LOWER(TRIM(?))
       LIMIT 1`,
      [exerciseName.trim()],
    );
    if (byName) return byName;
  }

  return null;
}

function ensureLocalExerciseId(
  exerciseId: string | null | undefined,
  fallback: {
    name?: string | null;
    category?: string | null;
    equipment?: string | null;
    defaultMetValue?: number | null;
  },
  db: SQLiteExecutor,
): string {
  const existing = findExistingExerciseRow(exerciseId, fallback.name, db);
  if (existing) return existing.id;

  const now = new Date().toISOString();
  const id = exerciseId?.trim() || generateUuid();
  const name = fallback.name?.trim() || 'Esercizio personalizzato';
  const category = fallback.category?.trim() || 'STRENGTH';
  const met =
    fallback.defaultMetValue !== undefined &&
    fallback.defaultMetValue !== null &&
    Number(fallback.defaultMetValue) > 0
      ? Number(fallback.defaultMetValue)
      : 5.5;

  db.runSync(
    `INSERT OR IGNORE INTO local_exercises (
      id, client_side_id, server_id, name, category, equipment, default_met_value,
      is_verified, sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, NULL, NULL, ?, ?, ?, ?, 0, 'LOCAL_ONLY', NULL, ?, ?, NULL)`,
    [id, name, category, fallback.equipment?.trim() || null, met, now, now],
  );
  return id;
}

function resolvePlanIdForFk(planId: string | null | undefined, db: SQLiteExecutor): string | null {
  if (!planId || !planId.trim()) return null;
  const trimmed = planId.trim();
  const row = db.getFirstSync<{ id: string }>(
    `SELECT id FROM local_workout_plans
     WHERE id = ? OR server_id = ? OR client_side_id = ?
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
  return row?.id ?? null;
}

export function listWorkoutPlans(db: SQLiteExecutor = getDatabase()): LocalWorkoutPlanRecord[] {
  const rows = db.getAllSync<RawPlanRow>(
    `SELECT * FROM local_workout_plans
     WHERE deleted_at IS NULL
     ORDER BY is_active DESC, updated_at DESC, created_at DESC`,
  );
  return rows.map((row) => hydratePlan(row, db));
}

export function getWorkoutPlanById(
  id: string,
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutPlanRecord | null {
  const trimmed = id.trim();
  if (!trimmed) return null;
  const row = db.getFirstSync<RawPlanRow>(
    `SELECT * FROM local_workout_plans
     WHERE deleted_at IS NULL
       AND (id = ? OR server_id = ? OR client_side_id = ?)
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
  return row ? hydratePlan(row, db) : null;
}

export function getActiveWorkoutPlan(
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutPlanRecord | null {
  const row = db.getFirstSync<RawPlanRow>(
    `SELECT * FROM local_workout_plans
     WHERE deleted_at IS NULL AND is_active = 1
     ORDER BY updated_at DESC
     LIMIT 1`,
  );
  return row ? hydratePlan(row, db) : null;
}

export interface CreateWorkoutDayExerciseInput {
  id?: string;
  exerciseId: string;
  exerciseName?: string;
  category?: string;
  equipment?: string | null;
  defaultMetValue?: number | null;
  orderIndex?: number;
  sets: number;
  repsTarget: string;
  weightTarget?: string | null;
  weightTargetKg?: number | null;
  rpeTarget?: number | null;
  restSeconds?: number;
  notes?: string | null;
  blockId?: string | null;
  blockType?: WorkoutBlockType | string | null;
  blockPosition?: number | null;
  roundRestSeconds?: number | null;
  intraBlockRestSeconds?: number | null;
}

export interface CreateWorkoutDayInput {
  id?: string;
  name: string;
  orderIndex?: number;
  dayOrder?: number | null;
  exercises: CreateWorkoutDayExerciseInput[];
}

export interface CreateWorkoutPlanInput {
  id?: string;
  clientSideId?: string;
  serverId?: string | null;
  name: string;
  origin?: string;
  isAiIsolated?: boolean;
  aiReasoning?: string | null;
  clinicalWarning?: string | null;
  isActive?: boolean;
  isPublic?: boolean;
  days: CreateWorkoutDayInput[];
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
}

function normalizeDayExercisesForInsert(exercises: CreateWorkoutDayExerciseInput[]) {
  const prepared = exercises
    .map((ex, eIdx) => ({
      ...ex,
      eIdx,
      orderIndex:
        ex.orderIndex !== undefined &&
        ex.orderIndex !== null &&
        Number.isFinite(Number(ex.orderIndex))
          ? Math.trunc(Number(ex.orderIndex))
          : eIdx + 1,
      blockId: typeof ex.blockId === 'string' ? ex.blockId : null,
      blockType: ex.blockType ?? null,
      blockPosition: parseOptionalInt(ex.blockPosition),
      roundRestSeconds: parseOptionalInt(ex.roundRestSeconds),
      intraBlockRestSeconds: parseOptionalInt(ex.intraBlockRestSeconds),
    }))
    .sort((a, b) => (a.orderIndex !== b.orderIndex ? a.orderIndex - b.orderIndex : a.eIdx - b.eIdx));

  return normalizeExerciseBlocks(prepared);
}

export function createWorkoutPlan(
  input: CreateWorkoutPlanInput,
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutPlanRecord {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Il nome della scheda è obbligatorio');
  }

  const now = new Date().toISOString();
  const id = input.id?.trim() || generateUuid();
  const clientSideId = input.clientSideId?.trim() || id;
  const isActive = input.isActive !== undefined ? Boolean(input.isActive) : true;
  const syncStatus = input.syncStatus ?? 'LOCAL_ONLY';

  if (isActive) {
    db.runSync(
      `UPDATE local_workout_plans SET is_active = 0, updated_at = ? WHERE is_active = 1 AND deleted_at IS NULL`,
      [now],
    );
  }

  db.runSync(
    `INSERT INTO local_workout_plans (
      id, client_side_id, server_id, name, origin, is_ai_isolated,
      ai_reasoning, clinical_warning, is_active, is_public,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    [
      id,
      clientSideId,
      input.serverId ?? null,
      name,
      input.origin?.trim() || 'USER',
      input.isAiIsolated ? 1 : 0,
      input.aiReasoning ?? null,
      input.clinicalWarning ?? null,
      isActive ? 1 : 0,
      input.isPublic ? 1 : 0,
      syncStatus,
      now,
      now,
      now,
    ],
  );

  input.days.forEach((day, dIdx) => {
    const dayId = day.id?.trim() || generateUuid();
    const orderIndex = day.orderIndex ?? dIdx + 1;
    const dayOrder = day.dayOrder ?? orderIndex;
    db.runSync(
      `INSERT INTO local_workout_days (
        id, workout_plan_id, server_id, name, order_index, day_order
      ) VALUES (?, ?, NULL, ?, ?, ?)`,
      [dayId, id, day.name.trim() || `Giorno ${orderIndex}`, orderIndex, dayOrder],
    );

    const normalizedExercises = normalizeDayExercisesForInsert(day.exercises);
    normalizedExercises.forEach((ex) => {
      const resolvedExId = ensureLocalExerciseId(
        ex.exerciseId,
        {
          name: ex.exerciseName,
          category: ex.category,
          equipment: ex.equipment,
          defaultMetValue: ex.defaultMetValue,
        },
        db,
      );
      const exRowId = ex.id?.trim() || generateUuid();
      const parsedKg = parsePrescribedWeightKg(ex.weightTargetKg, ex.weightTarget);
      const weightTargetKg =
        ex.weightTargetKg !== undefined && ex.weightTargetKg !== null
          ? parsedKg
          : ex.weightTarget
            ? parsedKg > 0
              ? parsedKg
              : null
            : null;
      db.runSync(
        `INSERT INTO local_workout_day_exercises (
          id, workout_day_id, exercise_id, server_id, order_index, sets, reps_target,
          weight_target, weight_target_kg, rpe_target, rest_seconds, notes,
          block_id, block_type, block_position, round_rest_seconds, intra_block_rest_seconds
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          exRowId,
          dayId,
          resolvedExId,
          ex.orderIndex,
          Math.max(1, Math.trunc(Number(ex.sets) || 3)),
          String(ex.repsTarget || '8-12'),
          ex.weightTarget ?? null,
          weightTargetKg,
          ex.rpeTarget !== undefined && ex.rpeTarget !== null ? Number(ex.rpeTarget) : null,
          Math.max(0, Math.trunc(Number(ex.restSeconds ?? 90))),
          ex.notes ?? null,
          ex.blockId,
          ex.blockType,
          ex.blockPosition,
          ex.roundRestSeconds,
          ex.intraBlockRestSeconds,
        ],
      );
    });
  });

  const created = getWorkoutPlanById(id, db);
  if (!created) {
    throw new Error('Impossibile leggere la scheda creata');
  }
  return created;
}

export interface UpdateWorkoutPlanInput {
  name?: string;
  isActive?: boolean;
  isPublic?: boolean;
  days?: CreateWorkoutDayInput[];
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
}

export function updateWorkoutPlan(
  id: string,
  input: UpdateWorkoutPlanInput,
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutPlanRecord | null {
  const existing = db.getFirstSync<RawPlanRow>(
    `SELECT * FROM local_workout_plans
     WHERE deleted_at IS NULL AND (id = ? OR server_id = ? OR client_side_id = ?)
     LIMIT 1`,
    [id, id, id],
  );
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextName =
    typeof input.name === 'string' && input.name.trim() ? input.name.trim() : existing.name;
  const nextIsActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.is_active;
  const nextIsPublic = input.isPublic !== undefined ? (input.isPublic ? 1 : 0) : existing.is_public;
  const nextSyncStatus =
    input.syncStatus ?? (existing.server_id ? 'PENDING' : existing.sync_status || 'LOCAL_ONLY');

  if (nextIsActive === 1) {
    db.runSync(
      `UPDATE local_workout_plans SET is_active = 0, updated_at = ? WHERE id != ? AND is_active = 1 AND deleted_at IS NULL`,
      [now, existing.id],
    );
  }

  db.runSync(
    `UPDATE local_workout_plans
     SET name = ?,
         is_active = ?,
         is_public = ?,
         sync_status = ?,
         client_updated_at = ?,
         updated_at = ?
     WHERE id = ?`,
    [nextName, nextIsActive, nextIsPublic, nextSyncStatus, now, now, existing.id],
  );

  if (Array.isArray(input.days)) {
    db.runSync(`DELETE FROM local_workout_days WHERE workout_plan_id = ?`, [existing.id]);
    input.days.forEach((day, dIdx) => {
      const dayId = day.id?.trim() || generateUuid();
      const orderIndex = day.orderIndex ?? dIdx + 1;
      const dayOrder = day.dayOrder ?? orderIndex;
      db.runSync(
        `INSERT INTO local_workout_days (
          id, workout_plan_id, server_id, name, order_index, day_order
        ) VALUES (?, ?, NULL, ?, ?, ?)`,
        [dayId, existing.id, day.name.trim() || `Giorno ${orderIndex}`, orderIndex, dayOrder],
      );

      const normalizedExercises = normalizeDayExercisesForInsert(day.exercises);
      normalizedExercises.forEach((ex) => {
        const resolvedExId = ensureLocalExerciseId(
          ex.exerciseId,
          {
            name: ex.exerciseName,
            category: ex.category,
            equipment: ex.equipment,
            defaultMetValue: ex.defaultMetValue,
          },
          db,
        );
        const exRowId = ex.id?.trim() || generateUuid();
        const parsedKg = parsePrescribedWeightKg(ex.weightTargetKg, ex.weightTarget);
        const weightTargetKg =
          ex.weightTargetKg !== undefined && ex.weightTargetKg !== null
            ? parsedKg
            : ex.weightTarget
              ? parsedKg > 0
                ? parsedKg
                : null
              : null;
        db.runSync(
          `INSERT INTO local_workout_day_exercises (
            id, workout_day_id, exercise_id, server_id, order_index, sets, reps_target,
            weight_target, weight_target_kg, rpe_target, rest_seconds, notes,
            block_id, block_type, block_position, round_rest_seconds, intra_block_rest_seconds
          ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            exRowId,
            dayId,
            resolvedExId,
            ex.orderIndex,
            Math.max(1, Math.trunc(Number(ex.sets) || 3)),
            String(ex.repsTarget || '8-12'),
            ex.weightTarget ?? null,
            weightTargetKg,
            ex.rpeTarget !== undefined && ex.rpeTarget !== null ? Number(ex.rpeTarget) : null,
            Math.max(0, Math.trunc(Number(ex.restSeconds ?? 90))),
            ex.notes ?? null,
            ex.blockId,
            ex.blockType,
            ex.blockPosition,
            ex.roundRestSeconds,
            ex.intraBlockRestSeconds,
          ],
        );
      });
    });
  }

  return getWorkoutPlanById(existing.id, db);
}

export function setActiveWorkoutPlan(
  id: string,
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED',
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutPlanRecord | null {
  return updateWorkoutPlan(id, { isActive: true, syncStatus }, db);
}

export function softDeleteWorkoutPlan(
  id: string,
  deletedAt = new Date().toISOString(),
  db: SQLiteExecutor = getDatabase(),
): void {
  const existing = db.getFirstSync<RawPlanRow>(
    `SELECT * FROM local_workout_plans WHERE id = ? OR server_id = ? OR client_side_id = ? LIMIT 1`,
    [id, id, id],
  );
  if (!existing) return;

  const nextSyncStatus = existing.server_id ? 'PENDING' : 'LOCAL_ONLY';
  db.runSync(
    `UPDATE local_workout_plans
     SET deleted_at = ?, is_active = 0, updated_at = ?, client_updated_at = ?, sync_status = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, deletedAt, nextSyncStatus, existing.id],
  );
}

export function listWorkoutLogs(
  limit = 100,
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutLogRecord[] {
  const rows = db.getAllSync<RawLogRow>(
    `SELECT * FROM local_workout_logs
     WHERE deleted_at IS NULL
     ORDER BY date DESC, created_at DESC
     LIMIT ?`,
    [limit],
  );
  return rows.map((row) => hydrateLog(row, db));
}

export function getWorkoutLogById(
  id: string,
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutLogRecord | null {
  const trimmed = id.trim();
  if (!trimmed) return null;
  const row = db.getFirstSync<RawLogRow>(
    `SELECT * FROM local_workout_logs
     WHERE deleted_at IS NULL AND (id = ? OR server_id = ? OR client_side_id = ?)
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
  return row ? hydrateLog(row, db) : null;
}

export interface CreateWorkoutLogSetInput {
  id?: string;
  clientSideId?: string;
  orderIndex?: number;
  setOrder?: number | null;
  setType?: string;
  repsCompleted?: number | null;
  weightKg?: number | null;
  rpe?: number | null;
  restSeconds?: number | null;
  notes?: string | null;
}

export interface CreateWorkoutLogExerciseInput {
  id?: string;
  exerciseId?: string | null;
  orderIndex?: number;
  exerciseNameSnapshot: string;
  notes?: string | null;
  isExtraExercise?: boolean;
  isSkipped?: boolean;
  blockId?: string | null;
  blockType?: WorkoutBlockType | string | null;
  blockPosition?: number | null;
  roundRestSeconds?: number | null;
  intraBlockRestSeconds?: number | null;
  defaultMetValue?: number | null;
  sets: CreateWorkoutLogSetInput[];
}

export interface CreateWorkoutLogInput {
  id?: string;
  clientSideId?: string;
  serverId?: string | null;
  planId?: string | null;
  date?: string;
  dayNameSnapshot?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  durationMinutes?: number | null;
  caloriesBurned?: number | null;
  manualCaloriesBurned?: number | null;
  calorieModelVersion?: number;
  grossCaloriesBurned?: number | null;
  notes?: string | null;
  exercises: CreateWorkoutLogExerciseInput[];
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
}

function normalizeLogExercisesForInsert(exercises: CreateWorkoutLogExerciseInput[]) {
  const prepared = exercises
    .map((ex, idx) => ({
      ...ex,
      idx,
      orderIndex:
        ex.orderIndex !== undefined &&
        ex.orderIndex !== null &&
        Number.isFinite(Number(ex.orderIndex))
          ? Math.trunc(Number(ex.orderIndex))
          : idx + 1,
      blockId: typeof ex.blockId === 'string' ? ex.blockId : null,
      blockType: ex.blockType ?? null,
      blockPosition: parseOptionalInt(ex.blockPosition),
      roundRestSeconds: parseOptionalInt(ex.roundRestSeconds),
      intraBlockRestSeconds: parseOptionalInt(ex.intraBlockRestSeconds),
    }))
    .sort((a, b) => (a.orderIndex !== b.orderIndex ? a.orderIndex - b.orderIndex : a.idx - b.idx));

  return normalizeExerciseBlocks(prepared);
}

export function createWorkoutLog(
  input: CreateWorkoutLogInput,
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutLogRecord {
  const now = new Date().toISOString();
  const id = input.id?.trim() || generateUuid();
  const clientSideId = input.clientSideId?.trim() || id;
  const resolvedPlanId = resolvePlanIdForFk(input.planId, db);
  const date = input.date?.trim() || now;
  const normalizedExercises = normalizeLogExercisesForInsert(input.exercises);

  // Compute expenditure using @harukaizen/shared when eligible and not manually overridden
  let caloriesBurned =
    input.caloriesBurned !== undefined ? input.caloriesBurned : null;
  let grossCaloriesBurned =
    input.grossCaloriesBurned !== undefined ? input.grossCaloriesBurned : null;
  let durationMinutes =
    input.durationMinutes !== undefined ? input.durationMinutes : null;

  const manualCaloriesBurned =
    input.manualCaloriesBurned !== undefined ? input.manualCaloriesBurned : null;

  if (caloriesBurned === null && manualCaloriesBurned === null) {
    const profile = getProfile(db);
    const measurements = listMeasurements(100, db);
    const weightRes = resolveUserWeightKg({
      measurements: measurements.map((m) => ({
        weightKg: m.weightKg,
        recordedAt: m.recordedAt,
        createdAt: m.createdAt,
      })),
      workoutDate: date,
    });

    const eligibility = getCalorieEstimateEligibility({
      birthDate: profile.birthDate,
      weightKg: weightRes.weightKg,
      referenceDate: new Date(date),
    });

    const expenditure = calculateWorkoutExpenditure({
      userWeightKg: weightRes.weightKg ?? 75,
      sessionDurationMinutes: durationMinutes,
      exercises: normalizedExercises
        .filter((e) => !e.isSkipped)
        .map((e) => {
          const exMeta = findExistingExerciseRow(e.exerciseId, e.exerciseNameSnapshot, db);
          return {
            name: e.exerciseNameSnapshot,
            metBase: e.defaultMetValue ?? exMeta?.default_met_value ?? 5.5,
            sets: e.sets.map((s) => ({
              setType: s.setType ?? 'WORKING',
              repsCompleted: s.repsCompleted ?? 0,
              weightKg: s.weightKg ?? 0,
              rpe: s.rpe ?? null,
              restSeconds: s.restSeconds ?? 90,
            })),
          };
        }),
    });

    if (durationMinutes === null && expenditure.finalDurationMinutes > 0) {
      durationMinutes = Math.round(expenditure.finalDurationMinutes);
    }

    if (isEligibleForCalorieEstimate(eligibility)) {
      caloriesBurned = expenditure.caloriesBurned;
      grossCaloriesBurned = expenditure.grossCaloriesBurned;
    }
  } else if (manualCaloriesBurned !== null && caloriesBurned === null) {
    caloriesBurned = manualCaloriesBurned;
  }

  const syncStatus = input.syncStatus ?? 'LOCAL_ONLY';
  const finishedAt = input.finishedAt !== undefined ? input.finishedAt : now;

  db.runSync(
    `INSERT INTO local_workout_logs (
      id, client_side_id, server_id, plan_id, date, day_name_snapshot,
      started_at, finished_at, duration_minutes, calories_burned, manual_calories_burned,
      calorie_model_version, gross_calories_burned, notes,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    [
      id,
      clientSideId,
      input.serverId ?? null,
      resolvedPlanId,
      date,
      input.dayNameSnapshot?.trim() || 'Live Session',
      input.startedAt ?? null,
      finishedAt,
      durationMinutes,
      caloriesBurned,
      manualCaloriesBurned,
      input.calorieModelVersion ?? 1,
      grossCaloriesBurned,
      input.notes?.trim() || null,
      syncStatus,
      now,
      now,
      now,
    ],
  );

  for (const ex of normalizedExercises) {
    const exMeta = findExistingExerciseRow(ex.exerciseId, ex.exerciseNameSnapshot, db);
    const logExId = ex.id?.trim() || generateUuid();
    db.runSync(
      `INSERT INTO local_workout_log_exercises (
        id, workout_log_id, exercise_id, server_id, order_index, exercise_name_snapshot,
        notes, is_extra_exercise, is_skipped,
        block_id, block_type, block_position, round_rest_seconds, intra_block_rest_seconds
      ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        logExId,
        id,
        exMeta?.id ?? null,
        ex.orderIndex,
        ex.exerciseNameSnapshot.trim() || exMeta?.name || 'Esercizio',
        ex.notes ?? null,
        ex.isExtraExercise ? 1 : 0,
        ex.isSkipped ? 1 : 0,
        ex.blockId,
        ex.blockType,
        ex.blockPosition,
        ex.roundRestSeconds,
        ex.intraBlockRestSeconds,
      ],
    );

    ex.sets.forEach((s, idx) => {
      const setId = s.id?.trim() || generateUuid();
      const setCid = s.clientSideId?.trim() || setId;
      const orderIndex = s.orderIndex ?? s.setOrder ?? idx + 1;
      db.runSync(
        `INSERT INTO local_workout_log_sets (
          id, client_side_id, server_id, workout_log_exercise_id,
          order_index, set_order, set_type, reps_completed, weight_kg, rpe, notes
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          setId,
          setCid,
          logExId,
          orderIndex,
          s.setOrder ?? orderIndex,
          s.setType || 'WORKING',
          s.repsCompleted !== undefined && s.repsCompleted !== null
            ? Math.max(0, Math.trunc(Number(s.repsCompleted)))
            : null,
          s.weightKg !== undefined && s.weightKg !== null
            ? Math.max(0, Number(s.weightKg))
            : null,
          s.rpe !== undefined && s.rpe !== null ? Number(s.rpe) : null,
          s.notes ?? null,
        ],
      );
    });
  }

  const created = getWorkoutLogById(id, db);
  if (!created) {
    throw new Error('Impossibile leggere la sessione salvata');
  }

  const newPRs =
    finishedAt !== null
      ? detectSessionPrsFromLocalHistory(normalizedExercises, id, db)
      : [];

  return {
    ...created,
    newPRs,
  };
}

export function softDeleteWorkoutLog(
  id: string,
  deletedAt = new Date().toISOString(),
  db: SQLiteExecutor = getDatabase(),
): void {
  const existing = db.getFirstSync<RawLogRow>(
    `SELECT * FROM local_workout_logs WHERE id = ? OR server_id = ? OR client_side_id = ? LIMIT 1`,
    [id, id, id],
  );
  if (!existing) return;

  const nextSyncStatus = existing.server_id ? 'PENDING' : 'LOCAL_ONLY';
  db.runSync(
    `UPDATE local_workout_logs
     SET deleted_at = ?, updated_at = ?, client_updated_at = ?, sync_status = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, deletedAt, nextSyncStatus, existing.id],
  );
}

export function countWorkoutsInLastDays(
  days = 7,
  db: SQLiteExecutor = getDatabase(),
): number {
  const sinceIso = new Date(Date.now() - days * 86400_000).toISOString();
  const row = db.getFirstSync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM local_workout_logs
     WHERE deleted_at IS NULL AND date >= ?`,
    [sinceIso],
  );
  return Number(row?.cnt ?? 0);
}

export function listUnsyncedWorkoutPlans(
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutPlanRecord[] {
  const rows = db.getAllSync<RawPlanRow>(
    `SELECT * FROM local_workout_plans
     WHERE sync_status IN ('LOCAL_ONLY', 'PENDING')
       AND deleted_at IS NULL
     ORDER BY created_at ASC`,
  );
  return rows.map((row) => hydratePlan(row, db));
}

export function markWorkoutPlanSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_workout_plans
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId],
  );
}

export function listUnsyncedWorkoutLogs(
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutLogRecord[] {
  const rows = db.getAllSync<RawLogRow>(
    `SELECT * FROM local_workout_logs
     WHERE sync_status IN ('LOCAL_ONLY', 'PENDING')
       AND deleted_at IS NULL
     ORDER BY date ASC, created_at ASC`,
  );
  return rows.map((row) => hydrateLog(row, db));
}

export function markWorkoutLogSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_workout_logs
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId],
  );
}

export function upsertWorkoutPlanFromServer(
  serverPlan: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutPlanRecord | null {
  if (!serverPlan || typeof serverPlan !== 'object') return null;
  const serverId =
    typeof serverPlan.id === 'string' && serverPlan.id.trim() ? serverPlan.id.trim() : null;
  const cid =
    typeof serverPlan.clientSideId === 'string' && serverPlan.clientSideId.trim()
      ? serverPlan.clientSideId.trim()
      : null;
  if (!serverId && !cid) return null;

  const lookupId = cid ?? serverId!;
  const existing = db.getFirstSync<RawPlanRow>(
    `SELECT * FROM local_workout_plans
     WHERE (server_id IS NOT NULL AND server_id = ?)
        OR (client_side_id IS NOT NULL AND client_side_id = ?)
        OR id = ?
     LIMIT 1`,
    [serverId, cid, lookupId],
  );

  const deletedAt =
    typeof serverPlan.deletedAt === 'string' && serverPlan.deletedAt.trim()
      ? serverPlan.deletedAt.trim()
      : null;

  if (deletedAt) {
    if (existing) {
      db.runSync(
        `UPDATE local_workout_plans
         SET deleted_at = ?, is_active = 0, sync_status = 'SYNCED', server_id = COALESCE(?, server_id), updated_at = ?
         WHERE id = ?`,
        [deletedAt, serverId, deletedAt, existing.id],
      );
    }
    return null;
  }

  const name = typeof serverPlan.name === 'string' ? serverPlan.name.trim() : '';
  if (!name) return null;

  const incomingTs =
    (typeof serverPlan.clientUpdatedAt === 'string' && serverPlan.clientUpdatedAt) ||
    (typeof serverPlan.updatedAt === 'string' && serverPlan.updatedAt) ||
    null;

  if (existing && existing.sync_status === 'PENDING' && existing.client_updated_at && incomingTs) {
    const localMs = new Date(existing.client_updated_at).getTime();
    const incomingMs = new Date(incomingTs).getTime();
    if (Number.isFinite(localMs) && Number.isFinite(incomingMs) && localMs > incomingMs) {
      return hydratePlan(existing, db);
    }
  }

  const now = new Date().toISOString();
  const targetId = existing?.id || cid || serverId!;
  const isActive = serverPlan.isActive ? 1 : 0;

  if (isActive === 1) {
    db.runSync(
      `UPDATE local_workout_plans SET is_active = 0 WHERE id != ? AND is_active = 1 AND deleted_at IS NULL`,
      [targetId],
    );
  }

  db.runSync(
    `INSERT INTO local_workout_plans (
      id, client_side_id, server_id, name, origin, is_ai_isolated,
      ai_reasoning, clinical_warning, is_active, is_public,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_workout_plans.client_side_id),
      server_id = COALESCE(excluded.server_id, local_workout_plans.server_id),
      name = excluded.name,
      origin = excluded.origin,
      is_ai_isolated = excluded.is_ai_isolated,
      ai_reasoning = excluded.ai_reasoning,
      clinical_warning = excluded.clinical_warning,
      is_active = excluded.is_active,
      is_public = excluded.is_public,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_workout_plans.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      name,
      typeof serverPlan.origin === 'string' ? serverPlan.origin : 'USER',
      serverPlan.isAiIsolated ? 1 : 0,
      typeof serverPlan.aiReasoning === 'string' ? serverPlan.aiReasoning : null,
      typeof serverPlan.clinicalWarning === 'string' ? serverPlan.clinicalWarning : null,
      isActive,
      serverPlan.isPublic ? 1 : 0,
      incomingTs ?? existing?.client_updated_at ?? null,
      typeof serverPlan.createdAt === 'string' ? serverPlan.createdAt : existing?.created_at ?? now,
      incomingTs ?? now,
    ],
  );

  const rawDays = Array.isArray(serverPlan.workoutDays)
    ? serverPlan.workoutDays
    : Array.isArray(serverPlan.days)
      ? serverPlan.days
      : null;

  if (rawDays) {
    db.runSync(`DELETE FROM local_workout_days WHERE workout_plan_id = ?`, [targetId]);
    rawDays.forEach((rawDay: Record<string, any>, dIdx: number) => {
      if (!rawDay || typeof rawDay !== 'object') return;
      const dayServerId =
        typeof rawDay.id === 'string' && rawDay.id.trim() ? rawDay.id.trim() : null;
      const dayId = dayServerId || generateUuid();
      const orderIndex = Number.isFinite(Number(rawDay.orderIndex ?? rawDay.dayOrder))
        ? Math.trunc(Number(rawDay.orderIndex ?? rawDay.dayOrder))
        : dIdx + 1;

      db.runSync(
        `INSERT INTO local_workout_days (
          id, workout_plan_id, server_id, name, order_index, day_order
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        [
          dayId,
          targetId,
          dayServerId,
          typeof rawDay.name === 'string' && rawDay.name.trim()
            ? rawDay.name.trim()
            : `Giorno ${orderIndex}`,
          orderIndex,
          rawDay.dayOrder !== undefined ? Number(rawDay.dayOrder) : orderIndex,
        ],
      );

      if (Array.isArray(rawDay.exercises)) {
        const preparedDayExercises = rawDay.exercises
          .filter((rawEx): rawEx is Record<string, any> => Boolean(rawEx && typeof rawEx === 'object'))
          .map((rawEx, eIdx) => ({
            rawEx,
            eIdx,
            orderIndex: Number.isFinite(Number(rawEx.orderIndex))
              ? Math.trunc(Number(rawEx.orderIndex))
              : eIdx + 1,
            blockId: typeof rawEx.blockId === 'string' ? rawEx.blockId : null,
            blockType: typeof rawEx.blockType === 'string' ? rawEx.blockType : null,
            blockPosition: parseOptionalInt(rawEx.blockPosition),
            roundRestSeconds: parseOptionalInt(rawEx.roundRestSeconds),
            intraBlockRestSeconds: parseOptionalInt(rawEx.intraBlockRestSeconds),
          }))
          .sort((a, b) =>
            a.orderIndex !== b.orderIndex ? a.orderIndex - b.orderIndex : a.eIdx - b.eIdx,
          );

        const normalizedDayExercises = normalizeExerciseBlocks(preparedDayExercises);

        normalizedDayExercises.forEach((item) => {
          const { rawEx } = item;
          const nestedEx = rawEx.exercise && typeof rawEx.exercise === 'object' ? rawEx.exercise : {};
          const resolvedExId = ensureLocalExerciseId(
            typeof rawEx.exerciseId === 'string' ? rawEx.exerciseId : nestedEx.id,
            {
              name: nestedEx.name ?? rawEx.exerciseName ?? rawEx.exerciseNameSnapshot,
              category: nestedEx.category,
              equipment: nestedEx.equipment,
              defaultMetValue: nestedEx.defaultMetValue,
            },
            db,
          );
          const exServerId =
            typeof rawEx.id === 'string' && rawEx.id.trim() ? rawEx.id.trim() : null;
          const exId = exServerId || generateUuid();
          const parsedKg = parsePrescribedWeightKg(rawEx.weightTargetKg, rawEx.weightTarget);

          db.runSync(
            `INSERT INTO local_workout_day_exercises (
              id, workout_day_id, exercise_id, server_id, order_index, sets, reps_target,
              weight_target, weight_target_kg, rpe_target, rest_seconds, notes,
              block_id, block_type, block_position, round_rest_seconds, intra_block_rest_seconds
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              exId,
              dayId,
              resolvedExId,
              exServerId,
              item.orderIndex,
              Math.max(1, Math.trunc(Number(rawEx.sets) || 3)),
              typeof rawEx.repsTarget === 'string' ? rawEx.repsTarget : String(rawEx.repsTarget ?? '8-12'),
              typeof rawEx.weightTarget === 'string' ? rawEx.weightTarget : null,
              rawEx.weightTargetKg !== undefined && rawEx.weightTargetKg !== null
                ? parsedKg
                : parsedKg > 0
                  ? parsedKg
                  : null,
              rawEx.rpeTarget !== undefined && rawEx.rpeTarget !== null ? Number(rawEx.rpeTarget) : null,
              Math.max(0, Math.trunc(Number(rawEx.restSeconds ?? 90))),
              typeof rawEx.notes === 'string' ? rawEx.notes : null,
              item.blockId,
              item.blockType,
              item.blockPosition,
              item.roundRestSeconds,
              item.intraBlockRestSeconds,
            ],
          );
        });
      }
    });
  }

  return getWorkoutPlanById(targetId, db);
}

export function upsertWorkoutLogFromServer(
  serverLog: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalWorkoutLogRecord | null {
  if (!serverLog || typeof serverLog !== 'object') return null;
  const serverId =
    typeof serverLog.id === 'string' && serverLog.id.trim() ? serverLog.id.trim() : null;
  const cid =
    typeof serverLog.clientSideId === 'string' && serverLog.clientSideId.trim()
      ? serverLog.clientSideId.trim()
      : null;
  if (!serverId && !cid) return null;

  const lookupId = cid ?? serverId!;
  const existing = db.getFirstSync<RawLogRow>(
    `SELECT * FROM local_workout_logs
     WHERE (server_id IS NOT NULL AND server_id = ?)
        OR (client_side_id IS NOT NULL AND client_side_id = ?)
        OR id = ?
     LIMIT 1`,
    [serverId, cid, lookupId],
  );

  const deletedAt =
    typeof serverLog.deletedAt === 'string' && serverLog.deletedAt.trim()
      ? serverLog.deletedAt.trim()
      : null;

  if (deletedAt) {
    if (existing) {
      db.runSync(
        `UPDATE local_workout_logs
         SET deleted_at = ?, sync_status = 'SYNCED', server_id = COALESCE(?, server_id), updated_at = ?
         WHERE id = ?`,
        [deletedAt, serverId, deletedAt, existing.id],
      );
    }
    return null;
  }

  const incomingTs =
    (typeof serverLog.clientUpdatedAt === 'string' && serverLog.clientUpdatedAt) ||
    (typeof serverLog.updatedAt === 'string' && serverLog.updatedAt) ||
    null;

  if (existing && existing.sync_status === 'PENDING' && existing.client_updated_at && incomingTs) {
    const localMs = new Date(existing.client_updated_at).getTime();
    const incomingMs = new Date(incomingTs).getTime();
    if (Number.isFinite(localMs) && Number.isFinite(incomingMs) && localMs > incomingMs) {
      return hydrateLog(existing, db);
    }
  }

  const now = new Date().toISOString();
  const targetId = existing?.id || cid || serverId!;
  const resolvedPlanId = resolvePlanIdForFk(serverLog.planId, db);

  db.runSync(
    `INSERT INTO local_workout_logs (
      id, client_side_id, server_id, plan_id, date, day_name_snapshot,
      started_at, finished_at, duration_minutes, calories_burned, manual_calories_burned,
      calorie_model_version, gross_calories_burned, notes,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_workout_logs.client_side_id),
      server_id = COALESCE(excluded.server_id, local_workout_logs.server_id),
      plan_id = excluded.plan_id,
      date = excluded.date,
      day_name_snapshot = excluded.day_name_snapshot,
      started_at = excluded.started_at,
      finished_at = excluded.finished_at,
      duration_minutes = excluded.duration_minutes,
      calories_burned = excluded.calories_burned,
      manual_calories_burned = excluded.manual_calories_burned,
      calorie_model_version = excluded.calorie_model_version,
      gross_calories_burned = excluded.gross_calories_burned,
      notes = excluded.notes,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_workout_logs.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      resolvedPlanId,
      typeof serverLog.date === 'string' && serverLog.date.trim() ? serverLog.date.trim() : now,
      typeof serverLog.dayNameSnapshot === 'string' && serverLog.dayNameSnapshot.trim()
        ? serverLog.dayNameSnapshot.trim()
        : 'Live Session',
      typeof serverLog.startedAt === 'string' ? serverLog.startedAt : null,
      typeof serverLog.finishedAt === 'string' ? serverLog.finishedAt : null,
      serverLog.durationMinutes !== undefined && serverLog.durationMinutes !== null
        ? Number(serverLog.durationMinutes)
        : null,
      serverLog.caloriesBurned !== undefined && serverLog.caloriesBurned !== null
        ? Number(serverLog.caloriesBurned)
        : null,
      serverLog.manualCaloriesBurned !== undefined && serverLog.manualCaloriesBurned !== null
        ? Number(serverLog.manualCaloriesBurned)
        : null,
      serverLog.calorieModelVersion !== undefined && serverLog.calorieModelVersion !== null
        ? Number(serverLog.calorieModelVersion)
        : 1,
      serverLog.grossCaloriesBurned !== undefined && serverLog.grossCaloriesBurned !== null
        ? Number(serverLog.grossCaloriesBurned)
        : null,
      typeof serverLog.notes === 'string' ? serverLog.notes : null,
      incomingTs ?? existing?.client_updated_at ?? null,
      typeof serverLog.createdAt === 'string' ? serverLog.createdAt : existing?.created_at ?? now,
      incomingTs ?? now,
    ],
  );

  const rawExercises = Array.isArray(serverLog.exercises)
    ? serverLog.exercises
    : Array.isArray(serverLog.logExercises)
      ? serverLog.logExercises
      : null;

  if (rawExercises) {
    db.runSync(`DELETE FROM local_workout_log_exercises WHERE workout_log_id = ?`, [targetId]);
    const preparedLogExercises = rawExercises
      .filter((rawEx): rawEx is Record<string, any> => Boolean(rawEx && typeof rawEx === 'object'))
      .map((rawEx, idx) => ({
        rawEx,
        idx,
        orderIndex: Number.isFinite(Number(rawEx.orderIndex))
          ? Math.trunc(Number(rawEx.orderIndex))
          : idx + 1,
        blockId: typeof rawEx.blockId === 'string' ? rawEx.blockId : null,
        blockType: typeof rawEx.blockType === 'string' ? rawEx.blockType : null,
        blockPosition: parseOptionalInt(rawEx.blockPosition),
        roundRestSeconds: parseOptionalInt(rawEx.roundRestSeconds),
        intraBlockRestSeconds: parseOptionalInt(rawEx.intraBlockRestSeconds),
      }))
      .sort((a, b) => (a.orderIndex !== b.orderIndex ? a.orderIndex - b.orderIndex : a.idx - b.idx));

    const normalizedLogExercises = normalizeExerciseBlocks(preparedLogExercises);

    for (const item of normalizedLogExercises) {
      const { rawEx } = item;
      const exMeta = findExistingExerciseRow(
        typeof rawEx.exerciseId === 'string' ? rawEx.exerciseId : rawEx.exercise?.id,
        typeof rawEx.exerciseNameSnapshot === 'string'
          ? rawEx.exerciseNameSnapshot
          : rawEx.exercise?.name,
        db,
      );
      const exServerId =
        typeof rawEx.id === 'string' && rawEx.id.trim() ? rawEx.id.trim() : null;
      const logExId = exServerId || generateUuid();

      db.runSync(
        `INSERT INTO local_workout_log_exercises (
          id, workout_log_id, exercise_id, server_id, order_index, exercise_name_snapshot,
          notes, is_extra_exercise, is_skipped,
          block_id, block_type, block_position, round_rest_seconds, intra_block_rest_seconds
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          logExId,
          targetId,
          exMeta?.id ?? null,
          exServerId,
          item.orderIndex,
          typeof rawEx.exerciseNameSnapshot === 'string' && rawEx.exerciseNameSnapshot.trim()
            ? rawEx.exerciseNameSnapshot.trim()
            : exMeta?.name || 'Esercizio',
          typeof rawEx.notes === 'string' ? rawEx.notes : null,
          rawEx.isExtraExercise ? 1 : 0,
          rawEx.isSkipped ? 1 : 0,
          item.blockId,
          item.blockType,
          item.blockPosition,
          item.roundRestSeconds,
          item.intraBlockRestSeconds,
        ],
      );

      const rawSets = Array.isArray(rawEx.sets)
        ? rawEx.sets
        : Array.isArray(rawEx.logSets)
          ? rawEx.logSets
          : null;

      if (rawSets) {
        rawSets.forEach((rawSet: Record<string, any>, idx: number) => {
          if (!rawSet || typeof rawSet !== 'object') return;
          const setServerId =
            typeof rawSet.id === 'string' && rawSet.id.trim() ? rawSet.id.trim() : null;
          const setCid =
            typeof rawSet.clientSideId === 'string' && rawSet.clientSideId.trim()
              ? rawSet.clientSideId.trim()
              : null;
          const setId = setCid || setServerId || generateUuid();
          const orderIndex = Number.isFinite(Number(rawSet.orderIndex ?? rawSet.setOrder))
            ? Math.trunc(Number(rawSet.orderIndex ?? rawSet.setOrder))
            : idx + 1;

          db.runSync(
            `INSERT INTO local_workout_log_sets (
              id, client_side_id, server_id, workout_log_exercise_id,
              order_index, set_order, set_type, reps_completed, weight_kg, rpe, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              setId,
              setCid,
              setServerId,
              logExId,
              orderIndex,
              rawSet.setOrder !== undefined && rawSet.setOrder !== null
                ? Math.trunc(Number(rawSet.setOrder))
                : orderIndex,
              typeof rawSet.setType === 'string' ? rawSet.setType : 'WORKING',
              rawSet.repsCompleted !== undefined && rawSet.repsCompleted !== null
                ? Math.trunc(Number(rawSet.repsCompleted))
                : null,
              rawSet.weightKg !== undefined && rawSet.weightKg !== null
                ? Number(rawSet.weightKg)
                : null,
              rawSet.rpe !== undefined && rawSet.rpe !== null ? Number(rawSet.rpe) : null,
              typeof rawSet.notes === 'string' ? rawSet.notes : null,
            ],
          );
        });
      }
    }
  }

  return getWorkoutLogById(targetId, db);
}

// ─────────────────────────────────────────────────────────────────────────────
// Sprint 7: Gym Pro Offline History, Ghost Sets, Overload, PRs & Progression
// ─────────────────────────────────────────────────────────────────────────────

export interface DetectSessionPrSetInput {
  orderIndex?: number | null;
  setOrder?: number | null;
  setNumber?: number | null;
  setType?: string | null;
  repsCompleted?: number | null;
  weightKg?: number | null;
  rpe?: number | null;
  completed?: boolean;
}

export interface DetectSessionPrExerciseInput {
  exerciseId?: string | null;
  exerciseNameSnapshot?: string | null;
  exerciseName?: string | null;
  isSkipped?: boolean | null;
  sets: DetectSessionPrSetInput[];
}

export interface ExerciseHistoryQueryOptions {
  exerciseName?: string | null;
  repsTarget?: string | null;
  limit?: number;
  formula?: OneRmFormula;
  excludeLogId?: string;
  db?: SQLiteExecutor;
}

export interface ExerciseHistoryAndProgressionResult extends ExerciseProgressionSeriesResult {
  exerciseId: string;
  exerciseName: string;
  category: string | null;
  equipment: string | null;
  formula: OneRmFormula;
  sessions: ExerciseHistorySession[];
  hasHistory: boolean;
  lastSessionDate: string | null;
  lastDayName: string | null;
  ghostSets: GhostSetEntry[];
  overload: OverloadRecommendation;
}

export interface ExerciseGhostBatchOptions {
  repsTargets?: Record<string, string | null | undefined>;
  exerciseNames?: Record<string, string | null | undefined>;
  excludeLogId?: string;
  formula?: OneRmFormula;
  db?: SQLiteExecutor;
}

export interface ExercisePersonalRecordItem {
  exerciseId: string;
  exerciseName: string;
  category: string | null;
  equipment: string | null;
  totalSessions: number;
  lastSessionDate: string | null;
  bestWeightKg: number;
  best1RmKg: number;
  bestSessionVolumeKg: number;
  bestWeightDate: string | null;
  best1RmDate: string | null;
  bestVolumeDate: string | null;
  trendDelta1RmPct: number | null;
}

interface CatalogExerciseMeta {
  id: string;
  name: string;
  category: string | null;
  equipment: string | null;
}

interface ResolvedExerciseIdentity {
  matchedCatalogId: string | null;
  canonicalId: string | null;
  canonicalName: string | null;
  rawLookup: string | null;
  category: string | null;
  equipment: string | null;
}

interface RawHistoryLogExerciseRow {
  log_id: string;
  log_date: string;
  log_created_at: string;
  day_name_snapshot: string;
  log_ex_id: string;
  exercise_id: string | null;
  exercise_name_snapshot: string;
  is_skipped: number;
}

function decodeExerciseNamePrefix(rawId: string): string | null {
  if (rawId.startsWith('name:')) {
    const rest = rawId.slice(5);
    try {
      return decodeURIComponent(rest).trim() || null;
    } catch {
      return rest.trim() || null;
    }
  }
  if (rawId.startsWith('custom:')) {
    return rawId.slice(7).trim() || null;
  }
  return null;
}

function resolveExerciseIdentity(
  exerciseId: string | null | undefined,
  exerciseName: string | null | undefined,
  db: SQLiteExecutor,
): ResolvedExerciseIdentity {
  const rawId = typeof exerciseId === 'string' ? exerciseId.trim() : '';
  const prefixedName = rawId ? decodeExerciseNamePrefix(rawId) : null;
  const isSyntheticNameKey = rawId.startsWith('name:') || rawId.startsWith('custom:');
  let explicitName = (typeof exerciseName === 'string' ? exerciseName.trim() : '') || prefixedName || '';

  let matched: CatalogExerciseMeta | null = null;
  if (rawId && !isSyntheticNameKey) {
    matched = db.getFirstSync<CatalogExerciseMeta>(
      `SELECT id, name, category, equipment
       FROM local_exercises
       WHERE id = ? OR server_id = ? OR client_side_id = ?
       LIMIT 1`,
      [rawId, rawId, rawId],
    );
  }

  if (!matched && explicitName) {
    matched = db.getFirstSync<CatalogExerciseMeta>(
      `SELECT id, name, category, equipment
       FROM local_exercises
       WHERE deleted_at IS NULL AND LOWER(TRIM(name)) = LOWER(TRIM(?))
       LIMIT 1`,
      [explicitName],
    );
  }

  if (!matched && rawId && !isSyntheticNameKey && !explicitName) {
    matched = db.getFirstSync<CatalogExerciseMeta>(
      `SELECT id, name, category, equipment
       FROM local_exercises
       WHERE deleted_at IS NULL AND LOWER(TRIM(name)) = LOWER(TRIM(?))
       LIMIT 1`,
      [rawId],
    );
  }

  if (matched && !explicitName) {
    explicitName = matched.name;
  }

  return {
    matchedCatalogId: matched?.id ?? null,
    canonicalId: matched?.id ?? (rawId && !isSyntheticNameKey ? rawId : null),
    canonicalName: matched?.name ?? (explicitName || null),
    rawLookup: rawId && !isSyntheticNameKey ? rawId : null,
    category: matched?.category ?? null,
    equipment: matched?.equipment ?? null,
  };
}

function fetchSetsForLogExerciseIds(
  logExIds: string[],
  db: SQLiteExecutor,
): Map<string, ExerciseSetSample[]> {
  const map = new Map<string, ExerciseSetSample[]>();
  if (logExIds.length === 0) return map;

  const CHUNK_SIZE = 200;
  for (let i = 0; i < logExIds.length; i += CHUNK_SIZE) {
    const chunk = logExIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    const rows = db.getAllSync<RawLogSetRow>(
      `SELECT *
       FROM local_workout_log_sets
       WHERE workout_log_exercise_id IN (${placeholders})
       ORDER BY COALESCE(set_order, order_index) ASC, order_index ASC, id ASC`,
      chunk,
    );
    for (const row of rows) {
      const list = map.get(row.workout_log_exercise_id) ?? [];
      list.push({
        orderIndex: row.order_index,
        setOrder: row.set_order ?? row.order_index,
        setType: row.set_type || 'WORKING',
        repsCompleted: row.reps_completed,
        weightKg: row.weight_kg,
        rpe: row.rpe,
      });
      map.set(row.workout_log_exercise_id, list);
    }
  }
  return map;
}

function fetchCompletedExerciseHistorySessions(params: {
  exerciseId?: string | null;
  exerciseName?: string | null;
  excludeLogId?: string | null;
  limit?: number;
  db: SQLiteExecutor;
}): {
  identity: ResolvedExerciseIdentity;
  sessions: ExerciseHistorySession[];
  fallbackSnapshotName: string | null;
} {
  const { exerciseId, exerciseName, excludeLogId, limit, db } = params;
  const identity = resolveExerciseIdentity(exerciseId, exerciseName, db);
  const cleanExclude = excludeLogId?.trim() || null;

  let matchSql = '';
  const matchArgs: (string | null)[] = [];

  if (identity.matchedCatalogId && identity.canonicalName) {
    matchSql = `(le.exercise_id = ? OR LOWER(TRIM(le.exercise_name_snapshot)) = LOWER(TRIM(?)))`;
    matchArgs.push(identity.matchedCatalogId, identity.canonicalName);
  } else if (identity.canonicalId && identity.canonicalName) {
    matchSql = `(le.exercise_id = ? OR LOWER(TRIM(le.exercise_name_snapshot)) = LOWER(TRIM(?)))`;
    matchArgs.push(identity.canonicalId, identity.canonicalName);
  } else if (identity.canonicalName) {
    matchSql = `LOWER(TRIM(le.exercise_name_snapshot)) = LOWER(TRIM(?))`;
    matchArgs.push(identity.canonicalName);
  } else if (identity.rawLookup) {
    matchSql = `(le.exercise_id = ? OR LOWER(TRIM(le.exercise_name_snapshot)) = LOWER(TRIM(?)))`;
    matchArgs.push(identity.rawLookup, identity.rawLookup);
  } else {
    return { identity, sessions: [], fallbackSnapshotName: null };
  }

  const rows = db.getAllSync<RawHistoryLogExerciseRow>(
    `SELECT
       wl.id AS log_id,
       wl.date AS log_date,
       wl.created_at AS log_created_at,
       wl.day_name_snapshot AS day_name_snapshot,
       le.id AS log_ex_id,
       le.exercise_id AS exercise_id,
       le.exercise_name_snapshot AS exercise_name_snapshot,
       le.is_skipped AS is_skipped
     FROM local_workout_log_exercises le
     JOIN local_workout_logs wl ON wl.id = le.workout_log_id
     WHERE wl.deleted_at IS NULL
       AND wl.finished_at IS NOT NULL
       AND le.is_skipped = 0
       AND (? IS NULL OR (wl.id != ? AND COALESCE(wl.client_side_id, '') != ? AND COALESCE(wl.server_id, '') != ?))
       AND ${matchSql}
     ORDER BY wl.date DESC, wl.created_at DESC, le.id ASC`,
    [cleanExclude, cleanExclude, cleanExclude, cleanExclude, ...matchArgs],
  );

  if (rows.length === 0) {
    return { identity, sessions: [], fallbackSnapshotName: null };
  }

  const maxSessions =
    limit !== undefined && Number.isFinite(limit) && limit > 0
      ? Math.trunc(limit)
      : Number.POSITIVE_INFINITY;

  const grouped = new Map<
    string,
    {
      logId: string;
      date: string;
      dayNameSnapshot: string;
      isSkipped: boolean;
      logExIds: string[];
    }
  >();

  let fallbackSnapshotName: string | null = null;
  for (const row of rows) {
    if (!fallbackSnapshotName && row.exercise_name_snapshot?.trim()) {
      fallbackSnapshotName = row.exercise_name_snapshot.trim();
    }
    const existing = grouped.get(row.log_id);
    if (existing) {
      existing.logExIds.push(row.log_ex_id);
    } else if (grouped.size < maxSessions) {
      grouped.set(row.log_id, {
        logId: row.log_id,
        date: row.log_date,
        dayNameSnapshot: row.day_name_snapshot,
        isSkipped: Boolean(row.is_skipped),
        logExIds: [row.log_ex_id],
      });
    }
  }

  const allLogExIds = Array.from(grouped.values()).flatMap((g) => g.logExIds);
  const setsByLogExId = fetchSetsForLogExerciseIds(allLogExIds, db);

  const sessions: ExerciseHistorySession[] = Array.from(grouped.values()).map((entry) => ({
    logId: entry.logId,
    date: entry.date,
    dayNameSnapshot: entry.dayNameSnapshot,
    isSkipped: entry.isSkipped,
    sets: entry.logExIds.flatMap((logExId) => setsByLogExId.get(logExId) ?? []),
  }));

  return { identity, sessions, fallbackSnapshotName };
}

export function detectSessionPrsFromLocalHistory(
  exercises: DetectSessionPrExerciseInput[],
  excludeLogId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): SessionExercisePrSummary[] {
  if (!Array.isArray(exercises) || exercises.length === 0) {
    return [];
  }

  const summaries: SessionExercisePrSummary[] = [];

  for (const ex of exercises) {
    if (!ex || ex.isSkipped) continue;
    const rawName = (ex.exerciseNameSnapshot || ex.exerciseName || '').trim();
    const exName = rawName || 'Esercizio';

    const activeSets: ExerciseSetSample[] = (ex.sets ?? [])
      .filter((s) => s && s.completed !== false)
      .map((s, idx) => ({
        orderIndex: s.orderIndex ?? s.setOrder ?? s.setNumber ?? idx + 1,
        setOrder: s.setOrder ?? s.setNumber ?? s.orderIndex ?? idx + 1,
        setType: s.setType || 'WORKING',
        repsCompleted: s.repsCompleted ?? null,
        weightKg: s.weightKg ?? null,
        rpe: s.rpe ?? null,
      }));

    if (activeSets.length === 0) continue;

    const { identity, sessions } = fetchCompletedExerciseHistorySessions({
      exerciseId: ex.exerciseId,
      exerciseName: exName,
      excludeLogId,
      db,
    });

    const prCheck = detectExercisePRs(sessions, activeSets, 'EPLEY');
    if (prCheck.newPrTypes.length > 0) {
      summaries.push({
        exerciseId: identity.matchedCatalogId ?? ex.exerciseId ?? null,
        exerciseName: identity.canonicalName || exName,
        newPrTypes: prCheck.newPrTypes,
        priorBestWeightKg: prCheck.priorBestWeightKg,
        priorBest1RmKg: prCheck.priorBest1RmKg,
        priorBestSessionVolumeKg: prCheck.priorBestSessionVolumeKg,
        currentBestWeightKg: prCheck.currentBestWeightKg,
        currentBest1RmKg: prCheck.currentBest1RmKg,
        currentSessionVolumeKg: prCheck.currentSessionVolumeKg,
        perSetPrFlags: prCheck.perSetPrFlags,
      });
    }
  }

  return summaries;
}

export function getExerciseHistoryAndProgression(
  exerciseId: string,
  options?: ExerciseHistoryQueryOptions,
): ExerciseHistoryAndProgressionResult {
  const db = options?.db ?? getDatabase();
  const formula: OneRmFormula = options?.formula ?? 'EPLEY';
  const limit = options?.limit ?? 50;

  const { identity, sessions, fallbackSnapshotName } = fetchCompletedExerciseHistorySessions({
    exerciseId,
    exerciseName: options?.exerciseName,
    excludeLogId: options?.excludeLogId,
    limit,
    db,
  });

  const resolvedId = identity.matchedCatalogId ?? identity.canonicalId ?? exerciseId;
  const resolvedName =
    identity.canonicalName ?? fallbackSnapshotName ?? (exerciseId.trim() || 'Esercizio');

  const series = buildExerciseProgressionSeries(sessions, formula, {
    exerciseId: resolvedId,
    exerciseName: resolvedName,
  });
  const ghost = buildExerciseGhostAndOverload(sessions, {
    repsTarget: options?.repsTarget,
    equipment: identity.equipment,
    category: identity.category,
    formula,
  });

  return {
    ...series,
    exerciseId: resolvedId,
    exerciseName: resolvedName,
    category: identity.category,
    equipment: identity.equipment,
    formula,
    sessions,
    hasHistory: ghost.hasHistory,
    lastSessionDate: ghost.lastSessionDate,
    lastDayName: ghost.lastDayName,
    ghostSets: ghost.ghostSets,
    overload: ghost.overload,
  };
}

export function getExerciseGhostBatch(
  exerciseIds: string[],
  options?: ExerciseGhostBatchOptions,
): Record<string, GhostAndOverloadResult> {
  const db = options?.db ?? getDatabase();
  const formula: OneRmFormula = options?.formula ?? 'EPLEY';
  const result: Record<string, GhostAndOverloadResult> = {};

  const seen = new Set<string>();
  for (const rawId of exerciseIds) {
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const { identity, sessions } = fetchCompletedExerciseHistorySessions({
      exerciseId: id,
      exerciseName: options?.exerciseNames?.[id] ?? options?.exerciseNames?.[rawId],
      excludeLogId: options?.excludeLogId,
      limit: 30,
      db,
    });

    result[rawId] = buildExerciseGhostAndOverload(sessions, {
      repsTarget: options?.repsTargets?.[id] ?? options?.repsTargets?.[rawId],
      equipment: identity.equipment,
      category: identity.category,
      formula,
    });
  }

  return result;
}

export function listExercisePersonalRecords(
  db: SQLiteExecutor = getDatabase(),
): ExercisePersonalRecordItem[] {
  const catalogRows = db.getAllSync<CatalogExerciseMeta>(
    `SELECT id, name, category, equipment
     FROM local_exercises
     WHERE deleted_at IS NULL`,
  );
  const catalogById = new Map<string, CatalogExerciseMeta>();
  const catalogByLowerName = new Map<string, CatalogExerciseMeta>();
  for (const row of catalogRows) {
    catalogById.set(row.id, row);
    catalogByLowerName.set(row.name.trim().toLowerCase(), row);
  }

  const rows = db.getAllSync<RawHistoryLogExerciseRow>(
    `SELECT
       wl.id AS log_id,
       wl.date AS log_date,
       wl.created_at AS log_created_at,
       wl.day_name_snapshot AS day_name_snapshot,
       le.id AS log_ex_id,
       le.exercise_id AS exercise_id,
       le.exercise_name_snapshot AS exercise_name_snapshot,
       le.is_skipped AS is_skipped
     FROM local_workout_log_exercises le
     JOIN local_workout_logs wl ON wl.id = le.workout_log_id
     WHERE wl.deleted_at IS NULL
       AND wl.finished_at IS NOT NULL
       AND le.is_skipped = 0
     ORDER BY wl.date DESC, wl.created_at DESC, le.id ASC`,
  );

  if (rows.length === 0) {
    return [];
  }

  const allLogExIds = rows.map((r) => r.log_ex_id);
  const setsByLogExId = fetchSetsForLogExerciseIds(allLogExIds, db);

  interface GroupedExerciseBucket {
    exerciseId: string;
    exerciseName: string;
    category: string | null;
    equipment: string | null;
    lastSessionDate: string | null;
    sessionsByLogId: Map<string, ExerciseHistorySession>;
  }

  const buckets = new Map<string, GroupedExerciseBucket>();

  for (const row of rows) {
    const snapName = row.exercise_name_snapshot?.trim() || 'Esercizio';
    const lowerSnap = snapName.toLowerCase();
    const meta =
      (row.exercise_id ? catalogById.get(row.exercise_id) : undefined) ??
      catalogByLowerName.get(lowerSnap);

    const groupKey = meta ? `id:${meta.id}` : `name:${lowerSnap}`;
    const exerciseId = meta ? meta.id : `name:${encodeURIComponent(snapName)}`;
    const exerciseName = meta ? meta.name : snapName;

    let bucket = buckets.get(groupKey);
    if (!bucket) {
      bucket = {
        exerciseId,
        exerciseName,
        category: meta?.category ?? null,
        equipment: meta?.equipment ?? null,
        lastSessionDate: row.log_date,
        sessionsByLogId: new Map<string, ExerciseHistorySession>(),
      };
      buckets.set(groupKey, bucket);
    }

    const rowSets = setsByLogExId.get(row.log_ex_id) ?? [];
    const existingSession = bucket.sessionsByLogId.get(row.log_id);
    if (existingSession) {
      existingSession.sets.push(...rowSets);
    } else {
      bucket.sessionsByLogId.set(row.log_id, {
        logId: row.log_id,
        date: row.log_date,
        dayNameSnapshot: row.day_name_snapshot,
        isSkipped: Boolean(row.is_skipped),
        sets: [...rowSets],
      });
    }
  }

  const records: ExercisePersonalRecordItem[] = [];
  for (const bucket of buckets.values()) {
    const sessions = Array.from(bucket.sessionsByLogId.values());
    const series = buildExerciseProgressionSeries(sessions, 'EPLEY', {
      exerciseId: bucket.exerciseId,
      exerciseName: bucket.exerciseName,
    });
    if (series.totalSessions === 0) continue;

    records.push({
      exerciseId: bucket.exerciseId,
      exerciseName: bucket.exerciseName,
      category: bucket.category,
      equipment: bucket.equipment,
      totalSessions: series.totalSessions,
      lastSessionDate: bucket.lastSessionDate,
      bestWeightKg: series.personalRecords.bestWeightKg,
      best1RmKg: series.personalRecords.best1RmKg,
      bestSessionVolumeKg: series.personalRecords.bestSessionVolumeKg,
      bestWeightDate: series.personalRecords.bestWeightDate,
      best1RmDate: series.personalRecords.best1RmDate,
      bestVolumeDate: series.personalRecords.bestVolumeDate,
      trendDelta1RmPct: series.trendDelta1RmPct,
    });
  }

  records.sort((a, b) => {
    const ta = a.lastSessionDate ? Date.parse(a.lastSessionDate) : 0;
    const tb = b.lastSessionDate ? Date.parse(b.lastSessionDate) : 0;
    if (tb !== ta) return tb - ta;
    if (b.best1RmKg !== a.best1RmKg) return b.best1RmKg - a.best1RmKg;
    return a.exerciseName.localeCompare(b.exerciseName);
  });

  return records;
}
