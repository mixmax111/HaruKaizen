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
        if (!item || typeof item !== 'object' || !item.id || !item.type) continue;
        const clientSideId = String(item.id);
        const ts = String(item.timestamp || item.payload?.clientUpdatedAt || now);
        const res = db.runSync(
          `INSERT OR IGNORE INTO outbox_mutations (
            id, client_side_id, mutation_type, payload_json, status,
            retry_count, last_error, client_updated_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?)`,
          [
            clientSideId,
            clientSideId,
            String(item.type),
            JSON.stringify(item.payload || {}),
            Number(item.retryCount || 0),
            item.lastError ? String(item.lastError) : null,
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
          if (!w || !w.clientSyncId) continue;
          const cid = String(w.clientSyncId);
          const ts = String(w.clientCapturedAt || now);
          const res = db.runSync(
            `INSERT OR IGNORE INTO outbox_mutations (
              id, client_side_id, mutation_type, payload_json, status,
              retry_count, last_error, client_updated_at, created_at, updated_at
            ) VALUES (?, ?, 'CREATE_WORKOUT_LOG', ?, 'PENDING', ?, NULL, ?, ?, ?)`,
            [cid, cid, JSON.stringify(w), Number(w.retryCount || 0), ts, ts, now],
          );
          counts.outbox += res.changes;
        }
      }

      if (Array.isArray(parsedSyncStore.nutritionQueue)) {
        for (const n of parsedSyncStore.nutritionQueue) {
          if (!n || !n.clientSyncId) continue;
          const cid = String(n.clientSyncId);
          const ts = String(n.clientUpdatedAt || n.clientCapturedAt || now);
          const res = db.runSync(
            `INSERT OR IGNORE INTO outbox_mutations (
              id, client_side_id, mutation_type, payload_json, status,
              retry_count, last_error, client_updated_at, created_at, updated_at
            ) VALUES (?, ?, 'CREATE_NUTRITION_LOG', ?, 'PENDING', ?, NULL, ?, ?, ?)`,
            [cid, cid, JSON.stringify(n), Number(n.retryCount || 0), ts, ts, now],
          );
          counts.outbox += res.changes;
        }
      }

      if (Array.isArray(parsedSyncStore.photoQueue)) {
        for (const p of parsedSyncStore.photoQueue) {
          if (!p || !p.clientSyncId) continue;
          const cid = String(p.clientSyncId);
          const capturedAt = String(p.clientCapturedAt || now);
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_progress_media (
              id, client_side_id, server_id, local_file_uri, remote_media_url,
              media_type, category, weight_kg, notes, captured_at,
              sync_status, client_updated_at, created_at, deleted_at
            ) VALUES (?, ?, NULL, ?, NULL, 'image', ?, ?, ?, ?, 'PENDING', ?, ?, NULL)`,
            [
              cid,
              cid,
              p.localFileUri ? String(p.localFileUri) : null,
              p.category ? String(p.category) : null,
              typeof p.weightKg === 'number' ? p.weightKg : null,
              p.notes ? String(p.notes) : null,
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

      let hasActiveServerMealSlots = false;
      if (Array.isArray(snapshot.mealSlots)) {
        for (const slot of snapshot.mealSlots) {
          if (!slot || !slot.id || !slot.name) continue;
          const id = String(slot.id);
          if (!slot.deletedAt && slot.isActive !== false) {
            hasActiveServerMealSlots = true;
          }
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_meal_slots (
              id, client_side_id, server_id, name, slot_order, is_active,
              sync_status, client_updated_at, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              id,
              slot.clientSideId ?? null,
              id,
              String(slot.name),
              Number(slot.slotOrder ?? 0),
              slot.isActive === false ? 0 : 1,
              slot.clientUpdatedAt ?? null,
              slot.createdAt || now,
              slot.updatedAt || now,
              slot.deletedAt ?? null,
            ],
          );
          counts.mealSlots += res.changes;
        }
      }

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

      if (Array.isArray(snapshot.foodItems)) {
        for (const food of snapshot.foodItems) {
          if (!food || !food.id || !food.name) continue;
          const id = String(food.id);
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
              food.clientSideId ?? null,
              id,
              String(food.name).normalize('NFC'),
              typeof food.brand === 'string' ? food.brand.normalize('NFC') : null,
              food.barcode ?? null,
              Number(food.calories100g ?? 0),
              Number(food.protein100g ?? 0),
              Number(food.carbs100g ?? 0),
              Number(food.fat100g ?? 0),
              typeof food.fiber100g === 'number' ? food.fiber100g : null,
              typeof food.sodium100g === 'number' ? food.sodium100g : null,
              typeof food.servingSizeG === 'number' ? food.servingSizeG : null,
              food.isVerified ? 1 : 0,
              food.isUserEdited ? 1 : 0,
              food.basedOnId ?? null,
              food.source || 'LOCAL',
              food.fetchedAt ?? null,
              food.externalId ?? null,
              food.clientUpdatedAt ?? null,
              food.createdAt || now,
              food.updatedAt || now,
              food.deletedAt ?? null,
            ],
          );
          counts.foodItems += res.changes;
        }
      }

      if (Array.isArray(snapshot.recipes)) {
        for (const recipe of snapshot.recipes) {
          if (!recipe || !recipe.id || !recipe.name) continue;
          const id = String(recipe.id);
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_recipes (
              id, client_side_id, server_id, name, default_servings,
              finished_weight_g, notes, sync_status, client_updated_at,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              id,
              recipe.clientSideId ?? null,
              id,
              String(recipe.name),
              Number(recipe.defaultServings ?? 1),
              typeof recipe.finishedWeightG === 'number' ? recipe.finishedWeightG : null,
              recipe.notes ?? null,
              recipe.clientUpdatedAt ?? null,
              recipe.createdAt || now,
              recipe.updatedAt || now,
              recipe.deletedAt ?? null,
            ],
          );
          counts.recipes += res.changes;

          if (res.changes > 0 && Array.isArray(recipe.ingredients)) {
            for (const ing of recipe.ingredients) {
              if (!ing) continue;
              const ingId = String(ing.id || generateUuid());
              const candidateFoodId = ing.foodItemId ? String(ing.foodItemId) : null;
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
                  ing.foodItemClientSideId ?? null,
                  ing.foodItem?.name || ing.foodItemName || null,
                  Number(ing.quantity ?? 100),
                  ing.unit || 'g',
                  ing.createdAt || now,
                  ing.updatedAt || now,
                ],
              );
            }
          }
        }
      }

      if (Array.isArray(snapshot.nutritionLogs)) {
        for (const log of snapshot.nutritionLogs) {
          if (!log || !log.id) continue;
          const id = String(log.id);
          const foodId =
            log.foodItemId &&
            db.getFirstSync<{ id: string }>(
              `SELECT id FROM local_food_items WHERE id = ? LIMIT 1`,
              [String(log.foodItemId)],
            )
              ? String(log.foodItemId)
              : null;
          const slotId =
            log.mealSlotId &&
            db.getFirstSync<{ id: string }>(
              `SELECT id FROM local_meal_slots WHERE id = ? LIMIT 1`,
              [String(log.mealSlotId)],
            )
              ? String(log.mealSlotId)
              : null;
          const recipeId =
            log.recipeId &&
            db.getFirstSync<{ id: string }>(
              `SELECT id FROM local_recipes WHERE id = ? LIMIT 1`,
              [String(log.recipeId)],
            )
              ? String(log.recipeId)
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
              log.clientSideId ?? null,
              id,
              foodId,
              slotId,
              recipeId,
              String(log.loggedAt || now),
              String(log.mealType || 'LUNCH'),
              String(log.entryType || 'FOOD_ITEM'),
              log.customFoodName ?? null,
              log.recipeNameSnapshot ?? null,
              Number(log.quantityG ?? 100),
              Number(log.caloriesConsumed ?? 0),
              typeof log.proteinConsumed === 'number' ? log.proteinConsumed : null,
              typeof log.carbsConsumed === 'number' ? log.carbsConsumed : null,
              typeof log.fatConsumed === 'number' ? log.fatConsumed : null,
              typeof log.fiberConsumed === 'number' ? log.fiberConsumed : null,
              log.clientUpdatedAt ?? null,
              log.createdAt || now,
              log.updatedAt || now,
              log.deletedAt ?? null,
            ],
          );
          counts.nutritionLogs += res.changes;
        }
      }

      if (Array.isArray(snapshot.measurements)) {
        for (const m of snapshot.measurements) {
          if (!m || !m.id || typeof m.weightKg !== 'number') continue;
          const id = String(m.id);
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_measurements (
              id, client_side_id, server_id, weight_kg, body_fat_percentage,
              chest_cm, arms_cm, waist_cm, legs_cm, recorded_at,
              sync_status, client_updated_at, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              id,
              m.clientSideId ?? null,
              id,
              m.weightKg,
              typeof m.bodyFatPercentage === 'number' ? m.bodyFatPercentage : null,
              typeof m.chestCm === 'number' ? m.chestCm : null,
              typeof m.armsCm === 'number' ? m.armsCm : null,
              typeof m.waistCm === 'number' ? m.waistCm : null,
              typeof m.legsCm === 'number' ? m.legsCm : null,
              String(m.recordedAt || now),
              m.clientUpdatedAt ?? null,
              m.createdAt || now,
              m.updatedAt || now,
              m.deletedAt ?? null,
            ],
          );
          counts.measurements += res.changes;
        }
      }

      if (Array.isArray(snapshot.workoutPlans)) {
        for (const plan of snapshot.workoutPlans) {
          if (!plan || !plan.id || !plan.name) continue;
          const planId = String(plan.id);
          const res = db.runSync(
            `INSERT OR IGNORE INTO local_workout_plans (
              id, client_side_id, server_id, name, origin, is_ai_isolated,
              ai_reasoning, clinical_warning, is_active, is_public,
              sync_status, client_updated_at, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, ?)`,
            [
              planId,
              plan.clientSideId ?? null,
              planId,
              String(plan.name),
              String(plan.origin || 'USER'),
              plan.isAiIsolated ? 1 : 0,
              plan.aiReasoning ?? null,
              plan.clinicalWarning ?? null,
              plan.isActive === false ? 0 : 1,
              plan.isPublic ? 1 : 0,
              plan.clientUpdatedAt ?? null,
              plan.createdAt || now,
              plan.updatedAt || now,
              plan.deletedAt ?? null,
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
              if (!day || !day.id || !day.name) continue;
              const dayId = String(day.id);
              db.runSync(
                `INSERT OR IGNORE INTO local_workout_days (
                  id, workout_plan_id, server_id, name, order_index, day_order
                ) VALUES (?, ?, ?, ?, ?, ?)`,
                [
                  dayId,
                  planId,
                  dayId,
                  String(day.name),
                  Number(day.orderIndex ?? 1),
                  typeof day.dayOrder === 'number' ? day.dayOrder : null,
                ],
              );

              const dayExs = Array.isArray(day.exercises)
                ? day.exercises
                : Array.isArray(day.workoutDayExercises)
                ? day.workoutDayExercises
                : [];
              for (const dex of dayExs) {
                if (!dex || !dex.id || !dex.exerciseId) continue;
                const exId = String(dex.exerciseId);
                db.runSync(
                  `INSERT OR IGNORE INTO local_exercises (
                    id, client_side_id, server_id, name, category, equipment,
                    default_met_value, is_verified, sync_status, client_updated_at,
                    created_at, updated_at, deleted_at
                  ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'SYNCED', NULL, ?, ?, NULL)`,
                  [
                    exId,
                    exId,
                    String(dex.exercise?.name || dex.name || 'Esercizio'),
                    String(dex.exercise?.category || 'CHEST'),
                    dex.exercise?.equipment ?? null,
                    Number(dex.exercise?.defaultMetValue ?? 5.0),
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
                    String(dex.id),
                    dayId,
                    exId,
                    String(dex.id),
                    Number(dex.orderIndex ?? 1),
                    Number(dex.sets ?? 3),
                    String(dex.repsTarget ?? '10'),
                    dex.weightTarget ?? null,
                    typeof dex.weightTargetKg === 'number' ? dex.weightTargetKg : null,
                    typeof dex.rpeTarget === 'number' ? dex.rpeTarget : null,
                    Number(dex.restSeconds ?? 90),
                    dex.notes ?? null,
                  ],
                );
              }
            }
          }
        }
      }

      if (Array.isArray(snapshot.workoutLogs)) {
        for (const wlog of snapshot.workoutLogs) {
          if (!wlog || !wlog.id) continue;
          const logId = String(wlog.id);
          const planId =
            wlog.planId &&
            db.getFirstSync<{ id: string }>(
              `SELECT id FROM local_workout_plans WHERE id = ? LIMIT 1`,
              [String(wlog.planId)],
            )
              ? String(wlog.planId)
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
              wlog.clientSideId ?? null,
              logId,
              planId,
              String(wlog.date || wlog.startedAt || now),
              String(wlog.dayNameSnapshot || 'Live Session'),
              wlog.startedAt ?? null,
              wlog.finishedAt ?? null,
              typeof wlog.durationMinutes === 'number' ? wlog.durationMinutes : null,
              typeof wlog.caloriesBurned === 'number' ? wlog.caloriesBurned : null,
              typeof wlog.manualCaloriesBurned === 'number' ? wlog.manualCaloriesBurned : null,
              Number(wlog.calorieModelVersion ?? 1),
              typeof wlog.grossCaloriesBurned === 'number' ? wlog.grossCaloriesBurned : null,
              wlog.notes ?? null,
              wlog.clientUpdatedAt ?? null,
              wlog.createdAt || now,
              wlog.updatedAt || now,
              wlog.deletedAt ?? null,
            ],
          );
          counts.workoutLogs += res.changes;

          const logExercises = Array.isArray(wlog.logExercises) ? wlog.logExercises : [];
          if (res.changes > 0) {
            for (const lex of logExercises) {
              if (!lex || !lex.id) continue;
              const lexId = String(lex.id);
              const lexExId =
                lex.exerciseId &&
                db.getFirstSync<{ id: string }>(
                  `SELECT id FROM local_exercises WHERE id = ? LIMIT 1`,
                  [String(lex.exerciseId)],
                )
                  ? String(lex.exerciseId)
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
                  String(lex.exerciseNameSnapshot || 'Esercizio'),
                  lex.notes ?? null,
                  lex.isExtraExercise ? 1 : 0,
                  lex.isSkipped ? 1 : 0,
                ],
              );

              const logSets = Array.isArray(lex.logSets) ? lex.logSets : [];
              for (const s of logSets) {
                if (!s || !s.id) continue;
                db.runSync(
                  `INSERT OR IGNORE INTO local_workout_log_sets (
                    id, client_side_id, server_id, workout_log_exercise_id,
                    order_index, set_order, set_type, reps_completed, weight_kg, rpe, notes
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                  [
                    String(s.id),
                    s.clientSideId ?? null,
                    String(s.id),
                    lexId,
                    Number(s.orderIndex ?? 1),
                    typeof s.setOrder === 'number' ? s.setOrder : null,
                    String(s.setType || 'WORKING'),
                    typeof s.repsCompleted === 'number' ? s.repsCompleted : null,
                    typeof s.weightKg === 'number' ? s.weightKg : null,
                    typeof s.rpe === 'number' ? s.rpe : null,
                    s.notes ?? null,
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
