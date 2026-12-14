import { normalizeMicronutrients, type MicronutrientMap } from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { sanitizeFtsQuery } from '../fts';
import { generateUuid } from '../../utils/uuid';

export function parseMicronutrientsJson(raw: unknown): MicronutrientMap | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  const normalized = normalizeMicronutrients(candidate);
  return Object.keys(normalized).length > 0 ? normalized : null;
}

export function serializeMicronutrients(raw: unknown): string | null {
  const parsed = parseMicronutrientsJson(raw);
  return parsed ? JSON.stringify(parsed) : null;
}

export interface LocalFoodItemRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  name: string;
  brand: string | null;
  barcode: string | null;
  calories100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
  fiber100g: number | null;
  sodium100g: number | null;
  micronutrients: MicronutrientMap | null;
  servingSizeG: number | null;
  isVerified: boolean;
  isUserEdited: boolean;
  basedOnId: string | null;
  source: string;
  fetchedAt: string | null;
  externalId: string | null;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type LocalFoodRecord = LocalFoodItemRecord;

interface RawFoodRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  name: string;
  brand: string | null;
  barcode: string | null;
  calories_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  fiber_100g: number | null;
  sodium_100g: number | null;
  micronutrients_json?: string | null;
  serving_size_g: number | null;
  is_verified: number;
  is_user_edited: number;
  based_on_id: string | null;
  source: string;
  fetched_at: string | null;
  external_id: string | null;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapFoodRow(row: RawFoodRow): LocalFoodItemRecord {
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    name: row.name,
    brand: row.brand,
    barcode: row.barcode,
    calories100g: row.calories_100g,
    protein100g: row.protein_100g,
    carbs100g: row.carbs_100g,
    fat100g: row.fat_100g,
    fiber100g: row.fiber_100g,
    sodium100g: row.sodium_100g,
    micronutrients: parseMicronutrientsJson(row.micronutrients_json),
    servingSizeG: row.serving_size_g,
    isVerified: Boolean(row.is_verified),
    isUserEdited: Boolean(row.is_user_edited),
    basedOnId: row.based_on_id,
    source: row.source,
    fetchedAt: row.fetched_at,
    externalId: row.external_id,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function searchFoods(
  query: string,
  limit = 30,
  db: SQLiteExecutor = getDatabase(),
): LocalFoodItemRecord[] {
  const ftsQuery = sanitizeFtsQuery(query);
  if (!ftsQuery) {
    return [];
  }

  const rows = db.getAllSync<RawFoodRow>(
    `SELECT f.*
     FROM food_search_fts fts
     JOIN local_food_items f ON f.rowid = fts.rowid
     WHERE food_search_fts MATCH ?
       AND f.deleted_at IS NULL
     ORDER BY
       (bm25(food_search_fts) - CASE
         WHEN f.source = 'CREA_INRAN' THEN 1.5
         WHEN f.is_verified = 1 THEN 1.0
         ELSE 0.0
       END) ASC,
       f.is_verified DESC,
       CASE
         WHEN f.source = 'CREA_INRAN' THEN 0
         WHEN f.source = 'CERTIFIED_SEED' THEN 1
         ELSE 2
       END ASC,
       f.name ASC
     LIMIT ?`,
    [ftsQuery, limit],
  );

  return rows.map(mapFoodRow);
}

export function findFoodByBarcode(
  barcode: string,
  db: SQLiteExecutor = getDatabase(),
): LocalFoodItemRecord | null {
  const trimmed = barcode.trim();
  if (!trimmed) return null;

  const row = db.getFirstSync<RawFoodRow>(
    `SELECT * FROM local_food_items
     WHERE barcode = ? AND deleted_at IS NULL
     ORDER BY is_verified DESC, updated_at DESC
     LIMIT 1`,
    [trimmed],
  );
  return row ? mapFoodRow(row) : null;
}

export function listFoods(
  limit = 200,
  db: SQLiteExecutor = getDatabase(),
): LocalFoodItemRecord[] {
  const rows = db.getAllSync<RawFoodRow>(
    `SELECT * FROM local_food_items
     WHERE deleted_at IS NULL
     ORDER BY
       is_verified DESC,
       CASE
         WHEN source = 'CREA_INRAN' THEN 0
         WHEN source = 'CERTIFIED_SEED' THEN 1
         ELSE 2
       END ASC,
       name ASC
     LIMIT ?`,
    [limit],
  );
  return rows.map(mapFoodRow);
}

export interface UpsertFoodInput {
  id?: string;
  clientSideId?: string | null;
  serverId?: string | null;
  name: string;
  brand?: string | null;
  barcode?: string | null;
  calories100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
  fiber100g?: number | null;
  sodium100g?: number | null;
  micronutrients?: MicronutrientMap | null;
  servingSizeG?: number | null;
  isVerified?: boolean;
  isUserEdited?: boolean;
  basedOnId?: string | null;
  source?: string;
  fetchedAt?: string | null;
  externalId?: string | null;
  syncStatus?: string;
  clientUpdatedAt?: string | null;
  deletedAt?: string | null;
}

export function upsertFoodItem(
  input: UpsertFoodInput,
  db: SQLiteExecutor = getDatabase(),
): LocalFoodItemRecord {
  const now = new Date().toISOString();
  const normalizedClientSideId =
    typeof input.clientSideId === 'string' ? input.clientSideId.trim() || null : null;
  const id = input.id || normalizedClientSideId || generateUuid();
  const hasMicrosPatch = input.micronutrients !== undefined;
  const serializedMicros = hasMicrosPatch ? serializeMicronutrients(input.micronutrients) : null;

  db.runSync(
    `INSERT INTO local_food_items (
      id, client_side_id, server_id, name, brand, barcode,
      calories_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sodium_100g,
      micronutrients_json, serving_size_g, is_verified, is_user_edited, based_on_id, source,
      fetched_at, external_id, sync_status, client_updated_at,
      created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_food_items.client_side_id),
      server_id = COALESCE(excluded.server_id, local_food_items.server_id),
      name = excluded.name,
      brand = excluded.brand,
      barcode = excluded.barcode,
      calories_100g = excluded.calories_100g,
      protein_100g = excluded.protein_100g,
      carbs_100g = excluded.carbs_100g,
      fat_100g = excluded.fat_100g,
      fiber_100g = excluded.fiber_100g,
      sodium_100g = excluded.sodium_100g,
      micronutrients_json = CASE WHEN ? THEN excluded.micronutrients_json ELSE local_food_items.micronutrients_json END,
      serving_size_g = excluded.serving_size_g,
      is_verified = excluded.is_verified,
      is_user_edited = excluded.is_user_edited,
      based_on_id = excluded.based_on_id,
      source = excluded.source,
      fetched_at = excluded.fetched_at,
      external_id = excluded.external_id,
      sync_status = excluded.sync_status,
      client_updated_at = COALESCE(excluded.client_updated_at, local_food_items.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at`,
    [
      id,
      normalizedClientSideId,
      input.serverId ?? null,
      input.name.normalize('NFC'),
      typeof input.brand === 'string' ? input.brand.normalize('NFC') : null,
      input.barcode ?? null,
      input.calories100g,
      input.protein100g,
      input.carbs100g,
      input.fat100g,
      input.fiber100g ?? null,
      input.sodium100g ?? null,
      serializedMicros,
      input.servingSizeG ?? null,
      input.isVerified ? 1 : 0,
      input.isUserEdited ? 1 : 0,
      input.basedOnId ?? null,
      input.source ?? 'LOCAL',
      input.fetchedAt ?? null,
      input.externalId ?? null,
      input.syncStatus ?? 'LOCAL_ONLY',
      input.clientUpdatedAt ?? now,
      now,
      now,
      input.deletedAt ?? null,
      hasMicrosPatch ? 1 : 0,
    ],
  );

  const row = db.getFirstSync<RawFoodRow>(`SELECT * FROM local_food_items WHERE id = ?`, [id]);
  return mapFoodRow(row!);
}

export const createLocalFood = upsertFoodItem;

export function softDeleteFoodItem(
  id: string,
  deletedAt = new Date().toISOString(),
  db: SQLiteExecutor = getDatabase(),
): void {
  const existing = db.getFirstSync<{ id: string; server_id: string | null }>(
    `SELECT id, server_id FROM local_food_items WHERE id = ? OR client_side_id = ? LIMIT 1`,
    [id, id],
  );
  if (!existing) return;
  const nextSyncStatus = existing.server_id ? 'PENDING' : 'LOCAL_ONLY';
  db.runSync(
    `UPDATE local_food_items
     SET deleted_at = ?,
         updated_at = ?,
         client_updated_at = ?,
         sync_status = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, deletedAt, nextSyncStatus, existing.id],
  );
}

interface RawSyncFoodRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  name: string;
  brand: string | null;
  barcode: string | null;
  calories_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  fiber_100g: number | null;
  sodium_100g: number | null;
  micronutrients_json?: string | null;
  serving_size_g: number | null;
  is_verified: number;
  is_user_edited: number;
  based_on_id: string | null;
  source: string;
  fetched_at: string | null;
  external_id: string | null;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapSyncFoodRow(row: RawSyncFoodRow): LocalFoodItemRecord {
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    name: row.name,
    brand: row.brand,
    barcode: row.barcode,
    calories100g: row.calories_100g,
    protein100g: row.protein_100g,
    carbs100g: row.carbs_100g,
    fat100g: row.fat_100g,
    fiber100g: row.fiber_100g,
    sodium100g: row.sodium_100g,
    micronutrients: parseMicronutrientsJson(row.micronutrients_json),
    servingSizeG: row.serving_size_g,
    isVerified: Boolean(row.is_verified),
    isUserEdited: Boolean(row.is_user_edited),
    basedOnId: row.based_on_id,
    source: row.source,
    fetchedAt: row.fetched_at,
    externalId: row.external_id,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function getFoodById(
  id: string,
  db: SQLiteExecutor = getDatabase(),
): LocalFoodItemRecord | null {
  const trimmed = id.trim();
  if (!trimmed) return null;
  const row = db.getFirstSync<RawSyncFoodRow>(
    `SELECT * FROM local_food_items
     WHERE deleted_at IS NULL
       AND (id = ? OR server_id = ? OR client_side_id = ?)
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
  return row ? mapSyncFoodRow(row) : null;
}

export function listUnsyncedFoods(
  db: SQLiteExecutor = getDatabase(),
): LocalFoodItemRecord[] {
  const rows = db.getAllSync<RawSyncFoodRow>(
    `SELECT * FROM local_food_items
     WHERE sync_status IN ('LOCAL_ONLY', 'PENDING')
       AND deleted_at IS NULL
       AND (
         (id NOT LIKE 'seed-food-%' AND id NOT LIKE 'crea-%')
         OR client_updated_at IS NOT NULL
         OR is_user_edited = 1
       )
     ORDER BY created_at ASC`,
  );
  return rows.map(mapSyncFoodRow);
}

export function markFoodSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_food_items
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId],
  );
}

export function upsertFoodItemFromServer(
  serverFood: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalFoodItemRecord | null {
  if (!serverFood || typeof serverFood !== 'object') return null;
  const serverId =
    typeof serverFood.id === 'string' && serverFood.id.trim() ? serverFood.id.trim() : null;
  const cid =
    typeof serverFood.clientSideId === 'string' && serverFood.clientSideId.trim()
      ? serverFood.clientSideId.trim()
      : null;
  if (!serverId && !cid) return null;

  const lookupId = cid ?? serverId!;
  const barcode =
    typeof serverFood.barcode === 'string' && serverFood.barcode.trim()
      ? serverFood.barcode.trim()
      : null;

  const existing = db.getFirstSync<RawSyncFoodRow>(
    `SELECT * FROM local_food_items
     WHERE (server_id IS NOT NULL AND server_id = ?)
        OR (client_side_id IS NOT NULL AND client_side_id = ?)
        OR id = ?
     LIMIT 1`,
    [serverId, cid, lookupId],
  );

  const deletedAt =
    typeof serverFood.deletedAt === 'string' && serverFood.deletedAt.trim()
      ? serverFood.deletedAt.trim()
      : null;

  if (deletedAt) {
    if (existing) {
      db.runSync(
        `UPDATE local_food_items
         SET deleted_at = ?, sync_status = 'SYNCED', server_id = COALESCE(?, server_id), updated_at = ?
         WHERE id = ?`,
        [deletedAt, serverId, deletedAt, existing.id],
      );
    }
    return null;
  }

  const name = typeof serverFood.name === 'string' ? serverFood.name.trim() : '';
  if (!name) return null;

  const incomingTs =
    (typeof serverFood.clientUpdatedAt === 'string' && serverFood.clientUpdatedAt) ||
    (typeof serverFood.updatedAt === 'string' && serverFood.updatedAt) ||
    null;

  if (existing && existing.sync_status === 'PENDING' && existing.client_updated_at && incomingTs) {
    const localMs = new Date(existing.client_updated_at).getTime();
    const incomingMs = new Date(incomingTs).getTime();
    if (Number.isFinite(localMs) && Number.isFinite(incomingMs) && localMs > incomingMs) {
      return mapSyncFoodRow(existing);
    }
  }

  const toFinite = (val: unknown, fallback = 0): number => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const toOpt = (val: unknown): number | null => {
    if (val === undefined || val === null || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  const now = new Date().toISOString();
  const targetId = existing?.id || cid || serverId!;
  const hasIncomingMicros = serverFood.micronutrients !== undefined;
  const incomingMicrosJson = hasIncomingMicros
    ? serializeMicronutrients(serverFood.micronutrients)
    : null;

  db.runSync(
    `INSERT INTO local_food_items (
      id, client_side_id, server_id, name, brand, barcode,
      calories_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sodium_100g,
      micronutrients_json, serving_size_g,
      is_verified, is_user_edited, based_on_id, source, fetched_at, external_id,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_food_items.client_side_id),
      server_id = COALESCE(excluded.server_id, local_food_items.server_id),
      name = excluded.name,
      brand = excluded.brand,
      barcode = excluded.barcode,
      calories_100g = excluded.calories_100g,
      protein_100g = excluded.protein_100g,
      carbs_100g = excluded.carbs_100g,
      fat_100g = excluded.fat_100g,
      fiber_100g = excluded.fiber_100g,
      sodium_100g = excluded.sodium_100g,
      micronutrients_json = CASE WHEN ? THEN excluded.micronutrients_json ELSE local_food_items.micronutrients_json END,
      serving_size_g = excluded.serving_size_g,
      is_verified = excluded.is_verified,
      is_user_edited = excluded.is_user_edited,
      based_on_id = excluded.based_on_id,
      source = excluded.source,
      fetched_at = excluded.fetched_at,
      external_id = excluded.external_id,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_food_items.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      name,
      typeof serverFood.brand === 'string' && serverFood.brand.trim() ? serverFood.brand.trim() : null,
      barcode,
      toFinite(serverFood.calories100g, 0),
      toFinite(serverFood.protein100g, 0),
      toFinite(serverFood.carbs100g, 0),
      toFinite(serverFood.fat100g, 0),
      toOpt(serverFood.fiber100g),
      toOpt(serverFood.sodium100g),
      incomingMicrosJson,
      toOpt(serverFood.servingSizeG),
      serverFood.isVerified ? 1 : 0,
      serverFood.isUserEdited ? 1 : 0,
      typeof serverFood.basedOnId === 'string' ? serverFood.basedOnId : null,
      typeof serverFood.source === 'string' && serverFood.source.trim() ? serverFood.source.trim() : 'SERVER',
      typeof serverFood.fetchedAt === 'string' ? serverFood.fetchedAt : null,
      typeof serverFood.externalId === 'string' ? serverFood.externalId : null,
      incomingTs ?? existing?.client_updated_at ?? null,
      typeof serverFood.createdAt === 'string' ? serverFood.createdAt : existing?.created_at ?? now,
      incomingTs ?? now,
      hasIncomingMicros ? 1 : 0,
    ],
  );

  // If a seed food item shared the same barcode, remove the duplicate seed record only if unreferenced
  if (barcode) {
    const dupSeeds = db.getAllSync<{ id: string }>(
      `SELECT id FROM local_food_items WHERE id LIKE 'seed-food-%' AND id != ? AND barcode = ?`,
      [targetId, barcode],
    );
    for (const seedRow of dupSeeds) {
      db.runSync(
        `UPDATE local_nutrition_logs SET food_item_id = ? WHERE food_item_id = ?`,
        [targetId, seedRow.id],
      );
      db.runSync(
        `UPDATE local_recipe_ingredients SET food_item_id = ? WHERE food_item_id = ?`,
        [targetId, seedRow.id],
      );
      db.runSync(`DELETE FROM local_food_items WHERE id = ?`, [seedRow.id]);
    }
  }

  const saved = db.getFirstSync<RawSyncFoodRow>(
    `SELECT * FROM local_food_items WHERE id = ?`,
    [targetId],
  );
  return saved ? mapSyncFoodRow(saved) : null;
}

export const upsertFoodFromServer = upsertFoodItemFromServer;
