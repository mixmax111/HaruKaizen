import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeSqliteAdapter } from '../../test/nodeSqliteAdapter';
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
  findFoodByBarcode,
  getSyncState,
  getUserVersion,
  initializeDatabase,
  listExercises,
  listFoods,
  listMealSlots,
  listPendingOutboxMutations,
  migrateLegacyAsyncStorage,
  resetDatabaseForTests,
  runMigrations,
  sanitizeFtsQuery,
  searchExercises,
  searchFoods,
  seedDatabase,
  softDeleteFoodItem,
  upsertFoodItem,
} from './index';

describe('Mobile SQLite Core, FTS5, Seed & Legacy Migration', () => {
  let tmpDir: string;
  let dbPath: string;
  let adapter: NodeSqliteAdapter;

  beforeEach(() => {
    resetDatabaseForTests();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-sqlite-test-'));
    dbPath = path.join(tmpDir, 'harukaizen-test.db');
    adapter = new NodeSqliteAdapter(dbPath);
  });

  afterEach(() => {
    resetDatabaseForTests();
    try {
      adapter.closeSync();
    } catch {
      // ignore if already closed by resetDatabaseForTests
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('applies WAL, foreign_keys = ON, busy_timeout = 5000, user_version = 1 and creates all 18 core tables + FTS5 tables', async () => {
    await initializeDatabase(adapter, { skipLegacyMigration: true });

    const journalMode = adapter.getFirstSync<{ journal_mode: string }>('PRAGMA journal_mode;');
    const foreignKeys = adapter.getFirstSync<{ foreign_keys: number }>('PRAGMA foreign_keys;');
    const busyTimeout = adapter.getFirstSync<{ timeout: number }>('PRAGMA busy_timeout;');

    expect(journalMode?.journal_mode).toBe('wal');
    expect(foreignKeys?.foreign_keys).toBe(1);
    expect(busyTimeout?.timeout).toBe(5000);
    expect(getUserVersion(adapter)).toBe(CURRENT_DB_VERSION);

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
    expect(first.foodsCount).toBe(10);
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

    const foods = listFoods(50, adapter);
    expect(foods).toHaveLength(SEED_CERTIFIED_FOODS.length);
    expect(foods).toHaveLength(10);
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

    // UPDATE trigger refreshes FTS index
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
    expect(searchFoods('caffe', 20, adapter)).toHaveLength(0);
    expect(searchFoods('orzo', 20, adapter).map((f) => f.id)).toContain(created.id);

    // Soft-delete excludes row from FTS search results
    softDeleteFoodItem(created.id, '2026-12-05T13:00:00.000Z', adapter);
    expect(searchFoods('orzo', 20, adapter)).toHaveLength(0);

    // Hard DELETE trigger cleans FTS index
    adapter.runSync(`DELETE FROM local_food_items WHERE id = ?`, [created.id]);
    expect(searchFoods('orzo', 20, adapter)).toHaveLength(0);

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
    expect(res2.alreadyMigrated).toBe(true);
    expect(listPendingOutboxMutations(50, adapter)).toHaveLength(3);
    expect(
      adapter.getFirstSync<{ c: number }>(`SELECT COUNT(*) AS c FROM local_measurements`),
    ).toEqual({ c: 1 });
  });
});
