import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DataAggregatorService } from './data-aggregator.service.js';
import { NotFoundException } from '@nestjs/common';

describe('DataAggregatorService Spec', () => {
  let service: DataAggregatorService;

  const mockPrisma = {
    user: {
      findUnique: vi.fn(),
    },
    measurement: {
      findMany: vi.fn(),
    },
    nutritionLog: {
      findMany: vi.fn(),
    },
    workoutLog: {
      findMany: vi.fn(),
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    service = new DataAggregatorService(mockPrisma as any);
  });

  it('dovrebbe sollevare NotFoundException se l’utente non esiste', async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);

    await expect(
      service.buildWeeklySnapshot('unknown-user'),
    ).rejects.toThrow(NotFoundException);
  });

  it('dovrebbe aggregare correttamente misurazioni, nutrizione e serie di allenamento nello snapshot', async () => {
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - 28);

    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'alex@harukaizen.dev',
      heightCm: 178,
      birthDate,
      sex: 'M',
      lifestyleMultiplier: 1.55,
      dietTrackingMode: 0,
      userSettings: {
        preferredLlmProvider: 'openai',
      },
    });

    mockPrisma.measurement.findMany.mockResolvedValue([
      { weightKg: 78.5, bodyFatPercentage: 14.2, recordedAt: new Date() },
      { weightKg: 79.0, bodyFatPercentage: 14.5, recordedAt: new Date(Date.now() - 86400000 * 7) },
    ]);

    mockPrisma.nutritionLog.findMany.mockResolvedValue([
      {
        caloriesConsumed: 2400,
        proteinConsumed: 160,
        carbsConsumed: 280,
        fatConsumed: 70,
        loggedAt: new Date(),
      },
    ]);

    mockPrisma.workoutLog.findMany.mockResolvedValue([
      {
        id: 'wlog-1',
        name: 'Gambe & Core',
        startedAt: new Date(),
        completedAt: new Date(Date.now() + 3600000),
        durationMinutes: 60,
        estimatedCaloriesBurned: 450,
        logExercises: [
          {
            exerciseNameSnapshot: 'Squat',
            isSkipped: false,
            logSets: [
              { setType: 'WARMUP', weightKg: 50, repsCompleted: 10 },
              { setType: 'WORKING', weightKg: 100, repsCompleted: 8 },
              { setType: 'WORKING', weightKg: 100, repsCompleted: 8 },
            ],
          },
        ],
      },
    ]);

    const snapshot = await service.buildWeeklySnapshot('user-1');

    expect(snapshot.user.id).toBe('user-1');
    expect(snapshot.measurements.currentWeightKg).toBe(78.5);
    expect(snapshot.measurements.deltaWeightKg).toBe(-0.5);
    expect(snapshot.nutrition.estimatedTdeeCalories).toBeGreaterThan(2000);

    expect(snapshot.nutrition.totalDaysLogged).toBe(1);
    expect(snapshot.nutrition.avgDailyCalories).toBe(2400);

    // Verifica aggregazione workout e calcolo working volume (esclude serie WARMUP: 100*8 + 100*8 = 1600kg)
    expect(snapshot.workout.totalSessions).toBe(1);
    expect(snapshot.workout.totalWorkingVolumeKg).toBe(1600);
    expect(snapshot.workout.sessions[0].exercisesCompleted).toContain('Squat');
  });

  it('dovrebbe riportare totalDaysLogged = 0 e calorieBalanceDiff = null quando non ci sono log nutrizionali', async () => {
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - 28);

    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'alex@harukaizen.dev',
      heightCm: 178,
      birthDate,
      sex: 'M',
      lifestyleMultiplier: 1.55,
      userSettings: {},
    });
    mockPrisma.measurement.findMany.mockResolvedValue([{ weightKg: 78.5, recordedAt: new Date() }]);
    mockPrisma.nutritionLog.findMany.mockResolvedValue([]);
    mockPrisma.workoutLog.findMany.mockResolvedValue([]);

    const snapshot = await service.buildWeeklySnapshot('user-1');

    expect(snapshot.nutrition.totalDaysLogged).toBe(0);
    expect(snapshot.nutrition.avgDailyCalories).toBe(0);
    expect(snapshot.nutrition.estimatedTdeeCalories).toBeGreaterThan(2000);
    expect(snapshot.nutrition.calorieBalanceDiff).toBeNull();
  });

  it('dovrebbe includere idratazione, biometria wearable (Anti-Double-Counting) e volume muscolare quando disponibili', async () => {
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - 30);

    const richPrisma = {
      ...mockPrisma,
      hydrationLog: { findMany: vi.fn() },
      dailyBiometric: { findMany: vi.fn() },
    };

    richPrisma.user.findUnique.mockResolvedValue({
      id: 'user-2',
      email: 'hybrid@harukaizen.dev',
      heightCm: 175,
      birthDate,
      sex: 'F',
      lifestyleMultiplier: 1.4,
      userSettings: { coachTone: 'KAIZEN' },
    });
    richPrisma.measurement.findMany.mockResolvedValue([{ weightKg: 62, recordedAt: new Date() }]);
    richPrisma.nutritionLog.findMany.mockResolvedValue([]);
    richPrisma.workoutLog.findMany.mockResolvedValue([
      {
        id: 'wlog-2',
        dayNameSnapshot: 'Upper A',
        startedAt: new Date(),
        durationMinutes: 50,
        caloriesBurned: 320,
        logExercises: [
          {
            exerciseId: 'ex-bench',
            exerciseNameSnapshot: 'Panca Piana',
            isSkipped: false,
            exercise: {
              id: 'ex-bench',
              category: 'CHEST',
              primaryMuscleGroup: 'CHEST',
              secondaryMuscleGroups: ['TRICEPS', 'ANTERIOR_DELT'],
              isUnilateral: false,
            },
            logSets: [
              { setType: 'WORKING', repsCompleted: 8, weightKg: 45 },
              { setType: 'WORKING', repsCompleted: 8, weightKg: 45 },
              { setType: 'WORKING', repsCompleted: 8, weightKg: 45 },
            ],
          },
        ],
      },
    ]);
    richPrisma.hydrationLog.findMany.mockResolvedValue([
      { amountMl: 1000, loggedAt: new Date('2026-12-25T10:00:00Z') },
      { amountMl: 1200, loggedAt: new Date('2026-12-25T16:00:00Z') },
      { amountMl: 1800, loggedAt: new Date('2026-12-26T12:00:00Z') },
    ]);
    richPrisma.dailyBiometric.findMany.mockResolvedValue([
      {
        dateKey: '2026-12-25',
        steps: 9000,
        sleepMinutes: 450,
        restingHeartRateBpm: 56,
        hrvMs: 64.2,
        activeCaloriesKcal: 420,
      },
      {
        dateKey: '2026-12-26',
        steps: 11000,
        sleepMinutes: 470,
        restingHeartRateBpm: 54,
        hrvMs: 68.4,
        activeCaloriesKcal: 500,
      },
    ]);

    const hybridService = new DataAggregatorService(richPrisma as never);
    const snapshot = await hybridService.buildWeeklySnapshot('user-2');

    expect(snapshot.hydration).toEqual({
      totalDaysLogged: 2,
      totalMl: 4000,
      avgDailyMl: 2000,
    });
    expect(snapshot.biometrics).toMatchObject({
      daysWithData: 2,
      avgSteps: 10000,
      avgSleepMinutes: 460,
      avgRestingHeartRateBpm: 55,
      avgHrvMs: 66.3,
      avgActiveCaloriesKcal: 460,
      includedInCalorieBalance: false,
    });
    expect(snapshot.biometrics?.activeCaloriesDisclaimer).toContain('non sommato');
    expect(snapshot.muscleVolume?.totalEffectiveSets).toBeGreaterThan(0);
  });
});
