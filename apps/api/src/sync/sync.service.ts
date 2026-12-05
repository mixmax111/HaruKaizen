import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { MutationType, OfflineMutationDto } from './dto/batch-sync.dto.js';
import { DocumentCategory, getCalorieEstimateEligibility, isEligibleForCalorieEstimate, resolveUserWeightKg } from '@harukaizen/shared';
import {
  calculateWorkoutExpenditure,
  BiomechanicalSetInput,
} from '../workout/expenditure/biomechanical-expenditure.js';

export interface MutationResult {
  id: string;
  status: 'SYNCED' | 'ALREADY_SYNCED' | 'FAILED' | 'REJECTED_STALE';
  serverId?: string;
  winner?: any;
  error?: string;
}

export interface BatchSyncResponse {
  results: MutationResult[];
  syncedAt: string;
}

export interface PullSyncChanges {
  measurements: any[];
  workoutPlans: any[];
  workoutLogs: any[];
  mealSlots: any[];
  foodItems: any[];
  recipes: any[];
  nutritionLogs: any[];
  settings: any | null;
}

export interface PullSyncResponse {
  serverTimestamp: string;
  changes: PullSyncChanges;
}

const INITIAL_PULL_WINDOW_DAYS = 90;

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Restituisce snapshot iniziale (ultimi 90 giorni per log/misurazioni) oppure delta incrementale
   * strettamente successivo a `since`, includendo eventuali tombstone (`deletedAt != null`).
   */
  async pullChanges(userId: string, since?: string): Promise<PullSyncResponse> {
    const serverTimestamp = new Date().toISOString();

    let sinceDate: Date | null = null;
    if (since !== undefined) {
      const parsed = new Date(since);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('Parametro since non valido (atteso ISO-8601).');
      }
      sinceDate = parsed;
    }

    const deltaFilter = sinceDate
      ? {
          OR: [
            { updatedAt: { gt: sinceDate } },
            { createdAt: { gt: sinceDate } },
            { deletedAt: { gt: sinceDate } },
          ],
        }
      : null;

    const initialCutoff = new Date(Date.now() - INITIAL_PULL_WINDOW_DAYS * 24 * 60 * 60 * 1000);

    const [
      measurements,
      workoutPlans,
      workoutLogs,
      mealSlots,
      foodItems,
      recipes,
      nutritionLogs,
      rawSettings,
    ] = await Promise.all([
      this.prisma.measurement.findMany({
        where: deltaFilter
          ? { userId, ...deltaFilter }
          : { userId, deletedAt: null, recordedAt: { gte: initialCutoff } },
        orderBy: deltaFilter ? { updatedAt: 'asc' } : [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.workoutPlan.findMany({
        where: deltaFilter ? { userId, ...deltaFilter } : { userId, deletedAt: null },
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
        orderBy: deltaFilter ? { updatedAt: 'asc' } : { createdAt: 'desc' },
      }),
      this.prisma.workoutLog.findMany({
        where: deltaFilter
          ? { userId, ...deltaFilter }
          : { userId, deletedAt: null, date: { gte: initialCutoff } },
        include: {
          logExercises: {
            include: {
              logSets: {
                orderBy: { orderIndex: 'asc' },
              },
            },
          },
        },
        orderBy: deltaFilter ? { updatedAt: 'asc' } : { createdAt: 'desc' },
      }),
      this.prisma.mealSlot.findMany({
        where: deltaFilter ? { userId, ...deltaFilter } : { userId, deletedAt: null },
        orderBy: deltaFilter ? { updatedAt: 'asc' } : { slotOrder: 'asc' },
      }),
      this.prisma.foodItem.findMany({
        where: deltaFilter ? { userId, ...deltaFilter } : { userId, deletedAt: null },
        orderBy: deltaFilter ? { updatedAt: 'asc' } : { updatedAt: 'desc' },
      }),
      this.prisma.recipe.findMany({
        where: deltaFilter ? { userId, ...deltaFilter } : { userId, deletedAt: null },
        include: {
          ingredients: {
            include: { foodItem: true },
          },
        },
        orderBy: deltaFilter ? { updatedAt: 'asc' } : { createdAt: 'desc' },
      }),
      this.prisma.nutritionLog.findMany({
        where: deltaFilter
          ? { userId, ...deltaFilter }
          : { userId, deletedAt: null, loggedAt: { gte: initialCutoff } },
        include: {
          foodItem: true,
          mealSlot: true,
          recipe: true,
        },
        orderBy: deltaFilter ? { updatedAt: 'asc' } : { loggedAt: 'desc' },
      }),
      sinceDate
        ? this.prisma.userSettings.findFirst({
            where: { userId, updatedAt: { gt: sinceDate } },
          })
        : this.prisma.userSettings.findUnique({
            where: { userId },
          }),
    ]);

    let settings: Record<string, any> | null = null;
    if (rawSettings) {
      const { llmApiKey, ...safeSettings } = rawSettings as Record<string, any>;
      settings = {
        ...safeSettings,
        hasApiKey: Boolean(llmApiKey),
      };
    }

    return {
      serverTimestamp,
      changes: {
        measurements,
        workoutPlans,
        workoutLogs,
        mealSlots,
        foodItems,
        recipes,
        nutritionLogs,
        settings,
      },
    };
  }

  /**
   * Limita clientUpdatedAt a serverNow + 5 minuti (clock skew guard).
   */
  private clampClientUpdatedAt(clientUpdatedAt?: string | Date | null): Date {
    const now = new Date();
    const maxFuture = new Date(now.getTime() + 5 * 60 * 1000);
    if (!clientUpdatedAt) return now;

    const parsed = new Date(clientUpdatedAt);
    if (isNaN(parsed.getTime())) return now;
    return parsed.getTime() > maxFuture.getTime() ? maxFuture : parsed;
  }

  private getMutationDependencyWeight(type: MutationType): number {
    switch (type) {
      case MutationType.CREATE_MEAL_SLOT:
      case MutationType.CREATE_FOOD_ITEM:
        return 1;
      case MutationType.CREATE_MEASUREMENT:
        return 2;
      case MutationType.CREATE_RECIPE:
        return 3;
      case MutationType.CREATE_NUTRITION_LOG:
      case MutationType.CREATE_WORKOUT_LOG:
      case MutationType.CREATE_DOCUMENT_TEXT:
      default:
        return 4;
    }
  }

  /**
   * Elabora in modo sequenziale, atomico per dipendenze e idempotente il batch di mutazioni offline.
   */
  async processBatchSync(userId: string, mutations: OfflineMutationDto[]): Promise<BatchSyncResponse> {
    const results: MutationResult[] = [];

    // Ordina rispettando le dipendenze (MealSlot/FoodItem prima di Recipe e Log)
    // A parità di peso, rispetta l'ordine cronologico
    const sortedMutations = [...mutations].sort((a, b) => {
      const weightA = this.getMutationDependencyWeight(a.type);
      const weightB = this.getMutationDependencyWeight(b.type);
      if (weightA !== weightB) {
        return weightA - weightB;
      }
      return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    });

    for (const mutation of sortedMutations) {
      try {
        const result = await this.processSingleMutation(userId, mutation);
        results.push(result);
      } catch (err: any) {
        this.logger.error(`Fallimento sincronizzazione per mutazione ${mutation.id}: ${err.message}`);
        results.push({
          id: mutation.id,
          status: 'FAILED',
          error: err.message || 'Errore generico durante l\'elaborazione della mutazione',
        });
      }
    }

    return {
      results,
      syncedAt: new Date().toISOString(),
    };
  }

  private async processSingleMutation(userId: string, mutation: OfflineMutationDto): Promise<MutationResult> {
    const clientSideId = mutation.id.trim();
    const safeClientUpdatedAt = this.clampClientUpdatedAt(mutation.timestamp);

    switch (mutation.type) {
      case MutationType.CREATE_MEAL_SLOT: {
        const existing = await this.prisma.mealSlot.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (existing) {
          if (existing.clientUpdatedAt && safeClientUpdatedAt < existing.clientUpdatedAt) {
            return { id: clientSideId, status: 'REJECTED_STALE', winner: existing };
          }
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existing.id };
        }

        const p = mutation.payload;
        const cleanName = String(p.name || 'Slot Pasto').trim();

        // Controllo collisione nomi: se due dispositivi offline creano gli stessi slot predefiniti,
        // uniscili per nome invece di creare duplicati "Nome (1)"
        const DEFAULT_SLOT_NAMES = ['colazione', 'pranzo', 'cena', 'spuntini', 'spuntino', 'pre-workout'];
        const sameName = await this.prisma.mealSlot.findFirst({
          where: {
            userId,
            deletedAt: null,
            name: { equals: cleanName, mode: 'insensitive' },
          },
        });

        if (sameName && DEFAULT_SLOT_NAMES.includes(cleanName.toLowerCase())) {
          return { id: clientSideId, status: 'SYNCED', serverId: sameName.id };
        }

        const created = await this.prisma.mealSlot.create({
          data: {
            userId,
            clientSideId,
            name: sameName ? `${cleanName} (1)` : cleanName,
            slotOrder: p.slotOrder !== undefined ? Number(p.slotOrder) : 0,
            clientUpdatedAt: safeClientUpdatedAt,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      case MutationType.CREATE_FOOD_ITEM: {
        const existing = await this.prisma.foodItem.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (existing) {
          if (existing.clientUpdatedAt && safeClientUpdatedAt < existing.clientUpdatedAt) {
            return { id: clientSideId, status: 'REJECTED_STALE', winner: existing };
          }
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existing.id };
        }

        const p = mutation.payload;

        // Risoluzione flessibile basedOnId per copie CoW create offline
        let resolvedBasedOnId = p.basedOnId || null;
        if (!resolvedBasedOnId && p.basedOnExternalId) {
          const globalRef = await this.prisma.foodItem.findFirst({
            where: {
              userId: null,
              externalId: String(p.basedOnExternalId).trim(),
              deletedAt: null,
            },
          });
          resolvedBasedOnId = globalRef?.id || null;
        }

        const created = await this.prisma.foodItem.create({
          data: {
            userId,
            clientSideId,
            name: String(p.name || 'Alimento').trim(),
            barcode: p.barcode ? String(p.barcode).trim() : null,
            calories100g: Number(p.calories100g || p.calories || 0),
            protein100g: Number(p.protein100g || p.protein || 0),
            carbs100g: Number(p.carbs100g || p.carbs || 0),
            fat100g: Number(p.fat100g || p.fat || 0),
            fiber100g: p.fiber100g !== undefined && p.fiber100g !== null ? Number(p.fiber100g) : null,
            sodium100g: p.sodium100g !== undefined && p.sodium100g !== null ? Number(p.sodium100g) : null,
            servingSizeG: p.servingSizeG !== undefined && p.servingSizeG !== null ? Number(p.servingSizeG) : null,
            isVerified: false,
            isUserEdited: true,
            basedOnId: resolvedBasedOnId,
            source: p.source || 'LOCAL',
            externalId: p.externalId || p.barcode || null,
            clientUpdatedAt: safeClientUpdatedAt,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      case MutationType.CREATE_RECIPE: {
        const existing = await this.prisma.recipe.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (existing) {
          if (existing.clientUpdatedAt && safeClientUpdatedAt < existing.clientUpdatedAt) {
            return { id: clientSideId, status: 'REJECTED_STALE', winner: existing };
          }
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existing.id };
        }

        const p = mutation.payload;
        const rawIngredients = Array.isArray(p.ingredients) ? p.ingredients : [];

        // Risolve gli ingredienti: possono puntare a foodItemId o foodItemClientSideId
        const created = await this.prisma.$transaction(async (tx) => {
          const recipe = await tx.recipe.create({
            data: {
              userId,
              clientSideId,
              name: String(p.name || 'Ricetta').trim(),
              defaultServings: p.defaultServings ? Number(p.defaultServings) : 1,
              finishedWeightG: p.finishedWeightG ? Number(p.finishedWeightG) : null,
              notes: p.notes ? String(p.notes) : null,
              clientUpdatedAt: safeClientUpdatedAt,
            },
          });

          for (const ing of rawIngredients) {
            let targetFoodItemId: string | undefined;

            if (ing.foodItemId) {
              const food = await tx.foodItem.findFirst({
                where: {
                  id: String(ing.foodItemId),
                  deletedAt: null,
                  OR: [{ userId }, { userId: null }],
                },
              });
              if (!food) {
                throw new ForbiddenException(
                  `Alimento non trovato o non autorizzato per la ricetta (${ing.foodItemId}).`,
                );
              }
              targetFoodItemId = food.id;
            } else if (ing.foodItemClientSideId) {
              const localFood = await tx.foodItem.findUnique({
                where: {
                  userId_clientSideId: {
                    userId,
                    clientSideId: String(ing.foodItemClientSideId),
                  },
                },
              });
              if (!localFood || localFood.deletedAt) {
                throw new BadRequestException(
                  `Ingrediente foodItemClientSideId non risolto: ${ing.foodItemClientSideId}`,
                );
              }
              targetFoodItemId = localFood.id;
            } else {
              throw new BadRequestException(
                'Ingrediente ricetta privo di foodItemId o foodItemClientSideId.',
              );
            }

            await tx.recipeIngredient.create({
              data: {
                recipeId: recipe.id,
                foodItemId: targetFoodItemId,
                quantity: Number(ing.quantity || 100),
                unit: ing.unit || 'g',
              },
            });
          }

          return recipe;
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      case MutationType.CREATE_MEASUREMENT: {
        const existing = await this.prisma.measurement.findUnique({
          where: { clientSideId },
        });

        if (existing) {
          if (existing.userId !== userId) {
            throw new ConflictException('Conflitto clientSideId: misurazione già associata a un altro utente.');
          }
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existing.id };
        }

        const p = mutation.payload;
        const recordedAt = p.recordedAt || p.date ? new Date(p.recordedAt || p.date) : new Date(mutation.timestamp);

        const created = await this.prisma.measurement.create({
          data: {
            clientSideId,
            userId,
            recordedAt,
            weightKg: Number(p.weightKg),
            bodyFatPercentage: p.bodyFatPercentage ? Number(p.bodyFatPercentage) : null,
            waistCm: p.waistCm ? Number(p.waistCm) : null,
            chestCm: p.chestCm ? Number(p.chestCm) : null,
            armsCm: p.armsCm ? Number(p.armsCm) : null,
            legsCm: p.legsCm ? Number(p.legsCm) : null,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      case MutationType.CREATE_NUTRITION_LOG: {
        const existing = await this.prisma.nutritionLog.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (existing) {
          if (existing.clientUpdatedAt && safeClientUpdatedAt < existing.clientUpdatedAt) {
            return { id: clientSideId, status: 'REJECTED_STALE', winner: existing };
          }
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existing.id };
        }

        const p = mutation.payload;
        const loggedAt = p.loggedAt || p.date ? new Date(p.loggedAt || p.date) : new Date(mutation.timestamp);

        // Risoluzione flessibile FoodItem (via id, clientSideId o (source, externalId))
        let resolvedFoodItemId: string | undefined;
        if (p.foodItemId) {
          const food = await this.prisma.foodItem.findFirst({
            where: {
              id: String(p.foodItemId),
              deletedAt: null,
              OR: [{ userId }, { userId: null }],
            },
          });
          if (!food) {
            throw new ForbiddenException(`Alimento non trovato o non autorizzato (${p.foodItemId}).`);
          }
          resolvedFoodItemId = food.id;
        } else if (p.foodItemClientSideId) {
          const food = await this.prisma.foodItem.findUnique({
            where: {
              userId_clientSideId: {
                userId,
                clientSideId: p.foodItemClientSideId,
              },
            },
          });
          if (!food || food.deletedAt) {
            throw new BadRequestException(`Alimento offline non trovato (${p.foodItemClientSideId}).`);
          }
          resolvedFoodItemId = food.id;
        } else if ((p.source || p.externalSource) && (p.externalId || p.barcode)) {
          const source = p.source || p.externalSource || 'OPEN_FOOD_FACTS';
          const externalId = String(p.externalId || p.barcode).trim();
          const globalFood = await this.prisma.foodItem.findFirst({
            where: {
              source,
              externalId,
              userId: null,
              deletedAt: null,
            },
          });
          resolvedFoodItemId = globalFood?.id;
        }

        // Risoluzione flessibile MealSlot
        let resolvedMealSlotId: string | undefined;
        if (p.mealSlotId) {
          const slot = await this.prisma.mealSlot.findFirst({
            where: {
              id: String(p.mealSlotId),
              userId,
              deletedAt: null,
            },
          });
          if (!slot) {
            throw new ForbiddenException(`Slot pasto non trovato o non autorizzato (${p.mealSlotId}).`);
          }
          resolvedMealSlotId = slot.id;
        } else if (p.mealSlotClientSideId) {
          const slot = await this.prisma.mealSlot.findUnique({
            where: {
              userId_clientSideId: {
                userId,
                clientSideId: p.mealSlotClientSideId,
              },
            },
          });
          if (!slot || slot.deletedAt) {
            throw new BadRequestException(`Slot pasto offline non trovato (${p.mealSlotClientSideId}).`);
          }
          resolvedMealSlotId = slot.id;
        }

        // Risoluzione flessibile Recipe
        let resolvedRecipeId: string | undefined;
        if (p.recipeId) {
          const recipe = await this.prisma.recipe.findFirst({
            where: {
              id: String(p.recipeId),
              userId,
              deletedAt: null,
            },
          });
          if (!recipe) {
            throw new ForbiddenException(`Ricetta non trovata o non autorizzata (${p.recipeId}).`);
          }
          resolvedRecipeId = recipe.id;
        } else if (p.recipeClientSideId) {
          const recipe = await this.prisma.recipe.findUnique({
            where: {
              userId_clientSideId: {
                userId,
                clientSideId: p.recipeClientSideId,
              },
            },
          });
          if (!recipe || recipe.deletedAt) {
            throw new BadRequestException(`Ricetta offline non trovata (${p.recipeClientSideId}).`);
          }
          resolvedRecipeId = recipe.id;
        }

        const toOptionalFiniteNumber = (val: unknown): number | null => {
          if (val === undefined || val === null || val === '') return null;
          const num = Number(val);
          return Number.isFinite(num) ? num : null;
        };

        const created = await this.prisma.nutritionLog.create({
          data: {
            clientSideId,
            userId,
            loggedAt,
            entryType: p.entryType || (resolvedRecipeId ? 'RECIPE' : resolvedFoodItemId ? 'FOOD_ITEM' : 'QUICK_ADD'),
            foodItemId: resolvedFoodItemId,
            mealSlotId: resolvedMealSlotId,
            recipeId: resolvedRecipeId,
            mealType: p.mealType || 'SNACK',
            customFoodName: p.foodName || p.customFoodName || 'Pasto Offline',
            recipeNameSnapshot: p.recipeNameSnapshot,
            quantityG: Number(p.quantityG || 100),
            caloriesConsumed: Number(p.caloriesConsumed || p.calories || 0),
            proteinConsumed: toOptionalFiniteNumber(p.proteinConsumed),
            carbsConsumed: toOptionalFiniteNumber(p.carbsConsumed),
            fatConsumed: toOptionalFiniteNumber(p.fatConsumed),
            fiberConsumed: toOptionalFiniteNumber(p.fiberConsumed),
            clientUpdatedAt: safeClientUpdatedAt,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      case MutationType.CREATE_WORKOUT_LOG: {
        const existing = await this.prisma.workoutLog.findUnique({
          where: { clientSideId },
        });

        if (existing) {
          if (existing.userId !== userId) {
            throw new ConflictException('Conflitto clientSideId: workout log già associato a un altro utente.');
          }
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existing.id };
        }

        const p = mutation.payload;
        const startedAt = p.startedAt || p.date ? new Date(p.startedAt || p.date) : new Date(mutation.timestamp);
        const finishedAt = p.finishedAt ? new Date(p.finishedAt) : new Date(startedAt.getTime() + 60 * 60 * 1000);

        // Risoluzione a cascata del peso corporeo (offline sync):
        // 1. Ultima misurazione storica con recordedAt <= startedAt
        let measurement = await this.prisma.measurement.findFirst({
          where: {
            userId,
            deletedAt: null,
            recordedAt: { lte: startedAt },
          },
          orderBy: { recordedAt: 'desc' },
        });

        // 2. Se assente, peso attuale dal profilo utente (ultima misurazione in assoluto)
        if (!measurement) {
          measurement = await this.prisma.measurement.findFirst({
            where: {
              userId,
              deletedAt: null,
            },
            orderBy: { recordedAt: 'desc' },
          });
        }

        // Risoluzione deterministica pura tramite motore condiviso packages/shared
        const weightResolution = resolveUserWeightKg({
          measurements: measurement ? [measurement] : [],
          workoutDate: startedAt,
        });
        const userWeightKg = weightResolution.weightKg;

        if (weightResolution.weightWarning) {
          this.logger.warn(`Offline sync: ${weightResolution.weightWarning} (>90 giorni) per utente ${userId}`);
        }

        // Clamping non-critical fields con warning nel logger (per non bloccare sync utente)
        const clamp = (val: number | null | undefined, min: number, max: number, field: string): number | null => {
          if (val === undefined || val === null || !Number.isFinite(val)) return null;
          if (val < min) {
            this.logger.warn(`Offline sync clamped ${field} from ${val} to min ${min} for user ${userId}`);
            return min;
          }
          if (val > max) {
            this.logger.warn(`Offline sync clamped ${field} from ${val} to max ${max} for user ${userId}`);
            return max;
          }
          return val;
        };

        const hasValidDurationMinutes =
          p.durationMinutes !== undefined &&
          p.durationMinutes !== null &&
          p.durationMinutes !== '' &&
          Number.isFinite(Number(p.durationMinutes));
        const clampedDurationMinutes = hasValidDurationMinutes
          ? clamp(Math.round(Number(p.durationMinutes)), 1, 1440, 'durationMinutes')
          : null;

        const diffMinutesRaw = Math.round((finishedAt.getTime() - startedAt.getTime()) / 60000);
        const rawWallClock =
          clampedDurationMinutes ??
          (Number.isFinite(diffMinutesRaw) ? Math.max(1, Math.min(1440, diffMinutesRaw)) : 60);

        const ALLOWED_SET_TYPES = ['WARMUP', 'WORKING', 'DROPSET', 'FAILURE'];
        const exercises = Array.isArray(p.exercises) ? p.exercises : [];
        const processedExercises: Array<{
          exName: string;
          isSkipped: boolean;
          sets: Array<{
            orderIndex: number;
            setType: string;
            repsCompleted: number | null;
            weightKg: number | null;
            rpe: number | null;
          }>;
        }> = [];

        const flattenedSets: BiomechanicalSetInput[] = [];

        for (let exIdx = 0; exIdx < exercises.length; exIdx++) {
          const exData = exercises[exIdx];
          const exName = (exData.exerciseName || exData.name || 'Esercizio').trim();
          const isSkipped = Boolean(exData.isSkipped);
          const rawSets = Array.isArray(exData.sets) ? exData.sets : [];
          const clampedSets: Array<{
            orderIndex: number;
            setType: string;
            repsCompleted: number | null;
            weightKg: number | null;
            rpe: number | null;
          }> = [];

          for (let sIdx = 0; sIdx < rawSets.length; sIdx++) {
            const s = rawSets[sIdx];

            let setType = s.setType ? String(s.setType).toUpperCase() : 'WORKING';
            if (setType === 'DROP') {
              this.logger.warn(`Offline sync mapped legacy setType "DROP" to DROPSET for user ${userId}`);
              setType = 'DROPSET';
            } else if (!ALLOWED_SET_TYPES.includes(setType)) {
              this.logger.warn(`Offline sync mapped invalid setType "${s.setType}" to WORKING for user ${userId}`);
              setType = 'WORKING';
            }

            const rawOrder = s.orderIndex !== undefined && s.orderIndex !== null ? Number(s.orderIndex) : sIdx + 1;
            const orderIndex = clamp(rawOrder, 1, 100, `set[${exIdx},${sIdx}].orderIndex`) ?? sIdx + 1;

            const repsCompleted = s.repsCompleted !== undefined && s.repsCompleted !== null
              ? clamp(Number(s.repsCompleted), 0, 500, `set[${exIdx},${sIdx}].repsCompleted`)
              : null;

            const weightKg = s.weightKg !== undefined && s.weightKg !== null
              ? clamp(Number(s.weightKg), 0, 1000, `set[${exIdx},${sIdx}].weightKg`)
              : null;

            const rpe = s.rpe !== undefined && s.rpe !== null
              ? clamp(Number(s.rpe), 1, 10, `set[${exIdx},${sIdx}].rpe`)
              : null;

            clampedSets.push({
              orderIndex,
              setType,
              repsCompleted,
              weightKg,
              rpe,
            });

            if (!isSkipped) {
              flattenedSets.push({
                setType,
                repsCompleted,
                weightKg,
                rpe,
                exerciseName: exName,
              });
            }
          }

          processedExercises.push({
            exName,
            isSkipped,
            sets: clampedSets,
          });
        }

        const expenditure = calculateWorkoutExpenditure({
          sets: flattenedSets,
          userWeightKg: userWeightKg ?? undefined,
          wallClockDurationMinutes: rawWallClock,
        });

        const finalDurationMinutes = clampedDurationMinutes ?? expenditure.finalDurationMinutes;

        // Tutela fisiologica: se età sconosciuta (birthDate == null), minorenne (<18) o peso sconosciuto => stima MET adulti bloccata
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          select: { birthDate: true },
        });

        const eligibility = getCalorieEstimateEligibility({
          birthDate: user?.birthDate,
          weightKg: userWeightKg,
          referenceDate: startedAt,
        });
        const isEligibleForAutoCalories = isEligibleForCalorieEstimate(eligibility);

        const rawManualCalories = p.manualCaloriesBurned !== undefined && p.manualCaloriesBurned !== null
          ? Number(p.manualCaloriesBurned)
          : null;
        const clampedManualCalories = rawManualCalories !== null
          ? clamp(rawManualCalories, 0, 10000, 'manualCaloriesBurned')
          : null;

        const hasValidCaloriesBurned =
          p.caloriesBurned !== undefined &&
          p.caloriesBurned !== null &&
          p.caloriesBurned !== '' &&
          Number.isFinite(Number(p.caloriesBurned));
        const clampedCaloriesBurned = hasValidCaloriesBurned
          ? clamp(Number(p.caloriesBurned), 0, 10000, 'caloriesBurned')
          : null;

        let finalCalories: number | null = null;
        let finalGrossCalories: number | null = null;
        let calorieModelVersion = 1;

        if (clampedManualCalories !== null) {
          finalCalories = clampedManualCalories;
          finalGrossCalories = null;
          calorieModelVersion = 2;
        } else if (isEligibleForAutoCalories) {
          finalCalories = clampedCaloriesBurned !== null ? clampedCaloriesBurned : expenditure.caloriesBurned;
          finalGrossCalories = expenditure.grossCaloriesBurned;
          calorieModelVersion = 2;
        } else {
          finalCalories = null;
          finalGrossCalories = null;
        }

        const created = await this.prisma.$transaction(async (tx) => {
          const log = await tx.workoutLog.create({
            data: {
              clientSideId,
              userId,
              dayNameSnapshot: p.dayNameSnapshot || p.workoutName || 'Allenamento Offline',
              startedAt,
              finishedAt,
              durationMinutes: finalDurationMinutes,
              caloriesBurned: finalCalories,
              grossCaloriesBurned: finalGrossCalories,
              calorieModelVersion,
              manualCaloriesBurned: clampedManualCalories ?? undefined,
            },
          });

          for (let exIdx = 0; exIdx < processedExercises.length; exIdx++) {
            const exData = processedExercises[exIdx];
            const logEx = await tx.workoutLogExercise.create({
              data: {
                workoutLogId: log.id,
                exerciseNameSnapshot: exData.exName,
                isSkipped: exData.isSkipped,
              },
            });

            for (let sIdx = 0; sIdx < exData.sets.length; sIdx++) {
              const setData = exData.sets[sIdx];
              await tx.workoutLogSet.create({
                data: {
                  clientSideId: `${clientSideId}_set_${exIdx}_${sIdx}`,
                  workoutLogExerciseId: logEx.id,
                  orderIndex: setData.orderIndex,
                  setType: setData.setType as any,
                  weightKg: setData.weightKg,
                  repsCompleted: setData.repsCompleted,
                  rpe: setData.rpe,
                },
              });
            }
          }

          return log;
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      case MutationType.CREATE_DOCUMENT_TEXT: {
        const existing = await this.prisma.userDocument.findUnique({
          where: { clientSideId },
        });

        if (existing) {
          if (existing.userId !== userId) {
            throw new ConflictException('Conflitto clientSideId: documento già associato a un altro utente.');
          }
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existing.id };
        }

        const p = mutation.payload;
        const text = String(p.extractedMarkdown || p.content || '').trim();
        const tokenEstimate = Math.ceil(text.length / 4);

        const created = await this.prisma.userDocument.create({
          data: {
            clientSideId,
            userId,
            title: p.title || 'Documento Offline',
            category: p.category || DocumentCategory.OTHER,
            originalFilename: p.originalFilename || 'offline_document.md',
            mimeType: p.mimeType || 'text/markdown',
            extractedMarkdown: text,
            tokenEstimate,
            isActiveInRag: p.isActiveInRag !== false,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      default:
        throw new Error(`Tipo di mutazione non supportato: ${mutation.type}`);
    }
  }
}
