import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';

export interface LocalMealSlotRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  name: string;
  slotOrder: number;
  isActive: boolean;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

interface RawMealSlotRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  name: string;
  slot_order: number;
  is_active: number;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapMealSlotRow(row: RawMealSlotRow): LocalMealSlotRecord {
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    name: row.name,
    slotOrder: row.slot_order,
    isActive: Boolean(row.is_active),
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function listMealSlots(db: SQLiteExecutor = getDatabase()): LocalMealSlotRecord[] {
  const rows = db.getAllSync<RawMealSlotRow>(
    `SELECT * FROM local_meal_slots
     WHERE deleted_at IS NULL AND is_active = 1
     ORDER BY slot_order ASC, created_at ASC`,
  );
  return rows.map(mapMealSlotRow);
}

export function upsertMealSlot(
  input: {
    id?: string;
    clientSideId?: string | null;
    serverId?: string | null;
    name: string;
    slotOrder: number;
    isActive?: boolean;
    syncStatus?: string;
    clientUpdatedAt?: string | null;
    deletedAt?: string | null;
  },
  db: SQLiteExecutor = getDatabase(),
): LocalMealSlotRecord {
  const now = new Date().toISOString();
  const normalizedClientSideId =
    typeof input.clientSideId === 'string'
      ? input.clientSideId.trim() || null
      : input.clientSideId === null
        ? null
        : undefined;
  const id = input.id || normalizedClientSideId || generateUuid();

  db.runSync(
    `INSERT INTO local_meal_slots (
      id, client_side_id, server_id, name, slot_order, is_active,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_meal_slots.client_side_id),
      server_id = COALESCE(excluded.server_id, local_meal_slots.server_id),
      name = excluded.name,
      slot_order = excluded.slot_order,
      is_active = excluded.is_active,
      sync_status = excluded.sync_status,
      client_updated_at = COALESCE(excluded.client_updated_at, local_meal_slots.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at`,
    [
      id,
      normalizedClientSideId === undefined ? id : normalizedClientSideId,
      input.serverId ?? null,
      input.name,
      input.slotOrder,
      input.isActive !== false ? 1 : 0,
      input.syncStatus ?? 'LOCAL_ONLY',
      input.clientUpdatedAt ?? now,
      now,
      now,
      input.deletedAt ?? null,
    ],
  );

  const row = db.getFirstSync<RawMealSlotRow>(`SELECT * FROM local_meal_slots WHERE id = ?`, [id]);
  return mapMealSlotRow(row!);
}

export function softDeleteMealSlot(
  id: string,
  deletedAt = new Date().toISOString(),
  db: SQLiteExecutor = getDatabase(),
): void {
  const existing = db.getFirstSync<RawMealSlotRow>(
    `SELECT * FROM local_meal_slots WHERE id = ? OR client_side_id = ? LIMIT 1`,
    [id, id],
  );
  if (!existing) return;

  const nextSyncStatus = existing.server_id ? 'PENDING' : 'LOCAL_ONLY';
  db.runSync(
    `UPDATE local_meal_slots
     SET deleted_at = ?,
         is_active = 0,
         updated_at = ?,
         client_updated_at = ?,
         sync_status = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, deletedAt, nextSyncStatus, existing.id],
  );
}

export function listUnsyncedMealSlots(
  db: SQLiteExecutor = getDatabase(),
): Array<ReturnType<typeof mapMealSlotRow>> {
  const rows = db.getAllSync<RawMealSlotRow>(
    `SELECT ms.* FROM local_meal_slots ms
     WHERE ms.sync_status IN ('LOCAL_ONLY', 'PENDING')
       AND ms.deleted_at IS NULL
       AND (
         ms.id NOT LIKE 'seed-slot-%'
         OR ms.client_updated_at IS NOT NULL
         OR EXISTS (
           SELECT 1 FROM local_nutrition_logs nl
           WHERE nl.meal_slot_id = ms.id AND nl.deleted_at IS NULL
         )
       )
     ORDER BY ms.slot_order ASC, ms.created_at ASC`,
  );
  return rows.map(mapMealSlotRow);
}

export function markMealSlotSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_meal_slots
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId],
  );
}

export function upsertMealSlotsFromServer(
  serverSlots: Array<Record<string, any>>,
  db: SQLiteExecutor = getDatabase(),
): Array<ReturnType<typeof mapMealSlotRow>> {
  const results: Array<ReturnType<typeof mapMealSlotRow>> = [];

  for (const serverSlot of serverSlots) {
    if (!serverSlot || typeof serverSlot !== 'object') continue;
    const serverId =
      typeof serverSlot.id === 'string' && serverSlot.id.trim() ? serverSlot.id.trim() : null;
    const cid =
      typeof serverSlot.clientSideId === 'string' && serverSlot.clientSideId.trim()
        ? serverSlot.clientSideId.trim()
        : null;
    if (!serverId && !cid) continue;

    const lookupId = cid ?? serverId!;
    const existing = db.getFirstSync<RawMealSlotRow>(
      `SELECT * FROM local_meal_slots
       WHERE (server_id IS NOT NULL AND server_id = ?)
          OR (client_side_id IS NOT NULL AND client_side_id = ?)
          OR id = ?
       LIMIT 1`,
      [serverId, cid, lookupId],
    );

    const deletedAt =
      typeof serverSlot.deletedAt === 'string' && serverSlot.deletedAt.trim()
        ? serverSlot.deletedAt.trim()
        : null;

    if (deletedAt) {
      if (existing) {
        db.runSync(
          `UPDATE local_meal_slots
           SET deleted_at = ?, is_active = 0, sync_status = 'SYNCED', server_id = COALESCE(?, server_id), updated_at = ?
           WHERE id = ?`,
          [deletedAt, serverId, deletedAt, existing.id],
        );
      }
      continue;
    }

    const name = typeof serverSlot.name === 'string' ? serverSlot.name.trim() : '';
    if (!name) continue;

    const incomingTs =
      (typeof serverSlot.clientUpdatedAt === 'string' && serverSlot.clientUpdatedAt) ||
      (typeof serverSlot.updatedAt === 'string' && serverSlot.updatedAt) ||
      null;

    if (existing && existing.sync_status === 'PENDING' && existing.client_updated_at && incomingTs) {
      const localMs = new Date(existing.client_updated_at).getTime();
      const incomingMs = new Date(incomingTs).getTime();
      if (Number.isFinite(localMs) && Number.isFinite(incomingMs) && localMs > incomingMs) {
        results.push(mapMealSlotRow(existing));
        continue;
      }
    }

    const now = new Date().toISOString();
    const targetId = existing?.id || cid || serverId!;
    const slotOrder = Number.isFinite(Number(serverSlot.slotOrder ?? serverSlot.order))
      ? Math.trunc(Number(serverSlot.slotOrder ?? serverSlot.order))
      : existing?.slot_order ?? 0;
    const isActive = serverSlot.isActive === undefined ? 1 : serverSlot.isActive ? 1 : 0;

    db.runSync(
      `INSERT INTO local_meal_slots (
        id, client_side_id, server_id, name, slot_order, is_active,
        sync_status, client_updated_at, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
      ON CONFLICT(id) DO UPDATE SET
        client_side_id = COALESCE(excluded.client_side_id, local_meal_slots.client_side_id),
        server_id = COALESCE(excluded.server_id, local_meal_slots.server_id),
        name = excluded.name,
        slot_order = excluded.slot_order,
        is_active = excluded.is_active,
        sync_status = 'SYNCED',
        client_updated_at = COALESCE(excluded.client_updated_at, local_meal_slots.client_updated_at),
        updated_at = excluded.updated_at,
        deleted_at = NULL`,
      [
        targetId,
        cid ?? existing?.client_side_id ?? null,
        serverId ?? existing?.server_id ?? null,
        name,
        slotOrder,
        isActive,
        incomingTs ?? existing?.client_updated_at ?? null,
        typeof serverSlot.createdAt === 'string' ? serverSlot.createdAt : existing?.created_at ?? now,
        incomingTs ?? now,
      ],
    );

    // Preserve referenced integrity of seed-slot-* rows matching by name
    const matchingSeedSlots = db.getAllSync<{ id: string }>(
      `SELECT id FROM local_meal_slots
       WHERE id LIKE 'seed-slot-%'
         AND id != ?
         AND LOWER(TRIM(name)) = LOWER(TRIM(?))`,
      [targetId, name],
    );
    for (const seedSlot of matchingSeedSlots) {
      db.runSync(
        `UPDATE local_nutrition_logs SET meal_slot_id = ? WHERE meal_slot_id = ?`,
        [targetId, seedSlot.id],
      );
      db.runSync(`DELETE FROM local_meal_slots WHERE id = ?`, [seedSlot.id]);
    }

    const saved = db.getFirstSync<RawMealSlotRow>(
      `SELECT * FROM local_meal_slots WHERE id = ?`,
      [targetId],
    );
    if (saved) {
      results.push(mapMealSlotRow(saved));
    }
  }

  return results;
}
