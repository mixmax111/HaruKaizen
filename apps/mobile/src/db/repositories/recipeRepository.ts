import {
  calculateRecipeNutrition,
  type RecipeCalculationResult,
  type RecipeIngredientInput,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';
import {
  createNutritionLog,
  type LocalNutritionLogRecord,
} from './nutritionLogRepository';

export interface LocalRecipeIngredientRecord {
  id: string;
  recipeId: string;
  foodItemId: string | null;
  foodItemClientSideId: string | null;
  foodName: string;
  quantity: number;
  unit: string;
  calories100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
  fiber100g: number | null;
  sodium100g: number | null;
  servingSizeG: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface LocalRecipeRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  name: string;
  defaultServings: number;
  finishedWeightG: number | null;
  notes: string | null;
  ingredients: LocalRecipeIngredientRecord[];
  nutrition: RecipeCalculationResult;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

interface RawRecipeRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  name: string;
  default_servings: number;
  finished_weight_g: number | null;
  notes: string | null;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface RawRecipeIngredientRow {
  id: string;
  recipe_id: string;
  food_item_id: string | null;
  food_item_client_side_id: string | null;
  food_name_snapshot: string | null;
  quantity: number;
  unit: string;
  created_at: string;
  updated_at: string;
  joined_food_name: string | null;
  joined_calories_100g: number | null;
  joined_protein_100g: number | null;
  joined_carbs_100g: number | null;
  joined_fat_100g: number | null;
  joined_fiber_100g: number | null;
  joined_sodium_100g: number | null;
  joined_serving_size_g: number | null;
}

function hydrateRecipe(row: RawRecipeRow, db: SQLiteExecutor): LocalRecipeRecord {
  const ingRows = db.getAllSync<RawRecipeIngredientRow>(
    `SELECT
       ri.*,
       COALESCE(fi.name, fi_cid.name) AS joined_food_name,
       COALESCE(fi.calories_100g, fi_cid.calories_100g) AS joined_calories_100g,
       COALESCE(fi.protein_100g, fi_cid.protein_100g) AS joined_protein_100g,
       COALESCE(fi.carbs_100g, fi_cid.carbs_100g) AS joined_carbs_100g,
       COALESCE(fi.fat_100g, fi_cid.fat_100g) AS joined_fat_100g,
       COALESCE(fi.fiber_100g, fi_cid.fiber_100g) AS joined_fiber_100g,
       COALESCE(fi.sodium_100g, fi_cid.sodium_100g) AS joined_sodium_100g,
       COALESCE(fi.serving_size_g, fi_cid.serving_size_g) AS joined_serving_size_g
     FROM local_recipe_ingredients ri
     LEFT JOIN local_food_items fi ON fi.id = ri.food_item_id
     LEFT JOIN local_food_items fi_cid
       ON ri.food_item_id IS NULL
      AND ri.food_item_client_side_id IS NOT NULL
      AND fi_cid.client_side_id = ri.food_item_client_side_id
     WHERE ri.recipe_id = ?
     ORDER BY ri.created_at ASC, ri.id ASC`,
    [row.id],
  );

  const ingredients: LocalRecipeIngredientRecord[] = ingRows.map((ing) => ({
    id: ing.id,
    recipeId: ing.recipe_id,
    foodItemId: ing.food_item_id,
    foodItemClientSideId: ing.food_item_client_side_id,
    foodName: ing.joined_food_name || ing.food_name_snapshot || 'Ingrediente',
    quantity: ing.quantity,
    unit: ing.unit || 'g',
    calories100g: ing.joined_calories_100g ?? 0,
    protein100g: ing.joined_protein_100g ?? 0,
    carbs100g: ing.joined_carbs_100g ?? 0,
    fat100g: ing.joined_fat_100g ?? 0,
    fiber100g: ing.joined_fiber_100g,
    sodium100g: ing.joined_sodium_100g,
    servingSizeG: ing.joined_serving_size_g,
    createdAt: ing.created_at,
    updatedAt: ing.updated_at,
  }));

  const calcInputs: RecipeIngredientInput[] = ingredients.map((ing) => ({
    foodItemId: ing.foodItemId || ing.foodItemClientSideId || ing.id,
    foodItemName: ing.foodName,
    quantity: ing.quantity,
    unit: ing.unit,
    servingSizeG: ing.servingSizeG,
    calories100g: ing.calories100g,
    protein100g: ing.protein100g,
    carbs100g: ing.carbs100g,
    fat100g: ing.fat100g,
    fiber100g: ing.fiber100g,
    sodium100g: ing.sodium100g,
  }));

  const nutrition = calculateRecipeNutrition({
    ingredients: calcInputs,
    defaultServings: row.default_servings,
    finishedWeightG: row.finished_weight_g,
  });

  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    name: row.name,
    defaultServings: row.default_servings,
    finishedWeightG: row.finished_weight_g,
    notes: row.notes,
    ingredients,
    nutrition,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function resolveFoodItemReference(
  foodItemId: string | null | undefined,
  foodItemClientSideId: string | null | undefined,
  db: SQLiteExecutor,
): { id: string | null; clientSideId: string | null; name: string | null } {
  const candidates = [foodItemId, foodItemClientSideId].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  for (const candidate of candidates) {
    const trimmed = candidate.trim();
    const found = db.getFirstSync<{
      id: string;
      client_side_id: string | null;
      name: string;
    }>(
      `SELECT id, client_side_id, name FROM local_food_items
       WHERE id = ? OR server_id = ? OR client_side_id = ?
       LIMIT 1`,
      [trimmed, trimmed, trimmed],
    );
    if (found) {
      return {
        id: found.id,
        clientSideId: found.client_side_id ?? foodItemClientSideId ?? null,
        name: found.name,
      };
    }
  }
  return {
    id: null,
    clientSideId: foodItemClientSideId?.trim() || foodItemId?.trim() || null,
    name: null,
  };
}

export function listRecipes(db: SQLiteExecutor = getDatabase()): LocalRecipeRecord[] {
  const rows = db.getAllSync<RawRecipeRow>(
    `SELECT * FROM local_recipes
     WHERE deleted_at IS NULL
     ORDER BY updated_at DESC, created_at DESC`,
  );
  return rows.map((row) => hydrateRecipe(row, db));
}

export function getRecipeById(
  id: string,
  db: SQLiteExecutor = getDatabase(),
): LocalRecipeRecord | null {
  const trimmed = id.trim();
  if (!trimmed) return null;
  const row = db.getFirstSync<RawRecipeRow>(
    `SELECT * FROM local_recipes
     WHERE deleted_at IS NULL
       AND (id = ? OR server_id = ? OR client_side_id = ?)
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
  return row ? hydrateRecipe(row, db) : null;
}

export interface CreateRecipeIngredientInput {
  id?: string;
  foodItemId?: string | null;
  foodItemClientSideId?: string | null;
  foodNameSnapshot?: string | null;
  quantity: number;
  unit?: string;
}

export interface CreateRecipeInput {
  id?: string;
  clientSideId?: string;
  serverId?: string | null;
  name: string;
  defaultServings?: number;
  finishedWeightG?: number | null;
  notes?: string | null;
  ingredients: CreateRecipeIngredientInput[];
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
}

export function createRecipe(
  input: CreateRecipeInput,
  db: SQLiteExecutor = getDatabase(),
): LocalRecipeRecord {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Il nome della ricetta è obbligatorio');
  }

  const now = new Date().toISOString();
  const id = input.id?.trim() || generateUuid();
  const clientSideId = input.clientSideId?.trim() || id;
  const defaultServings = Math.max(0.1, Number(input.defaultServings) || 1);
  const finishedWeightG =
    input.finishedWeightG !== undefined &&
    input.finishedWeightG !== null &&
    Number(input.finishedWeightG) > 0
      ? Number(input.finishedWeightG)
      : null;
  const syncStatus = input.syncStatus ?? 'LOCAL_ONLY';

  db.runSync(
    `INSERT INTO local_recipes (
      id, client_side_id, server_id, name, default_servings, finished_weight_g, notes,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    [
      id,
      clientSideId,
      input.serverId ?? null,
      name,
      defaultServings,
      finishedWeightG,
      input.notes?.trim() || null,
      syncStatus,
      now,
      now,
      now,
    ],
  );

  for (const ing of input.ingredients) {
    const qty = Number(ing.quantity);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const ref = resolveFoodItemReference(ing.foodItemId, ing.foodItemClientSideId, db);
    const ingId = ing.id?.trim() || generateUuid();
    db.runSync(
      `INSERT INTO local_recipe_ingredients (
        id, recipe_id, food_item_id, food_item_client_side_id, food_name_snapshot,
        quantity, unit, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ingId,
        id,
        ref.id,
        ref.clientSideId,
        ing.foodNameSnapshot?.trim() || ref.name || null,
        qty,
        ing.unit?.trim() || 'g',
        now,
        now,
      ],
    );
  }

  const created = getRecipeById(id, db);
  if (!created) {
    throw new Error('Impossibile leggere la ricetta creata');
  }
  return created;
}

export interface UpdateRecipeInput {
  name?: string;
  defaultServings?: number;
  finishedWeightG?: number | null;
  notes?: string | null;
  ingredients?: CreateRecipeIngredientInput[];
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
}

export function updateRecipe(
  id: string,
  input: UpdateRecipeInput,
  db: SQLiteExecutor = getDatabase(),
): LocalRecipeRecord | null {
  const existing = db.getFirstSync<RawRecipeRow>(
    `SELECT * FROM local_recipes
     WHERE deleted_at IS NULL AND (id = ? OR server_id = ? OR client_side_id = ?)
     LIMIT 1`,
    [id, id, id],
  );
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextName = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : existing.name;
  const nextServings =
    input.defaultServings !== undefined
      ? Math.max(0.1, Number(input.defaultServings) || 1)
      : existing.default_servings;
  const nextFinishedWeight =
    input.finishedWeightG !== undefined
      ? input.finishedWeightG !== null && Number(input.finishedWeightG) > 0
        ? Number(input.finishedWeightG)
        : null
      : existing.finished_weight_g;
  const nextNotes = input.notes !== undefined ? input.notes?.trim() || null : existing.notes;
  const nextSyncStatus =
    input.syncStatus ?? (existing.server_id ? 'PENDING' : existing.sync_status || 'LOCAL_ONLY');

  db.runSync(
    `UPDATE local_recipes
     SET name = ?,
         default_servings = ?,
         finished_weight_g = ?,
         notes = ?,
         sync_status = ?,
         client_updated_at = ?,
         updated_at = ?
     WHERE id = ?`,
    [
      nextName,
      nextServings,
      nextFinishedWeight,
      nextNotes,
      nextSyncStatus,
      now,
      now,
      existing.id,
    ],
  );

  if (Array.isArray(input.ingredients)) {
    db.runSync(`DELETE FROM local_recipe_ingredients WHERE recipe_id = ?`, [existing.id]);
    for (const ing of input.ingredients) {
      const qty = Number(ing.quantity);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const ref = resolveFoodItemReference(ing.foodItemId, ing.foodItemClientSideId, db);
      const ingId = ing.id?.trim() || generateUuid();
      db.runSync(
        `INSERT INTO local_recipe_ingredients (
          id, recipe_id, food_item_id, food_item_client_side_id, food_name_snapshot,
          quantity, unit, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ingId,
          existing.id,
          ref.id,
          ref.clientSideId,
          ing.foodNameSnapshot?.trim() || ref.name || null,
          qty,
          ing.unit?.trim() || 'g',
          now,
          now,
        ],
      );
    }
  }

  return getRecipeById(existing.id, db);
}

export function softDeleteRecipe(
  id: string,
  deletedAt = new Date().toISOString(),
  db: SQLiteExecutor = getDatabase(),
): LocalRecipeRecord | null {
  const existing = db.getFirstSync<RawRecipeRow>(
    `SELECT * FROM local_recipes WHERE id = ? OR server_id = ? OR client_side_id = ? LIMIT 1`,
    [id, id, id],
  );
  if (!existing) return null;

  const nextSyncStatus = existing.server_id ? 'PENDING' : 'LOCAL_ONLY';
  db.runSync(
    `UPDATE local_recipes
     SET deleted_at = ?,
         updated_at = ?,
         client_updated_at = ?,
         sync_status = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, deletedAt, nextSyncStatus, existing.id],
  );

  return null;
}

export interface LogRecipeServingsInput {
  recipeId: string;
  servings?: number;
  mealSlotId?: string | null;
  mealType?: string;
  loggedAt?: string;
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
  clientSideId?: string;
}

export function logRecipeServings(
  input: LogRecipeServingsInput,
  db: SQLiteExecutor = getDatabase(),
): LocalNutritionLogRecord {
  const recipe = getRecipeById(input.recipeId, db);
  if (!recipe) {
    throw new Error('Ricetta non trovata nel database locale');
  }

  const servings = Math.max(0.1, Number(input.servings) || 1);
  const perServing = recipe.nutrition.perServing;
  const totalWeightBasis =
    recipe.finishedWeightG && recipe.finishedWeightG > 0
      ? recipe.finishedWeightG
      : recipe.nutrition.totalWeightG;
  const servingWeightG =
    totalWeightBasis > 0 ? totalWeightBasis / Math.max(0.1, recipe.defaultServings) : 100;

  return createNutritionLog(
    {
      clientSideId: input.clientSideId,
      recipeId: recipe.id,
      recipeNameSnapshot: recipe.name,
      mealSlotId: input.mealSlotId ?? null,
      mealType: input.mealType,
      loggedAt: input.loggedAt,
      entryType: 'RECIPE',
      quantityG: Math.max(0.1, Math.round(servingWeightG * servings * 10) / 10),
      caloriesConsumed: Math.round(perServing.calories * servings),
      proteinConsumed: Math.round(perServing.protein * servings * 10) / 10,
      carbsConsumed: Math.round(perServing.carbs * servings * 10) / 10,
      fatConsumed: Math.round(perServing.fat * servings * 10) / 10,
      fiberConsumed:
        perServing.fiber !== null ? Math.round(perServing.fiber * servings * 10) / 10 : null,
      syncStatus: input.syncStatus ?? 'LOCAL_ONLY',
    },
    db,
  );
}

export function listUnsyncedRecipes(
  db: SQLiteExecutor = getDatabase(),
): LocalRecipeRecord[] {
  const rows = db.getAllSync<RawRecipeRow>(
    `SELECT * FROM local_recipes
     WHERE sync_status IN ('LOCAL_ONLY', 'PENDING')
       AND deleted_at IS NULL
     ORDER BY created_at ASC`,
  );
  return rows.map((row) => hydrateRecipe(row, db));
}

export function markRecipeSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_recipes
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId],
  );
}

export function upsertRecipeFromServer(
  serverRecipe: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalRecipeRecord | null {
  if (!serverRecipe || typeof serverRecipe !== 'object') return null;
  const serverId =
    typeof serverRecipe.id === 'string' && serverRecipe.id.trim() ? serverRecipe.id.trim() : null;
  const cid =
    typeof serverRecipe.clientSideId === 'string' && serverRecipe.clientSideId.trim()
      ? serverRecipe.clientSideId.trim()
      : null;
  if (!serverId && !cid) return null;

  const lookupId = cid ?? serverId!;
  const existing = db.getFirstSync<RawRecipeRow>(
    `SELECT * FROM local_recipes
     WHERE (server_id IS NOT NULL AND server_id = ?)
        OR (client_side_id IS NOT NULL AND client_side_id = ?)
        OR id = ?
     LIMIT 1`,
    [serverId, cid, lookupId],
  );

  const deletedAt =
    typeof serverRecipe.deletedAt === 'string' && serverRecipe.deletedAt.trim()
      ? serverRecipe.deletedAt.trim()
      : null;

  if (deletedAt) {
    if (existing) {
      db.runSync(
        `UPDATE local_recipes
         SET deleted_at = ?, sync_status = 'SYNCED', server_id = COALESCE(?, server_id), updated_at = ?
         WHERE id = ?`,
        [deletedAt, serverId, deletedAt, existing.id],
      );
    }
    return null;
  }

  const name = typeof serverRecipe.name === 'string' ? serverRecipe.name.trim() : '';
  if (!name) return null;

  const incomingTs =
    (typeof serverRecipe.clientUpdatedAt === 'string' && serverRecipe.clientUpdatedAt) ||
    (typeof serverRecipe.updatedAt === 'string' && serverRecipe.updatedAt) ||
    null;

  if (existing && existing.sync_status === 'PENDING' && existing.client_updated_at && incomingTs) {
    const localMs = new Date(existing.client_updated_at).getTime();
    const incomingMs = new Date(incomingTs).getTime();
    if (Number.isFinite(localMs) && Number.isFinite(incomingMs) && localMs > incomingMs) {
      return hydrateRecipe(existing, db);
    }
  }

  const now = new Date().toISOString();
  const targetId = existing?.id || cid || serverId!;
  const defaultServings = Math.max(0.1, Number(serverRecipe.defaultServings) || 1);
  const finishedWeightG =
    serverRecipe.finishedWeightG !== undefined &&
    serverRecipe.finishedWeightG !== null &&
    Number(serverRecipe.finishedWeightG) > 0
      ? Number(serverRecipe.finishedWeightG)
      : null;

  db.runSync(
    `INSERT INTO local_recipes (
      id, client_side_id, server_id, name, default_servings, finished_weight_g, notes,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_recipes.client_side_id),
      server_id = COALESCE(excluded.server_id, local_recipes.server_id),
      name = excluded.name,
      default_servings = excluded.default_servings,
      finished_weight_g = excluded.finished_weight_g,
      notes = excluded.notes,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_recipes.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      name,
      defaultServings,
      finishedWeightG,
      typeof serverRecipe.notes === 'string' ? serverRecipe.notes : null,
      incomingTs ?? existing?.client_updated_at ?? null,
      typeof serverRecipe.createdAt === 'string' ? serverRecipe.createdAt : existing?.created_at ?? now,
      incomingTs ?? now,
    ],
  );

  if (Array.isArray(serverRecipe.ingredients)) {
    db.runSync(`DELETE FROM local_recipe_ingredients WHERE recipe_id = ?`, [targetId]);
    for (const rawIng of serverRecipe.ingredients) {
      if (!rawIng || typeof rawIng !== 'object') continue;
      const qty = Number(rawIng.quantity);
      if (!Number.isFinite(qty) || qty <= 0) continue;

      const foodRef = resolveFoodItemReference(
        typeof rawIng.foodItemId === 'string' ? rawIng.foodItemId : rawIng.foodItem?.id,
        typeof rawIng.foodItemClientSideId === 'string'
          ? rawIng.foodItemClientSideId
          : rawIng.foodItem?.clientSideId,
        db,
      );
      const ingId =
        typeof rawIng.id === 'string' && rawIng.id.trim() ? rawIng.id.trim() : generateUuid();
      const snapshotName =
        (typeof rawIng.foodNameSnapshot === 'string' && rawIng.foodNameSnapshot.trim()) ||
        (typeof rawIng.foodItem?.name === 'string' && rawIng.foodItem.name.trim()) ||
        foodRef.name ||
        null;

      db.runSync(
        `INSERT INTO local_recipe_ingredients (
          id, recipe_id, food_item_id, food_item_client_side_id, food_name_snapshot,
          quantity, unit, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ingId,
          targetId,
          foodRef.id,
          foodRef.clientSideId,
          snapshotName,
          qty,
          typeof rawIng.unit === 'string' && rawIng.unit.trim() ? rawIng.unit.trim() : 'g',
          typeof rawIng.createdAt === 'string' ? rawIng.createdAt : now,
          typeof rawIng.updatedAt === 'string' ? rawIng.updatedAt : now,
        ],
      );
    }
  }

  return getRecipeById(targetId, db);
}
