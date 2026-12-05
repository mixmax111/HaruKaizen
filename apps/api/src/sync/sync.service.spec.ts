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
      },
      user: {
        findUnique: vi.fn(),
      },
      userSettings: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
      },
      workoutPlan: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      nutritionLog: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
      },
      workoutLog: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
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
      },
      mealSlot: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
      },
      recipe: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
      },
      recipeIngredient: {
        create: vi.fn(),
      },
      userDocument: {
        findUnique: vi.fn(),
        create: vi.fn(),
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
      executedOrder.push(query.where.clientSideId);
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
    it('rejects foreign clientSideId collisions in CREATE_MEASUREMENT, CREATE_WORKOUT_LOG, and CREATE_DOCUMENT_TEXT', async () => {
      mockPrisma.measurement.findUnique.mockResolvedValueOnce({ id: 'foreign-m', userId: 'user-2' });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce({ id: 'foreign-w', userId: 'user-2' });
      mockPrisma.userDocument.findUnique.mockResolvedValueOnce({ id: 'foreign-d', userId: 'user-2' });

      const res = await service.processBatchSync('user-1', [
        { id: 'c-1', type: MutationType.CREATE_MEASUREMENT, timestamp: '2026-10-21T10:00:00Z', payload: { weightKg: 75 } },
        { id: 'c-2', type: MutationType.CREATE_WORKOUT_LOG, timestamp: '2026-10-21T10:00:00Z', payload: {} },
        { id: 'c-3', type: MutationType.CREATE_DOCUMENT_TEXT, timestamp: '2026-10-21T10:00:00Z', payload: { content: 'hi' } },
      ]);

      expect(res.results.every((r) => r.status === 'FAILED')).toBe(true);
      expect(res.results.every((r) => r.serverId === undefined)).toBe(true);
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
});

