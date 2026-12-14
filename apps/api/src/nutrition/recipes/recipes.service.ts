import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  calculateRecipeNutrition,
  calculatePortionSnapshot,
  normalizeMicronutrients,
  scaleMicronutrientsForGrams,
  RecipeIngredientInput,
  type MicronutrientKey,
  type MicronutrientMap,
} from '@harukaizen/shared';
import {
  CreateRecipeDto,
  UpdateRecipeDto,
  LogRecipeDto,
} from './dto/recipe.dto.js';

@Injectable()
export class RecipesService {
  constructor(private readonly prisma: PrismaService) {}

  private clampClientUpdatedAt(clientUpdatedAt?: string | Date | null): Date {
    const now = new Date();
    const maxFuture = new Date(now.getTime() + 5 * 60 * 1000);
    if (!clientUpdatedAt) return now;

    const parsed = new Date(clientUpdatedAt);
    if (isNaN(parsed.getTime())) return now;
    return parsed.getTime() > maxFuture.getTime() ? maxFuture : parsed;
  }

  /**
   * Mappa gli ingredienti da database nel formato atteso dal motore di calcolo condiviso.
   */
  private formatIngredientsForCalculation(
    ingredients: Array<{
      foodItemId: string;
      quantity: number;
      unit: string;
      foodItem: {
        id: string;
        name: string;
        calories100g: number;
        protein100g: number;
        carbs100g: number;
        fat100g: number;
        fiber100g: number | null;
        sodium100g: number | null;
        servingSizeG: number | null;
      };
    }>
  ): RecipeIngredientInput[] {
    return ingredients.map((ing) => ({
      foodItemId: ing.foodItemId,
      foodItemName: ing.foodItem.name,
      quantity: ing.quantity,
      unit: ing.unit,
      densityGPerMl: 1.0,
      servingSizeG: ing.foodItem.servingSizeG,
      calories100g: ing.foodItem.calories100g,
      protein100g: ing.foodItem.protein100g,
      carbs100g: ing.foodItem.carbs100g,
      fat100g: ing.foodItem.fat100g,
      fiber100g: ing.foodItem.fiber100g,
      sodium100g: ing.foodItem.sodium100g,
    }));
  }

  async list(userId: string) {
    const recipes = await this.prisma.recipe.findMany({
      where: { userId, deletedAt: null },
      include: {
        ingredients: {
          include: { foodItem: true },
        },
        _count: {
          select: { ingredients: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return recipes.map((r) => {
      const formatted = this.formatIngredientsForCalculation(r.ingredients);
      const calculated = calculateRecipeNutrition({
        ingredients: formatted,
        defaultServings: r.defaultServings,
        finishedWeightG: r.finishedWeightG,
      });

      const ingredientsCount = r._count?.ingredients ?? r.ingredients.length;

      return {
        id: r.id,
        clientSideId: r.clientSideId,
        name: r.name,
        notes: r.notes,
        defaultServings: r.defaultServings,
        finishedWeightG: r.finishedWeightG,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        _count: { ingredients: ingredientsCount },
        ingredientsCount,
        calculation: calculated,
      };
    });
  }

  async findById(userId: string, id: string) {
    const recipe = await this.prisma.recipe.findUnique({
      where: { id },
      include: {
        ingredients: {
          include: { foodItem: true },
        },
      },
    });

    if (!recipe || recipe.deletedAt) {
      throw new NotFoundException('Ricetta non trovata.');
    }
    if (recipe.userId !== userId) {
      throw new ForbiddenException('Non autorizzato alla visualizzazione della ricetta.');
    }

    const formatted = this.formatIngredientsForCalculation(recipe.ingredients);
    const calculated = calculateRecipeNutrition({
      ingredients: formatted,
      defaultServings: recipe.defaultServings,
      finishedWeightG: recipe.finishedWeightG,
    });

    return {
      ...recipe,
      calculation: calculated,
    };
  }

  async create(userId: string, dto: CreateRecipeDto) {
    const safeTime = this.clampClientUpdatedAt(dto.clientUpdatedAt);

    // Idempotenza se clientSideId presente
    if (dto.clientSideId) {
      const existing = await this.prisma.recipe.findUnique({
        where: {
          userId_clientSideId: {
            userId,
            clientSideId: dto.clientSideId,
          },
        },
        include: { ingredients: { include: { foodItem: true } } },
      });

      if (existing) {
        if (existing.clientUpdatedAt && safeTime < existing.clientUpdatedAt) {
          return { status: 'REJECTED_STALE', winner: existing };
        }
        // Se più recente, aggiorna
        return this.update(userId, existing.id, {
          name: dto.name,
          defaultServings: dto.defaultServings,
          finishedWeightG: dto.finishedWeightG,
          notes: dto.notes,
          clientUpdatedAt: dto.clientUpdatedAt,
          ingredients: dto.ingredients,
        });
      }
    }

    if (!dto.ingredients || dto.ingredients.length === 0) {
      throw new BadRequestException('Una ricetta deve contenere almeno un ingrediente.');
    }

    // Verifica che tutti i foodItemId esistano e siano accessibili
    const distinctFoodItemIds = Array.from(new Set(dto.ingredients.map((i) => i.foodItemId)));
    const foodItems = await this.prisma.foodItem.findMany({
      where: {
        id: { in: distinctFoodItemIds },
        OR: [{ userId }, { userId: null }],
        deletedAt: null,
      },
    });

    if (foodItems.length !== distinctFoodItemIds.length) {
      throw new BadRequestException('Uno o più alimenti selezionati non sono validi o non appartengono all’utente.');
    }

    // Transazione atomica per ricetta + ingredienti
    const created = await this.prisma.$transaction(async (tx) => {
      const recipe = await tx.recipe.create({
        data: {
          userId,
          name: dto.name.trim(),
          defaultServings: dto.defaultServings ?? 1,
          finishedWeightG: dto.finishedWeightG,
          notes: dto.notes,
          clientSideId: dto.clientSideId,
          clientUpdatedAt: safeTime,
        },
      });

      await tx.recipeIngredient.createMany({
        data: dto.ingredients.map((ing) => ({
          recipeId: recipe.id,
          foodItemId: ing.foodItemId,
          quantity: ing.quantity,
          unit: ing.unit,
        })),
      });

      return tx.recipe.findUniqueOrThrow({
        where: { id: recipe.id },
        include: {
          ingredients: {
            include: { foodItem: true },
          },
        },
      });
    });

    const formatted = this.formatIngredientsForCalculation(created.ingredients);
    const calculation = calculateRecipeNutrition({
      ingredients: formatted,
      defaultServings: created.defaultServings,
      finishedWeightG: created.finishedWeightG,
    });

    return {
      status: 'APPLIED',
      data: {
        ...created,
        calculation,
      },
    };
  }

  async update(userId: string, id: string, dto: UpdateRecipeDto) {
    const existing = await this.prisma.recipe.findUnique({
      where: { id },
      include: { ingredients: true },
    });

    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Ricetta non trovata.');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('Non autorizzato alla modifica della ricetta.');
    }

    const safeTime = this.clampClientUpdatedAt(dto.clientUpdatedAt);
    if (existing.clientUpdatedAt && safeTime < existing.clientUpdatedAt) {
      return { status: 'REJECTED_STALE', winner: existing };
    }

    if (dto.ingredients) {
      if (dto.ingredients.length === 0) {
        throw new BadRequestException('Una ricetta non può avere 0 ingredienti.');
      }

      const distinctFoodItemIds = Array.from(new Set(dto.ingredients.map((i) => i.foodItemId)));
      const foodItems = await this.prisma.foodItem.findMany({
        where: {
          id: { in: distinctFoodItemIds },
          OR: [{ userId }, { userId: null }],
          deletedAt: null,
        },
      });

      if (foodItems.length !== distinctFoodItemIds.length) {
        throw new BadRequestException('Uno o più alimenti selezionati non sono validi o non appartengono all’utente.');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.recipe.update({
        where: { id },
        data: {
          name: dto.name?.trim() ?? existing.name,
          defaultServings: dto.defaultServings ?? existing.defaultServings,
          finishedWeightG:
            dto.finishedWeightG !== undefined ? dto.finishedWeightG : existing.finishedWeightG,
          notes: dto.notes !== undefined ? dto.notes : existing.notes,
          clientUpdatedAt: safeTime,
        },
      });

      if (dto.ingredients) {
        // Sostituzione atomica degli ingredienti
        await tx.recipeIngredient.deleteMany({ where: { recipeId: id } });
        await tx.recipeIngredient.createMany({
          data: dto.ingredients.map((ing) => ({
            recipeId: id,
            foodItemId: ing.foodItemId,
            quantity: ing.quantity,
            unit: ing.unit,
          })),
        });
      }

      return tx.recipe.findUniqueOrThrow({
        where: { id },
        include: {
          ingredients: {
            include: { foodItem: true },
          },
        },
      });
    });

    const formatted = this.formatIngredientsForCalculation(updated.ingredients);
    const calculation = calculateRecipeNutrition({
      ingredients: formatted,
      defaultServings: updated.defaultServings,
      finishedWeightG: updated.finishedWeightG,
    });

    return {
      status: 'APPLIED',
      data: {
        ...updated,
        calculation,
      },
    };
  }

  async delete(userId: string, id: string) {
    const existing = await this.prisma.recipe.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Ricetta non trovata.');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('Non autorizzato.');
    }

    await this.prisma.recipe.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    return { success: true, deletedRecipeId: id };
  }

  /**
   * Registra una ricetta nel diario alimentare (voce singola o esplosa).
   */
  async logRecipe(userId: string, dto: LogRecipeDto) {
    const recipe = await this.findById(userId, dto.recipeId);

    if (dto.mealSlotId) {
      const slot = await this.prisma.mealSlot.findUnique({ where: { id: dto.mealSlotId } });
      if (!slot || slot.deletedAt || slot.userId !== userId) {
        throw new BadRequestException('Slot pasto specificato non valido.');
      }
    }

    const loggedAt = dto.loggedAt ? new Date(dto.loggedAt) : new Date();

    // Calcolo porzione consumata
    const portion = calculatePortionSnapshot({
      recipeCalculation: recipe.calculation,
      portionType: dto.portionType,
      portionValue: dto.portionValue,
    });

    const ingredientMicros = recipe.calculation.ingredients.map((ing, idx) => {
      const rawIng =
        recipe.ingredients[idx]?.foodItemId === ing.foodItemId
          ? recipe.ingredients[idx]
          : recipe.ingredients.find((item) => item.foodItemId === ing.foodItemId);
      const per100g = normalizeMicronutrients(rawIng?.foodItem?.micronutrients);
      return scaleMicronutrientsForGrams(
        per100g,
        ing.computedWeightG * portion.portionRatio,
      );
    });

    if (dto.mode === 'SINGLE_ITEM') {
      const summedMicros: MicronutrientMap = {};
      for (const ingMicros of ingredientMicros) {
        if (!ingMicros) continue;
        for (const [key, val] of Object.entries(ingMicros)) {
          if (val !== undefined) {
            const k = key as MicronutrientKey;
            summedMicros[k] = (summedMicros[k] ?? 0) + val;
          }
        }
      }
      const normalizedTotalMicros = normalizeMicronutrients(summedMicros);
      const hasTotalMicros = Object.keys(normalizedTotalMicros).length > 0;

      const log = await this.prisma.nutritionLog.create({
        data: {
          userId,
          clientSideId: dto.clientSideId,
          mealSlotId: dto.mealSlotId,
          loggedAt,
          entryType: 'RECIPE',
          recipeId: recipe.id,
          recipeNameSnapshot: recipe.name,
          customFoodName: recipe.name,
          mealType: 'LUNCH', // fallback legacy
          quantityG: portion.consumedGrams,
          caloriesConsumed: portion.snapshot.caloriesConsumed,
          proteinConsumed: portion.snapshot.proteinConsumed,
          carbsConsumed: portion.snapshot.carbsConsumed,
          fatConsumed: portion.snapshot.fatConsumed,
          fiberConsumed: portion.snapshot.fiberConsumed,
          ...(hasTotalMicros && {
            micronutrientsConsumed: normalizedTotalMicros as Prisma.InputJsonValue,
          }),
        },
        include: { mealSlot: true },
      });

      return { mode: 'SINGLE_ITEM', logs: [log] };
    } else {
      // Modalità EXPLODED: crea N record separati, uno per ingrediente proporzionato
      const createdLogs = await this.prisma.$transaction(
        recipe.calculation.ingredients.map((ing, idx) => {
          const ingQuantityG = Math.round(ing.computedWeightG * portion.portionRatio * 10) / 10;
          const ingCalories = Math.round(ing.calories * portion.portionRatio);
          const ingProtein = Math.round(ing.protein * portion.portionRatio * 10) / 10;
          const ingCarbs = Math.round(ing.carbs * portion.portionRatio * 10) / 10;
          const ingFat = Math.round(ing.fat * portion.portionRatio * 10) / 10;
          const ingFiber =
            ing.fiber !== null ? Math.round(ing.fiber * portion.portionRatio * 10) / 10 : null;
          const ingMicros = ingredientMicros[idx];

          return this.prisma.nutritionLog.create({
            data: {
              userId,
              mealSlotId: dto.mealSlotId,
              loggedAt,
              entryType: 'FOOD_ITEM',
              foodItemId: ing.foodItemId,
              customFoodName: ing.foodItemName || 'Ingrediente Ricetta',
              recipeId: recipe.id,
              recipeNameSnapshot: recipe.name,
              mealType: 'LUNCH',
              quantityG: ingQuantityG,
              caloriesConsumed: ingCalories,
              proteinConsumed: ingProtein,
              carbsConsumed: ingCarbs,
              fatConsumed: ingFat,
              fiberConsumed: ingFiber,
              ...(ingMicros && {
                micronutrientsConsumed: ingMicros as Prisma.InputJsonValue,
              }),
            },
          });
        })
      );

      return { mode: 'EXPLODED', logs: createdLogs };
    }
  }
}

