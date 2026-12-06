import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';

export interface LocalMeasurementRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  weightKg: number;
  bodyFatPercentage: number | null;
  chestCm: number | null;
  armsCm: number | null;
  waistCm: number | null;
  legsCm: number | null;
  recordedAt: string;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

interface RawMeasurementRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  weight_kg: number;
  body_fat_percentage: number | null;
  chest_cm: number | null;
  arms_cm: number | null;
  waist_cm: number | null;
  legs_cm: number | null;
  recorded_at: string;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapMeasurementRow(row: RawMeasurementRow): LocalMeasurementRecord {
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    weightKg: row.weight_kg,
    bodyFatPercentage: row.body_fat_percentage,
    chestCm: row.chest_cm,
    armsCm: row.arms_cm,
    waistCm: row.waist_cm,
    legsCm: row.legs_cm,
    recordedAt: row.recorded_at,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function toNullablePositive(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = typeof val === 'number' ? val : Number(String(val).trim().replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

export function listMeasurements(
  limit = 200,
  db: SQLiteExecutor = getDatabase(),
): LocalMeasurementRecord[] {
  const rows = db.getAllSync<RawMeasurementRow>(
    `SELECT * FROM local_measurements
     WHERE deleted_at IS NULL
     ORDER BY recorded_at DESC, created_at DESC
     LIMIT ?`,
    [limit],
  );
  return rows.map(mapMeasurementRow);
}

export function getLatestMeasurement(
  beforeIso?: string,
  db: SQLiteExecutor = getDatabase(),
): LocalMeasurementRecord | null {
  const row = beforeIso
    ? db.getFirstSync<RawMeasurementRow>(
        `SELECT * FROM local_measurements
         WHERE deleted_at IS NULL AND recorded_at <= ?
         ORDER BY recorded_at DESC, created_at DESC
         LIMIT 1`,
        [beforeIso],
      )
    : db.getFirstSync<RawMeasurementRow>(
        `SELECT * FROM local_measurements
         WHERE deleted_at IS NULL
         ORDER BY recorded_at DESC, created_at DESC
         LIMIT 1`,
      );
  return row ? mapMeasurementRow(row) : null;
}

export function getAverageWeightLastDays(
  days = 30,
  db: SQLiteExecutor = getDatabase(),
): { averageKg: number | null; count: number } {
  const cutoffIso = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const row = db.getFirstSync<{ avg_weight: number | null; cnt: number }>(
    `SELECT AVG(weight_kg) AS avg_weight, COUNT(*) AS cnt
     FROM local_measurements
     WHERE deleted_at IS NULL AND recorded_at >= ?`,
    [cutoffIso],
  );
  const count = Number(row?.cnt ?? 0);
  const avg = row?.avg_weight;
  return {
    averageKg:
      count > 0 && typeof avg === 'number' && Number.isFinite(avg)
        ? Math.round(avg * 10) / 10
        : null,
    count,
  };
}

export interface AddMeasurementInput {
  id?: string;
  clientSideId?: string | null;
  serverId?: string | null;
  weightKg: number;
  bodyFatPercentage?: number | null;
  chestCm?: number | null;
  armsCm?: number | null;
  waistCm?: number | null;
  legsCm?: number | null;
  recordedAt?: string;
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED' | 'PHOTO_LINKED';
  clientUpdatedAt?: string | null;
}

export function addMeasurement(
  input: AddMeasurementInput,
  db: SQLiteExecutor = getDatabase(),
): LocalMeasurementRecord {
  const weightKg = Number(input.weightKg);
  if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 500) {
    throw new Error('Peso corporeo non valido (atteso numero positivo fino a 500 kg).');
  }

  const now = new Date().toISOString();
  const normalizedCid =
    typeof input.clientSideId === 'string' && input.clientSideId.trim()
      ? input.clientSideId.trim()
      : null;
  const id = input.id || normalizedCid || generateUuid();
  const clientSideId = normalizedCid ?? id;
  const recordedAt =
    typeof input.recordedAt === 'string' && input.recordedAt.trim()
      ? input.recordedAt.trim()
      : now;
  const syncStatus = input.syncStatus ?? 'LOCAL_ONLY';
  const clientUpdatedAt = input.clientUpdatedAt ?? now;

  db.runSync(
    `INSERT INTO local_measurements (
      id, client_side_id, server_id, weight_kg, body_fat_percentage,
      chest_cm, arms_cm, waist_cm, legs_cm, recorded_at,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_measurements.client_side_id),
      server_id = COALESCE(excluded.server_id, local_measurements.server_id),
      weight_kg = excluded.weight_kg,
      body_fat_percentage = excluded.body_fat_percentage,
      chest_cm = excluded.chest_cm,
      arms_cm = excluded.arms_cm,
      waist_cm = excluded.waist_cm,
      legs_cm = excluded.legs_cm,
      recorded_at = excluded.recorded_at,
      sync_status = excluded.sync_status,
      client_updated_at = excluded.client_updated_at,
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      id,
      clientSideId,
      input.serverId ?? null,
      Math.round(weightKg * 100) / 100,
      toNullablePositive(input.bodyFatPercentage),
      toNullablePositive(input.chestCm),
      toNullablePositive(input.armsCm),
      toNullablePositive(input.waistCm),
      toNullablePositive(input.legsCm),
      recordedAt,
      syncStatus,
      clientUpdatedAt,
      now,
      now,
    ],
  );

  const row = db.getFirstSync<RawMeasurementRow>(
    `SELECT * FROM local_measurements WHERE id = ?`,
    [id],
  );
  return mapMeasurementRow(row!);
}

export function softDeleteMeasurement(
  id: string,
  deletedAt = new Date().toISOString(),
  db: SQLiteExecutor = getDatabase(),
): LocalMeasurementRecord | null {
  const existing = db.getFirstSync<RawMeasurementRow>(
    `SELECT * FROM local_measurements WHERE id = ? OR client_side_id = ? LIMIT 1`,
    [id, id],
  );
  if (!existing) return null;

  const nextSyncStatus = existing.server_id ? 'PENDING' : 'LOCAL_ONLY';
  db.runSync(
    `UPDATE local_measurements
     SET deleted_at = ?,
         updated_at = ?,
         client_updated_at = ?,
         sync_status = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, deletedAt, nextSyncStatus, existing.id],
  );

  const updated = db.getFirstSync<RawMeasurementRow>(
    `SELECT * FROM local_measurements WHERE id = ?`,
    [existing.id],
  );
  return updated ? mapMeasurementRow(updated) : null;
}

export function listUnsyncedMeasurements(
  db: SQLiteExecutor = getDatabase(),
): LocalMeasurementRecord[] {
  const rows = db.getAllSync<RawMeasurementRow>(
    `SELECT * FROM local_measurements
     WHERE sync_status IN ('LOCAL_ONLY', 'PENDING')
     ORDER BY recorded_at ASC, created_at ASC`,
  );
  return rows.map(mapMeasurementRow);
}

export function markMeasurementSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_measurements
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId],
  );
}

export function upsertMeasurementFromServer(
  serverRow: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalMeasurementRecord | null {
  const serverId = typeof serverRow.id === 'string' && serverRow.id.trim() ? serverRow.id.trim() : null;
  const cid =
    typeof serverRow.clientSideId === 'string' && serverRow.clientSideId.trim()
      ? serverRow.clientSideId.trim()
      : null;
  if (!serverId && !cid) return null;

  const existing = db.getFirstSync<RawMeasurementRow>(
    `SELECT * FROM local_measurements
     WHERE id = COALESCE(?, '') OR server_id = COALESCE(?, '') OR (client_side_id IS NOT NULL AND client_side_id = ?)
     LIMIT 1`,
    [serverId, serverId, cid],
  );

  const deletedAt =
    typeof serverRow.deletedAt === 'string' && serverRow.deletedAt.trim()
      ? serverRow.deletedAt.trim()
      : null;

  if (deletedAt) {
    if (existing) {
      db.runSync(
        `UPDATE local_measurements
         SET deleted_at = ?, sync_status = 'SYNCED', server_id = COALESCE(?, server_id), updated_at = ?
         WHERE id = ?`,
        [deletedAt, serverId, deletedAt, existing.id],
      );
    }
    return null;
  }

  const weightKg = toNullablePositive(serverRow.weightKg);
  if (weightKg === null) return null;

  const now = new Date().toISOString();
  const recordedAt =
    typeof serverRow.recordedAt === 'string' && serverRow.recordedAt.trim()
      ? serverRow.recordedAt.trim()
      : now;

  // Replace matching PHOTO_LINKED local measurement if it has the same weight & close timestamp
  if (!existing) {
    const photoLinked = db.getFirstSync<RawMeasurementRow>(
      `SELECT * FROM local_measurements
       WHERE sync_status = 'PHOTO_LINKED' AND deleted_at IS NULL AND ABS(weight_kg - ?) < 0.01
       ORDER BY created_at DESC LIMIT 1`,
      [weightKg],
    );
    if (photoLinked) {
      const targetTime = new Date(recordedAt).getTime();
      const localTime = new Date(photoLinked.recorded_at).getTime();
      if (Number.isFinite(targetTime) && Number.isFinite(localTime) && Math.abs(targetTime - localTime) < 120_000) {
        db.runSync(`DELETE FROM local_measurements WHERE id = ?`, [photoLinked.id]);
      }
    }
  }

  const targetId = existing?.id || serverId || cid!;
  db.runSync(
    `INSERT INTO local_measurements (
      id, client_side_id, server_id, weight_kg, body_fat_percentage,
      chest_cm, arms_cm, waist_cm, legs_cm, recorded_at,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_measurements.client_side_id),
      server_id = COALESCE(excluded.server_id, local_measurements.server_id),
      weight_kg = excluded.weight_kg,
      body_fat_percentage = excluded.body_fat_percentage,
      chest_cm = excluded.chest_cm,
      arms_cm = excluded.arms_cm,
      waist_cm = excluded.waist_cm,
      legs_cm = excluded.legs_cm,
      recorded_at = excluded.recorded_at,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_measurements.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      weightKg,
      toNullablePositive(serverRow.bodyFatPercentage),
      toNullablePositive(serverRow.chestCm),
      toNullablePositive(serverRow.armsCm),
      toNullablePositive(serverRow.waistCm),
      toNullablePositive(serverRow.legsCm),
      recordedAt,
      typeof serverRow.clientUpdatedAt === 'string' ? serverRow.clientUpdatedAt : null,
      typeof serverRow.createdAt === 'string' ? serverRow.createdAt : now,
      typeof serverRow.updatedAt === 'string' ? serverRow.updatedAt : now,
    ],
  );

  const row = db.getFirstSync<RawMeasurementRow>(
    `SELECT * FROM local_measurements WHERE id = ?`,
    [targetId],
  );
  return row ? mapMeasurementRow(row) : null;
}
