import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { sanitizeFtsQuery } from '../fts';
import { generateUuid } from '../../utils/uuid';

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
     ORDER BY bm25(food_search_fts), f.is_verified DESC, f.name ASC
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
  limit = 100,
  db: SQLiteExecutor = getDatabase(),
): LocalFoodItemRecord[] {
  const rows = db.getAllSync<RawFoodRow>(
    `SELECT * FROM local_food_items
     WHERE deleted_at IS NULL
     ORDER BY is_verified DESC, name ASC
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

  db.runSync(
    `INSERT INTO local_food_items (
      id, client_side_id, server_id, name, brand, barcode,
      calories_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sodium_100g,
      serving_size_g, is_verified, is_user_edited, based_on_id, source,
      fetched_at, external_id, sync_status, client_updated_at,
      created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    ],
  );

  const row = db.getFirstSync<RawFoodRow>(`SELECT * FROM local_food_items WHERE id = ?`, [id]);
  return mapFoodRow(row!);
}

export function softDeleteFoodItem(
  id: string,
  deletedAt = new Date().toISOString(),
  db: SQLiteExecutor = getDatabase(),
): void {
  db.runSync(
    `UPDATE local_food_items
     SET deleted_at = ?, updated_at = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, id],
  );
}
