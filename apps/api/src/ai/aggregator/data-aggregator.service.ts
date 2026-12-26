import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ContextSnapshot } from './context-snapshot.interface.js';
import {
  calculateBMR,
  calculateMuscleVolumeHeatmap,
  calculateTDEE,
  MuscleVolumeStatus,
  SetType,
  WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
} from '@harukaizen/shared';

function averageOrNull(values: Array<number | null | undefined>, roundToInt = true): number | null {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return null;
  const avg = valid.reduce((acc, v) => acc + v, 0) / valid.length;
  return roundToInt ? Math.round(avg) : Math.round(avg * 10) / 10;
}

@Injectable()
export class DataAggregatorService {
  constructor(private readonly prisma: PrismaService) {}

  async buildWeeklySnapshot(userId: string, startDate?: Date, endDate?: Date): Promise<ContextSnapshot> {
    const end = endDate || new Date();
    const start = startDate || new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
    const startKey = start.toISOString().split('T')[0];
    const endKey = end.toISOString().split('T')[0];

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userSettings: true,
      },
    });

    if (!user) throw new NotFoundException('Utente non trovato.');

    // 1. Misurazioni (Ultime 5)
    const recentMeasurements = await this.prisma.measurement.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
      take: 5,
    });

    const currentWeight = recentMeasurements[0]?.weightKg;
    const prevWeight = recentMeasurements[1]?.weightKg;
    const deltaWeight = currentWeight && prevWeight ? Math.round((currentWeight - prevWeight) * 10) / 10 : undefined;

    // Calcolo TDEE
    let estimatedTdee: number | null = null;
    if (currentWeight && user.heightCm && user.birthDate && user.sex) {
      const bmr = calculateBMR({
        weightKg: currentWeight,
        heightCm: user.heightCm,
        birthDate: user.birthDate,
        sex: user.sex as 'M' | 'F',
      });
      estimatedTdee = Math.round(calculateTDEE(bmr, user.lifestyleMultiplier));
    }

    // 2. Nutrizione (Ultimi 7 giorni)
    const nutritionLogs = await this.prisma.nutritionLog.findMany({
      where: {
        userId,
        deletedAt: null,
        loggedAt: { gte: start, lte: end },
      },
    });

    // Raggruppa per giorno univoco
    const daysSet = new Set(nutritionLogs.map(l => l.loggedAt.toISOString().split('T')[0]));
    const totalDaysLogged = daysSet.size;

    const totalCals = nutritionLogs.reduce((acc, l) => acc + l.caloriesConsumed, 0);
    const totalProt = nutritionLogs.reduce((acc, l) => acc + (l.proteinConsumed || 0), 0);
    const totalCarb = nutritionLogs.reduce((acc, l) => acc + (l.carbsConsumed || 0), 0);
    const totalFat = nutritionLogs.reduce((acc, l) => acc + (l.fatConsumed || 0), 0);

    const avgDailyCalories = totalDaysLogged > 0 ? Math.round(totalCals / totalDaysLogged) : 0;
    const avgDailyProteinG = totalDaysLogged > 0 ? Math.round((totalProt / totalDaysLogged) * 10) / 10 : 0;
    const avgDailyCarbsG = totalDaysLogged > 0 ? Math.round((totalCarb / totalDaysLogged) * 10) / 10 : 0;
    const avgDailyFatG = totalDaysLogged > 0 ? Math.round((totalFat / totalDaysLogged) * 10) / 10 : 0;

    const calorieBalanceDiff =
      totalDaysLogged > 0 && estimatedTdee ? avgDailyCalories - estimatedTdee : null;

    // 3. Allenamento (Sessioni nell'intervallo)
    const workoutLogs = await this.prisma.workoutLog.findMany({
      where: {
        userId,
        deletedAt: null,
        startedAt: { gte: start, lte: end },
      },
      include: {
        logExercises: {
          include: {
            logSets: true,
            exercise: {
              select: {
                id: true,
                category: true,
                primaryMuscleGroup: true,
                secondaryMuscleGroups: true,
                isUnilateral: true,
              },
            },
          },
        },
      },
      orderBy: { startedAt: 'asc' },
    });

    let totalDuration = 0;
    let totalCalsBurned = 0;
    let totalWorkingVolumeKg = 0;

    const sessions = workoutLogs.map(w => {
      totalDuration += w.durationMinutes || 0;
      totalCalsBurned += w.caloriesBurned || 0;

      const exercisesCompleted: string[] = [];

      for (const ex of w.logExercises) {
        if (!ex.isSkipped) {
          exercisesCompleted.push(ex.exerciseNameSnapshot);
          for (const s of ex.logSets) {
            if (s.setType !== SetType.WARMUP) {
              totalWorkingVolumeKg += (s.repsCompleted || 0) * (s.weightKg || 0);
            }
          }
        }
      }

      return {
        dayName: w.dayNameSnapshot,
        date: w.startedAt ? w.startedAt.toISOString().split('T')[0] : '',
        durationMinutes: w.durationMinutes,
        caloriesBurned: w.caloriesBurned,
        exercisesCompleted,
      };
    });

    // 4. Idratazione (Sprint 11 Hybrid Coach)
    const hydrationLogs = this.prisma.hydrationLog?.findMany
      ? await this.prisma.hydrationLog.findMany({
          where: { userId, deletedAt: null, loggedAt: { gte: start, lte: end } },
          select: { amountMl: true, loggedAt: true },
        })
      : [];

    let hydration: ContextSnapshot['hydration'];
    if (hydrationLogs.length > 0) {
      const hydrationDays = new Set(hydrationLogs.map(h => h.loggedAt.toISOString().split('T')[0]));
      const totalMl = hydrationLogs.reduce((acc, h) => acc + h.amountMl, 0);
      hydration = {
        totalDaysLogged: hydrationDays.size,
        totalMl,
        avgDailyMl: Math.round(totalMl / Math.max(1, hydrationDays.size)),
      };
    }

    // 5. Biometria wearable (Anti-Double-Counting: calorie attive solo informative)
    const biometricRows = this.prisma.dailyBiometric?.findMany
      ? await this.prisma.dailyBiometric.findMany({
          where: { userId, deletedAt: null, dateKey: { gte: startKey, lte: endKey } },
          select: {
            dateKey: true,
            steps: true,
            sleepMinutes: true,
            restingHeartRateBpm: true,
            hrvMs: true,
            activeCaloriesKcal: true,
          },
        })
      : [];

    let biometrics: ContextSnapshot['biometrics'];
    if (biometricRows.length > 0) {
      const distinctDays = new Set(biometricRows.map(b => b.dateKey));
      biometrics = {
        daysWithData: distinctDays.size,
        avgSteps: averageOrNull(biometricRows.map(b => b.steps)),
        avgSleepMinutes: averageOrNull(biometricRows.map(b => b.sleepMinutes)),
        avgRestingHeartRateBpm: averageOrNull(biometricRows.map(b => b.restingHeartRateBpm)),
        avgHrvMs: averageOrNull(biometricRows.map(b => b.hrvMs), false),
        avgActiveCaloriesKcal: averageOrNull(biometricRows.map(b => b.activeCaloriesKcal)),
        includedInCalorieBalance: false,
        activeCaloriesDisclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
      };
    }

    // 6. Volume muscolare settimanale (13 gruppi MEV/MAV/MRV)
    let muscleVolume: ContextSnapshot['muscleVolume'];
    if (workoutLogs.length > 0) {
      const windowDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400_000));
      const weeksDivisor = Math.max(1, windowDays / 7);
      const heatmap = calculateMuscleVolumeHeatmap({
        weeksDivisor,
        sessions: workoutLogs.map(w => ({
          logId: w.id,
          exercises: w.logExercises.map(ex => {
            const exerciseMeta = (ex as {
              exercise?: {
                id?: string | null;
                category?: string | null;
                primaryMuscleGroup?: string | null;
                secondaryMuscleGroups?: unknown;
                isUnilateral?: boolean | null;
              } | null;
            }).exercise;
            const secondary = Array.isArray(exerciseMeta?.secondaryMuscleGroups)
              ? exerciseMeta.secondaryMuscleGroups.filter((g): g is string => typeof g === 'string')
              : null;
            return {
              exerciseId: ex.exerciseId ?? exerciseMeta?.id ?? null,
              exerciseName: ex.exerciseNameSnapshot,
              category: exerciseMeta?.category ?? null,
              primaryMuscleGroup: exerciseMeta?.primaryMuscleGroup ?? null,
              secondaryMuscleGroups: secondary,
              isUnilateral: exerciseMeta?.isUnilateral ?? false,
              isSkipped: ex.isSkipped,
              sets: ex.logSets.map(s => ({
                setType: s.setType,
                repsCompleted: s.repsCompleted,
                weightKg: s.weightKg,
              })),
            };
          }),
        })),
      });

      const totalEffectiveSets = Math.round(
        heatmap.muscles.reduce((acc, m) => acc + m.effectiveSets, 0) * 10,
      ) / 10;

      if (totalEffectiveSets > 0) {
        muscleVolume = {
          windowDays,
          totalEffectiveSets,
          underMev: heatmap.muscles
            .filter(m => m.status === MuscleVolumeStatus.BELOW_MEV && m.effectiveSets > 0)
            .map(m => ({
              muscleGroup: m.muscleGroup,
              labelIt: m.labelIt,
              effectiveSets: m.effectiveSets,
              mev: m.thresholds.mev,
            })),
          optimalMav: heatmap.muscles
            .filter(m => m.status === MuscleVolumeStatus.OPTIMAL_MAV)
            .map(m => ({
              muscleGroup: m.muscleGroup,
              labelIt: m.labelIt,
              effectiveSets: m.effectiveSets,
            })),
          overMrv: heatmap.muscles
            .filter(m => m.status === MuscleVolumeStatus.OVER_MRV)
            .map(m => ({
              muscleGroup: m.muscleGroup,
              labelIt: m.labelIt,
              effectiveSets: m.effectiveSets,
              mrv: m.thresholds.mrv,
            })),
        };
      }
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        heightCm: user.heightCm,
        sex: user.sex,
        birthDate: user.birthDate ? user.birthDate.toISOString().split('T')[0] : null,
        lifestyleMultiplier: user.lifestyleMultiplier,
        targetWeightKg: user.userSettings?.targetWeightKg,
        coachTone: user.userSettings?.coachTone || 'KAIZEN',
        isPregnant: Boolean(user.userSettings?.isPregnant),
        isLactating: Boolean(user.userSettings?.isLactating),
      },
      timeframe: {
        dateStart: startKey,
        dateEnd: endKey,
      },
      measurements: {
        currentWeightKg: currentWeight,
        previousWeightKg: prevWeight,
        deltaWeightKg: deltaWeight,
        bodyFatPercentage: recentMeasurements[0]?.bodyFatPercentage,
        recentMeasurements: recentMeasurements.map(m => ({
          date: m.recordedAt.toISOString().split('T')[0],
          weightKg: m.weightKg,
          bodyFatPercentage: m.bodyFatPercentage,
        })),
      },
      nutrition: {
        totalDaysLogged,
        avgDailyCalories,
        avgDailyProteinG,
        avgDailyCarbsG,
        avgDailyFatG,
        estimatedTdeeCalories: estimatedTdee,
        calorieBalanceDiff,
      },
      workout: {
        totalSessions: workoutLogs.length,
        totalDurationMinutes: totalDuration,
        totalWorkingVolumeKg,
        totalEstimatedCaloriesBurned: Math.round(totalCalsBurned),
        sessions,
      },
      ...(hydration ? { hydration } : {}),
      ...(biometrics ? { biometrics } : {}),
      ...(muscleVolume ? { muscleVolume } : {}),
    };
  }
}
