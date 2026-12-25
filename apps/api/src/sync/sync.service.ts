import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { MutationType, OfflineMutationDto } from './dto/batch-sync.dto.js';
import {
  CoachTone,
  DocumentCategory,
  HYDRATION_LIMITS,
  Sex,
  calculateAdaptiveTdee,
  calculateAge,
  getCalorieEstimateEligibility,
  isEligibleForCalorieEstimate,
  isExperienceMode,
  normalizeExerciseBlocks,
  normalizeGymPlatePreferences,
  normalizeMicronutrients,
  normalizeTargetModeSettings,
  parseAnatomicalMuscleGroup,
  resolveExerciseMuscles,
  resolveMuscleVolumeThresholds,
  resolveUserWeightKg,
  scaleMicronutrientsForGrams,
  validateMuscleVolumeThresholds,
  type MicronutrientMap,
  type MuscleVolumeThresholdOverride,
} from '@harukaizen/shared';
import {
  calculateWorkoutExpenditure,
  BiomechanicalSetInput,
} from '../workout/expenditure/biomechanical-expenditure.js';

export type DeleteRecordEntityType =
  | 'MEASUREMENT'
  | 'NUTRITION_LOG'
  | 'HYDRATION_LOG'
  | 'WORKOUT_LOG'
  | 'WORKOUT_PLAN'
  | 'RECIPE'
  | 'MEAL_SLOT'
  | 'FOOD_ITEM'
  | 'MUSCLE_VOLUME_THRESHOLD';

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

export interface PullSyncUserProfile {
  id: string;
  email: string;
  heightCm: number | null;
  birthDate: Date | null;
  sex: string | null;
  lifestyleMultiplier: number;
  updatedAt: Date;
}

export interface PullSyncProgressMedia {
  id: string;
  userId: string;
  clientSideId: string | null;
  mediaUrl: string;
  mediaType: string;
  mimeType: string;
  category: string | null;
  recordedAt: Date;
  createdAt: Date;
  deletedAt: Date | null;
}

export interface PullSyncChanges {
  userProfile: PullSyncUserProfile | null;
  measurements: any[];
  progressMedia: PullSyncProgressMedia[];
  workoutPlans: any[];
  workoutLogs: any[];
  mealSlots: any[];
  foodItems: any[];
  recipes: any[];
  nutritionLogs: any[];
  hydrationLogs: any[];
  favoriteFoods: any[];
  adaptiveCheckIns: any[];
  muscleVolumeThresholds: any[];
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
      rawUser,
      rawMeasurements,
      rawProgressMedia,
      workoutPlans,
      workoutLogs,
      mealSlots,
      foodItems,
      recipes,
      nutritionLogs,
      hydrationLogs,
      favoriteFoods,
      adaptiveCheckIns,
      muscleVolumeThresholds,
      rawSettings,
    ] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          heightCm: true,
          birthDate: true,
          sex: true,
          lifestyleMultiplier: true,
          updatedAt: true,
          deletedAt: true,
        },
      }),
      this.prisma.measurement.findMany({
        where: deltaFilter
          ? { userId, ...deltaFilter }
          : { userId, deletedAt: null, recordedAt: { gte: initialCutoff } },
        orderBy: deltaFilter ? { updatedAt: 'asc' } : [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.progressMedia
        ? this.prisma.progressMedia.findMany({
            where: sinceDate
              ? {
                  userId,
                  OR: [
                    { createdAt: { gt: sinceDate } },
                    { deletedAt: { gt: sinceDate } },
                  ],
                }
              : { userId, deletedAt: null },
            orderBy: sinceDate ? { createdAt: 'asc' } : { createdAt: 'desc' },
          })
        : Promise.resolve([]),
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
            orderBy: { orderIndex: 'asc' },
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
      this.prisma.hydrationLog
        ? this.prisma.hydrationLog.findMany({
            where: {
              userId,
              ...(sinceDate ? { updatedAt: { gt: sinceDate } } : { deletedAt: null }),
            },
            orderBy: { updatedAt: 'asc' },
          })
        : Promise.resolve([]),
      this.prisma.userFavoriteFood
        ? this.prisma.userFavoriteFood.findMany({
            where: deltaFilter ? { userId, ...deltaFilter } : { userId, deletedAt: null },
            include: { foodItem: true },
            orderBy: deltaFilter
              ? { updatedAt: 'asc' }
              : [{ pinnedOrder: 'asc' }, { updatedAt: 'desc' }],
          })
        : Promise.resolve([]),
      this.prisma.adaptiveTdeeCheckIn
        ? this.prisma.adaptiveTdeeCheckIn.findMany({
            where: deltaFilter ? { userId, ...deltaFilter } : { userId, deletedAt: null },
            orderBy: deltaFilter ? { updatedAt: 'asc' } : { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      this.prisma.muscleVolumeThreshold
        ? this.prisma.muscleVolumeThreshold.findMany({
            where: deltaFilter ? { userId, ...deltaFilter } : { userId, deletedAt: null },
            orderBy: deltaFilter
              ? { updatedAt: 'asc' }
              : [{ mesocycleKey: 'asc' }, { muscleGroup: 'asc' }],
          })
        : Promise.resolve([]),
      sinceDate
        ? this.prisma.userSettings.findFirst({
            where: { userId, updatedAt: { gt: sinceDate } },
          })
        : this.prisma.userSettings.findUnique({
            where: { userId },
          }),
    ]);

    let measurements = rawMeasurements;
    if (!sinceDate && measurements.length === 0) {
      const latestFallback = await this.prisma.measurement.findFirst({
        where: { userId, deletedAt: null },
        orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
      });
      if (latestFallback) {
        measurements = [latestFallback];
      }
    }

    let userProfile: PullSyncUserProfile | null = null;
    if (rawUser && !rawUser.deletedAt) {
      if (!sinceDate || (rawUser.updatedAt && new Date(rawUser.updatedAt) > sinceDate)) {
        userProfile = this.sanitizeUserProfile(rawUser);
      }
    }

    const progressMedia: PullSyncProgressMedia[] = (rawProgressMedia ?? []).map((m: any) => {
      const lowerUrl = typeof m.mediaUrl === 'string' ? m.mediaUrl.toLowerCase() : '';
      const mimeType =
        m.mediaType === 'video'
          ? 'video/mp4'
          : lowerUrl.endsWith('.png')
          ? 'image/png'
          : lowerUrl.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';

      return {
        id: m.id,
        userId: m.userId,
        clientSideId: m.clientSideId ?? null,
        mediaUrl: m.mediaUrl,
        mediaType: m.mediaType,
        mimeType,
        category: m.category ?? null,
        recordedAt: m.createdAt,
        createdAt: m.createdAt,
        deletedAt: m.deletedAt ?? null,
      };
    });

    const settings = rawSettings
      ? this.sanitizeSettings(rawSettings as Record<string, any>)
      : null;

    return {
      serverTimestamp,
      changes: {
        userProfile,
        measurements,
        progressMedia,
        workoutPlans,
        workoutLogs,
        mealSlots,
        foodItems,
        recipes,
        nutritionLogs,
        hydrationLogs,
        favoriteFoods,
        adaptiveCheckIns,
        muscleVolumeThresholds,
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

  private sanitizeSettings(rawSettings: Record<string, any>): Record<string, any> {
    const {
      llmApiKey,
      targetModeSettings,
      gymPlatePreferences,
      ...safeSettings
    } = rawSettings;
    return {
      ...safeSettings,
      ...(targetModeSettings !== undefined && {
        targetModeSettings: normalizeTargetModeSettings(targetModeSettings),
      }),
      ...(gymPlatePreferences !== undefined && {
        gymPlatePreferences: normalizeGymPlatePreferences(gymPlatePreferences),
      }),
      ...(rawSettings.dailyWaterTargetMl !== undefined && {
        dailyWaterTargetMl: rawSettings.dailyWaterTargetMl ?? null,
      }),
      hasApiKey: Boolean(llmApiKey),
    };
  }

  private buildValidatedSettingsPatch(
    payload: unknown,
    existingSettings?: Record<string, any> | null,
  ): Record<string, unknown> {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new BadRequestException('Payload impostazioni non valido.');
    }

    const p = payload as Record<string, unknown>;
    const data: Record<string, unknown> = {};

    const expectFiniteRange = (
      key: string,
      value: unknown,
      min: number,
      max: number,
      nullable = false,
    ): number | null | undefined => {
      if (value === undefined) return undefined;
      if (value === null && nullable) return null;
      if (
        value === null ||
        (typeof value === 'string' && value.trim() === '') ||
        typeof value === 'boolean' ||
        Array.isArray(value)
      ) {
        throw new BadRequestException(`${key} fuori intervallo valido (${min}–${max}).`);
      }
      const num = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(num) || num < min || num > max) {
        throw new BadRequestException(`${key} fuori intervallo valido (${min}–${max}).`);
      }
      return num;
    };

    if (p.experienceMode !== undefined) {
      if (!isExperienceMode(p.experienceMode)) {
        throw new BadRequestException('experienceMode non valido (valori consentiti: SIMPLE, ADVANCED).');
      }
      data.experienceMode = p.experienceMode;
    }

    if (p.preferredLlmProvider !== undefined) {
      if (p.preferredLlmProvider !== null) {
        if (
          typeof p.preferredLlmProvider !== 'string' ||
          !['openai', 'anthropic', 'gemini', 'openrouter', 'local_custom'].includes(p.preferredLlmProvider)
        ) {
          throw new BadRequestException('preferredLlmProvider non valido.');
        }
      }
      data.preferredLlmProvider = p.preferredLlmProvider;
    }

    if (p.preferredLlmModel !== undefined) {
      if (p.preferredLlmModel !== null && typeof p.preferredLlmModel !== 'string') {
        throw new BadRequestException('preferredLlmModel non valido.');
      }
      data.preferredLlmModel =
        typeof p.preferredLlmModel === 'string' ? p.preferredLlmModel.trim() || null : null;
    }

    if (p.customLlmBaseUrl !== undefined) {
      if (p.customLlmBaseUrl !== null && typeof p.customLlmBaseUrl !== 'string') {
        throw new BadRequestException('customLlmBaseUrl non valido.');
      }
      data.customLlmBaseUrl =
        typeof p.customLlmBaseUrl === 'string' ? p.customLlmBaseUrl.trim() || null : null;
    }

    if (p.timezone !== undefined) {
      if (typeof p.timezone !== 'string' || !p.timezone.trim()) {
        throw new BadRequestException('timezone non valido.');
      }
      data.timezone = p.timezone.trim();
    }

    if (p.locale !== undefined) {
      if (typeof p.locale !== 'string' || !p.locale.trim()) {
        throw new BadRequestException('locale non valido.');
      }
      data.locale = p.locale.trim();
    }

    if (p.targetWeightKg !== undefined) {
      data.targetWeightKg = expectFiniteRange('targetWeightKg', p.targetWeightKg, 20, 500, true);
    }

    if (p.coachTone !== undefined) {
      if (
        p.coachTone !== CoachTone.RIGOROUS &&
        p.coachTone !== CoachTone.EMPATHETIC &&
        p.coachTone !== CoachTone.KAIZEN
      ) {
        throw new BadRequestException('coachTone non valido.');
      }
      data.coachTone = p.coachTone;
    }

    if (p.isDarkMode !== undefined) {
      if (typeof p.isDarkMode !== 'boolean') {
        throw new BadRequestException('isDarkMode deve essere booleano.');
      }
      data.isDarkMode = p.isDarkMode;
    }

    if (p.targetMode !== undefined) {
      if (p.targetMode !== 'AUTO' && p.targetMode !== 'MANUAL') {
        throw new BadRequestException('targetMode non valido.');
      }
      data.targetMode = p.targetMode;
    }

    if (p.targetCalories !== undefined) {
      const cal = expectFiniteRange('targetCalories', p.targetCalories, 1, 20000, true);
      data.targetCalories = cal === null || cal === undefined ? cal : Math.round(cal);
    }

    if (p.targetProteinG !== undefined) {
      data.targetProteinG = expectFiniteRange('targetProteinG', p.targetProteinG, 1, 1000, true);
    }

    if (p.targetCarbsG !== undefined) {
      data.targetCarbsG = expectFiniteRange('targetCarbsG', p.targetCarbsG, 1, 2000, true);
    }

    if (p.targetFatG !== undefined) {
      data.targetFatG = expectFiniteRange('targetFatG', p.targetFatG, 1, 1000, true);
    }

    if (p.targetFiberG !== undefined) {
      data.targetFiberG = expectFiniteRange('targetFiberG', p.targetFiberG, 1, 300, true);
    }

    if (p.goalType !== undefined) {
      if (p.goalType !== 'CUT' && p.goalType !== 'MAINTENANCE' && p.goalType !== 'BULK') {
        throw new BadRequestException('goalType non valido.');
      }
      data.goalType = p.goalType;
    }

    if (p.deficitPct !== undefined) {
      data.deficitPct = expectFiniteRange('deficitPct', p.deficitPct, 10, 25);
    }

    if (p.surplusPct !== undefined) {
      data.surplusPct = expectFiniteRange('surplusPct', p.surplusPct, 5, 10);
    }

    if (p.proteinPerKg !== undefined) {
      data.proteinPerKg = expectFiniteRange('proteinPerKg', p.proteinPerKg, 1.6, 2.2);
    }

    if (p.fatPct !== undefined) {
      data.fatPct = expectFiniteRange('fatPct', p.fatPct, 20, 35);
    }

    if (p.calorieBalanceMode !== undefined) {
      if (p.calorieBalanceMode !== 'SIMPLE' && p.calorieBalanceMode !== 'ACTIVE') {
        throw new BadRequestException('calorieBalanceMode non valido.');
      }
      data.calorieBalanceMode = p.calorieBalanceMode;
    }

    if (p.burnedCalorieRecoveryPct !== undefined) {
      data.burnedCalorieRecoveryPct = expectFiniteRange(
        'burnedCalorieRecoveryPct',
        p.burnedCalorieRecoveryPct,
        0,
        100,
      );
    }

    if (p.isPregnant !== undefined) {
      if (typeof p.isPregnant !== 'boolean') {
        throw new BadRequestException('isPregnant deve essere booleano.');
      }
      data.isPregnant = p.isPregnant;
    }

    if (p.isLactating !== undefined) {
      if (typeof p.isLactating !== 'boolean') {
        throw new BadRequestException('isLactating deve essere booleano.');
      }
      data.isLactating = p.isLactating;
    }

    if (p.targetModeSettings !== undefined) {
      if (
        !p.targetModeSettings ||
        typeof p.targetModeSettings !== 'object' ||
        Array.isArray(p.targetModeSettings)
      ) {
        throw new BadRequestException('targetModeSettings non valido.');
      }
      const baseTargetModeSettings = normalizeTargetModeSettings(
        existingSettings?.targetModeSettings,
      );
      data.targetModeSettings = normalizeTargetModeSettings({
        ...baseTargetModeSettings,
        ...(p.targetModeSettings as Record<string, unknown>),
      });
    }

    if (p.gymPlatePreferences !== undefined) {
      if (
        !p.gymPlatePreferences ||
        typeof p.gymPlatePreferences !== 'object' ||
        Array.isArray(p.gymPlatePreferences)
      ) {
        throw new BadRequestException('gymPlatePreferences non valido.');
      }
      const gp = p.gymPlatePreferences as Record<string, unknown>;
      if (gp.barbellWeightKg !== undefined) {
        expectFiniteRange('barbellWeightKg', gp.barbellWeightKg, 0, 50);
      }
      if (gp.availablePlatesKg !== undefined) {
        if (!Array.isArray(gp.availablePlatesKg)) {
          throw new BadRequestException('availablePlatesKg deve essere un array numerico.');
        }
        for (const plate of gp.availablePlatesKg) {
          expectFiniteRange('availablePlatesKg', plate, 0.25, 50);
        }
      }
      const basePlatePrefs = normalizeGymPlatePreferences(
        existingSettings?.gymPlatePreferences,
      );
      data.gymPlatePreferences = normalizeGymPlatePreferences({
        ...basePlatePrefs,
        ...gp,
      });
    }

    if (p.dailyWaterTargetMl !== undefined) {
      const waterTarget = expectFiniteRange(
        'dailyWaterTargetMl',
        p.dailyWaterTargetMl,
        HYDRATION_LIMITS.MIN_TARGET_ML,
        HYDRATION_LIMITS.MAX_TARGET_ML,
        true,
      );
      if (
        waterTarget !== null &&
        waterTarget !== undefined &&
        !Number.isInteger(waterTarget)
      ) {
        throw new BadRequestException(
          `dailyWaterTargetMl deve essere un numero intero (${HYDRATION_LIMITS.MIN_TARGET_ML}–${HYDRATION_LIMITS.MAX_TARGET_ML}).`,
        );
      }
      data.dailyWaterTargetMl = waterTarget;
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Nessun campo impostazioni valido fornito.');
    }

    return data;
  }

  private getMutationDependencyWeight(type: MutationType): number {
    switch (type) {
      case MutationType.UPDATE_PROFILE:
      case MutationType.UPDATE_SETTINGS:
      case MutationType.CREATE_MEAL_SLOT:
      case MutationType.CREATE_FOOD_ITEM:
      case MutationType.UPSERT_MUSCLE_THRESHOLD:
        return 1;
      case MutationType.CREATE_MEASUREMENT:
      case MutationType.CREATE_WORKOUT_PLAN:
      case MutationType.TOGGLE_FAVORITE_FOOD:
        return 2;
      case MutationType.CREATE_RECIPE:
      case MutationType.UPDATE_WORKOUT_PLAN:
        return 3;
      case MutationType.CREATE_NUTRITION_LOG:
      case MutationType.CREATE_HYDRATION_LOG:
      case MutationType.CREATE_WORKOUT_LOG:
      case MutationType.CREATE_DOCUMENT_TEXT:
        return 4;
      case MutationType.DELETE_RECORD:
        return 5;
      case MutationType.CREATE_ADAPTIVE_CHECKIN:
        return 6;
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

        const normalizedMicros =
          p.micronutrients !== undefined
            ? normalizeMicronutrients(p.micronutrients)
            : null;
        const hasNonEmptyMicros =
          normalizedMicros !== null && Object.keys(normalizedMicros).length > 0;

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
            ...(hasNonEmptyMicros && {
              micronutrients: normalizedMicros as Prisma.InputJsonValue,
            }),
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
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (existing) {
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
        let resolvedFoodItem: { id: string; micronutrients?: unknown } | null = null;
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
          resolvedFoodItem = food;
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
          resolvedFoodItem = food;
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
          resolvedFoodItem = globalFood ?? null;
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

        const entryType =
          p.entryType || (resolvedRecipeId ? 'RECIPE' : resolvedFoodItemId ? 'FOOD_ITEM' : 'QUICK_ADD');
        const quantityG = Number(p.quantityG || 100);

        let micronutrientsConsumed: MicronutrientMap | null = null;
        if (p.micronutrientsConsumed !== undefined) {
          const normalizedExplicit = normalizeMicronutrients(p.micronutrientsConsumed);
          if (Object.keys(normalizedExplicit).length > 0) {
            micronutrientsConsumed = normalizedExplicit;
          }
        } else if (entryType === 'FOOD_ITEM' && resolvedFoodItem) {
          micronutrientsConsumed = scaleMicronutrientsForGrams(
            normalizeMicronutrients(resolvedFoodItem.micronutrients),
            quantityG,
          );
        }

        const created = await this.prisma.nutritionLog.create({
          data: {
            clientSideId,
            userId,
            loggedAt,
            entryType,
            foodItemId: resolvedFoodItemId,
            mealSlotId: resolvedMealSlotId,
            recipeId: resolvedRecipeId,
            mealType: p.mealType || 'SNACK',
            customFoodName: p.foodName || p.customFoodName || 'Pasto Offline',
            recipeNameSnapshot: p.recipeNameSnapshot,
            quantityG,
            caloriesConsumed: Number(p.caloriesConsumed || p.calories || 0),
            proteinConsumed: toOptionalFiniteNumber(p.proteinConsumed),
            carbsConsumed: toOptionalFiniteNumber(p.carbsConsumed),
            fatConsumed: toOptionalFiniteNumber(p.fatConsumed),
            fiberConsumed: toOptionalFiniteNumber(p.fiberConsumed),
            ...(micronutrientsConsumed !== null && {
              micronutrientsConsumed: micronutrientsConsumed as Prisma.InputJsonValue,
            }),
            clientUpdatedAt: safeClientUpdatedAt,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      case MutationType.CREATE_WORKOUT_LOG: {
        const existing = await this.prisma.workoutLog.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (existing) {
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
          exerciseId: string | null;
          exName: string;
          orderIndex: number;
          notes: string | null;
          isExtraExercise: boolean;
          isSkipped: boolean;
          blockId: string | null;
          blockType: string | null;
          blockPosition: number | null;
          roundRestSeconds: number | null;
          intraBlockRestSeconds: number | null;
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
          const exData = exercises[exIdx] || {};
          const rawProvidedName =
            typeof exData.exerciseNameSnapshot === 'string' &&
            exData.exerciseNameSnapshot.trim()
              ? exData.exerciseNameSnapshot.trim()
              : typeof exData.exerciseName === 'string' && exData.exerciseName.trim()
                ? exData.exerciseName.trim()
                : typeof exData.name === 'string' && exData.name.trim()
                  ? exData.name.trim()
                  : '';
          const exName = rawProvidedName || 'Esercizio';

          let resolvedExerciseId: string | null = null;
          if (this.prisma.exercise?.findFirst) {
            const requestedExerciseId =
              typeof exData.exerciseId === 'string' && exData.exerciseId.trim()
                ? exData.exerciseId.trim()
                : null;
            if (requestedExerciseId) {
              const byId = await this.prisma.exercise.findFirst({
                where: {
                  id: requestedExerciseId,
                  deletedAt: null,
                  OR: [
                    { createdByUserId: null },
                    { isVerified: true },
                    { createdByUserId: userId },
                  ],
                },
                select: { id: true },
              });
              if (byId) {
                resolvedExerciseId = byId.id;
              }
            }
            if (!resolvedExerciseId && rawProvidedName) {
              const byName = await this.prisma.exercise.findFirst({
                where: {
                  name: { equals: rawProvidedName, mode: 'insensitive' },
                  deletedAt: null,
                  OR: [
                    { createdByUserId: null },
                    { isVerified: true },
                    { createdByUserId: userId },
                  ],
                },
                select: { id: true },
              });
              if (byName) {
                resolvedExerciseId = byName.id;
              }
            }
          }

          const notes = typeof exData.notes === 'string' ? exData.notes : null;
          const isExtraExercise = Boolean(exData.isExtraExercise);
          const isSkipped = Boolean(exData.isSkipped);
          const rawExOrder =
            exData.orderIndex !== undefined &&
            exData.orderIndex !== null &&
            Number.isFinite(Number(exData.orderIndex))
              ? Math.round(Number(exData.orderIndex))
              : exIdx + 1;
          const exOrderIndex =
            clamp(rawExOrder, 1, 1000, `exercise[${exIdx}].orderIndex`) ??
            exIdx + 1;

          const blockId =
            typeof exData.blockId === 'string' ? exData.blockId : null;
          const blockType =
            typeof exData.blockType === 'string' ? exData.blockType : null;
          const blockPosition =
            exData.blockPosition !== undefined &&
            exData.blockPosition !== null &&
            Number.isFinite(Number(exData.blockPosition))
              ? Math.round(Number(exData.blockPosition))
              : null;
          const roundRestSeconds =
            exData.roundRestSeconds !== undefined &&
            exData.roundRestSeconds !== null &&
            Number.isFinite(Number(exData.roundRestSeconds))
              ? clamp(
                  Math.round(Number(exData.roundRestSeconds)),
                  0,
                  600,
                  `exercise[${exIdx}].roundRestSeconds`,
                )
              : null;
          const intraBlockRestSeconds =
            exData.intraBlockRestSeconds !== undefined &&
            exData.intraBlockRestSeconds !== null &&
            Number.isFinite(Number(exData.intraBlockRestSeconds))
              ? clamp(
                  Math.round(Number(exData.intraBlockRestSeconds)),
                  0,
                  300,
                  `exercise[${exIdx}].intraBlockRestSeconds`,
                )
              : null;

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
            exerciseId: resolvedExerciseId,
            exName,
            orderIndex: exOrderIndex,
            notes,
            isExtraExercise,
            isSkipped,
            blockId,
            blockType,
            blockPosition,
            roundRestSeconds,
            intraBlockRestSeconds,
            sets: clampedSets,
          });
        }

        const normalizedExercises = normalizeExerciseBlocks(
          [...processedExercises].sort((a, b) => a.orderIndex - b.orderIndex),
        );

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

        let resolvedPlanId: string | undefined;
        if (p.planId) {
          const plan = await this.prisma.workoutPlan.findFirst({
            where: {
              id: String(p.planId),
              deletedAt: null,
              OR: [{ userId }, { isPublic: true }],
            },
          });
          if (!plan) {
            throw new ForbiddenException(`Scheda non trovata o non autorizzata (${p.planId}).`);
          }
          resolvedPlanId = plan.id;
        } else if (p.planClientSideId) {
          const plan = await this.prisma.workoutPlan.findUnique({
            where: {
              userId_clientSideId: {
                userId,
                clientSideId: String(p.planClientSideId),
              },
            },
          });
          if (!plan || plan.deletedAt) {
            throw new BadRequestException(`Scheda offline non trovata (${p.planClientSideId}).`);
          }
          resolvedPlanId = plan.id;
        }

        const created = await this.prisma.$transaction(async (tx) => {
          const log = await tx.workoutLog.create({
            data: {
              clientSideId,
              userId,
              ...(resolvedPlanId && { planId: resolvedPlanId }),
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

          for (let exIdx = 0; exIdx < normalizedExercises.length; exIdx++) {
            const exData = normalizedExercises[exIdx];
            const logEx = await tx.workoutLogExercise.create({
              data: {
                workoutLogId: log.id,
                exerciseId: exData.exerciseId,
                exerciseNameSnapshot: exData.exName,
                orderIndex: exData.orderIndex,
                blockId: exData.blockId,
                blockType: exData.blockType,
                blockPosition: exData.blockPosition,
                roundRestSeconds: exData.roundRestSeconds,
                intraBlockRestSeconds: exData.intraBlockRestSeconds,
                notes: exData.notes,
                isExtraExercise: exData.isExtraExercise,
                isSkipped: exData.isSkipped,
              },
            });

            for (let sIdx = 0; sIdx < exData.sets.length; sIdx++) {
              const setData = exData.sets[sIdx];
              await tx.workoutLogSet.create({
                data: {
                  clientSideId: `${log.id}_set_${exIdx}_${sIdx}`,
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
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (existing) {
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

      case MutationType.UPDATE_SETTINGS: {
        const existing = await this.prisma.userSettings.findUnique({
          where: { userId },
        });

        if (existing?.clientUpdatedAt && safeClientUpdatedAt < existing.clientUpdatedAt) {
          return {
            id: clientSideId,
            status: 'REJECTED_STALE',
            winner: this.sanitizeSettings(existing as Record<string, any>),
          };
        }

        const safePatch = this.buildValidatedSettingsPatch(
          mutation.payload,
          existing as Record<string, any> | null,
        );

        const updated = await this.prisma.userSettings.upsert({
          where: { userId },
          update: {
            ...safePatch,
            clientUpdatedAt: safeClientUpdatedAt,
          },
          create: {
            userId,
            ...safePatch,
            clientUpdatedAt: safeClientUpdatedAt,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: updated.id };
      }

      case MutationType.UPDATE_PROFILE: {
        const existingUser = await this.prisma.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            email: true,
            heightCm: true,
            birthDate: true,
            sex: true,
            lifestyleMultiplier: true,
            updatedAt: true,
            deletedAt: true,
          },
        });

        if (!existingUser || existingUser.deletedAt) {
          throw new NotFoundException('Utente non trovato o disabilitato.');
        }

        if (existingUser.updatedAt && safeClientUpdatedAt < new Date(existingUser.updatedAt)) {
          return {
            id: clientSideId,
            status: 'REJECTED_STALE',
            winner: this.sanitizeUserProfile(existingUser),
          };
        }

        const safePatch = this.buildValidatedProfilePatch(mutation.payload);

        const updated = await this.prisma.user.update({
          where: { id: userId },
          data: safePatch,
          select: {
            id: true,
            email: true,
            heightCm: true,
            birthDate: true,
            sex: true,
            lifestyleMultiplier: true,
            updatedAt: true,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: updated.id };
      }

      case MutationType.CREATE_WORKOUT_PLAN: {
        const p = mutation.payload || {};
        const planClientSideId =
          typeof p.clientSideId === 'string' && p.clientSideId.trim()
            ? p.clientSideId.trim()
            : clientSideId;

        const existing = await this.prisma.workoutPlan.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId: planClientSideId,
            },
          },
        });

        if (existing) {
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existing.id };
        }

        const name = typeof p.name === 'string' ? p.name.trim() : '';
        if (!name) {
          throw new BadRequestException('Nome della scheda obbligatorio.');
        }

        const isActive = p.isActive !== undefined ? Boolean(p.isActive) : true;
        const isPublic = p.isPublic !== undefined ? Boolean(p.isPublic) : false;
        const rawDays = Array.isArray(p.workoutDays)
          ? p.workoutDays
          : Array.isArray(p.days)
          ? p.days
          : [];

        const created = await this.prisma.$transaction(async (tx) => {
          const resolvedDays = await this.resolveWorkoutPlanDays(tx, userId, rawDays);

          if (isActive) {
            await tx.workoutPlan.updateMany({
              where: { userId, isActive: true },
              data: { isActive: false },
            });
          }

          return tx.workoutPlan.create({
            data: {
              userId,
              clientSideId: planClientSideId,
              name,
              isActive,
              isPublic,
              workoutDays: {
                create: resolvedDays,
              },
            },
          });
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      case MutationType.UPDATE_WORKOUT_PLAN: {
        const p = mutation.payload || {};
        const targetId = p.planId || p.id || p.serverId;
        const targetClientSideId = p.planClientSideId || p.clientSideId;

        let existing: any = null;
        if (targetId) {
          existing = await this.prisma.workoutPlan.findUnique({
            where: { id: String(targetId) },
          });
        } else {
          const lookupClientId =
            typeof targetClientSideId === 'string' && targetClientSideId.trim()
              ? targetClientSideId.trim()
              : clientSideId;
          existing = await this.prisma.workoutPlan.findUnique({
            where: {
              userId_clientSideId: {
                userId,
                clientSideId: lookupClientId,
              },
            },
          });
        }

        if (!existing) {
          throw new NotFoundException('Scheda di allenamento non trovata.');
        }
        if (existing.userId !== userId) {
          throw new ForbiddenException('Non puoi modificare questa scheda.');
        }
        if (existing.deletedAt) {
          throw new NotFoundException('Scheda di allenamento non trovata.');
        }

        if (p.name !== undefined && (typeof p.name !== 'string' || !p.name.trim())) {
          throw new BadRequestException('Nome della scheda non valido.');
        }

        const hasDays = p.workoutDays !== undefined || p.days !== undefined;
        const rawDays = Array.isArray(p.workoutDays)
          ? p.workoutDays
          : Array.isArray(p.days)
          ? p.days
          : [];

        const updated = await this.prisma.$transaction(async (tx) => {
          const resolvedDays = hasDays
            ? await this.resolveWorkoutPlanDays(tx, userId, rawDays)
            : undefined;

          if (p.isActive === true) {
            await tx.workoutPlan.updateMany({
              where: { userId, isActive: true, id: { not: existing.id } },
              data: { isActive: false },
            });
          }

          if (hasDays) {
            await tx.workoutDay.deleteMany({
              where: { workoutPlanId: existing.id },
            });
          }

          return tx.workoutPlan.update({
            where: { id: existing.id },
            data: {
              ...(p.name !== undefined && { name: p.name.trim() }),
              ...(p.isActive !== undefined && { isActive: Boolean(p.isActive) }),
              ...(p.isPublic !== undefined && { isPublic: Boolean(p.isPublic) }),
              ...(resolvedDays !== undefined && {
                workoutDays: {
                  create: resolvedDays,
                },
              }),
            },
          });
        });

        return { id: clientSideId, status: 'SYNCED', serverId: updated.id };
      }

      case MutationType.TOGGLE_FAVORITE_FOOD: {
        const existingByClient = await this.prisma.userFavoriteFood.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (existingByClient) {
          if (
            existingByClient.clientUpdatedAt &&
            safeClientUpdatedAt < existingByClient.clientUpdatedAt
          ) {
            return { id: clientSideId, status: 'REJECTED_STALE', winner: existingByClient };
          }
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existingByClient.id };
        }

        const p = mutation.payload || {};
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
            throw new ForbiddenException(
              `Alimento non trovato o non autorizzato (${p.foodItemId}).`,
            );
          }
          resolvedFoodItemId = food.id;
        } else if (p.foodItemClientSideId) {
          const food = await this.prisma.foodItem.findUnique({
            where: {
              userId_clientSideId: {
                userId,
                clientSideId: String(p.foodItemClientSideId),
              },
            },
          });
          if (!food || food.deletedAt) {
            throw new BadRequestException(
              `Alimento offline non trovato (${p.foodItemClientSideId}).`,
            );
          }
          resolvedFoodItemId = food.id;
        } else if ((p.source || p.externalSource) && (p.externalId || p.barcode)) {
          const source = String(p.source || p.externalSource || 'OPEN_FOOD_FACTS');
          const externalId = String(p.externalId || p.barcode).trim();
          const globalFood = await this.prisma.foodItem.findFirst({
            where: {
              source,
              externalId,
              userId: null,
              deletedAt: null,
            },
          });
          if (!globalFood) {
            throw new NotFoundException(
              `Alimento globale non trovato (${source}:${externalId}).`,
            );
          }
          resolvedFoodItemId = globalFood.id;
        } else {
          throw new BadRequestException(
            'foodItemId obbligatorio per TOGGLE_FAVORITE_FOOD.',
          );
        }

        const existingByFood = await this.prisma.userFavoriteFood.findUnique({
          where: {
            userId_foodItemId: {
              userId,
              foodItemId: resolvedFoodItemId,
            },
          },
        });

        if (
          existingByFood?.clientUpdatedAt &&
          safeClientUpdatedAt < existingByFood.clientUpdatedAt
        ) {
          return { id: clientSideId, status: 'REJECTED_STALE', winner: existingByFood };
        }

        let shouldRemove = false;
        if (typeof p.isFavorite === 'boolean') {
          shouldRemove = !p.isFavorite;
        } else if (typeof p.deleted === 'boolean') {
          shouldRemove = p.deleted;
        } else if (typeof p.action === 'string') {
          shouldRemove = ['REMOVE', 'DELETE', 'UNFAVORITE'].includes(
            p.action.trim().toUpperCase(),
          );
        } else {
          shouldRemove = Boolean(existingByFood && !existingByFood.deletedAt);
        }

        const defaultQuantityG =
          p.defaultQuantityG !== undefined
            ? this.expectFiniteRange(
                'defaultQuantityG',
                p.defaultQuantityG,
                0.1,
                10000,
                true,
              )
            : undefined;
        const defaultMealType =
          p.defaultMealType !== undefined
            ? p.defaultMealType === null
              ? null
              : String(p.defaultMealType).trim() || null
            : undefined;
        const pinnedOrderRaw =
          p.pinnedOrder !== undefined
            ? this.expectFiniteRange('pinnedOrder', p.pinnedOrder, -10000, 10000, false)
            : undefined;
        const pinnedOrder =
          pinnedOrderRaw !== undefined && pinnedOrderRaw !== null
            ? Math.round(pinnedOrderRaw)
            : undefined;

        const saved = await this.prisma.userFavoriteFood.upsert({
          where: {
            userId_foodItemId: {
              userId,
              foodItemId: resolvedFoodItemId,
            },
          },
          create: {
            userId,
            foodItemId: resolvedFoodItemId,
            clientSideId,
            defaultQuantityG: defaultQuantityG ?? null,
            defaultMealType: defaultMealType ?? null,
            pinnedOrder: pinnedOrder ?? 0,
            clientUpdatedAt: safeClientUpdatedAt,
            deletedAt: shouldRemove ? safeClientUpdatedAt : null,
          },
          update: {
            clientSideId,
            clientUpdatedAt: safeClientUpdatedAt,
            deletedAt: shouldRemove ? safeClientUpdatedAt : null,
            ...(defaultQuantityG !== undefined && { defaultQuantityG }),
            ...(defaultMealType !== undefined && { defaultMealType }),
            ...(pinnedOrder !== undefined && { pinnedOrder }),
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: saved.id };
      }

      case MutationType.CREATE_ADAPTIVE_CHECKIN: {
        const existing = await this.prisma.adaptiveTdeeCheckIn.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (existing) {
          if (
            existing.clientUpdatedAt &&
            safeClientUpdatedAt < existing.clientUpdatedAt
          ) {
            return { id: clientSideId, status: 'REJECTED_STALE', winner: existing };
          }
          return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: existing.id };
        }

        const p = mutation.payload || {};
        const parsedWindowDays = Number(p.windowDays);
        const windowDays = Number.isFinite(parsedWindowDays)
          ? Math.min(28, Math.max(7, Math.trunc(parsedWindowDays)))
          : 14;

        let requestedDecision: 'ACCEPT' | 'DISMISS' | undefined;
        if (p.decision !== undefined && p.decision !== null) {
          const normalizedDecision = String(p.decision).trim().toUpperCase();
          if (normalizedDecision === 'ACCEPT' || normalizedDecision === 'ACCEPTED') {
            requestedDecision = 'ACCEPT';
          } else if (
            normalizedDecision === 'DISMISS' ||
            normalizedDecision === 'DISMISSED'
          ) {
            requestedDecision = 'DISMISS';
          } else if (normalizedDecision !== 'PENDING') {
            throw new BadRequestException(
              'decision non valido per CREATE_ADAPTIVE_CHECKIN.',
            );
          }
        }

        const now = new Date();
        const todayUtc = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
        );
        const endOfToday = new Date(
          Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate(),
            23,
            59,
            59,
            999,
          ),
        );

        const DATE_YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
        const rawWindowStart =
          typeof p.windowStart === 'string' ? p.windowStart.trim().slice(0, 10) : '';
        const rawWindowEnd =
          typeof p.windowEnd === 'string' ? p.windowEnd.trim().slice(0, 10) : '';
        const hasExplicitWindowDates =
          p.windowDays === undefined &&
          DATE_YMD_RE.test(rawWindowStart) &&
          DATE_YMD_RE.test(rawWindowEnd) &&
          rawWindowStart <= rawWindowEnd;

        let windowStartDate: string;
        let windowEndDate: string;
        if (hasExplicitWindowDates) {
          const parsedEnd = new Date(`${rawWindowEnd}T00:00:00.000Z`);
          const minAllowedStart = new Date(parsedEnd);
          minAllowedStart.setUTCDate(minAllowedStart.getUTCDate() - 28);
          const minAllowedStartKey = minAllowedStart.toISOString().slice(0, 10);
          windowEndDate = rawWindowEnd;
          windowStartDate =
            rawWindowStart < minAllowedStartKey ? minAllowedStartKey : rawWindowStart;
        } else {
          const windowStartObj = new Date(todayUtc);
          windowStartObj.setUTCDate(windowStartObj.getUTCDate() - windowDays);
          windowStartDate = windowStartObj.toISOString().slice(0, 10);
          windowEndDate = todayUtc.toISOString().slice(0, 10);
        }

        const fetchDays = Math.max(windowDays, 28);
        const defaultFetchStart = new Date(todayUtc);
        defaultFetchStart.setUTCDate(defaultFetchStart.getUTCDate() - fetchDays);
        const explicitStartObj = new Date(`${windowStartDate}T00:00:00.000Z`);
        const explicitEndObj = new Date(`${windowEndDate}T23:59:59.999Z`);
        const fetchStartDate =
          !Number.isNaN(explicitStartObj.getTime()) &&
          explicitStartObj.getTime() < defaultFetchStart.getTime()
            ? explicitStartObj
            : defaultFetchStart;
        const fetchEndDate =
          !Number.isNaN(explicitEndObj.getTime()) &&
          explicitEndObj.getTime() > endOfToday.getTime()
            ? explicitEndObj
            : endOfToday;

        const [user, measurements, nutritionLogs] = await Promise.all([
          this.prisma.user.findUnique({
            where: { id: userId },
            select: {
              id: true,
              heightCm: true,
              sex: true,
              birthDate: true,
              lifestyleMultiplier: true,
              userSettings: true,
            },
          }),
          this.prisma.measurement.findMany({
            where: {
              userId,
              deletedAt: null,
              recordedAt: { gte: fetchStartDate, lte: fetchEndDate },
            },
            orderBy: { recordedAt: 'asc' },
            select: { recordedAt: true, weightKg: true },
          }),
          this.prisma.nutritionLog.findMany({
            where: {
              userId,
              deletedAt: null,
              loggedAt: { gte: fetchStartDate, lte: fetchEndDate },
            },
            select: { loggedAt: true, caloriesConsumed: true },
            orderBy: { loggedAt: 'asc' },
          }),
        ]);

        if (!user) {
          throw new NotFoundException('Utente non trovato.');
        }

        const settings = user.userSettings;
        const targetModeSettings = normalizeTargetModeSettings(
          settings?.targetModeSettings,
        );
        const fallbackWeightKg =
          measurements.length > 0
            ? measurements[measurements.length - 1].weightKg
            : 75;

        const toIsoDate = (val: Date | string): string =>
          (val instanceof Date ? val.toISOString() : String(val)).slice(0, 10);

        const weighIns = measurements.map((m) => ({
          date: toIsoDate(m.recordedAt),
          weightKg: m.weightKg,
        }));

        const intakeByDate = new Map<string, number>();
        for (const log of nutritionLogs) {
          const dateKey = toIsoDate(log.loggedAt);
          const kcal = Number(log.caloriesConsumed);
          if (!Number.isFinite(kcal) || kcal < 0) continue;
          intakeByDate.set(dateKey, (intakeByDate.get(dateKey) ?? 0) + kcal);
        }
        const dailyIntakes = Array.from(intakeByDate.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, calories]) => ({ date, calories }));

        const { proposal } = calculateAdaptiveTdee({
          weighIns,
          dailyIntakes,
          previousAdaptiveTdeeKcal: targetModeSettings.activeAdaptiveTdeeKcal,
          windowStartDate,
          windowEndDate,
          tdeeInput: {
            heightCm: user.heightCm ?? 175,
            sex: (user.sex as 'M' | 'F') ?? 'M',
            birthDate: user.birthDate,
            lifestyleMultiplier: user.lifestyleMultiplier ?? 1.2,
            targetMode: (settings?.targetMode as 'AUTO' | 'MANUAL') ?? 'AUTO',
            goalType:
              (settings?.goalType as 'CUT' | 'MAINTENANCE' | 'BULK') ??
              'MAINTENANCE',
            deficitPct: settings?.deficitPct,
            surplusPct: settings?.surplusPct,
            proteinPerKg: settings?.proteinPerKg,
            fatPct: settings?.fatPct,
            isPregnant: settings?.isPregnant,
            isLactating: settings?.isLactating,
            manualTargets: {
              targetCalories: settings?.targetCalories,
              targetProteinG: settings?.targetProteinG,
              targetCarbsG: settings?.targetCarbsG,
              targetFatG: settings?.targetFatG,
              targetFiberG: settings?.targetFiberG,
            },
            fallbackWeightKg,
          },
        });

        if (requestedDecision === 'ACCEPT' && !proposal.canPropose) {
          throw new BadRequestException(proposal.rationale);
        }

        const decision: 'ACCEPTED' | 'DISMISSED' | 'PENDING' | 'BLOCKED' =
          requestedDecision === 'ACCEPT'
            ? 'ACCEPTED'
            : requestedDecision === 'DISMISS'
              ? 'DISMISSED'
              : proposal.canPropose
                ? 'PENDING'
                : 'BLOCKED';

        const created = await this.prisma.$transaction(async (tx) => {
          const safeWindowStart = new Date(
            `${proposal.windowStart ?? windowStartDate}T00:00:00.000Z`,
          );
          const safeWindowEnd = new Date(
            `${proposal.windowEnd ?? windowEndDate}T00:00:00.000Z`,
          );
          const safeEstimatedTdee =
            proposal.estimatedTdeeKcal ??
            proposal.priorTdeeKcal ??
            proposal.baselineMifflinTdeeKcal ??
            proposal.previousTargetKcal;

          const checkIn = await tx.adaptiveTdeeCheckIn.create({
            data: {
              userId,
              clientSideId,
              windowStart: safeWindowStart,
              windowEnd: safeWindowEnd,
              weighInCount: proposal.weighInDaysCount,
              nutritionDayCount: proposal.nutritionDaysCount,
              trendWeightStartKg: proposal.trendWeightStartKg ?? fallbackWeightKg,
              trendWeightEndKg: proposal.trendWeightEndKg ?? fallbackWeightKg,
              avgDailyIntakeKcal: proposal.avgDailyIntakeKcal ?? 0,
              priorTdeeKcal: proposal.priorTdeeKcal,
              estimatedTdeeKcal: safeEstimatedTdee,
              confidence: proposal.confidence,
              previousTargetKcal: proposal.previousTargetKcal,
              proposedTargetKcal: proposal.proposedTargetKcal,
              proposedProteinG: proposal.proposedProteinG,
              proposedCarbsG: proposal.proposedCarbsG,
              proposedFatG: proposal.proposedFatG,
              decision,
              rationale: proposal.rationale,
              respondedAt:
                decision === 'ACCEPTED' || decision === 'DISMISSED'
                  ? safeClientUpdatedAt
                  : null,
              clientUpdatedAt: safeClientUpdatedAt,
            },
          });

          if (decision === 'ACCEPTED' && proposal.estimatedTdeeKcal !== null) {
            const currentSettings = await tx.userSettings.findUnique({
              where: { userId },
              select: { targetModeSettings: true },
            });
            const existingRaw =
              currentSettings?.targetModeSettings &&
              typeof currentSettings.targetModeSettings === 'object' &&
              !Array.isArray(currentSettings.targetModeSettings)
                ? (currentSettings.targetModeSettings as Record<string, unknown>)
                : {};

            const nextTargetModeSettings = normalizeTargetModeSettings({
              ...existingRaw,
              activeAdaptiveTdeeKcal: proposal.estimatedTdeeKcal,
            });

            await tx.userSettings.upsert({
              where: { userId },
              update: {
                targetModeSettings: nextTargetModeSettings as any,
                clientUpdatedAt: safeClientUpdatedAt,
              },
              create: {
                userId,
                targetModeSettings: nextTargetModeSettings as any,
                clientUpdatedAt: safeClientUpdatedAt,
              },
            });
          }

          return checkIn;
        });

        return { id: clientSideId, status: 'SYNCED', serverId: created.id };
      }

      case MutationType.CREATE_HYDRATION_LOG: {
        const p = mutation.payload;
        if (!p || typeof p !== 'object' || Array.isArray(p)) {
          throw new BadRequestException('Payload CREATE_HYDRATION_LOG non valido.');
        }

        const rawAmount = this.expectFiniteRange(
          'amountMl',
          p.amountMl,
          HYDRATION_LIMITS.MIN_ENTRY_ML,
          HYDRATION_LIMITS.MAX_ENTRY_ML,
          false,
        );
        if (rawAmount === undefined || rawAmount === null) {
          throw new BadRequestException(
            `amountMl obbligatorio (${HYDRATION_LIMITS.MIN_ENTRY_ML}–${HYDRATION_LIMITS.MAX_ENTRY_ML} ml).`,
          );
        }
        const amountMl = Math.round(rawAmount);

        if (typeof p.loggedAt !== 'string' || !p.loggedAt.trim()) {
          throw new BadRequestException('loggedAt obbligatorio (ISO-8601).');
        }
        const trimmedLoggedAt = p.loggedAt.trim();
        const loggedAt = new Date(trimmedLoggedAt);
        if (
          !/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i.test(
            trimmedLoggedAt,
          ) ||
          Number.isNaN(loggedAt.getTime())
        ) {
          throw new BadRequestException('Data loggedAt non valida (atteso ISO-8601).');
        }

        let cleanNotes: string | null | undefined;
        if (p.notes !== undefined) {
          if (p.notes === null) {
            cleanNotes = null;
          } else if (typeof p.notes !== 'string') {
            throw new BadRequestException('notes deve essere una stringa.');
          } else {
            if (p.notes.length > 200) {
              throw new BadRequestException('notes non può superare 200 caratteri.');
            }
            cleanNotes = p.notes.trim() || null;
          }
        }

        const existing = await this.prisma.hydrationLog.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });

        if (
          existing?.clientUpdatedAt &&
          safeClientUpdatedAt < existing.clientUpdatedAt
        ) {
          return {
            id: clientSideId,
            status: 'REJECTED_STALE',
            winner: existing,
          };
        }

        const saved = await this.prisma.hydrationLog.upsert({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
          create: {
            userId,
            clientSideId,
            amountMl,
            loggedAt,
            notes: cleanNotes ?? null,
            clientUpdatedAt: safeClientUpdatedAt,
          },
          update: {
            amountMl,
            loggedAt,
            ...(cleanNotes !== undefined && { notes: cleanNotes }),
            deletedAt: null,
            clientUpdatedAt: safeClientUpdatedAt,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: saved.id };
      }

      case MutationType.UPSERT_MUSCLE_THRESHOLD: {
        const p = mutation.payload;
        if (!p || typeof p !== 'object' || Array.isArray(p)) {
          throw new BadRequestException('Payload UPSERT_MUSCLE_THRESHOLD non valido.');
        }

        const muscleGroup = parseAnatomicalMuscleGroup(p.muscleGroup);
        if (!muscleGroup) {
          throw new BadRequestException(
            `muscleGroup non valido per UPSERT_MUSCLE_THRESHOLD: ${String(p.muscleGroup ?? '')}`,
          );
        }

        if (
          p.mesocycleKey !== undefined &&
          p.mesocycleKey !== null &&
          typeof p.mesocycleKey !== 'string'
        ) {
          throw new BadRequestException('mesocycleKey deve essere una stringa.');
        }
        const mesocycleKey =
          typeof p.mesocycleKey === 'string' ? p.mesocycleKey.trim() : '';

        const parseThresholdVal = (key: string, val: unknown): number | null => {
          if (val === undefined || val === null) return null;
          if (
            (typeof val === 'string' && val.trim() === '') ||
            typeof val === 'boolean' ||
            Array.isArray(val) ||
            typeof val === 'object'
          ) {
            throw new BadRequestException(`${key} deve essere un numero finito o null.`);
          }
          const num = typeof val === 'number' ? val : Number(val);
          if (!Number.isFinite(num)) {
            throw new BadRequestException(`${key} deve essere un numero finito o null.`);
          }
          return num;
        };

        const mev = parseThresholdVal('mev', p.mev);
        const mavMin = parseThresholdVal('mavMin', p.mavMin);
        const mavMax = parseThresholdVal('mavMax', p.mavMax);
        const mrv = parseThresholdVal('mrv', p.mrv);

        const incomingOverride: MuscleVolumeThresholdOverride = {
          mev,
          mavMin,
          mavMax,
          mrv,
        };

        let userOverride: MuscleVolumeThresholdOverride | null = null;
        if (mesocycleKey !== '') {
          const userRow = await this.prisma.muscleVolumeThreshold.findUnique({
            where: {
              userId_mesocycleKey_muscleGroup: {
                userId,
                mesocycleKey: '',
                muscleGroup,
              },
            },
          });
          if (userRow && !userRow.deletedAt) {
            userOverride = {
              mev: userRow.mev,
              mavMin: userRow.mavMin,
              mavMax: userRow.mavMax,
              mrv: userRow.mrv,
            };
          }
        }

        const resolved =
          mesocycleKey === ''
            ? resolveMuscleVolumeThresholds(muscleGroup, incomingOverride, null)
            : resolveMuscleVolumeThresholds(
                muscleGroup,
                userOverride,
                incomingOverride,
              );

        const validation = validateMuscleVolumeThresholds(resolved.values);
        if (!validation.valid) {
          throw new BadRequestException(
            `Soglie di volume muscolare non valide per ${muscleGroup}: ${validation.errors.join(' ')}`,
          );
        }

        const targetClientSideId =
          typeof p.clientSideId === 'string' && p.clientSideId.trim()
            ? p.clientSideId.trim()
            : clientSideId;

        const existingByClient = await this.prisma.muscleVolumeThreshold.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId: targetClientSideId,
            },
          },
        });

        if (
          existingByClient?.clientUpdatedAt &&
          safeClientUpdatedAt < existingByClient.clientUpdatedAt
        ) {
          return {
            id: clientSideId,
            status: 'REJECTED_STALE',
            winner: existingByClient,
          };
        }

        const existingByKey =
          existingByClient &&
          existingByClient.mesocycleKey === mesocycleKey &&
          existingByClient.muscleGroup === muscleGroup
            ? existingByClient
            : await this.prisma.muscleVolumeThreshold.findUnique({
                where: {
                  userId_mesocycleKey_muscleGroup: {
                    userId,
                    mesocycleKey,
                    muscleGroup,
                  },
                },
              });

        if (
          existingByKey?.clientUpdatedAt &&
          safeClientUpdatedAt < existingByKey.clientUpdatedAt
        ) {
          return {
            id: clientSideId,
            status: 'REJECTED_STALE',
            winner: existingByKey,
          };
        }

        if (
          existingByClient &&
          (existingByClient.mesocycleKey !== mesocycleKey ||
            existingByClient.muscleGroup !== muscleGroup)
        ) {
          await this.prisma.muscleVolumeThreshold.update({
            where: { id: existingByClient.id },
            data: { clientSideId: null },
          });
        }

        const saved = await this.prisma.muscleVolumeThreshold.upsert({
          where: {
            userId_mesocycleKey_muscleGroup: {
              userId,
              mesocycleKey,
              muscleGroup,
            },
          },
          create: {
            userId,
            clientSideId: targetClientSideId,
            mesocycleKey,
            muscleGroup,
            mev,
            mavMin,
            mavMax,
            mrv,
            clientUpdatedAt: safeClientUpdatedAt,
          },
          update: {
            clientSideId: targetClientSideId,
            mev,
            mavMin,
            mavMax,
            mrv,
            deletedAt: null,
            clientUpdatedAt: safeClientUpdatedAt,
          },
        });

        return { id: clientSideId, status: 'SYNCED', serverId: saved.id };
      }

      case MutationType.DELETE_RECORD: {
        return this.handleDeleteRecord(userId, clientSideId, mutation.payload);
      }

      default:
        throw new Error(`Tipo di mutazione non supportato: ${mutation.type}`);
    }
  }

  private sanitizeUserProfile(user: Record<string, any>): PullSyncUserProfile {
    return {
      id: user.id,
      email: user.email,
      heightCm: user.heightCm ?? null,
      birthDate: user.birthDate ?? null,
      sex: user.sex ?? null,
      lifestyleMultiplier: user.lifestyleMultiplier ?? 1.2,
      updatedAt: user.updatedAt,
    };
  }

  private expectFiniteRange(
    key: string,
    value: unknown,
    min: number,
    max: number,
    nullable = false,
  ): number | null | undefined {
    if (value === undefined) return undefined;
    if (value === null && nullable) return null;
    if (
      value === null ||
      (typeof value === 'string' && value.trim() === '') ||
      typeof value === 'boolean' ||
      Array.isArray(value)
    ) {
      throw new BadRequestException(`${key} fuori intervallo valido (${min}–${max}).`);
    }
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num) || num < min || num > max) {
      throw new BadRequestException(`${key} fuori intervallo valido (${min}–${max}).`);
    }
    return num;
  }

  private buildValidatedProfilePatch(payload: unknown): Record<string, unknown> {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new BadRequestException('Payload profilo non valido.');
    }

    const p = payload as Record<string, unknown>;
    const data: Record<string, unknown> = {};

    if (p.heightCm !== undefined) {
      data.heightCm = this.expectFiniteRange('heightCm', p.heightCm, 50, 300, true);
    }

    if (p.birthDate !== undefined) {
      if (p.birthDate === null) {
        data.birthDate = null;
      } else {
        if (typeof p.birthDate !== 'string' || !p.birthDate.trim()) {
          throw new BadRequestException('birthDate non valida.');
        }
        const parsedBirth = new Date(p.birthDate);
        if (Number.isNaN(parsedBirth.getTime())) {
          throw new BadRequestException('birthDate non valida.');
        }
        const now = new Date();
        if (parsedBirth.getTime() > now.getTime()) {
          throw new BadRequestException('birthDate non può essere nel futuro.');
        }
        const age = calculateAge(parsedBirth, now);
        if (age < 10 || age > 120) {
          throw new BadRequestException('birthDate fuori intervallo età valido (10–120 anni).');
        }
        data.birthDate = parsedBirth;
      }
    }

    if (p.sex !== undefined) {
      if (p.sex === null) {
        data.sex = null;
      } else if (p.sex !== Sex.MALE && p.sex !== Sex.FEMALE) {
        throw new BadRequestException('sex non valido (valori consentiti: M, F).');
      } else {
        data.sex = p.sex;
      }
    }

    if (p.lifestyleMultiplier !== undefined) {
      data.lifestyleMultiplier = this.expectFiniteRange(
        'lifestyleMultiplier',
        p.lifestyleMultiplier,
        1.0,
        2.5,
        false,
      );
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Nessun campo profilo valido fornito.');
    }

    return data;
  }

  private async resolveWorkoutPlanDays(
    tx: any,
    userId: string,
    rawDays: any[],
  ): Promise<Array<{
    name: string;
    orderIndex: number;
    dayOrder?: number;
    exercises: {
      create: Array<{
        exerciseId: string;
        orderIndex: number;
        sets: number;
        repsTarget: string;
        weightTarget: string | null;
        weightTargetKg: number | null;
        rpeTarget: number | null;
        restSeconds: number;
        blockId: string | null;
        blockType: string;
        blockPosition: number | null;
        roundRestSeconds: number | null;
        intraBlockRestSeconds: number | null;
        notes: string | null;
      }>;
    };
  }>> {
    const resolvedDays = [];

    for (let dayIdx = 0; dayIdx < rawDays.length; dayIdx++) {
      const day = rawDays[dayIdx] || {};
      const dayName =
        typeof day.name === 'string' && day.name.trim()
          ? day.name.trim()
          : `Giorno ${dayIdx + 1}`;
      const dayOrderIndex = Number.isFinite(Number(day.orderIndex))
        ? Math.max(0, Math.min(100, Math.round(Number(day.orderIndex))))
        : dayIdx + 1;
      const dayOrder =
        day.dayOrder !== undefined &&
        day.dayOrder !== null &&
        Number.isFinite(Number(day.dayOrder))
          ? Math.round(Number(day.dayOrder))
          : undefined;

      const rawExercises = Array.isArray(day.exercises) ? day.exercises : [];
      const resolvedExercises: Array<{
        exerciseId: string;
        orderIndex: number;
        sets: number;
        repsTarget: string;
        weightTarget: string | null;
        weightTargetKg: number | null;
        rpeTarget: number | null;
        restSeconds: number;
        blockId: string | null;
        blockType: string | null;
        blockPosition: number | null;
        roundRestSeconds: number | null;
        intraBlockRestSeconds: number | null;
        notes: string | null;
      }> = [];

      for (let exIdx = 0; exIdx < rawExercises.length; exIdx++) {
        const ex = rawExercises[exIdx] || {};
        let resolvedExerciseId: string | undefined;
        const rawExName =
          typeof ex.exerciseName === 'string' && ex.exerciseName.trim()
            ? ex.exerciseName.trim()
            : typeof ex.exerciseNameSnapshot === 'string' &&
                ex.exerciseNameSnapshot.trim()
              ? ex.exerciseNameSnapshot.trim()
              : '';

        if (ex.exerciseId) {
          const requestedId = String(ex.exerciseId);
          const visibleExercise = await tx.exercise.findFirst({
            where: {
              id: requestedId,
              deletedAt: null,
              OR: [
                { createdByUserId: null },
                { isVerified: true },
                { createdByUserId: userId },
              ],
            },
          });

          if (visibleExercise) {
            resolvedExerciseId = visibleExercise.id;
          } else if (rawExName) {
            const existingAny = await tx.exercise.findFirst({
              where: { id: requestedId },
            });
            if (existingAny) {
              throw new ForbiddenException(
                `Esercizio non trovato o non autorizzato (${requestedId}).`,
              );
            }

            const byName = await tx.exercise.findFirst({
              where: {
                name: { equals: rawExName, mode: 'insensitive' },
                deletedAt: null,
                OR: [
                  { createdByUserId: null },
                  { isVerified: true },
                  { createdByUserId: userId },
                ],
              },
            });

            if (byName) {
              resolvedExerciseId = byName.id;
            } else if (typeof ex.category === 'string' && ex.category.trim()) {
              const category = ex.category.trim().toUpperCase();
              const resolvedMuscles = resolveExerciseMuscles({
                name: rawExName,
                category,
                primaryMuscleGroup:
                  typeof ex.primaryMuscleGroup === 'string'
                    ? ex.primaryMuscleGroup
                    : undefined,
                secondaryMuscleGroups: Array.isArray(ex.secondaryMuscleGroups)
                  ? ex.secondaryMuscleGroups.filter(
                      (s: unknown): s is string => typeof s === 'string',
                    )
                  : undefined,
                isUnilateral:
                  typeof ex.isUnilateral === 'boolean'
                    ? ex.isUnilateral
                    : undefined,
              });
              const createdEx = await tx.exercise.create({
                data: {
                  name: rawExName,
                  category,
                  primaryMuscleGroup: resolvedMuscles.primaryMuscleGroup,
                  secondaryMuscleGroups: resolvedMuscles.secondaryMuscleGroups,
                  isUnilateral: resolvedMuscles.isUnilateral,
                  equipment: typeof ex.equipment === 'string' ? ex.equipment : null,
                  defaultMetValue: Number.isFinite(Number(ex.defaultMetValue))
                    ? Number(ex.defaultMetValue)
                    : 5.0,
                  createdByUserId: userId,
                  isVerified: false,
                },
              });
              resolvedExerciseId = createdEx.id;
            } else {
              throw new ForbiddenException(
                `Esercizio non trovato o non autorizzato (${requestedId}).`,
              );
            }
          } else {
            throw new ForbiddenException(
              `Esercizio non trovato o non autorizzato (${requestedId}).`,
            );
          }
        } else if (rawExName) {
          const byName = await tx.exercise.findFirst({
            where: {
              name: { equals: rawExName, mode: 'insensitive' },
              deletedAt: null,
              OR: [
                { createdByUserId: null },
                { isVerified: true },
                { createdByUserId: userId },
              ],
            },
          });

          if (byName) {
            resolvedExerciseId = byName.id;
          } else {
            const category =
              typeof ex.category === 'string' && ex.category.trim()
                ? ex.category.trim().toUpperCase()
                : 'CHEST';
            const resolvedMuscles = resolveExerciseMuscles({
              name: rawExName,
              category,
              primaryMuscleGroup:
                typeof ex.primaryMuscleGroup === 'string'
                  ? ex.primaryMuscleGroup
                  : undefined,
              secondaryMuscleGroups: Array.isArray(ex.secondaryMuscleGroups)
                ? ex.secondaryMuscleGroups.filter(
                    (s: unknown): s is string => typeof s === 'string',
                  )
                : undefined,
              isUnilateral:
                typeof ex.isUnilateral === 'boolean'
                  ? ex.isUnilateral
                  : undefined,
            });
            const createdEx = await tx.exercise.create({
              data: {
                name: rawExName,
                category,
                primaryMuscleGroup: resolvedMuscles.primaryMuscleGroup,
                secondaryMuscleGroups: resolvedMuscles.secondaryMuscleGroups,
                isUnilateral: resolvedMuscles.isUnilateral,
                equipment: typeof ex.equipment === 'string' ? ex.equipment : null,
                defaultMetValue: Number.isFinite(Number(ex.defaultMetValue))
                  ? Number(ex.defaultMetValue)
                  : 5.0,
                createdByUserId: userId,
                isVerified: false,
              },
            });
            resolvedExerciseId = createdEx.id;
          }
        } else {
          throw new BadRequestException('Esercizio della scheda privo di exerciseId.');
        }

        const sets = Number.isFinite(Number(ex.sets))
          ? Math.max(1, Math.min(50, Math.round(Number(ex.sets))))
          : 3;
        const orderIndex = Number.isFinite(Number(ex.orderIndex))
          ? Math.max(0, Math.min(100, Math.round(Number(ex.orderIndex))))
          : exIdx + 1;
        const restSeconds = Number.isFinite(Number(ex.restSeconds))
          ? Math.max(0, Math.min(600, Math.round(Number(ex.restSeconds))))
          : 90;
        const weightTargetKg =
          ex.weightTargetKg !== undefined &&
          ex.weightTargetKg !== null &&
          Number.isFinite(Number(ex.weightTargetKg))
            ? Math.max(0, Math.min(1000, Number(ex.weightTargetKg)))
            : null;
        const rpeTarget =
          ex.rpeTarget !== undefined &&
          ex.rpeTarget !== null &&
          Number.isFinite(Number(ex.rpeTarget))
            ? Math.max(1, Math.min(10, Math.round(Number(ex.rpeTarget))))
            : null;

        const blockId = typeof ex.blockId === 'string' ? ex.blockId : null;
        const blockType = typeof ex.blockType === 'string' ? ex.blockType : null;
        const blockPosition =
          ex.blockPosition !== undefined &&
          ex.blockPosition !== null &&
          Number.isFinite(Number(ex.blockPosition))
            ? Math.round(Number(ex.blockPosition))
            : null;
        const roundRestSeconds =
          ex.roundRestSeconds !== undefined &&
          ex.roundRestSeconds !== null &&
          Number.isFinite(Number(ex.roundRestSeconds))
            ? Math.max(0, Math.min(600, Math.round(Number(ex.roundRestSeconds))))
            : null;
        const intraBlockRestSeconds =
          ex.intraBlockRestSeconds !== undefined &&
          ex.intraBlockRestSeconds !== null &&
          Number.isFinite(Number(ex.intraBlockRestSeconds))
            ? Math.max(0, Math.min(300, Math.round(Number(ex.intraBlockRestSeconds))))
            : null;

        if (!resolvedExerciseId) {
          throw new BadRequestException('Esercizio della scheda non risolto.');
        }

        resolvedExercises.push({
          exerciseId: resolvedExerciseId,
          orderIndex,
          sets,
          repsTarget:
            typeof ex.repsTarget === 'string' && ex.repsTarget.trim()
              ? ex.repsTarget.trim()
              : '8-12',
          weightTarget:
            typeof ex.weightTarget === 'string' && ex.weightTarget.trim()
              ? ex.weightTarget.trim()
              : null,
          weightTargetKg,
          rpeTarget,
          restSeconds,
          blockId,
          blockType,
          blockPosition,
          roundRestSeconds,
          intraBlockRestSeconds,
          notes: typeof ex.notes === 'string' ? ex.notes : null,
        });
      }

      const normalizedDayExercises = normalizeExerciseBlocks(
        [...resolvedExercises].sort((a, b) => a.orderIndex - b.orderIndex),
      );

      resolvedDays.push({
        name: dayName,
        orderIndex: dayOrderIndex,
        ...(dayOrder !== undefined && { dayOrder }),
        exercises: {
          create: normalizedDayExercises,
        },
      });
    }

    return resolvedDays;
  }

  private async handleDeleteRecord(
    userId: string,
    clientSideId: string,
    payload: unknown,
  ): Promise<MutationResult> {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new BadRequestException('Payload DELETE_RECORD non valido.');
    }

    const p = payload as Record<string, unknown>;
    const entityType =
      typeof p.entityType === 'string' ? p.entityType.trim().toUpperCase() : '';

    const delegateMap: Record<DeleteRecordEntityType, any> = {
      MEASUREMENT: this.prisma.measurement,
      NUTRITION_LOG: this.prisma.nutritionLog,
      HYDRATION_LOG: this.prisma.hydrationLog,
      WORKOUT_LOG: this.prisma.workoutLog,
      WORKOUT_PLAN: this.prisma.workoutPlan,
      RECIPE: this.prisma.recipe,
      MEAL_SLOT: this.prisma.mealSlot,
      FOOD_ITEM: this.prisma.foodItem,
      MUSCLE_VOLUME_THRESHOLD: this.prisma.muscleVolumeThreshold,
    };

    const delegate = delegateMap[entityType as DeleteRecordEntityType];
    if (!delegate) {
      throw new BadRequestException(`entityType non valido per DELETE_RECORD: ${String(p.entityType ?? '')}`);
    }

    const rawEntityId = p.entityId ?? p.serverId ?? p.id;
    const targetEntityId =
      typeof rawEntityId === 'string' && rawEntityId.trim() ? rawEntityId.trim() : '';
    const targetClientSideId =
      typeof p.clientSideId === 'string' && p.clientSideId.trim() ? p.clientSideId.trim() : '';

    if (!targetEntityId && !targetClientSideId) {
      throw new BadRequestException('Specificare entityId o clientSideId per DELETE_RECORD.');
    }

    let record: any = null;
    if (targetEntityId) {
      record = await delegate.findUnique({
        where: { id: targetEntityId },
      });
    }
    if (!record && targetClientSideId) {
      record = await delegate.findUnique({
        where: {
          userId_clientSideId: {
            userId,
            clientSideId: targetClientSideId,
          },
        },
      });
    }

    if (!record) {
      return { id: clientSideId, status: 'ALREADY_SYNCED' };
    }

    if (record.userId !== userId) {
      throw new ForbiddenException('Non sei autorizzato ad eliminare questo record.');
    }

    if (record.deletedAt) {
      return { id: clientSideId, status: 'ALREADY_SYNCED', serverId: record.id };
    }

    const deleteData: Record<string, unknown> = {
      deletedAt: new Date(),
    };
    if (entityType === 'WORKOUT_PLAN' || entityType === 'MEAL_SLOT') {
      deleteData.isActive = false;
    }

    await delegate.update({
      where: { id: record.id },
      data: deleteData,
    });

    return { id: clientSideId, status: 'SYNCED', serverId: record.id };
  }
}
