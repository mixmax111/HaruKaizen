import {
  ANATOMICAL_MUSCLE_GROUPS,
  AnatomicalMuscleGroup,
  calculateMuscleVolumeHeatmap,
  parseAnatomicalMuscleGroup,
  resolveMuscleVolumeThresholds,
  validateMuscleVolumeThresholds,
  type HeatmapExerciseInput,
  type HeatmapSessionInput,
  type MuscleVolumeHeatmapResult,
  type MuscleVolumeThresholdOverride,
  type ResolvedMuscleVolumeThresholds,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';

export type MuscleThresholdSyncStatus =
  | 'LOCAL_ONLY'
  | 'PENDING'
  | 'PENDING_SYNC'
  | 'SYNCED';

export interface LocalMuscleVolumeThresholdRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  mesocycleKey: string;
  muscleGroup: AnatomicalMuscleGroup;
  mev: number | null;
  mavMin: number | null;
  mavMax: number | null;
  mrv: number | null;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface UpsertMuscleVolumeThresholdInput {
  muscleGroup: AnatomicalMuscleGroup | string;
  mesocycleKey?: string | null;
  mev?: number | null;
  mavMin?: number | null;
  mavMax?: number | null;
  mrv?: number | null;
  clientSideId?: string | null;
  syncStatus?: MuscleThresholdSyncStatus;
  clientUpdatedAt?: string | null;
}

export interface GetLocalMuscleVolumeHeatmapOptions {
  fromIso?: string;
  toIso?: string;
  weeks?: number;
  mesocycleKey?: string;
  secondaryWeight?: number;
}

interface RawThresholdRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  mesocycle_key: string;
  muscle_group: string;
  mev: number | null;
  mav_min: number | null;
  mav_max: number | null;
  mrv: number | null;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function normalizeMesocycleKey(mesocycleKey?: string | null): string {
  return typeof mesocycleKey === 'string' ? mesocycleKey.trim() : '';
}

function requireMuscleGroup(raw: unknown): AnatomicalMuscleGroup {
  const parsed = parseAnatomicalMuscleGroup(raw);
  if (!parsed) {
    throw new Error(`Gruppo muscolare anatomico non valido: ${String(raw ?? '')}`);
  }
  return parsed;
}

function parseOptionalThresholdNumber(
  raw: unknown,
  fieldLabel: string,
): number | null {
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new Error(`${fieldLabel} deve essere un numero finito o null.`);
  }
  return raw;
}

function mapThresholdRow(
  row: RawThresholdRow,
): LocalMuscleVolumeThresholdRecord {
  const muscleGroup =
    parseAnatomicalMuscleGroup(row.muscle_group) ?? AnatomicalMuscleGroup.CHEST;
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    mesocycleKey: row.mesocycle_key ?? '',
    muscleGroup,
    mev: row.mev !== null && row.mev !== undefined ? Number(row.mev) : null,
    mavMin:
      row.mav_min !== null && row.mav_min !== undefined
        ? Number(row.mav_min)
        : null,
    mavMax:
      row.mav_max !== null && row.mav_max !== undefined
        ? Number(row.mav_max)
        : null,
    mrv: row.mrv !== null && row.mrv !== undefined ? Number(row.mrv) : null,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function toOverride(
  row: LocalMuscleVolumeThresholdRecord | null | undefined,
): MuscleVolumeThresholdOverride | null {
  if (!row) return null;
  return {
    mev: row.mev,
    mavMin: row.mavMin,
    mavMax: row.mavMax,
    mrv: row.mrv,
  };
}

export function listMuscleVolumeThresholds(
  mesocycleKey?: string,
  db: SQLiteExecutor = getDatabase(),
): LocalMuscleVolumeThresholdRecord[] {
  if (mesocycleKey === undefined) {
    const rows = db.getAllSync<RawThresholdRow>(
      `SELECT * FROM local_muscle_volume_thresholds
       WHERE deleted_at IS NULL
       ORDER BY mesocycle_key ASC, muscle_group ASC`,
    );
    return rows.map(mapThresholdRow);
  }

  const cleanKey = normalizeMesocycleKey(mesocycleKey);
  const rows =
    cleanKey === ''
      ? db.getAllSync<RawThresholdRow>(
          `SELECT * FROM local_muscle_volume_thresholds
           WHERE deleted_at IS NULL AND mesocycle_key = ''
           ORDER BY muscle_group ASC`,
        )
      : db.getAllSync<RawThresholdRow>(
          `SELECT * FROM local_muscle_volume_thresholds
           WHERE deleted_at IS NULL AND mesocycle_key IN ('', ?)
           ORDER BY mesocycle_key ASC, muscle_group ASC`,
          [cleanKey],
        );

  return rows.map(mapThresholdRow);
}

export function getResolvedMuscleVolumeThresholds(
  mesocycleKey = '',
  db: SQLiteExecutor = getDatabase(),
): Record<AnatomicalMuscleGroup, ResolvedMuscleVolumeThresholds> {
  const cleanKey = normalizeMesocycleKey(mesocycleKey);
  const rows = listMuscleVolumeThresholds(cleanKey, db);
  const userMap = new Map<AnatomicalMuscleGroup, MuscleVolumeThresholdOverride>();
  const mesoMap = new Map<AnatomicalMuscleGroup, MuscleVolumeThresholdOverride>();

  for (const row of rows) {
    if (row.mesocycleKey === '') {
      userMap.set(row.muscleGroup, toOverride(row)!);
    } else if (cleanKey !== '' && row.mesocycleKey === cleanKey) {
      mesoMap.set(row.muscleGroup, toOverride(row)!);
    }
  }

  const result = {} as Record<
    AnatomicalMuscleGroup,
    ResolvedMuscleVolumeThresholds
  >;
  for (const group of ANATOMICAL_MUSCLE_GROUPS) {
    result[group] = resolveMuscleVolumeThresholds(
      group,
      userMap.get(group) ?? null,
      mesoMap.get(group) ?? null,
    );
  }
  return result;
}

export function upsertMuscleVolumeThreshold(
  input: UpsertMuscleVolumeThresholdInput,
  db: SQLiteExecutor = getDatabase(),
): LocalMuscleVolumeThresholdRecord {
  const muscleGroup = requireMuscleGroup(input.muscleGroup);
  const mesocycleKey = normalizeMesocycleKey(input.mesocycleKey);

  const mev = parseOptionalThresholdNumber(input.mev, 'MEV');
  const mavMin = parseOptionalThresholdNumber(input.mavMin, 'MAV min');
  const mavMax = parseOptionalThresholdNumber(input.mavMax, 'MAV max');
  const mrv = parseOptionalThresholdNumber(input.mrv, 'MRV');

  const candidateOverride: MuscleVolumeThresholdOverride = {
    mev,
    mavMin,
    mavMax,
    mrv,
  };

  let userOverride: MuscleVolumeThresholdOverride | null = null;
  let mesocycleOverride: MuscleVolumeThresholdOverride | null = null;

  if (mesocycleKey === '') {
    userOverride = candidateOverride;
  } else {
    const parentRow = db.getFirstSync<RawThresholdRow>(
      `SELECT * FROM local_muscle_volume_thresholds
       WHERE mesocycle_key = '' AND muscle_group = ? AND deleted_at IS NULL
       LIMIT 1`,
      [muscleGroup],
    );
    userOverride = parentRow ? toOverride(mapThresholdRow(parentRow)) : null;
    mesocycleOverride = candidateOverride;
  }

  const resolved = resolveMuscleVolumeThresholds(
    muscleGroup,
    userOverride,
    mesocycleOverride,
  );
  const validation = validateMuscleVolumeThresholds(resolved.values);
  if (!validation.valid) {
    throw new Error(validation.errors.join(' '));
  }

  const existing = db.getFirstSync<RawThresholdRow>(
    `SELECT * FROM local_muscle_volume_thresholds
     WHERE mesocycle_key = ? AND muscle_group = ?
     LIMIT 1`,
    [mesocycleKey, muscleGroup],
  );

  const nowIso = new Date().toISOString();
  const clientUpdatedAt =
    typeof input.clientUpdatedAt === 'string' && input.clientUpdatedAt.trim()
      ? input.clientUpdatedAt.trim()
      : nowIso;
  const cleanCid =
    typeof input.clientSideId === 'string' && input.clientSideId.trim()
      ? input.clientSideId.trim()
      : null;

  const id = existing?.id || cleanCid || generateUuid();
  const clientSideId = cleanCid ?? existing?.client_side_id ?? id;
  const syncStatus: MuscleThresholdSyncStatus =
    input.syncStatus ?? 'PENDING_SYNC';

  db.runSync(
    `INSERT INTO local_muscle_volume_thresholds (
      id, client_side_id, server_id, mesocycle_key, muscle_group,
      mev, mav_min, mav_max, mrv,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(mesocycle_key, muscle_group) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_muscle_volume_thresholds.client_side_id),
      mev = excluded.mev,
      mav_min = excluded.mav_min,
      mav_max = excluded.mav_max,
      mrv = excluded.mrv,
      sync_status = excluded.sync_status,
      client_updated_at = excluded.client_updated_at,
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      id,
      clientSideId,
      mesocycleKey,
      muscleGroup,
      mev,
      mavMin,
      mavMax,
      mrv,
      syncStatus,
      clientUpdatedAt,
      existing?.created_at ?? nowIso,
      nowIso,
    ],
  );

  const saved = db.getFirstSync<RawThresholdRow>(
    `SELECT * FROM local_muscle_volume_thresholds
     WHERE mesocycle_key = ? AND muscle_group = ?
     LIMIT 1`,
    [mesocycleKey, muscleGroup],
  );
  return mapThresholdRow(saved!);
}

export function deleteMuscleVolumeThreshold(
  muscleGroup: AnatomicalMuscleGroup | string,
  mesocycleKey = '',
  db: SQLiteExecutor = getDatabase(),
): LocalMuscleVolumeThresholdRecord | null {
  const parsedGroup = requireMuscleGroup(muscleGroup);
  const cleanKey = normalizeMesocycleKey(mesocycleKey);

  const existing = db.getFirstSync<RawThresholdRow>(
    `SELECT * FROM local_muscle_volume_thresholds
     WHERE mesocycle_key = ? AND muscle_group = ? AND deleted_at IS NULL
     LIMIT 1`,
    [cleanKey, parsedGroup],
  );
  if (!existing) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const nextSyncStatus: MuscleThresholdSyncStatus = existing.server_id
    ? 'PENDING_SYNC'
    : 'LOCAL_ONLY';

  db.runSync(
    `UPDATE local_muscle_volume_thresholds
     SET deleted_at = ?,
         updated_at = ?,
         client_updated_at = ?,
         sync_status = ?
     WHERE id = ?`,
    [nowIso, nowIso, nowIso, nextSyncStatus, existing.id],
  );

  const updated = db.getFirstSync<RawThresholdRow>(
    `SELECT * FROM local_muscle_volume_thresholds WHERE id = ? LIMIT 1`,
    [existing.id],
  );
  return updated ? mapThresholdRow(updated) : null;
}

export function listUnsyncedMuscleThresholds(
  db: SQLiteExecutor = getDatabase(),
): LocalMuscleVolumeThresholdRecord[] {
  const rows = db.getAllSync<RawThresholdRow>(
    `SELECT * FROM local_muscle_volume_thresholds
     WHERE sync_status IN ('LOCAL_ONLY', 'PENDING', 'PENDING_SYNC')
     ORDER BY updated_at ASC, created_at ASC`,
  );
  return rows.map(mapThresholdRow);
}

export function markMuscleThresholdSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const cleanRef = idOrClientSideId.trim();
  if (!cleanRef) return;
  const nowIso = new Date().toISOString();
  db.runSync(
    `UPDATE local_muscle_volume_thresholds
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ? OR (server_id IS NOT NULL AND server_id = ?)`,
    [serverId ?? null, nowIso, cleanRef, cleanRef, cleanRef],
  );
}

function toNullableFinite(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export function upsertMuscleThresholdFromServer(
  serverRow: Record<string, unknown>,
  db: SQLiteExecutor = getDatabase(),
): LocalMuscleVolumeThresholdRecord | null {
  if (!serverRow || typeof serverRow !== 'object') return null;

  const serverId =
    typeof serverRow.id === 'string' && serverRow.id.trim()
      ? serverRow.id.trim()
      : null;
  const cid =
    typeof serverRow.clientSideId === 'string' && serverRow.clientSideId.trim()
      ? serverRow.clientSideId.trim()
      : null;
  const muscleGroup = parseAnatomicalMuscleGroup(serverRow.muscleGroup);
  if (!muscleGroup || (!serverId && !cid)) {
    return null;
  }

  const mesocycleKey = normalizeMesocycleKey(
    typeof serverRow.mesocycleKey === 'string' ? serverRow.mesocycleKey : '',
  );

  const existing = db.getFirstSync<RawThresholdRow>(
    `SELECT * FROM local_muscle_volume_thresholds
     WHERE (server_id IS NOT NULL AND server_id = ?)
        OR (client_side_id IS NOT NULL AND client_side_id = ?)
        OR (mesocycle_key = ? AND muscle_group = ?)
        OR id = ?
     LIMIT 1`,
    [serverId, cid, mesocycleKey, muscleGroup, cid ?? serverId ?? ''],
  );

  const incomingTs =
    (typeof serverRow.clientUpdatedAt === 'string' &&
      serverRow.clientUpdatedAt.trim()) ||
    (typeof serverRow.updatedAt === 'string' && serverRow.updatedAt.trim()) ||
    null;

  if (
    existing &&
    (existing.sync_status === 'PENDING' ||
      existing.sync_status === 'PENDING_SYNC' ||
      (existing.sync_status === 'LOCAL_ONLY' &&
        Boolean(existing.client_updated_at)))
  ) {
    if (!incomingTs) {
      return existing.deleted_at ? null : mapThresholdRow(existing);
    }
    const localMs = existing.client_updated_at
      ? new Date(existing.client_updated_at).getTime()
      : NaN;
    const incomingMs = new Date(incomingTs).getTime();
    if (
      Number.isFinite(localMs) &&
      Number.isFinite(incomingMs) &&
      localMs > incomingMs
    ) {
      return existing.deleted_at ? null : mapThresholdRow(existing);
    }
  }

  const deletedAt =
    typeof serverRow.deletedAt === 'string' && serverRow.deletedAt.trim()
      ? serverRow.deletedAt.trim()
      : null;

  if (deletedAt) {
    if (existing) {
      db.runSync(
        `UPDATE local_muscle_volume_thresholds
         SET deleted_at = ?,
             sync_status = 'SYNCED',
             server_id = COALESCE(?, server_id),
             updated_at = ?
         WHERE id = ?`,
        [deletedAt, serverId, deletedAt, existing.id],
      );
    }
    return null;
  }

  const nowIso = new Date().toISOString();
  const targetId = existing?.id || cid || serverId || generateUuid();

  db.runSync(
    `INSERT INTO local_muscle_volume_thresholds (
      id, client_side_id, server_id, mesocycle_key, muscle_group,
      mev, mav_min, mav_max, mrv,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(mesocycle_key, muscle_group) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_muscle_volume_thresholds.client_side_id),
      server_id = COALESCE(excluded.server_id, local_muscle_volume_thresholds.server_id),
      mev = excluded.mev,
      mav_min = excluded.mav_min,
      mav_max = excluded.mav_max,
      mrv = excluded.mrv,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_muscle_volume_thresholds.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      mesocycleKey,
      muscleGroup,
      toNullableFinite(serverRow.mev),
      toNullableFinite(serverRow.mavMin),
      toNullableFinite(serverRow.mavMax),
      toNullableFinite(serverRow.mrv),
      incomingTs ?? existing?.client_updated_at ?? null,
      typeof serverRow.createdAt === 'string'
        ? serverRow.createdAt
        : (existing?.created_at ?? nowIso),
      incomingTs ?? nowIso,
    ],
  );

  const saved = db.getFirstSync<RawThresholdRow>(
    `SELECT * FROM local_muscle_volume_thresholds
     WHERE mesocycle_key = ? AND muscle_group = ?
     LIMIT 1`,
    [mesocycleKey, muscleGroup],
  );
  return saved ? mapThresholdRow(saved) : null;
}

function addDaysUtc(dateYmd: string, deltaDays: number): string {
  const date = new Date(`${dateYmd}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
}

function parseBoundaryMs(raw: string, bound: 'start' | 'end'): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = bound === 'start' ? 'T00:00:00.000Z' : 'T23:59:59.999Z';
    const ms = Date.parse(`${trimmed}${suffix}`);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

function parseLogDateMs(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T12:00:00.000Z`);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

function parseStoredSecondaryJson(
  rawJson: string | null | undefined,
): string[] | undefined {
  if (!rawJson || typeof rawJson !== 'string') {
    return undefined;
  }
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return undefined;
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return undefined;
  }
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

interface RawCompletedLogRow {
  id: string;
  date: string;
  finished_at: string;
}

interface RawJoinedLogExerciseRow {
  log_exercise_id: string;
  workout_log_id: string;
  exercise_id: string | null;
  exercise_name_snapshot: string;
  is_skipped: number;
  ex_category: string | null;
  ex_primary_muscle_group: string | null;
  ex_secondary_muscle_groups_json: string | null;
  ex_is_unilateral: number | null;
}

interface RawHeatmapSetRow {
  workout_log_exercise_id: string;
  set_type: string | null;
  reps_completed: number | null;
  weight_kg: number | null;
}

export function getLocalMuscleVolumeHeatmap(
  options?: GetLocalMuscleVolumeHeatmapOptions,
  db: SQLiteExecutor = getDatabase(),
): MuscleVolumeHeatmapResult {
  const weeks =
    typeof options?.weeks === 'number' &&
    Number.isFinite(options.weeks) &&
    options.weeks > 0
      ? options.weeks
      : 1;
  const cleanMesocycleKey = normalizeMesocycleKey(options?.mesocycleKey);

  const todayYmd = new Date().toISOString().slice(0, 10);
  const defaultFromIso = `${addDaysUtc(todayYmd, -(Math.max(1, Math.round(weeks * 7)) - 1))}T00:00:00.000Z`;
  const defaultToIso = `${todayYmd}T23:59:59.999Z`;

  const fromMs =
    typeof options?.fromIso === 'string' && options.fromIso.trim()
      ? parseBoundaryMs(options.fromIso, 'start')
      : options?.toIso
        ? null
        : parseBoundaryMs(defaultFromIso, 'start');
  const toMs =
    typeof options?.toIso === 'string' && options.toIso.trim()
      ? parseBoundaryMs(options.toIso, 'end')
      : options?.fromIso
        ? null
        : parseBoundaryMs(defaultToIso, 'end');

  const completedLogRows = db.getAllSync<RawCompletedLogRow>(
    `SELECT id, date, finished_at
     FROM local_workout_logs
     WHERE deleted_at IS NULL
       AND finished_at IS NOT NULL
     ORDER BY date ASC, created_at ASC`,
  );

  const matchingLogIds: string[] = [];
  for (const log of completedLogRows) {
    const logMs = parseLogDateMs(log.date) ?? parseLogDateMs(log.finished_at);
    if (logMs === null) continue;
    if (fromMs !== null && logMs < fromMs) continue;
    if (toMs !== null && logMs > toMs) continue;
    matchingLogIds.push(log.id);
  }

  const exercisesByLogId = new Map<string, RawJoinedLogExerciseRow[]>();
  const allLogExerciseIds: string[] = [];

  for (const logIdChunk of chunkArray(matchingLogIds, 400)) {
    const placeholders = logIdChunk.map(() => '?').join(', ');
    const rows = db.getAllSync<RawJoinedLogExerciseRow>(
      `SELECT
         le.id AS log_exercise_id,
         le.workout_log_id AS workout_log_id,
         le.exercise_id AS exercise_id,
         le.exercise_name_snapshot AS exercise_name_snapshot,
         le.is_skipped AS is_skipped,
         e.category AS ex_category,
         e.primary_muscle_group AS ex_primary_muscle_group,
         e.secondary_muscle_groups_json AS ex_secondary_muscle_groups_json,
         e.is_unilateral AS ex_is_unilateral
       FROM local_workout_log_exercises le
       LEFT JOIN local_exercises e ON e.id = le.exercise_id
       WHERE le.workout_log_id IN (${placeholders})
       ORDER BY le.workout_log_id ASC, COALESCE(le.order_index, 1) ASC, le.id ASC`,
      logIdChunk,
    );

    for (const row of rows) {
      allLogExerciseIds.push(row.log_exercise_id);
      const list = exercisesByLogId.get(row.workout_log_id);
      if (list) {
        list.push(row);
      } else {
        exercisesByLogId.set(row.workout_log_id, [row]);
      }
    }
  }

  const setsByLogExerciseId = new Map<string, RawHeatmapSetRow[]>();
  for (const exIdChunk of chunkArray(allLogExerciseIds, 400)) {
    const placeholders = exIdChunk.map(() => '?').join(', ');
    const setRows = db.getAllSync<RawHeatmapSetRow>(
      `SELECT
         workout_log_exercise_id,
         set_type,
         reps_completed,
         weight_kg
       FROM local_workout_log_sets
       WHERE workout_log_exercise_id IN (${placeholders})
       ORDER BY COALESCE(set_order, order_index) ASC, order_index ASC, id ASC`,
      exIdChunk,
    );

    for (const setRow of setRows) {
      const list = setsByLogExerciseId.get(setRow.workout_log_exercise_id);
      if (list) {
        list.push(setRow);
      } else {
        setsByLogExerciseId.set(setRow.workout_log_exercise_id, [setRow]);
      }
    }
  }

  const sessions: HeatmapSessionInput[] = matchingLogIds.map((logId) => {
    const exRows = exercisesByLogId.get(logId) ?? [];
    const exercises: HeatmapExerciseInput[] = exRows.map((ex) => {
      const rawSets = setsByLogExerciseId.get(ex.log_exercise_id) ?? [];
      return {
        exerciseId: ex.exercise_id,
        exerciseName: ex.exercise_name_snapshot,
        category: ex.ex_category,
        primaryMuscleGroup: ex.ex_primary_muscle_group,
        secondaryMuscleGroups: parseStoredSecondaryJson(
          ex.ex_secondary_muscle_groups_json,
        ),
        isUnilateral:
          ex.ex_is_unilateral !== null && ex.ex_is_unilateral !== undefined
            ? Boolean(ex.ex_is_unilateral)
            : null,
        isSkipped: Boolean(ex.is_skipped),
        sets: rawSets.map((s) => ({
          setType: s.set_type,
          repsCompleted: s.reps_completed,
          weightKg: s.weight_kg,
          isCompleted: true,
        })),
      };
    });
    return {
      logId,
      exercises,
    };
  });

  const thresholdRows = listMuscleVolumeThresholds(cleanMesocycleKey, db);
  const userThresholds: Partial<
    Record<AnatomicalMuscleGroup, MuscleVolumeThresholdOverride | null>
  > = {};
  const mesocycleThresholds: Partial<
    Record<AnatomicalMuscleGroup, MuscleVolumeThresholdOverride | null>
  > = {};

  for (const row of thresholdRows) {
    if (row.mesocycleKey === '') {
      userThresholds[row.muscleGroup] = toOverride(row);
    } else if (cleanMesocycleKey !== '' && row.mesocycleKey === cleanMesocycleKey) {
      mesocycleThresholds[row.muscleGroup] = toOverride(row);
    }
  }

  return calculateMuscleVolumeHeatmap({
    sessions,
    secondaryWeight: options?.secondaryWeight,
    userThresholds,
    mesocycleThresholds:
      cleanMesocycleKey !== '' ? mesocycleThresholds : undefined,
    weeksDivisor: weeks,
  });
}
