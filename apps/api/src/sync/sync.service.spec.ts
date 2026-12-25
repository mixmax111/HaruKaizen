import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { SyncService } from './sync.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MutationType, OfflineMutationDto } from './dto/batch-sync.dto.js';

describe('SyncService', () => {
  let service: SyncService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      $transaction: vi.fn(async (cb) => cb(mockPrisma)),
      measurement: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
      },
      progressMedia: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
      },
      userSettings: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
      },
      workoutPlan: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      workoutDay: {
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      nutritionLog: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
      },
      workoutLog: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
      },
      workoutLogExercise: {
        create: vi.fn(),
      },
      workoutLogSet: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
      exercise: {
        findFirst: vi.fn(),
        create: vi.fn(),
      },
      foodItem: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
      },
      mealSlot: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
      },
      recipe: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
      },
      recipeIngredient: {
        create: vi.fn(),
      },
      userDocument: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
      userFavoriteFood: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn(),
      },
      adaptiveTdeeCheckIn: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
      },
      hydrationLog: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn(),
        update: vi.fn(),
      },
      muscleVolumeThreshold: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn(),
        update: vi.fn(),
      },
    };

    service = new SyncService(mockPrisma as unknown as PrismaService);
  });

  it('should return ALREADY_SYNCED if mutation clientSideId already exists for same user', async () => {
    mockPrisma.measurement.findUnique.mockResolvedValueOnce({
      id: 'server-m-1',
      clientSideId: 'client-m-1',
      userId: 'user-1',
    });

    const mutation: OfflineMutationDto = {
      id: 'client-m-1',
      type: MutationType.CREATE_MEASUREMENT,
      timestamp: '2026-10-21T00:00:00Z',
      payload: {
        weightKg: 80,
      },
    };

    const res = await service.processBatchSync('user-1', [mutation]);

    expect(res.results).toHaveLength(1);
    expect(res.results[0].status).toBe('ALREADY_SYNCED');
    expect(res.results[0].serverId).toBe('server-m-1');
    expect(mockPrisma.measurement.create).not.toHaveBeenCalled();
  });

  it('should process and create a new measurement mutation with clientSideId', async () => {
    mockPrisma.measurement.findUnique.mockResolvedValueOnce(null);
    mockPrisma.measurement.create.mockResolvedValueOnce({
      id: 'server-m-new',
      clientSideId: 'client-m-new',
    });

    const mutation: OfflineMutationDto = {
      id: 'client-m-new',
      type: MutationType.CREATE_MEASUREMENT,
      timestamp: '2026-10-21T01:00:00Z',
      payload: {
        weightKg: 81.5,
        bodyFatPercentage: 15.2,
      },
    };

    const res = await service.processBatchSync('user-1', [mutation]);

    expect(res.results).toHaveLength(1);
    expect(res.results[0].status).toBe('SYNCED');
    expect(res.results[0].serverId).toBe('server-m-new');
    expect(mockPrisma.measurement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        clientSideId: 'client-m-new',
        userId: 'user-1',
        weightKg: 81.5,
      }),
    });
  });

  it('should sort mutations chronologically before processing', async () => {
    const executedOrder: string[] = [];

    mockPrisma.measurement.findUnique.mockImplementation(async (query: any) => {
      executedOrder.push(query.where.userId_clientSideId.clientSideId);
      return null;
    });
    mockPrisma.measurement.create.mockResolvedValue({ id: 'srv' });

    const mutations: OfflineMutationDto[] = [
      {
        id: 'mutation-later',
        type: MutationType.CREATE_MEASUREMENT,
        timestamp: '2026-10-21T03:00:00Z',
        payload: { weightKg: 80 },
      },
      {
        id: 'mutation-earlier',
        type: MutationType.CREATE_MEASUREMENT,
        timestamp: '2026-10-21T01:00:00Z',
        payload: { weightKg: 79 },
      },
    ];

    const res = await service.processBatchSync('user-1', mutations);

    expect(res.results).toHaveLength(2);
    expect(executedOrder).toEqual(['mutation-earlier', 'mutation-later']);
  });

  it('should isolate failures without aborting other valid mutations', async () => {
    // Prima mutazione fallisce
    mockPrisma.measurement.findUnique.mockRejectedValueOnce(new Error('DB Connection Timeout'));
    // Seconda mutazione ha successo
    mockPrisma.nutritionLog.findUnique.mockResolvedValueOnce(null);
    mockPrisma.nutritionLog.create.mockResolvedValueOnce({ id: 'srv-nutr' });

    const mutations: OfflineMutationDto[] = [
      {
        id: 'mut-fail',
        type: MutationType.CREATE_MEASUREMENT,
        timestamp: '2026-10-21T01:00:00Z',
        payload: { weightKg: 80 },
      },
      {
        id: 'mut-success',
        type: MutationType.CREATE_NUTRITION_LOG,
        timestamp: '2026-10-21T02:00:00Z',
        payload: { mealType: 'LUNCH', calories: 650 },
      },
    ];

    const res = await service.processBatchSync('user-1', mutations);

    expect(res.results).toHaveLength(2);
    expect(res.results[0].status).toBe('FAILED');
    expect(res.results[0].error).toContain('DB Connection Timeout');
    expect(res.results[1].status).toBe('SYNCED');
    expect(res.results[1].serverId).toBe('srv-nutr');
  });

  it('sync queue resolves log pointing to external foodItem via source + externalId', async () => {
    mockPrisma.nutritionLog.findUnique.mockResolvedValueOnce(null);
    mockPrisma.foodItem.findFirst.mockResolvedValueOnce({
      id: 'global-off-food-uuid',
      name: 'Yogurt Greco OFF',
      source: 'OPEN_FOOD_FACTS',
      externalId: '8001234567890',
    });
    mockPrisma.nutritionLog.create.mockResolvedValueOnce({ id: 'srv-log-external' });

    const mutation: OfflineMutationDto = {
      id: 'mut-log-ext',
      type: MutationType.CREATE_NUTRITION_LOG,
      timestamp: '2026-10-21T01:00:00Z',
      payload: {
        source: 'OPEN_FOOD_FACTS',
        externalId: '8001234567890',
        caloriesConsumed: 120,
        quantityG: 150,
      },
    };

    const res = await service.processBatchSync('user-1', [mutation]);
    expect(res.results[0].status).toBe('SYNCED');
    expect(mockPrisma.nutritionLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        foodItemId: 'global-off-food-uuid',
        caloriesConsumed: 120,
      }),
    });
  });

  it('meal slot offline name collision merges default slots instead of renaming', async () => {
    mockPrisma.mealSlot.findUnique.mockResolvedValueOnce(null);
    mockPrisma.mealSlot.findFirst.mockResolvedValueOnce({
      id: 'existing-colazione-id',
      name: 'Colazione',
    });

    const mutation: OfflineMutationDto = {
      id: 'client-slot-colazione',
      type: MutationType.CREATE_MEAL_SLOT,
      timestamp: '2026-10-21T01:00:00Z',
      payload: {
        name: 'Colazione',
      },
    };

    const res = await service.processBatchSync('user-1', [mutation]);
    expect(res.results[0].status).toBe('SYNCED');
    expect(res.results[0].serverId).toBe('existing-colazione-id');
    expect(mockPrisma.mealSlot.create).not.toHaveBeenCalled();
  });

  describe('CREATE_WORKOUT_LOG offline sync limits & clamping', () => {
    it('clamps out-of-bounds workout set and calorie fields instead of rejecting mutation', async () => {
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(null);
      // Historical measurement exists
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 80 });
      // Adult user
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });

      mockPrisma.workoutLog.create.mockResolvedValueOnce({ id: 'srv-log-clamped' });
      mockPrisma.workoutLogExercise.create.mockResolvedValueOnce({ id: 'srv-ex-1' });
      mockPrisma.workoutLogSet.create.mockResolvedValueOnce({ id: 'srv-set-1' });

      const mutation: OfflineMutationDto = {
        id: 'client-workout-out-of-bounds',
        type: MutationType.CREATE_WORKOUT_LOG,
        timestamp: '2026-10-21T10:00:00Z',
        payload: {
          workoutName: 'Heavy Leg Day',
          manualCaloriesBurned: 15000, // Exceeds 10000 limit -> clamp to 10000
          exercises: [
            {
              exerciseName: 'Squat',
              sets: [
                {
                  orderIndex: 250, // Exceeds 100 limit -> clamp to 100
                  setType: 'INVALID_SUPERSET', // Invalid -> map to WORKING
                  repsCompleted: 700, // Exceeds 500 limit -> clamp to 500
                  weightKg: 1500, // Exceeds 1000 limit -> clamp to 1000
                  rpe: 15, // Exceeds 10 limit -> clamp to 10
                },
              ],
            },
          ],
        },
      };

      const res = await service.processBatchSync('user-1', [mutation]);

      expect(res.results[0].status).toBe('SYNCED');
      expect(res.results[0].serverId).toBe('srv-log-clamped');

      // Check clamped log create data
      expect(mockPrisma.workoutLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          manualCaloriesBurned: 10000,
          caloriesBurned: 10000,
        }),
      });

      // Check clamped set create data
      expect(mockPrisma.workoutLogSet.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          orderIndex: 100,
          setType: 'WORKING',
          repsCompleted: 500,
          weightKg: 1000,
          rpe: 10,
        }),
      });
    });

    it('maps legacy DROP setType to DROPSET on offline sync with logger warning', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.create.mockResolvedValueOnce({ id: 'srv-log-drop' });
      mockPrisma.workoutLogExercise.create.mockResolvedValueOnce({ id: 'srv-ex-1' });
      mockPrisma.workoutLogSet.create.mockResolvedValueOnce({ id: 'srv-set-1' });

      const mutation: OfflineMutationDto = {
        id: 'client-workout-drop',
        type: MutationType.CREATE_WORKOUT_LOG,
        timestamp: '2026-10-21T10:00:00Z',
        payload: {
          workoutName: 'Drop Set Workout',
          exercises: [
            {
              exerciseName: 'Biceps Curl',
              sets: [
                {
                  orderIndex: 1,
                  setType: 'DROP',
                  repsCompleted: 12,
                  weightKg: 20,
                },
              ],
            },
          ],
        },
      };

      const res = await service.processBatchSync('user-1', [mutation]);
      expect(res.results[0].status).toBe('SYNCED');
      expect(mockPrisma.workoutLogSet.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          setType: 'DROPSET',
        }),
      });
    });

    it('blocks automatic calorie estimation on offline sync when user age or weight is unknown', async () => {
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(null);
      // No measurements
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null);
      // Unknown age (birthDate null)
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: null });

      mockPrisma.workoutLog.create.mockResolvedValueOnce({ id: 'srv-log-unknown-bio' });
      mockPrisma.workoutLogExercise.create.mockResolvedValueOnce({ id: 'srv-ex-1' });
      mockPrisma.workoutLogSet.create.mockResolvedValueOnce({ id: 'srv-set-1' });

      const mutation: OfflineMutationDto = {
        id: 'client-workout-unknown-bio',
        type: MutationType.CREATE_WORKOUT_LOG,
        timestamp: '2026-10-21T10:00:00Z',
        payload: {
          workoutName: 'General Workout',
          exercises: [
            {
              exerciseName: 'Bench Press',
              sets: [{ orderIndex: 1, repsCompleted: 10, weightKg: 80, rpe: 8 }],
            },
          ],
        },
      };

      const res = await service.processBatchSync('user-1', [mutation]);

      expect(res.results[0].status).toBe('SYNCED');
      expect(mockPrisma.workoutLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          caloriesBurned: null,
        }),
      });
    });

    it('preserves caloriesBurned = 0 and clamps finite durationMinutes', async () => {
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(null);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 80 });
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.create.mockResolvedValueOnce({ id: 'srv-log-zero-cal' });

      const mutation: OfflineMutationDto = {
        id: 'client-workout-zero-cal',
        type: MutationType.CREATE_WORKOUT_LOG,
        timestamp: '2026-10-21T10:00:00Z',
        payload: {
          workoutName: 'Rest Day Stretch',
          caloriesBurned: 0,
          durationMinutes: 99999,
          exercises: [],
        },
      };

      const res = await service.processBatchSync('user-1', [mutation]);
      expect(res.results[0].status).toBe('SYNCED');
      expect(mockPrisma.workoutLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          caloriesBurned: 0,
          durationMinutes: 1440,
        }),
      });
    });
  });

  describe('Multi-tenant clientSideId & FK ownership & nullable macro guards', () => {
    it('scopes CREATE_MEASUREMENT, CREATE_WORKOUT_LOG, and CREATE_DOCUMENT_TEXT lookups strictly by composite userId_clientSideId', async () => {
      mockPrisma.measurement.findUnique.mockResolvedValueOnce(null);
      mockPrisma.measurement.create.mockResolvedValueOnce({ id: 'm-user1' });

      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(null);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: null });
      mockPrisma.workoutLog.create.mockResolvedValueOnce({ id: 'w-user1' });

      mockPrisma.userDocument.findUnique.mockResolvedValueOnce(null);
      mockPrisma.userDocument.create.mockResolvedValueOnce({ id: 'd-user1' });

      const res = await service.processBatchSync('user-1', [
        { id: 'c-1', type: MutationType.CREATE_MEASUREMENT, timestamp: '2026-10-21T10:00:00Z', payload: { weightKg: 75 } },
        { id: 'c-2', type: MutationType.CREATE_WORKOUT_LOG, timestamp: '2026-10-21T10:00:00Z', payload: {} },
        { id: 'c-3', type: MutationType.CREATE_DOCUMENT_TEXT, timestamp: '2026-10-21T10:00:00Z', payload: { content: 'hi' } },
      ]);

      expect(res.results.every((r) => r.status === 'SYNCED')).toBe(true);
      expect(mockPrisma.measurement.findUnique).toHaveBeenCalledWith({
        where: { userId_clientSideId: { userId: 'user-1', clientSideId: 'c-1' } },
      });
      expect(mockPrisma.workoutLog.findUnique).toHaveBeenCalledWith({
        where: { userId_clientSideId: { userId: 'user-1', clientSideId: 'c-2' } },
      });
      expect(mockPrisma.userDocument.findUnique).toHaveBeenCalledWith({
        where: { userId_clientSideId: { userId: 'user-1', clientSideId: 'c-3' } },
      });
    });

    it('fails CREATE_RECIPE when foodItemClientSideId does not resolve or foodItemId is unauthorized', async () => {
      mockPrisma.recipe.findUnique.mockResolvedValueOnce(null);
      mockPrisma.foodItem.findUnique.mockResolvedValueOnce(null);

      const resUnresolved = await service.processBatchSync('user-1', [
        {
          id: 'rec-1',
          type: MutationType.CREATE_RECIPE,
          timestamp: '2026-10-21T10:00:00Z',
          payload: {
            name: 'Pasta',
            ingredients: [{ foodItemClientSideId: 'missing-food', quantity: 100, unit: 'g' }],
          },
        },
      ]);
      expect(resUnresolved.results[0].status).toBe('FAILED');
    });

    it('preserves null macros in CREATE_NUTRITION_LOG instead of coercing null to 0', async () => {
      mockPrisma.nutritionLog.findUnique.mockResolvedValueOnce(null);
      mockPrisma.nutritionLog.create.mockResolvedValueOnce({ id: 'log-null-macros' });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'nutr-null',
          type: MutationType.CREATE_NUTRITION_LOG,
          timestamp: '2026-10-21T10:00:00Z',
          payload: {
            caloriesConsumed: 300,
            proteinConsumed: null,
            carbsConsumed: null,
            fatConsumed: null,
          },
        },
      ]);

      expect(res.results[0].status).toBe('SYNCED');
      expect(mockPrisma.nutritionLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          proteinConsumed: null,
          carbsConsumed: null,
          fatConsumed: null,
        }),
      });
    });
  });

  describe('pullChanges (GET /sync/pull)', () => {
    it('returns active initial snapshot with nested relations, 90-day cutoff, and sanitized settings when since is omitted', async () => {
      mockPrisma.measurement.findMany.mockResolvedValueOnce([{ id: 'm-1', weightKg: 75 }]);
      mockPrisma.workoutPlan.findMany.mockResolvedValueOnce([
        { id: 'plan-1', name: 'Push Pull Legs', workoutDays: [{ id: 'd-1', exercises: [] }] },
      ]);
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        { id: 'wlog-1', logExercises: [{ id: 'le-1', logSets: [] }] },
      ]);
      mockPrisma.mealSlot.findMany.mockResolvedValueOnce([{ id: 'slot-1', name: 'Colazione' }]);
      mockPrisma.foodItem.findMany.mockResolvedValueOnce([{ id: 'food-1', name: 'Avena' }]);
      mockPrisma.recipe.findMany.mockResolvedValueOnce([{ id: 'rec-1', ingredients: [] }]);
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([{ id: 'nlog-1', caloriesConsumed: 400 }]);
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: 'encrypted_secret_cipher',
        coachTone: 'KAIZEN',
        isDarkMode: false,
        experienceMode: 'ADVANCED',
      });

      const res = await service.pullChanges('user-1');

      expect(typeof res.serverTimestamp).toBe('string');
      expect(Number.isNaN(new Date(res.serverTimestamp).getTime())).toBe(false);
      expect(res.changes.measurements).toHaveLength(1);
      expect(res.changes.workoutPlans).toHaveLength(1);
      expect(res.changes.workoutLogs).toHaveLength(1);
      expect(res.changes.mealSlots).toHaveLength(1);
      expect(res.changes.foodItems).toHaveLength(1);
      expect(res.changes.recipes).toHaveLength(1);
      expect(res.changes.nutritionLogs).toHaveLength(1);
      expect(res.changes.settings).toEqual({
        id: 'set-1',
        userId: 'user-1',
        coachTone: 'KAIZEN',
        isDarkMode: false,
        experienceMode: 'ADVANCED',
        hasApiKey: true,
      });
      expect(res.changes.settings?.llmApiKey).toBeUndefined();

      expect(mockPrisma.measurement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user-1',
            deletedAt: null,
            recordedAt: { gte: expect.any(Date) },
          }),
        }),
      );
      expect(mockPrisma.workoutPlan.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1', deletedAt: null },
          include: {
            workoutDays: {
              orderBy: { orderIndex: 'asc' },
              include: {
                exercises: {
                  orderBy: { orderIndex: 'asc' },
                  include: { exercise: true },
                },
              },
            },
          },
        }),
      );
      expect(mockPrisma.workoutLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          include: {
            logExercises: {
              orderBy: { orderIndex: 'asc' },
              include: {
                logSets: {
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
          },
        }),
      );
      expect(mockPrisma.recipe.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          include: {
            ingredients: {
              include: { foodItem: true },
            },
          },
        }),
      );
    });

    it('returns incremental changes strictly after since including soft-deleted tombstones', async () => {
      const since = '2026-12-01T10:00:00.000Z';
      const expectedSinceDate = new Date(since);
      const deletedLog = {
        id: 'nlog-deleted',
        deletedAt: new Date('2026-12-01T10:05:00.000Z'),
      };

      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([deletedLog]);
      mockPrisma.userSettings.findFirst.mockResolvedValueOnce(null);

      const res = await service.pullChanges('user-1', since);

      expect(res.changes.nutritionLogs).toEqual([deletedLog]);
      expect(res.changes.settings).toBeNull();

      const nutritionQuery = mockPrisma.nutritionLog.findMany.mock.calls[0][0];
      expect(nutritionQuery.where).toEqual({
        userId: 'user-1',
        OR: [
          { updatedAt: { gt: expectedSinceDate } },
          { createdAt: { gt: expectedSinceDate } },
          { deletedAt: { gt: expectedSinceDate } },
        ],
      });
      expect(nutritionQuery.where.deletedAt).toBeUndefined();
      expect(mockPrisma.userSettings.findFirst).toHaveBeenCalledWith({
        where: { userId: 'user-1', updatedAt: { gt: expectedSinceDate } },
      });
    });

    it('rejects invalid since cursor with BadRequestException', async () => {
      await expect(service.pullChanges('user-1', 'not-a-date')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('UPDATE_SETTINGS (ExperienceMode & LWW)', () => {
    it('syncs whitelisted settings fields and strips immutable/sensitive keys', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        experienceMode: 'SIMPLE',
        clientUpdatedAt: new Date('2026-12-05T10:00:00.000Z'),
      });
      mockPrisma.userSettings.upsert.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        experienceMode: 'ADVANCED',
      });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'mut-settings-1',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-05T11:00:00.000Z',
          payload: {
            experienceMode: 'ADVANCED',
            isDarkMode: false,
            id: 'evil-id',
            userId: 'other-user',
            llmApiKey: 'plaintext-injection',
            aiDailyRequestLimit: 99999,
          },
        },
      ]);

      expect(res.results[0]).toEqual({
        id: 'mut-settings-1',
        status: 'SYNCED',
        serverId: 'set-1',
      });
      const upsertCall = mockPrisma.userSettings.upsert.mock.calls[0][0];
      expect(upsertCall.update).toEqual({
        experienceMode: 'ADVANCED',
        isDarkMode: false,
        clientUpdatedAt: new Date('2026-12-05T11:00:00.000Z'),
      });
      expect(upsertCall.update.llmApiKey).toBeUndefined();
      expect(upsertCall.update.aiDailyRequestLimit).toBeUndefined();
      expect(upsertCall.update.id).toBeUndefined();
      expect(upsertCall.update.userId).toBeUndefined();
    });

    it('returns REJECTED_STALE with sanitized winner (no llmApiKey) when mutation timestamp is older', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: 'aes-gcm-secret-cipher',
        experienceMode: 'ADVANCED',
        isDarkMode: true,
        clientUpdatedAt: new Date('2026-12-05T12:00:00.000Z'),
      });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'mut-settings-stale',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-05T10:00:00.000Z',
          payload: { experienceMode: 'SIMPLE' },
        },
      ]);

      expect(res.results[0].status).toBe('REJECTED_STALE');
      expect(res.results[0].winner).toEqual({
        id: 'set-1',
        userId: 'user-1',
        experienceMode: 'ADVANCED',
        isDarkMode: true,
        clientUpdatedAt: new Date('2026-12-05T12:00:00.000Z'),
        hasApiKey: true,
      });
      expect(res.results[0].winner.llmApiKey).toBeUndefined();
      expect(mockPrisma.userSettings.upsert).not.toHaveBeenCalled();
    });

    it('rejects invalid experienceMode cleanly as FAILED', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce(null);

      const res = await service.processBatchSync('user-1', [
        {
          id: 'mut-settings-bad-mode',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-05T11:00:00.000Z',
          payload: { experienceMode: 'PRO_MAX' },
        },
      ]);

      expect(res.results[0].status).toBe('FAILED');
      expect(res.results[0].error).toContain('experienceMode');
      expect(mockPrisma.userSettings.upsert).not.toHaveBeenCalled();
    });

    it('rejects payload containing only disallowed fields cleanly as FAILED', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce(null);

      const res = await service.processBatchSync('user-1', [
        {
          id: 'mut-settings-disallowed',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-05T11:00:00.000Z',
          payload: { llmApiKey: 'hack', aiDailyRequestLimit: 999 },
        },
      ]);

      expect(res.results[0].status).toBe('FAILED');
      expect(mockPrisma.userSettings.upsert).not.toHaveBeenCalled();
    });

    it('rejects non-numeric coercion values ("", false, null, []) on burnedCalorieRecoveryPct while allowing 0', async () => {
      const invalidValues: unknown[] = ['', '   ', false, null, []];

      for (let i = 0; i < invalidValues.length; i++) {
        mockPrisma.userSettings.findUnique.mockResolvedValueOnce(null);
        const res = await service.processBatchSync('user-1', [
          {
            id: `mut-settings-bad-num-${i}`,
            type: MutationType.UPDATE_SETTINGS,
            timestamp: '2026-12-05T11:00:00.000Z',
            payload: { burnedCalorieRecoveryPct: invalidValues[i] },
          },
        ]);
        expect(res.results[0].status).toBe('FAILED');
        expect(res.results[0].error).toContain('burnedCalorieRecoveryPct');
      }
      expect(mockPrisma.userSettings.upsert).not.toHaveBeenCalled();

      mockPrisma.userSettings.findUnique.mockResolvedValueOnce(null);
      mockPrisma.userSettings.upsert.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        burnedCalorieRecoveryPct: 0,
      });

      const validZero = await service.processBatchSync('user-1', [
        {
          id: 'mut-settings-valid-zero',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-05T11:00:00.000Z',
          payload: { burnedCalorieRecoveryPct: 0 },
        },
      ]);
      expect(validZero.results[0].status).toBe('SYNCED');
      expect(mockPrisma.userSettings.upsert).toHaveBeenCalledTimes(1);
    });
  });

  describe('UPDATE_PROFILE (LWW & biological bounds)', () => {
    it('updates heightCm, birthDate, sex, and lifestyleMultiplier when mutation is newer than user.updatedAt', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        email: 'u1@harukaizen.dev',
        heightCm: 175,
        birthDate: new Date('1995-01-01'),
        sex: 'M',
        lifestyleMultiplier: 1.2,
        updatedAt: new Date('2026-12-05T10:00:00.000Z'),
        deletedAt: null,
      });
      mockPrisma.user.update.mockResolvedValueOnce({
        id: 'user-1',
        email: 'u1@harukaizen.dev',
        heightCm: 180,
        birthDate: new Date('1994-06-15'),
        sex: 'M',
        lifestyleMultiplier: 1.55,
        updatedAt: new Date('2026-12-05T11:00:00.000Z'),
      });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'mut-profile-1',
          type: MutationType.UPDATE_PROFILE,
          timestamp: '2026-12-05T11:00:00.000Z',
          payload: {
            heightCm: 180,
            birthDate: '1994-06-15',
            sex: 'M',
            lifestyleMultiplier: 1.55,
          },
        },
      ]);

      expect(res.results[0]).toEqual({
        id: 'mut-profile-1',
        status: 'SYNCED',
        serverId: 'user-1',
      });
      expect(mockPrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: {
            heightCm: 180,
            birthDate: new Date('1994-06-15'),
            sex: 'M',
            lifestyleMultiplier: 1.55,
          },
        }),
      );
    });

    it('returns REJECTED_STALE with sanitized winner when mutation is older than user.updatedAt', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        email: 'u1@harukaizen.dev',
        heightCm: 178,
        birthDate: new Date('1992-01-01'),
        sex: 'F',
        lifestyleMultiplier: 1.375,
        updatedAt: new Date('2026-12-05T12:00:00.000Z'),
        deletedAt: null,
      });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'mut-profile-stale',
          type: MutationType.UPDATE_PROFILE,
          timestamp: '2026-12-05T10:00:00.000Z',
          payload: { heightCm: 165 },
        },
      ]);

      expect(res.results[0].status).toBe('REJECTED_STALE');
      expect(res.results[0].winner).toEqual({
        id: 'user-1',
        email: 'u1@harukaizen.dev',
        heightCm: 178,
        birthDate: new Date('1992-01-01'),
        sex: 'F',
        lifestyleMultiplier: 1.375,
        updatedAt: new Date('2026-12-05T12:00:00.000Z'),
      });
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects out-of-bounds heightCm, lifestyleMultiplier, invalid sex, future birthDate, and unrealistic age', async () => {
      const invalidPayloads = [
        { heightCm: 10 },
        { heightCm: 350 },
        { lifestyleMultiplier: 0.5 },
        { lifestyleMultiplier: 3.2 },
        { sex: 'OTHER' },
        { birthDate: '2099-01-01' },
        { birthDate: '1850-01-01' },
        { birthDate: new Date().toISOString() },
        {},
      ];

      for (let i = 0; i < invalidPayloads.length; i++) {
        mockPrisma.user.findUnique.mockResolvedValueOnce({
          id: 'user-1',
          email: 'u1@harukaizen.dev',
          updatedAt: new Date('2020-01-01T00:00:00.000Z'),
          deletedAt: null,
        });

        const res = await service.processBatchSync('user-1', [
          {
            id: `mut-profile-bad-${i}`,
            type: MutationType.UPDATE_PROFILE,
            timestamp: '2026-12-05T11:00:00.000Z',
            payload: invalidPayloads[i],
          },
        ]);

        expect(res.results[0].status).toBe('FAILED');
      }
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('CREATE_WORKOUT_PLAN & UPDATE_WORKOUT_PLAN', () => {
    it('creates workout plan idempotently by clientSideId, verifies exercise visibility, and enforces single-active invariant', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce(null);
      mockPrisma.exercise.findFirst.mockResolvedValueOnce({
        id: 'ex-bench',
        createdByUserId: null,
      });
      mockPrisma.workoutPlan.create.mockResolvedValueOnce({
        id: 'plan-srv-1',
        clientSideId: 'plan-cs-1',
      });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'plan-cs-1',
          type: MutationType.CREATE_WORKOUT_PLAN,
          timestamp: '2026-12-06T10:00:00.000Z',
          payload: {
            name: 'Push Pull Legs',
            isActive: true,
            workoutDays: [
              {
                name: 'Push A',
                orderIndex: 1,
                exercises: [
                  {
                    exerciseId: 'ex-bench',
                    orderIndex: 1,
                    sets: 4,
                    repsTarget: '6-8',
                    weightTargetKg: 80,
                    restSeconds: 120,
                  },
                ],
              },
            ],
          },
        },
      ]);

      expect(res.results[0]).toEqual({
        id: 'plan-cs-1',
        status: 'SYNCED',
        serverId: 'plan-srv-1',
      });
      expect(mockPrisma.workoutPlan.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', isActive: true },
        data: { isActive: false },
      });
      expect(mockPrisma.workoutPlan.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          clientSideId: 'plan-cs-1',
          name: 'Push Pull Legs',
          isActive: true,
        }),
      });

      // Duplicate retry returns ALREADY_SYNCED
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-srv-1',
        clientSideId: 'plan-cs-1',
        userId: 'user-1',
      });
      const dupRes = await service.processBatchSync('user-1', [
        {
          id: 'plan-cs-1',
          type: MutationType.CREATE_WORKOUT_PLAN,
          timestamp: '2026-12-06T10:01:00.000Z',
          payload: { name: 'Push Pull Legs' },
        },
      ]);
      expect(dupRes.results[0]).toEqual({
        id: 'plan-cs-1',
        status: 'ALREADY_SYNCED',
        serverId: 'plan-srv-1',
      });
    });

    it('rejects foreign/unvisible exerciseId in CREATE_WORKOUT_PLAN without deactivating existing plans', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce(null);
      mockPrisma.exercise.findFirst.mockResolvedValueOnce(null);

      const res = await service.processBatchSync('user-1', [
        {
          id: 'plan-cs-forbidden-ex',
          type: MutationType.CREATE_WORKOUT_PLAN,
          timestamp: '2026-12-06T10:00:00.000Z',
          payload: {
            name: 'Hijack Plan',
            isActive: true,
            workoutDays: [
              {
                name: 'Day 1',
                exercises: [{ exerciseId: 'foreign-private-ex', sets: 3, repsTarget: '10', restSeconds: 60 }],
              },
            ],
          },
        },
      ]);

      expect(res.results[0].status).toBe('FAILED');
      expect(mockPrisma.workoutPlan.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.workoutPlan.create).not.toHaveBeenCalled();
    });

    it('verifies ownership on UPDATE_WORKOUT_PLAN, rejects foreign owner, and replaces workoutDays', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-foreign',
        userId: 'user-2',
        deletedAt: null,
      });

      const forbiddenRes = await service.processBatchSync('user-1', [
        {
          id: 'mut-upd-foreign',
          type: MutationType.UPDATE_WORKOUT_PLAN,
          timestamp: '2026-12-06T10:00:00.000Z',
          payload: { planId: 'plan-foreign', name: 'Stolen' },
        },
      ]);
      expect(forbiddenRes.results[0].status).toBe('FAILED');
      expect(mockPrisma.workoutPlan.update).not.toHaveBeenCalled();

      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-own',
        userId: 'user-1',
        deletedAt: null,
      });
      mockPrisma.exercise.findFirst.mockResolvedValueOnce({
        id: 'ex-squat',
        createdByUserId: 'user-1',
      });
      mockPrisma.workoutPlan.update.mockResolvedValueOnce({
        id: 'plan-own',
        name: 'Updated Legs',
      });

      const okRes = await service.processBatchSync('user-1', [
        {
          id: 'mut-upd-own',
          type: MutationType.UPDATE_WORKOUT_PLAN,
          timestamp: '2026-12-06T10:05:00.000Z',
          payload: {
            planId: 'plan-own',
            name: 'Updated Legs',
            isActive: true,
            workoutDays: [
              {
                name: 'Legs',
                orderIndex: 1,
                exercises: [{ exerciseId: 'ex-squat', sets: 5, repsTarget: '5', restSeconds: 180 }],
              },
            ],
          },
        },
      ]);

      expect(okRes.results[0]).toEqual({
        id: 'mut-upd-own',
        status: 'SYNCED',
        serverId: 'plan-own',
      });
      expect(mockPrisma.workoutPlan.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', isActive: true, id: { not: 'plan-own' } },
        data: { isActive: false },
      });
      expect(mockPrisma.workoutDay.deleteMany).toHaveBeenCalledWith({
        where: { workoutPlanId: 'plan-own' },
      });
      expect(mockPrisma.workoutPlan.update).toHaveBeenCalled();
    });
  });

  describe('DELETE_RECORD (user-scoped soft-delete)', () => {
    it('soft-deletes supported entity types by entityId or clientSideId scoped to userId', async () => {
      mockPrisma.measurement.findUnique.mockResolvedValueOnce({
        id: 'm-srv-1',
        userId: 'user-1',
        deletedAt: null,
      });
      mockPrisma.measurement.update.mockResolvedValueOnce({ id: 'm-srv-1' });

      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'wp-srv-1',
        userId: 'user-1',
        deletedAt: null,
      });
      mockPrisma.workoutPlan.update.mockResolvedValueOnce({ id: 'wp-srv-1' });

      mockPrisma.mealSlot.findUnique.mockResolvedValueOnce({
        id: 'slot-srv-1',
        userId: 'user-1',
        deletedAt: null,
      });
      mockPrisma.mealSlot.update.mockResolvedValueOnce({ id: 'slot-srv-1' });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'del-m-1',
          type: MutationType.DELETE_RECORD,
          timestamp: '2026-12-06T11:00:00.000Z',
          payload: { entityType: 'MEASUREMENT', entityId: 'm-srv-1' },
        },
        {
          id: 'del-wp-1',
          type: MutationType.DELETE_RECORD,
          timestamp: '2026-12-06T11:01:00.000Z',
          payload: { entityType: 'WORKOUT_PLAN', clientSideId: 'wp-cs-1' },
        },
        {
          id: 'del-slot-1',
          type: MutationType.DELETE_RECORD,
          timestamp: '2026-12-06T11:02:00.000Z',
          payload: { entityType: 'MEAL_SLOT', clientSideId: 'slot-cs-1' },
        },
      ]);

      expect(res.results.map((r) => r.status)).toEqual(['SYNCED', 'SYNCED', 'SYNCED']);
      expect(mockPrisma.measurement.update).toHaveBeenCalledWith({
        where: { id: 'm-srv-1' },
        data: { deletedAt: expect.any(Date) },
      });
      expect(mockPrisma.workoutPlan.findUnique).toHaveBeenCalledWith({
        where: { userId_clientSideId: { userId: 'user-1', clientSideId: 'wp-cs-1' } },
      });
      expect(mockPrisma.workoutPlan.update).toHaveBeenCalledWith({
        where: { id: 'wp-srv-1' },
        data: { deletedAt: expect.any(Date), isActive: false },
      });
      expect(mockPrisma.mealSlot.update).toHaveBeenCalledWith({
        where: { id: 'slot-srv-1' },
        data: { deletedAt: expect.any(Date), isActive: false },
      });
    });

    it('rejects deleting another user record or global FoodItem and rejects invalid entityType', async () => {
      mockPrisma.foodItem.findUnique.mockResolvedValueOnce({
        id: 'global-food-1',
        userId: null,
        deletedAt: null,
      });
      mockPrisma.recipe.findUnique.mockResolvedValueOnce({
        id: 'foreign-recipe-1',
        userId: 'user-2',
        deletedAt: null,
      });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'del-global-food',
          type: MutationType.DELETE_RECORD,
          timestamp: '2026-12-06T11:00:00.000Z',
          payload: { entityType: 'FOOD_ITEM', entityId: 'global-food-1' },
        },
        {
          id: 'del-foreign-recipe',
          type: MutationType.DELETE_RECORD,
          timestamp: '2026-12-06T11:01:00.000Z',
          payload: { entityType: 'RECIPE', entityId: 'foreign-recipe-1' },
        },
        {
          id: 'del-bad-entity',
          type: MutationType.DELETE_RECORD,
          timestamp: '2026-12-06T11:02:00.000Z',
          payload: { entityType: 'USER', entityId: 'user-2' },
        },
      ]);

      expect(res.results.every((r) => r.status === 'FAILED')).toBe(true);
      expect(mockPrisma.foodItem.update).not.toHaveBeenCalled();
      expect(mockPrisma.recipe.update).not.toHaveBeenCalled();
    });
  });

  describe('pullChanges userProfile, progressMedia & measurement fallback', () => {
    it('returns sanitized userProfile, progressMedia metadata without filePath, and latest measurement fallback', async () => {
      const userUpdatedAt = new Date('2026-12-06T09:00:00.000Z');
      const mediaCreatedAt = new Date('2026-12-06T08:00:00.000Z');

      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        email: 'u1@harukaizen.dev',
        heightCm: 179,
        birthDate: new Date('1994-02-02'),
        sex: 'M',
        lifestyleMultiplier: 1.55,
        updatedAt: userUpdatedAt,
        deletedAt: null,
      });
      mockPrisma.measurement.findMany.mockResolvedValueOnce([]);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({
        id: 'old-m-1',
        weightKg: 76.2,
        recordedAt: new Date('2025-01-10'),
      });
      mockPrisma.progressMedia.findMany.mockResolvedValueOnce([
        {
          id: 'pm-1',
          userId: 'user-1',
          clientSideId: 'cs-pm-1',
          mediaUrl: 'uuid-1.png',
          mediaType: 'image',
          category: 'FRONT',
          filePath: '/secret/server/path/uuid-1.png',
          createdAt: mediaCreatedAt,
          deletedAt: null,
        },
      ]);

      const res = await service.pullChanges('user-1');
      expect(res.changes.userProfile).toEqual({
        id: 'user-1',
        email: 'u1@harukaizen.dev',
        heightCm: 179,
        birthDate: new Date('1994-02-02'),
        sex: 'M',
        lifestyleMultiplier: 1.55,
        updatedAt: userUpdatedAt,
      });
      expect(res.changes.measurements).toEqual([
        { id: 'old-m-1', weightKg: 76.2, recordedAt: new Date('2025-01-10') },
      ]);
      expect(res.changes.progressMedia).toEqual([
        {
          id: 'pm-1',
          userId: 'user-1',
          clientSideId: 'cs-pm-1',
          mediaUrl: 'uuid-1.png',
          mediaType: 'image',
          mimeType: 'image/png',
          category: 'FRONT',
          recordedAt: mediaCreatedAt,
          createdAt: mediaCreatedAt,
          deletedAt: null,
        },
      ]);
      expect((res.changes.progressMedia[0] as any).filePath).toBeUndefined();
    });

    it('omits userProfile on delta pull when user.updatedAt <= sinceDate and includes it when newer', async () => {
      const since = '2026-12-06T10:00:00.000Z';

      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        email: 'u1@harukaizen.dev',
        heightCm: 179,
        birthDate: null,
        sex: 'M',
        lifestyleMultiplier: 1.2,
        updatedAt: new Date('2026-12-06T09:00:00.000Z'),
        deletedAt: null,
      });
      const olderRes = await service.pullChanges('user-1', since);
      expect(olderRes.changes.userProfile).toBeNull();

      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        email: 'u1@harukaizen.dev',
        heightCm: 181,
        birthDate: null,
        sex: 'M',
        lifestyleMultiplier: 1.4,
        updatedAt: new Date('2026-12-06T10:05:00.000Z'),
        deletedAt: null,
      });
      const newerRes = await service.pullChanges('user-1', since);
      expect(newerRes.changes.userProfile?.heightCm).toBe(181);
    });
  });

  describe('Sprint 4 Sync (TOGGLE_FAVORITE_FOOD, CREATE_ADAPTIVE_CHECKIN, targetModeSettings)', () => {
    it('merges partial targetModeSettings in UPDATE_SETTINGS and returns normalized targetModeSettings, favoriteFoods, and adaptiveCheckIns in pullChanges', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        clientUpdatedAt: new Date('2026-12-10T10:00:00.000Z'),
        targetModeSettings: {
          dayTypeCyclingEnabled: false,
          activeAdaptiveTdeeKcal: 2620,
        },
      });
      mockPrisma.userSettings.upsert.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
      });

      const pushRes = await service.processBatchSync('user-1', [
        {
          id: 'mut-tms-1',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-10T11:00:00.000Z',
          payload: {
            targetModeSettings: {
              dayTypeCyclingEnabled: true,
              workoutDayCalorieDeltaPct: 12,
              scheduledWorkoutDays: [1, 4],
            },
          },
        },
      ]);

      expect(pushRes.results[0].status).toBe('SYNCED');
      const upsertCall = mockPrisma.userSettings.upsert.mock.calls[0][0];
      expect(upsertCall.update.targetModeSettings).toEqual({
        dayTypeCyclingEnabled: true,
        workoutDayCalorieDeltaPct: 12,
        restDayCalorieDeltaPct: -10,
        carbsModulationPriority: true,
        scheduledWorkoutDays: [1, 4],
        autoDetectFromWorkoutLogs: true,
        activeAdaptiveTdeeKcal: 2620,
      });

      mockPrisma.userFavoriteFood.findMany.mockResolvedValueOnce([
        { id: 'fav-1', foodItemId: 'food-1', pinnedOrder: 0 },
      ]);
      mockPrisma.adaptiveTdeeCheckIn.findMany.mockResolvedValueOnce([
        { id: 'chk-1', estimatedTdeeKcal: 2620, decision: 'ACCEPTED' },
      ]);
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        targetModeSettings: { dayTypeCyclingEnabled: true, activeAdaptiveTdeeKcal: 2620 },
      });

      const pullRes = await service.pullChanges('user-1');
      expect(pullRes.changes.favoriteFoods).toHaveLength(1);
      expect(pullRes.changes.adaptiveCheckIns).toHaveLength(1);
      expect(pullRes.changes.settings?.targetModeSettings).toEqual({
        dayTypeCyclingEnabled: true,
        workoutDayCalorieDeltaPct: 10,
        restDayCalorieDeltaPct: -10,
        carbsModulationPriority: true,
        scheduledWorkoutDays: [],
        autoDetectFromWorkoutLogs: true,
        activeAdaptiveTdeeKcal: 2620,
      });
    });

    it('handles TOGGLE_FAVORITE_FOOD add, soft-delete, food ownership, idempotency, and LWW', async () => {
      // 1. Add favorite
      mockPrisma.userFavoriteFood.findUnique
        .mockResolvedValueOnce(null) // by clientSideId
        .mockResolvedValueOnce(null); // by foodItemId
      mockPrisma.foodItem.findFirst.mockResolvedValueOnce({
        id: 'food-1',
        userId: null,
        deletedAt: null,
      });
      mockPrisma.userFavoriteFood.upsert.mockResolvedValueOnce({
        id: 'fav-srv-1',
        foodItemId: 'food-1',
      });

      const addRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-fav-add',
          type: MutationType.TOGGLE_FAVORITE_FOOD,
          timestamp: '2026-12-12T10:00:00.000Z',
          payload: {
            foodItemId: 'food-1',
            isFavorite: true,
            defaultQuantityG: 120,
            defaultMealType: 'BREAKFAST',
            pinnedOrder: 2,
          },
        },
      ]);
      expect(addRes.results[0]).toEqual({
        id: 'cs-fav-add',
        status: 'SYNCED',
        serverId: 'fav-srv-1',
      });

      // 2. Stale unfavorite rejected via LWW
      mockPrisma.userFavoriteFood.findUnique
        .mockResolvedValueOnce(null) // by clientSideId
        .mockResolvedValueOnce({
          id: 'fav-srv-1',
          clientUpdatedAt: new Date('2026-12-12T10:00:00.000Z'),
          deletedAt: null,
        });
      mockPrisma.foodItem.findFirst.mockResolvedValueOnce({
        id: 'food-1',
        userId: null,
        deletedAt: null,
      });

      const staleRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-fav-stale',
          type: MutationType.TOGGLE_FAVORITE_FOOD,
          timestamp: '2026-12-12T09:00:00.000Z',
          payload: { foodItemId: 'food-1', isFavorite: false },
        },
      ]);
      expect(staleRes.results[0].status).toBe('REJECTED_STALE');

      // 3. Unauthorized foreign food fails cleanly
      mockPrisma.userFavoriteFood.findUnique.mockResolvedValueOnce(null);
      mockPrisma.foodItem.findFirst.mockResolvedValueOnce(null);

      const foreignRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-fav-foreign',
          type: MutationType.TOGGLE_FAVORITE_FOOD,
          timestamp: '2026-12-12T11:00:00.000Z',
          payload: { foodItemId: 'food-other-user', isFavorite: true },
        },
      ]);
      expect(foreignRes.results[0].status).toBe('FAILED');
    });

    it('processes CREATE_ADAPTIVE_CHECKIN after measurements/logs, activates adaptive TDEE on ACCEPT, and rejects unsafe ACCEPT', async () => {
      const daysAgoDate = (days: number) => {
        const now = new Date();
        return new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days, 12, 0, 0),
        );
      };

      mockPrisma.adaptiveTdeeCheckIn.findUnique.mockResolvedValueOnce(null);
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        heightCm: 180,
        sex: 'M',
        birthDate: new Date('1994-05-10'),
        lifestyleMultiplier: 1.5,
        userSettings: {
          targetMode: 'AUTO',
          goalType: 'CUT',
          deficitPct: 15,
          targetModeSettings: { dayTypeCyclingEnabled: true },
        },
      });
      mockPrisma.measurement.findMany.mockResolvedValueOnce(
        Array.from({ length: 10 }, (_, idx) => ({
          recordedAt: daysAgoDate(12 - idx),
          weightKg: 80.0 - idx * 0.1,
        })),
      );
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce(
        Array.from({ length: 10 }, (_, idx) => ({
          loggedAt: daysAgoDate(12 - idx),
          caloriesConsumed: 2400,
        })),
      );
      mockPrisma.adaptiveTdeeCheckIn.create.mockResolvedValueOnce({
        id: 'chk-srv-1',
      });
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        targetModeSettings: { dayTypeCyclingEnabled: true },
      });
      mockPrisma.userSettings.upsert.mockResolvedValueOnce({ id: 'set-1' });

      const acceptRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-chk-accept',
          type: MutationType.CREATE_ADAPTIVE_CHECKIN,
          timestamp: '2026-12-14T02:00:00.000Z',
          payload: { windowDays: 14, decision: 'ACCEPT' },
        },
      ]);

      expect(acceptRes.results[0]).toEqual({
        id: 'cs-chk-accept',
        status: 'SYNCED',
        serverId: 'chk-srv-1',
      });
      const settingsUpsert = mockPrisma.userSettings.upsert.mock.calls[0][0];
      expect(settingsUpsert.update.targetModeSettings.dayTypeCyclingEnabled).toBe(true);
      expect(settingsUpsert.update.targetModeSettings.activeAdaptiveTdeeKcal).toBeGreaterThan(2000);

      // Idempotent retry
      mockPrisma.adaptiveTdeeCheckIn.findUnique.mockResolvedValueOnce({
        id: 'chk-srv-1',
        clientSideId: 'cs-chk-accept',
        clientUpdatedAt: new Date('2026-12-14T02:00:00.000Z'),
      });
      const retryRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-chk-accept',
          type: MutationType.CREATE_ADAPTIVE_CHECKIN,
          timestamp: '2026-12-14T02:00:00.000Z',
          payload: { windowDays: 14, decision: 'ACCEPT' },
        },
      ]);
      expect(retryRes.results[0].status).toBe('ALREADY_SYNCED');

      // Insufficient data rejects ACCEPT as FAILED
      mockPrisma.adaptiveTdeeCheckIn.findUnique.mockResolvedValueOnce(null);
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        heightCm: 180,
        sex: 'M',
        birthDate: new Date('1994-05-10'),
        lifestyleMultiplier: 1.5,
        userSettings: null,
      });
      mockPrisma.measurement.findMany.mockResolvedValueOnce([]);
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([]);

      const blockedRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-chk-blocked',
          type: MutationType.CREATE_ADAPTIVE_CHECKIN,
          timestamp: '2026-12-14T02:05:00.000Z',
          payload: { windowDays: 14, decision: 'ACCEPT' },
        },
      ]);
      expect(blockedRes.results[0].status).toBe('FAILED');
    });
  });

  describe('Sprint 5 Sync (CREATE_HYDRATION_LOG, HYDRATION_LOG delete, dailyWaterTargetMl, micronutrients, pullChanges.hydrationLogs)', () => {
    it('upserts CREATE_HYDRATION_LOG idempotently on userId_clientSideId, resets deletedAt, and enforces LWW', async () => {
      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce(null);
      mockPrisma.hydrationLog.upsert.mockResolvedValueOnce({
        id: 'hyd-srv-1',
        clientSideId: 'cs-hyd-1',
        amountMl: 500,
      });

      const createRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-hyd-1',
          type: MutationType.CREATE_HYDRATION_LOG,
          timestamp: '2026-12-14T09:00:00.000Z',
          payload: {
            amountMl: 500,
            loggedAt: '2026-12-14T08:55:00.000Z',
            notes: '  Mattina  ',
          },
        },
      ]);

      expect(createRes.results[0]).toEqual({
        id: 'cs-hyd-1',
        status: 'SYNCED',
        serverId: 'hyd-srv-1',
      });
      expect(mockPrisma.hydrationLog.upsert).toHaveBeenCalledWith({
        where: { userId_clientSideId: { userId: 'user-1', clientSideId: 'cs-hyd-1' } },
        create: {
          userId: 'user-1',
          clientSideId: 'cs-hyd-1',
          amountMl: 500,
          loggedAt: new Date('2026-12-14T08:55:00.000Z'),
          notes: 'Mattina',
          clientUpdatedAt: new Date('2026-12-14T09:00:00.000Z'),
        },
        update: {
          amountMl: 500,
          loggedAt: new Date('2026-12-14T08:55:00.000Z'),
          notes: 'Mattina',
          deletedAt: null,
          clientUpdatedAt: new Date('2026-12-14T09:00:00.000Z'),
        },
      });

      // Stale timestamp rejected via LWW
      const winner = {
        id: 'hyd-srv-1',
        userId: 'user-1',
        clientSideId: 'cs-hyd-1',
        amountMl: 500,
        clientUpdatedAt: new Date('2026-12-14T10:00:00.000Z'),
      };
      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce(winner);

      const staleRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-hyd-1',
          type: MutationType.CREATE_HYDRATION_LOG,
          timestamp: '2026-12-14T09:30:00.000Z',
          payload: {
            amountMl: 250,
            loggedAt: '2026-12-14T08:55:00.000Z',
          },
        },
      ]);

      expect(staleRes.results[0]).toEqual({
        id: 'cs-hyd-1',
        status: 'REJECTED_STALE',
        winner,
      });
      expect(mockPrisma.hydrationLog.upsert).toHaveBeenCalledTimes(1);
    });

    it('rejects invalid CREATE_HYDRATION_LOG payloads cleanly as FAILED', async () => {
      const invalidPayloads: Record<string, any>[] = [
        { amountMl: 5, loggedAt: '2026-12-14T10:00:00.000Z' },
        { amountMl: 3001, loggedAt: '2026-12-14T10:00:00.000Z' },
        { loggedAt: '2026-12-14T10:00:00.000Z' },
        { amountMl: 300, loggedAt: 'not-an-iso-date' },
        { amountMl: 300 },
        { amountMl: 300, loggedAt: '2026-12-14T10:00:00.000Z', notes: 'x'.repeat(201) },
        { amountMl: 300, loggedAt: '2026-12-14T10:00:00.000Z', notes: 123 },
      ];

      for (let i = 0; i < invalidPayloads.length; i++) {
        const res = await service.processBatchSync('user-1', [
          {
            id: `cs-hyd-bad-${i}`,
            type: MutationType.CREATE_HYDRATION_LOG,
            timestamp: '2026-12-14T10:00:00.000Z',
            payload: invalidPayloads[i],
          },
        ]);
        expect(res.results[0].status).toBe('FAILED');
      }
      expect(mockPrisma.hydrationLog.upsert).not.toHaveBeenCalled();
    });

    it('supports HYDRATION_LOG inside DELETE_RECORD with ownership check and soft-delete', async () => {
      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce({
        id: 'hyd-own-1',
        userId: 'user-1',
        deletedAt: null,
      });
      mockPrisma.hydrationLog.update.mockResolvedValueOnce({ id: 'hyd-own-1' });

      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce({
        id: 'hyd-foreign-1',
        userId: 'user-2',
        deletedAt: null,
      });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'del-hyd-own',
          type: MutationType.DELETE_RECORD,
          timestamp: '2026-12-14T11:00:00.000Z',
          payload: { entityType: 'HYDRATION_LOG', entityId: 'hyd-own-1' },
        },
        {
          id: 'del-hyd-foreign',
          type: MutationType.DELETE_RECORD,
          timestamp: '2026-12-14T11:01:00.000Z',
          payload: { entityType: 'HYDRATION_LOG', entityId: 'hyd-foreign-1' },
        },
      ]);

      expect(res.results[0]).toEqual({
        id: 'del-hyd-own',
        status: 'SYNCED',
        serverId: 'hyd-own-1',
      });
      expect(mockPrisma.hydrationLog.update).toHaveBeenCalledWith({
        where: { id: 'hyd-own-1' },
        data: { deletedAt: expect.any(Date) },
      });
      expect(res.results[1].status).toBe('FAILED');
    });

    it('validates & persists dailyWaterTargetMl in UPDATE_SETTINGS and includes it in pullChanges.settings', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        clientUpdatedAt: new Date('2026-12-14T08:00:00.000Z'),
      });
      mockPrisma.userSettings.upsert.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        dailyWaterTargetMl: 3200,
      });

      const setRes = await service.processBatchSync('user-1', [
        {
          id: 'mut-water-set',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-14T09:00:00.000Z',
          payload: { dailyWaterTargetMl: 3200 },
        },
      ]);
      expect(setRes.results[0].status).toBe('SYNCED');
      expect(mockPrisma.userSettings.upsert.mock.calls[0][0].update.dailyWaterTargetMl).toBe(3200);

      // Reset to null
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        clientUpdatedAt: new Date('2026-12-14T09:00:00.000Z'),
      });
      mockPrisma.userSettings.upsert.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        dailyWaterTargetMl: null,
      });

      const resetRes = await service.processBatchSync('user-1', [
        {
          id: 'mut-water-reset',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-14T10:00:00.000Z',
          payload: { dailyWaterTargetMl: null },
        },
      ]);
      expect(resetRes.results[0].status).toBe('SYNCED');
      expect(mockPrisma.userSettings.upsert.mock.calls[1][0].update.dailyWaterTargetMl).toBeNull();

      // Reject out-of-range and non-integer values
      for (const badVal of [999, 6001, 2500.5, '', false, []]) {
        mockPrisma.userSettings.findUnique.mockResolvedValueOnce(null);
        const badRes = await service.processBatchSync('user-1', [
          {
            id: `mut-water-bad-${String(badVal)}`,
            type: MutationType.UPDATE_SETTINGS,
            timestamp: '2026-12-14T11:00:00.000Z',
            payload: { dailyWaterTargetMl: badVal },
          },
        ]);
        expect(badRes.results[0].status).toBe('FAILED');
      }

      // pullChanges.settings includes dailyWaterTargetMl
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        dailyWaterTargetMl: 3200,
      });
      const pullRes = await service.pullChanges('user-1');
      expect(pullRes.changes.settings?.dailyWaterTargetMl).toBe(3200);
    });

    it('normalizes micronutrients on CREATE_FOOD_ITEM and auto-scales or normalizes micronutrientsConsumed on CREATE_NUTRITION_LOG', async () => {
      mockPrisma.foodItem.findUnique.mockResolvedValueOnce(null);
      mockPrisma.foodItem.create.mockResolvedValueOnce({ id: 'food-srv-micro' });

      const foodRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-food-micro',
          type: MutationType.CREATE_FOOD_ITEM,
          timestamp: '2026-12-14T08:00:00.000Z',
          payload: {
            name: 'Kiwi Oro',
            calories100g: 61,
            protein100g: 1.1,
            carbs100g: 14.7,
            fat100g: 0.5,
            micronutrients: {
              vitaminCMg: 161.336,
              potassiumMg: 315,
              bogusNutrient: 500,
              ironMg: -2,
            },
          },
        },
      ]);

      expect(foodRes.results[0].status).toBe('SYNCED');
      expect(mockPrisma.foodItem.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          micronutrients: {
            vitaminCMg: 161.34,
            potassiumMg: 315,
          },
        }),
      });

      // Auto-scale from FoodItem.micronutrients when entryType === 'FOOD_ITEM' and micronutrientsConsumed === undefined
      mockPrisma.nutritionLog.findUnique.mockResolvedValueOnce(null);
      mockPrisma.foodItem.findFirst.mockResolvedValueOnce({
        id: 'food-srv-micro',
        userId: 'user-1',
        deletedAt: null,
        micronutrients: {
          vitaminCMg: 100,
          potassiumMg: 300,
        },
      });
      mockPrisma.nutritionLog.create.mockResolvedValueOnce({ id: 'nlog-auto-micro' });

      const logAutoRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-log-auto-micro',
          type: MutationType.CREATE_NUTRITION_LOG,
          timestamp: '2026-12-14T09:00:00.000Z',
          payload: {
            foodItemId: 'food-srv-micro',
            entryType: 'FOOD_ITEM',
            quantityG: 150,
            caloriesConsumed: 92,
          },
        },
      ]);

      expect(logAutoRes.results[0].status).toBe('SYNCED');
      expect(mockPrisma.nutritionLog.create).toHaveBeenLastCalledWith({
        data: expect.objectContaining({
          micronutrientsConsumed: {
            vitaminCMg: 150,
            potassiumMg: 450,
          },
        }),
      });

      // Explicit micronutrientsConsumed is normalized instead of auto-scaled
      mockPrisma.nutritionLog.findUnique.mockResolvedValueOnce(null);
      mockPrisma.foodItem.findFirst.mockResolvedValueOnce({
        id: 'food-srv-micro',
        userId: 'user-1',
        deletedAt: null,
        micronutrients: { vitaminCMg: 100 },
      });
      mockPrisma.nutritionLog.create.mockResolvedValueOnce({ id: 'nlog-explicit-micro' });

      const logExplicitRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-log-explicit-micro',
          type: MutationType.CREATE_NUTRITION_LOG,
          timestamp: '2026-12-14T10:00:00.000Z',
          payload: {
            foodItemId: 'food-srv-micro',
            entryType: 'FOOD_ITEM',
            quantityG: 150,
            caloriesConsumed: 92,
            micronutrientsConsumed: {
              ironMg: 4.555,
              invalidField: 123,
            },
          },
        },
      ]);

      expect(logExplicitRes.results[0].status).toBe('SYNCED');
      expect(mockPrisma.nutritionLog.create).toHaveBeenLastCalledWith({
        data: expect.objectContaining({
          micronutrientsConsumed: {
            ironMg: 4.56,
          },
        }),
      });
    });

    it('returns hydrationLogs in pullChanges for initial snapshot and incremental delta (including tombstones) and handles optional hydrationLog mock', async () => {
      mockPrisma.hydrationLog.findMany.mockResolvedValueOnce([
        { id: 'hyd-1', amountMl: 500, deletedAt: null },
      ]);

      const initialPull = await service.pullChanges('user-1');
      expect(initialPull.changes.hydrationLogs).toHaveLength(1);
      expect(mockPrisma.hydrationLog.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', deletedAt: null },
        orderBy: { updatedAt: 'asc' },
      });

      const since = '2026-12-14T08:00:00.000Z';
      const sinceDate = new Date(since);
      const deletedHydration = {
        id: 'hyd-2',
        amountMl: 250,
        deletedAt: new Date('2026-12-14T08:30:00.000Z'),
      };
      mockPrisma.hydrationLog.findMany.mockResolvedValueOnce([deletedHydration]);

      const deltaPull = await service.pullChanges('user-1', since);
      expect(deltaPull.changes.hydrationLogs).toEqual([deletedHydration]);
      expect(mockPrisma.hydrationLog.findMany).toHaveBeenLastCalledWith({
        where: { userId: 'user-1', updatedAt: { gt: sinceDate } },
        orderBy: { updatedAt: 'asc' },
      });

      // Graceful fallback when minimal mock omits prisma.hydrationLog
      const minimalMock = { ...mockPrisma };
      delete minimalMock.hydrationLog;
      const minimalService = new SyncService(minimalMock as unknown as PrismaService);
      const fallbackPull = await minimalService.pullChanges('user-1');
      expect(fallbackPull.changes.hydrationLogs).toEqual([]);
    });
  });

  describe('Sprint 7 Sync (gymPlatePreferences)', () => {
    it('validates, merges, and normalizes gymPlatePreferences in UPDATE_SETTINGS and pullChanges', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        clientUpdatedAt: new Date('2026-12-14T08:00:00.000Z'),
        gymPlatePreferences: {
          barbellWeightKg: 20,
          availablePlatesKg: [25, 20, 15, 10, 5, 2.5, 1.25],
        },
      });
      mockPrisma.userSettings.upsert.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        gymPlatePreferences: {
          barbellWeightKg: 15,
          availablePlatesKg: [20, 10, 5, 2.5],
        },
      });

      const validRes = await service.processBatchSync('user-1', [
        {
          id: 'mut-plate-prefs-1',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-14T10:00:00.000Z',
          payload: {
            gymPlatePreferences: {
              barbellWeightKg: 15,
              availablePlatesKg: [2.5, 20, 5, 10],
            },
          },
        },
      ]);

      expect(validRes.results[0].status).toBe('SYNCED');
      expect(mockPrisma.userSettings.upsert.mock.calls[0][0].update.gymPlatePreferences).toEqual({
        barbellWeightKg: 15,
        availablePlatesKg: [20, 10, 5, 2.5],
      });

      // Invalid barbellWeightKg fails cleanly as FAILED
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce(null);
      const invalidRes = await service.processBatchSync('user-1', [
        {
          id: 'mut-plate-prefs-bad',
          type: MutationType.UPDATE_SETTINGS,
          timestamp: '2026-12-14T10:05:00.000Z',
          payload: {
            gymPlatePreferences: { barbellWeightKg: 999 },
          },
        },
      ]);
      expect(invalidRes.results[0].status).toBe('FAILED');
      expect(invalidRes.results[0].error).toContain('barbellWeightKg');

      // pullChanges normalizes null gymPlatePreferences to standard 20kg defaults
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        gymPlatePreferences: null,
      });
      const pullRes = await service.pullChanges('user-1');
      expect(pullRes.changes.settings?.gymPlatePreferences).toEqual({
        barbellWeightKg: 20,
        availablePlatesKg: [25, 20, 15, 10, 5, 2.5, 1.25],
      });
    });
  });

  describe('Sprint 8 Sync (CREATE_WORKOUT_LOG parity/blocks, CREATE_WORKOUT_PLAN blocks/muscles, UPSERT_MUSCLE_THRESHOLD, pullChanges)', () => {
    it('CREATE_WORKOUT_LOG preserves exerciseId, exerciseNameSnapshot, orderIndex, notes, isExtraExercise, and normalizes SUPERSET/CIRCUIT & <2 dissolution', async () => {
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(null);
      mockPrisma.exercise.findFirst
        // 1st ex in payload array (orderIndex 2): unknown local exerciseId -> falls back to exact name lookup
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'seed-rematore-con-bilanciere-a-45' })
        // 2nd ex in payload array (orderIndex 1): valid exerciseId found directly
        .mockResolvedValueOnce({ id: 'seed-panca-piana-con-bilanciere' })
        // 3rd ex in payload array (orderIndex 3): no exerciseId, unknown name -> null (never crashes FK)
        .mockResolvedValueOnce(null);

      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 80 });
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.create.mockResolvedValueOnce({ id: 'wlog-srv-s8' });
      mockPrisma.workoutLogExercise.create
        .mockResolvedValueOnce({ id: 'lex-1' })
        .mockResolvedValueOnce({ id: 'lex-2' })
        .mockResolvedValueOnce({ id: 'lex-3' });
      mockPrisma.workoutLogSet.create.mockResolvedValue({ id: 'lset-any' });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'cs-wlog-s8',
          type: MutationType.CREATE_WORKOUT_LOG,
          timestamp: '2026-12-25T10:00:00.000Z',
          payload: {
            dayNameSnapshot: 'Upper Push/Pull',
            exercises: [
              {
                exerciseId: 'local-only-row-id',
                exerciseNameSnapshot: 'Rematore con Bilanciere a 45°',
                orderIndex: 2,
                notes: 'Controlla negativa',
                isExtraExercise: false,
                isSkipped: false,
                blockId: 'blk-superset-a',
                blockType: 'SUPERSET',
                blockPosition: 2,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 15,
                sets: [{ orderIndex: 1, setType: 'WORKING', repsCompleted: 10, weightKg: 70 }],
              },
              {
                exerciseId: 'seed-panca-piana-con-bilanciere',
                exerciseNameSnapshot: 'Panca Piana con Bilanciere',
                orderIndex: 1,
                notes: 'Fermo al petto',
                isExtraExercise: false,
                isSkipped: false,
                blockId: 'blk-superset-a',
                blockType: 'CIRCUIT', // normalized to SUPERSET because 2 exercises share blk-superset-a
                blockPosition: 1,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 15,
                sets: [{ orderIndex: 1, setType: 'WORKING', repsCompleted: 8, weightKg: 90 }],
              },
              {
                exerciseNameSnapshot: 'Esercizio Custom Solo Locale',
                orderIndex: 3,
                isExtraExercise: true,
                isSkipped: true,
                blockId: 'blk-orphan-single',
                blockType: 'SUPERSET', // only 1 exercise -> dissolved to STRAIGHT
                blockPosition: 1,
                roundRestSeconds: 90,
                sets: [{ orderIndex: 1, setType: 'WORKING', repsCompleted: 12, weightKg: 20 }],
              },
            ],
          },
        },
      ]);

      expect(res.results[0]).toEqual({
        id: 'cs-wlog-s8',
        status: 'SYNCED',
        serverId: 'wlog-srv-s8',
      });

      expect(mockPrisma.workoutLogExercise.create).toHaveBeenCalledTimes(3);
      // Sorted by orderIndex ascending: 1 -> 2 -> 3
      expect(mockPrisma.workoutLogExercise.create).toHaveBeenNthCalledWith(1, {
        data: {
          workoutLogId: 'wlog-srv-s8',
          exerciseId: 'seed-panca-piana-con-bilanciere',
          exerciseNameSnapshot: 'Panca Piana con Bilanciere',
          orderIndex: 1,
          blockId: 'blk-superset-a',
          blockType: 'SUPERSET',
          blockPosition: 1,
          roundRestSeconds: 120,
          intraBlockRestSeconds: 15,
          notes: 'Fermo al petto',
          isExtraExercise: false,
          isSkipped: false,
        },
      });
      expect(mockPrisma.workoutLogExercise.create).toHaveBeenNthCalledWith(2, {
        data: {
          workoutLogId: 'wlog-srv-s8',
          exerciseId: 'seed-rematore-con-bilanciere-a-45',
          exerciseNameSnapshot: 'Rematore con Bilanciere a 45°',
          orderIndex: 2,
          blockId: 'blk-superset-a',
          blockType: 'SUPERSET',
          blockPosition: 2,
          roundRestSeconds: 120,
          intraBlockRestSeconds: 15,
          notes: 'Controlla negativa',
          isExtraExercise: false,
          isSkipped: false,
        },
      });
      expect(mockPrisma.workoutLogExercise.create).toHaveBeenNthCalledWith(3, {
        data: {
          workoutLogId: 'wlog-srv-s8',
          exerciseId: null,
          exerciseNameSnapshot: 'Esercizio Custom Solo Locale',
          orderIndex: 3,
          blockId: null,
          blockType: 'STRAIGHT',
          blockPosition: null,
          roundRestSeconds: null,
          intraBlockRestSeconds: null,
          notes: null,
          isExtraExercise: true,
          isSkipped: true,
        },
      });
    });

    it('CREATE_WORKOUT_PLAN preserves normalized block fields, dissolves <2 blocks, and infers muscles on auto-created exercises', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce(null);
      mockPrisma.exercise.findFirst
        .mockResolvedValueOnce({ id: 'ex-bench', createdByUserId: null })
        .mockResolvedValueOnce({ id: 'ex-row', createdByUserId: null })
        .mockResolvedValueOnce(null); // custom exercise auto-created
      mockPrisma.exercise.create.mockResolvedValueOnce({ id: 'ex-custom-tricep' });
      mockPrisma.workoutPlan.create.mockResolvedValueOnce({ id: 'plan-srv-s8' });

      const res = await service.processBatchSync('user-1', [
        {
          id: 'cs-plan-s8',
          type: MutationType.CREATE_WORKOUT_PLAN,
          timestamp: '2026-12-25T10:00:00.000Z',
          payload: {
            name: 'Superset Plan',
            isActive: true,
            workoutDays: [
              {
                name: 'Day A',
                orderIndex: 1,
                exercises: [
                  {
                    exerciseId: 'ex-bench',
                    orderIndex: 1,
                    sets: 3,
                    repsTarget: '8-10',
                    restSeconds: 90,
                    blockId: 'blk-1',
                    blockType: 'SUPERSET',
                    blockPosition: 1,
                    roundRestSeconds: 110,
                    intraBlockRestSeconds: 10,
                  },
                  {
                    exerciseId: 'ex-row',
                    orderIndex: 2,
                    sets: 3,
                    repsTarget: '8-10',
                    restSeconds: 90,
                    blockId: 'blk-1',
                    blockType: 'SUPERSET',
                    blockPosition: 2,
                    roundRestSeconds: 110,
                    intraBlockRestSeconds: 10,
                  },
                  {
                    exerciseName: 'Kickback Tricipiti Unilaterale Custom',
                    category: 'ARMS',
                    orderIndex: 3,
                    sets: 3,
                    repsTarget: '12-15',
                    restSeconds: 60,
                    blockId: 'blk-orphan',
                    blockType: 'SUPERSET',
                    blockPosition: 1,
                    roundRestSeconds: 90,
                  },
                ],
              },
            ],
          },
        },
      ]);

      expect(res.results[0].status).toBe('SYNCED');
      expect(mockPrisma.exercise.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          name: 'Kickback Tricipiti Unilaterale Custom',
          category: 'ARMS',
          primaryMuscleGroup: 'TRICEPS',
          secondaryMuscleGroups: [],
          isUnilateral: true,
        }),
      });

      const planCreateCall = mockPrisma.workoutPlan.create.mock.calls[0][0];
      const createdExercises = planCreateCall.data.workoutDays.create[0].exercises.create;
      expect(createdExercises).toHaveLength(3);
      expect(createdExercises[0]).toEqual(
        expect.objectContaining({
          exerciseId: 'ex-bench',
          blockId: 'blk-1',
          blockType: 'SUPERSET',
          blockPosition: 1,
          roundRestSeconds: 110,
          intraBlockRestSeconds: 10,
        }),
      );
      expect(createdExercises[1]).toEqual(
        expect.objectContaining({
          exerciseId: 'ex-row',
          blockId: 'blk-1',
          blockType: 'SUPERSET',
          blockPosition: 2,
          roundRestSeconds: 110,
          intraBlockRestSeconds: 10,
        }),
      );
      expect(createdExercises[2]).toEqual(
        expect.objectContaining({
          exerciseId: 'ex-custom-tricep',
          blockId: null,
          blockType: 'STRAIGHT',
          blockPosition: null,
          roundRestSeconds: null,
          intraBlockRestSeconds: null,
        }),
      );
    });

    it('UPSERT_MUSCLE_THRESHOLD creates, updates, rejects invalid thresholds (MEV > MAV_min), respects LWW staleness, pulls, and soft-deletes', async () => {
      // 1. Create threshold
      mockPrisma.muscleVolumeThreshold.findUnique
        .mockResolvedValueOnce(null) // by clientSideId
        .mockResolvedValueOnce(null); // by userId_mesocycleKey_muscleGroup
      mockPrisma.muscleVolumeThreshold.upsert.mockResolvedValueOnce({
        id: 'mvt-srv-1',
        userId: 'user-1',
        clientSideId: 'cs-mvt-1',
        mesocycleKey: '',
        muscleGroup: 'CHEST',
        mev: 10,
        mavMin: 14,
        mavMax: 20,
        mrv: 24,
      });

      const createRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-mvt-1',
          type: MutationType.UPSERT_MUSCLE_THRESHOLD,
          timestamp: '2026-12-25T10:00:00.000Z',
          payload: {
            muscleGroup: 'chest',
            mev: 10,
            mavMin: 14,
            mavMax: 20,
            mrv: 24,
          },
        },
      ]);

      expect(createRes.results[0]).toEqual({
        id: 'cs-mvt-1',
        status: 'SYNCED',
        serverId: 'mvt-srv-1',
      });
      expect(mockPrisma.muscleVolumeThreshold.upsert).toHaveBeenCalledWith({
        where: {
          userId_mesocycleKey_muscleGroup: {
            userId: 'user-1',
            mesocycleKey: '',
            muscleGroup: 'CHEST',
          },
        },
        create: expect.objectContaining({
          userId: 'user-1',
          clientSideId: 'cs-mvt-1',
          mesocycleKey: '',
          muscleGroup: 'CHEST',
          mev: 10,
          mavMin: 14,
          mavMax: 20,
          mrv: 24,
        }),
        update: expect.objectContaining({
          clientSideId: 'cs-mvt-1',
          mev: 10,
          mavMin: 14,
          mavMax: 20,
          mrv: 24,
          deletedAt: null,
        }),
      });

      // 2. Update with newer timestamp on same clientSideId
      mockPrisma.muscleVolumeThreshold.findUnique.mockResolvedValueOnce({
        id: 'mvt-srv-1',
        userId: 'user-1',
        clientSideId: 'cs-mvt-1',
        mesocycleKey: '',
        muscleGroup: 'CHEST',
        clientUpdatedAt: new Date('2026-12-25T10:00:00.000Z'),
      });
      mockPrisma.muscleVolumeThreshold.upsert.mockResolvedValueOnce({
        id: 'mvt-srv-1',
        mev: 12,
      });

      const updateRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-mvt-1',
          type: MutationType.UPSERT_MUSCLE_THRESHOLD,
          timestamp: '2026-12-25T11:00:00.000Z',
          payload: {
            clientSideId: 'cs-mvt-1',
            muscleGroup: 'CHEST',
            mev: 12,
            mavMin: 14,
            mavMax: 20,
            mrv: 24,
          },
        },
      ]);
      expect(updateRes.results[0].status).toBe('SYNCED');

      // 3. Reject invalid MEV > MAV_min cleanly as FAILED
      const invalidRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-mvt-bad',
          type: MutationType.UPSERT_MUSCLE_THRESHOLD,
          timestamp: '2026-12-25T11:05:00.000Z',
          payload: {
            muscleGroup: 'CHEST',
            mev: 18,
            mavMin: 14,
            mavMax: 20,
            mrv: 24,
          },
        },
      ]);
      expect(invalidRes.results[0].status).toBe('FAILED');
      expect(invalidRes.results[0].error).toContain('MEV');
      expect(mockPrisma.muscleVolumeThreshold.upsert).toHaveBeenCalledTimes(2);

      // 4. Reject stale timestamp via LWW
      const winner = {
        id: 'mvt-srv-1',
        userId: 'user-1',
        clientSideId: 'cs-mvt-1',
        mesocycleKey: '',
        muscleGroup: 'CHEST',
        mev: 12,
        clientUpdatedAt: new Date('2026-12-25T11:00:00.000Z'),
      };
      mockPrisma.muscleVolumeThreshold.findUnique.mockResolvedValueOnce(winner);

      const staleRes = await service.processBatchSync('user-1', [
        {
          id: 'cs-mvt-1',
          type: MutationType.UPSERT_MUSCLE_THRESHOLD,
          timestamp: '2026-12-25T10:30:00.000Z',
          payload: {
            muscleGroup: 'CHEST',
            mev: 8,
            mavMin: 12,
            mavMax: 20,
            mrv: 22,
          },
        },
      ]);
      expect(staleRes.results[0]).toEqual({
        id: 'cs-mvt-1',
        status: 'REJECTED_STALE',
        winner,
      });

      // 5. pullChanges returns muscleVolumeThresholds (initial + delta with tombstones)
      mockPrisma.muscleVolumeThreshold.findMany.mockResolvedValueOnce([
        { id: 'mvt-srv-1', muscleGroup: 'CHEST', deletedAt: null },
      ]);
      const initialPull = await service.pullChanges('user-1');
      expect(initialPull.changes.muscleVolumeThresholds).toHaveLength(1);

      const deletedRow = {
        id: 'mvt-srv-1',
        muscleGroup: 'CHEST',
        deletedAt: new Date('2026-12-25T12:00:00.000Z'),
      };
      mockPrisma.muscleVolumeThreshold.findMany.mockResolvedValueOnce([deletedRow]);
      const deltaPull = await service.pullChanges('user-1', '2026-12-25T11:30:00.000Z');
      expect(deltaPull.changes.muscleVolumeThresholds).toEqual([deletedRow]);

      // 6. DELETE_RECORD supports MUSCLE_VOLUME_THRESHOLD
      mockPrisma.muscleVolumeThreshold.findUnique.mockResolvedValueOnce({
        id: 'mvt-srv-1',
        userId: 'user-1',
        deletedAt: null,
      });
      mockPrisma.muscleVolumeThreshold.update.mockResolvedValueOnce({ id: 'mvt-srv-1' });

      const delRes = await service.processBatchSync('user-1', [
        {
          id: 'del-mvt-1',
          type: MutationType.DELETE_RECORD,
          timestamp: '2026-12-25T12:00:00.000Z',
          payload: {
            entityType: 'MUSCLE_VOLUME_THRESHOLD',
            clientSideId: 'cs-mvt-1',
          },
        },
      ]);
      expect(delRes.results[0]).toEqual({
        id: 'del-mvt-1',
        status: 'SYNCED',
        serverId: 'mvt-srv-1',
      });
      expect(mockPrisma.muscleVolumeThreshold.update).toHaveBeenCalledWith({
        where: { id: 'mvt-srv-1' },
        data: { deletedAt: expect.any(Date) },
      });
    });
  });
});




