import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AnatomicalMuscleGroup,
  MICRONUTRIENT_KEYS,
  MutationType,
  WorkoutBlockType,
} from '@harukaizen/shared';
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
import { getFoodById, upsertFoodItem } from './repositories/foodRepository';
import {
  createHydrationLog,
  getDailyHydrationSummary,
  listHydrationLogsByDate,
  softDeleteHydrationLog,
} from './repositories/hydrationRepository';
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
  getExerciseGhostBatch,
  getExerciseHistoryAndProgression,
  getWorkoutLogById,
  getWorkoutPlanById,
  listExercisePersonalRecords,
  parsePrescribedWeightKg,
  setActiveWorkoutPlan,
  updateWorkoutPlan,
  upsertWorkoutLogFromServer,
  upsertWorkoutPlanFromServer,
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

  it('supports hydrationRepository CRUD, target calculation (auto + workout vs custom), soft delete & daily summary', () => {
    setAppMode('CLOUD_PAIRED', { pairedUserId: 'usr-hyd', pairedEmail: 'hyd@harukaizen.it' }, db);
    upsertLocalProfile(
      {
        heightCm: 180,
        sex: 'M',
        birthDate: '1993-04-12',
      },
      db,
    );

    const day = '2026-12-14';
    addMeasurement(
      {
        recordedAt: `${day}T07:00:00.000Z`,
        weightKg: 80,
      },
      db,
    );

    // Auto target without workout: 80 * 35 = 2800 ml
    const initial = getDailyHydrationSummary(day, db);
    expect(initial.totalMl).toBe(0);
    expect(initial.targetMl).toBe(2800);

    // Adding a 60 min workout boosts hydration target (+500 ml)
    createWorkoutLog(
      {
        dayNameSnapshot: 'Leg Day',
        date: `${day}T10:00:00.000Z`,
        durationMinutes: 60,
        exercises: [],
      },
      db,
    );
    const withWorkout = getDailyHydrationSummary(day, db);
    expect(withWorkout.targetMl).toBe(3300);

    // Custom dailyWaterTargetMl override (1000..6000) takes precedence
    updateLocalSettings({ dailyWaterTargetMl: 3600 }, { syncStatus: 'LOCAL_ONLY' }, db);
    expect(getSettings(db).dailyWaterTargetMl).toBe(3600);

    // Clearing to null restores auto calculation
    updateLocalSettings({ dailyWaterTargetMl: null }, { syncStatus: 'LOCAL_ONLY' }, db);
    expect(getSettings(db).dailyWaterTargetMl).toBeNull();
    updateLocalSettings({ dailyWaterTargetMl: 3500 }, { syncStatus: 'LOCAL_ONLY' }, db);

    // Create + list + soft delete hydration entries
    const h1 = createHydrationLog(
      {
        amountMl: 500,
        loggedAt: `${day}T09:00:00.000Z`,
        notes: 'Acqua mattino',
      },
      db,
      { enqueueSync: true },
    );
    const h2 = createHydrationLog(
      {
        amountMl: 750,
        loggedAt: `${day}T13:30:00.000Z`,
      },
      db,
      { enqueueSync: true },
    );

    expect(listHydrationLogsByDate(day, db)).toHaveLength(2);
    const midSummary = getDailyHydrationSummary(day, db);
    expect(midSummary.totalMl).toBe(1250);
    expect(midSummary.targetMl).toBe(3500);
    expect(midSummary.remainingMl).toBe(2250);

    const outboxAfterCreate = listPendingOutboxMutations(50, db);
    expect(outboxAfterCreate.some((m) => m.mutationType === MutationType.CREATE_HYDRATION_LOG)).toBe(true);

    const deleted = softDeleteHydrationLog(h2.id, db, { enqueueSync: true });
    expect(deleted?.deletedAt).toBeTruthy();
    expect(listHydrationLogsByDate(day, db)).toHaveLength(1);
    expect(getDailyHydrationSummary(day, db).totalMl).toBe(500);

    const outboxAfterDelete = listPendingOutboxMutations(50, db);
    expect(
      outboxAfterDelete.some(
        (m) =>
          m.mutationType === MutationType.DELETE_RECORD &&
          m.payload?.entityType === 'HYDRATION_LOG' &&
          m.payload?.clientSideId === (h2.clientSideId || h2.id),
      ),
    ).toBe(true);
    expect(h1.notes).toBe('Acqua mattino');
  });

  it('scales food micronutrients into nutrition logs, aggregates all 18 in getDailyNutritionSummary, and copies micronutrients across meals/days', () => {
    upsertLocalProfile(
      {
        heightCm: 175,
        sex: 'M',
        birthDate: '1992-05-10',
      },
      db,
    );
    addMeasurement(
      {
        recordedAt: '2026-12-10T07:00:00.000Z',
        weightKg: 70,
      },
      db,
    );

    const salmoneFood = upsertFoodItem(
      {
        id: 'food-micro-test-1',
        source: 'CUSTOM',
        name: 'Salmone Ricco Micro Test',
        calories100g: 208,
        protein100g: 20,
        carbs100g: 0,
        fat100g: 13,
        micronutrients: {
          vitaminCMg: 12,
          vitaminDMcg: 11,
          sodiumMg: 1200,
          potassiumMg: 420,
          ironMg: 1.5,
        },
      },
      db,
    );
    expect(getFoodById(salmoneFood.id, db)?.micronutrients?.vitaminDMcg).toBe(11);

    const slots = listMealSlots(db);
    const lunchSlot = slots.find((s) => s.name === 'Pranzo');
    const dinnerSlot = slots.find((s) => s.name === 'Cena');
    const sourceDay = '2026-12-10';
    const targetDay = '2026-12-11';

    // 200g -> scales per-100g micronutrients by 2x
    const logScaled = createNutritionLog(
      {
        foodItemId: salmoneFood.id,
        mealSlotId: lunchSlot?.id ?? null,
        loggedAt: `${sourceDay}T12:30:00.000Z`,
        mealType: 'LUNCH',
        entryType: 'FOOD_ITEM',
        customFoodName: salmoneFood.name,
        quantityG: 200,
        caloriesConsumed: 416,
        proteinConsumed: 40,
        carbsConsumed: 0,
        fatConsumed: 26,
      },
      db,
    );
    expect(logScaled.micronutrientsConsumed?.vitaminCMg).toBeCloseTo(24, 2);
    expect(logScaled.micronutrientsConsumed?.vitaminDMcg).toBeCloseTo(22, 2);
    expect(logScaled.micronutrientsConsumed?.sodiumMg).toBeCloseTo(2400, 2);
    expect(logScaled.micronutrientsConsumed?.potassiumMg).toBeCloseTo(840, 2);
    expect(logScaled.micronutrientsConsumed?.ironMg).toBeCloseTo(3, 2);

    // Quick add log without micronutrients -> marks summary as partial
    createNutritionLog(
      {
        loggedAt: `${sourceDay}T17:00:00.000Z`,
        mealType: 'SNACK',
        entryType: 'QUICK_ADD',
        customFoodName: 'Snack Rapido',
        quantityG: 50,
        caloriesConsumed: 150,
        proteinConsumed: 5,
        carbsConsumed: 20,
        fatConsumed: 5,
      },
      db,
    );

    createHydrationLog({ amountMl: 600, loggedAt: `${sourceDay}T14:00:00.000Z` }, db);

    const summary = getDailyNutritionSummary(sourceDay, db);
    expect(summary.hydration.totalMl).toBe(600);
    expect(summary.micronutrients.items).toHaveLength(MICRONUTRIENT_KEYS.length);
    expect(summary.micronutrients.items).toHaveLength(18);
    expect(summary.micronutrients.trackedLogsCount).toBe(1);
    expect(summary.micronutrients.totalLogsCount).toBe(2);
    expect(summary.micronutrients.isPartial).toBe(true);
    expect(summary.micronutrients.completenessPct).toBe(50);

    const sodiumItem = summary.micronutrients.items.find((i) => i.key === 'sodiumMg');
    expect(sodiumItem?.total).toBeCloseTo(2400, 2);
    expect(sodiumItem?.isUpperLimit).toBe(true);
    expect(sodiumItem?.status).toBe('LIMIT_EXCEEDED');

    // Copy meal preserves micronutrientsConsumed
    const copiedMeal = copyMealSlotLogs(
      {
        sourceDate: sourceDay,
        targetDate: targetDay,
        sourceMealType: 'LUNCH',
        targetMealSlotId: dinnerSlot?.id ?? null,
        targetMealType: 'DINNER',
      },
      db,
    );
    expect(copiedMeal).toHaveLength(1);
    expect(copiedMeal[0].micronutrientsConsumed?.vitaminDMcg).toBeCloseTo(22, 2);
    expect(copiedMeal[0].micronutrientsConsumed?.sodiumMg).toBeCloseTo(2400, 2);

    // Copy whole day also preserves micronutrientsConsumed on tracked items
    const copyDayTarget = '2026-12-12';
    const copiedDay = copyDayLogs(sourceDay, copyDayTarget, db);
    expect(copiedDay).toHaveLength(2);
    const copiedSummary = getDailyNutritionSummary(copyDayTarget, db);
    expect(copiedSummary.micronutrients.items.find((i) => i.key === 'vitaminCMg')?.total).toBeCloseTo(
      24,
      2,
    );
  });

  it('computes offline Ghost Batch, Overload nudges, Epley/Brzycki progression, PRs on createWorkoutLog, and gymPlatePreferences in SQLite', () => {
    upsertLocalProfile({ birthDate: '1994-03-10', sex: 'M', heightCm: 178 }, db);
    addMeasurement({ recordedAt: '2026-12-01T07:00:00.000Z', weightKg: 80 }, db);

    updateLocalSettings(
      {
        gymPlatePreferences: {
          barbellWeightKg: 15,
          availablePlatesKg: [20, 10, 5, 2.5],
        },
      },
      { syncStatus: 'LOCAL_ONLY' },
      db,
    );
    expect(getSettings(db).gymPlatePreferences).toEqual({
      barbellWeightKg: 15,
      availablePlatesKg: [20, 10, 5, 2.5],
    });

    const benchRow = db.getFirstSync<{ id: string }>(
      `SELECT id FROM local_exercises WHERE name = 'Panca Piana con Bilanciere' LIMIT 1;`,
    );
    const benchId = benchRow?.id ?? 'seed-ex-bench-press';

    const baselineLog = createWorkoutLog(
      {
        id: 'wlog-sprint7-1',
        clientSideId: 'wlog-sprint7-cid-1',
        date: '2026-12-01T10:00:00.000Z',
        dayNameSnapshot: 'Push 1',
        finishedAt: '2026-12-01T10:45:00.000Z',
        exercises: [
          {
            exerciseId: benchId,
            exerciseNameSnapshot: 'Panca Piana con Bilanciere',
            sets: [
              { orderIndex: 1, setType: 'WARMUP', weightKg: 60, repsCompleted: 8, rpe: 5 },
              { orderIndex: 2, setType: 'WORKING', weightKg: 80, repsCompleted: 10, rpe: 8 },
              { orderIndex: 3, setType: 'WORKING', weightKg: 80, repsCompleted: 10, rpe: 8 },
            ],
          },
        ],
      },
      db,
    );
    expect(baselineLog.newPRs).toEqual([]);

    const ghostBatch = getExerciseGhostBatch([benchId, 'seed-ex-unlogged'], {
      repsTargets: { [benchId]: '8-10', 'seed-ex-unlogged': '5-8' },
      db,
    });
    expect(ghostBatch[benchId].hasHistory).toBe(true);
    expect(ghostBatch[benchId].ghostSets).toHaveLength(3);
    expect(ghostBatch[benchId].overload.action).toBe('INCREASE_WEIGHT');
    expect(ghostBatch[benchId].overload.recommendedWeightKg).toBe(82.5);
    expect(ghostBatch['seed-ex-unlogged'].hasHistory).toBe(false);
    expect(ghostBatch['seed-ex-unlogged'].overload.action).toBe('ESTABLISH_BASELINE');

    const prLog = createWorkoutLog(
      {
        id: 'wlog-sprint7-2',
        clientSideId: 'wlog-sprint7-cid-2',
        date: '2026-12-08T10:00:00.000Z',
        dayNameSnapshot: 'Push 2',
        finishedAt: '2026-12-08T10:50:00.000Z',
        exercises: [
          {
            exerciseId: benchId,
            exerciseNameSnapshot: 'Panca Piana con Bilanciere',
            sets: [
              { orderIndex: 1, setType: 'WORKING', weightKg: 85, repsCompleted: 10, rpe: 8.5 },
              { orderIndex: 2, setType: 'WORKING', weightKg: 85, repsCompleted: 10, rpe: 9 },
            ],
          },
        ],
      },
      db,
    );

    expect(prLog.newPRs).toHaveLength(1);
    expect(prLog.newPRs?.[0]?.exerciseId).toBe(benchId);
    expect(prLog.newPRs?.[0]?.newPrTypes).toEqual(
      expect.arrayContaining(['WEIGHT_PR', 'E1RM_PR', 'VOLUME_PR']),
    );

    const historyBrzycki = getExerciseHistoryAndProgression(benchId, {
      formula: 'BRZYCKI',
      repsTarget: '8-10',
      limit: 10,
      db,
    });
    expect(historyBrzycki.totalSessions).toBe(2);
    expect(historyBrzycki.allTimeBestWeightKg).toBe(85);
    // 85 * (36 / (37 - 10)) = 113.3
    expect(historyBrzycki.allTimeBest1RmKg).toBe(113.3);
    expect(historyBrzycki.points[1].isPr1Rm).toBe(true);

    const records = listExercisePersonalRecords(db);
    expect(records.length).toBeGreaterThanOrEqual(1);
    const benchRec = records.find((r) => r.exerciseId === benchId);
    expect(benchRec?.bestWeightKg).toBe(85);
    expect(benchRec?.totalSessions).toBe(2);
  });

  it('persists and hydrates Superset & Circuit blocks on plans and dissolves <2-exercise blocks to STRAIGHT', () => {
    const plan = createWorkoutPlan(
      {
        name: 'Upper Supersets & Circuit',
        isActive: true,
        days: [
          {
            name: 'Day A',
            orderIndex: 1,
            exercises: [
              {
                exerciseId: 'seed-panca-piana-con-bilanciere',
                exerciseName: 'Panca Piana con Bilanciere',
                orderIndex: 1,
                sets: 4,
                repsTarget: '8',
                restSeconds: 120,
                blockId: 'blk-sup-1',
                blockType: WorkoutBlockType.SUPERSET,
                blockPosition: 1,
                roundRestSeconds: 95,
                intraBlockRestSeconds: 15,
              },
              {
                exerciseId: 'seed-rematore-con-bilanciere',
                exerciseName: 'Rematore con Bilanciere',
                orderIndex: 2,
                sets: 4,
                repsTarget: '8',
                restSeconds: 120,
                blockId: 'blk-sup-1',
                blockType: WorkoutBlockType.SUPERSET,
                blockPosition: 2,
                roundRestSeconds: 95,
                intraBlockRestSeconds: 15,
              },
              {
                exerciseId: 'seed-curl-con-bilanciere',
                exerciseName: 'Curl con Bilanciere',
                orderIndex: 3,
                sets: 3,
                repsTarget: '12',
                restSeconds: 60,
                // Orphan block (< 2 exercises) -> must dissolve automatically to STRAIGHT
                blockId: 'blk-orphan',
                blockType: WorkoutBlockType.SUPERSET,
                blockPosition: 1,
                roundRestSeconds: 75,
                intraBlockRestSeconds: 10,
              },
            ],
          },
        ],
      },
      db,
    );

    const dayExs = plan.days[0].exercises;
    expect(dayExs).toHaveLength(3);
    expect(dayExs[0].blockId).toBe('blk-sup-1');
    expect(dayExs[0].blockType).toBe(WorkoutBlockType.SUPERSET);
    expect(dayExs[0].blockPosition).toBe(1);
    expect(dayExs[0].roundRestSeconds).toBe(95);
    expect(dayExs[0].intraBlockRestSeconds).toBe(15);
    expect(dayExs[0].exercise.primaryMuscleGroup).toBe(AnatomicalMuscleGroup.CHEST);
    expect(dayExs[0].exercise.secondaryMuscleGroups).toEqual(
      expect.arrayContaining([AnatomicalMuscleGroup.TRICEPS, AnatomicalMuscleGroup.FRONT_DELT]),
    );

    expect(dayExs[1].blockId).toBe('blk-sup-1');
    expect(dayExs[1].blockType).toBe(WorkoutBlockType.SUPERSET);
    expect(dayExs[1].blockPosition).toBe(2);

    // Orphan block dissolved cleanly
    expect(dayExs[2].blockId).toBeNull();
    expect(dayExs[2].blockType).toBe(WorkoutBlockType.STRAIGHT);
    expect(dayExs[2].blockPosition).toBeNull();
    expect(dayExs[2].roundRestSeconds).toBeNull();
    expect(dayExs[2].intraBlockRestSeconds).toBeNull();

    // Update plan into a 3-exercise CIRCUIT and dissolve another 1-member block
    const updated = updateWorkoutPlan(
      plan.id,
      {
        days: [
          {
            name: 'Day A Updated',
            orderIndex: 1,
            exercises: [
              {
                exerciseId: 'seed-panca-piana-con-bilanciere',
                orderIndex: 1,
                sets: 3,
                repsTarget: '10',
                blockId: 'blk-cir-1',
                blockType: WorkoutBlockType.CIRCUIT,
                blockPosition: 1,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 20,
              },
              {
                exerciseId: 'seed-rematore-con-bilanciere',
                orderIndex: 2,
                sets: 3,
                repsTarget: '10',
                blockId: 'blk-cir-1',
                blockType: WorkoutBlockType.CIRCUIT,
                blockPosition: 2,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 20,
              },
              {
                exerciseId: 'seed-alzate-laterali-con-manubri',
                orderIndex: 3,
                sets: 3,
                repsTarget: '12',
                blockId: 'blk-cir-1',
                blockType: WorkoutBlockType.CIRCUIT,
                blockPosition: 3,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 20,
              },
              {
                exerciseId: 'seed-plank',
                orderIndex: 4,
                sets: 3,
                repsTarget: '45s',
                blockId: 'blk-single',
                blockType: WorkoutBlockType.CIRCUIT,
                blockPosition: 1,
                roundRestSeconds: 60,
              },
            ],
          },
        ],
      },
      db,
    );

    expect(updated?.days[0].exercises).toHaveLength(4);
    expect(updated?.days[0].exercises[0].blockType).toBe(WorkoutBlockType.CIRCUIT);
    expect(updated?.days[0].exercises[2].blockType).toBe(WorkoutBlockType.CIRCUIT);
    expect(updated?.days[0].exercises[2].blockPosition).toBe(3);
    expect(updated?.days[0].exercises[3].blockType).toBe(WorkoutBlockType.STRAIGHT);
    expect(updated?.days[0].exercises[3].blockId).toBeNull();
  });

  it('persists workout log block columns, dissolves <2 blocks, and hydrates log exercises by order_index ASC', () => {
    // Deliberately give orderIndex 1 a lexicographically LARGER id ('zzz-ex-1') than orderIndex 2 ('aaa-ex-2')
    // to verify hydrateLog orders by le.order_index ASC, le.id ASC instead of le.id ASC.
    const log = createWorkoutLog(
      {
        id: 'log-superset-order-test',
        dayNameSnapshot: 'Circuit Test',
        finishedAt: '2026-12-20T11:00:00.000Z',
        exercises: [
          {
            id: 'aaa-ex-2',
            exerciseId: 'seed-rematore-con-bilanciere',
            exerciseNameSnapshot: 'Rematore con Bilanciere',
            orderIndex: 2,
            blockId: 'blk-log-1',
            blockType: WorkoutBlockType.SUPERSET,
            blockPosition: 2,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 10,
            sets: [{ orderIndex: 1, repsCompleted: 10, weightKg: 70 }],
          },
          {
            id: 'zzz-ex-1',
            exerciseId: 'seed-panca-piana-con-bilanciere',
            exerciseNameSnapshot: 'Panca Piana con Bilanciere',
            orderIndex: 1,
            blockId: 'blk-log-1',
            blockType: WorkoutBlockType.SUPERSET,
            blockPosition: 1,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 10,
            sets: [{ orderIndex: 1, repsCompleted: 10, weightKg: 80 }],
          },
          {
            id: 'mmm-ex-3',
            exerciseId: 'seed-curl-con-bilanciere',
            exerciseNameSnapshot: 'Curl con Bilanciere',
            orderIndex: 3,
            blockId: 'blk-orphan-log',
            blockType: WorkoutBlockType.CIRCUIT,
            blockPosition: 1,
            roundRestSeconds: 60,
            sets: [{ orderIndex: 1, repsCompleted: 12, weightKg: 30 }],
          },
        ],
      },
      db,
    );

    expect(log.exercises.map((e) => e.id)).toEqual(['zzz-ex-1', 'aaa-ex-2', 'mmm-ex-3']);
    expect(log.exercises.map((e) => e.orderIndex)).toEqual([1, 2, 3]);
    expect(log.exercises[0].blockId).toBe('blk-log-1');
    expect(log.exercises[0].blockType).toBe(WorkoutBlockType.SUPERSET);
    expect(log.exercises[0].blockPosition).toBe(1);
    expect(log.exercises[0].roundRestSeconds).toBe(90);
    expect(log.exercises[0].intraBlockRestSeconds).toBe(10);
    expect(log.exercises[0].primaryMuscleGroup).toBe(AnatomicalMuscleGroup.CHEST);

    expect(log.exercises[1].blockId).toBe('blk-log-1');
    expect(log.exercises[1].blockPosition).toBe(2);

    // Orphan log exercise dissolved back to STRAIGHT
    expect(log.exercises[2].blockId).toBeNull();
    expect(log.exercises[2].blockType).toBe(WorkoutBlockType.STRAIGHT);
    expect(log.exercises[2].blockPosition).toBeNull();
  });

  it('hydrates serverPlan.workoutDays (parity bug #2) and serverLog logExercises with block metadata & orderIndex', () => {
    const hydratedPlan = upsertWorkoutPlanFromServer(
      {
        id: 'srv-plan-workoutdays-1',
        name: 'Push Pull Server Parity',
        isActive: true,
        workoutDays: [
          {
            id: 'srv-day-1',
            name: 'Giorno 1',
            orderIndex: 1,
            exercises: [
              {
                id: 'srv-de-1',
                exerciseId: 'seed-panca-piana-con-bilanciere',
                orderIndex: 1,
                sets: 3,
                repsTarget: '8-10',
                restSeconds: 90,
                blockId: 'srv-blk-a',
                blockType: 'SUPERSET',
                blockPosition: 1,
                roundRestSeconds: 105,
                intraBlockRestSeconds: 12,
              },
              {
                id: 'srv-de-2',
                exerciseId: 'seed-croci-con-manubri',
                orderIndex: 2,
                sets: 3,
                repsTarget: '12',
                restSeconds: 90,
                blockId: 'srv-blk-a',
                blockType: 'SUPERSET',
                blockPosition: 2,
                roundRestSeconds: 105,
                intraBlockRestSeconds: 12,
              },
              {
                id: 'srv-de-3',
                exerciseId: 'seed-plank',
                orderIndex: 3,
                sets: 3,
                repsTarget: '60s',
                restSeconds: 60,
                blockId: 'srv-blk-orphan',
                blockType: 'SUPERSET',
                blockPosition: 1,
                roundRestSeconds: 60,
              },
            ],
          },
        ],
      },
      db,
    );

    expect(hydratedPlan).not.toBeNull();
    const persistedPlan = getWorkoutPlanById('srv-plan-workoutdays-1', db);
    expect(persistedPlan?.days).toHaveLength(1);
    expect(persistedPlan?.days[0].exercises).toHaveLength(3);
    expect(persistedPlan?.days[0].exercises[0].blockId).toBe('srv-blk-a');
    expect(persistedPlan?.days[0].exercises[0].blockType).toBe(WorkoutBlockType.SUPERSET);
    expect(persistedPlan?.days[0].exercises[0].roundRestSeconds).toBe(105);
    expect(persistedPlan?.days[0].exercises[0].intraBlockRestSeconds).toBe(12);
    expect(persistedPlan?.days[0].exercises[2].blockType).toBe(WorkoutBlockType.STRAIGHT);
    expect(persistedPlan?.days[0].exercises[2].blockId).toBeNull();

    const hydratedLog = upsertWorkoutLogFromServer(
      {
        id: 'srv-log-1',
        date: '2026-12-21T10:00:00.000Z',
        dayNameSnapshot: 'Giorno 1',
        finishedAt: '2026-12-21T10:50:00.000Z',
        logExercises: [
          {
            id: 'aaa-srv-le-2',
            exerciseId: 'seed-croci-con-manubri',
            exerciseNameSnapshot: 'Croci con Manubri',
            orderIndex: 2,
            blockId: 'srv-blk-a',
            blockType: 'SUPERSET',
            blockPosition: 2,
            roundRestSeconds: 105,
            intraBlockRestSeconds: 12,
            logSets: [{ id: 'srv-set-2', orderIndex: 1, repsCompleted: 12, weightKg: 16 }],
          },
          {
            id: 'zzz-srv-le-1',
            exerciseId: 'seed-panca-piana-con-bilanciere',
            exerciseNameSnapshot: 'Panca Piana con Bilanciere',
            orderIndex: 1,
            blockId: 'srv-blk-a',
            blockType: 'SUPERSET',
            blockPosition: 1,
            roundRestSeconds: 105,
            intraBlockRestSeconds: 12,
            logSets: [{ id: 'srv-set-1', orderIndex: 1, repsCompleted: 8, weightKg: 80 }],
          },
        ],
      },
      db,
    );

    expect(hydratedLog).not.toBeNull();
    const persistedLog = getWorkoutLogById('srv-log-1', db);
    expect(persistedLog?.exercises.map((e) => e.id)).toEqual(['zzz-srv-le-1', 'aaa-srv-le-2']);
    expect(persistedLog?.exercises[0].blockType).toBe(WorkoutBlockType.SUPERSET);
    expect(persistedLog?.exercises[0].roundRestSeconds).toBe(105);
    expect(persistedLog?.exercises[1].blockPosition).toBe(2);
  });
});

