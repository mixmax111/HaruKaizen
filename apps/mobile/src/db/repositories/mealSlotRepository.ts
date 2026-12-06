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
