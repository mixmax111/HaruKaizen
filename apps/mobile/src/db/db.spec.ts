import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeSqliteAdapter } from '../../test/nodeSqliteAdapter';
import { getTestAsyncStorageMap, resetTestStorage } from '../../test/setup';
import {
  AnatomicalMuscleGroup,
  ExperienceMode,
  MuscleVolumeStatus,
} from '@harukaizen/shared';
import {
  CORE_TABLE_NAMES,
  CURRENT_DB_VERSION,
  LEGACY_ASYNC_KEYS,
  LEGACY_MIGRATION_DONE_KEY,
  SEED_CERTIFIED_FOODS,
  SEED_EXERCISES,
  SEED_MEAL_SLOTS,
  applyPragmas,
  buildSeedExerciseId,
  createExercise,
  deleteMuscleVolumeThreshold,
  findFoodByBarcode,
  getExerciseById,
  getLocalMuscleVolumeHeatmap,
  getResolvedMuscleVolumeThresholds,
  getSettings,
  getSyncState,
  getUserVersion,
  initializeDatabase,
  listExercises,
  listFoods,
  listMealSlots,
  listMuscleVolumeThresholds,
  listPendingOutboxMutations,
  listUnsyncedMuscleThresholds,
  markMuscleThresholdSynced,
  migrateLegacyAsyncStorage,
  resetDatabaseForTests,
  runMigrations,
  sanitizeFtsQuery,
  searchExercises,
  searchFoods,
  seedDatabase,
  setExperienceMode,
  softDeleteFoodItem,
  updateExercise,
  upsertFoodItem,
  upsertMuscleThresholdFromServer,
  upsertMuscleVolumeThreshold,
  upsertSettingsFromServer,
} from './index';
import { setAppMode, updateLocalSettings } from './repositories/settingsRepository';

describe('Mobile SQLite Core, FTS5, Seed & Legacy Migration', () => {
  let tmpDir: string;
  let dbPath: string;
  let adapter: NodeSqliteAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    resetTestStorage();
    resetDatabaseForTests();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-sqlite-test-'));
    dbPath = path.join(tmpDir, 'harukaizen-test.db');
    adapter = new NodeSqliteAdapter(dbPath);
  });

  afterEach(() => {
    resetDatabaseForTests();
    resetTestStorage();
    try {
      adapter.closeSync();
    } catch {
      // ignore if already closed by resetDatabaseForTests
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('applies WAL, foreign_keys = ON, busy_timeout = 5000, user_version = 7 and creates all 25 core tables + FTS5 tables', async () => {
    await initializeDatabase(adapter, { skipLegacyMigration: true });

    const journalMode = adapter.getFirstSync<{ journal_mode: string }>('PRAGMA journal_mode;');
    const foreignKeys = adapter.getFirstSync<{ foreign_keys: number }>('PRAGMA foreign_keys;');
    const busyTimeout = adapter.getFirstSync<{ timeout: number }>('PRAGMA busy_timeout;');

    expect(journalMode?.journal_mode).toBe('wal');
    expect(foreignKeys?.foreign_keys).toBe(1);
    expect(busyTimeout?.timeout).toBe(5000);
    expect(CURRENT_DB_VERSION).toBe(7);
    expect(CORE_TABLE_NAMES).toHaveLength(25);
    expect(CORE_TABLE_NAMES).toContain('local_favorite_foods');
    expect(CORE_TABLE_NAMES).toContain('local_adaptive_check_ins');
    expect(CORE_TABLE_NAMES).toContain('local_hydration_logs');
    expect(CORE_TABLE_NAMES).toContain('local_muscle_volume_thresholds');
    expect(CORE_TABLE_NAMES).toContain('local_daily_biometrics');
    expect(CORE_TABLE_NAMES).toContain('local_biometric_samples');
    expect(CORE_TABLE_NAMES).toContain('local_health_sync_state');
    expect(getUserVersion(adapter)).toBe(7);

    const tables = adapter
      .getAllSync<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table'`,
      )
      .map((r) => r.name);

    for (const tableName of CORE_TABLE_NAMES) {
      expect(tables).toContain(tableName);
    }
    expect(tables).toContain('food_search_fts');
    expect(tables).toContain('exercises_fts');

    const settingsCols = adapter
      .getAllSync<{ name: string }>(`PRAGMA table_info(local_settings);`)
      .map((c) => c.name);
    expect(settingsCols).toContain('target_mode_settings_json');
    expect(settingsCols).toContain('daily_water_target_ml');
    expect(settingsCols).toContain('gym_plate_preferences_json');

    const foodCols = adapter
      .getAllSync<{ name: string }>(`PRAGMA table_info(local_food_items);`)
      .map((c) => c.name);
    expect(foodCols).toContain('micronutrients_json');

    const logCols = adapter
      .getAllSync<{ name: string }>(`PRAGMA table_info(local_nutrition_logs);`)
      .map((c) => c.name);
    expect(logCols).toContain('micronutrients_consumed_json');

    const exerciseCols = adapter
      .getAllSync<{ name: string }>(`PRAGMA table_info(local_exercises);`)
      .map((c) => c.name);
    expect(exerciseCols).toContain('primary_muscle_group');
    expect(exerciseCols).toContain('secondary_muscle_groups_json');
    expect(exerciseCols).toContain('is_unilateral');

    const dayExCols = adapter
      .getAllSync<{ name: string }>(`PRAGMA table_info(local_workout_day_exercises);`)
      .map((c) => c.name);
    expect(dayExCols).toContain('block_id');
    expect(dayExCols).toContain('block_type');
    expect(dayExCols).toContain('block_position');
    expect(dayExCols).toContain('round_rest_seconds');
    expect(dayExCols).toContain('intra_block_rest_seconds');

    const logExCols = adapter
      .getAllSync<{ name: string }>(`PRAGMA table_info(local_workout_log_exercises);`)
      .map((c) => c.name);
    expect(logExCols).toContain('order_index');
    expect(logExCols).toContain('block_id');
    expect(logExCols).toContain('block_type');
    expect(logExCols).toContain('block_position');
    expect(logExCols).toContain('round_rest_seconds');
    expect(logExCols).toContain('intra_block_rest_seconds');
  });

  it('enforces ON DELETE CASCADE across recipe ingredients, workout plan hierarchy, and workout log hierarchy', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);
    const now = '2026-12-05T12:00:00.000Z';

    // 1. Recipe -> RecipeIngredients cascade
    adapter.runSync(
      `INSERT INTO local_recipes (id, name, created_at, updated_at) VALUES ('rec-1', 'Porridge', ?, ?)`,
      [now, now],
    );
    adapter.runSync(
      `INSERT INTO local_recipe_ingredients (id, recipe_id, food_item_id, quantity, unit, created_at, updated_at)
       VALUES ('ing-1', 'rec-1', 'seed-food-8001234000010', 80, 'g', ?, ?)`,
      [now, now],
    );
    adapter.runSync(`DELETE FROM local_recipes WHERE id = 'rec-1'`);
    expect(
      adapter.getFirstSync<{ c: number }>(`SELECT COUNT(*) AS c FROM local_recipe_ingredients`),
    ).toEqual({ c: 0 });

    // 2. WorkoutPlan -> WorkoutDays -> WorkoutDayExercises cascade
    adapter.runSync(
      `INSERT INTO local_workout_plans (id, name, created_at, updated_at) VALUES ('wp-1', 'Push', ?, ?)`,
      [now, now],
    );
    adapter.runSync(
      `INSERT INTO local_workout_days (id, workout_plan_id, name, order_index) VALUES ('wd-1', 'wp-1', 'Day 1', 1)`,
    );
    adapter.runSync(
      `INSERT INTO local_workout_day_exercises (id, workout_day_id, exercise_id, order_index, sets, reps_target, rest_seconds)
       VALUES ('wde-1', 'wd-1', 'seed-panca-piana-con-bilanciere', 1, 3, '8-10', 90)`,
    );
    adapter.runSync(`DELETE FROM local_workout_plans WHERE id = 'wp-1'`);
    expect(
      adapter.getFirstSync<{ c: number }>(`SELECT COUNT(*) AS c FROM local_workout_days`),
    ).toEqual({ c: 0 });
    expect(
      adapter.getFirstSync<{ c: number }>(`SELECT COUNT(*) AS c FROM local_workout_day_exercises`),
    ).toEqual({ c: 0 });

    // 3. WorkoutLog -> WorkoutLogExercises -> WorkoutLogSets cascade
    adapter.runSync(
      `INSERT INTO local_workout_logs (id, date, day_name_snapshot, created_at, updated_at) VALUES ('wl-1', ?, 'Push', ?, ?)`,
      [now, now, now],
    );
    adapter.runSync(
      `INSERT INTO local_workout_log_exercises (id, workout_log_id, exercise_id, exercise_name_snapshot)
       VALUES ('wle-1', 'wl-1', 'seed-panca-piana-con-bilanciere', 'Panca Piana con Bilanciere')`,
    );
    adapter.runSync(
      `INSERT INTO local_workout_log_sets (id, workout_log_exercise_id, order_index, weight_kg, reps_completed)
       VALUES ('wls-1', 'wle-1', 1, 80, 8)`,
    );
    adapter.runSync(`DELETE FROM local_workout_logs WHERE id = 'wl-1'`);
    expect(
      adapter.getFirstSync<{ c: number }>(`SELECT COUNT(*) AS c FROM local_workout_log_exercises`),
    ).toEqual({ c: 0 });
    expect(
      adapter.getFirstSync<{ c: number }>(`SELECT COUNT(*) AS c FROM local_workout_log_sets`),
    ).toEqual({ c: 0 });
  });

  it('seeds exact 58 exercises, 10 certified foods, and 4 default meal slots idempotently matching prisma/seed.ts', () => {
    applyPragmas(adapter);
    runMigrations(adapter);

    const first = seedDatabase(adapter);
    expect(first.exercisesCount).toBe(58);
    expect(first.creaFoodsCount).toBeGreaterThanOrEqual(100);
    expect(first.certifiedFoodsCount).toBe(SEED_CERTIFIED_FOODS.length);
    expect(first.foodsCount).toBe(first.certifiedFoodsCount + first.creaFoodsCount);
    expect(first.mealSlotsInserted).toBe(4);

    // Re-run seeding -> zero duplicates
    const second = seedDatabase(adapter);
    expect(second.mealSlotsInserted).toBe(0);

    const exercises = listExercises(undefined, adapter);
    expect(exercises).toHaveLength(SEED_EXERCISES.length);
    expect(exercises).toHaveLength(58);
    expect(
      exercises.some(
        (e) =>
          e.id === 'seed-shoulder-press-isolatela-macchina' &&
          e.name === 'Shoulder Press Isolatela Macchina' &&
          e.isVerified,
      ),
    ).toBe(true);
    expect(buildSeedExerciseId('Shoulder Press Isolatela Macchina')).toBe(
      'seed-shoulder-press-isolatela-macchina',
    );

    const foods = listFoods(200, adapter);
    expect(foods).toHaveLength(first.foodsCount);
    expect(foods.filter((f) => f.source === 'CREA_INRAN').length).toBeGreaterThanOrEqual(100);
    const basmati = findFoodByBarcode('8001234000034', adapter);
    expect(basmati?.name).toBe('Riso Basmati Bianco');
    expect(basmati?.calories100g).toBe(350);
    expect(basmati?.source).toBe('CERTIFIED_SEED');
    expect(basmati?.isVerified).toBe(true);

    const slots = listMealSlots(adapter);
    expect(slots).toHaveLength(SEED_MEAL_SLOTS.length);
    expect(slots.map((s) => [s.name, s.slotOrder])).toEqual([
      ['Colazione', 0],
      ['Pranzo', 1],
      ['Cena', 2],
      ['Spuntini', 3],
    ]);
  });

  it('supports FTS5 diacritic-insensitive prefix search, INSERT/UPDATE/DELETE triggers, and excludes soft-deleted rows', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);

    // Insert accented food
    const created = upsertFoodItem(
      {
        id: 'food-caffe-1',
        name: 'Caffè Espresso Torrefatto',
        brand: 'Lavazza',
        barcode: '8000070012345',
        calories100g: 2,
        protein100g: 0.1,
        carbs100g: 0,
        fat100g: 0,
      },
      adapter,
    );

    // Diacritic-insensitive prefix match
    const caffeResults = searchFoods('caffe', 20, adapter);
    expect(caffeResults.map((f) => f.id)).toContain(created.id);

    // Brand & barcode FTS match
    expect(searchFoods('lavaz', 20, adapter).map((f) => f.id)).toContain(created.id);
    expect(searchFoods('800123400001', 20, adapter).map((f) => f.barcode)).toContain('8001234000010');

    // UPDATE trigger refreshes FTS index (CREA catalog still contains its own Caffè/Orzo entries)
    upsertFoodItem(
      {
        id: created.id,
        name: 'Orzo Solubile Biologico',
        brand: 'Alce Nero',
        barcode: '8000070012345',
        calories100g: 350,
        protein100g: 6,
        carbs100g: 78,
        fat100g: 0.5,
      },
      adapter,
    );
    expect(searchFoods('caffe', 20, adapter).map((f) => f.id)).not.toContain(created.id);
    expect(searchFoods('orzo', 20, adapter).map((f) => f.id)).toContain(created.id);

    // Soft-delete excludes row from FTS search results
    softDeleteFoodItem(created.id, '2026-12-05T13:00:00.000Z', adapter);
    expect(searchFoods('orzo', 20, adapter).map((f) => f.id)).not.toContain(created.id);

    // Hard DELETE trigger cleans FTS index
    adapter.runSync(`DELETE FROM local_food_items WHERE id = ?`, [created.id]);
    expect(searchFoods('orzo', 20, adapter).map((f) => f.id)).not.toContain(created.id);

    // Exercises FTS search
    const exResults = searchExercises('t-bar', undefined, 20, adapter);
    expect(exResults.map((e) => e.id)).toContain('seed-t-bar-row-con-supporto-petto');
  });

  it('sanitizes hostile FTS5 queries safely without ever throwing fts5 syntax errors', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);

    const hostileQueries = [
      '',
      '   ',
      '* () : ^ - +',
      'OR AND NOT NEAR',
      '""" OR * () :- + ^',
      'riso\'s "basmati" (100%)',
      'SELECT * FROM local_food_items; --',
      'name:pollo NOT (tonno OR +salmone^)',
    ];

    expect(sanitizeFtsQuery('')).toBeNull();
    expect(sanitizeFtsQuery('   ')).toBeNull();
    expect(sanitizeFtsQuery('* () : ^ - +')).toBeNull();
    expect(sanitizeFtsQuery('OR AND NOT NEAR')).toBeNull();
    expect(sanitizeFtsQuery('""" OR * () :- + ^')).toBeNull();
    expect(sanitizeFtsQuery('riso\'s "basmati" (100%)')).toBe('"riso"* "s"* "basmati"* "100"*');

    for (const q of hostileQueries) {
      expect(() => searchFoods(q, 20, adapter)).not.toThrow();
      expect(() => searchExercises(q, undefined, 20, adapter)).not.toThrow();
    }

    // Real prefix search with punctuation around valid token still matches safely
    const safeQuotedMatch = searchFoods('"riso" (basmati)', 20, adapter);
    expect(safeQuotedMatch.map((f) => f.barcode)).toContain('8001234000034');
  });

  it('executes one-shot idempotent legacy AsyncStorage migration across all real production keys without duplicates', async () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);

    const legacyMap: Record<string, string> = {
      [LEGACY_ASYNC_KEYS.OFFLINE_OUTBOX]: JSON.stringify([
        {
          id: 'outbox-cid-1',
          type: 'CREATE_MEASUREMENT',
          timestamp: '2026-12-05T09:00:00.000Z',
          payload: { weightKg: 74.5, clientUpdatedAt: '2026-12-05T09:00:00.000Z' },
          retryCount: 1,
          lastError: 'Offline',
        },
      ]),
      [LEGACY_ASYNC_KEYS.WINNER_RECORDS]: JSON.stringify({
        'CREATE_FOOD_ITEM:cid-1': { winner: { id: 'srv-food-1' } },
      }),
      [LEGACY_ASYNC_KEYS.SYNC_PULL_CURSOR]: '2026-12-05T10:30:00.000Z',
      [LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT]: JSON.stringify({
        settings: {
          experienceMode: 'ADVANCED',
          customLlmBaseUrl: 'http://192.168.1.50:11434/v1',
          targetCalories: 2400,
          clientUpdatedAt: '2026-12-05T10:00:00.000Z',
        },
        mealSlots: [
          { id: 'slot-srv-1', name: 'Colazione Server', slotOrder: 0, isActive: true },
        ],
        foodItems: [
          {
            id: 'food-srv-1',
            name: 'Pane di Segale',
            calories100g: 250,
            protein100g: 8,
            carbs100g: 48,
            fat100g: 1.5,
          },
        ],
        recipes: [
          {
            id: 'rec-srv-1',
            name: 'Toast Proteico',
            defaultServings: 1,
            finishedWeightG: 180,
            ingredients: [{ id: 'ing-srv-1', foodItemId: 'food-srv-1', quantity: 100, unit: 'g' }],
          },
        ],
        nutritionLogs: [
          {
            id: 'nlog-srv-1',
            foodItemId: 'food-srv-1',
            mealSlotId: 'slot-srv-1',
            loggedAt: '2026-12-05T08:00:00.000Z',
            mealType: 'BREAKFAST',
            quantityG: 100,
            caloriesConsumed: 250,
          },
        ],
        measurements: [
          { id: 'meas-srv-1', weightKg: 75.2, recordedAt: '2026-12-05' },
        ],
        workoutPlans: [
          {
            id: 'plan-srv-1',
            name: 'Upper Lower',
            workoutDays: [
              {
                id: 'day-srv-1',
                name: 'Upper A',
                orderIndex: 1,
                exercises: [
                  {
                    id: 'dex-srv-1',
                    exerciseId: 'seed-panca-piana-con-bilanciere',
                    sets: 4,
                    repsTarget: '6-8',
                    restSeconds: 120,
                  },
                ],
              },
            ],
          },
        ],
        workoutLogs: [
          {
            id: 'wlog-srv-1',
            planId: 'plan-srv-1',
            date: '2026-12-05T11:00:00.000Z',
            dayNameSnapshot: 'Upper A',
            logExercises: [
              {
                id: 'wlex-srv-1',
                exerciseId: 'seed-panca-piana-con-bilanciere',
                exerciseNameSnapshot: 'Panca Piana con Bilanciere',
                logSets: [
                  { id: 'wset-srv-1', orderIndex: 1, setType: 'WORKING', weightKg: 85, repsCompleted: 6 },
                ],
              },
            ],
          },
        ],
      }),
      [LEGACY_ASYNC_KEYS.SYNC_STORE]: JSON.stringify({
        workoutQueue: [{ clientSyncId: 'legacy-w-1', name: 'Push', clientCapturedAt: '2026-12-05T07:00:00.000Z', retryCount: 0 }],
        nutritionQueue: [{ clientSyncId: 'legacy-n-1', calories: 200, clientCapturedAt: '2026-12-05T07:30:00.000Z', retryCount: 0 }],
        photoQueue: [{ clientSyncId: 'legacy-p-1', localFileUri: 'file:///photo1.jpg', category: 'FRONT', weightKg: 75, clientCapturedAt: '2026-12-05T07:45:00.000Z', retryCount: 0 }],
        lastSyncAt: '2026-12-05T08:15:00.000Z',
      }),
      [LEGACY_ASYNC_KEYS.THEME]: 'dark',
      [LEGACY_ASYNC_KEYS.RECENT_FOODS]: JSON.stringify([{ name: 'Pane di Segale', calories: 250 }]),
    };

    const fakeStorage = {
      getItem: async (key: string) => legacyMap[key] ?? null,
    };

    const res1 = await migrateLegacyAsyncStorage(adapter, fakeStorage);
    expect(res1.alreadyMigrated).toBe(false);
    expect(res1.migratedCounts).toEqual({
      outbox: 3,
      mealSlots: 1,
      foodItems: 1,
      recipes: 1,
      nutritionLogs: 1,
      measurements: 1,
      workoutPlans: 1,
      workoutLogs: 1,
      progressMedia: 1,
    });

    expect(getSyncState(LEGACY_MIGRATION_DONE_KEY, adapter)).toBe('1');
    expect(getSyncState('last_pulled_at', adapter)).toBe('2026-12-05T10:30:00.000Z');
    expect(getSyncState('last_sync_at', adapter)).toBe('2026-12-05T08:15:00.000Z');
    expect(getSyncState('synced_winner_records_v1', adapter)).toContain('srv-food-1');

    const pendingOutbox = listPendingOutboxMutations(50, adapter);
    expect(pendingOutbox.map((m) => m.clientSideId)).toEqual([
      'legacy-w-1',
      'legacy-n-1',
      'outbox-cid-1',
    ]);

    const settingsRow = adapter.getFirstSync<{
      experience_mode: string;
      is_dark_mode: number;
      custom_llm_base_url: string;
      target_calories: number;
    }>(`SELECT experience_mode, is_dark_mode, custom_llm_base_url, target_calories FROM local_settings LIMIT 1`);
    expect(settingsRow).toEqual({
      experience_mode: 'ADVANCED',
      is_dark_mode: 1,
      custom_llm_base_url: 'http://192.168.1.50:11434/v1',
      target_calories: 2400,
    });

    expect(searchFoods('segale', 10, adapter).map((f) => f.id)).toContain('food-srv-1');
    expect(
      adapter.getFirstSync<{ c: number }>(`SELECT COUNT(*) AS c FROM local_progress_media`),
    ).toEqual({ c: 1 });

    // Re-running migration must be a strict no-op (zero duplicates)
    const res2 = await migrateLegacyAsyncStorage(adapter, fakeStorage);
    expect(res1.migrated).toBe(true);
    expect(res2.migrated).toBe(false);
    expect(res2.alreadyMigrated).toBe(true);
    expect(listPendingOutboxMutations(50, adapter)).toHaveLength(3);
    expect(
      adapter.getFirstSync<{ c: number }>(`SELECT COUNT(*) AS c FROM local_measurements`),
    ).toEqual({ c: 1 });
  });

  it('prevents 4 -> 8 meal slot duplication across initializeDatabase() and seedDatabase() -> migrateLegacyAsyncStorage()', async () => {
    const serverMealSlots = [
      { id: 'srv-slot-colazione', name: 'Colazione', slotOrder: 0, isActive: true },
      { id: 'srv-slot-pranzo', name: 'Pranzo', slotOrder: 1, isActive: true },
      { id: 'srv-slot-cena', name: 'Cena', slotOrder: 2, isActive: true },
      { id: 'srv-slot-spuntini', name: 'Spuntini', slotOrder: 3, isActive: true },
    ];

    // Path 1: real boot initializeDatabase() when @harukaizen:pulled_snapshot has 4 server mealSlots
    const asyncMap = getTestAsyncStorageMap();
    asyncMap.set(
      LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT,
      JSON.stringify({
        mealSlots: serverMealSlots,
        workoutPlans: [
          {
            id: 'plan-upgrade-1',
            name: 'Full Body',
            workoutDays: [
              {
                id: 'day-upgrade-1',
                name: 'Day A',
                orderIndex: 1,
                exercises: [
                  {
                    id: 'dex-upgrade-1',
                    exerciseId: 'seed-panca-piana-con-bilanciere',
                    sets: 3,
                    repsTarget: '8-10',
                    restSeconds: 90,
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    asyncMap.set(LEGACY_ASYNC_KEYS.THEME, 'dark');

    await initializeDatabase(adapter);

    const bootSlots = listMealSlots(adapter);
    expect(bootSlots).toHaveLength(4);
    expect(bootSlots.map((s) => s.id)).toEqual([
      'srv-slot-colazione',
      'srv-slot-pranzo',
      'srv-slot-cena',
      'srv-slot-spuntini',
    ]);
    expect(bootSlots.some((s) => s.id.startsWith('seed-slot-'))).toBe(false);

    // Ensure seedDatabase() after legacyMigration upgraded canonical seed exercise and preserved theme
    const bench = listExercises('CHEST', adapter).find(
      (e) => e.id === 'seed-panca-piana-con-bilanciere',
    );
    expect(bench?.name).toBe('Panca Piana con Bilanciere');
    expect(bench?.isVerified).toBe(true);
    const settingsRow = adapter.getFirstSync<{ is_dark_mode: number }>(
      `SELECT is_dark_mode FROM local_settings LIMIT 1`,
    );
    expect(settingsRow?.is_dark_mode).toBe(1);

    // Path 2: explicit seedDatabase() followed by migrateLegacyAsyncStorage() on a fresh DB
    const dbPath2 = path.join(tmpDir, 'harukaizen-seed-then-migrate.db');
    const adapter2 = new NodeSqliteAdapter(dbPath2);
    try {
      applyPragmas(adapter2);
      runMigrations(adapter2);
      seedDatabase(adapter2);
      expect(listMealSlots(adapter2)).toHaveLength(4);

      const res = await migrateLegacyAsyncStorage(adapter2, {
        getItem: async (key: string) =>
          key === LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT
            ? JSON.stringify({ mealSlots: serverMealSlots })
            : null,
      });
      expect(res.migrated).toBe(true);
      expect(res.migratedCounts.mealSlots).toBe(4);

      const slotsAfter = listMealSlots(adapter2);
      expect(slotsAfter).toHaveLength(4);
      expect(slotsAfter.map((s) => s.id)).toEqual([
        'srv-slot-colazione',
        'srv-slot-pranzo',
        'srv-slot-cena',
        'srv-slot-spuntini',
      ]);

      // Path 3: if a seed-slot-* row IS referenced by a local_nutrition_logs entry, preserve it and delete only unreferenced seed-slot-* rows
      const dbPath3 = path.join(tmpDir, 'harukaizen-referenced-seed-slot.db');
      const adapter3 = new NodeSqliteAdapter(dbPath3);
      try {
        applyPragmas(adapter3);
        runMigrations(adapter3);
        seedDatabase(adapter3);
        adapter3.runSync(
          `INSERT INTO local_nutrition_logs (
            id, meal_slot_id, logged_at, meal_type, entry_type,
            quantity_g, calories_consumed, created_at, updated_at
          ) VALUES ('nlog-ref-1', 'seed-slot-colazione', '2026-12-05T08:00:00.000Z', 'BREAKFAST', 'CUSTOM', 100, 300, '2026-12-05T08:00:00.000Z', '2026-12-05T08:00:00.000Z')`,
        );

        await migrateLegacyAsyncStorage(adapter3, {
          getItem: async (key: string) =>
            key === LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT
              ? JSON.stringify({ mealSlots: serverMealSlots })
              : null,
        });

        const slots3 = listMealSlots(adapter3).map((s) => s.id);
        expect(slots3).toContain('seed-slot-colazione');
        expect(slots3).not.toContain('seed-slot-pranzo');
        expect(slots3).not.toContain('seed-slot-cena');
        expect(slots3).not.toContain('seed-slot-spuntini');
        expect(slots3).toHaveLength(5);
      } finally {
        adapter3.closeSync();
      }
    } finally {
      adapter2.closeSync();
    }
  });

  it('aborts without marking migration done on AsyncStorage read failure and retries cleanly on next boot', async () => {
    const legacySnapshot = JSON.stringify({
      mealSlots: [
        { id: 'srv-slot-1', name: 'Colazione Server', slotOrder: 0, isActive: true },
        { id: 'srv-slot-2', name: 'Pranzo Server', slotOrder: 1, isActive: true },
      ],
      measurements: [{ id: 'meas-retry-1', weightKg: 74.2, recordedAt: '2026-12-05' }],
    });
    const legacyOutbox = JSON.stringify([
      {
        id: 'retry-cid-1',
        type: 'CREATE_MEASUREMENT',
        timestamp: '2026-12-05T10:00:00.000Z',
        payload: { weightKg: 74.2 },
      },
    ]);

    // 1. Direct call with throwing storage reader
    applyPragmas(adapter);
    runMigrations(adapter);
    const failedRes = await migrateLegacyAsyncStorage(adapter, {
      getItem: async () => {
        throw new Error('AsyncStorage I/O read failure');
      },
    });
    expect(failedRes.migrated).toBe(false);
    expect(failedRes.alreadyMigrated).toBe(false);
    expect(failedRes.error).toContain('AsyncStorage I/O read failure');
    expect(getSyncState(LEGACY_MIGRATION_DONE_KEY, adapter)).toBeNull();
    expect(listPendingOutboxMutations(50, adapter)).toHaveLength(0);

    // 2. Subsequent call succeeds and migrates all records cleanly
    const retryRes = await migrateLegacyAsyncStorage(adapter, {
      getItem: async (key: string) => {
        if (key === LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT) return legacySnapshot;
        if (key === LEGACY_ASYNC_KEYS.OFFLINE_OUTBOX) return legacyOutbox;
        return null;
      },
    });
    expect(retryRes.migrated).toBe(true);
    expect(retryRes.alreadyMigrated).toBe(false);
    expect(retryRes.migratedCounts.mealSlots).toBe(2);
    expect(retryRes.migratedCounts.measurements).toBe(1);
    expect(retryRes.migratedCounts.outbox).toBe(1);
    expect(getSyncState(LEGACY_MIGRATION_DONE_KEY, adapter)).toBe('1');
    expect(listPendingOutboxMutations(50, adapter)).toHaveLength(1);

    // 3. Boot-level initializeDatabase() does not crash when AsyncStorage fails and retries on next boot
    const dbPathBoot = path.join(tmpDir, 'harukaizen-boot-retry.db');
    const adapterBoot1 = new NodeSqliteAdapter(dbPathBoot);
    try {
      vi.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('Storage temporarily locked'));
      await expect(initializeDatabase(adapterBoot1)).resolves.toBeDefined();
      expect(getSyncState(LEGACY_MIGRATION_DONE_KEY, adapterBoot1)).toBeNull();
      expect(listMealSlots(adapterBoot1)).toHaveLength(4);
    } finally {
      resetDatabaseForTests();
      try {
        adapterBoot1.closeSync();
      } catch {
        // already closed by resetDatabaseForTests
      }
    }

    const asyncMap = getTestAsyncStorageMap();
    asyncMap.set(LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT, legacySnapshot);
    asyncMap.set(LEGACY_ASYNC_KEYS.OFFLINE_OUTBOX, legacyOutbox);

    const adapterBoot2 = new NodeSqliteAdapter(dbPathBoot);
    try {
      await initializeDatabase(adapterBoot2);
      expect(getSyncState(LEGACY_MIGRATION_DONE_KEY, adapterBoot2)).toBe('1');
      expect(listPendingOutboxMutations(50, adapterBoot2)).toHaveLength(1);
      expect(listMealSlots(adapterBoot2).map((s) => s.id)).toEqual([
        'srv-slot-1',
        'srv-slot-2',
      ]);
    } finally {
      resetDatabaseForTests();
      try {
        adapterBoot2.closeSync();
      } catch {
        // already closed by resetDatabaseForTests
      }
    }
  });

  it('normalizes NFD combining diacritics in sanitizeFtsQuery() and matches both NFC and NFD food rows', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);

    expect(sanitizeFtsQuery('Cre\u0300me')).toBe('"Crème"*');
    expect(sanitizeFtsQuery('Cafe\u0301')).toBe('"Café"*');
    expect(sanitizeFtsQuery('\u0301')).toBeNull();

    const nfcFood = upsertFoodItem(
      {
        id: 'food-nfc-creme',
        name: 'Café Crème Brûlée Caffè',
        brand: 'Maison Doré',
        calories100g: 320,
        protein100g: 5,
        carbs100g: 30,
        fat100g: 20,
      },
      adapter,
    );

    // NFD queries match NFC indexed food
    expect(searchFoods('Cre\u0300me', 20, adapter).map((f) => f.id)).toContain(nfcFood.id);
    expect(searchFoods('Cafe\u0301', 20, adapter).map((f) => f.id)).toContain(nfcFood.id);
    expect(searchFoods('Dore\u0301', 20, adapter).map((f) => f.id)).toContain(nfcFood.id);

    // Raw NFD-stored food row (simulating external/legacy insert) also matches both NFD and NFC queries
    const now = '2026-12-05T12:00:00.000Z';
    adapter.runSync(
      `INSERT INTO local_food_items (
        id, client_side_id, server_id, name, brand, barcode,
        calories_100g, protein_100g, carbs_100g, fat_100g,
        is_verified, is_user_edited, source, sync_status, created_at, updated_at
      ) VALUES ('food-raw-nfd', NULL, NULL, 'Cafe\u0301 Cre\u0300me Raw', 'Pa\u0302tisserie', NULL, 250, 4, 25, 14, 0, 0, 'LOCAL', 'LOCAL_ONLY', ?, ?)`,
      [now, now],
    );

    expect(searchFoods('Cre\u0300me', 20, adapter).map((f) => f.id)).toContain('food-raw-nfd');
    expect(searchFoods('Crème', 20, adapter).map((f) => f.id)).toContain('food-raw-nfd');
    expect(searchFoods('Cafe\u0301', 20, adapter).map((f) => f.id)).toContain('food-raw-nfd');
    expect(searchFoods('Café', 20, adapter).map((f) => f.id)).toContain('food-raw-nfd');
  });

  it('prevents 4 -> 0 meal slot wipeout on clientSideId collision and normalizes empty-string clientSideId across all snapshot entities', async () => {
    // 1. Seeded DB where server mealSlots carry clientSideId matching seed-slot-*
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);
    expect(listMealSlots(adapter)).toHaveLength(4);

    const collidingServerSlots = [
      { id: 'srv-colazione', clientSideId: 'seed-slot-colazione', name: 'Colazione', slotOrder: 0, isActive: true },
      { id: 'srv-pranzo', clientSideId: 'seed-slot-pranzo', name: 'Pranzo', slotOrder: 1, isActive: true },
      { id: 'srv-cena', clientSideId: 'seed-slot-cena', name: 'Cena', slotOrder: 2, isActive: true },
      { id: 'srv-spuntini', clientSideId: 'seed-slot-spuntini', name: 'Spuntini', slotOrder: 3, isActive: true },
    ];

    const res1 = await migrateLegacyAsyncStorage(adapter, {
      getItem: async (key: string) =>
        key === LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT
          ? JSON.stringify({ mealSlots: collidingServerSlots })
          : null,
    });
    expect(res1.migrated).toBe(true);
    expect(res1.migratedCounts.mealSlots).toBe(4);

    const slotsAfter1 = listMealSlots(adapter);
    expect(slotsAfter1).toHaveLength(4);
    expect(slotsAfter1.map((s) => s.id)).toEqual([
      'srv-colazione',
      'srv-pranzo',
      'srv-cena',
      'srv-spuntini',
    ]);

    // 2. Referenced seed-slot-colazione with colliding clientSideId preserves log integrity AND still inserts all 4 server slots
    const dbPathRef = path.join(tmpDir, 'harukaizen-ref-collision.db');
    const adapterRef = new NodeSqliteAdapter(dbPathRef);
    try {
      applyPragmas(adapterRef);
      runMigrations(adapterRef);
      seedDatabase(adapterRef);
      adapterRef.runSync(
        `INSERT INTO local_nutrition_logs (
          id, meal_slot_id, logged_at, meal_type, entry_type,
          quantity_g, calories_consumed, created_at, updated_at
        ) VALUES ('nlog-ref-cid', 'seed-slot-colazione', '2026-12-06T08:00:00.000Z', 'BREAKFAST', 'CUSTOM', 100, 250, '2026-12-06T08:00:00.000Z', '2026-12-06T08:00:00.000Z')`,
      );

      const resRef = await migrateLegacyAsyncStorage(adapterRef, {
        getItem: async (key: string) =>
          key === LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT
            ? JSON.stringify({ mealSlots: collidingServerSlots })
            : null,
      });
      expect(resRef.migratedCounts.mealSlots).toBe(4);

      const refSlots = listMealSlots(adapterRef);
      expect(refSlots).toHaveLength(5);
      expect(refSlots.map((s) => s.id)).toContain('seed-slot-colazione');
      expect(refSlots.map((s) => s.id)).toContain('srv-colazione');
      const refSeedSlot = refSlots.find((s) => s.id === 'seed-slot-colazione');
      const srvSlot = refSlots.find((s) => s.id === 'srv-colazione');
      expect(refSeedSlot?.clientSideId).toBeNull();
      expect(srvSlot?.clientSideId).toBe('seed-slot-colazione');
    } finally {
      adapterRef.closeSync();
    }

    // 3. Empty-string "" and whitespace-only "   " clientSideId normalize to null across all snapshot entities
    const dbPathEmpty = path.join(tmpDir, 'harukaizen-empty-cid.db');
    const adapterEmpty = new NodeSqliteAdapter(dbPathEmpty);
    try {
      applyPragmas(adapterEmpty);
      runMigrations(adapterEmpty);
      const resEmpty = await migrateLegacyAsyncStorage(adapterEmpty, {
        getItem: async (key: string) =>
          key === LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT
            ? JSON.stringify({
                mealSlots: [
                  { id: 'slot-e1', clientSideId: '', name: 'Slot E1', slotOrder: 0, isActive: true },
                  { id: 'slot-e2', clientSideId: '   ', name: 'Slot E2', slotOrder: 1, isActive: true },
                ],
                foodItems: [
                  { id: 'food-e1', clientSideId: '', name: 'Food E1', calories100g: 100, protein100g: 10, carbs100g: 10, fat100g: 2 },
                  { id: 'food-e2', clientSideId: ' ', name: 'Food E2', calories100g: 200, protein100g: 20, carbs100g: 20, fat100g: 4 },
                ],
                recipes: [
                  { id: 'rec-e1', clientSideId: '', name: 'Recipe E1' },
                  { id: 'rec-e2', clientSideId: '  ', name: 'Recipe E2' },
                ],
                nutritionLogs: [
                  { id: 'nlog-e1', clientSideId: '', loggedAt: '2026-12-06T08:00:00.000Z', mealType: 'BREAKFAST', quantityG: 100, caloriesConsumed: 100 },
                  { id: 'nlog-e2', clientSideId: '   ', loggedAt: '2026-12-06T12:00:00.000Z', mealType: 'LUNCH', quantityG: 200, caloriesConsumed: 200 },
                ],
                measurements: [
                  { id: 'meas-e1', clientSideId: '', weightKg: 70, recordedAt: '2026-12-05' },
                  { id: 'meas-e2', clientSideId: ' ', weightKg: 70.5, recordedAt: '2026-12-06' },
                ],
                workoutPlans: [
                  { id: 'plan-e1', clientSideId: '', name: 'Plan E1' },
                  { id: 'plan-e2', clientSideId: ' ', name: 'Plan E2' },
                ],
                workoutLogs: [
                  {
                    id: 'wlog-e1',
                    clientSideId: '',
                    date: '2026-12-05T10:00:00.000Z',
                    logExercises: [
                      {
                        id: 'wlex-e1',
                        exerciseNameSnapshot: 'Squat',
                        logSets: [
                          { id: 'set-e1', clientSideId: '', orderIndex: 1, weightKg: 80, repsCompleted: 5 },
                          { id: 'set-e2', clientSideId: '   ', orderIndex: 2, weightKg: 85, repsCompleted: 5 },
                        ],
                      },
                    ],
                  },
                  { id: 'wlog-e2', clientSideId: ' ', date: '2026-12-06T10:00:00.000Z' },
                ],
              })
            : null,
      });

      expect(resEmpty.migratedCounts).toEqual({
        outbox: 0,
        mealSlots: 2,
        foodItems: 2,
        recipes: 2,
        nutritionLogs: 2,
        measurements: 2,
        workoutPlans: 2,
        workoutLogs: 2,
        progressMedia: 0,
      });
      expect(
        adapterEmpty.getFirstSync<{ c: number }>(`SELECT COUNT(*) AS c FROM local_workout_log_sets`),
      ).toEqual({ c: 2 });
    } finally {
      adapterEmpty.closeSync();
    }
  });

  it('preserves local PENDING settings in upsertSettingsFromServer when server clientUpdatedAt is null, empty, invalid, or older', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);

    // Fresh LOCAL_ONLY default row accepts pre-M1 server payload with clientUpdatedAt: null
    const hydrated = upsertSettingsFromServer(
      { experienceMode: ExperienceMode.ADVANCED, clientUpdatedAt: null },
      adapter,
    );
    expect(hydrated.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(hydrated.syncStatus).toBe('SYNCED');

    // Now set local PENDING change
    const pending = setExperienceMode(
      ExperienceMode.ADVANCED,
      { clientUpdatedAt: '2026-12-06T12:00:00.000Z' },
      adapter,
    );
    expect(pending.syncStatus).toBe('PENDING');

    // Null, undefined, empty, invalid-date, and strictly older server timestamps MUST NOT clobber PENDING
    for (const staleOrMissingTs of [null, undefined, '', '   ', 'not-a-valid-date', '2026-12-06T11:00:00.000Z']) {
      const after = upsertSettingsFromServer(
        { experienceMode: ExperienceMode.SIMPLE, clientUpdatedAt: staleOrMissingTs },
        adapter,
      );
      expect(after.experienceMode).toBe(ExperienceMode.ADVANCED);
      expect(after.syncStatus).toBe('PENDING');
    }

    const persisted = getSettings(adapter);
    expect(persisted.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(persisted.syncStatus).toBe('PENDING');

    // Strictly newer valid server timestamp DOES win and mark SYNCED
    const syncedWinner = upsertSettingsFromServer(
      { experienceMode: ExperienceMode.SIMPLE, clientUpdatedAt: '2026-12-06T13:00:00.000Z' },
      adapter,
    );
    expect(syncedWinner.experienceMode).toBe(ExperienceMode.SIMPLE);
    expect(syncedWinner.syncStatus).toBe('SYNCED');
  });

  it('safely coerces non-numeric and NaN fields during legacy AsyncStorage migration without silently dropping records', async () => {
    applyPragmas(adapter);
    runMigrations(adapter);

    const outboxRaw = JSON.stringify([
      {
        id: 'outbox-nan-1',
        type: 'CREATE_MEASUREMENT',
        timestamp: '2026-12-06T09:00:00.000Z',
        payload: { weightKg: 75 },
        retryCount: 'NaN',
      },
    ]);
    const syncStoreRaw = JSON.stringify({
      workoutQueue: [{ clientSyncId: 'wk-nan-1', retryCount: 'bad', clientCapturedAt: '2026-12-06T09:01:00.000Z' }],
      nutritionQueue: [{ clientSyncId: 'nu-nan-1', retryCount: null, clientCapturedAt: '2026-12-06T09:02:00.000Z' }],
      photoQueue: [{ clientSyncId: 'ph-nan-1', localFileUri: 'file:///p.jpg', weightKg: 'invalid', clientCapturedAt: '2026-12-06T09:03:00.000Z' }],
    });
    const snapshotRaw = JSON.stringify({
      mealSlots: [{ id: 'slot-nan-1', name: 'Colazione', slotOrder: 'xyz', isActive: true }],
      foodItems: [
        {
          id: 'food-nan-1',
          name: 'Avena Coerced',
          calories100g: 'not-a-number',
          protein100g: 'bad',
          carbs100g: 'NaN',
          fat100g: 'Infinity',
          fiber100g: 'bad',
        },
      ],
      recipes: [
        {
          id: 'rec-nan-1',
          name: 'Porridge',
          defaultServings: 'bad',
          finishedWeightG: 'NaN',
          ingredients: [{ id: 'ing-nan-1', foodItemId: 'food-nan-1', quantity: 'abc', unit: 'g' }],
        },
      ],
      nutritionLogs: [
        {
          id: 'nlog-nan-1',
          foodItemId: 'food-nan-1',
          mealSlotId: 'slot-nan-1',
          loggedAt: '2026-12-06T08:00:00.000Z',
          mealType: 'BREAKFAST',
          quantityG: 'bad',
          caloriesConsumed: 'xyz',
          proteinConsumed: 'NaN',
        },
      ],
      measurements: [
        { id: 'meas-nan-skip', weightKg: 'not-a-number', recordedAt: '2026-12-06' },
        { id: 'meas-str-ok', weightKg: '74.5', bodyFatPercentage: 'bad', recordedAt: '2026-12-06' },
      ],
      workoutPlans: [
        {
          id: 'plan-nan-1',
          name: 'Full Body',
          workoutDays: [
            {
              id: 'day-nan-1',
              name: 'Day A',
              orderIndex: 'bad',
              dayOrder: 'NaN',
              exercises: [
                {
                  id: 'dex-nan-1',
                  exerciseId: 'seed-panca-piana-con-bilanciere',
                  orderIndex: 'NaN',
                  sets: 'xyz',
                  repsTarget: '8-10',
                  weightTargetKg: 'bad',
                  rpeTarget: 'NaN',
                  restSeconds: 'bad',
                  exercise: { name: 'Bench', category: 'CHEST', defaultMetValue: 'NaN' },
                },
              ],
            },
          ],
        },
      ],
      workoutLogs: [
        {
          id: 'wlog-nan-1',
          planId: 'plan-nan-1',
          date: '2026-12-06T10:00:00.000Z',
          calorieModelVersion: 'bad',
          durationMinutes: 'NaN',
          logExercises: [
            {
              id: 'wlex-nan-1',
              exerciseId: 'seed-panca-piana-con-bilanciere',
              exerciseNameSnapshot: 'Bench',
              logSets: [
                { id: 'set-nan-1', orderIndex: 'bad', weightKg: 'NaN', repsCompleted: 'xyz', rpe: 'bad' },
              ],
            },
          ],
        },
      ],
    });

    const res = await migrateLegacyAsyncStorage(adapter, {
      getItem: async (key: string) => {
        if (key === LEGACY_ASYNC_KEYS.OFFLINE_OUTBOX) return outboxRaw;
        if (key === LEGACY_ASYNC_KEYS.SYNC_STORE) return syncStoreRaw;
        if (key === LEGACY_ASYNC_KEYS.PULLED_SNAPSHOT) return snapshotRaw;
        return null;
      },
    });

    expect(res.migrated).toBe(true);
    expect(getSyncState(LEGACY_MIGRATION_DONE_KEY, adapter)).toBe('1');
    expect(res.migratedCounts).toEqual({
      outbox: 3,
      mealSlots: 1,
      foodItems: 1,
      recipes: 1,
      nutritionLogs: 1,
      measurements: 1,
      workoutPlans: 1,
      workoutLogs: 1,
      progressMedia: 1,
    });
    expect(listPendingOutboxMutations(10, adapter).every((m) => m.retryCount === 0)).toBe(true);
    expect(listMealSlots(adapter)[0]?.slotOrder).toBe(0);
    expect(listFoods(10, adapter)[0]?.calories100g).toBe(0);
  });

  it('coalesces concurrent initializeDatabase(dbOverride) calls targeting the same adapter without double-migrating or double-seeding', async () => {
    const asyncMap = getTestAsyncStorageMap();
    asyncMap.set(LEGACY_ASYNC_KEYS.THEME, 'dark');

    const getItemSpy = vi.mocked(AsyncStorage.getItem).mockImplementation(async (key: string) => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      return asyncMap.get(key) ?? null;
    });

    const p1 = initializeDatabase(adapter);
    const p2 = initializeDatabase(adapter);
    expect(p1).toBe(p2);

    const [db1, db2] = await Promise.all([p1, p2]);
    expect(db1).toBe(adapter);
    expect(db2).toBe(adapter);
    // Exactly 7 AsyncStorage keys read once (never 14)
    expect(getItemSpy).toHaveBeenCalledTimes(7);

    // Calling again after completion stays idempotent
    const db3 = await initializeDatabase(adapter);
    expect(db3).toBe(adapter);
    expect(getItemSpy).toHaveBeenCalledTimes(7);

    // Distinct dbOverride still switches cleanly
    const dbPath2 = path.join(tmpDir, 'harukaizen-switch.db');
    const adapter2 = new NodeSqliteAdapter(dbPath2);
    try {
      const switched = await initializeDatabase(adapter2);
      expect(switched).toBe(adapter2);
      expect(getItemSpy).toHaveBeenCalledTimes(14);
    } finally {
      resetDatabaseForTests();
      try {
        adapter2.closeSync();
      } catch {
        // ignore if already closed
      }
    }
  });

  it('upgrades a real v1 database non-destructively to v6 while preserving existing user rows', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);
    updateLocalSettings(
      { goalType: 'CUT', targetWeightKg: 71.5 },
      { syncStatus: 'LOCAL_ONLY' },
      adapter,
    );

    const now = '2026-12-01T08:00:00.000Z';
    adapter.runSync(
      `INSERT INTO local_food_items (id, client_side_id, source, name, calories_100g, protein_100g, carbs_100g, fat_100g, created_at, updated_at)
       VALUES ('v1-food-1', 'v1-food-csid', 'CUSTOM', 'Avena Integrale V1', 370, 13, 60, 7, ?, ?);`,
      [now, now],
    );
    adapter.runSync(
      `INSERT INTO local_nutrition_logs (id, client_side_id, food_item_id, logged_at, meal_type, entry_type, custom_food_name, quantity_g, calories_consumed, protein_consumed, carbs_consumed, fat_consumed, created_at, updated_at)
       VALUES ('v1-nlog-1', 'v1-nlog-csid', 'v1-food-1', '2026-12-01T08:30:00.000Z', 'BREAKFAST', 'FOOD_ITEM', 'Avena Integrale V1', 80, 296, 10.4, 48, 5.6, ?, ?);`,
      [now, now],
    );
    adapter.runSync(
      `INSERT INTO local_measurements (id, client_side_id, recorded_at, weight_kg, created_at, updated_at)
       VALUES ('v1-meas-1', 'v1-meas-csid', '2026-12-01T07:00:00.000Z', 78.4, ?, ?);`,
      [now, now],
    );

    // Simulate pre-v2 / v1 database schema state before running migration
    adapter.runSync(`DROP TABLE IF EXISTS local_biometric_samples;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_daily_biometrics;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_health_sync_state;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_muscle_volume_thresholds;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_hydration_logs;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_favorite_foods;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_adaptive_check_ins;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_seed_metadata;`);
    adapter.runSync(`ALTER TABLE local_food_items DROP COLUMN micronutrients_json;`);
    adapter.runSync(`ALTER TABLE local_nutrition_logs DROP COLUMN micronutrients_consumed_json;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN daily_water_target_ml;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN target_mode_settings_json;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN target_weight_kg;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN paired_email;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN paired_user_id;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN app_mode;`);
    adapter.runSync(`PRAGMA user_version = 1;`);
    expect(getUserVersion(adapter)).toBe(1);

    runMigrations(adapter);
    expect(getUserVersion(adapter)).toBe(7);

    const tables = adapter
      .getAllSync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table';`)
      .map((r) => r.name);
    for (const tableName of CORE_TABLE_NAMES) {
      expect(tables).toContain(tableName);
    }

    const preservedSettings = getSettings(adapter);
    expect(preservedSettings.goalType).toBe('CUT');
    expect(preservedSettings.appMode).toBe('UNBOARDED');
    expect(preservedSettings.dailyWaterTargetMl).toBeNull();

    const preservedFood = adapter.getFirstSync<{ name: string }>(
      `SELECT name FROM local_food_items WHERE id = 'v1-food-1';`,
    );
    const preservedLog = adapter.getFirstSync<{ calories_consumed: number }>(
      `SELECT calories_consumed FROM local_nutrition_logs WHERE id = 'v1-nlog-1';`,
    );
    const preservedMeas = adapter.getFirstSync<{ weight_kg: number }>(
      `SELECT weight_kg FROM local_measurements WHERE id = 'v1-meas-1';`,
    );

    expect(preservedFood?.name).toBe('Avena Integrale V1');
    expect(preservedLog?.calories_consumed).toBe(296);
    expect(preservedMeas?.weight_kg).toBe(78.4);
  });

  it('upgrades a real v2 database non-destructively to v6 while preserving existing user rows', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);
    setAppMode('STANDALONE', { pairedUserId: null, pairedEmail: null }, adapter);
    updateLocalSettings(
      { goalType: 'BULK', targetWeightKg: 82.5 },
      { syncStatus: 'LOCAL_ONLY' },
      adapter,
    );

    const now = '2026-12-02T09:00:00.000Z';
    adapter.runSync(
      `INSERT INTO local_food_items (id, client_side_id, source, name, calories_100g, protein_100g, carbs_100g, fat_100g, created_at, updated_at)
       VALUES ('v2-food-1', 'v2-food-csid', 'CUSTOM', 'Riso Basmati V2', 350, 7.5, 78, 0.9, ?, ?);`,
      [now, now],
    );
    adapter.runSync(
      `INSERT INTO local_nutrition_logs (id, client_side_id, food_item_id, logged_at, meal_type, entry_type, custom_food_name, quantity_g, calories_consumed, protein_consumed, carbs_consumed, fat_consumed, created_at, updated_at)
       VALUES ('v2-nlog-1', 'v2-nlog-csid', 'v2-food-1', '2026-12-02T12:30:00.000Z', 'LUNCH', 'FOOD_ITEM', 'Riso Basmati V2', 100, 350, 7.5, 78, 0.9, ?, ?);`,
      [now, now],
    );
    adapter.runSync(
      `INSERT INTO local_measurements (id, client_side_id, recorded_at, weight_kg, created_at, updated_at)
       VALUES ('v2-meas-1', 'v2-meas-csid', '2026-12-02T07:00:00.000Z', 77.9, ?, ?);`,
      [now, now],
    );

    // Simulate v2 schema right before v3->v7 migration runs
    adapter.runSync(`DROP TABLE IF EXISTS local_biometric_samples;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_daily_biometrics;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_health_sync_state;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_muscle_volume_thresholds;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_hydration_logs;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_favorite_foods;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_adaptive_check_ins;`);
    adapter.runSync(`ALTER TABLE local_food_items DROP COLUMN micronutrients_json;`);
    adapter.runSync(`ALTER TABLE local_nutrition_logs DROP COLUMN micronutrients_consumed_json;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN daily_water_target_ml;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN target_mode_settings_json;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN gym_plate_preferences_json;`);
    adapter.runSync(`PRAGMA user_version = 2;`);
    expect(getUserVersion(adapter)).toBe(2);

    runMigrations(adapter);
    expect(getUserVersion(adapter)).toBe(7);

    const tables = adapter
      .getAllSync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table';`)
      .map((r) => r.name);
    expect(tables).toContain('local_favorite_foods');
    expect(tables).toContain('local_adaptive_check_ins');
    expect(tables).toContain('local_hydration_logs');
    expect(tables).toContain('local_muscle_volume_thresholds');
    expect(tables).toContain('local_daily_biometrics');
    expect(tables).toContain('local_biometric_samples');
    expect(tables).toContain('local_health_sync_state');

    const preservedSettings = getSettings(adapter);
    expect(preservedSettings.appMode).toBe('STANDALONE');
    expect(preservedSettings.goalType).toBe('BULK');
    expect(preservedSettings.targetWeightKg).toBe(82.5);
    expect(preservedSettings.dailyWaterTargetMl).toBeNull();

    const settingsColumns = adapter
      .getAllSync<{ name: string }>(`PRAGMA table_info(local_settings);`)
      .map((c) => c.name);
    expect(settingsColumns).toContain('target_mode_settings_json');
    expect(settingsColumns).toContain('daily_water_target_ml');
    expect(settingsColumns).toContain('gym_plate_preferences_json');

    expect(
      adapter.getFirstSync<{ name: string }>(`SELECT name FROM local_food_items WHERE id = 'v2-food-1';`)
        ?.name,
    ).toBe('Riso Basmati V2');
    expect(
      adapter.getFirstSync<{ quantity_g: number }>(
        `SELECT quantity_g FROM local_nutrition_logs WHERE id = 'v2-nlog-1';`,
      )?.quantity_g,
    ).toBe(100);
    expect(
      adapter.getFirstSync<{ weight_kg: number }>(
        `SELECT weight_kg FROM local_measurements WHERE id = 'v2-meas-1';`,
      )?.weight_kg,
    ).toBe(77.9);
  });

  it('upgrades a real v3 database non-destructively to v6 while preserving v3 rows and adding Sprint 5/7/8 schema', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);
    setAppMode('CLOUD_PAIRED', { pairedUserId: 'usr-v3', pairedEmail: 'v3@harukaizen.it' }, adapter);
    updateLocalSettings(
      {
        goalType: 'CUT',
        targetWeightKg: 70,
        targetModeSettings: {
          dayTypeCyclingEnabled: true,
          workoutDayCalorieDeltaPct: 12,
          restDayCalorieDeltaPct: -10,
          carbsModulationPriority: true,
          scheduledWorkoutDays: [1, 3, 5],
          autoDetectFromWorkoutLogs: true,
        },
      },
      { syncStatus: 'SYNCED' },
      adapter,
    );

    const now = '2026-12-03T10:00:00.000Z';
    adapter.runSync(
      `INSERT INTO local_food_items (id, client_side_id, source, name, calories_100g, protein_100g, carbs_100g, fat_100g, created_at, updated_at)
       VALUES ('v3-food-1', 'v3-food-csid', 'CUSTOM', 'Fage 0% V3', 54, 10.3, 3.6, 0, ?, ?);`,
      [now, now],
    );
    adapter.runSync(
      `INSERT INTO local_favorite_foods (id, client_side_id, food_item_id, default_quantity_g, default_meal_type, pinned_order, created_at, updated_at)
       VALUES ('v3-fav-1', 'v3-fav-csid', 'v3-food-1', 170, 'BREAKFAST', 0, ?, ?);`,
      [now, now],
    );

    // Simulate v3 schema right before v4->v7 migration runs
    adapter.runSync(`DROP TABLE IF EXISTS local_biometric_samples;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_daily_biometrics;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_health_sync_state;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_muscle_volume_thresholds;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_hydration_logs;`);
    adapter.runSync(`ALTER TABLE local_food_items DROP COLUMN micronutrients_json;`);
    adapter.runSync(`ALTER TABLE local_nutrition_logs DROP COLUMN micronutrients_consumed_json;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN daily_water_target_ml;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN gym_plate_preferences_json;`);
    adapter.runSync(`PRAGMA user_version = 3;`);
    expect(getUserVersion(adapter)).toBe(3);

    runMigrations(adapter);
    expect(getUserVersion(adapter)).toBe(7);

    const tables = adapter
      .getAllSync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table';`)
      .map((r) => r.name);
    expect(tables).toContain('local_hydration_logs');
    expect(tables).toContain('local_muscle_volume_thresholds');
    expect(tables).toContain('local_daily_biometrics');
    expect(tables).toContain('local_biometric_samples');
    expect(tables).toContain('local_health_sync_state');

    const preservedSettings = getSettings(adapter);
    expect(preservedSettings.appMode).toBe('CLOUD_PAIRED');
    expect(preservedSettings.pairedEmail).toBe('v3@harukaizen.it');
    expect(preservedSettings.targetModeSettings.dayTypeCyclingEnabled).toBe(true);
    expect(preservedSettings.targetModeSettings.scheduledWorkoutDays).toEqual([1, 3, 5]);
    expect(preservedSettings.dailyWaterTargetMl).toBeNull();

    expect(
      adapter.getFirstSync<{ name: string }>(`SELECT name FROM local_food_items WHERE id = 'v3-food-1';`)
        ?.name,
    ).toBe('Fage 0% V3');
    expect(
      adapter.getFirstSync<{ default_quantity_g: number }>(
        `SELECT default_quantity_g FROM local_favorite_foods WHERE id = 'v3-fav-1';`,
      )?.default_quantity_g,
    ).toBe(170);
  });

  it('upgrades a real v4 database non-destructively to v7 preserving workout rows and adding gym_plate_preferences_json + progression + v6/v7 indexes', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);
    updateLocalSettings({ dailyWaterTargetMl: 3100, goalType: 'BULK' }, { syncStatus: 'SYNCED' }, adapter);

    const now = '2026-12-10T10:00:00.000Z';
    adapter.runSync(
      `INSERT INTO local_workout_logs (id, client_side_id, date, day_name_snapshot, finished_at, sync_status, created_at, updated_at)
       VALUES ('v4-wlog-1', 'v4-wlog-csid', ?, 'Push V4', ?, 'SYNCED', ?, ?);`,
      [now, now, now, now],
    );

    // Roll back v5/v6/v7 additions to simulate v4 DB
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_workout_logs_history;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_workout_log_ex_lookup;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_workout_log_sets_order;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_workout_day_exercises_block;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_workout_log_exercises_order;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_muscle_volume_thresholds_deleted;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_biometric_samples;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_daily_biometrics;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_health_sync_state;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_muscle_volume_thresholds;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN gym_plate_preferences_json;`);
    adapter.runSync(`PRAGMA user_version = 4;`);
    expect(getUserVersion(adapter)).toBe(4);

    runMigrations(adapter);
    expect(getUserVersion(adapter)).toBe(7);

    const settingsColumns = adapter
      .getAllSync<{ name: string }>(`PRAGMA table_info(local_settings);`)
      .map((c) => c.name);
    expect(settingsColumns).toContain('gym_plate_preferences_json');

    const indexNames = adapter
      .getAllSync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'index';`)
      .map((r) => r.name);
    expect(indexNames).toContain('idx_local_workout_logs_history');
    expect(indexNames).toContain('idx_local_workout_log_ex_lookup');
    expect(indexNames).toContain('idx_local_workout_log_sets_order');
    expect(indexNames).toContain('idx_local_workout_day_exercises_block');
    expect(indexNames).toContain('idx_local_workout_log_exercises_order');
    expect(indexNames).toContain('idx_local_muscle_volume_thresholds_deleted');

    expect(getSettings(adapter).dailyWaterTargetMl).toBe(3100);
    expect(
      adapter.getFirstSync<{ day_name_snapshot: string }>(
        `SELECT day_name_snapshot FROM local_workout_logs WHERE id = 'v4-wlog-1';`,
      )?.day_name_snapshot,
    ).toBe('Push V4');
  });

  it('upgrades a real v5 database non-destructively to v6 preserving workout data, backfilling seeded muscles, and enabling local_muscle_volume_thresholds', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);

    const now = '2026-12-20T10:00:00.000Z';
    adapter.runSync(
      `INSERT INTO local_workout_plans (id, client_side_id, name, is_active, created_at, updated_at)
       VALUES ('v5-plan-1', 'v5-plan-csid', 'Upper Lower V5', 1, ?, ?);`,
      [now, now],
    );
    adapter.runSync(
      `INSERT INTO local_workout_days (id, workout_plan_id, name, order_index)
       VALUES ('v5-day-1', 'v5-plan-1', 'Upper A', 1);`,
    );
    adapter.runSync(
      `INSERT INTO local_workout_day_exercises (id, workout_day_id, exercise_id, order_index, sets, reps_target, rest_seconds, notes)
       VALUES ('v5-wde-1', 'v5-day-1', 'seed-panca-piana-con-bilanciere', 1, 4, '6-8', 120, 'Focus fermo al petto');`,
    );
    adapter.runSync(
      `INSERT INTO local_workout_logs (id, client_side_id, plan_id, date, day_name_snapshot, finished_at, sync_status, created_at, updated_at)
       VALUES ('v5-wlog-1', 'v5-wlog-csid', 'v5-plan-1', '2026-12-20', 'Upper A', ?, 'SYNCED', ?, ?);`,
      [now, now, now],
    );
    adapter.runSync(
      `INSERT INTO local_workout_log_exercises (id, workout_log_id, exercise_id, exercise_name_snapshot, notes, is_extra_exercise, is_skipped)
       VALUES ('v5-wle-1', 'v5-wlog-1', 'seed-panca-piana-con-bilanciere', 'Panca Piana con Bilanciere', 'Clean sets', 0, 0);`,
    );
    adapter.runSync(
      `INSERT INTO local_workout_log_sets (id, client_side_id, workout_log_exercise_id, order_index, set_order, set_type, reps_completed, weight_kg, rpe)
       VALUES ('v5-wls-1', 'v5-wls-csid', 'v5-wle-1', 1, 1, 'WORKING', 8, 90, 8.5);`,
    );

    // Roll back v6/v7 schema elements to simulate an authentic v5 database before upgrade
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_workout_day_exercises_block;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_workout_log_exercises_order;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_muscle_volume_thresholds_deleted;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_biometric_samples;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_daily_biometrics;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_health_sync_state;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_muscle_volume_thresholds;`);

    adapter.runSync(`ALTER TABLE local_workout_day_exercises DROP COLUMN block_id;`);
    adapter.runSync(`ALTER TABLE local_workout_day_exercises DROP COLUMN block_type;`);
    adapter.runSync(`ALTER TABLE local_workout_day_exercises DROP COLUMN block_position;`);
    adapter.runSync(`ALTER TABLE local_workout_day_exercises DROP COLUMN round_rest_seconds;`);
    adapter.runSync(`ALTER TABLE local_workout_day_exercises DROP COLUMN intra_block_rest_seconds;`);

    adapter.runSync(`ALTER TABLE local_workout_log_exercises DROP COLUMN order_index;`);
    adapter.runSync(`ALTER TABLE local_workout_log_exercises DROP COLUMN block_id;`);
    adapter.runSync(`ALTER TABLE local_workout_log_exercises DROP COLUMN block_type;`);
    adapter.runSync(`ALTER TABLE local_workout_log_exercises DROP COLUMN block_position;`);
    adapter.runSync(`ALTER TABLE local_workout_log_exercises DROP COLUMN round_rest_seconds;`);
    adapter.runSync(`ALTER TABLE local_workout_log_exercises DROP COLUMN intra_block_rest_seconds;`);

    adapter.runSync(`ALTER TABLE local_exercises DROP COLUMN primary_muscle_group;`);
    adapter.runSync(`ALTER TABLE local_exercises DROP COLUMN secondary_muscle_groups_json;`);
    adapter.runSync(`ALTER TABLE local_exercises DROP COLUMN is_unilateral;`);

    adapter.runSync(`PRAGMA user_version = 5;`);
    expect(getUserVersion(adapter)).toBe(5);

    // Run v5 -> v7 non-destructive upgrade
    const upgradedVersion = runMigrations(adapter);
    expect(upgradedVersion).toBe(7);
    expect(getUserVersion(adapter)).toBe(7);

    // Existing v5 rows survived intact with expected defaults
    const planRow = adapter.getFirstSync<{ name: string }>(
      `SELECT name FROM local_workout_plans WHERE id = 'v5-plan-1';`,
    );
    expect(planRow?.name).toBe('Upper Lower V5');

    const dayExRow = adapter.getFirstSync<{
      sets: number;
      reps_target: string;
      block_id: string | null;
      block_type: string;
      block_position: number | null;
    }>(
      `SELECT sets, reps_target, block_id, block_type, block_position
       FROM local_workout_day_exercises
       WHERE id = 'v5-wde-1';`,
    );
    expect(dayExRow).toEqual({
      sets: 4,
      reps_target: '6-8',
      block_id: null,
      block_type: 'STRAIGHT',
      block_position: null,
    });

    const logExRow = adapter.getFirstSync<{
      exercise_name_snapshot: string;
      order_index: number;
      block_id: string | null;
      block_type: string;
    }>(
      `SELECT exercise_name_snapshot, order_index, block_id, block_type
       FROM local_workout_log_exercises
       WHERE id = 'v5-wle-1';`,
    );
    expect(logExRow).toEqual({
      exercise_name_snapshot: 'Panca Piana con Bilanciere',
      order_index: 1,
      block_id: null,
      block_type: 'STRAIGHT',
    });

    const setRow = adapter.getFirstSync<{ weight_kg: number; reps_completed: number }>(
      `SELECT weight_kg, reps_completed FROM local_workout_log_sets WHERE id = 'v5-wls-1';`,
    );
    expect(setRow).toEqual({ weight_kg: 90, reps_completed: 8 });

    // Existing v5 seeded exercises were deterministically backfilled
    const bench = getExerciseById('seed-panca-piana-con-bilanciere', adapter);
    expect(bench?.primaryMuscleGroup).toBe(AnatomicalMuscleGroup.CHEST);
    expect(bench?.secondaryMuscleGroups).toEqual([
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ]);
    expect(bench?.isUnilateral).toBe(false);

    const singleArmRow = getExerciseById('seed-rematore-con-manubrio-singolo', adapter);
    expect(singleArmRow?.primaryMuscleGroup).toBe(AnatomicalMuscleGroup.LATS);
    expect(singleArmRow?.isUnilateral).toBe(true);

    const treadmill = getExerciseById('seed-corsa-su-tapis-roulant', adapter);
    expect(treadmill?.primaryMuscleGroup).toBeNull();
    expect(treadmill?.secondaryMuscleGroups).toEqual([]);

    // All 54 non-cardio seeded exercises have valid primary_muscle_group
    const nonCardioMissing = adapter.getFirstSync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM local_exercises
       WHERE id LIKE 'seed-%' AND category != 'CARDIO' AND primary_muscle_group IS NULL;`,
    );
    expect(nonCardioMissing?.cnt).toBe(0);

    // local_muscle_volume_thresholds works and new indexes exist
    const indexNames = adapter
      .getAllSync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'index';`)
      .map((r) => r.name);
    expect(indexNames).toContain('idx_local_workout_day_exercises_block');
    expect(indexNames).toContain('idx_local_workout_log_exercises_order');
    expect(indexNames).toContain('idx_local_muscle_volume_thresholds_deleted');

    const savedThreshold = upsertMuscleVolumeThreshold(
      { muscleGroup: AnatomicalMuscleGroup.CHEST, mev: 10, mavMin: 14, mavMax: 20, mrv: 24 },
      adapter,
    );
    expect(savedThreshold.muscleGroup).toBe(AnatomicalMuscleGroup.CHEST);
    expect(savedThreshold.mev).toBe(10);
  });

  it('supports exerciseRepository anatomical CRUD with fallback resolution and secondary deduplication', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);

    // Custom exercise without explicit anatomical fields falls back deterministically
    const createdAuto = createExercise(
      {
        name: 'Curl Manubri Inclinata',
        category: 'ARMS',
        equipment: 'DUMBBELL',
      },
      adapter,
    );
    expect(createdAuto.primaryMuscleGroup).toBe(AnatomicalMuscleGroup.BICEPS);
    expect(createdAuto.secondaryMuscleGroups).toEqual([]);
    expect(createdAuto.isUnilateral).toBe(false);

    // Explicit anatomical fields deduplicate secondaries and strip primary
    const createdExplicit = createExercise(
      {
        name: 'Spinte Manubri Unilaterali',
        category: 'CHEST',
        primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
        secondaryMuscleGroups: [
          AnatomicalMuscleGroup.CHEST,
          AnatomicalMuscleGroup.TRICEPS,
          AnatomicalMuscleGroup.TRICEPS,
          AnatomicalMuscleGroup.FRONT_DELT,
        ],
        isUnilateral: true,
      },
      adapter,
    );
    expect(createdExplicit.primaryMuscleGroup).toBe(AnatomicalMuscleGroup.CHEST);
    expect(createdExplicit.secondaryMuscleGroups).toEqual([
      AnatomicalMuscleGroup.TRICEPS,
      AnatomicalMuscleGroup.FRONT_DELT,
    ]);
    expect(createdExplicit.isUnilateral).toBe(true);

    // Filter listExercises by primaryMuscleGroup
    const chestExercises = listExercises(undefined, adapter, AnatomicalMuscleGroup.CHEST);
    expect(chestExercises.some((e) => e.id === createdExplicit.id)).toBe(true);
    expect(chestExercises.every((e) => e.primaryMuscleGroup === AnatomicalMuscleGroup.CHEST)).toBe(
      true,
    );

    const updated = updateExercise(
      createdExplicit.id,
      {
        primaryMuscleGroup: AnatomicalMuscleGroup.FRONT_DELT,
        secondaryMuscleGroups: [
          AnatomicalMuscleGroup.FRONT_DELT,
          AnatomicalMuscleGroup.TRICEPS,
        ],
      },
      adapter,
    );
    expect(updated?.primaryMuscleGroup).toBe(AnatomicalMuscleGroup.FRONT_DELT);
    expect(updated?.secondaryMuscleGroups).toEqual([AnatomicalMuscleGroup.TRICEPS]);
  });

  it('validates muscleVolumeRepository thresholds, resolves 3-tier fallbacks with soft-delete, and computes offline heatmap', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);

    // 1. Validation rejects invalid 0 <= mev <= mavMin <= mavMax <= mrv orderings
    expect(() =>
      upsertMuscleVolumeThreshold(
        { muscleGroup: AnatomicalMuscleGroup.CHEST, mev: -1, mavMin: 12, mavMax: 18, mrv: 22 },
        adapter,
      ),
    ).toThrow(/MEV/);
    expect(() =>
      upsertMuscleVolumeThreshold(
        { muscleGroup: AnatomicalMuscleGroup.CHEST, mev: 14, mavMin: 12, mavMax: 18, mrv: 22 },
        adapter,
      ),
    ).toThrow(/MEV/);
    expect(() =>
      upsertMuscleVolumeThreshold(
        { muscleGroup: AnatomicalMuscleGroup.CHEST, mev: 8, mavMin: 20, mavMax: 18, mrv: 22 },
        adapter,
      ),
    ).toThrow(/MAV/);
    expect(() =>
      upsertMuscleVolumeThreshold(
        { muscleGroup: AnatomicalMuscleGroup.CHEST, mev: 8, mavMin: 12, mavMax: 24, mrv: 22 },
        adapter,
      ),
    ).toThrow(/MRV/);
    // Partial override conflicting with inherited default mavMin (12) is also rejected
    expect(() =>
      upsertMuscleVolumeThreshold(
        { muscleGroup: AnatomicalMuscleGroup.CHEST, mev: 15 },
        adapter,
      ),
    ).toThrow(/MEV/);

    // 2. 3-tier fallback resolution: mesocycle -> user -> system default
    const userOverride = upsertMuscleVolumeThreshold(
      {
        muscleGroup: AnatomicalMuscleGroup.CHEST,
        mev: 10,
        mavMin: 14,
        mavMax: 20,
        mrv: 24,
      },
      adapter,
    );
    expect(userOverride.clientSideId).toBeTruthy();
    expect(userOverride.syncStatus).toBe('PENDING_SYNC');

    const mesoOverride = upsertMuscleVolumeThreshold(
      {
        muscleGroup: AnatomicalMuscleGroup.CHEST,
        mesocycleKey: 'meso-hypertrophy-1',
        mev: 11,
        mavMax: 21,
      },
      adapter,
    );
    expect(mesoOverride.mesocycleKey).toBe('meso-hypertrophy-1');

    const resolvedMeso = getResolvedMuscleVolumeThresholds('meso-hypertrophy-1', adapter);
    expect(resolvedMeso[AnatomicalMuscleGroup.CHEST].values).toEqual({
      mev: 11, // from mesocycle
      mavMin: 14, // inherited from user override
      mavMax: 21, // from mesocycle
      mrv: 24, // inherited from user override
    });
    expect(resolvedMeso[AnatomicalMuscleGroup.CHEST].source).toBe('MESOCYCLE');

    // Soft-deleting mesocycle override falls back cleanly to user tier
    const deletedMeso = deleteMuscleVolumeThreshold(
      AnatomicalMuscleGroup.CHEST,
      'meso-hypertrophy-1',
      adapter,
    );
    expect(deletedMeso?.deletedAt).toBeTruthy();
    expect(listMuscleVolumeThresholds('meso-hypertrophy-1', adapter)).toHaveLength(1);

    const afterDeleteMeso = getResolvedMuscleVolumeThresholds('meso-hypertrophy-1', adapter);
    expect(afterDeleteMeso[AnatomicalMuscleGroup.CHEST].values).toEqual({
      mev: 10,
      mavMin: 14,
      mavMax: 20,
      mrv: 24,
    });
    expect(afterDeleteMeso[AnatomicalMuscleGroup.CHEST].source).toBe('USER');

    // Soft-deleting user override falls back cleanly to system default
    deleteMuscleVolumeThreshold(AnatomicalMuscleGroup.CHEST, '', adapter);
    const afterDeleteUser = getResolvedMuscleVolumeThresholds('', adapter);
    expect(afterDeleteUser[AnatomicalMuscleGroup.CHEST].values).toEqual({
      mev: 8,
      mavMin: 12,
      mavMax: 20,
      mrv: 22,
    });
    expect(afterDeleteUser[AnatomicalMuscleGroup.CHEST].source).toBe('DEFAULT');

    // Sync helpers work cleanly
    const syncedOverride = upsertMuscleVolumeThreshold(
      { muscleGroup: AnatomicalMuscleGroup.LATS, mev: 9, mavMin: 12, mavMax: 18, mrv: 24 },
      adapter,
    );
    expect(listUnsyncedMuscleThresholds(adapter).some((t) => t.id === syncedOverride.id)).toBe(
      true,
    );
    markMuscleThresholdSynced(syncedOverride.clientSideId!, 'srv-thresh-lats', adapter);
    expect(listUnsyncedMuscleThresholds(adapter).some((t) => t.id === syncedOverride.id)).toBe(
      false,
    );

    const serverPulled = upsertMuscleThresholdFromServer(
      {
        id: 'srv-thresh-quads',
        clientSideId: 'cid-thresh-quads',
        mesocycleKey: '',
        muscleGroup: 'QUADS',
        mev: 9,
        mavMin: 13,
        mavMax: 19,
        mrv: 21,
        updatedAt: '2026-12-25T10:00:00.000Z',
      },
      adapter,
    );
    expect(serverPulled?.serverId).toBe('srv-thresh-quads');
    expect(
      getResolvedMuscleVolumeThresholds('', adapter)[AnatomicalMuscleGroup.QUADS].values.mev,
    ).toBe(9);

    // 3. Offline Muscle Volume Heatmap: NO_DATA before completed sessions
    const emptyHeatmap = getLocalMuscleVolumeHeatmap(
      { fromIso: '2026-12-20', toIso: '2026-12-26' },
      adapter,
    );
    expect(emptyHeatmap.periodStats.totalSessions).toBe(0);
    expect(
      emptyHeatmap.muscles.every((m) => m.status === MuscleVolumeStatus.NO_DATA),
    ).toBe(true);

    // Insert completed workout log inside window with Bench Press (3 WORKING + 2 WARMUP) + Single-arm Row (4 WORKING)
    const createdAt = '2026-12-22T18:00:00.000Z';
    adapter.runSync(
      `INSERT INTO local_workout_logs (id, client_side_id, date, day_name_snapshot, finished_at, sync_status, created_at, updated_at)
       VALUES ('hm-log-1', 'hm-log-1-cid', '2026-12-22', 'Upper Offline', ?, 'LOCAL_ONLY', ?, ?);`,
      [createdAt, createdAt, createdAt],
    );
    // Unfinished log must be ignored
    adapter.runSync(
      `INSERT INTO local_workout_logs (id, client_side_id, date, day_name_snapshot, finished_at, sync_status, created_at, updated_at)
       VALUES ('hm-log-unfinished', 'hm-log-unf-cid', '2026-12-22', 'Draft', NULL, 'LOCAL_ONLY', ?, ?);`,
      [createdAt, createdAt],
    );

    adapter.runSync(
      `INSERT INTO local_workout_log_exercises (id, workout_log_id, exercise_id, order_index, exercise_name_snapshot, is_skipped)
       VALUES ('hm-ex-bench', 'hm-log-1', 'seed-panca-piana-con-bilanciere', 1, 'Panca Piana con Bilanciere', 0);`,
    );
    adapter.runSync(
      `INSERT INTO local_workout_log_exercises (id, workout_log_id, exercise_id, order_index, exercise_name_snapshot, is_skipped)
       VALUES ('hm-ex-row', 'hm-log-1', 'seed-rematore-con-manubrio-singolo', 2, 'Rematore con Manubrio Singolo', 0);`,
    );
    // Skipped exercise must be excluded
    adapter.runSync(
      `INSERT INTO local_workout_log_exercises (id, workout_log_id, exercise_id, order_index, exercise_name_snapshot, is_skipped)
       VALUES ('hm-ex-skipped', 'hm-log-1', 'seed-curl-con-bilanciere-sagomato-ez', 3, 'Curl con Bilanciere Sagomato EZ', 1);`,
    );
    adapter.runSync(
      `INSERT INTO local_workout_log_exercises (id, workout_log_id, exercise_id, order_index, exercise_name_snapshot, is_skipped)
       VALUES ('hm-ex-draft', 'hm-log-unfinished', 'seed-squat-posteriore-con-bilanciere', 1, 'Squat Posteriore con Bilanciere', 0);`,
    );

    // 2 WARMUP sets + 3 WORKING sets for Bench Press
    adapter.runSync(
      `INSERT INTO local_workout_log_sets (id, workout_log_exercise_id, order_index, set_order, set_type, reps_completed, weight_kg)
       VALUES
       ('hm-s1', 'hm-ex-bench', 1, 1, 'WARMUP', 10, 40),
       ('hm-s2', 'hm-ex-bench', 2, 2, 'WARMUP', 5, 60),
       ('hm-s3', 'hm-ex-bench', 3, 3, 'WORKING', 8, 85),
       ('hm-s4', 'hm-ex-bench', 4, 4, 'WORKING', 8, 85),
       ('hm-s5', 'hm-ex-bench', 5, 5, 'DROPSET', 10, 70),
       ('hm-s6', 'hm-ex-row', 1, 1, 'WORKING', 10, 32),
       ('hm-s7', 'hm-ex-row', 2, 2, 'WORKING', 10, 32),
       ('hm-s8', 'hm-ex-row', 3, 3, 'WORKING', 10, 32),
       ('hm-s9', 'hm-ex-row', 4, 4, 'WORKING', 10, 32),
       ('hm-s10', 'hm-ex-skipped', 1, 1, 'WORKING', 12, 30),
       ('hm-s11', 'hm-ex-draft', 1, 1, 'WORKING', 5, 120);`,
    );

    const heatmap = getLocalMuscleVolumeHeatmap(
      { fromIso: '2026-12-20', toIso: '2026-12-26' },
      adapter,
    );

    expect(heatmap.periodStats.totalSessions).toBe(1);
    expect(heatmap.periodStats.warmupSetsExcluded).toBe(2);
    expect(heatmap.periodStats.totalValidWorkingSets).toBe(7);

    const byMuscle = new Map(heatmap.muscles.map((m) => [m.muscleGroup, m]));
    // Chest: 3 primary sets (2 warmups excluded), MEV=8 -> BELOW_MEV
    expect(byMuscle.get(AnatomicalMuscleGroup.CHEST)?.primarySets).toBe(3);
    expect(byMuscle.get(AnatomicalMuscleGroup.CHEST)?.secondarySets).toBe(0);
    expect(byMuscle.get(AnatomicalMuscleGroup.CHEST)?.effectiveSets).toBe(3);
    expect(byMuscle.get(AnatomicalMuscleGroup.CHEST)?.status).toBe(
      MuscleVolumeStatus.BELOW_MEV,
    );

    // Front Delt & Triceps: 3 * 0.5 = 1.5 secondary sets
    expect(byMuscle.get(AnatomicalMuscleGroup.FRONT_DELT)?.effectiveSets).toBe(1.5);
    expect(byMuscle.get(AnatomicalMuscleGroup.TRICEPS)?.effectiveSets).toBe(1.5);

    // Lats (unilateral single-arm row, 4 sets -> counted as 4, not doubled): 4.0 primary
    expect(byMuscle.get(AnatomicalMuscleGroup.LATS)?.primarySets).toBe(4);
    expect(byMuscle.get(AnatomicalMuscleGroup.LATS)?.effectiveSets).toBe(4);

    // Upper Back, Rear Delt, Biceps: 4 * 0.5 = 2.0 secondary (skipped curl excluded!)
    expect(byMuscle.get(AnatomicalMuscleGroup.UPPER_BACK)?.secondarySets).toBe(2);
    expect(byMuscle.get(AnatomicalMuscleGroup.REAR_DELT)?.secondarySets).toBe(2);
    expect(byMuscle.get(AnatomicalMuscleGroup.BICEPS)?.primarySets).toBe(0);
    expect(byMuscle.get(AnatomicalMuscleGroup.BICEPS)?.secondarySets).toBe(2);

    // Quads (from unfinished draft log): 0 sets, isZeroVolumeWithSessions = true
    expect(byMuscle.get(AnatomicalMuscleGroup.QUADS)?.effectiveSets).toBe(0);
    expect(byMuscle.get(AnatomicalMuscleGroup.QUADS)?.isZeroVolumeWithSessions).toBe(true);
    expect(byMuscle.get(AnatomicalMuscleGroup.QUADS)?.status).toBe(
      MuscleVolumeStatus.BELOW_MEV,
    );
  });

  it('benchmarks FTS5 offline search over seeded CREA/INRAN foods under 5ms average latency', async () => {
    await initializeDatabase(adapter, { skipLegacyMigration: true });

    const queries = ['salmone', 'parmigiano', 'caffe', 'lenticchie'] as const;
    for (const q of queries) {
      const results = searchFoods(q, 15, adapter);
      expect(results.length).toBeGreaterThan(0);
      expect(results.some((r) => r.source === 'CREA_INRAN' && Boolean(r.micronutrients))).toBe(true);
    }

    // Warm up query planner
    for (const q of queries) {
      searchFoods(q, 15, adapter);
    }

    const iterations = 10;
    const totalQueries = iterations * queries.length;
    const startMs = performance.now();
    for (let i = 0; i < iterations; i += 1) {
      for (const q of queries) {
        searchFoods(q, 15, adapter);
      }
    }
    const elapsedMs = performance.now() - startMs;
    const avgMs = elapsedMs / totalQueries;

    console.info(
      `[FTS5 CREA Benchmark] queries=${totalQueries} totalMs=${elapsedMs.toFixed(2)} avgMs=${avgMs.toFixed(3)}`,
    );
    expect(avgMs).toBeLessThan(5);
  });

  it('upgrades a real v6 database non-destructively to v7 preserving measurements/settings and creating biometrics tables with safe defaults', () => {
    applyPragmas(adapter);
    runMigrations(adapter);
    seedDatabase(adapter);
    const now = '2026-12-20T08:00:00.000Z';
    adapter.runSync(
      `INSERT INTO local_measurements (id, client_side_id, weight_kg, recorded_at, created_at, updated_at)
       VALUES ('v6-meas-1', 'v6-meas-csid', 77.3, '2026-12-20', ?, ?);`,
      [now, now],
    );

    // Roll back v7 schema additions to simulate a real v6 database
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_daily_biometrics_date_deleted;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_biometric_samples_date_deleted;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_biometric_samples_source_ext;`);
    adapter.runSync(`DROP INDEX IF EXISTS idx_local_measurements_source_ext;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_biometric_samples;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_daily_biometrics;`);
    adapter.runSync(`DROP TABLE IF EXISTS local_health_sync_state;`);
    adapter.runSync(`ALTER TABLE local_measurements DROP COLUMN source;`);
    adapter.runSync(`ALTER TABLE local_measurements DROP COLUMN external_id;`);
    adapter.runSync(`ALTER TABLE local_measurements DROP COLUMN source_app;`);
    adapter.runSync(`ALTER TABLE local_measurements DROP COLUMN measured_at;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN sync_write_workouts;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN sync_write_weight;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN health_connect_enabled;`);
    adapter.runSync(`ALTER TABLE local_settings DROP COLUMN apple_health_enabled;`);
    adapter.runSync(`PRAGMA user_version = 6;`);
    expect(getUserVersion(adapter)).toBe(6);

    const upgraded = runMigrations(adapter);
    expect(upgraded).toBe(7);

    const meas = adapter.getFirstSync<{ weight_kg: number; source: string; external_id: string | null }>(
      `SELECT weight_kg, source, external_id FROM local_measurements WHERE id = 'v6-meas-1';`,
    );
    expect(meas).toEqual({ weight_kg: 77.3, source: 'MANUAL', external_id: null });

    const flags = adapter.getFirstSync<{
      sync_write_workouts: number;
      sync_write_weight: number;
      health_connect_enabled: number;
      apple_health_enabled: number;
    }>(
      `SELECT sync_write_workouts, sync_write_weight, health_connect_enabled, apple_health_enabled
       FROM local_settings LIMIT 1;`,
    );
    expect(flags).toEqual({
      sync_write_workouts: 0,
      sync_write_weight: 0,
      health_connect_enabled: 0,
      apple_health_enabled: 0,
    });

    const tables = adapter
      .getAllSync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table';`)
      .map((r) => r.name);
    expect(tables).toContain('local_daily_biometrics');
    expect(tables).toContain('local_biometric_samples');
    expect(tables).toContain('local_health_sync_state');
  });
});
