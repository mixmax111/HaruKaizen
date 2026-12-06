import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteExecutor } from './client';
import { getSyncState, setSyncState } from './repositories/syncStateRepository';
import { ensureDefaultSettingsRow, upsertSettingsFromServer } from './repositories/settingsRepository';
import { generateUuid } from '../utils/uuid';

export const LEGACY_MIGRATION_DONE_KEY = 'legacy_async_migration_v1_done';

export const LEGACY_ASYNC_KEYS = {
  OFFLINE_OUTBOX: '@harukaizen:offline_outbox_v1',
  WINNER_RECORDS: '@harukaizen:synced_winner_records_v1',
  SYNC_PULL_CURSOR: '@harukaizen:sync_pull_cursor',
  PULLED_SNAPSHOT: '@harukaizen:pulled_snapshot',
  SYNC_STORE: 'harukaizen_offline_sync_store_v1',
  THEME: '@harukaizen:theme',
  RECENT_FOODS: '@harukaizen:recent_scanned_foods',
} as const;

export interface LegacyStorageReader {
  getItem(key: string): Promise<string | null>;
}

export interface LegacyMigrationResult {
  migrated: boolean;
  alreadyMigrated: boolean;
  error?: string;
  migratedCounts: {
    outbox: number;
    mealSlots: number;
    foodItems: number;
    recipes: number;
    nutritionLogs: number;
    measurements: number;
    workoutPlans: number;
    workoutLogs: number;
    progressMedia: number;
  };
}

function safeJsonParse<T>(raw: string | null): T | null {
  if (!raw || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function normalizeOptionalText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function toFiniteInt(value: unknown, fallback: number): number {
  return Math.trunc(toFiniteNumber(value, fallback));
}

function toNullableFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toNullableFiniteInt(value: unknown): number | null {
  const num = toNullableFiniteNumber(value);
  return num === null ? null : Math.trunc(num);
}

/**
 * One-shot idempotent migration from legacy AsyncStorage keys into SQLite tables.
 * Guarded inside a SQLite transaction via `sync_state.legacy_async_migration_v1_done = '1'`.
 */
export async function migrateLegacyAsyncStorage(
  db: SQLiteExecutor,
  storage: LegacyStorageReader = AsyncStorage,
): Promise<LegacyMigrationResult> {
  const emptyCounts = {
    outbox: 0,
    mealSlots: 0,
    foodItems: 0,
    recipes: 0,
    nutritionLogs: 0,
    measurements: 0,
    workoutPlans: 0,
    workoutLogs: 0,
    progressMedia: 0,
  };

  if (getSyncState(LEGACY_MIGRATION_DONE_KEY, db) === '1') {
    return { migrated: false, alreadyMigrated: true, migratedCounts: emptyCounts };
  }

  let outboxRaw: string | null = null;
  let winnersRaw: string | null = null;
  let pullCursorRaw: string | null = null;
  let snapshotRaw: string | null = null;
  let syncStoreRaw: string | null = null;
  let themeRaw: string | null = null;
  let recentFoodsRaw: string | null = null;

  try {
    [
      outboxRaw,
      winnersRaw,
      pullCursorRaw,
      snapshotRaw,
      syncStoreRaw,
      themeRaw,
      recentFoodsRaw,
    ] = await Promise.all([
      storage.getItem(LEGACY_ASYNC_KEYS.OFFLINE_OUTBOX),
      storage.getItem(LEGACY_ASYNC_KEYS.WINNER_RECORDS),
      storage.getItem(LEGACY_ASYNC_KEYS.SYNC_PULL_CURSOR),
      storage.getItem(LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT),
      storage.getItem(LEGACY_ASYNC_KEYS.SYNC_STORE),
      storage.getItem(LEGACY_ASYNC_KEYS.THEME),
      storage.getItem(LEGACY_ASYNC_KEYS.RECENT_FOODS),
    ]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[LegacyMigration] Impossibile leggere AsyncStorage (migrazione rimandata):', err);
    return {
      migrated: false,
      alreadyMigrated: false,
      error: message,
      migratedCounts: emptyCounts,
    };
  }

  const now = new Date().toISOString();
  const counts = { ...emptyCounts };
  let skippedAlreadyDoneInTxn = false;

  db.withTransactionSync(() => {
    if (getSyncState(LEGACY_MIGRATION_DONE_KEY, db) === '1') {
      skippedAlreadyDoneInTxn = true;
      return;
    }

    // 1. @harukaizen:offline_outbox_v1 -> outbox_mutations
    const parsedOutbox = safeJsonParse<any[]>(outboxRaw);
    if (Array.isArray(parsedOutbox)) {
      for (const item of parsedOutbox) {
        if (!item || typeof item !== 'object') continue;
        const clientSideId = normalizeOptionalText(item.id);
        const mutationType = normalizeOptionalText(item.type);
        if (!clientSideId || !mutationType) continue;
        const ts =
          normalizeOptionalText(item.timestamp) ??
          normalizeOptionalText(item.payload?.clientUpdatedAt) ??
          now;
        const lastError =
          normalizeOptionalText(item.lastError) ??
          (item.lastError != null && typeof item.lastError !== 'string'
            ? String(item.lastError)
            : null);
        const res = db.runSync(
          `INSERT OR IGNORE INTO outbox_mutations (
            id, client_side_id, mutation_type, payload_json, status,
            retry_count, last_error, client_updated_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?)`,
          [
            clientSideId,
            clientSideId,
            mutationType,
            JSON.stringify(item.payload && typeof item.payload === 'object' ? item.payload : {}),
            Math.max(0, toFiniteInt(item.retryCount, 0)),
            lastError,
            ts,
            ts,
            now,
          ],
        );
        counts.outbox += res.changes;
      }
    }

    // 2. harukaizen_offline_sync_store_v1 -> outbox_mutations / local_progress_media / sync_state
    const parsedSyncStore = safeJsonParse<{
      workoutQueue?: any[];
      nutritionQueue?: any[];
      photoQueue?: any[];
      lastSyncAt?: string | null;
    }>(syncStoreRaw);

    if (parsedSyncStore && typeof parsedSyncStore === 'object') {
      if (Array.isArray(parsedSyncStore.workoutQueue)) {
        for (const w of parsedSyncStore.workoutQueue) {
          if (!w || typeof w !== 'object') continue;
          const cid = normalizeOptionalText(w.clientSyncId);
          if (!cid) continue;
          const ts = normalizeOptionalText(w.clientCapturedAt) ?? now;
          const res = db.runSync(
            `INSERT OR IGNORE INTO outbox_mutations (
              id, client_side_id, mutation_type, payload_json, status,
              retry_count, last_error, client_updated_at, created_at, updated_at
            ) VALUES (?, ?, 'CREATE_WORKOUT_LOG', ?, 'PENDING', ?, NULL, ?, ?, ?)`,
            [cid, cid, JSON.stringify(w), Math.max(0, toFiniteInt(w.retryCount, 0)), ts, ts, now],
          );
          counts.outbox += res.changes;
        }
      }

      if (Array.isArray(parsedSyncStore.nutritionQueue)) {
        for (const n of parsedSyncStore.nutritionQueue) {
          if (!n || typeof n !== 'object') continue;
          const cid = normalizeOptionalText(n.clientSyncId);
          if (!cid) continue;
          const ts =
            normalizeOptionalText(n.clientUpdatedAt) ??
            normalizeOptionalText(n.clientCapturedAt) ??
            now;
          const res = db.runSync(
            `INSERT OR IGNORE INTO outbox_mutations (
              id, client_side_id, mutation_type, payload_json, status,
              retry_count, last_error, client_updated_at, created_at, updated_at
            ) VALUES (?, ?, 'CREATE_NUTRITION_LOG', ?, 'PENDING', ?, NULL, ?, ?, ?)`,
            [cid, cid, JSON.stringify(n), Math.max(0, toFiniteInt(n.retryCount, 0)), ts, ts, now],
          );
          counts.outbox += res.changes;
        }
      }

      if (Array.isArray(parsedSyncStore.photoQueue)) {
        for (const p of parsedSyncStore.photoQueue) {
          if (!p || typeof p !== 'object') continue;
          const cid = normalizeOptionalText(p.clientSyncId);
          if (!cid) continue;
          const capturedAt = normalizeOptionalText(p.clientCapturedAt) ?? now;
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_progress_media (
              id, client_side_id, server_id, local_file_uri, remote_media_url,
              media_type, category, weight_kg, notes, captured_at,
              sync_status, client_updated_at, created_at, deleted_at
            ) VALUES (?, ?, NULL, ?, NULL, 'image', ?, ?, ?, ?, 'PENDING', ?, ?, NULL)`,
            [
              cid,
              cid,
              normalizeOptionalText(p.localFileUri),
              normalizeOptionalText(p.category),
              toNullableFiniteNumber(p.weightKg),
              normalizeOptionalText(p.notes),
              capturedAt,
              capturedAt,
              now,
            ],
          );
          counts.progressMedia += res.changes;
        }
      }

      if (typeof parsedSyncStore.lastSyncAt === 'string' && parsedSyncStore.lastSyncAt.trim()) {
        setSyncState('last_sync_at', parsedSyncStore.lastSyncAt, db);
      }
    }

    // 3. Winner records, sync cursor, recent scanned foods
    if (winnersRaw && safeJsonParse(winnersRaw)) {
      setSyncState('synced_winner_records_v1', winnersRaw, db);
    }

    if (pullCursorRaw && pullCursorRaw.trim()) {
      setSyncState('last_pulled_at', pullCursorRaw.trim(), db);
    }

    if (recentFoodsRaw && safeJsonParse(recentFoodsRaw)) {
      setSyncState('recent_scanned_foods', recentFoodsRaw, db);
    }

    // 4. @harukaizen:pulled_snapshot -> relational hydration
    const snapshot = safeJsonParse<Record<string, any>>(snapshotRaw);
    if (snapshot && typeof snapshot === 'object') {
      setSyncState('pulled_snapshot_v1', snapshotRaw, db);

      if (snapshot.settings && typeof snapshot.settings === 'object') {
        upsertSettingsFromServer(snapshot.settings, db);
      }

      const validMealSlots = Array.isArray(snapshot.mealSlots)
        ? snapshot.mealSlots.filter(
            (slot) =>
              slot &&
              typeof slot === 'object' &&
              normalizeOptionalText(slot.id) !== null &&
              normalizeOptionalText(slot.name) !== null,
          )
        : [];
      const hasActiveServerMealSlots = validMealSlots.some(
        (slot) => !normalizeOptionalText(slot.deletedAt) && slot.isActive !== false,
      );

      // Remove unreferenced local seed slots BEFORE inserting server slots so matching clientSideIds do not collide
      if (hasActiveServerMealSlots) {
        db.runSync(
          `DELETE FROM local_meal_slots
           WHERE id LIKE 'seed-slot-%'
             AND server_id IS NULL
             AND NOT EXISTS (
               SELECT 1 FROM local_nutrition_logs nl
               WHERE nl.meal_slot_id = local_meal_slots.id
             )`,
        );
      }

      for (const slot of validMealSlots) {
        const id = normalizeOptionalText(slot.id)!;
        const name = normalizeOptionalText(slot.name)!;
        const clientSideId = normalizeOptionalText(slot.clientSideId);

        if (clientSideId) {
          // If a referenced seed-slot-* row holds this colliding client_side_id, free it while keeping logs intact
          db.runSync(
            `UPDATE local_meal_slots
             SET client_side_id = NULL
             WHERE id LIKE 'seed-slot-%'
               AND server_id IS NULL
               AND client_side_id = ?
               AND id != ?`,
            [clientSideId, id],
          );
        }

        const res = db.runSync(
          `INSERT OR IGNORE INTO local_meal_slots (
            id, client_side_id, server_id, name, slot_order, is_active,
            sync_status, client_updated_at, created_at, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
          [
            id,
            clientSideId,
            id,
            name,
            toFiniteInt(slot.slotOrder, 0),
            slot.isActive === false ? 0 : 1,
            normalizeOptionalText(slot.clientUpdatedAt),
            normalizeOptionalText(slot.createdAt) ?? now,
            normalizeOptionalText(slot.updatedAt) ?? now,
            normalizeOptionalText(slot.deletedAt),
          ],
        );
        counts.mealSlots += res.changes;
      }

      if (Array.isArray(snapshot.foodItems)) {
        for (const food of snapshot.foodItems) {
          if (!food || typeof food !== 'object') continue;
          const id = normalizeOptionalText(food.id);
          const name = normalizeOptionalText(food.name);
          if (!id || !name) continue;
          const brand = normalizeOptionalText(food.brand);
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_food_items (
              id, client_side_id, server_id, name, brand, barcode,
              calories_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sodium_100g,
              serving_size_g, is_verified, is_user_edited, based_on_id, source,
              fetched_at, external_id, sync_status, client_updated_at,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              id,
              normalizeOptionalText(food.clientSideId),
              id,
              name.normalize('NFC'),
              brand ? brand.normalize('NFC') : null,
              normalizeOptionalText(food.barcode),
              toFiniteNumber(food.calories100g, 0),
              toFiniteNumber(food.protein100g, 0),
              toFiniteNumber(food.carbs100g, 0),
              toFiniteNumber(food.fat100g, 0),
              toNullableFiniteNumber(food.fiber100g),
              toNullableFiniteNumber(food.sodium100g),
              toNullableFiniteNumber(food.servingSizeG),
              food.isVerified ? 1 : 0,
              food.isUserEdited ? 1 : 0,
              normalizeOptionalText(food.basedOnId),
              normalizeOptionalText(food.source) ?? 'LOCAL',
              normalizeOptionalText(food.fetchedAt),
              normalizeOptionalText(food.externalId),
              normalizeOptionalText(food.clientUpdatedAt),
              normalizeOptionalText(food.createdAt) ?? now,
              normalizeOptionalText(food.updatedAt) ?? now,
              normalizeOptionalText(food.deletedAt),
            ],
          );
          counts.foodItems += res.changes;
        }
      }

      if (Array.isArray(snapshot.recipes)) {
        for (const recipe of snapshot.recipes) {
          if (!recipe || typeof recipe !== 'object') continue;
          const id = normalizeOptionalText(recipe.id);
          const name = normalizeOptionalText(recipe.name);
          if (!id || !name) continue;
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_recipes (
              id, client_side_id, server_id, name, default_servings,
              finished_weight_g, notes, sync_status, client_updated_at,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              id,
              normalizeOptionalText(recipe.clientSideId),
              id,
              name,
              toFiniteNumber(recipe.defaultServings, 1),
              toNullableFiniteNumber(recipe.finishedWeightG),
              normalizeOptionalText(recipe.notes),
              normalizeOptionalText(recipe.clientUpdatedAt),
              normalizeOptionalText(recipe.createdAt) ?? now,
              normalizeOptionalText(recipe.updatedAt) ?? now,
              normalizeOptionalText(recipe.deletedAt),
            ],
          );
          counts.recipes += res.changes;

          if (res.changes > 0 && Array.isArray(recipe.ingredients)) {
            for (const ing of recipe.ingredients) {
              if (!ing || typeof ing !== 'object') continue;
              const ingId = normalizeOptionalText(ing.id) ?? generateUuid();
              const candidateFoodId = normalizeOptionalText(ing.foodItemId);
              const foodExists = candidateFoodId
                ? db.getFirstSync<{ id: string }>(
                    `SELECT id FROM local_food_items WHERE id = ? LIMIT 1`,
                    [candidateFoodId],
                  )
                : null;
              db.runSync(
                `INSERT OR IGNORE INTO local_recipe_ingredients (
                  id, recipe_id, food_item_id, food_item_client_side_id, food_name_snapshot,
                  quantity, unit, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  ingId,
                  id,
                  foodExists ? candidateFoodId : null,
                  normalizeOptionalText(ing.foodItemClientSideId),
                  normalizeOptionalText(ing.foodItem?.name) ??
                    normalizeOptionalText(ing.foodItemName),
                  toFiniteNumber(ing.quantity, 100),
                  normalizeOptionalText(ing.unit) ?? 'g',
                  normalizeOptionalText(ing.createdAt) ?? now,
                  normalizeOptionalText(ing.updatedAt) ?? now,
                ],
              );
            }
          }
        }
      }

      if (Array.isArray(snapshot.nutritionLogs)) {
        for (const log of snapshot.nutritionLogs) {
          if (!log || typeof log !== 'object') continue;
          const id = normalizeOptionalText(log.id);
          if (!id) continue;
          const rawFoodId = normalizeOptionalText(log.foodItemId);
          const rawSlotId = normalizeOptionalText(log.mealSlotId);
          const rawRecipeId = normalizeOptionalText(log.recipeId);
          const foodId =
            rawFoodId &&
            db.getFirstSync<{ id: string }>(
              `SELECT id FROM local_food_items WHERE id = ? LIMIT 1`,
              [rawFoodId],
            )
              ? rawFoodId
              : null;
          const slotId =
            rawSlotId &&
            db.getFirstSync<{ id: string }>(
              `SELECT id FROM local_meal_slots WHERE id = ? LIMIT 1`,
              [rawSlotId],
            )
              ? rawSlotId
              : null;
          const recipeId =
            rawRecipeId &&
            db.getFirstSync<{ id: string }>(
              `SELECT id FROM local_recipes WHERE id = ? LIMIT 1`,
              [rawRecipeId],
            )
              ? rawRecipeId
              : null;

          const res = db.runSync(
            `INSERT OR IGNORE INTO local_nutrition_logs (
              id, client_side_id, server_id, food_item_id, meal_slot_id, recipe_id,
              logged_at, meal_type, entry_type, custom_food_name, recipe_name_snapshot,
              quantity_g, calories_consumed, protein_consumed, carbs_consumed,
              fat_consumed, fiber_consumed, sync_status, client_updated_at,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              id,
              normalizeOptionalText(log.clientSideId),
              id,
              foodId,
              slotId,
              recipeId,
              normalizeOptionalText(log.loggedAt) ?? now,
              normalizeOptionalText(log.mealType) ?? 'LUNCH',
              normalizeOptionalText(log.entryType) ?? 'FOOD_ITEM',
              normalizeOptionalText(log.customFoodName),
              normalizeOptionalText(log.recipeNameSnapshot),
              toFiniteNumber(log.quantityG, 100),
              toFiniteNumber(log.caloriesConsumed, 0),
              toNullableFiniteNumber(log.proteinConsumed),
              toNullableFiniteNumber(log.carbsConsumed),
              toNullableFiniteNumber(log.fatConsumed),
              toNullableFiniteNumber(log.fiberConsumed),
              normalizeOptionalText(log.clientUpdatedAt),
              normalizeOptionalText(log.createdAt) ?? now,
              normalizeOptionalText(log.updatedAt) ?? now,
              normalizeOptionalText(log.deletedAt),
            ],
          );
          counts.nutritionLogs += res.changes;
        }
      }

      if (Array.isArray(snapshot.measurements)) {
        for (const m of snapshot.measurements) {
          if (!m || typeof m !== 'object') continue;
          const id = normalizeOptionalText(m.id);
          const weightKg = toNullableFiniteNumber(m.weightKg);
          if (!id || weightKg === null) continue;
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_measurements (
              id, client_side_id, server_id, weight_kg, body_fat_percentage,
              chest_cm, arms_cm, waist_cm, legs_cm, recorded_at,
              sync_status, client_updated_at, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              id,
              normalizeOptionalText(m.clientSideId),
              id,
              weightKg,
              toNullableFiniteNumber(m.bodyFatPercentage),
              toNullableFiniteNumber(m.chestCm),
              toNullableFiniteNumber(m.armsCm),
              toNullableFiniteNumber(m.waistCm),
              toNullableFiniteNumber(m.legsCm),
              normalizeOptionalText(m.recordedAt) ?? now,
              normalizeOptionalText(m.clientUpdatedAt),
              normalizeOptionalText(m.createdAt) ?? now,
              normalizeOptionalText(m.updatedAt) ?? now,
              normalizeOptionalText(m.deletedAt),
            ],
          );
          counts.measurements += res.changes;
        }
      }

      if (Array.isArray(snapshot.workoutPlans)) {
        for (const plan of snapshot.workoutPlans) {
          if (!plan || typeof plan !== 'object') continue;
          const planId = normalizeOptionalText(plan.id);
          const planName = normalizeOptionalText(plan.name);
          if (!planId || !planName) continue;
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_workout_plans (
              id, client_side_id, server_id, name, origin, is_ai_isolated,
              ai_reasoning, clinical_warning, is_active, is_public,
              sync_status, client_updated_at, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              planId,
              normalizeOptionalText(plan.clientSideId),
              planId,
              planName,
              normalizeOptionalText(plan.origin) ?? 'USER',
              plan.isAiIsolated ? 1 : 0,
              normalizeOptionalText(plan.aiReasoning),
              normalizeOptionalText(plan.clinicalWarning),
              plan.isActive === false ? 0 : 1,
              plan.isPublic ? 1 : 0,
              normalizeOptionalText(plan.clientUpdatedAt),
              normalizeOptionalText(plan.createdAt) ?? now,
              normalizeOptionalText(plan.updatedAt) ?? now,
              normalizeOptionalText(plan.deletedAt),
            ],
          );
          counts.workoutPlans += res.changes;

          const days = Array.isArray(plan.workoutDays)
            ? plan.workoutDays
            : Array.isArray(plan.days)
            ? plan.days
            : [];

          if (res.changes > 0) {
            for (const day of days) {
              if (!day || typeof day !== 'object') continue;
              const dayId = normalizeOptionalText(day.id);
              const dayName = normalizeOptionalText(day.name);
              if (!dayId || !dayName) continue;
              db.runSync(
                `INSERT OR IGNORE INTO local_workout_days (
                  id, workout_plan_id, server_id, name, order_index, day_order
                ) VALUES (?, ?, ?, ?, ?, ?)`,
                [
                  dayId,
                  planId,
                  dayId,
                  dayName,
                  toFiniteInt(day.orderIndex, 1),
                  toNullableFiniteInt(day.dayOrder),
                ],
              );

              const dayExs = Array.isArray(day.exercises)
                ? day.exercises
                : Array.isArray(day.workoutDayExercises)
                ? day.workoutDayExercises
                : [];
              for (const dex of dayExs) {
                if (!dex || typeof dex !== 'object') continue;
                const dexId = normalizeOptionalText(dex.id);
                const exId = normalizeOptionalText(dex.exerciseId);
                if (!dexId || !exId) continue;
                db.runSync(
                  `INSERT OR IGNORE INTO local_exercises (
                    id, client_side_id, server_id, name, category, equipment,
                    default_met_value, is_verified, sync_status, client_updated_at,
                    created_at, updated_at, deleted_at
                  ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'SYNCED', NULL, ?, ?, NULL)`,
                  [
                    exId,
                    exId,
                    normalizeOptionalText(dex.exercise?.name) ??
                      normalizeOptionalText(dex.name) ??
                      'Esercizio',
                    normalizeOptionalText(dex.exercise?.category) ?? 'CHEST',
                    normalizeOptionalText(dex.exercise?.equipment),
                    toFiniteNumber(dex.exercise?.defaultMetValue, 5.0),
                    dex.exercise?.isVerified ? 1 : 0,
                    now,
                    now,
                  ],
                );
                db.runSync(
                  `INSERT OR IGNORE INTO local_workout_day_exercises (
                    id, workout_day_id, exercise_id, server_id, order_index,
                    sets, reps_target, weight_target, weight_target_kg,
                    rpe_target, rest_seconds, notes
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                  [
                    dexId,
                    dayId,
                    exId,
                    dexId,
                    toFiniteInt(dex.orderIndex, 1),
                    toFiniteInt(dex.sets, 3),
                    normalizeOptionalText(dex.repsTarget) ??
                      (typeof dex.repsTarget === 'number' && Number.isFinite(dex.repsTarget)
                        ? String(dex.repsTarget)
                        : '10'),
                    normalizeOptionalText(dex.weightTarget),
                    toNullableFiniteNumber(dex.weightTargetKg),
                    toNullableFiniteInt(dex.rpeTarget),
                    toFiniteInt(dex.restSeconds, 90),
                    normalizeOptionalText(dex.notes),
                  ],
                );
              }
            }
          }
        }
      }

      if (Array.isArray(snapshot.workoutLogs)) {
        for (const wlog of snapshot.workoutLogs) {
          if (!wlog || typeof wlog !== 'object') continue;
          const logId = normalizeOptionalText(wlog.id);
          if (!logId) continue;
          const rawPlanId = normalizeOptionalText(wlog.planId);
          const planId =
            rawPlanId &&
            db.getFirstSync<{ id: string }>(
              `SELECT id FROM local_workout_plans WHERE id = ? LIMIT 1`,
              [rawPlanId],
            )
              ? rawPlanId
              : null;

          const res = db.runSync(
            `INSERT OR IGNORE INTO local_workout_logs (
              id, client_side_id, server_id, plan_id, date, day_name_snapshot,
              started_at, finished_at, duration_minutes, calories_burned,
              manual_calories_burned, calorie_model_version, gross_calories_burned,
              notes, sync_status, client_updated_at, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              logId,
              normalizeOptionalText(wlog.clientSideId),
              logId,
              planId,
              normalizeOptionalText(wlog.date) ?? normalizeOptionalText(wlog.startedAt) ?? now,
              normalizeOptionalText(wlog.dayNameSnapshot) ?? 'Live Session',
              normalizeOptionalText(wlog.startedAt),
              normalizeOptionalText(wlog.finishedAt),
              toNullableFiniteInt(wlog.durationMinutes),
              toNullableFiniteNumber(wlog.caloriesBurned),
              toNullableFiniteNumber(wlog.manualCaloriesBurned),
              toFiniteInt(wlog.calorieModelVersion, 1),
              toNullableFiniteNumber(wlog.grossCaloriesBurned),
              normalizeOptionalText(wlog.notes),
              normalizeOptionalText(wlog.clientUpdatedAt),
              normalizeOptionalText(wlog.createdAt) ?? now,
              normalizeOptionalText(wlog.updatedAt) ?? now,
              normalizeOptionalText(wlog.deletedAt),
            ],
          );
          counts.workoutLogs += res.changes;

          const logExercises = Array.isArray(wlog.logExercises) ? wlog.logExercises : [];
          if (res.changes > 0) {
            for (const lex of logExercises) {
              if (!lex || typeof lex !== 'object') continue;
              const lexId = normalizeOptionalText(lex.id);
              if (!lexId) continue;
              const rawLexExId = normalizeOptionalText(lex.exerciseId);
              const lexExId =
                rawLexExId &&
                db.getFirstSync<{ id: string }>(
                  `SELECT id FROM local_exercises WHERE id = ? LIMIT 1`,
                  [rawLexExId],
                )
                  ? rawLexExId
                  : null;
              db.runSync(
                `INSERT OR IGNORE INTO local_workout_log_exercises (
                  id, workout_log_id, exercise_id, server_id, exercise_name_snapshot,
                  notes, is_extra_exercise, is_skipped
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  lexId,
                  logId,
                  lexExId,
                  lexId,
                  normalizeOptionalText(lex.exerciseNameSnapshot) ?? 'Esercizio',
                  normalizeOptionalText(lex.notes),
                  lex.isExtraExercise ? 1 : 0,
                  lex.isSkipped ? 1 : 0,
                ],
              );

              const logSets = Array.isArray(lex.logSets) ? lex.logSets : [];
              for (const s of logSets) {
                if (!s || typeof s !== 'object') continue;
                const setId = normalizeOptionalText(s.id);
                if (!setId) continue;
                db.runSync(
                  `INSERT OR IGNORE INTO local_workout_log_sets (
                    id, client_side_id, server_id, workout_log_exercise_id,
                    order_index, set_order, set_type, reps_completed, weight_kg, rpe, notes
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                  [
                    setId,
                    normalizeOptionalText(s.clientSideId),
                    setId,
                    lexId,
                    toFiniteInt(s.orderIndex, 1),
                    toNullableFiniteInt(s.setOrder),
                    normalizeOptionalText(s.setType) ?? 'WORKING',
                    toNullableFiniteInt(s.repsCompleted),
                    toNullableFiniteNumber(s.weightKg),
                    toNullableFiniteNumber(s.rpe),
                    normalizeOptionalText(s.notes),
                  ],
                );
              }
            }
          }
        }
      }
    }

    // 5. @harukaizen:theme -> local_settings.is_dark_mode
    if (themeRaw === 'dark' || themeRaw === 'light') {
      const darkFlag = themeRaw === 'dark' ? 1 : 0;
      const defaultRow = ensureDefaultSettingsRow(db);
      db.runSync(
        `UPDATE local_settings SET is_dark_mode = ?, updated_at = ? WHERE id = ?`,
        [darkFlag, now, defaultRow.id],
      );
    }

    // Mark migration complete inside same transaction
    setSyncState(LEGACY_MIGRATION_DONE_KEY, '1', db);
  });

  if (skippedAlreadyDoneInTxn) {
    return { migrated: false, alreadyMigrated: true, migratedCounts: emptyCounts };
  }

  return { migrated: true, alreadyMigrated: false, migratedCounts: counts };
}
