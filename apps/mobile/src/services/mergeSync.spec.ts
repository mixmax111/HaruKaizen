import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnatomicalMuscleGroup, WorkoutBlockType } from '@harukaizen/shared';
import { resetTestStorage } from '../../test/setup';
import { NodeSqliteAdapter } from '../../test/nodeSqliteAdapter';
import { initializeDatabase, resetDatabaseForTests, type SQLiteExecutor } from '../db/client';
import {
  createAndRespondAdaptiveCheckIn,
  listAdaptiveCheckIns,
} from '../db/repositories/adaptiveCheckInRepository';
import {
  isFavoriteFood,
  listFavoriteFoods,
  toggleFavoriteFood,
} from '../db/repositories/favoriteFoodRepository';
import { listFoods, upsertFoodItem } from '../db/repositories/foodRepository';
import {
  createHydrationLog,
  listHydrationLogsByDate,
  softDeleteHydrationLog,
} from '../db/repositories/hydrationRepository';
import { addMeasurement, listMeasurements } from '../db/repositories/measurementRepository';
import { upsertMealSlot } from '../db/repositories/mealSlotRepository';
import {
  listMuscleVolumeThresholds,
  upsertMuscleVolumeThreshold,
} from '../db/repositories/muscleVolumeRepository';
import { createNutritionLog, listNutritionLogsByDate } from '../db/repositories/nutritionLogRepository';
import { upsertLocalProfile } from '../db/repositories/profileRepository';
import { getProgressMediaById, saveProgressMedia } from '../db/repositories/progressMediaRepository';
import { createRecipe } from '../db/repositories/recipeRepository';
import {
  buildSettingsSyncPayload,
  getSettings,
  updateLocalSettings,
  upsertSettingsFromServer,
} from '../db/repositories/settingsRepository';
import {
  createWorkoutLog,
  createWorkoutPlan,
  getWorkoutLogById,
  getWorkoutPlanById,
} from '../db/repositories/workoutRepository';
import { setAuthTokensInStore, resetAuthStoreForTests } from '../stores/authStore';
import { apiClient, resetApiAuthStateForTests } from './api';
import {
  clearUserOwnedLocalData,
  mergeStandaloneToCloud,
  useOfflineSyncStore,
} from './offlineSyncQueue';

describe('mergeStandaloneToCloud & Bidirectional SQLite Sync', () => {
  let db: SQLiteExecutor;

  beforeEach(async () => {
    vi.restoreAllMocks();
    resetTestStorage();
    resetDatabaseForTests();
    resetApiAuthStateForTests();
    resetAuthStoreForTests();
    useOfflineSyncStore.setState({
      queue: [],
      isSyncing: false,
      isPulling: false,
      lastSyncError: null,
      lastSyncAt: null,
      lastPulledAt: null,
    });

    db = new NodeSqliteAdapter();
    await initializeDatabase(db, { skipLegacyMigration: true });
    await setAuthTokensInStore('access-token-test', 'refresh-token-test');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetDatabaseForTests();
  });

  it('pushes standalone records in dependency order, uploads pending media keeping localUri, skips PHOTO_LINKED measurements, and hydrates pull + tombstones', async () => {
    // Seed standalone user data
    updateLocalSettings(
      { goalType: 'CUT', targetWeightKg: 70 },
      { syncStatus: 'LOCAL_ONLY', clientUpdatedAt: '2026-12-06T09:00:00.000Z' },
      db,
    );
    upsertLocalProfile(
      { heightCm: 178, sex: 'M', lifestyleMultiplier: 1.55, syncStatus: 'LOCAL_ONLY' },
      db,
    );
    const slot = upsertMealSlot(
      { name: 'Spuntino Sera', slotOrder: 5, syncStatus: 'LOCAL_ONLY' },
      db,
    );
    const food = upsertFoodItem(
      {
        name: 'Skyr Bianco',
        calories100g: 62,
        protein100g: 11,
        carbs100g: 3.5,
        fat100g: 0.2,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    const recipe = createRecipe(
      {
        name: 'Skyr Bowl',
        defaultServings: 1,
        ingredients: [{ foodItemId: food.id, quantity: 150, unit: 'g' }],
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    createNutritionLog(
      {
        foodItemId: food.id,
        mealSlotId: slot.id,
        loggedAt: '2026-12-06T20:00:00.000Z',
        quantityG: 150,
        caloriesConsumed: 93,
        proteinConsumed: 16.5,
        carbsConsumed: 5.25,
        fatConsumed: 0.3,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    const plan = createWorkoutPlan(
      {
        name: 'PPL Zen',
        days: [
          {
            name: 'Push',
            exercises: [
              {
                exerciseId: 'ex-pushup-test',
                exerciseName: 'Push Up',
                sets: 3,
                repsTarget: '15',
                restSeconds: 60,
              },
            ],
          },
        ],
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    createWorkoutLog(
      {
        planId: plan.id,
        dayNameSnapshot: 'Push',
        durationMinutes: 30,
        exercises: [
          {
            exerciseNameSnapshot: 'Push Up',
            sets: [{ setOrder: 1, repsCompleted: 15, weightKg: 0 }],
          },
        ],
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    const regularMeas = addMeasurement(
      { weightKg: 74.2, recordedAt: '2026-12-05T08:00:00.000Z', syncStatus: 'LOCAL_ONLY' },
      db,
    );
    const media = await saveProgressMedia(
      {
        sourceUri: 'file:///tmp/progress-front.jpg',
        category: 'FRONT',
        weightKg: 74.0,
        notes: 'Check mattina',
        recordedAt: '2026-12-06T08:00:00.000Z',
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    const postedBatches: any[][] = [];
    const postSpy = vi.spyOn(apiClient, 'post').mockImplementation(async (url: string, body: any) => {
      if (url === '/sync/batch') {
        const muts = body?.mutations ?? [];
        postedBatches.push(muts);
        return {
          data: {
            data: {
              results: muts.map((m: any) => ({
                id: m.id,
                status: 'SYNCED',
                serverId: `srv-${m.id}`,
              })),
            },
          },
        } as any;
      }
      if (url === '/media/progress') {
        return {
          data: {
            data: {
              id: 'srv-media-101',
              url: '/media/file/srv-media-101',
            },
          },
        } as any;
      }
      return { data: {} } as any;
    });

    const getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url.startsWith('/sync/pull')) {
        return {
          data: {
            data: {
              serverTimestamp: '2026-12-06T22:00:00.000Z',
              changes: {
                settings: {
                  goalType: 'CUT',
                  targetWeightKg: 68,
                  // Older timestamp than local 2026-12-06T09:00:00Z if local pending,
                  // or newer when local became SYNCED after push:
                  clientUpdatedAt: '2026-12-06T21:55:00.000Z',
                },
                measurements: [
                  {
                    id: 'srv-meas-new',
                    weightKg: 73.9,
                    recordedAt: '2026-12-06T21:00:00.000Z',
                  },
                  {
                    id: 'srv-meas-tombstone',
                    clientSideId: regularMeas.clientSideId,
                    weightKg: 74.2,
                    recordedAt: '2026-12-05T08:00:00.000Z',
                    deletedAt: '2026-12-06T21:30:00.000Z',
                  },
                ],
                workoutPlans: [],
                workoutLogs: [],
                mealSlots: [],
                foodItems: [],
                recipes: [],
                nutritionLogs: [],
                progressMedia: [],
              },
            },
          },
        } as any;
      }
      return { data: {} } as any;
    });

    const result = await mergeStandaloneToCloud({ db, forceFullPull: true });

    expect(postSpy).toHaveBeenCalled();
    expect(getSpy).toHaveBeenCalled();
    expect(result.failed).toBe(0);
    expect(result.mediaUploaded).toBe(1);
    expect(result.mediaFailed).toBe(0);

    const flatTypes = postedBatches.flat().map((m) => m.type);
    // Dependency order verification
    expect(flatTypes.indexOf('UPDATE_SETTINGS')).toBeLessThan(flatTypes.indexOf('CREATE_MEAL_SLOT'));
    expect(flatTypes.indexOf('CREATE_FOOD_ITEM')).toBeLessThan(flatTypes.indexOf('CREATE_RECIPE'));
    expect(flatTypes.indexOf('CREATE_RECIPE')).toBeLessThan(
      flatTypes.indexOf('CREATE_NUTRITION_LOG'),
    );
    expect(flatTypes.indexOf('CREATE_WORKOUT_PLAN')).toBeLessThan(
      flatTypes.indexOf('CREATE_WORKOUT_LOG'),
    );

    // Only regularMeas is pushed (PHOTO_LINKED measurement must NOT create duplicate)
    const pushedMeasMutations = postedBatches
      .flat()
      .filter((m) => m.type === 'CREATE_MEASUREMENT');
    expect(pushedMeasMutations).toHaveLength(1);
    expect(pushedMeasMutations[0].payload.weightKg).toBe(74.2);

    // Local media kept localUri and gained serverId + SYNCED
    const updatedMedia = getProgressMediaById(media.id, db);
    expect(updatedMedia?.serverId).toBe('srv-media-101');
    expect(updatedMedia?.localUri).toBe(`file:///mock-documents/progress/${media.id}.jpg`);
    expect(updatedMedia?.syncStatus).toBe('SYNCED');

    // Pull hydrated new measurement & processed tombstone for regularMeas
    const measAfterPull = listMeasurements(20, db);
    expect(measAfterPull.some((m) => m.serverId === 'srv-meas-new' && m.weightKg === 73.9)).toBe(
      true,
    );
    expect(measAfterPull.some((m) => m.id === regularMeas.id)).toBe(false);
    expect(getSettings(db).targetWeightKg).toBe(68);
    expect(recipe.id).toBeTruthy();

    // Clear user-owned local data keeps seed slots/foods but wipes user logs/media
    await clearUserOwnedLocalData(db);
    expect(listNutritionLogsByDate('2026-12-06', db)).toHaveLength(0);
    expect(listMeasurements(20, db)).toHaveLength(0);
    expect(getProgressMediaById(media.id, db)).toBeNull();
  });

  it('pushes targetModeSettings, TOGGLE_FAVORITE_FOOD after CREATE_FOOD_ITEM, and CREATE_ADAPTIVE_CHECKIN, and hydrates V3 pull snapshots with LWW', async () => {
    upsertLocalProfile(
      {
        heightCm: 176,
        birthDate: '1994-04-12',
        sex: 'M',
        lifestyleMultiplier: 1.55,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    updateLocalSettings(
      {
        goalType: 'CUT',
        targetWeightKg: 72,
        targetModeSettings: {
          dayTypeCyclingEnabled: true,
          workoutDayCalorieDeltaPct: 14,
          restDayCalorieDeltaPct: -8,
          carbsModulationPriority: true,
          scheduledWorkoutDays: [1, 3, 5],
          autoDetectFromWorkoutLogs: true,
          activeAdaptiveTdeeKcal: 2550,
        },
      },
      { syncStatus: 'LOCAL_ONLY', clientUpdatedAt: '2026-12-10T09:00:00.000Z' },
      db,
    );

    const customFood = upsertFoodItem(
      {
        name: 'Fiocchi di Avena Bio',
        calories100g: 368,
        protein100g: 13.5,
        carbs100g: 59,
        fat100g: 7,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    const favRes = toggleFavoriteFood(
      {
        foodItemId: customFood.id,
        defaultQuantityG: 80,
        defaultMealType: 'BREAKFAST',
        enqueueSync: false,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );
    expect(favRes.isFavorite).toBe(true);

    const today = new Date();
    for (let offset = 9; offset >= 0; offset--) {
      const d = new Date(today.getTime() - offset * 86_400_000);
      const dateStr = d.toISOString().split('T')[0];
      addMeasurement(
        {
          recordedAt: `${dateStr}T07:30:00.000Z`,
          weightKg: Number((74.0 - (9 - offset) * 0.07).toFixed(2)),
          syncStatus: 'LOCAL_ONLY',
        },
        db,
      );
      createNutritionLog(
        {
          foodItemId: customFood.id,
          loggedAt: `${dateStr}T08:30:00.000Z`,
          mealType: 'BREAKFAST',
          quantityG: 500,
          caloriesConsumed: 1950,
          proteinConsumed: 145,
          carbsConsumed: 210,
          fatConsumed: 58,
          syncStatus: 'LOCAL_ONLY',
        },
        db,
      );
    }

    const checkInRes = createAndRespondAdaptiveCheckIn('ACCEPT', 14, db, {
      syncStatus: 'LOCAL_ONLY',
    });

    const postedBatches: any[][] = [];
    vi.spyOn(apiClient, 'post').mockImplementation(async (url: string, body: any) => {
      if (url === '/sync/batch') {
        const muts = body?.mutations ?? [];
        postedBatches.push(muts);
        return {
          data: {
            data: {
              results: muts.map((m: any) => ({
                id: m.id,
                status: 'SYNCED',
                serverId: `srv-${m.id}`,
              })),
            },
          },
        } as any;
      }
      return { data: {} } as any;
    });

    let pullPhase = 1;
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url.startsWith('/sync/pull')) {
        if (pullPhase === 1) {
          return {
            data: {
              data: {
                serverTimestamp: '2026-12-11T10:00:00.000Z',
                changes: {
                  settings: {
                    goalType: 'CUT',
                    targetWeightKg: 71,
                    targetModeSettings: {
                      dayTypeCyclingEnabled: true,
                      workoutDayCalorieDeltaPct: 16,
                      restDayCalorieDeltaPct: -10,
                      carbsModulationPriority: true,
                      scheduledWorkoutDays: [1, 2, 4, 6],
                      autoDetectFromWorkoutLogs: true,
                      activeAdaptiveTdeeKcal: 2620,
                    },
                    clientUpdatedAt: '2026-12-11T09:50:00.000Z',
                  },
                  foodItems: [
                    {
                      id: 'srv-food-pull-1',
                      source: 'CUSTOM',
                      name: 'Yogurt Greco Pull',
                      calories100g: 59,
                      protein100g: 10.3,
                      carbs100g: 3.6,
                      fat100g: 0.4,
                    },
                  ],
                  favoriteFoods: [
                    {
                      id: 'srv-fav-pull-1',
                      clientSideId: 'fav-pull-csid-1',
                      foodItemId: 'srv-food-pull-1',
                      defaultQuantityG: 200,
                      defaultMealType: 'SNACK',
                      pinnedOrder: 1,
                    },
                  ],
                  adaptiveCheckIns: [
                    {
                      id: 'srv-checkin-pull-1',
                      clientSideId: 'checkin-pull-csid-1',
                      windowStart: '2026-11-27',
                      windowEnd: '2026-12-11',
                      weighInCount: 8,
                      nutritionDayCount: 10,
                      trendWeightStartKg: 74.2,
                      trendWeightEndKg: 73.5,
                      avgDailyIntakeKcal: 2050,
                      priorTdeeKcal: 2550,
                      estimatedTdeeKcal: 2620,
                      confidence: 'HIGH',
                      previousTargetKcal: 2050,
                      proposedTargetKcal: 2120,
                      proposedProteinG: 160,
                      proposedCarbsG: 230,
                      proposedFatG: 62,
                      decision: 'ACCEPT',
                      rationale: 'Trend settimanale allineato dal server.',
                      respondedAt: '2026-12-11T09:45:00.000Z',
                    },
                  ],
                  measurements: [],
                  workoutPlans: [],
                  workoutLogs: [],
                  mealSlots: [],
                  recipes: [],
                  nutritionLogs: [],
                  progressMedia: [],
                },
              },
            },
          } as any;
        }

        // Phase 2: older server settings should NOT overwrite newer local PENDING targetModeSettings
        return {
          data: {
            data: {
              serverTimestamp: '2026-12-12T10:00:00.000Z',
              changes: {
                settings: {
                  goalType: 'BULK',
                  targetModeSettings: {
                    dayTypeCyclingEnabled: false,
                    workoutDayCalorieDeltaPct: 5,
                    restDayCalorieDeltaPct: 0,
                    carbsModulationPriority: false,
                    scheduledWorkoutDays: [],
                    autoDetectFromWorkoutLogs: false,
                    activeAdaptiveTdeeKcal: 2100,
                  },
                  clientUpdatedAt: '2026-12-10T08:00:00.000Z',
                },
              },
            },
          },
        } as any;
      }
      return { data: {} } as any;
    });

    const mergeResult = await mergeStandaloneToCloud({ db, forceFullPull: true });
    expect(mergeResult.failed).toBe(0);

    const flat = postedBatches.flat();
    const flatTypes = flat.map((m) => m.type);

    expect(flatTypes).toContain('UPDATE_SETTINGS');
    expect(flatTypes).toContain('CREATE_FOOD_ITEM');
    expect(flatTypes).toContain('TOGGLE_FAVORITE_FOOD');
    expect(flatTypes).toContain('CREATE_ADAPTIVE_CHECKIN');

    expect(flatTypes.indexOf('CREATE_FOOD_ITEM')).toBeLessThan(
      flatTypes.indexOf('TOGGLE_FAVORITE_FOOD'),
    );

    const settingsMut = flat.find((m) => m.type === 'UPDATE_SETTINGS');
    expect(settingsMut?.payload?.targetModeSettings?.dayTypeCyclingEnabled).toBe(true);
    expect(settingsMut?.payload?.targetModeSettings?.scheduledWorkoutDays).toEqual([1, 3, 5]);

    const favMut = flat.find((m) => m.type === 'TOGGLE_FAVORITE_FOOD');
    expect(favMut?.payload?.foodItemId || favMut?.payload?.foodItemClientSideId).toBeTruthy();

    // Hydrated V3 rows from phase 1 pull
    const pulledFood = listFoods(200, db).find((f) => f.serverId === 'srv-food-pull-1');
    expect(pulledFood).toBeDefined();
    expect(isFavoriteFood(pulledFood!.id, db)).toBe(true);
    expect(listFavoriteFoods(db).length).toBeGreaterThanOrEqual(2);
    expect(listAdaptiveCheckIns(20, db).some((c) => c.serverId === 'srv-checkin-pull-1')).toBe(
      true,
    );
    expect(checkInRes.checkIn.id).toBeTruthy();
    expect(getSettings(db).targetModeSettings.activeAdaptiveTdeeKcal).toBe(2620);
    expect(getSettings(db).targetModeSettings.scheduledWorkoutDays).toEqual([1, 2, 4, 6]);

    // Phase 2: Newer local PENDING targetModeSettings must NOT be clobbered by stale server pull
    pullPhase = 2;
    updateLocalSettings(
      {
        targetModeSettings: {
          dayTypeCyclingEnabled: true,
          workoutDayCalorieDeltaPct: 18,
          restDayCalorieDeltaPct: -12,
          carbsModulationPriority: true,
          scheduledWorkoutDays: [1, 4],
          autoDetectFromWorkoutLogs: true,
          activeAdaptiveTdeeKcal: 2680,
        },
      },
      { syncStatus: 'PENDING', clientUpdatedAt: '2026-12-20T12:00:00.000Z' },
      db,
    );

    useOfflineSyncStore.setState({ lastPulledAt: null });
    await useOfflineSyncStore.getState().pullSyncChanges(db);
    const preserved = getSettings(db);
    expect(preserved.targetModeSettings.workoutDayCalorieDeltaPct).toBe(18);
    expect(preserved.targetModeSettings.activeAdaptiveTdeeKcal).toBe(2680);
    expect(preserved.targetModeSettings.scheduledWorkoutDays).toEqual([1, 4]);
    expect(pullPhase).toBe(2);
  });

  it('syncs CREATE_HYDRATION_LOG, HYDRATION_LOG tombstone DELETE_RECORD, dailyWaterTargetMl, and micronutrients bidirectionally with clearUserOwnedLocalData cleanup', async () => {
    await setAuthTokensInStore('access-token-s5', 'refresh-token-s5');

    updateLocalSettings(
      {
        goalType: 'MAINTAIN',
        dailyWaterTargetMl: 3150,
      },
      { syncStatus: 'LOCAL_ONLY', clientUpdatedAt: '2026-12-14T08:00:00.000Z' },
      db,
    );

    const foodWithMicros = upsertFoodItem(
      {
        source: 'CUSTOM',
        name: 'Salmone Selvaggio Sync',
        calories100g: 182,
        protein100g: 25,
        carbs100g: 0,
        fat100g: 8,
        micronutrients: {
          vitaminDMcg: 14,
          potassiumMg: 490,
          sodiumMg: 65,
        },
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    createNutritionLog(
      {
        foodItemId: foodWithMicros.id,
        loggedAt: '2026-12-14T12:00:00.000Z',
        mealType: 'LUNCH',
        entryType: 'FOOD_ITEM',
        customFoodName: foodWithMicros.name,
        quantityG: 150,
        caloriesConsumed: 273,
        proteinConsumed: 37.5,
        carbsConsumed: 0,
        fatConsumed: 12,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    // One active local hydration entry and one soft-deleted synced entry (tombstone)
    const activeHydration = createHydrationLog(
      {
        amountMl: 500,
        loggedAt: '2026-12-14T09:15:00.000Z',
        notes: 'Bicchierone mattino',
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    const deletedHydration = createHydrationLog(
      {
        id: 'hyd-del-local',
        clientSideId: 'hyd-del-csid',
        serverId: 'srv-hyd-del-1',
        amountMl: 250,
        loggedAt: '2026-12-14T10:00:00.000Z',
        syncStatus: 'PENDING',
      },
      db,
    );
    softDeleteHydrationLog(deletedHydration.id, db);

    const postedBatches: any[][] = [];
    vi.spyOn(apiClient, 'post').mockImplementation(async (url: string, body: any) => {
      if (url === '/sync/batch') {
        const mutations = (body?.mutations ?? []) as any[];
        postedBatches.push(mutations);
        return {
          data: {
            data: {
              results: mutations.map((m) => ({
                id: m.id,
                type: m.type,
                status: 'SYNCED',
                serverId: m.type === 'CREATE_HYDRATION_LOG' ? 'srv-hyd-created-1' : `srv-${m.id}`,
              })),
            },
          },
        } as any;
      }

      return { data: {} } as any;
    });

    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url.startsWith('/sync/pull')) {
        return {
          data: {
            data: {
              serverTimestamp: '2026-12-14T14:00:00.000Z',
              changes: {
                settings: {
                  goalType: 'MAINTAIN',
                  dailyWaterTargetMl: 2900,
                  clientUpdatedAt: '2026-12-14T07:00:00.000Z',
                },
                hydrationLogs: [
                  {
                    id: 'srv-hyd-pull-1',
                    clientSideId: 'hyd-pull-csid-1',
                    amountMl: 750,
                    loggedAt: '2026-12-14T13:00:00.000Z',
                    notes: 'Allenamento',
                  },
                ],
                nutritionLogs: [
                  {
                    id: 'srv-nlog-pull-micro-1',
                    clientSideId: 'nlog-pull-micro-csid-1',
                    loggedAt: '2026-12-14T13:15:00.000Z',
                    mealType: 'LUNCH',
                    entryType: 'FOOD_ITEM',
                    customFoodName: 'Orata Pull',
                    quantityG: 150,
                    caloriesConsumed: 180,
                    proteinConsumed: 30,
                    carbsConsumed: 0,
                    fatConsumed: 6,
                    micronutrientsConsumed: {
                      vitaminB12Mcg: 3.2,
                      seleniumMcg: 42,
                    },
                  },
                ],
                foods: [],
                favoriteFoods: [],
                adaptiveCheckIns: [],
                measurements: [],
                workoutPlans: [],
                workoutLogs: [],
                mealSlots: [],
                recipes: [],
                progressMedia: [],
              },
            },
          },
        } as any;
      }

      return { data: {} } as any;
    });

    const mergeResult = await mergeStandaloneToCloud({ db, forceFullPull: true });
    expect(mergeResult.failed).toBe(0);

    const flat = postedBatches.flat();
    const settingsMut = flat.find((m) => m.type === 'UPDATE_SETTINGS');
    expect(settingsMut?.payload?.dailyWaterTargetMl).toBe(3150);

    const foodMut = flat.find((m) => m.type === 'CREATE_FOOD_ITEM');
    expect(foodMut?.payload?.micronutrients?.vitaminDMcg).toBe(14);

    const nlogMut = flat.find((m) => m.type === 'CREATE_NUTRITION_LOG');
    expect(nlogMut?.payload?.micronutrientsConsumed?.vitaminDMcg).toBeCloseTo(21, 2);

    const createHydMut = flat.find((m) => m.type === 'CREATE_HYDRATION_LOG');
    expect(createHydMut?.payload?.clientSideId).toBe(activeHydration.clientSideId);
    expect(createHydMut?.payload?.amountMl).toBe(500);
    expect(createHydMut?.payload?.notes).toBe('Bicchierone mattino');

    const delHydMut = flat.find(
      (m) => m.type === 'DELETE_RECORD' && m.payload?.entityType === 'HYDRATION_LOG',
    );
    expect(delHydMut?.payload?.serverId).toBe('srv-hyd-del-1');
    expect(delHydMut?.payload?.clientSideId).toBe('hyd-del-csid');

    // Hydrated server hydration log and nutrition log micronutrients
    const dayHydLogs = listHydrationLogsByDate('2026-12-14', db);
    expect(dayHydLogs.some((h) => h.serverId === 'srv-hyd-pull-1' && h.amountMl === 750)).toBe(true);
    expect(dayHydLogs.some((h) => h.id === activeHydration.id && h.syncStatus === 'SYNCED')).toBe(
      true,
    );

    const dayNutritionLogs = listNutritionLogsByDate('2026-12-14', db);
    const pulledMicroLog = dayNutritionLogs.find(
      (l) => l.serverId === 'srv-nlog-pull-micro-1',
    );
    expect(pulledMicroLog?.micronutrientsConsumed?.vitaminB12Mcg).toBeCloseTo(3.2, 2);

    // LWW protection on dailyWaterTargetMl & gymPlatePreferences when local PENDING setting is newer than pulled setting
    updateLocalSettings(
      {
        dailyWaterTargetMl: 3400,
        gymPlatePreferences: {
          barbellWeightKg: 15,
          availablePlatesKg: [20, 10, 5, 2.5],
        },
      },
      { syncStatus: 'PENDING', clientUpdatedAt: '2026-12-20T12:00:00.000Z' },
      db,
    );
    const syncedSettingsPayload = buildSettingsSyncPayload(getSettings(db));
    expect(syncedSettingsPayload?.gymPlatePreferences).toEqual({
      barbellWeightKg: 15,
      availablePlatesKg: [20, 10, 5, 2.5],
    });
    useOfflineSyncStore.setState({ lastPulledAt: null });
    await useOfflineSyncStore.getState().pullSyncChanges(db);
    expect(getSettings(db).dailyWaterTargetMl).toBe(3400);
    expect(getSettings(db).gymPlatePreferences).toEqual({
      barbellWeightKg: 15,
      availablePlatesKg: [20, 10, 5, 2.5],
    });

    // Pulled server gymPlatePreferences apply cleanly when local settings are synced
    updateLocalSettings(
      {
        gymPlatePreferences: {
          barbellWeightKg: 15,
          availablePlatesKg: [20, 10, 5, 2.5],
        },
      },
      { markSynced: true, clientUpdatedAt: '2026-12-10T08:00:00.000Z' },
      db,
    );
    upsertSettingsFromServer(
      {
        gymPlatePreferences: {
          barbellWeightKg: 10,
          availablePlatesKg: [15, 10, 5],
        },
        clientUpdatedAt: '2026-12-21T08:00:00.000Z',
      },
      db,
    );
    expect(getSettings(db).gymPlatePreferences).toEqual({
      barbellWeightKg: 10,
      availablePlatesKg: [15, 10, 5],
    });

    // Account switch cleanup deletes local_hydration_logs & resets dailyWaterTargetMl while preserving CREA seeds
    await clearUserOwnedLocalData(db);
    expect(listHydrationLogsByDate('2026-12-14', db)).toHaveLength(0);
    expect(getSettings(db).dailyWaterTargetMl).toBeNull();
    expect(listFoods(200, db).some((f) => f.source === 'CREA_INRAN')).toBe(true);
  });

  it('pushes Superset/Circuit plans & logs with block metadata + exerciseId, syncs UPSERT_MUSCLE_THRESHOLD, hydrates workoutDays & thresholds, and clears thresholds on account switch', async () => {
    const thresh = upsertMuscleVolumeThreshold(
      {
        muscleGroup: AnatomicalMuscleGroup.CHEST,
        mesocycleKey: '',
        mev: 10,
        mavMin: 14,
        mavMax: 20,
        mrv: 24,
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    const plan = createWorkoutPlan(
      {
        name: 'Superset Merge Plan',
        isActive: true,
        days: [
          {
            name: 'Upper Superset',
            orderIndex: 1,
            exercises: [
              {
                exerciseId: 'seed-panca-piana-con-bilanciere',
                exerciseName: 'Panca Piana con Bilanciere',
                orderIndex: 1,
                sets: 4,
                repsTarget: '8',
                restSeconds: 90,
                blockId: 'blk-merge-1',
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
                restSeconds: 90,
                blockId: 'blk-merge-1',
                blockType: WorkoutBlockType.SUPERSET,
                blockPosition: 2,
                roundRestSeconds: 95,
                intraBlockRestSeconds: 15,
              },
            ],
          },
        ],
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    const log = createWorkoutLog(
      {
        planId: plan.id,
        date: '2026-12-23T10:00:00.000Z',
        dayNameSnapshot: 'Upper Superset',
        finishedAt: '2026-12-23T10:50:00.000Z',
        exercises: [
          {
            exerciseId: 'seed-panca-piana-con-bilanciere',
            exerciseNameSnapshot: 'Panca Piana con Bilanciere',
            orderIndex: 1,
            blockId: 'blk-merge-1',
            blockType: WorkoutBlockType.SUPERSET,
            blockPosition: 1,
            roundRestSeconds: 95,
            intraBlockRestSeconds: 15,
            sets: [{ orderIndex: 1, setType: 'WORKING', repsCompleted: 8, weightKg: 80 }],
          },
          {
            exerciseId: 'seed-rematore-con-bilanciere',
            exerciseNameSnapshot: 'Rematore con Bilanciere',
            orderIndex: 2,
            blockId: 'blk-merge-1',
            blockType: WorkoutBlockType.SUPERSET,
            blockPosition: 2,
            roundRestSeconds: 95,
            intraBlockRestSeconds: 15,
            sets: [{ orderIndex: 1, setType: 'WORKING', repsCompleted: 8, weightKg: 70 }],
          },
        ],
        syncStatus: 'LOCAL_ONLY',
      },
      db,
    );

    const postedBatches: any[][] = [];
    vi.spyOn(apiClient, 'post').mockImplementation(async (url: string, body: any) => {
      if (url === '/sync/batch') {
        const muts = (body?.mutations ?? []) as any[];
        postedBatches.push(muts);
        return {
          data: {
            data: {
              results: muts.map((m) => ({
                id: m.id,
                status: 'SYNCED',
                serverId: `srv-${m.id}`,
              })),
            },
          },
        } as any;
      }
      return { data: {} } as any;
    });

    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url.startsWith('/sync/pull')) {
        return {
          data: {
            data: {
              serverTimestamp: '2026-12-23T11:00:00.000Z',
              changes: {
                workoutPlans: [
                  {
                    id: 'srv-plan-pulled-s8',
                    name: 'Server Circuit Plan',
                    isActive: false,
                    workoutDays: [
                      {
                        id: 'srv-day-s8',
                        name: 'Giorno Circuit',
                        orderIndex: 1,
                        exercises: [
                          {
                            id: 'srv-de-s8-1',
                            exerciseId: 'seed-panca-piana-con-bilanciere',
                            orderIndex: 1,
                            sets: 3,
                            repsTarget: '10',
                            restSeconds: 60,
                            blockId: 'srv-blk-cir',
                            blockType: 'CIRCUIT',
                            blockPosition: 1,
                            roundRestSeconds: 120,
                            intraBlockRestSeconds: 20,
                          },
                          {
                            id: 'srv-de-s8-2',
                            exerciseId: 'seed-rematore-con-bilanciere',
                            orderIndex: 2,
                            sets: 3,
                            repsTarget: '10',
                            restSeconds: 60,
                            blockId: 'srv-blk-cir',
                            blockType: 'CIRCUIT',
                            blockPosition: 2,
                            roundRestSeconds: 120,
                            intraBlockRestSeconds: 20,
                          },
                          {
                            id: 'srv-de-s8-3',
                            exerciseId: 'seed-plank',
                            orderIndex: 3,
                            sets: 3,
                            repsTarget: '45s',
                            restSeconds: 60,
                            blockId: 'srv-blk-cir',
                            blockType: 'CIRCUIT',
                            blockPosition: 3,
                            roundRestSeconds: 120,
                            intraBlockRestSeconds: 20,
                          },
                        ],
                      },
                    ],
                  },
                ],
                workoutLogs: [
                  {
                    id: 'srv-log-pulled-s8',
                    date: '2026-12-23T09:00:00.000Z',
                    dayNameSnapshot: 'Pulled Log',
                    finishedAt: '2026-12-23T09:40:00.000Z',
                    logExercises: [
                      {
                        id: 'srv-le-s8-1',
                        exerciseId: 'seed-panca-piana-con-bilanciere',
                        exerciseNameSnapshot: 'Panca Piana con Bilanciere',
                        orderIndex: 1,
                        blockId: 'srv-blk-sup',
                        blockType: 'SUPERSET',
                        blockPosition: 1,
                        roundRestSeconds: 90,
                        intraBlockRestSeconds: 10,
                        logSets: [{ id: 'srv-ls-s8-1', orderIndex: 1, repsCompleted: 10, weightKg: 80 }],
                      },
                      {
                        id: 'srv-le-s8-2',
                        exerciseId: 'seed-croci-con-manubri',
                        exerciseNameSnapshot: 'Croci con Manubri',
                        orderIndex: 2,
                        blockId: 'srv-blk-sup',
                        blockType: 'SUPERSET',
                        blockPosition: 2,
                        roundRestSeconds: 90,
                        intraBlockRestSeconds: 10,
                        logSets: [{ id: 'srv-ls-s8-2', orderIndex: 1, repsCompleted: 12, weightKg: 16 }],
                      },
                    ],
                  },
                ],
                muscleVolumeThresholds: [
                  {
                    id: 'srv-thresh-quads-1',
                    clientSideId: 'thresh-cid-quads-1',
                    mesocycleKey: '',
                    muscleGroup: 'QUADS',
                    mev: 10,
                    mavMin: 14,
                    mavMax: 20,
                    mrv: 24,
                    clientUpdatedAt: '2026-12-23T10:55:00.000Z',
                  },
                ],
              },
            },
          },
        } as any;
      }
      return { data: {} } as any;
    });

    const mergeResult = await mergeStandaloneToCloud({ db, forceFullPull: true });
    expect(mergeResult.failed).toBe(0);

    const flat = postedBatches.flat();
    const flatTypes = flat.map((m) => m.type);
    expect(flatTypes).toContain('UPSERT_MUSCLE_THRESHOLD');
    expect(flatTypes.indexOf('UPSERT_MUSCLE_THRESHOLD')).toBeLessThan(
      flatTypes.indexOf('CREATE_WORKOUT_PLAN'),
    );

    const threshMut = flat.find((m) => m.type === 'UPSERT_MUSCLE_THRESHOLD');
    expect(threshMut?.payload).toMatchObject({
      clientSideId: thresh.clientSideId,
      mesocycleKey: '',
      muscleGroup: AnatomicalMuscleGroup.CHEST,
      mev: 10,
      mavMin: 14,
      mavMax: 20,
      mrv: 24,
    });

    const planMut = flat.find((m) => m.type === 'CREATE_WORKOUT_PLAN');
    expect(planMut?.payload?.days?.[0]?.exercises?.[0]).toMatchObject({
      exerciseId: 'seed-panca-piana-con-bilanciere',
      exerciseNameSnapshot: 'Panca Piana con Bilanciere',
      orderIndex: 1,
      blockId: 'blk-merge-1',
      blockType: WorkoutBlockType.SUPERSET,
      blockPosition: 1,
      roundRestSeconds: 95,
      intraBlockRestSeconds: 15,
    });

    const logMut = flat.find((m) => m.type === 'CREATE_WORKOUT_LOG');
    expect(logMut?.payload?.exercises?.[0]).toMatchObject({
      exerciseId: 'seed-panca-piana-con-bilanciere',
      exerciseNameSnapshot: 'Panca Piana con Bilanciere',
      orderIndex: 1,
      blockId: 'blk-merge-1',
      blockType: WorkoutBlockType.SUPERSET,
      blockPosition: 1,
      roundRestSeconds: 95,
      intraBlockRestSeconds: 15,
    });

    // Pulled workoutDays, workoutLogs, and muscleVolumeThresholds hydrated into SQLite
    const pulledPlan = getWorkoutPlanById('srv-plan-pulled-s8', db);
    expect(pulledPlan?.days).toHaveLength(1);
    expect(pulledPlan?.days[0].exercises).toHaveLength(3);
    expect(pulledPlan?.days[0].exercises[0].blockType).toBe(WorkoutBlockType.CIRCUIT);
    expect(pulledPlan?.days[0].exercises[2].blockPosition).toBe(3);

    const pulledLog = getWorkoutLogById('srv-log-pulled-s8', db);
    expect(pulledLog?.exercises).toHaveLength(2);
    expect(pulledLog?.exercises[0].blockType).toBe(WorkoutBlockType.SUPERSET);
    expect(pulledLog?.exercises[1].blockPosition).toBe(2);

    const thresholdsAfterPull = listMuscleVolumeThresholds('', db);
    expect(
      thresholdsAfterPull.some(
        (t) => t.muscleGroup === AnatomicalMuscleGroup.CHEST && t.syncStatus === 'SYNCED',
      ),
    ).toBe(true);
    expect(
      thresholdsAfterPull.some(
        (t) =>
          t.muscleGroup === AnatomicalMuscleGroup.QUADS &&
          t.serverId === 'srv-thresh-quads-1' &&
          t.mev === 10,
      ),
    ).toBe(true);

    expect(log.id).toBeTruthy();

    // Account switching cleanup wipes local_muscle_volume_thresholds
    await clearUserOwnedLocalData(db);
    expect(listMuscleVolumeThresholds(undefined, db)).toHaveLength(0);
  });
});

