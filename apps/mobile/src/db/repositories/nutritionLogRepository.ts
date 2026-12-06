import {
  calculateDailyCalorieBalance,
  calculateDailyFiberSummary,
  calculateNutritionalTargets,
  type DailyCalorieBalanceResult,
  type DailyFiberSummaryResult,
  type TdeeEngineResult,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';
import { getLatestMeasurement } from './measurementRepository';
import { listMealSlots } from './mealSlotRepository';
import { getProfile } from './profileRepository';
import { getSettings } from './settingsRepository';

export type NutritionEntryType = 'FOOD_ITEM' | 'RECIPE' | 'QUICK_ADD';

export interface LocalNutritionLogRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  foodItemId: string | null;
  mealSlotId: string | null;
  recipeId: string | null;
  loggedAt: string;
  mealType: string;
  entryType: string;
  customFoodName: string | null;
  recipeNameSnapshot: string | null;
  foodName: string;
  foodBrand: string | null;
  mealSlotName: string | null;
  quantityG: number;
  caloriesConsumed: number;
  proteinConsumed: number;
  carbsConsumed: number;
  fatConsumed: number;
  fiberConsumed: number | null;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

interface RawNutritionLogRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  food_item_id: string | null;
  meal_slot_id: string | null;
  recipe_id: string | null;
  logged_at: string;
  meal_type: string;
  entry_type: string;
  custom_food_name: string | null;
  recipe_name_snapshot: string | null;
  joined_food_name?: string | null;
  joined_food_brand?: string | null;
  joined_recipe_name?: string | null;
  joined_slot_name?: string | null;
  quantity_g: number;
  calories_consumed: number;
  protein_consumed: number | null;
  carbs_consumed: number | null;
  fat_consumed: number | null;
  fiber_consumed: number | null;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapNutritionLogRow(row: RawNutritionLogRow): LocalNutritionLogRecord {
  const displayFoodName =
    (typeof row.joined_food_name === 'string' && row.joined_food_name.trim()) ||
    (typeof row.joined_recipe_name === 'string' && row.joined_recipe_name.trim()) ||
    (typeof row.recipe_name_snapshot === 'string' && row.recipe_name_snapshot.trim()) ||
    (typeof row.custom_food_name === 'string' && row.custom_food_name.trim()) ||
    'Alimento';

  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    foodItemId: row.food_item_id,
    mealSlotId: row.meal_slot_id,
    recipeId: row.recipe_id,
    loggedAt: row.logged_at,
    mealType: row.meal_type,
    entryType: row.entry_type,
    customFoodName: row.custom_food_name,
    recipeNameSnapshot: row.recipe_name_snapshot,
    foodName: displayFoodName,
    foodBrand: row.joined_food_brand ?? null,
    mealSlotName: row.joined_slot_name ?? null,
    quantityG: row.quantity_g,
    caloriesConsumed: row.calories_consumed,
    proteinConsumed: row.protein_consumed ?? 0,
    carbsConsumed: row.carbs_consumed ?? 0,
    fatConsumed: row.fat_consumed ?? 0,
    fiberConsumed: row.fiber_consumed,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

const LOG_SELECT_JOIN = `
  SELECT
    nl.*,
    fi.name AS joined_food_name,
    fi.brand AS joined_food_brand,
    r.name AS joined_recipe_name,
    ms.name AS joined_slot_name
  FROM local_nutrition_logs nl
  LEFT JOIN local_food_items fi ON fi.id = nl.food_item_id
  LEFT JOIN local_recipes r ON r.id = nl.recipe_id
  LEFT JOIN local_meal_slots ms ON ms.id = nl.meal_slot_id
`;

function extractYmd(dateStr?: string): string {
  if (!dateStr || typeof dateStr !== 'string') {
    return new Date().toISOString().slice(0, 10);
  }
  const match = dateStr.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : new Date().toISOString().slice(0, 10);
}

function resolveFoodIdForFk(foodItemId: string | null | undefined, db: SQLiteExecutor): string | null {
  if (!foodItemId || !foodItemId.trim()) return null;
  const trimmed = foodItemId.trim();
  const row = db.getFirstSync<{ id: string }>(
    `SELECT id FROM local_food_items
     WHERE id = ? OR server_id = ? OR client_side_id = ?
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
  return row?.id ?? null;
}

function resolveMealSlotForFk(
  mealSlotId: string | null | undefined,
  mealType: string | null | undefined,
  db: SQLiteExecutor,
): { id: string | null; name: string | null } {
  if (mealSlotId && mealSlotId.trim()) {
    const trimmed = mealSlotId.trim();
    const row = db.getFirstSync<{ id: string; name: string }>(
      `SELECT id, name FROM local_meal_slots
       WHERE id = ? OR server_id = ? OR client_side_id = ?
       LIMIT 1`,
      [trimmed, trimmed, trimmed],
    );
    if (row) return row;
  }

  if (mealType && mealType.trim()) {
    const normalizedType = mealType.trim().toLowerCase();
    const row = db.getFirstSync<{ id: string; name: string }>(
      `SELECT id, name FROM local_meal_slots
       WHERE deleted_at IS NULL AND LOWER(TRIM(name)) = ?
       LIMIT 1`,
      [normalizedType],
    );
    if (row) return row;
  }

  return { id: null, name: null };
}

function resolveRecipeIdForFk(recipeId: string | null | undefined, db: SQLiteExecutor): string | null {
  if (!recipeId || !recipeId.trim()) return null;
  const trimmed = recipeId.trim();
  const row = db.getFirstSync<{ id: string }>(
    `SELECT id FROM local_recipes
     WHERE id = ? OR server_id = ? OR client_side_id = ?
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
  return row?.id ?? null;
}

export function listNutritionLogsByDate(
  dateStr?: string,
  db: SQLiteExecutor = getDatabase(),
): LocalNutritionLogRecord[] {
  const ymd = extractYmd(dateStr);
  const rows = db.getAllSync<RawNutritionLogRow>(
    `${LOG_SELECT_JOIN}
     WHERE nl.deleted_at IS NULL
       AND (nl.logged_at = ? OR nl.logged_at LIKE ?)
     ORDER BY nl.logged_at ASC, nl.created_at ASC`,
    [ymd, `${ymd}T%`],
  );
  return rows.map(mapNutritionLogRow);
}

export interface CreateNutritionLogInput {
  id?: string;
  clientSideId?: string;
  serverId?: string | null;
  foodItemId?: string | null;
  mealSlotId?: string | null;
  recipeId?: string | null;
  loggedAt?: string;
  mealType?: string;
  entryType?: NutritionEntryType | string;
  customFoodName?: string | null;
  recipeNameSnapshot?: string | null;
  quantityG: number;
  caloriesConsumed: number;
  proteinConsumed?: number | null;
  carbsConsumed?: number | null;
  fatConsumed?: number | null;
  fiberConsumed?: number | null;
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
}

export function createNutritionLog(
  input: CreateNutritionLogInput,
  db: SQLiteExecutor = getDatabase(),
): LocalNutritionLogRecord {
  const now = new Date().toISOString();
  const id = input.id?.trim() || generateUuid();
  const clientSideId = input.clientSideId?.trim() || id;
  const resolvedFoodId = resolveFoodIdForFk(input.foodItemId, db);
  const resolvedSlot = resolveMealSlotForFk(input.mealSlotId, input.mealType, db);
  const resolvedRecipeId = resolveRecipeIdForFk(input.recipeId, db);

  const mealType =
    (typeof input.mealType === 'string' && input.mealType.trim()) ||
    resolvedSlot.name ||
    'SNACK';
  const entryType =
    (typeof input.entryType === 'string' && input.entryType.trim()) ||
    (resolvedRecipeId ? 'RECIPE' : resolvedFoodId ? 'FOOD_ITEM' : 'QUICK_ADD');

  const loggedAt =
    typeof input.loggedAt === 'string' && input.loggedAt.trim()
      ? input.loggedAt.trim()
      : now;
  const quantityG = Math.max(0.1, Number(input.quantityG) || 0);
  const caloriesConsumed = Math.max(0, Number(input.caloriesConsumed) || 0);
  const proteinConsumed =
    input.proteinConsumed === undefined || input.proteinConsumed === null
      ? null
      : Math.max(0, Number(input.proteinConsumed) || 0);
  const carbsConsumed =
    input.carbsConsumed === undefined || input.carbsConsumed === null
      ? null
      : Math.max(0, Number(input.carbsConsumed) || 0);
  const fatConsumed =
    input.fatConsumed === undefined || input.fatConsumed === null
      ? null
      : Math.max(0, Number(input.fatConsumed) || 0);
  const fiberConsumed =
    input.fiberConsumed === undefined || input.fiberConsumed === null
      ? null
      : Math.max(0, Number(input.fiberConsumed) || 0);

  const syncStatus = input.syncStatus ?? 'LOCAL_ONLY';

  db.runSync(
    `INSERT INTO local_nutrition_logs (
      id, client_side_id, server_id, food_item_id, meal_slot_id, recipe_id,
      logged_at, meal_type, entry_type, custom_food_name, recipe_name_snapshot,
      quantity_g, calories_consumed, protein_consumed, carbs_consumed, fat_consumed, fiber_consumed,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      food_item_id = excluded.food_item_id,
      meal_slot_id = excluded.meal_slot_id,
      recipe_id = excluded.recipe_id,
      logged_at = excluded.logged_at,
      meal_type = excluded.meal_type,
      entry_type = excluded.entry_type,
      custom_food_name = excluded.custom_food_name,
      recipe_name_snapshot = excluded.recipe_name_snapshot,
      quantity_g = excluded.quantity_g,
      calories_consumed = excluded.calories_consumed,
      protein_consumed = excluded.protein_consumed,
      carbs_consumed = excluded.carbs_consumed,
      fat_consumed = excluded.fat_consumed,
      fiber_consumed = excluded.fiber_consumed,
      sync_status = excluded.sync_status,
      client_updated_at = excluded.client_updated_at,
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      id,
      clientSideId,
      input.serverId ?? null,
      resolvedFoodId,
      resolvedSlot.id,
      resolvedRecipeId,
      loggedAt,
      mealType,
      entryType,
      input.customFoodName?.trim() || null,
      input.recipeNameSnapshot?.trim() || null,
      quantityG,
      Math.round(caloriesConsumed),
      proteinConsumed !== null ? Math.round(proteinConsumed * 10) / 10 : null,
      carbsConsumed !== null ? Math.round(carbsConsumed * 10) / 10 : null,
      fatConsumed !== null ? Math.round(fatConsumed * 10) / 10 : null,
      fiberConsumed !== null ? Math.round(fiberConsumed * 10) / 10 : null,
      syncStatus,
      now,
      now,
      now,
    ],
  );

  const row = db.getFirstSync<RawNutritionLogRow>(`${LOG_SELECT_JOIN} WHERE nl.id = ?`, [id]);
  return mapNutritionLogRow(row!);
}

export function softDeleteNutritionLog(
  id: string,
  deletedAt = new Date().toISOString(),
  db: SQLiteExecutor = getDatabase(),
): LocalNutritionLogRecord | null {
  const existing = db.getFirstSync<RawNutritionLogRow>(
    `${LOG_SELECT_JOIN} WHERE nl.id = ? OR nl.client_side_id = ? LIMIT 1`,
    [id, id],
  );
  if (!existing) return null;

  const nextSyncStatus = existing.server_id ? 'PENDING' : 'LOCAL_ONLY';
  db.runSync(
    `UPDATE local_nutrition_logs
     SET deleted_at = ?,
         updated_at = ?,
         client_updated_at = ?,
         sync_status = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, deletedAt, nextSyncStatus, existing.id],
  );

  const updated = db.getFirstSync<RawNutritionLogRow>(
    `${LOG_SELECT_JOIN} WHERE nl.id = ?`,
    [existing.id],
  );
  return updated ? mapNutritionLogRow(updated) : null;
}

export interface DailyNutritionMealSlotSummary {
  id: string;
  name: string;
  slotOrder: number;
  isActive: boolean;
  logs: LocalNutritionLogRecord[];
  totals: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber: number | null;
  };
}

export interface DailyNutritionTargetsSummary extends TdeeEngineResult {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  profileIncomplete: boolean;
}

export interface DailyNutritionSummaryResult {
  date: string;
  consumed: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber: number | null;
    isFiberIncomplete: boolean;
    fiberDisplay: string;
    totalEntries: number;
  };
  burnedCalories: number;
  targets: DailyNutritionTargetsSummary;
  balance: DailyCalorieBalanceResult;
  fiberSummary: DailyFiberSummaryResult;
  mealSlots: DailyNutritionMealSlotSummary[];
  unassignedLogs: LocalNutritionLogRecord[];
}

export function getDailyNutritionSummary(
  dateStr?: string,
  db: SQLiteExecutor = getDatabase(),
): DailyNutritionSummaryResult {
  const ymd = extractYmd(dateStr);
  const logs = listNutritionLogsByDate(ymd, db);
  const slots = listMealSlots(db);
  const settings = getSettings(db);
  const profile = getProfile(db);
  const latestMeasurement = getLatestMeasurement(undefined, db);

  let totalCalories = 0;
  let totalProtein = 0;
  let totalCarbs = 0;
  let totalFat = 0;

  for (const log of logs) {
    totalCalories += log.caloriesConsumed || 0;
    totalProtein += log.proteinConsumed || 0;
    totalCarbs += log.carbsConsumed || 0;
    totalFat += log.fatConsumed || 0;
  }

  const fiberSummary = calculateDailyFiberSummary({
    logs: logs.map((l) => ({ fiberConsumed: l.fiberConsumed })),
  });

  const burnedRow = db.getFirstSync<{ total_burned: number | null }>(
    `SELECT COALESCE(SUM(COALESCE(manual_calories_burned, calories_burned, 0)), 0) AS total_burned
     FROM local_workout_logs
     WHERE deleted_at IS NULL
       AND (date = ? OR date LIKE ?)`,
    [ymd, `${ymd}T%`],
  );
  const burnedCalories = Math.max(0, Math.round(Number(burnedRow?.total_burned ?? 0)));

  const profileIncomplete =
    latestMeasurement?.weightKg == null || profile.heightCm == null || profile.sex == null;

  const normalizedGoalType: 'CUT' | 'MAINTENANCE' | 'BULK' =
    settings.goalType === 'CUT' || settings.goalType === 'BULK' ? settings.goalType : 'MAINTENANCE';
  const normalizedTargetMode: 'AUTO' | 'MANUAL' =
    settings.targetMode === 'MANUAL' ? 'MANUAL' : 'AUTO';

  const engineTargets = calculateNutritionalTargets({
    weightKg: latestMeasurement?.weightKg ?? 70,
    heightCm: profile.heightCm ?? 170,
    birthDate: profile.birthDate,
    sex: profile.sex ?? 'M',
    lifestyleMultiplier: profile.lifestyleMultiplier,
    goalType: normalizedGoalType,
    targetMode: normalizedTargetMode,
    deficitPct: settings.deficitPct,
    surplusPct: settings.surplusPct,
    proteinPerKg: settings.proteinPerKg,
    fatPct: settings.fatPct,
    isPregnant: settings.isPregnant,
    isLactating: settings.isLactating,
    manualTargets: {
      targetCalories: settings.targetCalories,
      targetProteinG: settings.targetProteinG,
      targetCarbsG: settings.targetCarbsG,
      targetFatG: settings.targetFatG,
      targetFiberG: settings.targetFiberG,
    },
  });

  const targets: DailyNutritionTargetsSummary = {
    ...engineTargets,
    calories: engineTargets.targetCalories,
    proteinG: engineTargets.targetProteinG,
    carbsG: engineTargets.targetCarbsG,
    fatG: engineTargets.targetFatG,
    fiberG: engineTargets.targetFiberG,
    profileIncomplete,
  };

  const eatenCalories = Math.round(totalCalories);
  const balance = calculateDailyCalorieBalance({
    targetCalories: engineTargets.targetCalories,
    baseTdee: engineTargets.baseTdee,
    eatenCalories,
    burnedCalories,
    calorieBalanceMode: settings.calorieBalanceMode === 'ACTIVE' ? 'ACTIVE' : 'SIMPLE',
    burnedCalorieRecoveryPct: settings.burnedCalorieRecoveryPct,
    isSpecialGroup: engineTargets.isSpecialGroup,
    isAgeKnown: engineTargets.isAgeKnown,
  });

  const logsBySlotId = new Map<string, LocalNutritionLogRecord[]>();
  for (const slot of slots) {
    logsBySlotId.set(slot.id, []);
  }

  const unassignedLogs: LocalNutritionLogRecord[] = [];
  for (const log of logs) {
    if (log.mealSlotId && logsBySlotId.has(log.mealSlotId)) {
      logsBySlotId.get(log.mealSlotId)!.push(log);
      continue;
    }

    const matchedByName = slots.find(
      (s) => s.name.trim().toLowerCase() === log.mealType.trim().toLowerCase(),
    );
    if (matchedByName) {
      logsBySlotId.get(matchedByName.id)!.push(log);
    } else {
      unassignedLogs.push(log);
    }
  }

  const mealSlots: DailyNutritionMealSlotSummary[] = slots.map((slot) => {
    const slotLogs = logsBySlotId.get(slot.id) ?? [];
    let sCal = 0;
    let sPro = 0;
    let sCarbs = 0;
    let sFat = 0;
    let sFiber = 0;
    let missingFiber = false;

    for (const l of slotLogs) {
      sCal += l.caloriesConsumed || 0;
      sPro += l.proteinConsumed || 0;
      sCarbs += l.carbsConsumed || 0;
      sFat += l.fatConsumed || 0;
      if (l.fiberConsumed === null || l.fiberConsumed === undefined) {
        missingFiber = true;
      } else {
        sFiber += l.fiberConsumed;
      }
    }

    return {
      id: slot.id,
      name: slot.name,
      slotOrder: slot.slotOrder,
      isActive: slot.isActive,
      logs: slotLogs,
      totals: {
        calories: Math.round(sCal),
        protein: Math.round(sPro * 10) / 10,
        carbs: Math.round(sCarbs * 10) / 10,
        fat: Math.round(sFat * 10) / 10,
        fiber: slotLogs.length === 0 ? 0 : missingFiber ? null : Math.round(sFiber * 10) / 10,
      },
    };
  });

  return {
    date: ymd,
    consumed: {
      calories: eatenCalories,
      protein: Math.round(totalProtein * 10) / 10,
      carbs: Math.round(totalCarbs * 10) / 10,
      fat: Math.round(totalFat * 10) / 10,
      fiber: fiberSummary.totalFiberG,
      isFiberIncomplete: fiberSummary.isFiberIncomplete,
      fiberDisplay: fiberSummary.displayValue,
      totalEntries: logs.length,
    },
    burnedCalories,
    targets,
    balance,
    fiberSummary,
    mealSlots,
    unassignedLogs,
  };
}

export function listUnsyncedNutritionLogs(
  db: SQLiteExecutor = getDatabase(),
): LocalNutritionLogRecord[] {
  const rows = db.getAllSync<RawNutritionLogRow>(
    `${LOG_SELECT_JOIN}
     WHERE nl.sync_status IN ('LOCAL_ONLY', 'PENDING')
       AND nl.deleted_at IS NULL
     ORDER BY nl.logged_at ASC, nl.created_at ASC`,
  );
  return rows.map(mapNutritionLogRow);
}

export function markNutritionLogSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_nutrition_logs
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId],
  );
}

export function upsertNutritionLogFromServer(
  serverLog: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalNutritionLogRecord | null {
  if (!serverLog || typeof serverLog !== 'object') return null;
  const serverId =
    typeof serverLog.id === 'string' && serverLog.id.trim() ? serverLog.id.trim() : null;
  const cid =
    typeof serverLog.clientSideId === 'string' && serverLog.clientSideId.trim()
      ? serverLog.clientSideId.trim()
      : null;
  if (!serverId && !cid) return null;

  const lookupId = cid ?? serverId!;
  const existing = db.getFirstSync<RawNutritionLogRow>(
    `SELECT * FROM local_nutrition_logs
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
        `UPDATE local_nutrition_logs
         SET deleted_at = ?, sync_status = 'SYNCED', server_id = COALESCE(?, server_id), updated_at = ?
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
      return mapNutritionLogRow(existing);
    }
  }

  const now = new Date().toISOString();
  const targetId = existing?.id || cid || serverId!;
  const resolvedFoodId = resolveFoodIdForFk(serverLog.foodItemId, db);
  const resolvedSlot = resolveMealSlotForFk(serverLog.mealSlotId, serverLog.mealType, db);
  const resolvedRecipeId = resolveRecipeIdForFk(serverLog.recipeId, db);

  const toNum = (val: unknown, fallback = 0): number => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const toOpt = (val: unknown): number | null => {
    if (val === undefined || val === null || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  db.runSync(
    `INSERT INTO local_nutrition_logs (
      id, client_side_id, server_id, food_item_id, meal_slot_id, recipe_id,
      logged_at, meal_type, entry_type, custom_food_name, recipe_name_snapshot,
      quantity_g, calories_consumed, protein_consumed, carbs_consumed, fat_consumed, fiber_consumed,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_nutrition_logs.client_side_id),
      server_id = COALESCE(excluded.server_id, local_nutrition_logs.server_id),
      food_item_id = excluded.food_item_id,
      meal_slot_id = excluded.meal_slot_id,
      recipe_id = excluded.recipe_id,
      logged_at = excluded.logged_at,
      meal_type = excluded.meal_type,
      entry_type = excluded.entry_type,
      custom_food_name = excluded.custom_food_name,
      recipe_name_snapshot = excluded.recipe_name_snapshot,
      quantity_g = excluded.quantity_g,
      calories_consumed = excluded.calories_consumed,
      protein_consumed = excluded.protein_consumed,
      carbs_consumed = excluded.carbs_consumed,
      fat_consumed = excluded.fat_consumed,
      fiber_consumed = excluded.fiber_consumed,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_nutrition_logs.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      resolvedFoodId,
      resolvedSlot.id,
      resolvedRecipeId,
      typeof serverLog.loggedAt === 'string' && serverLog.loggedAt.trim()
        ? serverLog.loggedAt.trim()
        : now,
      typeof serverLog.mealType === 'string' && serverLog.mealType.trim()
        ? serverLog.mealType.trim()
        : resolvedSlot.name || 'SNACK',
      typeof serverLog.entryType === 'string' && serverLog.entryType.trim()
        ? serverLog.entryType.trim()
        : resolvedRecipeId
          ? 'RECIPE'
          : resolvedFoodId
            ? 'FOOD_ITEM'
            : 'QUICK_ADD',
      typeof serverLog.customFoodName === 'string' ? serverLog.customFoodName : null,
      typeof serverLog.recipeNameSnapshot === 'string' ? serverLog.recipeNameSnapshot : null,
      Math.max(0.1, toNum(serverLog.quantityG, 100)),
      Math.round(toNum(serverLog.caloriesConsumed, 0)),
      toOpt(serverLog.proteinConsumed),
      toOpt(serverLog.carbsConsumed),
      toOpt(serverLog.fatConsumed),
      toOpt(serverLog.fiberConsumed),
      incomingTs ?? existing?.client_updated_at ?? null,
      typeof serverLog.createdAt === 'string' ? serverLog.createdAt : existing?.created_at ?? now,
      incomingTs ?? now,
    ],
  );

  const saved = db.getFirstSync<RawNutritionLogRow>(
    `${LOG_SELECT_JOIN} WHERE nl.id = ?`,
    [targetId],
  );
  return saved ? mapNutritionLogRow(saved) : null;
}
