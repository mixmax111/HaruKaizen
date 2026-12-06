import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getTestFileSystemMap, resetTestStorage } from '../../test/setup';
import { NodeSqliteAdapter } from '../../test/nodeSqliteAdapter';
import { initializeDatabase, resetDatabaseForTests, type SQLiteExecutor } from './client';
import {
  addMeasurement,
  getAverageWeightLastDays,
  getLatestMeasurement,
  listMeasurements,
  listUnsyncedMeasurements,
} from './repositories/measurementRepository';
import { upsertFoodItem } from './repositories/foodRepository';
import { listMealSlots, upsertMealSlotsFromServer } from './repositories/mealSlotRepository';
import {
  createNutritionLog,
  getDailyNutritionSummary,
  softDeleteNutritionLog,
} from './repositories/nutritionLogRepository';
import { getProfile, upsertLocalProfile } from './repositories/profileRepository';
import {
  getLatestProgressMediaByCategory,
  saveProgressMedia,
} from './repositories/progressMediaRepository';
import { createRecipe, logRecipeServings } from './repositories/recipeRepository';
import { getAppMode, getSettings, setAppMode, updateLocalSettings } from './repositories/settingsRepository';
import {
  createWorkoutLog,
  createWorkoutPlan,
  getActiveWorkoutPlan,
  parsePrescribedWeightKg,
  setActiveWorkoutPlan,
} from './repositories/workoutRepository';

describe('SQLite Standalone Repositories & Domain Calculations', () => {
  let db: SQLiteExecutor;

  beforeEach(async () => {
    resetTestStorage();
    resetDatabaseForTests();
    db = new NodeSqliteAdapter();
    await initializeDatabase(db, { skipLegacyMigration: true });
  });

  afterEach(() => {
    resetDatabaseForTests();
  });

  it('migrates v2 settings columns, supports standalone onboarding, and decimal measurements', () => {
    expect(getAppMode(db)).toBe('UNBOARDED');

    setAppMode('STANDALONE', { pairedUserId: null, pairedEmail: null }, db);
    expect(getAppMode(db)).toBe('STANDALONE');

    const profile = upsertLocalProfile(
      {
        heightCm: 179.5,
        birthDate: '1993-05-20',
        sex: 'M',
        lifestyleMultiplier: 1.55,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    expect(profile.heightCm).toBe(179.5);
    expect(getProfile(db).sex).toBe('M');

    addMeasurement(
      { weightKg: 75.8, recordedAt: '2026-10-01T08:00:00.000Z', syncStatus: 'LOCAL_ONLY' },
      db,
    );
    const latest = addMeasurement(
      { weightKg: 74.35, recordedAt: '2026-10-10T08:00:00.000Z', syncStatus: 'LOCAL_ONLY' },
      db,
    );

    const list = listMeasurements(10, db);
    expect(list.map((m) => m.weightKg)).toEqual([74.35, 75.8]);
    expect(getLatestMeasurement(undefined, db)?.id).toBe(latest.id);
    expect(getAverageWeightLastDays(3650, db).averageKg).toBeCloseTo(75.08, 1);
  });

  it('computes dynamic TDEE nutrition targets and respects MANUAL mode overrides', () => {
    upsertLocalProfile(
      { heightCm: 175, birthDate: '1994-03-10', sex: 'M', lifestyleMultiplier: 1.55 },
      db,
    );
    addMeasurement({ weightKg: 74.0, recordedAt: '2026-12-01T08:00:00.000Z' }, db);
    updateLocalSettings({ goalType: 'CUT', targetMode: 'AUTO' }, { syncStatus: 'LOCAL_ONLY' }, db);

    const food = upsertFoodItem(
      {
        name: 'Petto di pollo',
        calories100g: 110,
        protein100g: 23,
        carbs100g: 0,
        fat100g: 1.2,
        fiber100g: 0,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    const today = '2026-12-06';
    const logged = createNutritionLog(
      {
        foodItemId: food.id,
        loggedAt: `${today}T13:00:00.000Z`,
        mealType: 'Pranzo',
        quantityG: 200,
        caloriesConsumed: 220,
        proteinConsumed: 46,
        carbsConsumed: 0,
        fatConsumed: 2.4,
        fiberConsumed: 0,
      },
      db,
    );

    const autoSummary = getDailyNutritionSummary(today, db);
    expect(autoSummary.targets.profileIncomplete).toBe(false);
    expect(autoSummary.targets.calories).toBeGreaterThan(1500);
    expect(autoSummary.consumed.calories).toBe(220);
    expect(autoSummary.consumed.protein).toBe(46);

    updateLocalSettings(
      {
        targetMode: 'MANUAL',
        targetCalories: 1950,
        targetProteinG: 165,
        targetCarbsG: 180,
        targetFatG: 60,
        targetFiberG: 32,
      },
      { syncStatus: 'LOCAL_ONLY' },
      db,
    );
    const manualSummary = getDailyNutritionSummary(today, db);
    expect(manualSummary.targets.calories).toBe(1950);
    expect(manualSummary.targets.proteinG).toBe(165);
    expect(manualSummary.targets.fiberG).toBe(32);

    softDeleteNutritionLog(logged.id, undefined, db);
    expect(getDailyNutritionSummary(today, db).consumed.calories).toBe(0);
  });

  it('computes recipe nutrition and logs proportional recipe servings', () => {
    const oats = upsertFoodItem(
      {
        name: 'Fiocchi di avena',
        calories100g: 370,
        protein100g: 13,
        carbs100g: 60,
        fat100g: 7,
        fiber100g: 10,
      },
      db,
    );
    const whey = upsertFoodItem(
      {
        name: 'Whey Isolate',
        calories100g: 380,
        protein100g: 85,
        carbs100g: 3,
        fat100g: 1.5,
        fiber100g: 0,
      },
      db,
    );

    const recipe = createRecipe(
      {
        name: 'Porridge Proteico',
        defaultServings: 2,
        ingredients: [
          { foodItemId: oats.id, quantity: 100, unit: 'g' },
          { foodItemId: whey.id, quantity: 40, unit: 'g' },
        ],
      },
      db,
    );

    expect(recipe.nutrition.totals.calories).toBeCloseTo(370 + 152, 0);
    expect(recipe.nutrition.perServing.protein).toBeCloseTo((13 + 34) / 2, 1);

    const log = logRecipeServings(
      {
        recipeId: recipe.id,
        servings: 1,
        loggedAt: '2026-12-06T08:00:00.000Z',
        mealType: 'Colazione',
      },
      db,
    );
    expect(log.entryType).toBe('RECIPE');
    expect(log.caloriesConsumed).toBe(Math.round(recipe.nutrition.perServing.calories));
  });

  it('fixes NEW-03 prescribed weight parsing and supports workout plans + expenditure logs', () => {
    expect(parsePrescribedWeightKg(undefined, '80kg')).toBe(80);
    expect(parsePrescribedWeightKg(undefined, '82,5 kg')).toBe(82.5);
    expect(parsePrescribedWeightKg(undefined, 'RPE 8')).toBe(0);
    expect(parsePrescribedWeightKg(undefined, 'BW')).toBe(0);
    expect(parsePrescribedWeightKg(undefined, 'corpo libero')).toBe(0);

    upsertLocalProfile({ heightCm: 180, birthDate: '1992-01-01', sex: 'M' }, db);
    addMeasurement({ weightKg: 80, recordedAt: '2026-12-05T08:00:00.000Z' }, db);

    const plan1 = createWorkoutPlan(
      {
        name: 'Upper / Lower',
        isActive: true,
        days: [
          {
            name: 'Upper A',
            exercises: [
              {
                exerciseId: 'ex-bench-test',
                exerciseName: 'Panca Piana',
                category: 'CHEST',
                sets: 4,
                repsTarget: '8',
                weightTarget: '82,5 kg',
                restSeconds: 120,
              },
            ],
          },
        ],
      },
      db,
    );

    const plan2 = createWorkoutPlan(
      {
        name: 'Full Body Zen',
        isActive: false,
        days: [
          {
            name: 'Full A',
            exercises: [
              {
                exerciseId: 'ex-pullup-test',
                exerciseName: 'Trazioni',
                sets: 3,
                repsTarget: 'AMRAP',
                weightTarget: 'RPE 8',
                restSeconds: 90,
              },
            ],
          },
        ],
      },
      db,
    );

    expect(getActiveWorkoutPlan(db)?.id).toBe(plan1.id);
    expect(plan1.days[0].exercises[0].parsedWeightTargetKg).toBe(82.5);
    expect(plan2.days[0].exercises[0].parsedWeightTargetKg).toBe(0);

    setActiveWorkoutPlan(plan2.id, undefined, db);
    expect(getActiveWorkoutPlan(db)?.id).toBe(plan2.id);

    const wLog = createWorkoutLog(
      {
        planId: plan1.id,
        dayNameSnapshot: 'Upper A',
        durationMinutes: 45,
        exercises: [
          {
            exerciseNameSnapshot: 'Panca Piana',
            defaultMetValue: 6.0,
            sets: [
              { setOrder: 1, repsCompleted: 8, weightKg: 82.5 },
              { setOrder: 2, repsCompleted: 8, weightKg: 82.5 },
            ],
          },
        ],
      },
      db,
    );

    expect(wLog.durationMinutes).toBe(45);
    expect(wLog.caloriesBurned ?? 0).toBeGreaterThan(0);
    expect(getSettings(db).appMode).toBe('UNBOARDED');
  });

  it('persists progress media locally into FileSystem and links non-duplicate PHOTO_LINKED measurement', async () => {
    const media = await saveProgressMedia(
      {
        sourceUri: 'file:///tmp/camera-capture-1.jpg',
        category: 'FRONT',
        weightKg: 73.6,
        notes: 'Mattino a digiuno',
        recordedAt: '2026-12-06T07:30:00.000Z',
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    expect(media.localUri).toBe(`file:///mock-documents/progress/${media.id}.jpg`);
    expect(getTestFileSystemMap().has(`file:///mock-documents/progress/${media.id}.jpg`)).toBe(
      true,
    );
    expect(getLatestProgressMediaByCategory('FRONT', db)?.id).toBe(media.id);

    // Linked weight should appear in measurements list for charts, while NOT duplicated in unsynced push
    expect(getLatestMeasurement(undefined, db)?.weightKg).toBe(73.6);
    expect(listUnsyncedMeasurements(db)).toHaveLength(0);
  });

  it('preserves referenced seed meal slots while syncing server meal slots', () => {
    const seededSlots = listMealSlots(db);
    const colazioneSeed = seededSlots.find((s) => s.id.startsWith('seed-slot-'));
    expect(colazioneSeed).toBeDefined();

    createNutritionLog(
      {
        mealSlotId: colazioneSeed!.id,
        mealType: colazioneSeed!.name,
        loggedAt: '2026-12-06T08:00:00.000Z',
        customFoodName: 'Espresso + Fette',
        quantityG: 50,
        caloriesConsumed: 120,
      },
      db,
    );

    upsertMealSlotsFromServer(
      [
        {
          id: 'srv-slot-1',
          name: 'Spuntino Pom',
          slotOrder: 6,
          isActive: true,
        },
      ],
      db,
    );

    const updatedSlots = listMealSlots(db);
    expect(updatedSlots.some((s) => s.id === colazioneSeed!.id)).toBe(true);
    expect(updatedSlots.some((s) => s.serverId === 'srv-slot-1')).toBe(true);
  });
});
