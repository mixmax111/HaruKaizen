import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { NutritionLogsService } from './nutrition-logs.service.js';
import {
  CopyDayDto,
  CopyMealDto,
  UpsertFavoriteFoodDto,
} from './dto/fast-log.dto.js';
import { PrismaService } from '../../prisma/prisma.service.js';

describe('NutritionLogsService', () => {
  let service: NutritionLogsService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      $transaction: vi.fn(async (cb) => cb(mockPrisma)),
      foodItem: {
        findUnique: vi.fn(),
      },
      mealSlot: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      recipe: {
        findUnique: vi.fn(),
      },
      nutritionLog: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        aggregate: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      workoutLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      hydrationLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      userFavoriteFood: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
      },
      user: {
        findUnique: vi.fn(),
      },
    };

    service = new NutritionLogsService(mockPrisma as unknown as PrismaService);
  });

  it('should accurately calculate proportional macros for a 150g portion', async () => {
    mockPrisma.foodItem.findUnique.mockResolvedValueOnce({
      id: 'food-1',
      name: 'Pollo Petto',
      calories100g: 120,
      protein100g: 24,
      carbs100g: 0,
      fat100g: 2.5,
    });

    mockPrisma.nutritionLog.create.mockImplementationOnce((args: any) => Promise.resolve(args.data));

    const result = await service.create('user-1', {
      foodItemId: 'food-1',
      loggedAt: '2026-10-04T12:00:00Z',
      mealType: 'LUNCH',
      quantityG: 150,
    });

    // 150g -> ratio 1.5
    expect(result.data!.caloriesConsumed).toBe(180); // 120 * 1.5
    expect(result.data!.proteinConsumed).toBe(36);    // 24 * 1.5
    expect(result.data!.carbsConsumed).toBe(0);
    expect(result.data!.fatConsumed).toBe(3.8);      // 2.5 * 1.5 = 3.75 -> round to 3.8
  });

  it('should reject foreign mealSlotId, foodItemId, and recipeId BEFORE clientSideId update', async () => {
    mockPrisma.mealSlot.findUnique.mockResolvedValueOnce({
      id: 'slot-foreign',
      userId: 'user-2',
      deletedAt: null,
    });

    await expect(
      service.create('user-1', {
        clientSideId: 'existing-client-id',
        mealSlotId: 'slot-foreign',
        loggedAt: '2026-10-04T12:00:00Z',
        caloriesConsumed: 100,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(mockPrisma.nutritionLog.findUnique).not.toHaveBeenCalled();

    mockPrisma.foodItem.findUnique.mockResolvedValueOnce({
      id: 'food-foreign',
      userId: 'user-2',
      deletedAt: null,
    });

    await expect(
      service.create('user-1', {
        clientSideId: 'existing-client-id',
        foodItemId: 'food-foreign',
        loggedAt: '2026-10-04T12:00:00Z',
        caloriesConsumed: 100,
      }),
    ).rejects.toThrow(ForbiddenException);

    mockPrisma.recipe.findUnique.mockResolvedValueOnce({
      id: 'recipe-foreign',
      userId: 'user-2',
      deletedAt: null,
    });

    await expect(
      service.create('user-1', {
        clientSideId: 'existing-client-id',
        entryType: 'RECIPE',
        recipeId: 'recipe-foreign',
        loggedAt: '2026-10-04T12:00:00Z',
        caloriesConsumed: 100,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  describe('Fast Logging (Favorites, Recents, Copy Meal, Copy Day)', () => {
    it('getFavorites returns active user favorites ordered by pinnedOrder asc, updatedAt desc', async () => {
      mockPrisma.userFavoriteFood.findMany.mockResolvedValueOnce([
        { id: 'fav-1', foodItemId: 'food-1', pinnedOrder: 0, foodItem: { id: 'food-1', name: 'Avena' } },
      ]);

      const res = await service.getFavorites('user-1');

      expect(res).toHaveLength(1);
      expect(mockPrisma.userFavoriteFood.findMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          deletedAt: null,
          foodItem: { deletedAt: null },
        },
        include: { foodItem: true },
        orderBy: [{ pinnedOrder: 'asc' }, { updatedAt: 'desc' }],
      });
    });

    it('upsertFavorite validates food ownership/deletedAt and upserts on userId_foodItemId', async () => {
      mockPrisma.foodItem.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.upsertFavorite('user-1', { foodItemId: '00000000-0000-0000-0000-000000000001' }),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.foodItem.findUnique.mockResolvedValueOnce({
        id: 'food-foreign',
        userId: 'user-2',
        deletedAt: null,
      });
      await expect(
        service.upsertFavorite('user-1', { foodItemId: 'food-foreign' }),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.foodItem.findUnique.mockResolvedValueOnce({
        id: 'food-global',
        userId: null,
        deletedAt: null,
      });
      mockPrisma.userFavoriteFood.upsert.mockResolvedValueOnce({
        id: 'fav-1',
        userId: 'user-1',
        foodItemId: 'food-global',
        deletedAt: null,
        foodItem: { id: 'food-global', name: 'Latte' },
      });

      const res = await service.upsertFavorite('user-1', {
        foodItemId: 'food-global',
        defaultQuantityG: 200,
        defaultMealType: 'BREAKFAST',
        pinnedOrder: 1,
      });

      expect(res.id).toBe('fav-1');
      const upsertArgs = mockPrisma.userFavoriteFood.upsert.mock.calls[0][0];
      expect(upsertArgs.where).toEqual({
        userId_foodItemId: { userId: 'user-1', foodItemId: 'food-global' },
      });
      expect(upsertArgs.create.clientSideId).toEqual(expect.any(String));
      expect(upsertArgs.update.deletedAt).toBeNull();
    });

    it('removeFavorite soft-deletes active favorite and is idempotent when already absent', async () => {
      mockPrisma.userFavoriteFood.findUnique.mockResolvedValueOnce(null);
      const absent = await service.removeFavorite('user-1', 'food-1');
      expect(absent.deleted).toBe(false);
      expect(mockPrisma.userFavoriteFood.update).not.toHaveBeenCalled();

      mockPrisma.userFavoriteFood.findUnique.mockResolvedValueOnce({
        id: 'fav-1',
        userId: 'user-1',
        foodItemId: 'food-1',
        deletedAt: null,
      });
      mockPrisma.userFavoriteFood.update.mockResolvedValueOnce({ id: 'fav-1' });

      const removed = await service.removeFavorite('user-1', 'food-1');
      expect(removed.deleted).toBe(true);
      expect(mockPrisma.userFavoriteFood.update).toHaveBeenCalledWith({
        where: { id: 'fav-1' },
        data: { deletedAt: expect.any(Date), clientUpdatedAt: expect.any(Date) },
      });
    });

    it('getRecents deduplicates last 30 days by (entryType, id), sets isFavorite, and clamps limit 1..50', async () => {
      const newerDate = new Date('2026-12-13T12:00:00Z');
      const olderDate = new Date('2026-12-10T08:00:00Z');
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([
        {
          id: 'log-1',
          entryType: 'FOOD_ITEM',
          foodItemId: 'food-1',
          recipeId: null,
          quantityG: 150,
          mealType: 'LUNCH',
          caloriesConsumed: 180,
          proteinConsumed: 36,
          carbsConsumed: 0,
          fatConsumed: 3.8,
          loggedAt: newerDate,
          foodItem: { id: 'food-1', name: 'Pollo', deletedAt: null },
          recipe: null,
        },
        {
          id: 'log-2',
          entryType: 'FOOD_ITEM',
          foodItemId: 'food-1',
          recipeId: null,
          quantityG: 100,
          mealType: 'DINNER',
          caloriesConsumed: 120,
          proteinConsumed: 24,
          carbsConsumed: 0,
          fatConsumed: 2.5,
          loggedAt: olderDate,
          foodItem: { id: 'food-1', name: 'Pollo', deletedAt: null },
          recipe: null,
        },
        {
          id: 'log-3',
          entryType: 'RECIPE',
          foodItemId: null,
          recipeId: 'rec-1',
          quantityG: 300,
          mealType: 'DINNER',
          caloriesConsumed: 520,
          proteinConsumed: 30,
          carbsConsumed: 60,
          fatConsumed: 14,
          loggedAt: olderDate,
          foodItem: null,
          recipe: { id: 'rec-1', name: 'Pasta al Tonno', deletedAt: null },
        },
        {
          id: 'log-deleted-food',
          entryType: 'FOOD_ITEM',
          foodItemId: 'food-del',
          recipeId: null,
          quantityG: 50,
          mealType: 'SNACK',
          caloriesConsumed: 100,
          loggedAt: olderDate,
          foodItem: { id: 'food-del', name: 'Old', deletedAt: new Date() },
          recipe: null,
        },
      ]);
      mockPrisma.userFavoriteFood.findMany.mockResolvedValueOnce([
        { foodItemId: 'food-1' },
      ]);

      const recents = await service.getRecents('user-1', 100); // clamped to 50
      expect(recents).toHaveLength(2);
      expect(recents[0]).toMatchObject({
        entryType: 'FOOD_ITEM',
        foodItemId: 'food-1',
        name: 'Pollo',
        lastQuantityG: 150,
        lastMealType: 'LUNCH',
        lastCaloriesConsumed: 180,
        logCount: 2,
        isFavorite: true,
      });
      expect(recents[1]).toMatchObject({
        entryType: 'RECIPE',
        recipeId: 'rec-1',
        name: 'Pasta al Tonno',
        logCount: 1,
        isFavorite: false,
      });

      // Lower clamp check
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([
        {
          id: 'log-1',
          entryType: 'FOOD_ITEM',
          foodItemId: 'food-1',
          recipeId: null,
          quantityG: 100,
          mealType: 'LUNCH',
          caloriesConsumed: 120,
          loggedAt: newerDate,
          foodItem: { id: 'food-1', name: 'Pollo', deletedAt: null },
          recipe: null,
        },
        {
          id: 'log-3',
          entryType: 'RECIPE',
          foodItemId: null,
          recipeId: 'rec-1',
          quantityG: 300,
          mealType: 'DINNER',
          caloriesConsumed: 520,
          loggedAt: olderDate,
          foodItem: null,
          recipe: { id: 'rec-1', name: 'Pasta', deletedAt: null },
        },
      ]);
      mockPrisma.userFavoriteFood.findMany.mockResolvedValueOnce([]);
      const clampedOne = await service.getRecents('user-1', 0);
      expect(clampedOne).toHaveLength(1);
    });

    it('copyMeal validates source selector & slot ownership and copies logs in a transaction with fresh clientSideIds', async () => {
      await expect(
        service.copyMeal('user-1', {
          sourceDate: '2026-12-10',
          targetDate: '2026-12-14',
        }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.mealSlot.findUnique.mockResolvedValueOnce({
        id: 'slot-foreign',
        userId: 'user-2',
        deletedAt: null,
      });
      await expect(
        service.copyMeal('user-1', {
          sourceDate: '2026-12-10',
          targetDate: '2026-12-14',
          sourceMealSlotId: 'slot-foreign',
        }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.mealSlot.findUnique
        .mockResolvedValueOnce({ id: 'slot-src', userId: 'user-1', deletedAt: null })
        .mockResolvedValueOnce({ id: 'slot-dst', userId: 'user-1', deletedAt: null });
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([
        {
          id: 'src-1',
          userId: 'user-1',
          foodItemId: 'food-1',
          mealSlotId: 'slot-src',
          recipeId: null,
          loggedAt: new Date('2026-12-10T08:15:00.000Z'),
          mealType: 'BREAKFAST',
          entryType: 'FOOD_ITEM',
          customFoodName: 'Avena',
          recipeNameSnapshot: null,
          quantityG: 80,
          caloriesConsumed: 300,
          proteinConsumed: 10,
          carbsConsumed: 52,
          fatConsumed: 5,
          fiberConsumed: 8,
        },
      ]);
      mockPrisma.nutritionLog.create.mockImplementationOnce(async ({ data }: any) => ({
        id: 'copied-1',
        ...data,
      }));

      const copied = await service.copyMeal('user-1', {
        sourceDate: '2026-12-10',
        targetDate: '2026-12-14',
        sourceMealSlotId: 'slot-src',
        targetMealSlotId: 'slot-dst',
        targetMealType: 'LUNCH',
      });

      expect(copied.copiedCount).toBe(1);
      expect(copied.logs[0].mealSlotId).toBe('slot-dst');
      expect(copied.logs[0].mealType).toBe('LUNCH');
      expect(copied.logs[0].loggedAt.toISOString()).toBe('2026-12-14T08:15:00.000Z');
      expect(copied.logs[0].clientSideId).toEqual(expect.any(String));
    });

    it('copyDay copies all active logs into targetDate preserving slots, entryType, macros, and fresh clientSideIds', async () => {
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([
        {
          id: 'src-1',
          userId: 'user-1',
          foodItemId: 'food-1',
          mealSlotId: 'slot-1',
          recipeId: null,
          loggedAt: new Date('2026-12-10T08:00:00.000Z'),
          mealType: 'BREAKFAST',
          entryType: 'FOOD_ITEM',
          customFoodName: 'Avena',
          recipeNameSnapshot: null,
          quantityG: 80,
          caloriesConsumed: 300,
          proteinConsumed: 10,
          carbsConsumed: 52,
          fatConsumed: 5,
          fiberConsumed: 8,
        },
        {
          id: 'src-2',
          userId: 'user-1',
          foodItemId: null,
          mealSlotId: 'slot-2',
          recipeId: 'rec-1',
          loggedAt: new Date('2026-12-10T13:00:00.000Z'),
          mealType: 'LUNCH',
          entryType: 'RECIPE',
          customFoodName: 'Pasta Fit',
          recipeNameSnapshot: 'Pasta Fit',
          quantityG: 250,
          caloriesConsumed: 550,
          proteinConsumed: 32,
          carbsConsumed: 70,
          fatConsumed: 12,
          fiberConsumed: 6,
        },
      ]);
      mockPrisma.nutritionLog.create
        .mockImplementationOnce(async ({ data }: any) => ({ id: 'copy-1', ...data }))
        .mockImplementationOnce(async ({ data }: any) => ({ id: 'copy-2', ...data }));

      const res = await service.copyDay('user-1', {
        sourceDate: '2026-12-10',
        targetDate: '2026-12-14',
      });

      expect(res.copiedCount).toBe(2);
      expect(res.logs[0].clientSideId).not.toBe(res.logs[1].clientSideId);
      expect(res.logs[1].recipeId).toBe('rec-1');
      expect(res.logs[1].entryType).toBe('RECIPE');
      expect(res.logs[1].loggedAt.toISOString()).toBe('2026-12-14T13:00:00.000Z');
    });
  });

  describe('V3 Workout / Rest Day Targets & Adaptive TDEE in getSummary', () => {
    it('applies Adaptive TDEE override and Workout Day (+10%) modulation when workoutLogs exist', async () => {
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([]);
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        { caloriesBurned: 350, manualCaloriesBurned: null },
      ]);
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        heightCm: 180,
        sex: 'M',
        birthDate: new Date('1993-04-12'),
        lifestyleMultiplier: 1.5,
        measurements: [{ weightKg: 80 }],
        userSettings: {
          targetMode: 'AUTO',
          goalType: 'MAINTENANCE',
          calorieBalanceMode: 'SIMPLE',
          targetModeSettings: {
            dayTypeCyclingEnabled: true,
            workoutDayCalorieDeltaPct: 10,
            restDayCalorieDeltaPct: -10,
            carbsModulationPriority: true,
            autoDetectFromWorkoutLogs: true,
            activeAdaptiveTdeeKcal: 2800,
          },
        },
      });
      mockPrisma.mealSlot.findMany.mockResolvedValueOnce([]);

      const summary = await service.getSummary('user-1', '2026-12-14');

      expect(summary.targets.adaptiveTdeeActive).toBe(true);
      expect(summary.targets.effectiveBaseTdee).toBe(2800);
      expect(summary.targets.baselineCalories).toBe(2800);
      expect(summary.targets.dayType).toBe('WORKOUT');
      expect(summary.targets.dayTypeSource).toBe('WORKOUT_LOG');
      expect(summary.targets.isDayTypeModulated).toBe(true);
      expect(summary.targets.calories).toBe(3080); // 2800 * 1.1
      expect(summary.targets.calorieDeltaKcal).toBe(280);
      expect(summary.targets.carbDeltaG).toBe(70);
      expect(summary.balance.targetCalories).toBe(3080);
    });

    it('resolves SCHEDULE workout day and DEFAULT rest day cleanly', async () => {
      // 2026-12-14 is Monday (ISO 1), 2026-12-15 is Tuesday (ISO 2)
      const baseUser = {
        id: 'user-1',
        heightCm: 180,
        sex: 'M',
        birthDate: new Date('1993-04-12'),
        lifestyleMultiplier: 1.5,
        measurements: [{ weightKg: 80 }],
        userSettings: {
          targetMode: 'AUTO',
          goalType: 'MAINTENANCE',
          targetModeSettings: {
            dayTypeCyclingEnabled: true,
            workoutDayCalorieDeltaPct: 10,
            restDayCalorieDeltaPct: -10,
            scheduledWorkoutDays: [1, 3, 5],
            autoDetectFromWorkoutLogs: true,
            activeAdaptiveTdeeKcal: 2500,
          },
        },
      };

      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([]);
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([]);
      mockPrisma.user.findUnique.mockResolvedValueOnce(baseUser);
      mockPrisma.mealSlot.findMany.mockResolvedValueOnce([]);

      const mondaySummary = await service.getSummary('user-1', '2026-12-14');
      expect(mondaySummary.targets.dayType).toBe('WORKOUT');
      expect(mondaySummary.targets.dayTypeSource).toBe('SCHEDULE');
      expect(mondaySummary.targets.calories).toBe(2750);

      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([]);
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([]);
      mockPrisma.user.findUnique.mockResolvedValueOnce(baseUser);
      mockPrisma.mealSlot.findMany.mockResolvedValueOnce([]);

      const tuesdaySummary = await service.getSummary('user-1', '2026-12-15');
      expect(tuesdaySummary.targets.dayType).toBe('REST');
      expect(tuesdaySummary.targets.dayTypeSource).toBe('DEFAULT');
      expect(tuesdaySummary.targets.calories).toBe(2250);
      expect(tuesdaySummary.targets.calorieDeltaKcal).toBe(-250);
    });
  });

  describe('Fast-Log DTO ValidationPipe', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });

    it('rejects invalid UUIDs, non-positive quantities, bad dates, and extra fields', async () => {
      await expect(
        pipe.transform(
          { foodItemId: 'not-a-uuid' },
          { type: 'body', metatype: UpsertFavoriteFoodDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            foodItemId: '550e8400-e29b-41d4-a716-446655440000',
            defaultQuantityG: 0,
          },
          { type: 'body', metatype: UpsertFavoriteFoodDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          { sourceDate: '14-12-2026', targetDate: '2026-12-15' },
          { type: 'body', metatype: CopyDayDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            sourceDate: '2026-12-14',
            targetDate: '2026-12-15',
            unknownProp: 'x',
          },
          { type: 'body', metatype: CopyMealDto },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Sprint 5 Micronutrients & Hydration Summary', () => {
    it('auto-scales micronutrientsConsumed from FoodItem.micronutrients on FOOD_ITEM create and respects explicit overrides', async () => {
      mockPrisma.foodItem.findUnique.mockResolvedValueOnce({
        id: 'food-crea-1',
        userId: null,
        deletedAt: null,
        name: 'Salmone fresco',
        calories100g: 185,
        protein100g: 18.4,
        carbs100g: 0,
        fat100g: 12,
        fiber100g: 0,
        micronutrients: {
          vitaminDMcg: 11.0,
          vitaminB12Mcg: 3.2,
          potassiumMg: 390,
          ironMg: 0.5,
          bogusKey: 999,
        },
      });
      mockPrisma.nutritionLog.create.mockImplementationOnce(async ({ data }: any) => ({
        id: 'log-micro-1',
        ...data,
      }));

      const autoScaled = await service.create('user-1', {
        foodItemId: 'food-crea-1',
        loggedAt: '2026-12-14T12:30:00.000Z',
        mealType: 'LUNCH',
        quantityG: 150,
      });

      expect(autoScaled.data!.micronutrientsConsumed).toEqual({
        vitaminDMcg: 16.5,
        vitaminB12Mcg: 4.8,
        potassiumMg: 585,
        ironMg: 0.75,
      });
      expect(mockPrisma.nutritionLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            micronutrientsConsumed: {
              vitaminDMcg: 16.5,
              vitaminB12Mcg: 4.8,
              potassiumMg: 585,
              ironMg: 0.75,
            },
          }),
        }),
      );

      // Explicit override normalizes keys & skips auto-scaling
      mockPrisma.foodItem.findUnique.mockResolvedValueOnce({
        id: 'food-crea-1',
        userId: null,
        deletedAt: null,
        name: 'Salmone fresco',
        calories100g: 185,
        protein100g: 18.4,
        carbs100g: 0,
        fat100g: 12,
        fiber100g: 0,
        micronutrients: { vitaminDMcg: 11.0 },
      });
      mockPrisma.nutritionLog.create.mockImplementationOnce(async ({ data }: any) => ({
        id: 'log-micro-2',
        ...data,
      }));

      const explicitRes = await service.create('user-1', {
        foodItemId: 'food-crea-1',
        loggedAt: '2026-12-14T19:00:00.000Z',
        mealType: 'DINNER',
        quantityG: 100,
        micronutrientsConsumed: {
          vitaminCMg: 25.5,
          ironMg: -4,
          unknownMicro: 12,
        } as Record<string, number>,
      });

      expect(explicitRes.data!.micronutrientsConsumed).toEqual({
        vitaminCMg: 25.5,
      });
    });

    it('preserves micronutrientsConsumed across copyMeal and copyDay', async () => {
      mockPrisma.mealSlot.findUnique
        .mockResolvedValueOnce({ id: 'slot-src', userId: 'user-1', deletedAt: null })
        .mockResolvedValueOnce({ id: 'slot-dst', userId: 'user-1', deletedAt: null });
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([
        {
          id: 'src-micro-1',
          userId: 'user-1',
          foodItemId: 'food-1',
          mealSlotId: 'slot-src',
          recipeId: null,
          loggedAt: new Date('2026-12-10T08:15:00.000Z'),
          mealType: 'BREAKFAST',
          entryType: 'FOOD_ITEM',
          customFoodName: 'Kiwi',
          recipeNameSnapshot: null,
          quantityG: 150,
          caloriesConsumed: 72,
          proteinConsumed: 1.5,
          carbsConsumed: 15,
          fatConsumed: 0.6,
          fiberConsumed: 3.3,
          micronutrientsConsumed: { vitaminCMg: 127.5, potassiumMg: 420 },
        },
      ]);
      mockPrisma.nutritionLog.create.mockImplementationOnce(async ({ data }: any) => ({
        id: 'copied-micro-1',
        ...data,
      }));

      const copiedMeal = await service.copyMeal('user-1', {
        sourceDate: '2026-12-10',
        targetDate: '2026-12-14',
        sourceMealSlotId: 'slot-src',
        targetMealSlotId: 'slot-dst',
      });

      expect(copiedMeal.copiedCount).toBe(1);
      expect(copiedMeal.logs[0].micronutrientsConsumed).toEqual({
        vitaminCMg: 127.5,
        potassiumMg: 420,
      });

      // copyDay preserves micronutrientsConsumed as well
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([
        {
          id: 'src-day-1',
          userId: 'user-1',
          foodItemId: 'food-1',
          mealSlotId: 'slot-src',
          recipeId: null,
          loggedAt: new Date('2026-12-10T12:00:00.000Z'),
          mealType: 'LUNCH',
          entryType: 'FOOD_ITEM',
          customFoodName: 'Lenticchie',
          recipeNameSnapshot: null,
          quantityG: 150,
          caloriesConsumed: 162,
          proteinConsumed: 12.9,
          carbsConsumed: 24.8,
          fatConsumed: 0.6,
          fiberConsumed: 11.3,
          micronutrientsConsumed: { ironMg: 4.95, folateMcg: 271.5 },
        },
      ]);
      mockPrisma.nutritionLog.create.mockImplementationOnce(async ({ data }: any) => ({
        id: 'copied-day-1',
        ...data,
      }));

      const copiedDay = await service.copyDay('user-1', {
        sourceDate: '2026-12-10',
        targetDate: '2026-12-14',
      });

      expect(copiedDay.copiedCount).toBe(1);
      expect(copiedDay.logs[0].micronutrientsConsumed).toEqual({
        ironMg: 4.95,
        folateMcg: 271.5,
      });
    });

    it('returns hydration and micronutrients summaries in getSummary', async () => {
      mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([
        {
          id: 'log-1',
          mealSlotId: null,
          caloriesConsumed: 400,
          proteinConsumed: 30,
          carbsConsumed: 20,
          fatConsumed: 15,
          fiberConsumed: 5,
          micronutrientsConsumed: {
            vitaminCMg: 90,
            ironMg: 9,
            sodiumMg: 1200,
          },
        },
        {
          id: 'log-2',
          mealSlotId: null,
          caloriesConsumed: 250,
          proteinConsumed: 10,
          carbsConsumed: 30,
          fatConsumed: 8,
          fiberConsumed: 2,
          micronutrientsConsumed: null,
        },
      ]);
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        { caloriesBurned: 300, manualCaloriesBurned: null, durationMinutes: 60 },
      ]);
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        heightCm: 168,
        sex: 'F',
        birthDate: new Date('1994-05-10'),
        lifestyleMultiplier: 1.4,
        measurements: [{ weightKg: 60 }],
        userSettings: {
          targetMode: 'AUTO',
          goalType: 'MAINTENANCE',
          calorieBalanceMode: 'SIMPLE',
          dailyWaterTargetMl: null,
        },
      });
      mockPrisma.hydrationLog.findMany.mockResolvedValueOnce([
        { id: 'h-1', amountMl: 500, loggedAt: new Date('2026-12-14T08:00:00.000Z') },
        { id: 'h-2', amountMl: 750, loggedAt: new Date('2026-12-14T15:00:00.000Z') },
      ]);
      mockPrisma.mealSlot.findMany.mockResolvedValueOnce([]);

      const summary = await service.getSummary('user-1', '2026-12-14');

      // Hydration target: 60kg * 35 + (60/60)*500 = 2100 + 500 = 2600ml
      expect(summary.hydration).toEqual({
        date: '2026-12-14',
        totalMl: 1250,
        targetMl: 2600,
        remainingMl: 1350,
        percentComplete: 48,
        entriesCount: 2,
        isGoalReached: false,
        customTargetMl: null,
        entries: expect.any(Array),
      });
      expect(summary.hydration.entries).toHaveLength(2);

      // Micronutrients: 1 of 2 logs tracked, female RDI (vit C: 85mg, iron: 18mg)
      expect(summary.micronutrients.totalLogsCount).toBe(2);
      expect(summary.micronutrients.trackedLogsCount).toBe(1);
      expect(summary.micronutrients.isPartial).toBe(true);
      expect(summary.micronutrients.completenessPct).toBe(50);

      const vitC = summary.micronutrients.items.find((i) => i.key === 'vitaminCMg');
      const iron = summary.micronutrients.items.find((i) => i.key === 'ironMg');
      expect(vitC).toMatchObject({ total: 90, target: 85, status: 'OPTIMAL' });
      expect(iron).toMatchObject({ total: 9, target: 18, percentOfRdi: 50, status: 'LOW' });
    });
  });
});

