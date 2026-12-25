import { BadRequestException, Injectable } from '@nestjs/common';
import {
  ANATOMICAL_MUSCLE_GROUPS,
  ANATOMICAL_MUSCLE_LABELS_IT,
  AnatomicalMuscleGroup,
  MUSCLE_TO_LEGACY_MACRO,
  MuscleVolumeThresholdOverride,
  calculateMuscleVolumeHeatmap,
  isAnatomicalMuscleGroup,
  parseAnatomicalMuscleGroup,
  resolveMuscleVolumeThresholds,
  validateMuscleVolumeThresholds,
} from '@harukaizen/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  GetHeatmapQueryDto,
  UpsertMuscleThresholdsDto,
} from './dto/muscle-volume.dto.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

type ThresholdOverrideMap = Partial<
  Record<AnatomicalMuscleGroup, MuscleVolumeThresholdOverride | null>
>;

export interface ThresholdRowLike {
  id: string;
  clientSideId: string | null;
  mesocycleKey: string;
  muscleGroup: string;
  mev: number | null;
  mavMin: number | null;
  mavMax: number | null;
  mrv: number | null;
  clientUpdatedAt: Date | null;
  updatedAt: Date;
}

@Injectable()
export class MuscleVolumeService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeMesocycleKey(mesocycleKey?: string | null): string {
    return typeof mesocycleKey === 'string' ? mesocycleKey.trim() : '';
  }

  private parseDateBoundary(raw: string, boundary: 'start' | 'end'): Date {
    const clean = raw.trim();
    const parsed = ISO_DATE_ONLY_REGEX.test(clean)
      ? new Date(
          `${clean}${boundary === 'start' ? 'T00:00:00.000Z' : 'T23:59:59.999Z'}`,
        )
      : new Date(clean);

    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`Data non valida: "${raw}".`);
    }
    return parsed;
  }

  private resolveHeatmapWindow(query: GetHeatmapQueryDto): {
    windowStart: Date;
    windowEnd: Date;
    weeksCount: number;
  } {
    const hasFrom = Boolean(query.from);
    const hasTo = Boolean(query.to);

    if (!hasFrom && !hasTo) {
      const weeksCount = query.weeks ?? 1;
      const windowEnd = new Date();
      const windowStart = new Date(
        windowEnd.getTime() - weeksCount * 7 * MS_PER_DAY,
      );
      return { windowStart, windowEnd, weeksCount };
    }

    const windowEnd = query.to
      ? this.parseDateBoundary(query.to, 'end')
      : new Date();
    const fallbackWeeks = query.weeks ?? 1;
    const windowStart = query.from
      ? this.parseDateBoundary(query.from, 'start')
      : new Date(windowEnd.getTime() - fallbackWeeks * 7 * MS_PER_DAY);

    if (windowStart.getTime() > windowEnd.getTime()) {
      throw new BadRequestException(
        'Intervallo date non valido: la data di inizio deve precedere la data di fine.',
      );
    }

    if (query.weeks !== undefined) {
      return { windowStart, windowEnd, weeksCount: query.weeks };
    }

    const spanDays = (windowEnd.getTime() - windowStart.getTime()) / MS_PER_DAY;
    const weeksCount =
      spanDays <= 8.01 ? 1 : Math.max(1, Math.round(spanDays / 7));

    return { windowStart, windowEnd, weeksCount };
  }

  private async loadThresholdOverrides(userId: string, mesocycleKey: string) {
    const rows = await this.prisma.muscleVolumeThreshold.findMany({
      where: {
        userId,
        deletedAt: null,
        mesocycleKey: mesocycleKey ? { in: ['', mesocycleKey] } : '',
      },
      orderBy: { muscleGroup: 'asc' },
    });

    const userThresholds: ThresholdOverrideMap = {};
    const mesocycleThresholds: ThresholdOverrideMap = {};
    const userOverrides: ThresholdRowLike[] = [];
    const mesocycleOverrides: ThresholdRowLike[] = [];

    for (const row of rows) {
      if (!isAnatomicalMuscleGroup(row.muscleGroup)) {
        continue;
      }

      const override: MuscleVolumeThresholdOverride = {
        mev: row.mev,
        mavMin: row.mavMin,
        mavMax: row.mavMax,
        mrv: row.mrv,
      };

      if (row.mesocycleKey === '') {
        userThresholds[row.muscleGroup] = override;
        userOverrides.push(row);
      } else if (mesocycleKey && row.mesocycleKey === mesocycleKey) {
        mesocycleThresholds[row.muscleGroup] = override;
        mesocycleOverrides.push(row);
      }
    }

    return {
      userThresholds,
      mesocycleThresholds,
      userOverrides,
      mesocycleOverrides,
    };
  }

  private buildResolvedThresholdsList(
    userThresholds: ThresholdOverrideMap,
    mesocycleThresholds: ThresholdOverrideMap,
  ) {
    return ANATOMICAL_MUSCLE_GROUPS.map((muscleGroup) => {
      const resolved = resolveMuscleVolumeThresholds(
        muscleGroup,
        userThresholds[muscleGroup] ?? null,
        mesocycleThresholds[muscleGroup] ?? null,
      );

      return {
        muscleGroup,
        muscle_group: muscleGroup,
        labelIt: ANATOMICAL_MUSCLE_LABELS_IT[muscleGroup],
        legacyMacroCategory: MUSCLE_TO_LEGACY_MACRO[muscleGroup],
        values: resolved.values,
        thresholds: resolved.values,
        source: resolved.source,
        fieldSources: resolved.fieldSources,
      };
    });
  }

  async getHeatmap(userId: string, query: GetHeatmapQueryDto) {
    const mesocycleKey = this.normalizeMesocycleKey(query.mesocycleKey);
    const secondaryWeight = query.secondaryWeight ?? 0.5;
    const { windowStart, windowEnd, weeksCount } =
      this.resolveHeatmapWindow(query);

    const [logs, thresholdData] = await Promise.all([
      this.prisma.workoutLog.findMany({
        where: {
          userId,
          deletedAt: null,
          finishedAt: { not: null },
          date: {
            gte: windowStart,
            lte: windowEnd,
          },
        },
        include: {
          logExercises: {
            where: { isSkipped: false },
            orderBy: { orderIndex: 'asc' },
            include: {
              exercise: true,
              logSets: {
                orderBy: { orderIndex: 'asc' },
              },
            },
          },
        },
        orderBy: { date: 'asc' },
      }),
      this.loadThresholdOverrides(userId, mesocycleKey),
    ]);

    const sessions = logs.map((log) => ({
      logId: log.id,
      exercises: log.logExercises.map((logEx) => ({
        exerciseId: logEx.exerciseId ?? logEx.exercise?.id ?? null,
        exerciseName: logEx.exercise?.name ?? logEx.exerciseNameSnapshot,
        category: logEx.exercise?.category ?? null,
        primaryMuscleGroup: logEx.exercise?.primaryMuscleGroup ?? null,
        secondaryMuscleGroups: Array.isArray(
          logEx.exercise?.secondaryMuscleGroups,
        )
          ? (logEx.exercise.secondaryMuscleGroups as string[])
          : null,
        isUnilateral: logEx.exercise?.isUnilateral ?? null,
        isSkipped: logEx.isSkipped,
        sets: logEx.logSets.map((set) => ({
          setType: set.setType,
          repsCompleted: set.repsCompleted,
          weightKg: set.weightKg,
          isCompleted: true,
        })),
      })),
    }));

    const normalizedHeatmap = calculateMuscleVolumeHeatmap({
      sessions,
      secondaryWeight,
      userThresholds: thresholdData.userThresholds,
      mesocycleThresholds: thresholdData.mesocycleThresholds,
      weeksDivisor: weeksCount,
    });

    const rawPeriodHeatmap =
      weeksCount === 1
        ? normalizedHeatmap
        : calculateMuscleVolumeHeatmap({
            sessions,
            secondaryWeight,
            userThresholds: thresholdData.userThresholds,
            mesocycleThresholds: thresholdData.mesocycleThresholds,
            weeksDivisor: 1,
          });

    const rawByMuscle = new Map(
      rawPeriodHeatmap.muscles.map((entry) => [entry.muscleGroup, entry]),
    );

    const muscles = normalizedHeatmap.muscles.map((entry) => {
      const rawEntry = rawByMuscle.get(entry.muscleGroup) ?? entry;
      return {
        muscleGroup: entry.muscleGroup,
        muscle_group: entry.muscleGroup,
        labelIt: entry.labelIt,
        legacyMacroCategory: entry.legacyMacroCategory,
        effectiveSets: entry.effectiveSets,
        effective_sets: entry.effectiveSets,
        primarySets: entry.primarySets,
        primary_sets: entry.primarySets,
        secondarySets: entry.secondarySets,
        secondary_sets: entry.secondarySets,
        periodTotalEffectiveSets: rawEntry.effectiveSets,
        thresholds: entry.thresholds,
        thresholdSource: entry.thresholdSource,
        fieldSources: entry.fieldSources,
        status: entry.status,
        inIdealMavRange: entry.inIdealMavRange,
        isZeroVolumeWithSessions: entry.isZeroVolumeWithSessions,
        breakdown: entry.breakdown,
      };
    });

    const periodTotalEffectiveSets = rawPeriodHeatmap.muscles.reduce(
      (sum, entry) => sum + entry.effectiveSets,
      0,
    );

    return {
      muscles,
      macroSummary: normalizedHeatmap.macroSummary,
      periodStats: normalizedHeatmap.periodStats,
      window: {
        from: windowStart.toISOString(),
        to: windowEnd.toISOString(),
        weeksCount,
        secondaryWeight,
        normalizedWeekly: weeksCount > 1,
      },
      weeksCount,
      periodTotalEffectiveSets,
      mesocycleKey,
    };
  }

  async getThresholds(userId: string, rawMesocycleKey?: string) {
    const mesocycleKey = this.normalizeMesocycleKey(rawMesocycleKey);
    const {
      userThresholds,
      mesocycleThresholds,
      userOverrides,
      mesocycleOverrides,
    } = await this.loadThresholdOverrides(userId, mesocycleKey);

    return {
      mesocycleKey,
      thresholds: this.buildResolvedThresholdsList(
        userThresholds,
        mesocycleThresholds,
      ),
      userOverrides,
      mesocycleOverrides,
    };
  }

  async upsertThresholds(userId: string, dto: UpsertMuscleThresholdsDto) {
    const mesocycleKey = this.normalizeMesocycleKey(dto.mesocycleKey);

    if (!Array.isArray(dto.thresholds) || dto.thresholds.length === 0) {
      throw new BadRequestException(
        'Devi specificare almeno una soglia muscolare da aggiornare.',
      );
    }

    const { userThresholds } = await this.loadThresholdOverrides(
      userId,
      mesocycleKey,
    );

    const validationFailures: Array<{
      muscleGroup: string;
      errors: string[];
    }> = [];

    for (const entry of dto.thresholds) {
      if (!isAnatomicalMuscleGroup(entry.muscleGroup)) {
        validationFailures.push({
          muscleGroup: String(entry.muscleGroup),
          errors: ['Gruppo muscolare anatomico non valido.'],
        });
        continue;
      }

      const incomingOverride: MuscleVolumeThresholdOverride = {
        mev: entry.mev ?? null,
        mavMin: entry.mavMin ?? null,
        mavMax: entry.mavMax ?? null,
        mrv: entry.mrv ?? null,
      };

      const resolved =
        mesocycleKey === ''
          ? resolveMuscleVolumeThresholds(
              entry.muscleGroup,
              incomingOverride,
              null,
            )
          : resolveMuscleVolumeThresholds(
              entry.muscleGroup,
              userThresholds[entry.muscleGroup] ?? null,
              incomingOverride,
            );

      const validation = validateMuscleVolumeThresholds(resolved.values);
      if (!validation.valid) {
        validationFailures.push({
          muscleGroup: entry.muscleGroup,
          errors: validation.errors,
        });
      }
    }

    if (validationFailures.length > 0) {
      const summary = validationFailures
        .map((f) => `${f.muscleGroup}: ${f.errors.join(' ')}`)
        .join(' | ');
      throw new BadRequestException({
        message: `Soglie di volume muscolare non valide: ${summary}`,
        errors: validationFailures,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      for (const entry of dto.thresholds) {
        const clientUpdatedAt = entry.clientUpdatedAt
          ? new Date(entry.clientUpdatedAt)
          : new Date();

        await tx.muscleVolumeThreshold.upsert({
          where: {
            userId_mesocycleKey_muscleGroup: {
              userId,
              mesocycleKey,
              muscleGroup: entry.muscleGroup,
            },
          },
          create: {
            userId,
            mesocycleKey,
            muscleGroup: entry.muscleGroup,
            mev: entry.mev ?? null,
            mavMin: entry.mavMin ?? null,
            mavMax: entry.mavMax ?? null,
            mrv: entry.mrv ?? null,
            clientSideId: entry.clientSideId ?? null,
            clientUpdatedAt,
            deletedAt: null,
          },
          update: {
            mev: entry.mev ?? null,
            mavMin: entry.mavMin ?? null,
            mavMax: entry.mavMax ?? null,
            mrv: entry.mrv ?? null,
            ...(entry.clientSideId !== undefined
              ? { clientSideId: entry.clientSideId }
              : {}),
            clientUpdatedAt,
            deletedAt: null,
          },
        });
      }
    });

    return this.getThresholds(userId, mesocycleKey);
  }

  async deleteThreshold(
    userId: string,
    rawMuscleGroup: string,
    rawMesocycleKey?: string,
  ) {
    const muscleGroup = parseAnatomicalMuscleGroup(rawMuscleGroup);
    if (!muscleGroup) {
      throw new BadRequestException(
        `Gruppo muscolare anatomico non valido: "${rawMuscleGroup}".`,
      );
    }

    const mesocycleKey = this.normalizeMesocycleKey(rawMesocycleKey);

    await this.prisma.muscleVolumeThreshold.updateMany({
      where: {
        userId,
        mesocycleKey,
        muscleGroup,
        deletedAt: null,
      },
      data: {
        deletedAt: new Date(),
      },
    });

    const { userThresholds, mesocycleThresholds } =
      await this.loadThresholdOverrides(userId, mesocycleKey);

    const resolved = resolveMuscleVolumeThresholds(
      muscleGroup,
      userThresholds[muscleGroup] ?? null,
      mesocycleThresholds[muscleGroup] ?? null,
    );

    return {
      muscleGroup,
      muscle_group: muscleGroup,
      mesocycleKey,
      deleted: true,
      resolved: {
        muscleGroup,
        muscle_group: muscleGroup,
        labelIt: ANATOMICAL_MUSCLE_LABELS_IT[muscleGroup],
        legacyMacroCategory: MUSCLE_TO_LEGACY_MACRO[muscleGroup],
        values: resolved.values,
        thresholds: resolved.values,
        source: resolved.source,
        fieldSources: resolved.fieldSources,
      },
    };
  }
}
