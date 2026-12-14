import {
  HYDRATION_LIMITS,
  MutationType,
  calculateDailyHydrationSummary,
  calculateHydrationTargetMl,
  type DailyHydrationSummary,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';
import { getLatestMeasurement } from './measurementRepository';
import { enqueueOutboxMutation } from './outboxRepository';
import { getSettings } from './settingsRepository';

export interface LocalHydrationLogRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  amountMl: number;
  loggedAt: string;
  notes: string | null;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DailyHydrationSummaryResult extends DailyHydrationSummary {
  date: string;
  logs: LocalHydrationLogRecord[];
  customTargetMl: number | null;
  weightKg: number | null;
  workoutMinutesToday: number;
}

interface RawHydrationLogRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  amount_ml: number;
  logged_at: string;
  notes: string | null;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapHydrationRow(row: RawHydrationLogRow): LocalHydrationLogRecord {
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    amountMl: Math.round(Number(row.amount_ml || 0)),
    loggedAt: row.logged_at,
    notes: row.notes,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function extractYmd(dateStr?: string): string {
  if (!dateStr || typeof dateStr !== 'string') {
    return new Date().toISOString().slice(0, 10);
  }
  const match = dateStr.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : new Date().toISOString().slice(0, 10);
}

export function listHydrationLogsByDate(
  dateStr?: string,
  db: SQLiteExecutor = getDatabase(),
): LocalHydrationLogRecord[] {
  const ymd = extractYmd(dateStr);
  const rows = db.getAllSync<RawHydrationLogRow>(
    `SELECT *
     FROM local_hydration_logs
     WHERE deleted_at IS NULL
       AND (logged_at = ? OR logged_at LIKE ?)
     ORDER BY logged_at ASC, created_at ASC`,
    [ymd, `${ymd}T%`],
  );
  return rows.map(mapHydrationRow);
}

export interface CreateHydrationLogInput {
  id?: string;
  clientSideId?: string;
  serverId?: string | null;
  amountMl: number;
  loggedAt?: string;
  notes?: string | null;
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
}

export function createHydrationLog(
  input: CreateHydrationLogInput,
  db: SQLiteExecutor = getDatabase(),
  options?: { enqueueSync?: boolean },
): LocalHydrationLogRecord {
  const rawAmount = Number(input.amountMl);
  const amountMl = Math.round(rawAmount);
  if (
    !Number.isFinite(rawAmount) ||
    amountMl < HYDRATION_LIMITS.MIN_ENTRY_ML ||
    amountMl > HYDRATION_LIMITS.MAX_ENTRY_ML
  ) {
    throw new Error(
      `Quantità acqua non valida (atteso ${HYDRATION_LIMITS.MIN_ENTRY_ML}–${HYDRATION_LIMITS.MAX_ENTRY_ML} ml).`,
    );
  }

  const now = new Date().toISOString();
  const normalizedCid =
    typeof input.clientSideId === 'string' && input.clientSideId.trim()
      ? input.clientSideId.trim()
      : null;
  const id = input.id?.trim() || normalizedCid || generateUuid();
  const clientSideId = normalizedCid ?? id;
  const loggedAt =
    typeof input.loggedAt === 'string' && input.loggedAt.trim()
      ? input.loggedAt.trim()
      : now;
  const notes =
    typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim() : null;
  const syncStatus = options?.enqueueSync
    ? 'PENDING'
    : (input.syncStatus ?? 'LOCAL_ONLY');

  db.runSync(
    `INSERT INTO local_hydration_logs (
      id, client_side_id, server_id, amount_ml, logged_at, notes,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_hydration_logs.client_side_id),
      server_id = COALESCE(excluded.server_id, local_hydration_logs.server_id),
      amount_ml = excluded.amount_ml,
      logged_at = excluded.logged_at,
      notes = excluded.notes,
      sync_status = excluded.sync_status,
      client_updated_at = excluded.client_updated_at,
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      id,
      clientSideId,
      input.serverId ?? null,
      amountMl,
      loggedAt,
      notes,
      syncStatus,
      now,
      now,
      now,
    ],
  );

  if (options?.enqueueSync) {
    enqueueOutboxMutation(
      {
        id: clientSideId,
        clientSideId,
        mutationType: MutationType.CREATE_HYDRATION_LOG,
        payload: {
          clientSideId,
          amountMl,
          loggedAt,
          ...(notes ? { notes } : {}),
          clientUpdatedAt: now,
        },
        clientUpdatedAt: now,
      },
      db,
    );
  }

  const saved = db.getFirstSync<RawHydrationLogRow>(
    `SELECT * FROM local_hydration_logs WHERE id = ?`,
    [id],
  );
  return mapHydrationRow(saved!);
}

export function softDeleteHydrationLog(
  id: string,
  db: SQLiteExecutor = getDatabase(),
  options?: { enqueueSync?: boolean; deletedAt?: string },
): LocalHydrationLogRecord | null {
  const trimmed = id.trim();
  if (!trimmed) return null;

  const existing = db.getFirstSync<RawHydrationLogRow>(
    `SELECT * FROM local_hydration_logs
     WHERE (id = ? OR client_side_id = ? OR server_id = ?)
       AND deleted_at IS NULL
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
  if (!existing) return null;

  const deletedAt = options?.deletedAt ?? new Date().toISOString();
  const nextSyncStatus =
    options?.enqueueSync || existing.server_id ? 'PENDING' : 'LOCAL_ONLY';

  db.runSync(
    `UPDATE local_hydration_logs
     SET deleted_at = ?,
         updated_at = ?,
         client_updated_at = ?,
         sync_status = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, deletedAt, nextSyncStatus, existing.id],
  );

  if (options?.enqueueSync) {
    const cid = existing.client_side_id || existing.id;
    const mutationId = `delete-hydration-${cid}`;
    enqueueOutboxMutation(
      {
        id: mutationId,
        clientSideId: mutationId,
        mutationType: MutationType.DELETE_RECORD,
        payload: {
          entityType: 'HYDRATION_LOG',
          ...(existing.server_id ? { serverId: existing.server_id } : {}),
          clientSideId: cid,
          clientUpdatedAt: deletedAt,
        },
        clientUpdatedAt: deletedAt,
      },
      db,
    );
  }

  const updated = db.getFirstSync<RawHydrationLogRow>(
    `SELECT * FROM local_hydration_logs WHERE id = ?`,
    [existing.id],
  );
  return updated ? mapHydrationRow(updated) : null;
}

export function getDailyHydrationSummary(
  dateStr?: string,
  db: SQLiteExecutor = getDatabase(),
): DailyHydrationSummaryResult {
  const ymd = extractYmd(dateStr);
  const logs = listHydrationLogsByDate(ymd, db);

  const workoutRow = db.getFirstSync<{ total_minutes: number | null }>(
    `SELECT COALESCE(SUM(COALESCE(duration_minutes, 0)), 0) AS total_minutes
     FROM local_workout_logs
     WHERE deleted_at IS NULL
       AND (date = ? OR date LIKE ?)`,
    [ymd, `${ymd}T%`],
  );
  const workoutMinutesToday = Math.max(0, Math.round(Number(workoutRow?.total_minutes ?? 0)));

  const latestMeasurement = getLatestMeasurement(undefined, db);
  const weightKg = latestMeasurement?.weightKg ?? null;
  const settings = getSettings(db);
  const customTargetMl = settings.dailyWaterTargetMl ?? null;

  const targetMl = calculateHydrationTargetMl({
    weightKg,
    workoutMinutesToday,
    customTargetMl,
  });

  const summary = calculateDailyHydrationSummary(
    logs.map((entry) => ({ amountMl: entry.amountMl })),
    targetMl,
  );

  return {
    date: ymd,
    logs,
    customTargetMl,
    weightKg,
    workoutMinutesToday,
    ...summary,
  };
}

export function listUnsyncedHydrationLogs(
  db: SQLiteExecutor = getDatabase(),
): LocalHydrationLogRecord[] {
  const rows = db.getAllSync<RawHydrationLogRow>(
    `SELECT * FROM local_hydration_logs
     WHERE sync_status IN ('LOCAL_ONLY', 'PENDING')
     ORDER BY logged_at ASC, created_at ASC`,
  );
  return rows.map(mapHydrationRow);
}

export function markHydrationLogSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_hydration_logs
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ? OR (server_id IS NOT NULL AND server_id = ?)`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId, idOrClientSideId],
  );
}

export function upsertHydrationLogFromServer(
  serverLog: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalHydrationLogRecord | null {
  if (!serverLog || typeof serverLog !== 'object') return null;
  const serverId =
    typeof serverLog.id === 'string' && serverLog.id.trim() ? serverLog.id.trim() : null;
  const cid =
    typeof serverLog.clientSideId === 'string' && serverLog.clientSideId.trim()
      ? serverLog.clientSideId.trim()
      : null;
  if (!serverId && !cid) return null;

  const lookupId = cid ?? serverId!;
  const existing = db.getFirstSync<RawHydrationLogRow>(
    `SELECT * FROM local_hydration_logs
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
        `UPDATE local_hydration_logs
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

  const incomingTs =
    (typeof serverLog.clientUpdatedAt === 'string' && serverLog.clientUpdatedAt) ||
    (typeof serverLog.updatedAt === 'string' && serverLog.updatedAt) ||
    null;

  if (existing && existing.sync_status === 'PENDING' && existing.client_updated_at && incomingTs) {
    const localMs = new Date(existing.client_updated_at).getTime();
    const incomingMs = new Date(incomingTs).getTime();
    if (Number.isFinite(localMs) && Number.isFinite(incomingMs) && localMs > incomingMs) {
      return mapHydrationRow(existing);
    }
  }

  const amountMl = Math.round(Number(serverLog.amountMl));
  if (!Number.isFinite(amountMl) || amountMl <= 0) {
    return null;
  }

  const now = new Date().toISOString();
  const targetId = existing?.id || cid || serverId!;
  const loggedAt =
    typeof serverLog.loggedAt === 'string' && serverLog.loggedAt.trim()
      ? serverLog.loggedAt.trim()
      : now;
  const notes =
    typeof serverLog.notes === 'string' && serverLog.notes.trim() ? serverLog.notes.trim() : null;

  db.runSync(
    `INSERT INTO local_hydration_logs (
      id, client_side_id, server_id, amount_ml, logged_at, notes,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_hydration_logs.client_side_id),
      server_id = COALESCE(excluded.server_id, local_hydration_logs.server_id),
      amount_ml = excluded.amount_ml,
      logged_at = excluded.logged_at,
      notes = excluded.notes,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_hydration_logs.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      amountMl,
      loggedAt,
      notes,
      incomingTs ?? existing?.client_updated_at ?? null,
      typeof serverLog.createdAt === 'string' ? serverLog.createdAt : existing?.created_at ?? now,
      incomingTs ?? now,
    ],
  );

  const saved = db.getFirstSync<RawHydrationLogRow>(
    `SELECT * FROM local_hydration_logs WHERE id = ?`,
    [targetId],
  );
  return saved ? mapHydrationRow(saved) : null;
}
