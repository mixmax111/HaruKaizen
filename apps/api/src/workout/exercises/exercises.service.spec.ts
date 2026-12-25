import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AnatomicalMuscleGroup, ExerciseCategory } from '@harukaizen/shared';
import { ExercisesService } from './exercises.service.js';
import { CreateExerciseDto } from './dto/create-exercise.dto.js';
import { PrismaService } from '../../prisma/prisma.service.js';

describe('ExercisesService — Anatomical Support & Legacy Compatibility', () => {
  let service: ExercisesService;
  let mockPrisma: {
    exercise: {
      create: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
    };
  };

  beforeEach(() => {
    mockPrisma = {
      exercise: {
        create: vi.fn(async ({ data }) => ({ id: 'ex-created', ...data })),
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn(),
      },
    };
    service = new ExercisesService(mockPrisma as unknown as PrismaService);
  });

  describe('create', () => {
    it('deduplicates secondaryMuscleGroups and strips primaryMuscleGroup when explicitly provided', async () => {
      const result = await service.create('user-1', {
        name: 'Custom Incline Press',
        category: ExerciseCategory.CHEST,
        primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
        secondaryMuscleGroups: [
          AnatomicalMuscleGroup.CHEST,
          AnatomicalMuscleGroup.FRONT_DELT,
          AnatomicalMuscleGroup.TRICEPS,
          AnatomicalMuscleGroup.FRONT_DELT,
        ],
        isUnilateral: false,
        equipment: 'Manubri',
        defaultMetValue: 5.5,
      });

      expect(result.primaryMuscleGroup).toBe(AnatomicalMuscleGroup.CHEST);
      expect(result.secondaryMuscleGroups).toEqual([
        AnatomicalMuscleGroup.FRONT_DELT,
        AnatomicalMuscleGroup.TRICEPS,
      ]);
      expect(result.isUnilateral).toBe(false);
    });

    it('deterministically resolves primaryMuscleGroup via resolveExerciseMuscles when omitted for non-CARDIO', async () => {
      const tricepsRes = await service.create('user-1', {
        name: 'French Press Manubrio Singolo',
        category: ExerciseCategory.ARMS,
        secondaryMuscleGroups: [
          AnatomicalMuscleGroup.TRICEPS,
          AnatomicalMuscleGroup.CHEST,
        ],
        defaultMetValue: 4.5,
      });

      expect(tricepsRes.primaryMuscleGroup).toBe(AnatomicalMuscleGroup.TRICEPS);
      expect(tricepsRes.secondaryMuscleGroups).toEqual([
        AnatomicalMuscleGroup.CHEST,
      ]);
      expect(tricepsRes.isUnilateral).toBe(true);

      const fallbackRes = await service.create('user-1', {
        name: 'Movimento Spinta Custom',
        category: ExerciseCategory.SHOULDERS,
        defaultMetValue: 5.0,
      });
      expect(fallbackRes.primaryMuscleGroup).toBe(
        AnatomicalMuscleGroup.FRONT_DELT,
      );
      expect(fallbackRes.secondaryMuscleGroups).toEqual([]);
      expect(fallbackRes.isUnilateral).toBe(false);
    });

    it('keeps primaryMuscleGroup = null and secondaryMuscleGroups = [] when category is CARDIO', async () => {
      const res = await service.create('user-1', {
        name: 'Sprint su Bike',
        category: ExerciseCategory.CARDIO,
        primaryMuscleGroup: AnatomicalMuscleGroup.QUADS,
        secondaryMuscleGroups: [AnatomicalMuscleGroup.CALVES],
        defaultMetValue: 8.5,
      });

      expect(res.primaryMuscleGroup).toBeNull();
      expect(res.secondaryMuscleGroups).toEqual([]);
    });
  });

  describe('findAll', () => {
    it('supports legacy category filter, primaryMuscleGroup filter, and combined filters', async () => {
      await service.findAll(ExerciseCategory.CHEST);
      expect(mockPrisma.exercise.findMany).toHaveBeenLastCalledWith({
        where: { deletedAt: null, category: ExerciseCategory.CHEST },
        orderBy: { name: 'asc' },
      });

      await service.findAll(undefined, 'upper_back');
      expect(mockPrisma.exercise.findMany).toHaveBeenLastCalledWith({
        where: {
          deletedAt: null,
          primaryMuscleGroup: AnatomicalMuscleGroup.UPPER_BACK,
        },
        orderBy: { name: 'asc' },
      });

      await service.findAll(
        ExerciseCategory.BACK,
        AnatomicalMuscleGroup.LATS,
      );
      expect(mockPrisma.exercise.findMany).toHaveBeenLastCalledWith({
        where: {
          deletedAt: null,
          category: ExerciseCategory.BACK,
          primaryMuscleGroup: AnatomicalMuscleGroup.LATS,
        },
        orderBy: { name: 'asc' },
      });
    });
  });

  describe('findOne', () => {
    it('throws NotFoundException when missing or soft-deleted', async () => {
      mockPrisma.exercise.findUnique.mockResolvedValueOnce(null);
      await expect(service.findOne('ex-missing')).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.exercise.findUnique.mockResolvedValueOnce({
        id: 'ex-deleted',
        deletedAt: new Date(),
      });
      await expect(service.findOne('ex-deleted')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('CreateExerciseDto validation', () => {
    it('accepts optional anatomical fields and rejects invalid enum/type values', async () => {
      const validDto = plainToInstance(CreateExerciseDto, {
        name: 'Alzate Laterali Cavo',
        category: ExerciseCategory.SHOULDERS,
        primaryMuscleGroup: AnatomicalMuscleGroup.SIDE_DELT,
        secondaryMuscleGroups: [AnatomicalMuscleGroup.UPPER_BACK],
        isUnilateral: true,
        defaultMetValue: 4.0,
      });
      expect(await validate(validDto)).toHaveLength(0);

      const legacyDto = plainToInstance(CreateExerciseDto, {
        name: 'Legacy Bench',
        category: ExerciseCategory.CHEST,
        defaultMetValue: 5.0,
      });
      expect(await validate(legacyDto)).toHaveLength(0);

      const invalidMuscle = plainToInstance(CreateExerciseDto, {
        name: 'Bad Muscle',
        category: ExerciseCategory.CHEST,
        primaryMuscleGroup: 'NOT_A_MUSCLE',
        defaultMetValue: 5.0,
      });
      const errs = await validate(invalidMuscle);
      expect(errs.some((e) => e.property === 'primaryMuscleGroup')).toBe(true);
    });
  });
});
