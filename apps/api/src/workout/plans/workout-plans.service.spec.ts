import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { WorkoutBlockType } from '@harukaizen/shared';
import { WorkoutPlansService } from './workout-plans.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateWorkoutDayExerciseDto } from './dto/create-workout-plan.dto.js';
import { mapPublicWorkoutPlan } from './dto/public-workout-plan.dto.js';

describe('WorkoutPlansService (Unit Spec)', () => {
  let service: WorkoutPlansService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      $transaction: vi.fn(async (cb) => cb(mockPrisma)),
      workoutPlan: {
        create: vi.fn(),
        findUnique: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn(),
      },
      workoutDay: {
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };

    service = new WorkoutPlansService(mockPrisma as unknown as PrismaService);
  });

  describe('create (Superset / Circuit normalization & dissolution)', () => {
    it('normalizes Superset (2 exercises), Circuit (3 exercises), and dissolves <2-exercise blocks to STRAIGHT', async () => {
      mockPrisma.workoutPlan.create.mockImplementationOnce(async (args: any) => ({
        id: 'plan-new',
        ...args.data,
        workoutDays: [],
      }));

      await service.create('user-1', {
        name: 'Superset & Circuit Plan',
        isActive: true,
        workoutDays: [
          {
            name: 'Day A',
            orderIndex: 1,
            exercises: [
              // Superset (2 exercises)
              {
                exerciseId: 'ex-1',
                orderIndex: 1,
                sets: 3,
                repsTarget: '10',
                restSeconds: 90,
                blockId: 'blk-ss',
                blockType: WorkoutBlockType.SUPERSET,
                blockPosition: 2,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 15,
              },
              {
                exerciseId: 'ex-2',
                orderIndex: 0,
                sets: 3,
                repsTarget: '10',
                restSeconds: 90,
                blockId: 'blk-ss',
                blockType: WorkoutBlockType.SUPERSET,
                blockPosition: 1,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 15,
              },
              // Orphan block (<2 exercises) -> must dissolve to STRAIGHT
              {
                exerciseId: 'ex-3',
                orderIndex: 2,
                sets: 3,
                repsTarget: '12',
                restSeconds: 60,
                blockId: 'blk-orphan',
                blockType: WorkoutBlockType.SUPERSET,
                blockPosition: 1,
                roundRestSeconds: 90,
                intraBlockRestSeconds: 10,
              },
              // Circuit (3 exercises)
              {
                exerciseId: 'ex-4',
                orderIndex: 3,
                sets: 3,
                repsTarget: '15',
                restSeconds: 60,
                blockId: 'blk-circ',
                blockType: WorkoutBlockType.SUPERSET, // intentionally mismatched; normalizes to CIRCUIT
                blockPosition: 1,
                roundRestSeconds: 150,
                intraBlockRestSeconds: 0,
              },
              {
                exerciseId: 'ex-5',
                orderIndex: 4,
                sets: 3,
                repsTarget: '15',
                restSeconds: 60,
                blockId: 'blk-circ',
                blockPosition: 2,
                roundRestSeconds: 150,
              },
              {
                exerciseId: 'ex-6',
                orderIndex: 5,
                sets: 3,
                repsTarget: '15',
                restSeconds: 60,
                blockId: 'blk-circ',
                blockPosition: 3,
                roundRestSeconds: 150,
              },
            ],
          },
        ],
      });

      const createCall = mockPrisma.workoutPlan.create.mock.calls[0][0];
      const persistedExercises = createCall.data.workoutDays.create[0].exercises.create;

      expect(persistedExercises).toHaveLength(6);

      // Ordered by orderIndex (0, 1, 2, 3, 4, 5)
      expect(persistedExercises[0]).toMatchObject({
        exerciseId: 'ex-2',
        orderIndex: 0,
        blockId: 'blk-ss',
        blockType: WorkoutBlockType.SUPERSET,
        blockPosition: 1,
        roundRestSeconds: 120,
        intraBlockRestSeconds: 15,
      });
      expect(persistedExercises[1]).toMatchObject({
        exerciseId: 'ex-1',
        orderIndex: 1,
        blockId: 'blk-ss',
        blockType: WorkoutBlockType.SUPERSET,
        blockPosition: 2,
        roundRestSeconds: 120,
        intraBlockRestSeconds: 15,
      });

      // Dissolved orphan block
      expect(persistedExercises[2]).toMatchObject({
        exerciseId: 'ex-3',
        orderIndex: 2,
        blockId: null,
        blockType: WorkoutBlockType.STRAIGHT,
        blockPosition: null,
        roundRestSeconds: null,
        intraBlockRestSeconds: null,
      });

      // Circuit normalized from 3 exercises
      expect(persistedExercises[3]).toMatchObject({
        exerciseId: 'ex-4',
        blockId: 'blk-circ',
        blockType: WorkoutBlockType.CIRCUIT,
        blockPosition: 1,
        roundRestSeconds: 150,
        intraBlockRestSeconds: 0,
      });
      expect(persistedExercises[4]).toMatchObject({
        exerciseId: 'ex-5',
        blockId: 'blk-circ',
        blockType: WorkoutBlockType.CIRCUIT,
        blockPosition: 2,
        roundRestSeconds: 150,
        intraBlockRestSeconds: 0,
      });
      expect(persistedExercises[5]).toMatchObject({
        exerciseId: 'ex-6',
        blockId: 'blk-circ',
        blockType: WorkoutBlockType.CIRCUIT,
        blockPosition: 3,
        roundRestSeconds: 150,
        intraBlockRestSeconds: 0,
      });
    });
  });

  describe('update', () => {
    it('throws NotFoundException when plan is missing or soft-deleted', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce(null);
      await expect(service.update('user-1', 'plan-1', { name: 'New' })).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        userId: 'user-1',
        deletedAt: new Date(),
      });
      await expect(service.update('user-1', 'plan-1', { name: 'New' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws ForbiddenException when plan belongs to another user', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        userId: 'other-user',
        deletedAt: null,
      });

      await expect(service.update('user-1', 'plan-1', { name: 'Hijack' })).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('deactivates other plans when isActive is true, replaces workoutDays, and returns updated relations', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        userId: 'user-1',
        deletedAt: null,
      });

      const updatedPlan = {
        id: 'plan-1',
        userId: 'user-1',
        name: 'Upper Lower v2',
        isActive: true,
        isPublic: false,
        workoutDays: [
          {
            id: 'day-1',
            name: 'Upper A',
            orderIndex: 1,
            exercises: [
              {
                id: 'wde-1',
                exerciseId: 'ex-bench',
                orderIndex: 1,
                sets: 4,
                repsTarget: '6-8',
                weightTarget: '80kg',
                restSeconds: 120,
                notes: 'Fermo al petto',
                blockId: null,
                blockType: WorkoutBlockType.STRAIGHT,
                blockPosition: null,
                roundRestSeconds: null,
                intraBlockRestSeconds: null,
                exercise: { id: 'ex-bench', name: 'Panca Piana' },
              },
            ],
          },
        ],
      };

      mockPrisma.workoutPlan.update.mockResolvedValueOnce(updatedPlan);

      const res = await service.update('user-1', 'plan-1', {
        name: 'Upper Lower v2',
        isActive: true,
        isPublic: false,
        workoutDays: [
          {
            name: 'Upper A',
            orderIndex: 1,
            exercises: [
              {
                exerciseId: 'ex-bench',
                orderIndex: 1,
                sets: 4,
                repsTarget: '6-8',
                weightTarget: '80kg',
                restSeconds: 120,
                notes: 'Fermo al petto',
              },
            ],
          },
        ],
      });

      expect(res).toEqual(updatedPlan);
      expect(mockPrisma.workoutPlan.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', isActive: true, id: { not: 'plan-1' } },
        data: { isActive: false },
      });
      expect(mockPrisma.workoutDay.deleteMany).toHaveBeenCalledWith({
        where: { workoutPlanId: 'plan-1' },
      });
      expect(mockPrisma.workoutPlan.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'plan-1' },
          data: expect.objectContaining({
            name: 'Upper Lower v2',
            isActive: true,
            isPublic: false,
            workoutDays: {
              create: [
                {
                  name: 'Upper A',
                  orderIndex: 1,
                  exercises: {
                    create: [
                      {
                        exerciseId: 'ex-bench',
                        orderIndex: 1,
                        sets: 4,
                        repsTarget: '6-8',
                        weightTarget: '80kg',
                        restSeconds: 120,
                        notes: 'Fermo al petto',
                        blockId: null,
                        blockType: WorkoutBlockType.STRAIGHT,
                        blockPosition: null,
                        roundRestSeconds: null,
                        intraBlockRestSeconds: null,
                      },
                    ],
                  },
                },
              ],
            },
          }),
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
        }),
      );
    });

    it('normalizes superset and dissolves <2-exercise blocks on plan update', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        userId: 'user-1',
        deletedAt: null,
      });
      mockPrisma.workoutPlan.update.mockResolvedValueOnce({ id: 'plan-1', workoutDays: [] });

      await service.update('user-1', 'plan-1', {
        workoutDays: [
          {
            name: 'Day 1',
            orderIndex: 0,
            exercises: [
              {
                exerciseId: 'ex-1',
                orderIndex: 0,
                sets: 3,
                repsTarget: '8-10',
                restSeconds: 90,
                blockId: 'blk-1',
                blockType: WorkoutBlockType.SUPERSET,
                blockPosition: 1,
                roundRestSeconds: 90,
              },
              {
                exerciseId: 'ex-2',
                orderIndex: 1,
                sets: 3,
                repsTarget: '8-10',
                restSeconds: 90,
                blockId: 'blk-1',
                blockType: WorkoutBlockType.SUPERSET,
                blockPosition: 2,
                roundRestSeconds: 90,
              },
              {
                exerciseId: 'ex-3',
                orderIndex: 2,
                sets: 3,
                repsTarget: '12',
                restSeconds: 60,
                blockId: 'blk-leftover',
                blockType: WorkoutBlockType.CIRCUIT,
                blockPosition: 1,
                roundRestSeconds: 120,
              },
            ],
          },
        ],
      });

      const updateCall = mockPrisma.workoutPlan.update.mock.calls[0][0];
      const exercises = updateCall.data.workoutDays.create[0].exercises.create;
      expect(exercises[0].blockType).toBe(WorkoutBlockType.SUPERSET);
      expect(exercises[1].blockType).toBe(WorkoutBlockType.SUPERSET);
      expect(exercises[2]).toMatchObject({
        exerciseId: 'ex-3',
        blockId: null,
        blockType: WorkoutBlockType.STRAIGHT,
        blockPosition: null,
        roundRestSeconds: null,
        intraBlockRestSeconds: null,
      });
    });

    it('updates scalar metadata without deleting workoutDays when workoutDays is omitted', async () => {
      mockPrisma.workoutPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        userId: 'user-1',
        deletedAt: null,
      });
      mockPrisma.workoutPlan.update.mockResolvedValueOnce({
        id: 'plan-1',
        name: 'Renamed Only',
        workoutDays: [],
      });

      await service.update('user-1', 'plan-1', { name: 'Renamed Only' });

      expect(mockPrisma.workoutPlan.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.workoutDay.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('DTO validation & public plan mapping', () => {
    it('CreateWorkoutDayExerciseDto accepts nullable block fields and validates ranges', async () => {
      const validWithNulls = plainToInstance(CreateWorkoutDayExerciseDto, {
        exerciseId: 'ex-1',
        orderIndex: 0,
        sets: 3,
        repsTarget: '8-12',
        restSeconds: 90,
        blockId: null,
        blockType: WorkoutBlockType.STRAIGHT,
        blockPosition: null,
        roundRestSeconds: null,
        intraBlockRestSeconds: null,
      });
      expect(await validate(validWithNulls)).toHaveLength(0);

      const invalidRange = plainToInstance(CreateWorkoutDayExerciseDto, {
        exerciseId: 'ex-1',
        orderIndex: 0,
        sets: 3,
        repsTarget: '8-12',
        restSeconds: 90,
        blockPosition: 25,
        intraBlockRestSeconds: 999,
      });
      const errors = await validate(invalidRange);
      expect(errors.length).toBeGreaterThanOrEqual(2);
    });

    it('mapPublicWorkoutPlan safely exposes block fields and anatomical exercise metadata', () => {
      const mapped = mapPublicWorkoutPlan({
        id: 'plan-1',
        userId: 'author-1',
        name: 'Public PPL',
        origin: 'USER',
        isPublic: true,
        isActive: true,
        isAiIsolated: false,
        aiReasoning: 'secret',
        clinicalWarning: 'secret',
        clientSideId: null,
        createdAt: new Date('2026-12-01T00:00:00Z'),
        updatedAt: new Date('2026-12-01T00:00:00Z'),
        deletedAt: null,
        workoutDays: [
          {
            id: 'day-1',
            workoutPlanId: 'plan-1',
            name: 'Push',
            orderIndex: 0,
            dayOrder: 1,
            exercises: [
              {
                id: 'wde-1',
                workoutDayId: 'day-1',
                exerciseId: 'ex-1',
                orderIndex: 0,
                sets: 3,
                repsTarget: '8-10',
                weightTarget: '80kg',
                weightTargetKg: 80,
                rpeTarget: 8,
                restSeconds: 90,
                notes: 'private note',
                blockId: 'blk-1',
                blockType: 'SUPERSET',
                blockPosition: 1,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 15,
                exercise: {
                  id: 'ex-1',
                  name: 'Panca Piana',
                  category: 'CHEST',
                  primaryMuscleGroup: 'CHEST',
                  secondaryMuscleGroups: ['FRONT_DELT', 'TRICEPS'],
                  isUnilateral: false,
                  equipment: 'BARBELL',
                  defaultMetValue: 6,
                  createdByUserId: 'author-1',
                  isVerified: true,
                  createdAt: new Date('2026-01-01T00:00:00Z'),
                  updatedAt: new Date('2026-01-01T00:00:00Z'),
                  deletedAt: null,
                },
              },
            ],
          },
        ],
      });

      const mappedEx = mapped.workoutDays[0].exercises[0];
      expect(mappedEx.blockId).toBe('blk-1');
      expect(mappedEx.blockType).toBe('SUPERSET');
      expect(mappedEx.blockPosition).toBe(1);
      expect(mappedEx.roundRestSeconds).toBe(120);
      expect(mappedEx.intraBlockRestSeconds).toBe(15);
      expect(mappedEx.exercise.primaryMuscleGroup).toBe('CHEST');
      expect(mappedEx.exercise.secondaryMuscleGroups).toEqual(['FRONT_DELT', 'TRICEPS']);
      expect(mappedEx.exercise.isUnilateral).toBe(false);
    });
  });
});
