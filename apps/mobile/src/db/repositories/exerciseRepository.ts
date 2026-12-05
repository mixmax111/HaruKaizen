import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { sanitizeFtsQuery } from '../fts';

export interface LocalExerciseRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  name: string;
  category: string;
  equipment: string | null;
  defaultMetValue: number;
  isVerified: boolean;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

interface RawExerciseRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  name: string;
  category: string;
  equipment: string | null;
  default_met_value: number;
  is_verified: number;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapExerciseRow(row: RawExerciseRow): LocalExerciseRecord {
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    name: row.name,
    category: row.category,
    equipment: row.equipment,
    defaultMetValue: row.default_met_value,
    isVerified: Boolean(row.is_verified),
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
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
): LocalExerciseRecord[] {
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
