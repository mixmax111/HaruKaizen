import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateNutritionLogDto } from './dto/create-nutrition-log.dto.js';
import { CopyDayDto, CopyMealDto, UpsertFavoriteFoodDto } from './dto/fast-log.dto.js';
import {
  aggregateDailyMicronutrients,
  calculateDailyCalorieBalance,
  calculateDailyFiberSummary,
  calculateDailyHydrationSummary,
  calculateHydrationTargetMl,
  calculateNutritionalTargets,
  normalizeMicronutrients,
  normalizeTargetModeSettings,
  resolveDayType,
  applyDayTypeTargetModulation,
  scaleMicronutrientsForGrams,
  type MicronutrientMap,
} from '@harukaizen/shared';

@Injectable()
export class NutritionLogsService {
  constructor(private readonly prisma: PrismaService) {}

  private clampClientUpdatedAt(clientUpdatedAt?: string | Date | null): Date {
    const now = new Date();
    const maxFuture = new Date(now.getTime() + 5 * 60 * 1000);
    if (!clientUpdatedAt) return now;

    const parsed = new Date(clientUpdatedAt);
    if (isNaN(parsed.getTime())) return now;
    return parsed.getTime() > maxFuture.getTime() ? maxFuture : parsed;
  }

  async create(userId: string, dto: CreateNutritionLogDto) {
    const safeTime = this.clampClientUpdatedAt(dto.clientUpdatedAt);
    const entryType = dto.entryType || (dto.foodItemId ? 'FOOD_ITEM' : dto.recipeId ? 'RECIPE' : 'QUICK_ADD');

    // Valida proprietà/esistenza delle chiavi esterne PRIMA di qualsiasi early return/update idempotente o create
    if (dto.mealSlotId) {
      const slot = await this.prisma.mealSlot.findUnique({ where: { id: dto.mealSlotId } });
      if (!slot || slot.deletedAt || slot.userId !== userId) {
        throw new BadRequestException('Slot pasto specificato non valido.');
      }
    }

    let resolvedFood: Awaited<ReturnType<typeof this.prisma.foodItem.findUnique>> = null;
    if (dto.foodItemId) {
      resolvedFood = await this.prisma.foodItem.findUnique({
        where: { id: dto.foodItemId },
      });
      if (!resolvedFood || resolvedFood.deletedAt) {
        throw new NotFoundException('Alimento non trovato.');
      }
      if (resolvedFood.userId && resolvedFood.userId !== userId) {
        throw new ForbiddenException('Non autorizzato all’accesso a questo alimento privato.');
      }
    }

    if (dto.recipeId) {
      const recipe = await this.prisma.recipe.findUnique({
        where: { id: dto.recipeId },
      });
      if (!recipe || recipe.deletedAt) {
        throw new NotFoundException('Ricetta non trovata.');
      }
      if (recipe.userId !== userId) {
        throw new ForbiddenException('Non autorizzato all’accesso a questa ricetta privata.');
      }
    }

    const normalizedExplicitMicros =
      dto.micronutrientsConsumed !== undefined
        ? normalizeMicronutrients(dto.micronutrientsConsumed)
        : null;
    const hasNonEmptyExplicitMicros =
      normalizedExplicitMicros !== null &&
      Object.keys(normalizedExplicitMicros).length > 0;

    // Idempotenza offline via clientSideId
    if (dto.clientSideId) {
      const existing = await this.prisma.nutritionLog.findUnique({
        where: {
          userId_clientSideId: {
            userId,
            clientSideId: dto.clientSideId,
          },
        },
      });

      if (existing) {
        if (existing.clientUpdatedAt && safeTime < existing.clientUpdatedAt) {
          return { status: 'REJECTED_STALE', winner: existing };
        }

        const nextQuantityG = dto.quantityG ?? existing.quantityG;
        let updateMicronutrients:
          | Prisma.InputJsonValue
          | Prisma.NullableJsonNullValueInput
          | undefined;

        if (hasNonEmptyExplicitMicros) {
          updateMicronutrients = normalizedExplicitMicros as Prisma.InputJsonValue;
        } else if (dto.micronutrientsConsumed !== undefined) {
          updateMicronutrients = Prisma.DbNull;
        } else if (entryType === 'FOOD_ITEM' && resolvedFood) {
          const scaled = scaleMicronutrientsForGrams(
            normalizeMicronutrients(resolvedFood.micronutrients),
            nextQuantityG,
          );
          updateMicronutrients = scaled
            ? (scaled as Prisma.InputJsonValue)
            : Prisma.DbNull;
        }

        const updated = await this.prisma.nutritionLog.update({
          where: { id: existing.id },
          data: {
            mealSlotId: dto.mealSlotId ?? existing.mealSlotId,
            foodItemId: dto.foodItemId ?? existing.foodItemId,
            recipeId: dto.recipeId ?? existing.recipeId,
            customFoodName: dto.customFoodName ?? existing.customFoodName,
            recipeNameSnapshot: dto.recipeNameSnapshot ?? existing.recipeNameSnapshot,
            quantityG: nextQuantityG,
            caloriesConsumed: dto.caloriesConsumed ?? existing.caloriesConsumed,
            proteinConsumed: dto.proteinConsumed ?? existing.proteinConsumed,
            carbsConsumed: dto.carbsConsumed ?? existing.carbsConsumed,
            fatConsumed: dto.fatConsumed ?? existing.fatConsumed,
            fiberConsumed: dto.fiberConsumed !== undefined ? dto.fiberConsumed : existing.fiberConsumed,
            ...(updateMicronutrients !== undefined && {
              micronutrientsConsumed: updateMicronutrients,
            }),
            loggedAt: new Date(dto.loggedAt),
            deletedAt: null,
            clientUpdatedAt: safeTime,
          },
        });
        return { status: 'APPLIED', data: updated };
      }
    }

    let calories = dto.caloriesConsumed;
    let protein = dto.proteinConsumed;
    let carbs = dto.carbsConsumed;
    let fat = dto.fatConsumed;
    let fiber: number | null = dto.fiberConsumed ?? null;
    let quantityG = dto.quantityG ?? 100;
    let customFoodName = dto.customFoodName;
    let micronutrientsConsumed: MicronutrientMap | null = null;

    if (entryType === 'FOOD_ITEM' && resolvedFood) {
      const food = resolvedFood;

      quantityG = dto.quantityG && dto.quantityG > 0 ? dto.quantityG : 100;
      const ratio = quantityG / 100;
      calories = Math.round(food.calories100g * ratio * 10) / 10;
      protein = Math.round(food.protein100g * ratio * 10) / 10;
      carbs = Math.round(food.carbs100g * ratio * 10) / 10;
      fat = Math.round(food.fat100g * ratio * 10) / 10;
      fiber = food.fiber100g !== null && food.fiber100g !== undefined
        ? Math.round(food.fiber100g * ratio * 10) / 10
        : null;
      customFoodName = customFoodName || food.name;

      micronutrientsConsumed = hasNonEmptyExplicitMicros
        ? normalizedExplicitMicros
        : scaleMicronutrientsForGrams(
            normalizeMicronutrients(food.micronutrients),
            quantityG,
          );
    } else if (entryType === 'QUICK_ADD') {
      if (calories === undefined || calories === null) {
        throw new BadRequestException('Per una registrazione rapida (Quick Add) le calorie sono obbligatorie.');
      }
      customFoodName = customFoodName?.trim() || 'Registrazione Rapida';
      quantityG = quantityG || 1;
      if (hasNonEmptyExplicitMicros) {
        micronutrientsConsumed = normalizedExplicitMicros;
      }
    } else if (entryType === 'RECIPE') {
      if (!dto.recipeId && !customFoodName) {
        throw new BadRequestException('Specificare recipeId o il nome della ricetta.');
      }
      if (hasNonEmptyExplicitMicros) {
        micronutrientsConsumed = normalizedExplicitMicros;
      }
    }

    const log = await this.prisma.nutritionLog.create({
      data: {
        userId,
        clientSideId: dto.clientSideId,
        mealSlotId: dto.mealSlotId,
        foodItemId: dto.foodItemId,
        recipeId: dto.recipeId,
        entryType,
        customFoodName,
        recipeNameSnapshot: dto.recipeNameSnapshot,
        loggedAt: new Date(dto.loggedAt),
        mealType: dto.mealType || 'LUNCH',
        quantityG,
        caloriesConsumed: calories ?? 0,
        proteinConsumed: protein ?? 0,
        carbsConsumed: carbs ?? 0,
        fatConsumed: fat ?? 0,
        fiberConsumed: fiber,
        ...(micronutrientsConsumed !== null && {
          micronutrientsConsumed: micronutrientsConsumed as Prisma.InputJsonValue,
        }),
        clientUpdatedAt: safeTime,
      },
      include: { foodItem: true, mealSlot: true, recipe: true },
    });

    return { status: 'APPLIED', data: log };
  }

  async findByDate(userId: string, dateStr: string) {
    const start = new Date(`${dateStr}T00:00:00.000Z`);
    const end = new Date(`${dateStr}T23:59:59.999Z`);

    return this.prisma.nutritionLog.findMany({
      where: {
        userId,
        deletedAt: null,
        loggedAt: {
          gte: start,
          lte: end,
        },
      },
      include: {
        foodItem: true,
        mealSlot: true,
        recipe: true,
      },
      orderBy: { loggedAt: 'asc' },
    });
  }

  async getSummary(userId: string, dateStr: string) {
    const start = new Date(`${dateStr}T00:00:00.000Z`);
    const end = new Date(`${dateStr}T23:59:59.999Z`);

    // 1. Log della giornata
    const logs = await this.prisma.nutritionLog.findMany({
      where: {
        userId,
        deletedAt: null,
        loggedAt: { gte: start, lte: end },
      },
      include: { foodItem: true, mealSlot: true, recipe: true },
      orderBy: { loggedAt: 'asc' },
    });

    // 2. Calcolo totali consumati e fibre
    let totalCalories = 0;
    let totalProtein = 0;
    let totalCarbs = 0;
    let totalFat = 0;

    for (const l of logs) {
      totalCalories += l.caloriesConsumed;
      totalProtein += l.proteinConsumed ?? 0;
      totalCarbs += l.carbsConsumed ?? 0;
      totalFat += l.fatConsumed ?? 0;
    }

    const fiberSummary = calculateDailyFiberSummary({
      logs: logs.map((l) => ({ fiberConsumed: l.fiberConsumed })),
    });

    const consumed = {
      calories: Math.round(totalCalories),
      protein: Math.round(totalProtein * 10) / 10,
      carbs: Math.round(totalCarbs * 10) / 10,
      fat: Math.round(totalFat * 10) / 10,
      fiber: fiberSummary.totalFiberG,
      isFiberIncomplete: fiberSummary.isFiberIncomplete,
      fiberDisplay: fiberSummary.displayValue,
      totalEntries: logs.length,
    };

    // 3. Calcolo calorie bruciate e durata dai workout del giorno
    const workoutLogs = await this.prisma.workoutLog.findMany({
      where: {
        userId,
        deletedAt: null,
        date: { gte: start, lte: end },
      },
      select: { caloriesBurned: true, manualCaloriesBurned: true, durationMinutes: true },
    });

    let burnedCalories = 0;
    let workoutMinutesToday = 0;
    for (const w of workoutLogs) {
      // Priorità a manualCaloriesBurned se presente, altrimenti caloriesBurned
      const burned = w.manualCaloriesBurned ?? w.caloriesBurned ?? 0;
      burnedCalories += burned;
      workoutMinutesToday += Math.max(0, Number(w.durationMinutes) || 0);
    }
    burnedCalories = Math.round(burnedCalories);

    // 4. Profilo utente, impostazioni, misurazione storica e idratazione giornaliera
    const [user, hydrationEntries] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        include: {
          userSettings: true,
          measurements: {
            where: {
              deletedAt: null,
              recordedAt: { lte: end },
            },
            orderBy: { recordedAt: 'desc' },
            take: 1,
          },
        },
      }),
      this.prisma.hydrationLog
        ? this.prisma.hydrationLog.findMany({
            where: {
              userId,
              deletedAt: null,
              loggedAt: { gte: start, lte: end },
            },
            orderBy: { loggedAt: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    const rawWeightKg = user?.measurements?.[0]?.weightKg ?? null;
    const latestWeight = rawWeightKg ?? 75;
    const settings = user?.userSettings;
    const targetModeSettings = normalizeTargetModeSettings(
      settings?.targetModeSettings,
    );

    // 5. Motore deterministico target (con eventuale Adaptive TDEE V2 override)
    const targetEngineResult = calculateNutritionalTargets({
      weightKg: latestWeight,
      heightCm: user?.heightCm ?? 175,
      sex: (user?.sex as 'M' | 'F') ?? 'M',
      birthDate: user?.birthDate,
      lifestyleMultiplier: user?.lifestyleMultiplier ?? 1.2,
      targetMode: (settings?.targetMode as 'AUTO' | 'MANUAL') ?? 'AUTO',
      goalType: (settings?.goalType as 'CUT' | 'MAINTENANCE' | 'BULK') ?? 'MAINTENANCE',
      deficitPct: settings?.deficitPct,
      surplusPct: settings?.surplusPct,
      proteinPerKg: settings?.proteinPerKg,
      fatPct: settings?.fatPct,
      isPregnant: settings?.isPregnant,
      isLactating: settings?.isLactating,
      adaptiveTdeeOverride: targetModeSettings.activeAdaptiveTdeeKcal,
      manualTargets: {
        targetCalories: settings?.targetCalories,
        targetProteinG: settings?.targetProteinG,
        targetCarbsG: settings?.targetCarbsG,
        targetFatG: settings?.targetFatG,
        targetFiberG: settings?.targetFiberG,
      },
    });

    // 5b. Modulazione V3 Workout / Rest Day
    const { dayType, source: dayTypeSource } = resolveDayType(
      dateStr,
      workoutLogs.length > 0,
      targetModeSettings,
    );
    const modulated = applyDayTypeTargetModulation(
      targetEngineResult,
      latestWeight,
      (user?.sex as 'M' | 'F') ?? 'M',
      dayType,
      targetModeSettings,
    );

    // 6. Calcolo bilancio energetico (Simple vs Active con prevenzione doppio conteggio)
    const balanceResult = calculateDailyCalorieBalance({
      targetCalories: modulated.targetCalories,
      baseTdee: targetEngineResult.effectiveBaseTdee ?? targetEngineResult.baseTdee,
      eatenCalories: consumed.calories,
      burnedCalories,
      calorieBalanceMode: (settings?.calorieBalanceMode as 'SIMPLE' | 'ACTIVE') ?? 'SIMPLE',
      burnedCalorieRecoveryPct: settings?.burnedCalorieRecoveryPct ?? 50,
      isSpecialGroup: targetEngineResult.isSpecialGroup,
      isAgeKnown: targetEngineResult.isAgeKnown,
    });

    // 6b. Idratazione & Micronutrienti giornalieri (Sprint 5)
    const customWaterTargetMl = settings?.dailyWaterTargetMl ?? null;
    const hydrationTargetMl = calculateHydrationTargetMl({
      weightKg: rawWeightKg,
      workoutMinutesToday,
      customTargetMl: customWaterTargetMl,
    });
    const hydrationSummary = calculateDailyHydrationSummary(
      hydrationEntries,
      hydrationTargetMl,
    );
    const hydration = {
      date: dateStr,
      ...hydrationSummary,
      customTargetMl: customWaterTargetMl,
      entries: hydrationEntries,
    };

    const userSex: 'M' | 'F' = user?.sex === 'F' ? 'F' : 'M';
    const micronutrients = aggregateDailyMicronutrients(
      logs.map((l) => ({
        micronutrients: (l.micronutrientsConsumed as MicronutrientMap | null) ?? null,
      })),
      userSex,
    );

    // 7. Raggruppamento voci per MealSlot
    const userSlots = await this.prisma.mealSlot.findMany({
      where: { userId, deletedAt: null },
      orderBy: { slotOrder: 'asc' },
    });

    const slotMap = new Map<string, any>();
    for (const s of userSlots) {
      slotMap.set(s.id, {
        id: s.id,
        name: s.name,
        slotOrder: s.slotOrder,
        logs: [] as any[],
        totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      });
    }

    const unassignedLogs: any[] = [];

    for (const log of logs) {
      if (log.mealSlotId && slotMap.has(log.mealSlotId)) {
        const slotEntry = slotMap.get(log.mealSlotId)!;
        slotEntry.logs.push(log);
        slotEntry.totals.calories += log.caloriesConsumed;
        slotEntry.totals.protein += log.proteinConsumed ?? 0;
        slotEntry.totals.carbs += log.carbsConsumed ?? 0;
        slotEntry.totals.fat += log.fatConsumed ?? 0;
      } else {
        unassignedLogs.push(log);
      }
    }

    return {
      date: dateStr,
      consumed,
      burnedCalories,
      targets: {
        calories: modulated.targetCalories,
        proteinG: modulated.targetProteinG,
        carbsG: modulated.targetCarbsG,
        fatG: modulated.targetFatG,
        fiberG: modulated.targetFiberG,
        targetMode: targetEngineResult.targetMode,
        goalType: targetEngineResult.goalType,
        floorAdjustmentApplied: modulated.floorAdjustmentApplied,
        advisoryWarnings: modulated.advisoryWarnings,
        clinicalDisclaimer: targetEngineResult.clinicalDisclaimer,
        baselineCalories: targetEngineResult.targetCalories,
        baseTargetCalories: targetEngineResult.targetCalories,
        effectiveBaseTdee: targetEngineResult.effectiveBaseTdee ?? targetEngineResult.baseTdee,
        effectiveBaseTdeeKcal: targetEngineResult.effectiveBaseTdee ?? targetEngineResult.baseTdee,
        baseTdeeKcal: targetEngineResult.baseTdee,
        adaptiveTdeeActive: Boolean(targetEngineResult.isAdaptiveTdeeActive),
        activeAdaptiveTdeeKcal: targetModeSettings.activeAdaptiveTdeeKcal,
        dayType,
        dayTypeSource,
        isDayTypeModulated: modulated.isModulated,
        calorieDeltaKcal: modulated.calorieDeltaKcal,
        dayTypeCalorieDeltaKcal: modulated.calorieDeltaKcal,
        carbDeltaG: modulated.carbDeltaG,
        dayTypeCarbDeltaG: modulated.carbDeltaG,
      },
      balance: balanceResult,
      fiberSummary,
      hydration,
      micronutrients,
      mealSlots: Array.from(slotMap.values()),
      unassignedLogs,
    };
  }

  async getFavorites(userId: string) {
    return this.prisma.userFavoriteFood.findMany({
      where: {
        userId,
        deletedAt: null,
        foodItem: { deletedAt: null },
      },
      include: { foodItem: true },
      orderBy: [{ pinnedOrder: 'asc' }, { updatedAt: 'desc' }],
    });
  }

  async upsertFavorite(userId: string, dto: UpsertFavoriteFoodDto) {
    const foodItem = await this.prisma.foodItem.findUnique({
      where: { id: dto.foodItemId },
    });

    if (!foodItem || foodItem.deletedAt) {
      throw new NotFoundException('Alimento non trovato.');
    }
    if (foodItem.userId !== null && foodItem.userId !== userId) {
      throw new ForbiddenException('Non autorizzato all’accesso a questo alimento privato.');
    }

    const now = new Date();
    const cleanClientSideId = dto.clientSideId?.trim() || undefined;
    const pinnedOrder =
      dto.pinnedOrder !== undefined ? Math.round(dto.pinnedOrder) : undefined;

    return this.prisma.userFavoriteFood.upsert({
      where: {
        userId_foodItemId: {
          userId,
          foodItemId: dto.foodItemId,
        },
      },
      create: {
        userId,
        foodItemId: dto.foodItemId,
        clientSideId: cleanClientSideId ?? randomUUID(),
        defaultQuantityG: dto.defaultQuantityG ?? null,
        defaultMealType: dto.defaultMealType?.trim() || null,
        pinnedOrder: pinnedOrder ?? 0,
        clientUpdatedAt: now,
        deletedAt: null,
      },
      update: {
        deletedAt: null,
        clientUpdatedAt: now,
        ...(cleanClientSideId !== undefined && {
          clientSideId: cleanClientSideId,
        }),
        ...(dto.defaultQuantityG !== undefined && {
          defaultQuantityG: dto.defaultQuantityG,
        }),
        ...(dto.defaultMealType !== undefined && {
          defaultMealType: dto.defaultMealType.trim() || null,
        }),
        ...(pinnedOrder !== undefined && { pinnedOrder }),
      },
      include: {
        foodItem: true,
      },
    });
  }

  async removeFavorite(userId: string, foodItemId: string) {
    const existing = await this.prisma.userFavoriteFood.findUnique({
      where: {
        userId_foodItemId: {
          userId,
          foodItemId,
        },
      },
    });

    if (!existing || existing.deletedAt) {
      return { success: true, foodItemId, deleted: false };
    }

    const now = new Date();
    await this.prisma.userFavoriteFood.update({
      where: { id: existing.id },
      data: {
        deletedAt: now,
        clientUpdatedAt: now,
      },
    });

    return { success: true, foodItemId, deleted: true };
  }

  async getRecents(userId: string, rawLimit = 20) {
    const parsedLimit = Number(rawLimit);
    const safeLimit = Number.isFinite(parsedLimit)
      ? Math.min(50, Math.max(1, Math.trunc(parsedLimit)))
      : 20;

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [logs, activeFavorites] = await Promise.all([
      this.prisma.nutritionLog.findMany({
        where: {
          userId,
          deletedAt: null,
          entryType: { in: ['FOOD_ITEM', 'RECIPE'] },
          loggedAt: { gte: thirtyDaysAgo },
        },
        include: {
          foodItem: true,
          recipe: true,
        },
        orderBy: [{ loggedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.userFavoriteFood.findMany({
        where: {
          userId,
          deletedAt: null,
        },
        select: {
          foodItemId: true,
        },
      }),
    ]);

    const favoriteFoodIds = new Set(activeFavorites.map((f) => f.foodItemId));

    type RecentFoodEntry = {
      entryType: string;
      foodItemId: string | null;
      recipeId: string | null;
      name: string;
      brand: string | null;
      lastQuantityG: number;
      lastMealType: string;
      lastCaloriesConsumed: number;
      lastProteinConsumed: number | null;
      lastCarbsConsumed: number | null;
      lastFatConsumed: number | null;
      logCount: number;
      lastLoggedAt: Date;
      isFavorite: boolean;
      foodItem: unknown;
      recipe: unknown;
    };

    const grouped = new Map<string, RecentFoodEntry>();

    for (const log of logs) {
      const isRecipe = log.entryType === 'RECIPE';
      const targetId = isRecipe ? log.recipeId : log.foodItemId;
      if (!targetId) continue;

      if (isRecipe) {
        if (!log.recipe || log.recipe.deletedAt) continue;
      } else {
        if (!log.foodItem || log.foodItem.deletedAt) continue;
      }

      const key = `${log.entryType}:${targetId}`;
      const existing = grouped.get(key);

      if (existing) {
        existing.logCount += 1;
        continue;
      }

      const foodWithOptionalBrand = log.foodItem as
        | (typeof log.foodItem & { brand?: string | null })
        | null;

      grouped.set(key, {
        entryType: log.entryType,
        foodItemId: isRecipe ? null : log.foodItemId,
        recipeId: isRecipe ? log.recipeId : null,
        name: isRecipe
          ? (log.recipe?.name ?? log.recipeNameSnapshot ?? log.customFoodName ?? 'Ricetta')
          : (log.foodItem?.name ?? log.customFoodName ?? 'Alimento'),
        brand: isRecipe ? null : (foodWithOptionalBrand?.brand ?? null),
        lastQuantityG: log.quantityG,
        lastMealType: log.mealType,
        lastCaloriesConsumed: log.caloriesConsumed,
        lastProteinConsumed: log.proteinConsumed ?? null,
        lastCarbsConsumed: log.carbsConsumed ?? null,
        lastFatConsumed: log.fatConsumed ?? null,
        logCount: 1,
        lastLoggedAt: log.loggedAt,
        isFavorite: !isRecipe && Boolean(log.foodItemId && favoriteFoodIds.has(log.foodItemId)),
        foodItem: isRecipe ? null : (log.foodItem ?? null),
        recipe: isRecipe ? (log.recipe ?? null) : null,
      });
    }

    return Array.from(grouped.values()).slice(0, safeLimit);
  }

  private parseDateBoundsUtc(dateStr: string, label: string): { start: Date; end: Date } {
    const start = new Date(`${dateStr}T00:00:00.000Z`);
    const end = new Date(`${dateStr}T23:59:59.999Z`);
    if (
      Number.isNaN(start.getTime()) ||
      start.toISOString().slice(0, 10) !== dateStr
    ) {
      throw new BadRequestException(`Data ${label} non valida: ${dateStr}`);
    }
    return { start, end };
  }

  private buildTargetLoggedAt(targetDate: string, sourceLoggedAt: Date): Date {
    const src = sourceLoggedAt instanceof Date ? sourceLoggedAt : new Date(sourceLoggedAt);
    const hh = String(src.getUTCHours()).padStart(2, '0');
    const mm = String(src.getUTCMinutes()).padStart(2, '0');
    const ss = String(src.getUTCSeconds()).padStart(2, '0');
    const ms = String(src.getUTCMilliseconds()).padStart(3, '0');
    return new Date(`${targetDate}T${hh}:${mm}:${ss}.${ms}Z`);
  }

  async copyMeal(userId: string, dto: CopyMealDto) {
    if (!dto.sourceMealSlotId && !dto.sourceMealType?.trim()) {
      throw new BadRequestException('Specificare sourceMealSlotId o sourceMealType.');
    }

    const sourceBounds = this.parseDateBoundsUtc(dto.sourceDate, 'sourceDate');
    this.parseDateBoundsUtc(dto.targetDate, 'targetDate');

    if (dto.sourceMealSlotId) {
      const sourceSlot = await this.prisma.mealSlot.findUnique({
        where: { id: dto.sourceMealSlotId },
      });
      if (!sourceSlot || sourceSlot.deletedAt || sourceSlot.userId !== userId) {
        throw new BadRequestException('Slot pasto sorgente non valido.');
      }
    }

    if (dto.targetMealSlotId) {
      const targetSlot = await this.prisma.mealSlot.findUnique({
        where: { id: dto.targetMealSlotId },
      });
      if (!targetSlot || targetSlot.deletedAt || targetSlot.userId !== userId) {
        throw new BadRequestException('Slot pasto destinazione non valido.');
      }
    }

    const sourceLogs = await this.prisma.nutritionLog.findMany({
      where: {
        userId,
        deletedAt: null,
        loggedAt: { gte: sourceBounds.start, lte: sourceBounds.end },
        ...(dto.sourceMealSlotId
          ? { mealSlotId: dto.sourceMealSlotId }
          : { mealType: dto.sourceMealType!.trim() }),
      },
      orderBy: { loggedAt: 'asc' },
    });

    if (sourceLogs.length === 0) {
      return { copiedCount: 0, logs: [] };
    }

    const now = new Date();
    const trimmedTargetMealType = dto.targetMealType?.trim();

    const logs = await this.prisma.$transaction(async (tx) => {
      const created = [];
      for (const src of sourceLogs) {
        const resolvedMealSlotId =
          dto.targetMealSlotId !== undefined
            ? dto.targetMealSlotId
            : trimmedTargetMealType && trimmedTargetMealType !== src.mealType
              ? null
              : src.mealSlotId;

        const copiedMicros: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput =
          src.micronutrientsConsumed !== null && src.micronutrientsConsumed !== undefined
            ? (src.micronutrientsConsumed as Prisma.InputJsonValue)
            : Prisma.DbNull;

        const copy = await tx.nutritionLog.create({
          data: {
            userId,
            clientSideId: randomUUID(),
            foodItemId: src.foodItemId,
            mealSlotId: resolvedMealSlotId,
            recipeId: src.recipeId,
            loggedAt: this.buildTargetLoggedAt(dto.targetDate, src.loggedAt),
            mealType: trimmedTargetMealType || src.mealType,
            entryType: src.entryType,
            customFoodName: src.customFoodName,
            recipeNameSnapshot: src.recipeNameSnapshot,
            quantityG: src.quantityG,
            caloriesConsumed: src.caloriesConsumed,
            proteinConsumed: src.proteinConsumed,
            carbsConsumed: src.carbsConsumed,
            fatConsumed: src.fatConsumed,
            fiberConsumed: src.fiberConsumed,
            micronutrientsConsumed: copiedMicros,
            clientUpdatedAt: now,
          },
          include: {
            foodItem: true,
            mealSlot: true,
            recipe: true,
          },
        });
        created.push(copy);
      }
      return created;
    });

    return {
      copiedCount: logs.length,
      logs,
    };
  }

  async copyDay(userId: string, dto: CopyDayDto) {
    const sourceBounds = this.parseDateBoundsUtc(dto.sourceDate, 'sourceDate');
    this.parseDateBoundsUtc(dto.targetDate, 'targetDate');

    const sourceLogs = await this.prisma.nutritionLog.findMany({
      where: {
        userId,
        deletedAt: null,
        loggedAt: { gte: sourceBounds.start, lte: sourceBounds.end },
      },
      orderBy: { loggedAt: 'asc' },
    });

    if (sourceLogs.length === 0) {
      return { copiedCount: 0, logs: [] };
    }

    const now = new Date();

    const logs = await this.prisma.$transaction(async (tx) => {
      const created = [];
      for (const src of sourceLogs) {
        const copiedMicros: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput =
          src.micronutrientsConsumed !== null && src.micronutrientsConsumed !== undefined
            ? (src.micronutrientsConsumed as Prisma.InputJsonValue)
            : Prisma.DbNull;

        const copy = await tx.nutritionLog.create({
          data: {
            userId,
            clientSideId: randomUUID(),
            foodItemId: src.foodItemId,
            mealSlotId: src.mealSlotId,
            recipeId: src.recipeId,
            loggedAt: this.buildTargetLoggedAt(dto.targetDate, src.loggedAt),
            mealType: src.mealType,
            entryType: src.entryType,
            customFoodName: src.customFoodName,
            recipeNameSnapshot: src.recipeNameSnapshot,
            quantityG: src.quantityG,
            caloriesConsumed: src.caloriesConsumed,
            proteinConsumed: src.proteinConsumed,
            carbsConsumed: src.carbsConsumed,
            fatConsumed: src.fatConsumed,
            fiberConsumed: src.fiberConsumed,
            micronutrientsConsumed: copiedMicros,
            clientUpdatedAt: now,
          },
          include: {
            foodItem: true,
            mealSlot: true,
            recipe: true,
          },
        });
        created.push(copy);
      }
      return created;
    });

    return {
      copiedCount: logs.length,
      logs,
    };
  }

  async remove(userId: string, id: string) {
    const log = await this.prisma.nutritionLog.findUnique({ where: { id } });
    if (!log || log.deletedAt) throw new NotFoundException('Log pasto non trovato.');
    if (log.userId !== userId) throw new ForbiddenException('Non autorizzato.');

    return this.prisma.nutritionLog.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }
}
