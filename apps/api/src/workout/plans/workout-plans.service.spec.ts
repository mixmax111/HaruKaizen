import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { WorkoutPlansService } from './workout-plans.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';

describe('WorkoutPlansService (Unit Spec)', () => {
  let service: WorkoutPlansService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      $transaction: vi.fn(async (cb) => cb(mockPrisma)),
      workoutPlan: {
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
});
