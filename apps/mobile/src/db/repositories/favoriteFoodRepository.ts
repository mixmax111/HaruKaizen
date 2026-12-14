import { MutationType } from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';
import { upsertFoodItemFromServer } from './foodRepository';
import { enqueueOutboxMutation } from './outboxRepository';

export interface LocalFavoriteFoodRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  foodItemId: string;
  foodItemServerId: string | null;
  foodItemClientSideId: string | null;
  foodName: string;
  foodBrand: string | null;
  barcode: string | null;
  calories100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
  fiber100g: number | null;
  servingSizeG: number | null;
  source: string;
  externalId: string | null;
  defaultQuantityG: number | null;
  defaultMealType: string | null;
  pinnedOrder: number;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

interface RawFavoriteFoodRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  food_item_id: string;
  default_quantity_g: number | null;
  default_meal_type: string | null;
  pinned_order: number;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  food_server_id: string | null;
  food_client_side_id: string | null;
  food_name: string | null;
  food_brand: string | null;
  food_barcode: string | null;
  food_calories_100g: number | null;
  food_protein_100g: number | null;
  food_carbs_100g: number | null;
  food_fat_100g: number | null;
  food_fiber_100g: number | null;
  food_serving_size_g: number | null;
  food_source: string | null;
  food_external_id: string | null;
}

interface RawFoodLookupRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  name: string;
  barcode: string | null;
  source: string;
  external_id: string | null;
}

const FAVORITE_SELECT_JOIN = `
  SELECT
    ff.*,
    fi.server_id AS food_server_id,
    fi.client_side_id AS food_client_side_id,
    fi.name AS food_name,
    fi.brand AS food_brand,
    fi.barcode AS food_barcode,
    fi.calories_100g AS food_calories_100g,
    fi.protein_100g AS food_protein_100g,
    fi.carbs_100g AS food_carbs_100g,
    fi.fat_100g AS food_fat_100g,
    fi.fiber_100g AS food_fiber_100g,
    fi.serving_size_g AS food_serving_size_g,
    fi.source AS food_source,
    fi.external_id AS food_external_id
  FROM local_favorite_foods ff
  JOIN local_food_items fi ON fi.id = ff.food_item_id
`;

function mapFavoriteFoodRow(row: RawFavoriteFoodRow): LocalFavoriteFoodRecord {
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    foodItemId: row.food_item_id,
    foodItemServerId: row.food_server_id ?? null,
    foodItemClientSideId: row.food_client_side_id ?? null,
    foodName: row.food_name || 'Alimento',
    foodBrand: row.food_brand ?? null,
    barcode: row.food_barcode ?? null,
    calories100g: Number(row.food_calories_100g ?? 0),
    protein100g: Number(row.food_protein_100g ?? 0),
    carbs100g: Number(row.food_carbs_100g ?? 0),
    fat100g: Number(row.food_fat_100g ?? 0),
    fiber100g: row.food_fiber_100g ?? null,
    servingSizeG: row.food_serving_size_g ?? null,
    source: row.food_source || 'LOCAL',
    externalId: row.food_external_id ?? null,
    defaultQuantityG: row.default_quantity_g,
    defaultMealType: row.default_meal_type,
    pinnedOrder: row.pinned_order ?? 0,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function resolveLocalFood(
  candidate: string | null | undefined,
  db: SQLiteExecutor,
  includeDeleted = false,
): RawFoodLookupRow | null {
  if (!candidate || !candidate.trim()) return null;
  const trimmed = candidate.trim();
  return db.getFirstSync<RawFoodLookupRow>(
    `SELECT id, client_side_id, server_id, name, barcode, source, external_id
     FROM local_food_items
     WHERE (id = ? OR server_id = ? OR client_side_id = ?)
       ${includeDeleted ? '' : 'AND deleted_at IS NULL'}
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
}

export function listFavoriteFoods(
  db: SQLiteExecutor = getDatabase(),
): LocalFavoriteFoodRecord[] {
  const rows = db.getAllSync<RawFavoriteFoodRow>(
    `${FAVORITE_SELECT_JOIN}
     WHERE ff.deleted_at IS NULL
       AND fi.deleted_at IS NULL
     ORDER BY ff.pinned_order ASC, ff.updated_at DESC, ff.created_at DESC`,
  );
  return rows.map(mapFavoriteFoodRow);
}

export function isFavoriteFood(
  foodItemId: string,
  db: SQLiteExecutor = getDatabase(),
): boolean {
  const trimmed = foodItemId?.trim();
  if (!trimmed) return false;

  const row = db.getFirstSync<{ id: string }>(
    `SELECT ff.id
     FROM local_favorite_foods ff
     JOIN local_food_items fi ON fi.id = ff.food_item_id
     WHERE ff.deleted_at IS NULL
       AND fi.deleted_at IS NULL
       AND (ff.food_item_id = ? OR fi.id = ? OR fi.server_id = ? OR fi.client_side_id = ?)
     LIMIT 1`,
    [trimmed, trimmed, trimmed, trimmed],
  );
  return Boolean(row);
}

export interface ToggleFavoriteFoodInput {
  foodItemId: string;
  defaultQuantityG?: number | null;
  defaultMealType?: string | null;
  pinnedOrder?: number;
  isFavorite?: boolean;
  enqueueSync?: boolean;
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
  clientUpdatedAt?: string;
}

export interface ToggleFavoriteFoodResult {
  isFavorite: boolean;
  favorite: LocalFavoriteFoodRecord | null;
  record: LocalFavoriteFoodRecord;
  outboxClientSideId: string | null;
  syncPayload: Record<string, any>;
}

export function buildFavoriteFoodSyncPayload(
  record: LocalFavoriteFoodRecord,
  db: SQLiteExecutor = getDatabase(),
): Record<string, any> {
  const food = resolveLocalFood(record.foodItemId, db, true);
  const cid = record.clientSideId || record.id;
  const payload: Record<string, any> = {
    clientSideId: cid,
    localFoodItemId: record.foodItemId,
    isFavorite: record.deletedAt === null,
    deletedAt: record.deletedAt,
    defaultQuantityG: record.defaultQuantityG,
    defaultMealType: record.defaultMealType,
    pinnedOrder: record.pinnedOrder,
    clientUpdatedAt: record.clientUpdatedAt || record.updatedAt,
  };

  if (food?.server_id) {
    payload.foodItemId = food.server_id;
    if (food.client_side_id) {
      payload.foodItemClientSideId = food.client_side_id;
    }
  } else if (food && !food.id.startsWith('seed-food-') && !food.id.startsWith('crea-')) {
    payload.foodItemClientSideId = food.client_side_id || food.id;
  } else if (food) {
    if (food.barcode) payload.barcode = food.barcode;
    if (food.external_id || food.barcode) payload.externalId = food.external_id || food.barcode;
    payload.source = food.source;
    payload.foodName = food.name;
  } else {
    payload.foodItemId = record.foodItemId;
  }

  return payload;
}

export function resolveFavoriteFoodSyncPayload(
  payload: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): Record<string, any> {
  const next = { ...payload };
  const lookupCandidate =
    (typeof next.localFoodItemId === 'string' && next.localFoodItemId) ||
    (typeof next.foodItemId === 'string' && next.foodItemId) ||
    (typeof next.foodItemClientSideId === 'string' && next.foodItemClientSideId) ||
    null;

  const food = resolveLocalFood(lookupCandidate, db, true);
  if (food) {
    if (food.server_id) {
      next.foodItemId = food.server_id;
      if (food.client_side_id) {
        next.foodItemClientSideId = food.client_side_id;
      }
    } else if (!food.id.startsWith('seed-food-') && !food.id.startsWith('crea-')) {
      delete next.foodItemId;
      next.foodItemClientSideId = food.client_side_id || food.id;
    } else {
      delete next.foodItemId;
      if (food.barcode) next.barcode = food.barcode;
      if (food.external_id || food.barcode) next.externalId = food.external_id || food.barcode;
      next.source = food.source;
      next.foodName = food.name;
    }
  }
  return next;
}

export function toggleFavoriteFood(
  inputOrFoodId: string | ToggleFavoriteFoodInput,
  db: SQLiteExecutor = getDatabase(),
): ToggleFavoriteFoodResult {
  const input: ToggleFavoriteFoodInput =
    typeof inputOrFoodId === 'string' ? { foodItemId: inputOrFoodId } : inputOrFoodId;

  const food = resolveLocalFood(input.foodItemId, db, false);
  if (!food) {
    throw new Error('Alimento non trovato nel catalogo locale.');
  }

  const now = new Date().toISOString();
  const clientUpdatedAt = input.clientUpdatedAt?.trim() || now;
  const existing = db.getFirstSync<RawFavoriteFoodRow>(
    `${FAVORITE_SELECT_JOIN} WHERE ff.food_item_id = ? LIMIT 1`,
    [food.id],
  );

  const nextActive =
    input.isFavorite !== undefined ? Boolean(input.isFavorite) : existing ? Boolean(existing.deleted_at) : true;
  const nextDeletedAt = nextActive ? null : clientUpdatedAt;
  const syncStatus =
    input.syncStatus ?? (input.enqueueSync === false ? 'LOCAL_ONLY' : 'PENDING');

  const defaultQty =
    input.defaultQuantityG !== undefined
      ? input.defaultQuantityG !== null && Number.isFinite(Number(input.defaultQuantityG)) && Number(input.defaultQuantityG) > 0
        ? Math.round(Number(input.defaultQuantityG) * 10) / 10
        : null
      : (existing?.default_quantity_g ?? null);

  const defaultMealType =
    input.defaultMealType !== undefined
      ? typeof input.defaultMealType === 'string' && input.defaultMealType.trim()
        ? input.defaultMealType.trim()
        : null
      : (existing?.default_meal_type ?? null);

  const pinnedOrder =
    input.pinnedOrder !== undefined && Number.isFinite(Number(input.pinnedOrder))
      ? Math.trunc(Number(input.pinnedOrder))
      : (existing?.pinned_order ?? 0);

  const id = existing?.id || generateUuid();
  const clientSideId = existing?.client_side_id || id;

  if (existing) {
    db.runSync(
      `UPDATE local_favorite_foods
       SET client_side_id = COALESCE(client_side_id, ?),
           default_quantity_g = ?,
           default_meal_type = ?,
           pinned_order = ?,
           sync_status = ?,
           client_updated_at = ?,
           updated_at = ?,
           deleted_at = ?
       WHERE id = ?`,
      [
        clientSideId,
        defaultQty,
        defaultMealType,
        pinnedOrder,
        syncStatus,
        clientUpdatedAt,
        now,
        nextDeletedAt,
        existing.id,
      ],
    );
  } else {
    db.runSync(
      `INSERT INTO local_favorite_foods (
        id, client_side_id, server_id, food_item_id, default_quantity_g,
        default_meal_type, pinned_order, sync_status, client_updated_at,
        created_at, updated_at, deleted_at
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        clientSideId,
        food.id,
        defaultQty,
        defaultMealType,
        pinnedOrder,
        syncStatus,
        clientUpdatedAt,
        now,
        now,
        nextDeletedAt,
      ],
    );
  }

  const savedRow = db.getFirstSync<RawFavoriteFoodRow>(
    `${FAVORITE_SELECT_JOIN} WHERE ff.id = ? LIMIT 1`,
    [id],
  );
  const record = mapFavoriteFoodRow(savedRow!);
  const syncPayload = buildFavoriteFoodSyncPayload(record, db);

  let outboxClientSideId: string | null = null;
  if (input.enqueueSync !== false) {
    outboxClientSideId = generateUuid();
    enqueueOutboxMutation(
      {
        id: outboxClientSideId,
        clientSideId: outboxClientSideId,
        mutationType: MutationType.TOGGLE_FAVORITE_FOOD,
        payload: syncPayload,
        clientUpdatedAt,
      },
      db,
    );
  }

  return {
    isFavorite: nextActive,
    favorite: nextActive ? record : null,
    record,
    outboxClientSideId,
    syncPayload,
  };
}

export function listUnsyncedFavoriteFoods(
  db: SQLiteExecutor = getDatabase(),
): LocalFavoriteFoodRecord[] {
  const rows = db.getAllSync<RawFavoriteFoodRow>(
    `${FAVORITE_SELECT_JOIN}
     WHERE ff.sync_status IN ('LOCAL_ONLY', 'PENDING')
       AND fi.deleted_at IS NULL
     ORDER BY ff.updated_at ASC, ff.created_at ASC`,
  );
  return rows.map(mapFavoriteFoodRow);
}

export function markFavoriteFoodSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_favorite_foods
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId],
  );
}

export function upsertFavoriteFoodFromServer(
  serverFav: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalFavoriteFoodRecord | null {
  if (!serverFav || typeof serverFav !== 'object') return null;

  const serverId =
    typeof serverFav.id === 'string' && serverFav.id.trim() ? serverFav.id.trim() : null;
  const cid =
    typeof serverFav.clientSideId === 'string' && serverFav.clientSideId.trim()
      ? serverFav.clientSideId.trim()
      : null;

  if (serverFav.foodItem && typeof serverFav.foodItem === 'object') {
    upsertFoodItemFromServer(serverFav.foodItem, db);
  }

  const candidateFoodIds = [
    serverFav.foodItemId,
    serverFav.foodItemClientSideId,
    serverFav.foodItem?.id,
    serverFav.foodItem?.clientSideId,
  ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

  let resolvedFood: RawFoodLookupRow | null = null;
  for (const cand of candidateFoodIds) {
    resolvedFood = resolveLocalFood(cand, db, false);
    if (resolvedFood) break;
  }

  if (!serverId && !cid && !resolvedFood) return null;

  const existing = db.getFirstSync<RawFavoriteFoodRow>(
    `${FAVORITE_SELECT_JOIN}
     WHERE (ff.server_id IS NOT NULL AND ff.server_id = ?)
        OR (ff.client_side_id IS NOT NULL AND ff.client_side_id = ?)
        OR ff.id = ?
        OR (? IS NOT NULL AND ff.food_item_id = ?)
     LIMIT 1`,
    [serverId, cid, cid ?? serverId ?? '', resolvedFood?.id ?? null, resolvedFood?.id ?? null],
  );

  const deletedAt =
    typeof serverFav.deletedAt === 'string' && serverFav.deletedAt.trim()
      ? serverFav.deletedAt.trim()
      : serverFav.isFavorite === false
        ? (typeof serverFav.clientUpdatedAt === 'string' && serverFav.clientUpdatedAt.trim()) ||
          new Date().toISOString()
        : null;

  const incomingTs =
    (typeof serverFav.clientUpdatedAt === 'string' && serverFav.clientUpdatedAt.trim()) ||
    (typeof serverFav.updatedAt === 'string' && serverFav.updatedAt.trim()) ||
    null;

  if (
    existing &&
    (existing.sync_status === 'PENDING' ||
      (existing.sync_status === 'LOCAL_ONLY' && Boolean(existing.client_updated_at)))
  ) {
    if (!incomingTs) {
      return existing.deleted_at ? null : mapFavoriteFoodRow(existing);
    }
    const localMs = existing.client_updated_at
      ? new Date(existing.client_updated_at).getTime()
      : NaN;
    const incomingMs = new Date(incomingTs).getTime();
    if (Number.isFinite(localMs) && Number.isFinite(incomingMs) && localMs > incomingMs) {
      return existing.deleted_at ? null : mapFavoriteFoodRow(existing);
    }
  }

  if (deletedAt) {
    if (existing) {
      db.runSync(
        `UPDATE local_favorite_foods
         SET deleted_at = ?,
             sync_status = 'SYNCED',
             server_id = COALESCE(?, server_id),
             client_updated_at = COALESCE(?, client_updated_at),
             updated_at = ?
         WHERE id = ?`,
        [deletedAt, serverId, incomingTs, deletedAt, existing.id],
      );
    }
    return null;
  }

  if (!resolvedFood) {
    return null;
  }

  const now = new Date().toISOString();
  const targetId = existing?.id || cid || serverId || generateUuid();
  const defaultQty =
    serverFav.defaultQuantityG !== undefined &&
    serverFav.defaultQuantityG !== null &&
    Number.isFinite(Number(serverFav.defaultQuantityG)) &&
    Number(serverFav.defaultQuantityG) > 0
      ? Math.round(Number(serverFav.defaultQuantityG) * 10) / 10
      : null;

  db.runSync(
    `INSERT INTO local_favorite_foods (
      id, client_side_id, server_id, food_item_id, default_quantity_g,
      default_meal_type, pinned_order, sync_status, client_updated_at,
      created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_favorite_foods.client_side_id),
      server_id = COALESCE(excluded.server_id, local_favorite_foods.server_id),
      food_item_id = excluded.food_item_id,
      default_quantity_g = excluded.default_quantity_g,
      default_meal_type = excluded.default_meal_type,
      pinned_order = excluded.pinned_order,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_favorite_foods.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      resolvedFood.id,
      defaultQty,
      typeof serverFav.defaultMealType === 'string' && serverFav.defaultMealType.trim()
        ? serverFav.defaultMealType.trim()
        : null,
      Number.isFinite(Number(serverFav.pinnedOrder))
        ? Math.trunc(Number(serverFav.pinnedOrder))
        : 0,
      incomingTs ?? existing?.client_updated_at ?? null,
      typeof serverFav.createdAt === 'string' ? serverFav.createdAt : (existing?.created_at ?? now),
      incomingTs ?? now,
    ],
  );

  const saved = db.getFirstSync<RawFavoriteFoodRow>(
    `${FAVORITE_SELECT_JOIN} WHERE ff.id = ? LIMIT 1`,
    [targetId],
  );
  return saved ? mapFavoriteFoodRow(saved) : null;
}
