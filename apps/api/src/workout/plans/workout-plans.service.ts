import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { normalizeExerciseBlocks } from '@harukaizen/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateWorkoutDayExerciseDto, CreateWorkoutPlanDto } from './dto/create-workout-plan.dto.js';
import { UpdateWorkoutPlanDto } from './dto/update-workout-plan.dto.js';
import { mapPublicWorkoutPlan } from './dto/public-workout-plan.dto.js';

@Injectable()
export class WorkoutPlansService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeDayExercisesForPersistence(exercises: CreateWorkoutDayExerciseDto[]) {
    const ordered = [...exercises].sort((a, b) => a.orderIndex - b.orderIndex);
    const normalized = normalizeExerciseBlocks(ordered);
    return normalized.map((ex) => ({
      exerciseId: ex.exerciseId,
      orderIndex: ex.orderIndex,
      sets: ex.sets,
      repsTarget: ex.repsTarget,
      weightTarget: ex.weightTarget,
      restSeconds: ex.restSeconds,
      notes: ex.notes,
      blockId: ex.blockId,
      blockType: ex.blockType,
      blockPosition: ex.blockPosition,
      roundRestSeconds: ex.roundRestSeconds,
      intraBlockRestSeconds: ex.intraBlockRestSeconds,
    }));
  }

  async create(userId: string, dto: CreateWorkoutPlanDto) {
    const isActive = dto.isActive ?? true;

    return this.prisma.$transaction(async (tx) => {
      // Se impostato come attivo, disattiva le altre schede dell'utente (A2)
      if (isActive) {
        await tx.workoutPlan.updateMany({
          where: { userId, isActive: true },
          data: { isActive: false },
        });
      }

      return tx.workoutPlan.create({
        data: {
          userId,
          name: dto.name,
          isActive,
          isPublic: dto.isPublic ?? false,
          workoutDays: {
            create: dto.workoutDays.map((day) => ({
              name: day.name,
              orderIndex: day.orderIndex,
              exercises: {
                create: this.normalizeDayExercisesForPersistence(day.exercises),
              },
            })),
          },
        },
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
      });
    });
  }

  async findAll(userId: string) {
    const plans = await this.prisma.workoutPlan.findMany({
      where: {
        deletedAt: null,
        OR: [{ userId }, { isPublic: true }],
      },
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
      orderBy: { createdAt: 'desc' },
    });

    return plans.map((plan) => (plan.userId !== userId ? mapPublicWorkoutPlan(plan) : plan));
  }

  async findOne(userId: string, id: string) {
    const plan = await this.prisma.workoutPlan.findUnique({
      where: { id },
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
    });

    if (!plan || plan.deletedAt) {
      throw new NotFoundException('Scheda di allenamento non trovata.');
    }

    if (plan.userId !== userId && !plan.isPublic) {
      throw new ForbiddenException('Non hai accesso a questa scheda.');
    }

    if (plan.userId !== userId && plan.isPublic) {
      return mapPublicWorkoutPlan(plan);
    }

    return plan;
  }

  async update(userId: string, id: string, dto: UpdateWorkoutPlanDto) {
    const plan = await this.prisma.workoutPlan.findUnique({ where: { id } });
    if (!plan || plan.deletedAt) {
      throw new NotFoundException('Scheda di allenamento non trovata.');
    }
    if (plan.userId !== userId) {
      throw new ForbiddenException('Non puoi modificare questa scheda.');
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.isActive === true) {
        await tx.workoutPlan.updateMany({
          where: { userId, isActive: true, id: { not: id } },
          data: { isActive: false },
        });
      }

      if (dto.workoutDays !== undefined) {
        await tx.workoutDay.deleteMany({
          where: { workoutPlanId: id },
        });
      }

      return tx.workoutPlan.update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
          ...(dto.isPublic !== undefined && { isPublic: dto.isPublic }),
          ...(dto.workoutDays !== undefined && {
            workoutDays: {
              create: dto.workoutDays.map((day) => ({
                name: day.name,
                orderIndex: day.orderIndex,
                exercises: {
                  create: this.normalizeDayExercisesForPersistence(day.exercises),
                },
              })),
            },
          }),
        },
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
      });
    });
  }

  async activate(userId: string, id: string) {
    const plan = await this.prisma.workoutPlan.findUnique({ where: { id } });
    if (!plan || plan.deletedAt) throw new NotFoundException('Scheda non trovata.');
    if (plan.userId !== userId) throw new ForbiddenException('Non puoi modificare questa scheda.');

    return this.prisma.$transaction(async (tx) => {
      await tx.workoutPlan.updateMany({
        where: { userId, isActive: true },
        data: { isActive: false },
      });

      return tx.workoutPlan.update({
        where: { id },
        data: { isActive: true },
      });
    });
  }

  async remove(userId: string, id: string) {
    const plan = await this.prisma.workoutPlan.findUnique({ where: { id } });
    if (!plan || plan.deletedAt) throw new NotFoundException('Scheda non trovata.');
    if (plan.userId !== userId) throw new ForbiddenException('Non puoi eliminare questa scheda.');

    return this.prisma.workoutPlan.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });
  }
}
