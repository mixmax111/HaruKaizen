import {
  AnatomicalMuscleGroup,
  normalizeSecondaryMuscleGroups,
  parseAnatomicalMuscleGroup,
  resolveExerciseMuscles,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { sanitizeFtsQuery } from '../fts';
import { generateUuid } from '../../utils/uuid';

export interface LocalExerciseRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  name: string;
  category: string;
  equipment: string | null;
  defaultMetValue: number;
  primaryMuscleGroup: AnatomicalMuscleGroup | null;
  secondaryMuscleGroups: AnatomicalMuscleGroup[];
  isUnilateral: boolean;
  isVerified: boolean;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type LocalExercise = LocalExerciseRecord;

interface RawExerciseRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  name: string;
  category: string;
  equipment: string | null;
  default_met_value: number;
  primary_muscle_group: string | null;
  secondary_muscle_groups_json: string | null;
  is_unilateral: number | null;
  is_verified: number;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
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

function mapExerciseRow(row: RawExerciseRow): LocalExerciseRecord {
  const primaryMuscleGroup = parseAnatomicalMuscleGroup(row.primary_muscle_group);
  const secondaryMuscleGroups = parseSecondaryJson(
    row.secondary_muscle_groups_json,
    primaryMuscleGroup,
  );
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    name: row.name,
    category: row.category,
    equipment: row.equipment,
    defaultMetValue: row.default_met_value,
    primaryMuscleGroup,
    secondaryMuscleGroups,
    isUnilateral: Boolean(row.is_unilateral),
    isVerified: Boolean(row.is_verified),
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function getExerciseById(
  id: string,
  db: SQLiteExecutor = getDatabase(),
): LocalExerciseRecord | null {
  const cleanId = id.trim();
  if (!cleanId) return null;
  const row = db.getFirstSync<RawExerciseRow>(
    `SELECT * FROM local_exercises
     WHERE (id = ? OR client_side_id = ? OR server_id = ?)
       AND deleted_at IS NULL
     LIMIT 1`,
    [cleanId, cleanId, cleanId],
  );
  return row ? mapExerciseRow(row) : null;
}

export function searchExercises(
  query: string,
  category?: string,
  limit = 50,
  db: SQLiteExecutor = getDatabase(),
): LocalExerciseRecord[] {
  const ftsQuery = sanitizeFtsQuery(query);
  if (!ftsQuery) {
    return [];
  }

  const rows = category
    ? db.getAllSync<RawExerciseRow>(
        `SELECT e.*
         FROM exercises_fts fts
         JOIN local_exercises e ON e.rowid = fts.rowid
         WHERE exercises_fts MATCH ?
           AND e.deleted_at IS NULL
           AND e.category = ?
         ORDER BY bm25(exercises_fts), e.is_verified DESC, e.name ASC
         LIMIT ?`,
        [ftsQuery, category, limit],
      )
    : db.getAllSync<RawExerciseRow>(
        `SELECT e.*
         FROM exercises_fts fts
         JOIN local_exercises e ON e.rowid = fts.rowid
         WHERE exercises_fts MATCH ?
           AND e.deleted_at IS NULL
         ORDER BY bm25(exercises_fts), e.is_verified DESC, e.name ASC
         LIMIT ?`,
        [ftsQuery, limit],
      );

  return rows.map(mapExerciseRow);
}

export function listExercises(
  category?: string,
  db: SQLiteExecutor = getDatabase(),
  primaryMuscleGroup?: AnatomicalMuscleGroup | string,
): LocalExerciseRecord[] {
  const parsedMuscle = primaryMuscleGroup
    ? parseAnatomicalMuscleGroup(primaryMuscleGroup)
    : null;

  if (category && parsedMuscle) {
    const rows = db.getAllSync<RawExerciseRow>(
      `SELECT * FROM local_exercises
       WHERE deleted_at IS NULL AND category = ? AND primary_muscle_group = ?
       ORDER BY name ASC`,
      [category, parsedMuscle],
    );
    return rows.map(mapExerciseRow);
  }

  if (parsedMuscle) {
    const rows = db.getAllSync<RawExerciseRow>(
      `SELECT * FROM local_exercises
       WHERE deleted_at IS NULL AND primary_muscle_group = ?
       ORDER BY name ASC`,
      [parsedMuscle],
    );
    return rows.map(mapExerciseRow);
  }

  const rows = category
    ? db.getAllSync<RawExerciseRow>(
        `SELECT * FROM local_exercises
         WHERE deleted_at IS NULL AND category = ?
         ORDER BY name ASC`,
        [category],
      )
    : db.getAllSync<RawExerciseRow>(
        `SELECT * FROM local_exercises
         WHERE deleted_at IS NULL
         ORDER BY category ASC, name ASC`,
      );

  return rows.map(mapExerciseRow);
}

export interface CreateLocalExerciseInput {
  id?: string;
  clientSideId?: string | null;
  serverId?: string | null;
  name: string;
  category: string;
  equipment?: string | null;
  defaultMetValue?: number;
  primaryMuscleGroup?: AnatomicalMuscleGroup | string | null;
  secondaryMuscleGroups?: readonly (AnatomicalMuscleGroup | string)[] | null;
  isUnilateral?: boolean;
  isVerified?: boolean;
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
}

export function createExercise(
  input: CreateLocalExerciseInput,
  db: SQLiteExecutor = getDatabase(),
): LocalExerciseRecord {
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('Exercise name is required.');
  }
  const cleanCategory = input.category.trim().toUpperCase();
  if (!cleanCategory) {
    throw new Error('Exercise category is required.');
  }

  const now = new Date().toISOString();
  const cleanCid =
    typeof input.clientSideId === 'string' && input.clientSideId.trim()
      ? input.clientSideId.trim()
      : null;
  const id = input.id?.trim() || cleanCid || generateUuid();
  const clientSideId = cleanCid ?? id;
  const equipment =
    typeof input.equipment === 'string' && input.equipment.trim()
      ? input.equipment.trim()
      : null;
  const defaultMetValue =
    typeof input.defaultMetValue === 'number' && Number.isFinite(input.defaultMetValue)
      ? input.defaultMetValue
      : 5.5;

  const resolved = resolveExerciseMuscles({
    id,
    name: cleanName,
    category: cleanCategory,
    primaryMuscleGroup: input.primaryMuscleGroup,
    secondaryMuscleGroups: input.secondaryMuscleGroups,
    isUnilateral: input.isUnilateral,
  });

  const secondaryJson = JSON.stringify(resolved.secondaryMuscleGroups);
  const isUnilateral = resolved.isUnilateral ? 1 : 0;
  const isVerified = input.isVerified ? 1 : 0;
  const syncStatus = input.syncStatus ?? 'LOCAL_ONLY';

  db.runSync(
    `INSERT INTO local_exercises (
      id, client_side_id, server_id, name, category, equipment,
      default_met_value, primary_muscle_group, secondary_muscle_groups_json, is_unilateral,
      is_verified, sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    [
      id,
      clientSideId,
      input.serverId ?? null,
      cleanName,
      cleanCategory,
      equipment,
      defaultMetValue,
      resolved.primaryMuscleGroup,
      secondaryJson,
      isUnilateral,
      isVerified,
      syncStatus,
      now,
      now,
      now,
    ],
  );

  const saved = db.getFirstSync<RawExerciseRow>(
    `SELECT * FROM local_exercises WHERE id = ? LIMIT 1`,
    [id],
  );
  return mapExerciseRow(saved!);
}

export interface UpdateLocalExerciseInput {
  name?: string;
  category?: string;
  equipment?: string | null;
  defaultMetValue?: number;
  primaryMuscleGroup?: AnatomicalMuscleGroup | string | null;
  secondaryMuscleGroups?: readonly (AnatomicalMuscleGroup | string)[] | null;
  isUnilateral?: boolean;
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
}

export function updateExercise(
  id: string,
  input: UpdateLocalExerciseInput,
  db: SQLiteExecutor = getDatabase(),
): LocalExerciseRecord | null {
  const cleanId = id.trim();
  if (!cleanId) return null;

  const existing = db.getFirstSync<RawExerciseRow>(
    `SELECT * FROM local_exercises
     WHERE (id = ? OR client_side_id = ? OR server_id = ?)
       AND deleted_at IS NULL
     LIMIT 1`,
    [cleanId, cleanId, cleanId],
  );
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextName =
    typeof input.name === 'string' && input.name.trim()
      ? input.name.trim()
      : existing.name;
  const nextCategory =
    typeof input.category === 'string' && input.category.trim()
      ? input.category.trim().toUpperCase()
      : existing.category;
  const nextEquipment =
    input.equipment !== undefined
      ? typeof input.equipment === 'string' && input.equipment.trim()
        ? input.equipment.trim()
        : null
      : existing.equipment;
  const nextMet =
    typeof input.defaultMetValue === 'number' && Number.isFinite(input.defaultMetValue)
      ? input.defaultMetValue
      : existing.default_met_value;

  const existingMapped = mapExerciseRow(existing);
  const nextPrimary =
    input.primaryMuscleGroup !== undefined
      ? input.primaryMuscleGroup === null
        ? null
        : parseAnatomicalMuscleGroup(input.primaryMuscleGroup)
      : existingMapped.primaryMuscleGroup;
  const rawSecondaries =
    input.secondaryMuscleGroups !== undefined
      ? input.secondaryMuscleGroups ?? []
      : existingMapped.secondaryMuscleGroups;
  const nextSecondaries = normalizeSecondaryMuscleGroups(nextPrimary, rawSecondaries);
  const nextIsUnilateral =
    typeof input.isUnilateral === 'boolean'
      ? input.isUnilateral
      : existingMapped.isUnilateral;

  const nextSyncStatus =
    input.syncStatus ??
    (existing.server_id ? 'PENDING' : existing.sync_status || 'LOCAL_ONLY');

  db.runSync(
    `UPDATE local_exercises
     SET name = ?,
         category = ?,
         equipment = ?,
         default_met_value = ?,
         primary_muscle_group = ?,
         secondary_muscle_groups_json = ?,
         is_unilateral = ?,
         sync_status = ?,
         client_updated_at = ?,
         updated_at = ?
     WHERE id = ?`,
    [
      nextName,
      nextCategory,
      nextEquipment,
      nextMet,
      nextPrimary,
      JSON.stringify(nextSecondaries),
      nextIsUnilateral ? 1 : 0,
      nextSyncStatus,
      now,
      now,
      existing.id,
    ],
  );

  const saved = db.getFirstSync<RawExerciseRow>(
    `SELECT * FROM local_exercises WHERE id = ? LIMIT 1`,
    [existing.id],
  );
  return saved ? mapExerciseRow(saved) : null;
}

export function softDeleteExercise(
  id: string,
  db: SQLiteExecutor = getDatabase(),
): LocalExerciseRecord | null {
  const cleanId = id.trim();
  if (!cleanId) return null;

  const existing = db.getFirstSync<RawExerciseRow>(
    `SELECT * FROM local_exercises
     WHERE (id = ? OR client_side_id = ? OR server_id = ?)
       AND deleted_at IS NULL
     LIMIT 1`,
    [cleanId, cleanId, cleanId],
  );
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextSyncStatus = existing.server_id ? 'PENDING' : 'LOCAL_ONLY';

  db.runSync(
    `UPDATE local_exercises
     SET deleted_at = ?,
         sync_status = ?,
         client_updated_at = ?,
         updated_at = ?
     WHERE id = ?`,
    [now, nextSyncStatus, now, now, existing.id],
  );

  const updated = db.getFirstSync<RawExerciseRow>(
    `SELECT * FROM local_exercises WHERE id = ? LIMIT 1`,
    [existing.id],
  );
  return updated ? mapExerciseRow(updated) : null;
}
