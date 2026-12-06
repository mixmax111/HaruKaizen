import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetTestStorage } from '../../test/setup';
import { NodeSqliteAdapter } from '../../test/nodeSqliteAdapter';
import { initializeDatabase, resetDatabaseForTests, type SQLiteExecutor } from '../db/client';
import { upsertFoodItem } from '../db/repositories/foodRepository';
import { addMeasurement, listMeasurements } from '../db/repositories/measurementRepository';
import { upsertMealSlot } from '../db/repositories/mealSlotRepository';
import { createNutritionLog, listNutritionLogsByDate } from '../db/repositories/nutritionLogRepository';
import { upsertLocalProfile } from '../db/repositories/profileRepository';
import { getProgressMediaById, saveProgressMedia } from '../db/repositories/progressMediaRepository';
import { createRecipe } from '../db/repositories/recipeRepository';
import { getSettings, updateLocalSettings } from '../db/repositories/settingsRepository';
import { createWorkoutLog, createWorkoutPlan } from '../db/repositories/workoutRepository';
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
});
