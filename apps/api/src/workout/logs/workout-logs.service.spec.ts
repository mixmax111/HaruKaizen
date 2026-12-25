import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { WorkoutLogsService } from './workout-logs.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SetType, WorkoutBlockType } from '@harukaizen/shared';
import {
  AddLogExerciseDto,
  ReorderLogExercisesDto,
  SkipLogExerciseDto,
} from './dto/workout-log.dto.js';

describe('WorkoutLogsService', () => {
  let service: WorkoutLogsService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      $transaction: vi.fn(async (cb) => cb(mockPrisma)),
      exercise: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn().mockResolvedValue(null),
      },
      workoutPlan: {
        findUnique: vi.fn(),
      },
      workoutDay: {
        findUnique: vi.fn(),
      },
      workoutLog: {
        create: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      workoutLogExercise: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn(),
      },
      workoutLogSet: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      measurement: {
        findFirst: vi.fn(),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({ birthDate: new Date('1995-01-01') }),
      },
    };

    service = new WorkoutLogsService(mockPrisma as unknown as PrismaService);
  });

  it('should accurately calculate volume excluding WARMUP sets and calculate calories with biomechanical engine', async () => {
    const started = new Date(Date.now() - 60 * 60 * 1000); // 60 minuti fa (telefono lasciato aperto)

    mockPrisma.workoutLog.findUnique.mockResolvedValueOnce({
      id: 'log-1',
      userId: 'user-1',
      startedAt: started,
      finishedAt: null,
      deletedAt: null,
      logExercises: [
        {
          id: 'ex-1',
          isSkipped: false,
          exerciseNameSnapshot: 'Panca Piana',
          logSets: [
            { setType: SetType.WARMUP, repsCompleted: 15, weightKg: 50 }, // Warmup: NON conta nel volume
            { setType: SetType.WORKING, repsCompleted: 10, weightKg: 100, rpe: 8 }, // 1000 kg
            { setType: SetType.FAILURE, repsCompleted: 8, weightKg: 100, rpe: 9 },  // 800 kg
          ],
        },
        {
          id: 'ex-2',
          isSkipped: true, // Skipped: NON conta
          exerciseNameSnapshot: 'Croci Manubri',
          logSets: [
            { setType: SetType.WORKING, repsCompleted: 10, weightKg: 80 },
          ],
        },
      ],
    });

    mockPrisma.measurement.findFirst.mockResolvedValueOnce({
      weightKg: 80,
    });

    mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
      id: 'log-1',
      ...args.data,
      logExercises: [],
    }));

    const result = await service.finishSession('user-1', 'log-1');

    // Volume effettivo = (10 * 100) + (8 * 100) = 1800 kg
    expect(result.summary.totalWorkingVolumeKg).toBe(1800);
    // Capping anti-inattività: 60 minuti di wall-clock con solo 3 serie vengono cappati alla durata effettiva (~6-8 min)
    expect(result.summary.durationMinutes).toBeLessThan(15);
    // Calorie biomeccaniche per 3 serie (1 warmup + 2 working a 100kg con 80kg bw)
    // Dispendio netto: ~16 kcal. Dispendio lordo: ~30-40 kcal.
    expect(result.summary.caloriesBurned).toBeGreaterThanOrEqual(15);
    expect(result.summary.caloriesBurned).toBeLessThanOrEqual(45);
    expect((result.summary as any).grossCaloriesBurned).toBeGreaterThanOrEqual(25);
  });

  it('underage user workout expenditure blocks adult MET calculation and requires manual calories', async () => {
    const started = new Date(Date.now() - 30 * 60 * 1000);

    // Utente minorenne (16 anni)
    const minorBirthDate = new Date();
    minorBirthDate.setFullYear(minorBirthDate.getFullYear() - 16);
    mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: minorBirthDate });

    mockPrisma.workoutLog.findUnique.mockResolvedValueOnce({
      id: 'log-minor',
      userId: 'user-minor',
      startedAt: started,
      finishedAt: null,
      deletedAt: null,
      logExercises: [
        {
          id: 'ex-1',
          isSkipped: false,
          exerciseNameSnapshot: 'Squat',
          logSets: [
            { setType: SetType.WORKING, repsCompleted: 10, weightKg: 80 },
          ],
        },
      ],
    });

    mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 65 });

    mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
      id: 'log-minor',
      ...args.data,
      logExercises: [],
    }));

    // Caso 1: Senza manualCaloriesBurned -> finalCaloriesBurned deve essere null (MET bloccato)
    const resultNoManual = await service.finishSession('user-minor', 'log-minor');
    expect(resultNoManual.summary.caloriesBurned).toBeNull();

    // Caso 2: Con manualCaloriesBurned -> finalCaloriesBurned usa il valore manuale
    mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: minorBirthDate });
    mockPrisma.workoutLog.findUnique.mockResolvedValueOnce({
      id: 'log-minor-2',
      userId: 'user-minor',
      startedAt: started,
      finishedAt: null,
      deletedAt: null,
      logExercises: [],
    });
    mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 65 });
    mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
      id: 'log-minor-2',
      ...args.data,
      logExercises: [],
    }));

    const resultWithManual = await service.finishSession('user-minor', 'log-minor-2', {
      manualCaloriesBurned: 180,
    });
    expect(resultWithManual.summary.caloriesBurned).toBe(180);
    expect(resultWithManual.summary.manualCaloriesBurned).toBe(180);
  });

  describe('Weight resolution cascade & calorie estimation blockers', () => {
    const started = new Date('2026-06-01T10:00:00Z');
    const workoutDate = new Date('2026-06-01T10:00:00Z');

    const baseLog = {
      id: 'log-test',
      userId: 'user-test',
      date: workoutDate,
      startedAt: started,
      finishedAt: null,
      deletedAt: null,
      logExercises: [
        {
          id: 'ex-1',
          isSkipped: false,
          exerciseNameSnapshot: 'Bench Press',
          logSets: [
            { setType: SetType.WORKING, repsCompleted: 10, weightKg: 80, rpe: 8 },
            { setType: SetType.WORKING, repsCompleted: 10, weightKg: 80, rpe: 8 },
          ],
        },
      ],
    };

    it('blocks calorie calculation when birthDate is null (unknown age)', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: null });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(baseLog);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 75 });
      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
        id: 'log-test',
        ...args.data,
        logExercises: [],
      }));

      const res = await service.finishSession('user-test', 'log-test');
      expect(res.summary.caloriesBurned).toBeNull();
    });

    it('allows manual calories even when birthDate is null (unknown age)', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: null });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(baseLog);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 75 });
      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
        id: 'log-test',
        ...args.data,
        logExercises: [],
      }));

      const res = await service.finishSession('user-test', 'log-test', {
        manualCaloriesBurned: 220,
      });
      expect(res.summary.caloriesBurned).toBe(220);
      expect(res.summary.manualCaloriesBurned).toBe(220);
    });

    it('blocks calorie calculation when weight is unknown (no measurements)', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(baseLog);
      // Historical measurement: null
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null);
      // Profile measurement: null
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null);
      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
        id: 'log-test',
        ...args.data,
        logExercises: [],
      }));

      const res = await service.finishSession('user-test', 'log-test');
      expect(res.summary.caloriesBurned).toBeNull();
    });

    it('allows manual calories when weight is unknown (no measurements)', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(baseLog);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null);
      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
        id: 'log-test',
        ...args.data,
        logExercises: [],
      }));

      const res = await service.finishSession('user-test', 'log-test', {
        manualCaloriesBurned: 310,
      });
      expect(res.summary.caloriesBurned).toBe(310);
      expect(res.summary.manualCaloriesBurned).toBe(310);
    });

    it('cascade case 1: uses historical measurement when recordedAt <= workout date', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(baseLog);
      // Historical measurement exists
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 85, recordedAt: new Date('2026-05-30') });
      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
        id: 'log-test',
        ...args.data,
        logExercises: [],
      }));

      const res = await service.finishSession('user-test', 'log-test');
      expect(res.summary.caloriesBurned).not.toBeNull();
      expect(res.summary.caloriesBurned).toBeGreaterThan(0);
      // Should have queried measurement once with recordedAt <= workout.date
      expect(mockPrisma.measurement.findFirst).toHaveBeenCalledWith({
        where: {
          userId: 'user-test',
          deletedAt: null,
          recordedAt: { lte: workoutDate },
        },
        orderBy: { recordedAt: 'desc' },
      });
    });

    it('cascade case 2: falls back to latest profile measurement when no historical measurement <= workout date', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(baseLog);
      // Historical measurement: null
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null);
      // Profile measurement: exists (e.g. recorded today)
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 78, recordedAt: new Date('2026-06-05') });
      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
        id: 'log-test',
        ...args.data,
        logExercises: [],
      }));

      const res = await service.finishSession('user-test', 'log-test');
      expect(res.summary.caloriesBurned).not.toBeNull();
      expect(res.summary.caloriesBurned).toBeGreaterThan(0);
      // Second findFirst should query user latest measurement without lte filter
      expect(mockPrisma.measurement.findFirst).toHaveBeenNthCalledWith(2, {
        where: {
          userId: 'user-test',
          deletedAt: null,
        },
        orderBy: { recordedAt: 'desc' },
      });
    });

    it('cascade case 3: when neither historical nor profile measurement exists, weight is unknown and calories are null', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(baseLog);
      // Historical: null
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null);
      // Profile: null
      mockPrisma.measurement.findFirst.mockResolvedValueOnce(null);
      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
        id: 'log-test',
        ...args.data,
        logExercises: [],
      }));

      const res = await service.finishSession('user-test', 'log-test');
      expect(res.summary.caloriesBurned).toBeNull();
    });

    it('returns weightWarning "peso non aggiornato" if measurement is older than 90 days without blocking estimate', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(baseLog); // workoutDate = 2026-06-01
      // 100 days older than workoutDate
      const oldRecordedAt = new Date('2026-02-20T10:00:00Z');
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 82, recordedAt: oldRecordedAt });
      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
        id: 'log-test',
        ...args.data,
        logExercises: [],
      }));

      const res = await service.finishSession('user-test', 'log-test');
      expect(res.summary.caloriesBurned).not.toBeNull();
      expect(res.summary.caloriesBurned).toBeGreaterThan(0);
      expect(res.summary.weightWarning).toBe('peso non aggiornato');
    });

    it('returns weightWarning null if measurement is recent (<= 90 days)', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ birthDate: new Date('1990-01-01') });
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce(baseLog); // workoutDate = 2026-06-01
      // 30 days old
      const recentRecordedAt = new Date('2026-05-02T10:00:00Z');
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 82, recordedAt: recentRecordedAt });
      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) => Promise.resolve({
        id: 'log-test',
        ...args.data,
        logExercises: [],
      }));

      const res = await service.finishSession('user-test', 'log-test');
      expect(res.summary.caloriesBurned).not.toBeNull();
      expect(res.summary.weightWarning).toBeNull();
    });
  });

  describe('Session & Set Ownership Guards', () => {
    it('startSession blocks private foreign planId and sanitizes public foreign planId', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'private-plan',
        userId: 'other-user',
        isPublic: false,
        deletedAt: null,
      });

      await expect(
        service.startSession('user-1', { dayNameSnapshot: 'Push', planId: 'private-plan' }),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'public-plan',
        userId: 'other-user',
        isPublic: true,
        deletedAt: null,
      });
      mockPrisma.workoutLog.create.mockResolvedValueOnce({
        id: 'log-pub',
        userId: 'user-1',
        planId: 'public-plan',
        workoutPlan: {
          id: 'public-plan',
          userId: 'other-user',
          name: 'Public Plan',
          origin: 'USER',
          isPublic: true,
          aiReasoning: 'SECRET',
          clinicalWarning: 'SECRET_WARNING',
          createdAt: new Date(),
          updatedAt: new Date(),
          workoutDays: [],
        },
        logExercises: [],
      });

      const res = await service.startSession('user-1', {
        dayNameSnapshot: 'Push',
        planId: 'public-plan',
      });
      expect((res.workoutPlan as any).aiReasoning).toBeUndefined();
      expect((res.workoutPlan as any).userId).toBeUndefined();
      expect(res.workoutPlan?.name).toBe('Public Plan');
    });

    it('addSet rejects colliding clientSideId from a different exercise or user', async () => {
      mockPrisma.workoutLogExercise.findUnique.mockResolvedValueOnce({
        id: 'ex-1',
        workoutLog: { userId: 'user-1', deletedAt: null, finishedAt: null },
      });
      mockPrisma.workoutLogSet.findUnique.mockResolvedValueOnce({
        id: 'set-foreign',
        workoutLogExerciseId: 'ex-other',
        logExercise: { workoutLog: { userId: 'user-2', finishedAt: null } },
      });

      await expect(
        service.addSet('user-1', 'ex-1', {
          orderIndex: 1,
          setType: SetType.WORKING,
          clientSideId: 'dup-id',
        }),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.workoutLogExercise.findUnique.mockResolvedValueOnce({
        id: 'ex-1',
        workoutLog: { userId: 'user-1', deletedAt: null, finishedAt: null },
      });
      mockPrisma.workoutLogSet.findUnique.mockResolvedValueOnce({
        id: 'set-same-user-other-ex',
        workoutLogExerciseId: 'ex-2',
        logExercise: { workoutLog: { userId: 'user-1', finishedAt: null } },
      });

      await expect(
        service.addSet('user-1', 'ex-1', {
          orderIndex: 1,
          setType: SetType.WORKING,
          clientSideId: 'dup-id-2',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Sprint 7 Gym Pro (Ghost Batch, Overload, 1RM/PR Detection & History)', () => {
    it('finishSession detects WEIGHT_PR, E1RM_PR, and VOLUME_PR against prior logs and ignores WARMUP/skipped', async () => {
      const started = new Date(Date.now() - 20 * 60 * 1000);

      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce({
        id: 'log-curr',
        userId: 'user-1',
        date: new Date('2026-12-14T10:00:00.000Z'),
        startedAt: started,
        finishedAt: null,
        deletedAt: null,
        logExercises: [
          {
            id: 'lex-bench',
            exerciseId: 'ex-bench',
            isSkipped: false,
            exerciseNameSnapshot: 'Panca Piana',
            exercise: { name: 'Panca Piana' },
            logSets: [
              { orderIndex: 1, setOrder: 1, setType: SetType.WARMUP, repsCompleted: 5, weightKg: 140, rpe: 5 },
              { orderIndex: 2, setOrder: 2, setType: SetType.WORKING, repsCompleted: 8, weightKg: 105, rpe: 8.5 },
              { orderIndex: 3, setOrder: 3, setType: SetType.WORKING, repsCompleted: 8, weightKg: 105, rpe: 9 },
            ],
          },
          {
            id: 'lex-skip',
            exerciseId: 'ex-squat',
            isSkipped: true,
            exerciseNameSnapshot: 'Squat',
            exercise: { name: 'Squat' },
            logSets: [
              { orderIndex: 1, setOrder: 1, setType: SetType.WORKING, repsCompleted: 5, weightKg: 250, rpe: 9 },
            ],
          },
        ],
      });

      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 80 });
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        {
          id: 'log-prev',
          date: new Date('2026-12-07T10:00:00.000Z'),
          dayNameSnapshot: 'Push Day',
          logExercises: [
            {
              exerciseId: 'ex-bench',
              isSkipped: false,
              logSets: [
                { orderIndex: 1, setOrder: 1, setType: SetType.WORKING, repsCompleted: 8, weightKg: 100, rpe: 8 },
                { orderIndex: 2, setOrder: 2, setType: SetType.WORKING, repsCompleted: 8, weightKg: 100, rpe: 8 },
              ],
            },
          ],
        },
      ]);

      mockPrisma.workoutLog.update.mockImplementationOnce((args: any) =>
        Promise.resolve({
          id: 'log-curr',
          ...args.data,
          logExercises: [],
        }),
      );

      const res = await service.finishSession('user-1', 'log-curr');

      expect(res.summary.newPRs).toHaveLength(1);
      expect(res.summary.newPRs[0]).toMatchObject({
        exerciseId: 'ex-bench',
        exerciseName: 'Panca Piana',
        newPrTypes: ['WEIGHT_PR', 'E1RM_PR', 'VOLUME_PR'],
        bestWeightKg: 105,
        sessionVolumeKg: 1680,
      });
      expect(res.summary.newPRs[0].best1RmKg).toBe(133);
    });

    it('getGhostBatch returns ghost sets + INCREASE_WEIGHT overload and ESTABLISH_BASELINE for unlogged exercise', async () => {
      mockPrisma.exercise.findMany.mockResolvedValueOnce([
        { id: 'ex-bench', name: 'Panca Piana', category: 'CHEST', equipment: 'BARBELL' },
        { id: 'ex-row', name: 'Rematore Bilanciere', category: 'BACK', equipment: 'BARBELL' },
      ]);
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        {
          id: 'log-1',
          date: new Date('2026-12-10T10:00:00.000Z'),
          dayNameSnapshot: 'Upper A',
          logExercises: [
            {
              exerciseId: 'ex-bench',
              isSkipped: false,
              exerciseNameSnapshot: 'Panca Piana',
              exercise: { id: 'ex-bench', name: 'Panca Piana', category: 'CHEST', equipment: 'BARBELL' },
              logSets: [
                { orderIndex: 1, setOrder: 1, setType: SetType.WORKING, repsCompleted: 10, weightKg: 80, rpe: 8 },
                { orderIndex: 2, setOrder: 2, setType: SetType.WORKING, repsCompleted: 10, weightKg: 80, rpe: 8 },
              ],
            },
          ],
        },
      ]);

      const batch = await service.getGhostBatch('user-1', {
        exerciseIds: ['ex-bench', 'ex-row'],
        repsTargets: { 'ex-bench': '8-10', 'ex-row': '8-12' },
        excludeLogId: 'log-active',
      });

      expect(batch.byExerciseId['ex-bench'].hasHistory).toBe(true);
      expect(batch.byExerciseId['ex-bench'].ghostSets).toHaveLength(2);
      expect(batch.byExerciseId['ex-bench'].overload.action).toBe('INCREASE_WEIGHT');
      expect(batch.byExerciseId['ex-bench'].overload.recommendedWeightKg).toBe(82.5);
      expect(batch.byExerciseId['ex-row'].hasHistory).toBe(false);
      expect(batch.byExerciseId['ex-row'].overload.action).toBe('ESTABLISH_BASELINE');
    });

    it('getPersonalRecordsOverview summarizes PRs across exercises sorted by latest activity', async () => {
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        {
          id: 'log-old',
          date: new Date('2026-12-01T10:00:00.000Z'),
          dayNameSnapshot: 'Pull',
          logExercises: [
            {
              exerciseId: 'ex-row',
              isSkipped: false,
              exerciseNameSnapshot: 'Rematore',
              exercise: { id: 'ex-row', name: 'Rematore Bilanciere', category: 'BACK', equipment: 'BARBELL' },
              logSets: [{ orderIndex: 1, setOrder: 1, setType: SetType.WORKING, repsCompleted: 8, weightKg: 90, rpe: 8 }],
            },
          ],
        },
        {
          id: 'log-new',
          date: new Date('2026-12-12T10:00:00.000Z'),
          dayNameSnapshot: 'Push',
          logExercises: [
            {
              exerciseId: 'ex-bench',
              isSkipped: false,
              exerciseNameSnapshot: 'Panca Piana',
              exercise: { id: 'ex-bench', name: 'Panca Piana', category: 'CHEST', equipment: 'BARBELL' },
              logSets: [{ orderIndex: 1, setOrder: 1, setType: SetType.WORKING, repsCompleted: 5, weightKg: 100, rpe: 8 }],
            },
          ],
        },
      ]);

      const overview = await service.getPersonalRecordsOverview('user-1');

      expect(overview.records).toHaveLength(2);
      expect(overview.records[0].exerciseId).toBe('ex-bench');
      expect(overview.records[0].personalRecords.bestWeightKg).toBe(100);
      expect(overview.records[1].exerciseId).toBe('ex-row');
      expect(overview.records[1].personalRecords.bestWeightKg).toBe(90);
    });

    it('getExerciseHistory calculates 1RM formulas, respects limit, and throws NotFoundException on unknown exercise', async () => {
      mockPrisma.exercise.findUnique.mockResolvedValueOnce(null);
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([]);

      await expect(
        service.getExerciseHistory('user-1', 'unknown-ex'),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.exercise.findUnique.mockResolvedValueOnce({
        id: 'ex-squat',
        name: 'Squat',
        category: 'LEGS',
        equipment: 'BARBELL',
        deletedAt: null,
      });
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        {
          id: 'log-1',
          date: new Date('2026-12-01T10:00:00.000Z'),
          dayNameSnapshot: 'Legs A',
          logExercises: [
            {
              exerciseId: 'ex-squat',
              isSkipped: false,
              exerciseNameSnapshot: 'Squat',
              exercise: { id: 'ex-squat', name: 'Squat', category: 'LEGS', equipment: 'BARBELL' },
              logSets: [{ orderIndex: 1, setOrder: 1, setType: SetType.WORKING, repsCompleted: 5, weightKg: 120, rpe: 8 }],
            },
          ],
        },
        {
          id: 'log-2',
          date: new Date('2026-12-08T10:00:00.000Z'),
          dayNameSnapshot: 'Legs B',
          logExercises: [
            {
              exerciseId: 'ex-squat',
              isSkipped: false,
              exerciseNameSnapshot: 'Squat',
              exercise: { id: 'ex-squat', name: 'Squat', category: 'LEGS', equipment: 'BARBELL' },
              logSets: [{ orderIndex: 1, setOrder: 1, setType: SetType.WORKING, repsCompleted: 6, weightKg: 125, rpe: 8.5 }],
            },
          ],
        },
      ]);

      const history = await service.getExerciseHistory('user-1', 'ex-squat', '5-6', '1', 'BRZYCKI');

      expect(history.exercise.name).toBe('Squat');
      expect(history.progression.totalSessions).toBe(2);
      expect(history.progression.points).toHaveLength(1);
      expect(history.progression.points[0].logId).toBe('log-2');
      // 125 * (36 / (37 - 6)) = 145.2
      expect(history.progression.allTimeBest1RmKg).toBe(145.2);
      expect(history.ghostAndOverload.overload.action).toBe('INCREASE_WEIGHT');
      expect(history.ghostAndOverload.overload.recommendedWeightKg).toBe(127.5);
    });
  });

  describe('Sprint 8 Spec A2 (Supersets/Circuits, Undo Set Delete, Unskip & Live Reorder)', () => {
    it('startSession with workoutDayId copies orderIndex and block fields from selected WorkoutDay', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        userId: 'user-1',
        isPublic: false,
        deletedAt: null,
        workoutDays: [
          {
            id: 'day-1',
            exercises: [
              {
                exerciseId: 'ex-2',
                orderIndex: 2,
                blockId: 'blk-ss',
                blockType: 'SUPERSET',
                blockPosition: 2,
                roundRestSeconds: 90,
                intraBlockRestSeconds: 15,
                notes: 'Second in superset',
                exercise: { name: 'Croci Manubri' },
              },
              {
                exerciseId: 'ex-1',
                orderIndex: 1,
                blockId: 'blk-ss',
                blockType: 'SUPERSET',
                blockPosition: 1,
                roundRestSeconds: 90,
                intraBlockRestSeconds: 15,
                notes: null,
                exercise: { name: 'Panca Piana' },
              },
              {
                exerciseId: 'ex-orphan',
                orderIndex: 3,
                blockId: 'blk-single',
                blockType: 'SUPERSET',
                blockPosition: 1,
                roundRestSeconds: 60,
                intraBlockRestSeconds: null,
                notes: null,
                exercise: { name: 'Curl Bilanciere' },
              },
            ],
          },
        ],
      });

      mockPrisma.workoutLog.create.mockImplementationOnce(async (args: any) => ({
        id: 'log-seeded',
        ...args.data,
        logExercises: args.data.logExercises?.create ?? [],
      }));

      const result = await service.startSession('user-1', {
        dayNameSnapshot: 'Upper A',
        planId: 'plan-1',
        workoutDayId: 'day-1',
      });

      const createCall = mockPrisma.workoutLog.create.mock.calls[0][0];
      const seeded = createCall.data.logExercises.create;

      expect(seeded).toHaveLength(3);
      expect(seeded[0]).toMatchObject({
        exerciseId: 'ex-1',
        exerciseNameSnapshot: 'Panca Piana',
        orderIndex: 1,
        blockId: 'blk-ss',
        blockType: WorkoutBlockType.SUPERSET,
        blockPosition: 1,
        roundRestSeconds: 90,
        intraBlockRestSeconds: 15,
      });
      expect(seeded[1]).toMatchObject({
        exerciseId: 'ex-2',
        exerciseNameSnapshot: 'Croci Manubri',
        orderIndex: 2,
        blockId: 'blk-ss',
        blockType: WorkoutBlockType.SUPERSET,
        blockPosition: 2,
        roundRestSeconds: 90,
        intraBlockRestSeconds: 15,
      });
      expect(seeded[2]).toMatchObject({
        exerciseId: 'ex-orphan',
        exerciseNameSnapshot: 'Curl Bilanciere',
        orderIndex: 3,
        blockId: null,
        blockType: WorkoutBlockType.STRAIGHT,
        blockPosition: null,
        roundRestSeconds: null,
        intraBlockRestSeconds: null,
      });
      expect(result.id).toBe('log-seeded');
    });

    it('addExercise persists block fields and defaults orderIndex to maxExistingOrderIndex + 1', async () => {
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce({
        id: 'log-1',
        userId: 'user-1',
        deletedAt: null,
        finishedAt: null,
      });
      mockPrisma.workoutLogExercise.findMany.mockResolvedValueOnce([
        { orderIndex: 1 },
        { orderIndex: 4 },
      ]);
      mockPrisma.workoutLogExercise.create.mockImplementationOnce(async (args: any) => ({
        id: 'lex-5',
        ...args.data,
      }));

      const created = await service.addExercise('user-1', 'log-1', {
        exerciseId: 'ex-triceps',
        exerciseNameSnapshot: 'Pushdown Cavo',
        blockId: 'blk-arm',
        blockType: WorkoutBlockType.SUPERSET,
        blockPosition: 2,
        roundRestSeconds: 75,
        intraBlockRestSeconds: 10,
      });

      expect(mockPrisma.workoutLogExercise.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            workoutLogId: 'log-1',
            orderIndex: 5,
            blockId: 'blk-arm',
            blockType: WorkoutBlockType.SUPERSET,
            blockPosition: 2,
            roundRestSeconds: 75,
            intraBlockRestSeconds: 10,
          }),
        }),
      );
      expect(created.orderIndex).toBe(5);
    });

    it('removeSet deletes by id or clientSideId and enforces ownership, finished-session, and 404 guards', async () => {
      // Delete by DB id
      mockPrisma.workoutLogExercise.findUnique.mockResolvedValueOnce({
        id: 'lex-1',
        workoutLog: { userId: 'user-1', deletedAt: null, finishedAt: null },
      });
      mockPrisma.workoutLogSet.findFirst.mockResolvedValueOnce({
        id: 'set-db-1',
        clientSideId: 'set-client-1',
        workoutLogExerciseId: 'lex-1',
      });
      mockPrisma.workoutLogSet.delete.mockResolvedValueOnce({ id: 'set-db-1' });

      const resById = await service.removeSet('user-1', 'lex-1', 'set-db-1');
      expect(resById).toEqual({
        deleted: true,
        setId: 'set-db-1',
        workoutLogExerciseId: 'lex-1',
      });
      expect(mockPrisma.workoutLogSet.delete).toHaveBeenCalledWith({
        where: { id: 'set-db-1' },
      });

      // Delete by clientSideId
      mockPrisma.workoutLogExercise.findUnique.mockResolvedValueOnce({
        id: 'lex-1',
        workoutLog: { userId: 'user-1', deletedAt: null, finishedAt: null },
      });
      mockPrisma.workoutLogSet.findFirst.mockResolvedValueOnce({
        id: 'set-db-2',
        clientSideId: 'set-client-2',
        workoutLogExerciseId: 'lex-1',
      });
      mockPrisma.workoutLogSet.delete.mockResolvedValueOnce({ id: 'set-db-2' });

      const resByClient = await service.removeSet('user-1', 'lex-1', 'set-client-2');
      expect(resByClient).toEqual({
        deleted: true,
        setId: 'set-client-2',
        workoutLogExerciseId: 'lex-1',
      });
      expect(mockPrisma.workoutLogSet.findFirst).toHaveBeenLastCalledWith({
        where: {
          workoutLogExerciseId: 'lex-1',
          OR: [{ id: 'set-client-2' }, { clientSideId: 'set-client-2' }],
        },
      });

      // Cross-user guard
      mockPrisma.workoutLogExercise.findUnique.mockResolvedValueOnce({
        id: 'lex-1',
        workoutLog: { userId: 'other-user', deletedAt: null, finishedAt: null },
      });
      await expect(service.removeSet('user-1', 'lex-1', 'set-db-1')).rejects.toThrow(
        ForbiddenException,
      );

      // Finished session guard
      mockPrisma.workoutLogExercise.findUnique.mockResolvedValueOnce({
        id: 'lex-1',
        workoutLog: { userId: 'user-1', deletedAt: null, finishedAt: new Date() },
      });
      await expect(service.removeSet('user-1', 'lex-1', 'set-db-1')).rejects.toThrow(
        BadRequestException,
      );

      // Not found guard
      mockPrisma.workoutLogExercise.findUnique.mockResolvedValueOnce({
        id: 'lex-1',
        workoutLog: { userId: 'user-1', deletedAt: null, finishedAt: null },
      });
      mockPrisma.workoutLogSet.findFirst.mockResolvedValueOnce(null);
      await expect(service.removeSet('user-1', 'lex-1', 'missing-set')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('skipExercise defaults isSkipped to true when omitted and supports explicit unskip { isSkipped: false }', async () => {
      mockPrisma.workoutLogExercise.findUnique.mockResolvedValueOnce({
        id: 'lex-1',
        workoutLog: { userId: 'user-1', deletedAt: null },
      });
      mockPrisma.workoutLogExercise.update.mockResolvedValueOnce({ id: 'lex-1', isSkipped: true });

      const skipped = await service.skipExercise('user-1', 'lex-1');
      expect(mockPrisma.workoutLogExercise.update).toHaveBeenCalledWith({
        where: { id: 'lex-1' },
        data: { isSkipped: true },
      });
      expect(skipped.isSkipped).toBe(true);

      mockPrisma.workoutLogExercise.findUnique.mockResolvedValueOnce({
        id: 'lex-1',
        workoutLog: { userId: 'user-1', deletedAt: null },
      });
      mockPrisma.workoutLogExercise.update.mockResolvedValueOnce({ id: 'lex-1', isSkipped: false });

      const unskipped = await service.skipExercise('user-1', 'lex-1', false);
      expect(mockPrisma.workoutLogExercise.update).toHaveBeenLastCalledWith({
        where: { id: 'lex-1' },
        data: { isSkipped: false },
      });
      expect(unskipped.isSkipped).toBe(false);
    });

    it('reorderLogExercises normalizes blocks atomically in $transaction and rejects foreign exercise ids', async () => {
      // Reject foreign exercise id
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce({
        id: 'log-1',
        userId: 'user-1',
        deletedAt: null,
        finishedAt: null,
        logExercises: [{ id: 'lex-1', orderIndex: 1 }],
      });

      await expect(
        service.reorderLogExercises('user-1', 'log-1', {
          exercises: [{ id: 'lex-foreign', orderIndex: 1 }],
        }),
      ).rejects.toThrow(BadRequestException);

      // Live reorder + merge 2 exercises into a Superset + dissolve leftover single-exercise block
      mockPrisma.workoutLog.findUnique.mockResolvedValueOnce({
        id: 'log-1',
        userId: 'user-1',
        deletedAt: null,
        finishedAt: null,
        logExercises: [
          {
            id: 'lex-1',
            orderIndex: 1,
            blockId: null,
            blockType: 'STRAIGHT',
            blockPosition: null,
            roundRestSeconds: null,
            intraBlockRestSeconds: null,
          },
          {
            id: 'lex-2',
            orderIndex: 2,
            blockId: 'old-blk',
            blockType: 'SUPERSET',
            blockPosition: 1,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 10,
          },
          {
            id: 'lex-3',
            orderIndex: 3,
            blockId: 'old-blk',
            blockType: 'SUPERSET',
            blockPosition: 2,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 10,
          },
        ],
      });

      const updatedRows = [
        {
          id: 'lex-2',
          orderIndex: 1,
          blockId: 'new-ss',
          blockType: WorkoutBlockType.SUPERSET,
          blockPosition: 1,
          roundRestSeconds: 120,
          intraBlockRestSeconds: 20,
        },
        {
          id: 'lex-1',
          orderIndex: 2,
          blockId: 'new-ss',
          blockType: WorkoutBlockType.SUPERSET,
          blockPosition: 2,
          roundRestSeconds: 120,
          intraBlockRestSeconds: 20,
        },
        {
          id: 'lex-3',
          orderIndex: 3,
          blockId: null,
          blockType: WorkoutBlockType.STRAIGHT,
          blockPosition: null,
          roundRestSeconds: null,
          intraBlockRestSeconds: null,
        },
      ];
      mockPrisma.workoutLogExercise.update.mockResolvedValue({});
      mockPrisma.workoutLogExercise.findMany.mockResolvedValueOnce(updatedRows);

      const res = await service.reorderLogExercises('user-1', 'log-1', {
        exercises: [
          {
            id: 'lex-2',
            orderIndex: 1,
            blockId: 'new-ss',
            blockType: WorkoutBlockType.SUPERSET,
            blockPosition: 1,
            roundRestSeconds: 120,
            intraBlockRestSeconds: 20,
          },
          {
            id: 'lex-1',
            orderIndex: 2,
            blockId: 'new-ss',
            blockType: WorkoutBlockType.SUPERSET,
            blockPosition: 2,
            roundRestSeconds: 120,
            intraBlockRestSeconds: 20,
          },
        ],
      });

      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockPrisma.workoutLogExercise.update).toHaveBeenCalledTimes(3);
      // lex-3 was left alone in 'old-blk' so it must be dissolved to STRAIGHT
      expect(mockPrisma.workoutLogExercise.update).toHaveBeenCalledWith({
        where: { id: 'lex-3' },
        data: {
          orderIndex: 3,
          blockId: null,
          blockType: WorkoutBlockType.STRAIGHT,
          blockPosition: null,
          roundRestSeconds: null,
          intraBlockRestSeconds: null,
        },
      });
      expect(res).toEqual(updatedRows);
    });

    it('DTOs validate nullable block fields, skip toggle, and reorder payload', async () => {
      const addDto = plainToInstance(AddLogExerciseDto, {
        exerciseNameSnapshot: 'Panca',
        orderIndex: 1,
        blockId: null,
        blockType: WorkoutBlockType.STRAIGHT,
        blockPosition: null,
        roundRestSeconds: null,
        intraBlockRestSeconds: null,
      });
      expect(await validate(addDto)).toHaveLength(0);

      const skipDto = plainToInstance(SkipLogExerciseDto, { isSkipped: false });
      expect(await validate(skipDto)).toHaveLength(0);

      const reorderDto = plainToInstance(ReorderLogExercisesDto, {
        exercises: [
          {
            id: 'lex-1',
            orderIndex: 0,
            blockId: 'blk-1',
            blockType: WorkoutBlockType.SUPERSET,
            blockPosition: 1,
            roundRestSeconds: 90,
            intraBlockRestSeconds: null,
          },
        ],
      });
      expect(await validate(reorderDto)).toHaveLength(0);

      const emptyReorderDto = plainToInstance(ReorderLogExercisesDto, { exercises: [] });
      expect((await validate(emptyReorderDto)).length).toBeGreaterThan(0);
    });
  });
});
