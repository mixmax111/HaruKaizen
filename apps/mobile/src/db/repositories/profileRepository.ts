import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';

export interface LocalProfileRecord {
  id: string;
  serverUserId: string | null;
  email: string | null;
  role: string;
  dietTrackingMode: boolean;
  lifestyleMultiplier: number;
  heightCm: number | null;
  birthDate: string | null;
  sex: 'M' | 'F' | null;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

interface RawProfileRow {
  id: string;
  server_user_id: string | null;
  email: string | null;
  role: string;
  diet_tracking_mode: number;
  lifestyle_multiplier: number;
  height_cm: number | null;
  birth_date: string | null;
  sex: string | null;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapProfileRow(row: RawProfileRow): LocalProfileRecord {
  const normalizedSex = row.sex === 'M' || row.sex === 'F' ? row.sex : null;
  return {
    id: row.id,
    serverUserId: row.server_user_id,
    email: row.email,
    role: row.role || 'USER',
    dietTrackingMode: Boolean(row.diet_tracking_mode),
    lifestyleMultiplier: Number.isFinite(row.lifestyle_multiplier) ? row.lifestyle_multiplier : 1.2,
    heightCm: row.height_cm,
    birthDate: row.birth_date,
    sex: normalizedSex,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function getActiveProfileRow(db: SQLiteExecutor): RawProfileRow | null {
  return db.getFirstSync<RawProfileRow>(
    `SELECT * FROM local_profile
     WHERE deleted_at IS NULL
     ORDER BY CASE WHEN id = 'local-profile' THEN 0 ELSE 1 END, updated_at DESC
     LIMIT 1`,
  );
}

export function ensureDefaultProfileRow(db: SQLiteExecutor = getDatabase()): RawProfileRow {
  const existing = getActiveProfileRow(db);
  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  db.runSync(
    `INSERT OR IGNORE INTO local_profile (
      id, role, diet_tracking_mode, lifestyle_multiplier,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES ('local-profile', 'USER', 0, 1.2, 'LOCAL_ONLY', NULL, ?, ?, NULL)`,
    [now, now],
  );

  const created = getActiveProfileRow(db);
  if (!created) {
    throw new Error('Impossibile inizializzare local_profile');
  }
  return created;
}

export function getProfile(db: SQLiteExecutor = getDatabase()): LocalProfileRecord {
  const row = getActiveProfileRow(db);
  if (!row) {
    return mapProfileRow(ensureDefaultProfileRow(db));
  }
  return mapProfileRow(row);
}

export interface UpsertLocalProfileInput {
  serverUserId?: string | null;
  email?: string | null;
  role?: string;
  dietTrackingMode?: boolean;
  lifestyleMultiplier?: number;
  heightCm?: number | null;
  birthDate?: string | null;
  sex?: 'M' | 'F' | null;
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
  clientUpdatedAt?: string | null;
}

export function upsertLocalProfile(
  input: UpsertLocalProfileInput,
  db: SQLiteExecutor = getDatabase(),
): LocalProfileRecord {
  const existing = ensureDefaultProfileRow(db);
  const now = new Date().toISOString();
  const clientUpdatedAt = input.clientUpdatedAt !== undefined ? input.clientUpdatedAt : now;
  const syncStatus = input.syncStatus ?? 'LOCAL_ONLY';

  const normalizedHeight =
    input.heightCm !== undefined
      ? typeof input.heightCm === 'number' && Number.isFinite(input.heightCm) && input.heightCm > 0
        ? input.heightCm
        : null
      : existing.height_cm;

  const normalizedBirthDate =
    input.birthDate !== undefined
      ? typeof input.birthDate === 'string' && input.birthDate.trim()
        ? input.birthDate.trim()
        : null
      : existing.birth_date;

  const normalizedSex =
    input.sex !== undefined
      ? input.sex === 'M' || input.sex === 'F'
        ? input.sex
        : null
      : existing.sex;

  const normalizedLifestyle =
    typeof input.lifestyleMultiplier === 'number' &&
    Number.isFinite(input.lifestyleMultiplier) &&
    input.lifestyleMultiplier >= 1.0
      ? input.lifestyleMultiplier
      : existing.lifestyle_multiplier;

  db.runSync(
    `UPDATE local_profile
     SET server_user_id = CASE WHEN ? THEN ? ELSE server_user_id END,
         email = CASE WHEN ? THEN ? ELSE email END,
         role = COALESCE(?, role),
         diet_tracking_mode = CASE WHEN ? THEN ? ELSE diet_tracking_mode END,
         lifestyle_multiplier = ?,
         height_cm = ?,
         birth_date = ?,
         sex = ?,
         sync_status = ?,
         client_updated_at = COALESCE(?, client_updated_at),
         updated_at = ?
     WHERE id = ?`,
    [
      input.serverUserId !== undefined ? 1 : 0,
      input.serverUserId ?? null,
      input.email !== undefined ? 1 : 0,
      input.email ?? null,
      typeof input.role === 'string' ? input.role : null,
      typeof input.dietTrackingMode === 'boolean' ? 1 : 0,
      input.dietTrackingMode ? 1 : 0,
      normalizedLifestyle,
      normalizedHeight,
      normalizedBirthDate,
      normalizedSex,
      syncStatus,
      clientUpdatedAt,
      now,
      existing.id,
    ],
  );

  return getProfile(db);
}

export function markProfileSynced(
  serverUserId?: string | null,
  clientUpdatedAt?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const existing = getActiveProfileRow(db);
  if (!existing) return;
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_profile
     SET server_user_id = COALESCE(?, server_user_id),
         sync_status = 'SYNCED',
         client_updated_at = COALESCE(?, client_updated_at),
         updated_at = ?
     WHERE id = ?`,
    [serverUserId ?? null, clientUpdatedAt ?? null, now, existing.id],
  );
}

export function buildProfileSyncPayload(profile: LocalProfileRecord): Record<string, any> | null {
  const hasModification =
    profile.syncStatus === 'PENDING' ||
    (profile.syncStatus === 'LOCAL_ONLY' &&
      (Boolean(profile.clientUpdatedAt) ||
        profile.heightCm !== null ||
        profile.birthDate !== null ||
        profile.sex !== null ||
        profile.lifestyleMultiplier !== 1.2));
  if (!hasModification) {
    return null;
  }

  const payload: Record<string, any> = {
    lifestyleMultiplier: profile.lifestyleMultiplier,
    clientUpdatedAt: profile.clientUpdatedAt || profile.updatedAt,
  };
  if (profile.heightCm !== null) payload.heightCm = profile.heightCm;
  if (profile.birthDate !== null) payload.birthDate = profile.birthDate;
  if (profile.sex !== null) payload.sex = profile.sex;

  return payload;
}

function normalizeValidTimestamp(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = new Date(trimmed).getTime();
  return Number.isFinite(ms) ? trimmed : null;
}

export function upsertProfileFromServer(
  serverProfile: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalProfileRecord {
  const existing = ensureDefaultProfileRow(db);
  const incomingTs =
    normalizeValidTimestamp(serverProfile.clientUpdatedAt) ??
    normalizeValidTimestamp(serverProfile.updatedAt);

  const hasLocalModification =
    existing.sync_status === 'PENDING' ||
    (existing.sync_status === 'LOCAL_ONLY' && Boolean(existing.client_updated_at));
  if (hasLocalModification) {
    if (!incomingTs) {
      return mapProfileRow(existing);
    }
    const existingMs = existing.client_updated_at
      ? new Date(existing.client_updated_at).getTime()
      : NaN;
    const incomingMs = new Date(incomingTs).getTime();
    if (Number.isFinite(existingMs) && existingMs > incomingMs) {
      return mapProfileRow(existing);
    }
  }

  const now = new Date().toISOString();
  const serverUserId =
    typeof serverProfile.id === 'string' && serverProfile.id.trim()
      ? serverProfile.id.trim()
      : typeof serverProfile.serverUserId === 'string' && serverProfile.serverUserId.trim()
        ? serverProfile.serverUserId.trim()
        : existing.server_user_id;

  let normalizedBirthDate: string | null = existing.birth_date;
  if (serverProfile.birthDate !== undefined) {
    if (serverProfile.birthDate === null || serverProfile.birthDate === '') {
      normalizedBirthDate = null;
    } else {
      const parsed = new Date(serverProfile.birthDate);
      if (!Number.isNaN(parsed.getTime())) {
        normalizedBirthDate = parsed.toISOString().split('T')[0];
      }
    }
  }

  const heightVal =
    serverProfile.heightCm !== undefined
      ? typeof serverProfile.heightCm === 'number' && Number.isFinite(serverProfile.heightCm)
        ? serverProfile.heightCm
        : null
      : existing.height_cm;

  const lifestyleVal =
    typeof serverProfile.lifestyleMultiplier === 'number' &&
    Number.isFinite(serverProfile.lifestyleMultiplier)
      ? serverProfile.lifestyleMultiplier
      : existing.lifestyle_multiplier;

  const sexVal =
    serverProfile.sex === 'M' || serverProfile.sex === 'F'
      ? serverProfile.sex
      : serverProfile.sex === null
        ? null
        : existing.sex;

  db.runSync(
    `UPDATE local_profile
     SET server_user_id = COALESCE(?, server_user_id),
         email = COALESCE(?, email),
         role = COALESCE(?, role),
         diet_tracking_mode = CASE WHEN ? THEN ? ELSE diet_tracking_mode END,
         lifestyle_multiplier = ?,
         height_cm = ?,
         birth_date = ?,
         sex = ?,
         sync_status = 'SYNCED',
         client_updated_at = COALESCE(?, client_updated_at),
         updated_at = ?
     WHERE id = ?`,
    [
      serverUserId,
      typeof serverProfile.email === 'string' ? serverProfile.email : null,
      typeof serverProfile.role === 'string' ? serverProfile.role : null,
      typeof serverProfile.dietTrackingMode === 'boolean' ? 1 : 0,
      serverProfile.dietTrackingMode ? 1 : 0,
      lifestyleVal,
      heightVal,
      normalizedBirthDate,
      sexVal,
      incomingTs,
      now,
      existing.id,
    ],
  );

  return getProfile(db);
}
