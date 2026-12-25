import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  ExerciseHistorySession,
  OneRmFormula,
  PrType,
  WorkoutBlockType,
  buildExerciseGhostAndOverload,
  buildExerciseProgressionSeries,
  detectExercisePRs,
  getCalorieEstimateEligibility,
  isEligibleForCalorieEstimate,
  normalizeExerciseBlocks,
  resolveUserWeightKg,
} from '@harukaizen/shared';
import {
  StartWorkoutLogDto,
  AddLogExerciseDto,
  AddLogSetDto,
  FinishWorkoutLogDto,
  GhostBatchDto,
  ReorderLogExercisesDto,
} from './dto/workout-log.dto.js';
import { mapPublicWorkoutPlan } from '../plans/dto/public-workout-plan.dto.js';
import { calculateWorkoutExpenditure, BiomechanicalSetInput } from '../expenditure/biomechanical-expenditure.js';

@Injectable()
export class WorkoutLogsService {
  constructor(private readonly prisma: PrismaService) {}

  async startSession(userId: string, dto: StartWorkoutLogDto) {
    let isForeignPublicPlan = false;
    let resolvedPlanId = dto.planId;
    let seededExercises: Array<{
      exerciseId: string;
      exerciseNameSnapshot: string;
      orderIndex: number;
      blockId: string | null;
      blockType: string;
      blockPosition: number | null;
      roundRestSeconds: number | null;
      intraBlockRestSeconds: number | null;
      notes?: string;
      isExtraExercise: boolean;
    }> = [];

    if (dto.planId) {
      const plan = await this.prisma.workoutPlan.findUnique({
        where: { id: dto.planId },
        ...(dto.workoutDayId
          ? {
              include: {
                workoutDays: {
                  where: { id: dto.workoutDayId },
                  include: {
                    exercises: {
                      orderBy: { orderIndex: 'asc' },
                      include: { exercise: true },
                    },
                  },
                },
              },
            }
          : {}),
      });

      if (!plan || plan.deletedAt) {
        throw new NotFoundException('Scheda di allenamento non trovata.');
      }

      if (plan.userId !== userId && !plan.isPublic) {
        throw new ForbiddenException('Non hai accesso a questa scheda.');
      }

      isForeignPublicPlan = plan.userId !== userId && plan.isPublic;

      if (dto.workoutDayId) {
        const selectedDay = (
          plan as {
            workoutDays?: Array<{
              exercises?: Array<{
                exerciseId: string;
                orderIndex: number;
                blockId?: string | null;
                blockType?: string | null;
                blockPosition?: number | null;
                roundRestSeconds?: number | null;
                intraBlockRestSeconds?: number | null;
                notes?: string | null;
                exercise?: { name?: string | null } | null;
              }>;
            }>;
          }
        ).workoutDays?.[0];

        if (!selectedDay) {
          throw new NotFoundException('Giorno della scheda non trovato.');
        }

        const normalizedDayExercises = normalizeExerciseBlocks(
          [...(selectedDay.exercises ?? [])].sort((a, b) => a.orderIndex - b.orderIndex),
        );
        seededExercises = normalizedDayExercises.map((dayEx) => ({
          exerciseId: dayEx.exerciseId,
          exerciseNameSnapshot: dayEx.exercise?.name ?? 'Esercizio',
          orderIndex: dayEx.orderIndex,
          blockId: dayEx.blockId,
          blockType: dayEx.blockType,
          blockPosition: dayEx.blockPosition,
          roundRestSeconds: dayEx.roundRestSeconds,
          intraBlockRestSeconds: dayEx.intraBlockRestSeconds,
          notes: dayEx.notes ?? undefined,
          isExtraExercise: false,
        }));
      }
    } else if (dto.workoutDayId) {
      const selectedDay = await this.prisma.workoutDay.findUnique({
        where: { id: dto.workoutDayId },
        include: {
          workoutPlan: true,
          exercises: {
            orderBy: { orderIndex: 'asc' },
            include: { exercise: true },
          },
        },
      });

      if (!selectedDay || !selectedDay.workoutPlan || selectedDay.workoutPlan.deletedAt) {
        throw new NotFoundException('Giorno della scheda non trovato.');
      }

      if (selectedDay.workoutPlan.userId !== userId && !selectedDay.workoutPlan.isPublic) {
        throw new ForbiddenException('Non hai accesso a questa scheda.');
      }

      isForeignPublicPlan =
        selectedDay.workoutPlan.userId !== userId && selectedDay.workoutPlan.isPublic;
      resolvedPlanId = selectedDay.workoutPlanId;

      const normalizedDayExercises = normalizeExerciseBlocks(
        [...(selectedDay.exercises ?? [])].sort((a, b) => a.orderIndex - b.orderIndex),
      );
      seededExercises = normalizedDayExercises.map((dayEx) => ({
        exerciseId: dayEx.exerciseId,
        exerciseNameSnapshot: dayEx.exercise?.name ?? 'Esercizio',
        orderIndex: dayEx.orderIndex,
        blockId: dayEx.blockId,
        blockType: dayEx.blockType,
        blockPosition: dayEx.blockPosition,
        roundRestSeconds: dayEx.roundRestSeconds,
        intraBlockRestSeconds: dayEx.intraBlockRestSeconds,
        notes: dayEx.notes ?? undefined,
        isExtraExercise: false,
      }));
    }

    const created = await this.prisma.workoutLog.create({
      data: {
        userId,
        dayNameSnapshot: dto.dayNameSnapshot,
        planId: resolvedPlanId,
        date: dto.date ? new Date(dto.date) : new Date(),
        startedAt: new Date(),
        ...(seededExercises.length > 0 && {
          logExercises: {
            create: seededExercises,
          },
        }),
      },
      include: {
        workoutPlan: isForeignPublicPlan
          ? {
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
            }
          : true,
        logExercises: {
          orderBy: { orderIndex: 'asc' },
          include: {
            logSets: { orderBy: { orderIndex: 'asc' } },
            exercise: true,
          },
        },
      },
    });

    if (isForeignPublicPlan && created.workoutPlan) {
      return {
        ...created,
        workoutPlan: mapPublicWorkoutPlan(created.workoutPlan as any),
      };
    }

    return created;
  }

  async addExercise(userId: string, logId: string, dto: AddLogExerciseDto) {
    const log = await this.prisma.workoutLog.findUnique({ where: { id: logId } });
    if (!log || log.deletedAt) throw new NotFoundException('Sessione non trovata.');
    if (log.userId !== userId) throw new ForbiddenException('Non autorizzato.');
    if (log.finishedAt) throw new BadRequestException('Sessione già terminata.');

    let resolvedOrderIndex = dto.orderIndex;
    if (resolvedOrderIndex === undefined) {
      const existing = this.prisma.workoutLogExercise.findMany
        ? await this.prisma.workoutLogExercise.findMany({
            where: { workoutLogId: logId },
            select: { orderIndex: true },
          })
        : [];
      const maxExistingOrderIndex = existing.reduce(
        (max, ex) => (ex.orderIndex > max ? ex.orderIndex : max),
        0,
      );
      resolvedOrderIndex = maxExistingOrderIndex + 1;
    }

    return this.prisma.workoutLogExercise.create({
      data: {
        workoutLogId: logId,
        exerciseId: dto.exerciseId,
        exerciseNameSnapshot: dto.exerciseNameSnapshot,
        orderIndex: resolvedOrderIndex,
        blockId: dto.blockId ?? null,
        blockType: dto.blockType ?? WorkoutBlockType.STRAIGHT,
        blockPosition: dto.blockPosition ?? null,
        roundRestSeconds: dto.roundRestSeconds ?? null,
        intraBlockRestSeconds: dto.intraBlockRestSeconds ?? null,
        notes: dto.notes,
        isExtraExercise: dto.isExtraExercise ?? false,
      },
      include: {
        exercise: true,
        logSets: { orderBy: { orderIndex: 'asc' } },
      },
    });
  }

  async updateExerciseNotes(userId: string, logExerciseId: string, notes: string) {
    const logExercise = await this.prisma.workoutLogExercise.findUnique({
      where: { id: logExerciseId },
      include: { workoutLog: true },
    });

    if (!logExercise || logExercise.workoutLog.deletedAt) {
      throw new NotFoundException('Esercizio non trovato.');
    }
    if (logExercise.workoutLog.userId !== userId) {
      throw new ForbiddenException('Non autorizzato.');
    }

    return this.prisma.workoutLogExercise.update({
      where: { id: logExerciseId },
      data: { notes },
    });
  }

  async addSet(userId: string, logExerciseId: string, dto: AddLogSetDto) {
    const logExercise = await this.prisma.workoutLogExercise.findUnique({
      where: { id: logExerciseId },
      include: { workoutLog: true },
    });

    if (!logExercise || logExercise.workoutLog.deletedAt) {
      throw new NotFoundException('Esercizio di sessione non trovato.');
    }
    if (logExercise.workoutLog.userId !== userId) {
      throw new ForbiddenException('Non autorizzato.');
    }
    if (logExercise.workoutLog.finishedAt) {
      throw new BadRequestException('Sessione già terminata.');
    }

    if (dto.clientSideId) {
      const existing = await this.prisma.workoutLogSet.findUnique({
        where: { clientSideId: dto.clientSideId },
        include: {
          logExercise: {
            include: { workoutLog: true },
          },
        },
      });
      if (existing) {
        if (existing.logExercise?.workoutLog && existing.logExercise.workoutLog.userId !== userId) {
          throw new ForbiddenException('Non autorizzato a modificare questa serie.');
        }
        if (existing.logExercise?.workoutLog?.finishedAt) {
          throw new BadRequestException('Sessione già terminata.');
        }
        if (existing.workoutLogExerciseId !== logExerciseId) {
          throw new ConflictException('clientSideId già associato a un altro esercizio o sessione.');
        }
        return this.prisma.workoutLogSet.update({
          where: { id: existing.id },
          data: {
            orderIndex: dto.orderIndex,
            setOrder: dto.setOrder ?? dto.orderIndex,
            setType: dto.setType,
            repsCompleted: dto.repsCompleted,
            weightKg: dto.weightKg,
            rpe: dto.rpe,
            notes: dto.notes,
          },
        });
      }
    }

    return this.prisma.workoutLogSet.create({
      data: {
        workoutLogExerciseId: logExerciseId,
        orderIndex: dto.orderIndex,
        setOrder: dto.setOrder ?? dto.orderIndex,
        setType: dto.setType,
        repsCompleted: dto.repsCompleted,
        weightKg: dto.weightKg,
        rpe: dto.rpe,
        notes: dto.notes,
        clientSideId: dto.clientSideId,
      },
    });
  }

  async removeSet(userId: string, logExerciseId: string, setId: string) {
    const logExercise = await this.prisma.workoutLogExercise.findUnique({
      where: { id: logExerciseId },
      include: { workoutLog: true },
    });

    if (!logExercise || logExercise.workoutLog.deletedAt) {
      throw new NotFoundException('Esercizio di sessione non trovato.');
    }
    if (logExercise.workoutLog.userId !== userId) {
      throw new ForbiddenException('Non autorizzato.');
    }
    if (logExercise.workoutLog.finishedAt) {
      throw new BadRequestException('Sessione già terminata.');
    }

    const cleanSetId = setId.trim();
    if (!cleanSetId) {
      throw new NotFoundException('Serie non trovata.');
    }

    const existingSet = await this.prisma.workoutLogSet.findFirst({
      where: {
        workoutLogExerciseId: logExerciseId,
        OR: [{ id: cleanSetId }, { clientSideId: cleanSetId }],
      },
    });

    if (!existingSet) {
      throw new NotFoundException('Serie non trovata.');
    }

    await this.prisma.workoutLogSet.delete({
      where: { id: existingSet.id },
    });

    return {
      deleted: true,
      setId,
      workoutLogExerciseId: logExerciseId,
    };
  }

  async skipExercise(userId: string, logExerciseId: string, isSkipped = true) {
    const logExercise = await this.prisma.workoutLogExercise.findUnique({
      where: { id: logExerciseId },
      include: { workoutLog: true },
    });

    if (!logExercise || logExercise.workoutLog.deletedAt) {
      throw new NotFoundException('Esercizio non trovato.');
    }
    if (logExercise.workoutLog.userId !== userId) {
      throw new ForbiddenException('Non autorizzato.');
    }

    return this.prisma.workoutLogExercise.update({
      where: { id: logExerciseId },
      data: { isSkipped },
    });
  }

  async reorderLogExercises(userId: string, logId: string, dto: ReorderLogExercisesDto) {
    const log = await this.prisma.workoutLog.findUnique({
      where: { id: logId },
      include: {
        logExercises: {
          orderBy: { orderIndex: 'asc' },
        },
      },
    });

    if (!log || log.deletedAt) {
      throw new NotFoundException('Sessione non trovata.');
    }
    if (log.userId !== userId) {
      throw new ForbiddenException('Non autorizzato.');
    }
    if (log.finishedAt) {
      throw new BadRequestException('Sessione già terminata.');
    }

    const existingById = new Map(log.logExercises.map((ex) => [ex.id, ex]));
    const seenIds = new Set<string>();
    const updatesById = new Map<string, ReorderLogExercisesDto['exercises'][number]>();

    for (const item of dto.exercises) {
      if (!existingById.has(item.id)) {
        throw new BadRequestException(`Esercizio ${item.id} non appartiene alla sessione.`);
      }
      if (seenIds.has(item.id)) {
        throw new BadRequestException(`Esercizio duplicato ${item.id} nel riordino.`);
      }
      seenIds.add(item.id);
      updatesById.set(item.id, item);
    }

    const merged = log.logExercises.map((ex) => {
      const patch = updatesById.get(ex.id);
      if (!patch) {
        return {
          id: ex.id,
          orderIndex: ex.orderIndex,
          blockId: ex.blockId,
          blockType: ex.blockType,
          blockPosition: ex.blockPosition,
          roundRestSeconds: ex.roundRestSeconds,
          intraBlockRestSeconds: ex.intraBlockRestSeconds,
        };
      }
      return {
        id: ex.id,
        orderIndex: patch.orderIndex,
        blockId: patch.blockId !== undefined ? patch.blockId : ex.blockId,
        blockType: patch.blockType !== undefined ? patch.blockType : ex.blockType,
        blockPosition: patch.blockPosition !== undefined ? patch.blockPosition : ex.blockPosition,
        roundRestSeconds:
          patch.roundRestSeconds !== undefined ? patch.roundRestSeconds : ex.roundRestSeconds,
        intraBlockRestSeconds:
          patch.intraBlockRestSeconds !== undefined
            ? patch.intraBlockRestSeconds
            : ex.intraBlockRestSeconds,
      };
    });

    const sorted = [...merged].sort((a, b) => a.orderIndex - b.orderIndex);
    const normalized = normalizeExerciseBlocks(sorted);

    return this.prisma.$transaction(async (tx) => {
      for (const item of normalized) {
        await tx.workoutLogExercise.update({
          where: { id: item.id },
          data: {
            orderIndex: item.orderIndex,
            blockId: item.blockId,
            blockType: item.blockType,
            blockPosition: item.blockPosition,
            roundRestSeconds: item.roundRestSeconds,
            intraBlockRestSeconds: item.intraBlockRestSeconds,
          },
        });
      }

      return tx.workoutLogExercise.findMany({
        where: { workoutLogId: logId },
        orderBy: { orderIndex: 'asc' },
        include: {
          exercise: true,
          logSets: { orderBy: { orderIndex: 'asc' } },
        },
      });
    });
  }

  async finishSession(userId: string, logId: string, dto?: FinishWorkoutLogDto) {
    const log = await this.prisma.workoutLog.findUnique({
      where: { id: logId },
      include: {
        logExercises: {
          orderBy: { orderIndex: 'asc' },
          include: {
            logSets: { orderBy: { orderIndex: 'asc' } },
            exercise: true,
          },
        },
      },
    });

    if (!log || log.deletedAt) throw new NotFoundException('Sessione non trovata.');
    if (log.userId !== userId) throw new ForbiddenException('Non autorizzato.');
    if (log.finishedAt) throw new BadRequestException('Sessione già conclusa.');

    const finishedAt = new Date();
    const startedAt = log.startedAt ? new Date(log.startedAt) : finishedAt;
    const durationMinutes = Math.max(1, Math.round((finishedAt.getTime() - startedAt.getTime()) / 60000));

    const workoutRefDate = log.date
      ? new Date(log.date)
      : log.startedAt
      ? new Date(log.startedAt)
      : new Date();

    // Risoluzione a cascata pura del peso corporeo (packages/shared):
    // 1. Ultima misurazione storica con recordedAt <= log.date
    let measurement = await this.prisma.measurement.findFirst({
      where: {
        userId,
        deletedAt: null,
        recordedAt: { lte: log.date },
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
      workoutDate: workoutRefDate,
    });
    const weightKg = weightResolution.weightKg;
    const weightWarning = weightResolution.weightWarning;

    // Controllo età dell'utente per tutela fisiologica:
    // Età sconosciuta (birthDate == null) o minorenne (< 18) => blocco stima automatica
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { birthDate: true },
    });

    const eligibility = getCalorieEstimateEligibility({
      birthDate: user?.birthDate,
      weightKg,
      referenceDate: workoutRefDate,
    });
    const isEligibleForAutoCalories = isEligibleForCalorieEstimate(eligibility);

    // Raccoglie i set completati per il calcolo biomeccanico del dispendio calorico
    const setsInput: BiomechanicalSetInput[] = [];
    for (const ex of log.logExercises) {
      if (ex.isSkipped) continue;
      for (const set of ex.logSets) {
        setsInput.push({
          setType: set.setType,
          repsCompleted: set.repsCompleted,
          weightKg: set.weightKg,
          rpe: set.rpe,
          exerciseName: ex.exerciseNameSnapshot || ex.exercise?.name,
        });
      }
    }

    const expenditure = calculateWorkoutExpenditure({
      sets: setsInput,
      userWeightKg: weightKg ?? undefined,
      wallClockDurationMinutes: durationMinutes,
    });

    const manualCalories = dto?.manualCaloriesBurned ?? log.manualCaloriesBurned;

    // Blocco stima automatica: se età sconosciuta, minorenne (<18) o peso sconosciuto => null.
    // manualCaloriesBurned ha sempre precedenza assoluta se fornito.
    let finalCaloriesBurned: number | null = null;
    let finalGrossCaloriesBurned: number | null = null;
    let calorieModelVersion = 1;

    if (manualCalories !== undefined && manualCalories !== null) {
      finalCaloriesBurned = manualCalories;
      finalGrossCaloriesBurned = null;
      calorieModelVersion = 2;
    } else if (isEligibleForAutoCalories) {
      finalCaloriesBurned = expenditure.caloriesBurned; // Net calories
      finalGrossCaloriesBurned = expenditure.grossCaloriesBurned; // Gross calories
      calorieModelVersion = 2;
    } else {
      finalCaloriesBurned = null;
      finalGrossCaloriesBurned = null;
    }

    const priorExerciseIds = Array.from(
      new Set(
        log.logExercises
          .filter((ex) => !ex.isSkipped && typeof ex.exerciseId === 'string' && ex.exerciseId.trim().length > 0)
          .map((ex) => ex.exerciseId!.trim()),
      ),
    );

    const priorLogs =
      priorExerciseIds.length > 0
        ? ((await this.prisma.workoutLog.findMany({
            where: {
              userId,
              deletedAt: null,
              finishedAt: { not: null },
              id: { not: logId },
              logExercises: {
                some: {
                  isSkipped: false,
                  exerciseId: { in: priorExerciseIds },
                },
              },
            },
            include: {
              logExercises: {
                where: {
                  isSkipped: false,
                  exerciseId: { in: priorExerciseIds },
                },
                include: {
                  logSets: { orderBy: { orderIndex: 'asc' } },
                },
              },
            },
            orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
          })) ?? [])
        : [];

    const priorSessionsByExercise = new Map<string, ExerciseHistorySession[]>();
    for (const priorLog of priorLogs) {
      const priorDate = (priorLog.date ?? priorLog.startedAt ?? priorLog.createdAt).toISOString();
      const groupedSets = new Map<string, ExerciseHistorySession['sets']>();
      for (const priorEx of priorLog.logExercises ?? []) {
        if (priorEx.isSkipped || !priorEx.exerciseId) continue;
        const list = groupedSets.get(priorEx.exerciseId) ?? [];
        for (const s of priorEx.logSets ?? []) {
          list.push({
            orderIndex: s.orderIndex,
            setOrder: s.setOrder ?? s.orderIndex,
            setType: s.setType,
            repsCompleted: s.repsCompleted,
            weightKg: s.weightKg,
            rpe: s.rpe,
          });
        }
        groupedSets.set(priorEx.exerciseId, list);
      }

      for (const [exId, sets] of groupedSets.entries()) {
        const list = priorSessionsByExercise.get(exId) ?? [];
        list.push({
          logId: priorLog.id,
          date: priorDate,
          dayNameSnapshot: priorLog.dayNameSnapshot,
          isSkipped: false,
          sets,
        });
        priorSessionsByExercise.set(exId, list);
      }
    }

    const currentExercisesById = new Map<
      string,
      {
        exerciseName: string;
        sets: ExerciseHistorySession['sets'];
      }
    >();
    for (const ex of log.logExercises) {
      if (ex.isSkipped || !ex.exerciseId) continue;
      const exId = ex.exerciseId.trim();
      if (!exId) continue;
      const entry = currentExercisesById.get(exId) ?? {
        exerciseName: ex.exerciseNameSnapshot || ex.exercise?.name || 'Esercizio',
        sets: [],
      };
      for (const s of ex.logSets ?? []) {
        entry.sets.push({
          orderIndex: s.orderIndex,
          setOrder: s.setOrder ?? s.orderIndex,
          setType: s.setType,
          repsCompleted: s.repsCompleted,
          weightKg: s.weightKg,
          rpe: s.rpe,
        });
      }
      currentExercisesById.set(exId, entry);
    }

    const newPRs: Array<{
      exerciseId: string | null;
      exerciseName: string;
      newPrTypes: PrType[];
      bestWeightKg: number;
      best1RmKg: number;
      sessionVolumeKg: number;
    }> = [];

    for (const [exId, entry] of currentExercisesById.entries()) {
      const priorSessions = priorSessionsByExercise.get(exId) ?? [];
      const prDetection = detectExercisePRs(priorSessions, entry.sets, 'EPLEY');
      if (prDetection.newPrTypes.length > 0) {
        newPRs.push({
          exerciseId: exId,
          exerciseName: entry.exerciseName,
          newPrTypes: prDetection.newPrTypes,
          bestWeightKg: prDetection.currentBestWeightKg,
          best1RmKg: prDetection.currentBest1RmKg,
          sessionVolumeKg: prDetection.currentSessionVolumeKg,
        });
      }
    }

    const updatedLog = await this.prisma.workoutLog.update({
      where: { id: logId },
      data: {
        finishedAt,
        durationMinutes: expenditure.finalDurationMinutes,
        caloriesBurned: finalCaloriesBurned,
        grossCaloriesBurned: finalGrossCaloriesBurned,
        calorieModelVersion,
        manualCaloriesBurned: manualCalories ?? undefined,
      },
      include: {
        logExercises: {
          orderBy: { orderIndex: 'asc' },
          include: {
            logSets: { orderBy: { orderIndex: 'asc' } },
            exercise: true,
          },
        },
      },
    });

    return {
      session: updatedLog,
      summary: {
        durationMinutes: expenditure.finalDurationMinutes,
        effectiveDurationMinutes: expenditure.effectiveDurationMinutes,
        caloriesBurned: finalCaloriesBurned,
        grossCaloriesBurned: finalGrossCaloriesBurned,
        manualCaloriesBurned: manualCalories ?? null,
        totalWorkingVolumeKg: expenditure.totalWorkingVolumeKg,
        weightWarning,
        newPRs,
      },
    };
  }

  private normalizeFormula(formula?: string): OneRmFormula {
    const upper = String(formula ?? 'EPLEY').trim().toUpperCase();
    if (upper === 'BRZYCKI') return 'BRZYCKI';
    if (upper === 'AVERAGE') return 'AVERAGE';
    return 'EPLEY';
  }

  private normalizeHistoryLimit(limitStr?: string): number {
    if (!limitStr) return 24;
    const parsed = Number(limitStr);
    if (!Number.isFinite(parsed) || parsed <= 0) return 24;
    return Math.min(100, Math.max(1, Math.trunc(parsed)));
  }

  async getGhostBatch(userId: string, dto: GhostBatchDto) {
    const exerciseIds = Array.from(
      new Set(
        (dto.exerciseIds ?? [])
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter(Boolean),
      ),
    );

    if (exerciseIds.length === 0) {
      return { byExerciseId: {} };
    }

    const excludeLogId = dto.excludeLogId?.trim() || undefined;

    const [exerciseRows, completedLogs] = await Promise.all([
      this.prisma.exercise?.findMany
        ? this.prisma.exercise.findMany({
            where: { id: { in: exerciseIds } },
            select: { id: true, name: true, category: true, equipment: true },
          })
        : Promise.resolve([]),
      this.prisma.workoutLog.findMany({
        where: {
          userId,
          deletedAt: null,
          finishedAt: { not: null },
          ...(excludeLogId ? { id: { not: excludeLogId } } : {}),
          logExercises: {
            some: {
              isSkipped: false,
              exerciseId: { in: exerciseIds },
            },
          },
        },
        include: {
          logExercises: {
            where: {
              isSkipped: false,
              exerciseId: { in: exerciseIds },
            },
            include: {
              logSets: { orderBy: { orderIndex: 'asc' } },
              exercise: {
                select: { id: true, name: true, category: true, equipment: true },
              },
            },
          },
        },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        take: 120,
      }),
    ]);

    const metaById = new Map<
      string,
      { id: string; name: string; category: string | null; equipment: string | null }
    >();
    for (const row of exerciseRows ?? []) {
      metaById.set(row.id, row);
    }

    const sessionsByExercise = new Map<string, ExerciseHistorySession[]>();
    const snapshotNames = new Map<string, string>();

    for (const log of completedLogs ?? []) {
      const logDate = (log.date ?? log.startedAt ?? log.createdAt).toISOString();
      const grouped = new Map<string, ExerciseHistorySession['sets']>();

      for (const ex of log.logExercises ?? []) {
        if (ex.isSkipped || !ex.exerciseId) continue;
        const exId = ex.exerciseId;
        if (ex.exercise && !metaById.has(exId)) {
          metaById.set(exId, ex.exercise);
        }
        if (!snapshotNames.has(exId) && ex.exerciseNameSnapshot?.trim()) {
          snapshotNames.set(exId, ex.exerciseNameSnapshot.trim());
        }
        const sets = grouped.get(exId) ?? [];
        for (const s of ex.logSets ?? []) {
          sets.push({
            orderIndex: s.orderIndex,
            setOrder: s.setOrder ?? s.orderIndex,
            setType: s.setType,
            repsCompleted: s.repsCompleted,
            weightKg: s.weightKg,
            rpe: s.rpe,
          });
        }
        grouped.set(exId, sets);
      }

      for (const [exId, sets] of grouped.entries()) {
        const list = sessionsByExercise.get(exId) ?? [];
        list.push({
          logId: log.id,
          date: logDate,
          dayNameSnapshot: log.dayNameSnapshot,
          isSkipped: false,
          sets,
        });
        sessionsByExercise.set(exId, list);
      }
    }

    const byExerciseId: Record<
      string,
      ReturnType<typeof buildExerciseGhostAndOverload> & {
        exerciseId: string;
        exerciseName: string;
      }
    > = {};

    for (const exId of exerciseIds) {
      const meta = metaById.get(exId);
      const sessions = sessionsByExercise.get(exId) ?? [];
      const ghostAndOverload = buildExerciseGhostAndOverload(sessions, {
        repsTarget: dto.repsTargets?.[exId],
        equipment: meta?.equipment ?? null,
        category: meta?.category ?? null,
        formula: 'EPLEY',
      });
      byExerciseId[exId] = {
        exerciseId: exId,
        exerciseName: meta?.name ?? snapshotNames.get(exId) ?? 'Esercizio',
        ...ghostAndOverload,
      };
    }

    return { byExerciseId };
  }

  async getPersonalRecordsOverview(userId: string) {
    const completedLogs =
      (await this.prisma.workoutLog.findMany({
        where: {
          userId,
          deletedAt: null,
          finishedAt: { not: null },
          logExercises: {
            some: {
              isSkipped: false,
              exerciseId: { not: null },
            },
          },
        },
        include: {
          logExercises: {
            where: {
              isSkipped: false,
              exerciseId: { not: null },
            },
            include: {
              logSets: { orderBy: { orderIndex: 'asc' } },
              exercise: {
                select: { id: true, name: true, category: true, equipment: true },
              },
            },
          },
        },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      })) ?? [];

    const buckets = new Map<
      string,
      {
        exerciseId: string;
        exerciseName: string;
        category: string | null;
        equipment: string | null;
        sessions: ExerciseHistorySession[];
      }
    >();

    for (const log of completedLogs) {
      const logDate = (log.date ?? log.startedAt ?? log.createdAt).toISOString();
      const grouped = new Map<
        string,
        {
          name: string;
          category: string | null;
          equipment: string | null;
          sets: ExerciseHistorySession['sets'];
        }
      >();

      for (const ex of log.logExercises ?? []) {
        if (ex.isSkipped || !ex.exerciseId) continue;
        const exId = ex.exerciseId;
        const existing = grouped.get(exId) ?? {
          name: ex.exercise?.name || ex.exerciseNameSnapshot || 'Esercizio',
          category: ex.exercise?.category ?? null,
          equipment: ex.exercise?.equipment ?? null,
          sets: [],
        };
        for (const s of ex.logSets ?? []) {
          existing.sets.push({
            orderIndex: s.orderIndex,
            setOrder: s.setOrder ?? s.orderIndex,
            setType: s.setType,
            repsCompleted: s.repsCompleted,
            weightKg: s.weightKg,
            rpe: s.rpe,
          });
        }
        grouped.set(exId, existing);
      }

      for (const [exId, data] of grouped.entries()) {
        let bucket = buckets.get(exId);
        if (!bucket) {
          bucket = {
            exerciseId: exId,
            exerciseName: data.name,
            category: data.category,
            equipment: data.equipment,
            sessions: [],
          };
          buckets.set(exId, bucket);
        }
        bucket.sessions.push({
          logId: log.id,
          date: logDate,
          dayNameSnapshot: log.dayNameSnapshot,
          isSkipped: false,
          sets: data.sets,
        });
      }
    }

    const records = [];
    for (const bucket of buckets.values()) {
      const progression = buildExerciseProgressionSeries(bucket.sessions, 'EPLEY', {
        exerciseId: bucket.exerciseId,
        exerciseName: bucket.exerciseName,
      });
      if (progression.totalSessions === 0) continue;
      const lastPoint = progression.points[progression.points.length - 1];
      records.push({
        exerciseId: bucket.exerciseId,
        exerciseName: bucket.exerciseName,
        category: bucket.category,
        equipment: bucket.equipment,
        personalRecords: progression.personalRecords,
        totalSessions: progression.totalSessions,
        lastPerformedAt: lastPoint?.date ?? null,
        trendDelta1RmPct: progression.trendDelta1RmPct,
      });
    }

    records.sort((a, b) => {
      const ta = a.lastPerformedAt ? Date.parse(a.lastPerformedAt) : 0;
      const tb = b.lastPerformedAt ? Date.parse(b.lastPerformedAt) : 0;
      if (tb !== ta) return tb - ta;
      if (b.personalRecords.best1RmKg !== a.personalRecords.best1RmKg) {
        return b.personalRecords.best1RmKg - a.personalRecords.best1RmKg;
      }
      return a.exerciseName.localeCompare(b.exerciseName);
    });

    return { records };
  }

  async getExerciseHistory(
    userId: string,
    exerciseId: string,
    repsTarget?: string,
    limitStr?: string,
    formulaStr?: string,
  ) {
    const cleanExerciseId = exerciseId.trim();
    const formula = this.normalizeFormula(formulaStr);
    const limit = this.normalizeHistoryLimit(limitStr);

    const [exerciseMeta, completedLogs] = await Promise.all([
      this.prisma.exercise?.findUnique
        ? this.prisma.exercise.findUnique({
            where: { id: cleanExerciseId },
            select: {
              id: true,
              name: true,
              category: true,
              equipment: true,
              deletedAt: true,
            },
          })
        : Promise.resolve(null),
      this.prisma.workoutLog.findMany({
        where: {
          userId,
          deletedAt: null,
          finishedAt: { not: null },
          logExercises: {
            some: {
              isSkipped: false,
              exerciseId: cleanExerciseId,
            },
          },
        },
        include: {
          logExercises: {
            where: {
              isSkipped: false,
              exerciseId: cleanExerciseId,
            },
            include: {
              logSets: { orderBy: { orderIndex: 'asc' } },
              exercise: {
                select: { id: true, name: true, category: true, equipment: true },
              },
            },
          },
        },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    const logsList = completedLogs ?? [];
    if ((!exerciseMeta || exerciseMeta.deletedAt) && logsList.length === 0) {
      throw new NotFoundException('Esercizio non trovato.');
    }

    let fallbackName: string | null = null;
    let fallbackCategory: string | null = null;
    let fallbackEquipment: string | null = null;
    const sessions: ExerciseHistorySession[] = [];

    for (const log of logsList) {
      const logDate = (log.date ?? log.startedAt ?? log.createdAt).toISOString();
      const sets: ExerciseHistorySession['sets'] = [];
      for (const ex of log.logExercises ?? []) {
        if (ex.isSkipped) continue;
        if (!fallbackName) {
          fallbackName = ex.exercise?.name || ex.exerciseNameSnapshot || null;
        }
        if (!fallbackCategory && ex.exercise?.category) {
          fallbackCategory = ex.exercise.category;
        }
        if (!fallbackEquipment && ex.exercise?.equipment) {
          fallbackEquipment = ex.exercise.equipment;
        }
        for (const s of ex.logSets ?? []) {
          sets.push({
            orderIndex: s.orderIndex,
            setOrder: s.setOrder ?? s.orderIndex,
            setType: s.setType,
            repsCompleted: s.repsCompleted,
            weightKg: s.weightKg,
            rpe: s.rpe,
          });
        }
      }
      if (sets.length > 0) {
        sessions.push({
          logId: log.id,
          date: logDate,
          dayNameSnapshot: log.dayNameSnapshot,
          isSkipped: false,
          sets,
        });
      }
    }

    const exerciseName = exerciseMeta?.name ?? fallbackName ?? 'Esercizio';
    const category = exerciseMeta?.category ?? fallbackCategory ?? null;
    const equipment = exerciseMeta?.equipment ?? fallbackEquipment ?? null;

    const fullProgression = buildExerciseProgressionSeries(sessions, formula, {
      exerciseId: exerciseMeta?.id ?? cleanExerciseId,
      exerciseName,
    });
    const ghostAndOverload = buildExerciseGhostAndOverload(sessions, {
      repsTarget,
      equipment,
      category,
      formula,
    });

    return {
      exercise: {
        id: exerciseMeta?.id ?? cleanExerciseId,
        name: exerciseName,
        category,
        equipment,
      },
      progression: {
        ...fullProgression,
        points: fullProgression.points.slice(-limit),
      },
      ghostAndOverload,
    };
  }

  async findAll(userId: string) {
    return this.prisma.workoutLog.findMany({
      where: { userId, deletedAt: null },
      include: {
        logExercises: {
          orderBy: { orderIndex: 'asc' },
          include: {
            logSets: { orderBy: { orderIndex: 'asc' } },
            exercise: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(userId: string, id: string) {
    const log = await this.prisma.workoutLog.findUnique({
      where: { id },
      include: {
        logExercises: {
          orderBy: { orderIndex: 'asc' },
          include: {
            logSets: { orderBy: { orderIndex: 'asc' } },
            exercise: true,
          },
        },
      },
    });

    if (!log || log.deletedAt) throw new NotFoundException('Sessione non trovata.');
    if (log.userId !== userId) throw new ForbiddenException('Non autorizzato.');
    return log;
  }
}
