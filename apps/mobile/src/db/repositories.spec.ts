import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MutationType } from '@harukaizen/shared';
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
import {
  isFavoriteFood,
  listFavoriteFoods,
  toggleFavoriteFood,
} from './repositories/favoriteFoodRepository';
import {
  createAndRespondAdaptiveCheckIn,
  getLocalAdaptiveTdeeState,
  listAdaptiveCheckIns,
} from './repositories/adaptiveCheckInRepository';
import { listMealSlots, upsertMealSlotsFromServer } from './repositories/mealSlotRepository';
import {
  copyDayLogs,
  copyMealSlotLogs,
  createNutritionLog,
  getDailyNutritionSummary,
  listNutritionLogsByDate,
  listRecentLoggedFoods,
  softDeleteNutritionLog,
} from './repositories/nutritionLogRepository';
import { listPendingOutboxMutations } from './repositories/outboxRepository';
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

  it('toggles favorite foods with outbox enqueue, aggregates recent logged foods, and copies meal slots or full days', () => {
    const pasta = upsertFoodItem(
      {
        name: 'Pasta Integrale',
        calories100g: 345,
        protein100g: 13,
        carbs100g: 66,
        fat100g: 2.5,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    const pollo = upsertFoodItem(
      {
        name: 'Petto di Pollo',
        calories100g: 110,
        protein100g: 23,
        carbs100g: 0,
        fat100g: 1.5,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    const toggledOn = toggleFavoriteFood(
      {
        foodItemId: pasta.id,
        defaultQuantityG: 90,
        defaultMealType: 'LUNCH',
        enqueueSync: true,
        syncStatus: 'PENDING',
      },
      db,
    );
    expect(toggledOn.isFavorite).toBe(true);
    expect(isFavoriteFood(pasta.id, db)).toBe(true);
    expect(listFavoriteFoods(db)).toHaveLength(1);
    expect(
      listPendingOutboxMutations(10, db).some(
        (m) => m.mutationType === MutationType.TOGGLE_FAVORITE_FOOD,
      ),
    ).toBe(true);

    // Toggle off and back on without duplication
    const toggledOff = toggleFavoriteFood({ foodItemId: pasta.id, enqueueSync: false }, db);
    expect(toggledOff.isFavorite).toBe(false);
    expect(isFavoriteFood(pasta.id, db)).toBe(false);
    expect(listFavoriteFoods(db)).toHaveLength(0);

    toggleFavoriteFood(
      { foodItemId: pasta.id, defaultQuantityG: 95, defaultMealType: 'LUNCH', enqueueSync: false },
      db,
    );
    expect(isFavoriteFood(pasta.id, db)).toBe(true);
    expect(listFavoriteFoods(db)).toHaveLength(1);

    // Log pasta twice and pollo once on 2026-12-08
    createNutritionLog(
      {
        foodItemId: pasta.id,
        loggedAt: '2026-12-08T08:00:00.000Z',
        mealType: 'BREAKFAST',
        quantityG: 70,
        caloriesConsumed: 242,
        proteinConsumed: 9.1,
        carbsConsumed: 46.2,
        fatConsumed: 1.8,
      },
      db,
    );
    createNutritionLog(
      {
        foodItemId: pasta.id,
        loggedAt: '2026-12-08T13:00:00.000Z',
        mealType: 'LUNCH',
        quantityG: 120,
        caloriesConsumed: 414,
        proteinConsumed: 15.6,
        carbsConsumed: 79.2,
        fatConsumed: 3,
      },
      db,
    );
    createNutritionLog(
      {
        foodItemId: pollo.id,
        loggedAt: '2026-12-08T20:00:00.000Z',
        mealType: 'DINNER',
        quantityG: 180,
        caloriesConsumed: 198,
        proteinConsumed: 41.4,
        carbsConsumed: 0,
        fatConsumed: 2.7,
      },
      db,
    );

    const recents = listRecentLoggedFoods(10, db);
    expect(recents).toHaveLength(2);
    const pastaRecent = recents.find((r) => r.foodItemId === pasta.id);
    const polloRecent = recents.find((r) => r.foodItemId === pollo.id);
    expect(pastaRecent?.logCount).toBe(2);
    expect(pastaRecent?.quantityG).toBe(120);
    expect(pastaRecent?.mealType).toBe('LUNCH');
    expect(pastaRecent?.isFavorite).toBe(true);
    expect(polloRecent?.logCount).toBe(1);
    expect(polloRecent?.isFavorite).toBe(false);

    // Copy single meal slot (BREAKFAST) -> 2026-12-09
    const copiedMeal = copyMealSlotLogs(
      {
        sourceDate: '2026-12-08',
        targetDate: '2026-12-09',
        sourceMealType: 'BREAKFAST',
        targetMealType: 'BREAKFAST',
      },
      db,
    );
    expect(copiedMeal).toHaveLength(1);
    expect(copiedMeal[0].quantityG).toBe(70);
    expect(listNutritionLogsByDate('2026-12-09', db)).toHaveLength(1);

    // Copy entire day -> 2026-12-10
    const copiedDay = copyDayLogs('2026-12-08', '2026-12-10', db);
    expect(copiedDay).toHaveLength(3);
    expect(listNutritionLogsByDate('2026-12-10', db)).toHaveLength(3);
  });

  it('computes local Adaptive TDEE check-in proposals, updates settings on ACCEPT, and modulates Workout vs Rest day targets', () => {
    upsertLocalProfile(
      {
        heightCm: 178,
        birthDate: '1993-05-20',
        sex: 'M',
        lifestyleMultiplier: 1.55,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    updateLocalSettings(
      {
        goalType: 'CUT',
        targetWeightKg: 75,
        targetModeSettings: {
          dayTypeCyclingEnabled: true,
          workoutDayCalorieDeltaPct: 12,
          restDayCalorieDeltaPct: -10,
          carbsModulationPriority: true,
          scheduledWorkoutDays: [],
          autoDetectFromWorkoutLogs: true,
          activeAdaptiveTdeeKcal: null,
        },
      },
      { syncStatus: 'LOCAL_ONLY' },
      db,
    );

    const insufficient = getLocalAdaptiveTdeeState(14, db);
    expect(insufficient.proposal.status).toBe('INSUFFICIENT_DATA');

    // Seed 10 recent days of measurements & nutrition logs so 14-day window is READY
    const today = new Date();
    for (let offset = 9; offset >= 0; offset--) {
      const d = new Date(today.getTime() - offset * 86_400_000);
      const dateStr = d.toISOString().split('T')[0];
      const weight = Number((78.0 - (9 - offset) * 0.08).toFixed(2));
      addMeasurement(
        {
          recordedAt: `${dateStr}T07:30:00.000Z`,
          weightKg: weight,
          syncStatus: 'LOCAL_ONLY',
        },
        db,
      );
      createNutritionLog(
        {
          loggedAt: `${dateStr}T13:00:00.000Z`,
          mealType: 'LUNCH',
          customFoodName: 'Pasto standard tracking',
          quantityG: 500,
          caloriesConsumed: 2100,
          proteinConsumed: 155,
          carbsConsumed: 220,
          fatConsumed: 65,
          syncStatus: 'LOCAL_ONLY',
        },
        db,
      );
    }

    const readyState = getLocalAdaptiveTdeeState(14, db);
    expect(readyState.proposal.status).toBe('READY');
    expect(readyState.proposal.canPropose).toBe(true);
    expect(readyState.weightTrend.currentTrendWeightKg).not.toBeNull();
    expect(readyState.proposal.estimatedTdeeKcal).toBeGreaterThan(1500);

    // DISMISS records check-in without overriding activeAdaptiveTdeeKcal
    const dismissed = createAndRespondAdaptiveCheckIn('DISMISS', 14, db, {
      syncStatus: 'LOCAL_ONLY',
    });
    expect(dismissed.checkIn.decision).toBe('DISMISSED');
    expect(getSettings(db).targetModeSettings.activeAdaptiveTdeeKcal).toBeNull();

    // ACCEPT updates settings.targetModeSettings.activeAdaptiveTdeeKcal
    const accepted = createAndRespondAdaptiveCheckIn('ACCEPT', 14, db, {
      syncStatus: 'PENDING',
    });
    expect(accepted.checkIn.decision).toBe('ACCEPTED');
    expect(accepted.enqueuePayload.mutationType).toBe(MutationType.CREATE_ADAPTIVE_CHECKIN);
    expect(accepted.checkIn.estimatedTdeeKcal).toBe(readyState.proposal.estimatedTdeeKcal);
    expect(accepted.activeAdaptiveTdeeKcal).toBe(readyState.proposal.estimatedTdeeKcal);
    expect(getSettings(db).targetModeSettings.activeAdaptiveTdeeKcal).toBe(
      readyState.proposal.estimatedTdeeKcal,
    );
    expect(listAdaptiveCheckIns(10, db)).toHaveLength(2);

    // V3 Workout vs Rest day modulation on two distinct dates (today has workout log, yesterday is rest)
    const workoutDate = today.toISOString().split('T')[0];
    const restDate = new Date(today.getTime() - 86_400_000).toISOString().split('T')[0];
    createWorkoutLog(
      {
        dayNameSnapshot: 'Push Day',
        durationMinutes: 50,
        exercises: [
          {
            exerciseNameSnapshot: 'Bench Press',
            defaultMetValue: 6.0,
            sets: [{ setOrder: 1, repsCompleted: 8, weightKg: 80 }],
          },
        ],
      },
      db,
    );

    const workoutSummary = getDailyNutritionSummary(workoutDate, db);
    const restSummary = getDailyNutritionSummary(restDate, db);

    expect(workoutSummary.dayType).toBe('WORKOUT');
    expect(workoutSummary.dayTypeSource).toBe('WORKOUT_LOG');
    expect(workoutSummary.isDayTypeModulated).toBe(true);
    expect(workoutSummary.adaptiveTdeeActive).toBe(true);
    expect(workoutSummary.calorieDeltaKcal).toBeGreaterThan(0);

    expect(restSummary.dayType).toBe('REST');
    expect(restSummary.dayTypeSource).toBe('DEFAULT');
    expect(restSummary.isDayTypeModulated).toBe(true);
    expect(restSummary.calorieDeltaKcal).toBeLessThan(0);

    expect(workoutSummary.targets.calories).toBeGreaterThan(restSummary.targets.calories);
    expect(workoutSummary.targets.carbsG).toBeGreaterThan(restSummary.targets.carbsG);
  });
});
