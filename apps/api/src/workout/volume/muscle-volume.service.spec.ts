import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AnatomicalMuscleGroup,
  DEFAULT_MUSCLE_VOLUME_THRESHOLDS,
  MuscleVolumeStatus,
} from '@harukaizen/shared';
import { MuscleVolumeService } from './muscle-volume.service.js';
import { MuscleVolumeController } from './muscle-volume.controller.js';
import {
  GetHeatmapQueryDto,
  UpsertMuscleThresholdsDto,
} from './dto/muscle-volume.dto.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';

describe('MuscleVolumeService & DTOs (Spec A1)', () => {
  let service: MuscleVolumeService;
  let mockPrisma: {
    workoutLog: { findMany: ReturnType<typeof vi.fn> };
    muscleVolumeThreshold: {
      findMany: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockPrisma = {
      workoutLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      muscleVolumeThreshold: {
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: vi.fn(async (cb) => cb(mockPrisma)),
    };

    service = new MuscleVolumeService(mockPrisma as unknown as PrismaService);
  });

  describe('getHeatmap', () => {
    it('aggregates multi-joint compound fractional volume, excludes warmups/skipped, keeps unilateral at 1x, and emits camelCase + snake_case DTO fields', async () => {
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        {
          id: 'log-1',
          date: new Date('2026-12-22T10:00:00.000Z'),
          logExercises: [
            {
              exerciseId: 'seed-panca-piana-con-bilanciere',
              exerciseNameSnapshot: 'Panca Piana con Bilanciere',
              isSkipped: false,
              exercise: {
                id: 'seed-panca-piana-con-bilanciere',
                name: 'Panca Piana con Bilanciere',
                category: 'CHEST',
                primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
                secondaryMuscleGroups: [
                  AnatomicalMuscleGroup.FRONT_DELT,
                  AnatomicalMuscleGroup.TRICEPS,
                  AnatomicalMuscleGroup.CHEST, // duplicate primary should be deduplicated
                ],
                isUnilateral: false,
              },
              logSets: [
                { setType: 'WARMUP', repsCompleted: 10, weightKg: 40 },
                { setType: 'WORKING', repsCompleted: 8, weightKg: 80 },
                { setType: 'WORKING', repsCompleted: 8, weightKg: 80 },
                { setType: 'DROPSET', repsCompleted: 10, weightKg: 60 },
                { setType: 'FAILURE', repsCompleted: 6, weightKg: 80 },
              ],
            },
            {
              exerciseId: 'seed-rematore-con-manubrio-singolo',
              exerciseNameSnapshot: 'Rematore con Manubrio Singolo',
              isSkipped: false,
              exercise: {
                id: 'seed-rematore-con-manubrio-singolo',
                name: 'Rematore con Manubrio Singolo',
                category: 'BACK',
                primaryMuscleGroup: AnatomicalMuscleGroup.LATS,
                secondaryMuscleGroups: [AnatomicalMuscleGroup.UPPER_BACK],
                isUnilateral: true,
              },
              logSets: [
                { setType: 'WORKING', repsCompleted: 10, weightKg: 30 },
                { setType: 'WORKING', repsCompleted: 10, weightKg: 30 },
              ],
            },
            {
              exerciseId: 'seed-squat-posteriore-con-bilanciere',
              exerciseNameSnapshot: 'Squat Posteriore con Bilanciere',
              isSkipped: true, // skipped exercise must be excluded even if returned
              exercise: {
                id: 'seed-squat-posteriore-con-bilanciere',
                name: 'Squat Posteriore con Bilanciere',
                category: 'LEGS',
                primaryMuscleGroup: AnatomicalMuscleGroup.QUADS,
                secondaryMuscleGroups: [AnatomicalMuscleGroup.GLUTES],
                isUnilateral: false,
              },
              logSets: [{ setType: 'WORKING', repsCompleted: 8, weightKg: 100 }],
            },
          ],
        },
      ]);

      const result = await service.getHeatmap('user-1', {});

      // Verify Prisma query filters completed non-deleted logs and non-skipped exercises
      expect(mockPrisma.workoutLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user-1',
            deletedAt: null,
            finishedAt: { not: null },
          }),
          include: expect.objectContaining({
            logExercises: expect.objectContaining({
              where: { isSkipped: false },
            }),
          }),
        }),
      );

      expect(result.muscles).toHaveLength(13);
      expect(result.weeksCount).toBe(1);
      expect(result.mesocycleKey).toBe('');
      expect(result.periodStats).toEqual({
        totalSessions: 1,
        totalValidWorkingSets: 6, // 4 chest + 2 unilateral lats
        warmupSetsExcluded: 1,
      });

      const chest = result.muscles.find(
        (m) => m.muscleGroup === AnatomicalMuscleGroup.CHEST,
      )!;
      expect(chest.muscle_group).toBe(AnatomicalMuscleGroup.CHEST);
      expect(chest.primarySets).toBe(4);
      expect(chest.primary_sets).toBe(4);
      expect(chest.secondarySets).toBe(0);
      expect(chest.secondary_sets).toBe(0);
      expect(chest.effectiveSets).toBe(4);
      expect(chest.effective_sets).toBe(4);
      expect(chest.periodTotalEffectiveSets).toBe(4);
      expect(chest.status).toBe(MuscleVolumeStatus.BELOW_MEV);
      expect(chest.isZeroVolumeWithSessions).toBe(false);
      expect(chest.legacyMacroCategory).toBe('CHEST');
      expect(chest.labelIt).toBe('Petto');
      expect(chest.breakdown).toHaveLength(1);

      const frontDelt = result.muscles.find(
        (m) => m.muscleGroup === AnatomicalMuscleGroup.FRONT_DELT,
      )!;
      expect(frontDelt.primarySets).toBe(0);
      expect(frontDelt.secondarySets).toBe(2); // 4 * 0.5
      expect(frontDelt.effectiveSets).toBe(2);
      expect(frontDelt.effective_sets).toBe(2);

      // Unilateral counts 1x per set (2 sets, not 4)
      const lats = result.muscles.find(
        (m) => m.muscleGroup === AnatomicalMuscleGroup.LATS,
      )!;
      expect(lats.effectiveSets).toBe(2);
      expect(lats.primarySets).toBe(2);

      // Skipped QUADS has 0 sets, but sessions exist with valid sets -> BELOW_MEV + isZeroVolumeWithSessions = true
      const quads = result.muscles.find(
        (m) => m.muscleGroup === AnatomicalMuscleGroup.QUADS,
      )!;
      expect(quads.effectiveSets).toBe(0);
      expect(quads.status).toBe(MuscleVolumeStatus.BELOW_MEV);
      expect(quads.isZeroVolumeWithSessions).toBe(true);

      expect(result.macroSummary).toHaveLength(6);
      expect(result.window.normalizedWeekly).toBe(false);
    });

    it('distinguishes NO_DATA (0 valid sets in period) from BELOW_MEV zero-volume with sessions', async () => {
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        {
          id: 'log-warmup-only',
          date: new Date('2026-12-23T10:00:00.000Z'),
          logExercises: [
            {
              exerciseId: 'seed-panca-piana-con-bilanciere',
              exerciseNameSnapshot: 'Panca Piana con Bilanciere',
              isSkipped: false,
              exercise: {
                id: 'seed-panca-piana-con-bilanciere',
                name: 'Panca Piana con Bilanciere',
                category: 'CHEST',
                primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
                secondaryMuscleGroups: [],
                isUnilateral: false,
              },
              logSets: [{ setType: 'WARMUP', repsCompleted: 12, weightKg: 40 }],
            },
          ],
        },
      ]);

      const result = await service.getHeatmap('user-1', {});
      expect(result.periodStats.totalSessions).toBe(1);
      expect(result.periodStats.totalValidWorkingSets).toBe(0);
      expect(result.periodStats.warmupSetsExcluded).toBe(1);

      for (const muscle of result.muscles) {
        expect(muscle.status).toBe(MuscleVolumeStatus.NO_DATA);
        expect(muscle.isZeroVolumeWithSessions).toBe(false);
      }
    });

    it('normalizes multi-week windows per week while exposing raw periodTotalEffectiveSets, and keeps raw sets on 7-day from/to', async () => {
      const benchLog = {
        id: 'log-4w',
        date: new Date('2026-12-10T10:00:00.000Z'),
        logExercises: [
          {
            exerciseId: 'seed-panca-piana-con-bilanciere',
            exerciseNameSnapshot: 'Panca Piana con Bilanciere',
            isSkipped: false,
            exercise: {
              id: 'seed-panca-piana-con-bilanciere',
              name: 'Panca Piana con Bilanciere',
              category: 'CHEST',
              primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
              secondaryMuscleGroups: [AnatomicalMuscleGroup.TRICEPS],
              isUnilateral: false,
            },
            logSets: Array.from({ length: 16 }, () => ({
              setType: 'WORKING',
              repsCompleted: 8,
              weightKg: 80,
            })),
          },
        ],
      };

      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([benchLog]);
      const multiWeek = await service.getHeatmap('user-1', {
        weeks: 4,
        secondaryWeight: 0.25,
      });

      expect(multiWeek.weeksCount).toBe(4);
      expect(multiWeek.window.normalizedWeekly).toBe(true);
      const chest4w = multiWeek.muscles.find(
        (m) => m.muscleGroup === AnatomicalMuscleGroup.CHEST,
      )!;
      expect(chest4w.effectiveSets).toBe(4); // 16 / 4
      expect(chest4w.periodTotalEffectiveSets).toBe(16);

      const triceps4w = multiWeek.muscles.find(
        (m) => m.muscleGroup === AnatomicalMuscleGroup.TRICEPS,
      )!;
      expect(triceps4w.effectiveSets).toBe(1); // 16 * 0.25 / 4
      expect(triceps4w.periodTotalEffectiveSets).toBe(4); // 16 * 0.25

      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([benchLog]);
      const sevenDay = await service.getHeatmap('user-1', {
        from: '2026-12-18',
        to: '2026-12-25',
      });
      expect(sevenDay.weeksCount).toBe(1);
      expect(sevenDay.window.normalizedWeekly).toBe(false);
      const chest7d = sevenDay.muscles.find(
        (m) => m.muscleGroup === AnatomicalMuscleGroup.CHEST,
      )!;
      expect(chest7d.effectiveSets).toBe(16);
      expect(chest7d.periodTotalEffectiveSets).toBe(16);
    });

    it('rejects inverted date range with BadRequestException', async () => {
      await expect(
        service.getHeatmap('user-1', {
          from: '2026-12-25',
          to: '2026-12-18',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getThresholds (3-tier resolution & null fallback)', () => {
    it('resolves mesocycle -> user -> system default per field with null fallback', async () => {
      mockPrisma.muscleVolumeThreshold.findMany.mockResolvedValueOnce([
        {
          id: 'th-user-chest',
          clientSideId: null,
          mesocycleKey: '',
          muscleGroup: AnatomicalMuscleGroup.CHEST,
          mev: 6,
          mavMin: 10,
          mavMax: null, // falls back to system default 20
          mrv: 24,
          clientUpdatedAt: null,
          updatedAt: new Date(),
        },
        {
          id: 'th-meso-chest',
          clientSideId: null,
          mesocycleKey: 'hypertrophy-block-1',
          muscleGroup: AnatomicalMuscleGroup.CHEST,
          mev: null, // falls back to user 6
          mavMin: null, // falls back to user 10
          mavMax: 18, // mesocycle override
          mrv: null, // falls back to user 24
          clientUpdatedAt: null,
          updatedAt: new Date(),
        },
      ]);

      const result = await service.getThresholds(
        'user-1',
        'hypertrophy-block-1',
      );

      expect(result.mesocycleKey).toBe('hypertrophy-block-1');
      expect(result.thresholds).toHaveLength(13);
      expect(result.userOverrides).toHaveLength(1);
      expect(result.mesocycleOverrides).toHaveLength(1);

      const chest = result.thresholds.find(
        (t) => t.muscleGroup === AnatomicalMuscleGroup.CHEST,
      )!;
      expect(chest.values).toEqual({
        mev: 6,
        mavMin: 10,
        mavMax: 18,
        mrv: 24,
      });
      expect(chest.source).toBe('MESOCYCLE');
      expect(chest.fieldSources).toEqual({
        mev: 'USER',
        mavMin: 'USER',
        mavMax: 'MESOCYCLE',
        mrv: 'USER',
      });

      const quads = result.thresholds.find(
        (t) => t.muscleGroup === AnatomicalMuscleGroup.QUADS,
      )!;
      expect(quads.values).toEqual(
        DEFAULT_MUSCLE_VOLUME_THRESHOLDS[AnatomicalMuscleGroup.QUADS],
      );
      expect(quads.source).toBe('DEFAULT');
    });
  });

  describe('upsertThresholds (PUT thresholds)', () => {
    it('upserts atomically inside $transaction and clears deletedAt on valid thresholds', async () => {
      mockPrisma.muscleVolumeThreshold.findMany
        .mockResolvedValueOnce([]) // pre-validation load
        .mockResolvedValueOnce([
          {
            id: 'th-1',
            clientSideId: 'cs-1',
            mesocycleKey: '',
            muscleGroup: AnatomicalMuscleGroup.CHEST,
            mev: 9,
            mavMin: 13,
            mavMax: 19,
            mrv: 23,
            clientUpdatedAt: new Date('2026-12-25T10:00:00.000Z'),
            updatedAt: new Date(),
          },
        ]);

      const dto: UpsertMuscleThresholdsDto = {
        mesocycleKey: '',
        thresholds: [
          {
            muscleGroup: AnatomicalMuscleGroup.CHEST,
            mev: 9,
            mavMin: 13,
            mavMax: 19,
            mrv: 23,
            clientSideId: 'cs-1',
            clientUpdatedAt: '2026-12-25T10:00:00.000Z',
          },
        ],
      };

      const res = await service.upsertThresholds('user-1', dto);

      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockPrisma.muscleVolumeThreshold.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId_mesocycleKey_muscleGroup: {
              userId: 'user-1',
              mesocycleKey: '',
              muscleGroup: AnatomicalMuscleGroup.CHEST,
            },
          },
          create: expect.objectContaining({
            mev: 9,
            mavMin: 13,
            mavMax: 19,
            mrv: 23,
            deletedAt: null,
          }),
          update: expect.objectContaining({
            mev: 9,
            mavMin: 13,
            mavMax: 19,
            mrv: 23,
            deletedAt: null,
          }),
        }),
      );

      const chest = res.thresholds.find(
        (t) => t.muscleGroup === AnatomicalMuscleGroup.CHEST,
      )!;
      expect(chest.values).toEqual({ mev: 9, mavMin: 13, mavMax: 19, mrv: 23 });
      expect(chest.source).toBe('USER');
    });

    it('throws BadRequestException without committing when MEV > MAV_min (direct or via null fallback) or negative values are passed', async () => {
      await expect(
        service.upsertThresholds('user-1', {
          thresholds: [
            {
              muscleGroup: AnatomicalMuscleGroup.CHEST,
              mev: 15,
              mavMin: 12,
              mavMax: 20,
              mrv: 22,
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.upsertThresholds('user-1', {
          thresholds: [
            {
              muscleGroup: AnatomicalMuscleGroup.CHEST,
              mev: -1,
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      // Mesocycle override with mev=14 and mavMin=null falling back to default mavMin=12 -> incoherent!
      await expect(
        service.upsertThresholds('user-1', {
          mesocycleKey: 'cut-1',
          thresholds: [
            {
              muscleGroup: AnatomicalMuscleGroup.CHEST,
              mev: 14,
              mavMin: null,
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockPrisma.muscleVolumeThreshold.upsert).not.toHaveBeenCalled();
    });
  });

  describe('deleteThreshold (DELETE thresholds/:muscleGroup)', () => {
    it('soft-deletes override and returns fallback resolved threshold', async () => {
      mockPrisma.muscleVolumeThreshold.findMany.mockResolvedValueOnce([
        {
          id: 'th-user-lats',
          clientSideId: null,
          mesocycleKey: '',
          muscleGroup: AnatomicalMuscleGroup.LATS,
          mev: 8,
          mavMin: 14,
          mavMax: 22,
          mrv: 26,
          clientUpdatedAt: null,
          updatedAt: new Date(),
        },
      ]);

      const res = await service.deleteThreshold('user-1', 'LATS', 'meso-1');

      expect(mockPrisma.muscleVolumeThreshold.updateMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          mesocycleKey: 'meso-1',
          muscleGroup: AnatomicalMuscleGroup.LATS,
          deletedAt: null,
        },
        data: {
          deletedAt: expect.any(Date),
        },
      });
      expect(res.deleted).toBe(true);
      expect(res.muscleGroup).toBe(AnatomicalMuscleGroup.LATS);
      expect(res.resolved.source).toBe('USER');
      expect(res.resolved.values).toEqual({
        mev: 8,
        mavMin: 14,
        mavMax: 22,
        mrv: 26,
      });
    });

    it('throws BadRequestException on invalid muscleGroup', async () => {
      await expect(
        service.deleteThreshold('user-1', 'UNKNOWN_MUSCLE'),
      ).rejects.toThrow(BadRequestException);
      expect(
        mockPrisma.muscleVolumeThreshold.updateMany,
      ).not.toHaveBeenCalled();
    });
  });

  describe('DTO Validation & Controller Guard', () => {
    it('accepts empty query strings on GetHeatmapQueryDto and rejects out-of-range weeks/secondaryWeight', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const validQuery = await pipe.transform(
        {
          from: '',
          to: '',
          weeks: '1',
          mesocycleKey: '',
          secondaryWeight: '0.5',
        },
        { type: 'query', metatype: GetHeatmapQueryDto },
      );
      expect(validQuery.from).toBeUndefined();
      expect(validQuery.to).toBeUndefined();
      expect(validQuery.weeks).toBe(1);
      expect(validQuery.mesocycleKey).toBe('');
      expect(validQuery.secondaryWeight).toBe(0.5);

      const invalidWeeks = plainToInstance(GetHeatmapQueryDto, { weeks: '53' });
      expect((await validate(invalidWeeks)).length).toBeGreaterThan(0);

      const invalidWeight = plainToInstance(GetHeatmapQueryDto, {
        secondaryWeight: '1.5',
      });
      expect((await validate(invalidWeight)).length).toBeGreaterThan(0);
    });

    it('preserves null threshold fields on UpsertMuscleThresholdsDto (does not coerce null to 0) and rejects negative values', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const parsed = (await pipe.transform(
        {
          mesocycleKey: 'block-a',
          thresholds: [
            {
              muscleGroup: AnatomicalMuscleGroup.CHEST,
              mev: 10,
              mavMin: null,
              mavMax: 20,
              mrv: null,
            },
          ],
        },
        { type: 'body', metatype: UpsertMuscleThresholdsDto },
      )) as UpsertMuscleThresholdsDto;

      expect(parsed.thresholds[0].mev).toBe(10);
      expect(parsed.thresholds[0].mavMin).toBeNull();
      expect(parsed.thresholds[0].mrv).toBeNull();

      await expect(
        pipe.transform(
          {
            thresholds: [
              {
                muscleGroup: AnatomicalMuscleGroup.CHEST,
                mev: -1,
              },
            ],
          },
          { type: 'body', metatype: UpsertMuscleThresholdsDto },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('protects MuscleVolumeController with JwtAuthGuard', () => {
      const classGuards =
        Reflect.getMetadata('__guards__', MuscleVolumeController) || [];
      expect(classGuards).toContain(JwtAuthGuard);
    });
  });
});
