import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  calculateDailyHydrationSummary,
  calculateHydrationTargetMl,
} from '@harukaizen/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateHydrationLogDto } from './hydration.dto.js';

@Injectable()
export class HydrationService {
  constructor(private readonly prisma: PrismaService) {}

  private parseDateBoundsUtc(dateStr: string): { start: Date; end: Date } {
    const start = new Date(`${dateStr}T00:00:00.000Z`);
    const end = new Date(`${dateStr}T23:59:59.999Z`);
    if (
      Number.isNaN(start.getTime()) ||
      start.toISOString().slice(0, 10) !== dateStr
    ) {
      throw new BadRequestException(`Data non valida: ${dateStr}`);
    }
    return { start, end };
  }

  private clampClientUpdatedAt(clientUpdatedAt?: string | Date | null): Date {
    const now = new Date();
    const maxFuture = new Date(now.getTime() + 5 * 60 * 1000);
    if (!clientUpdatedAt) return now;

    const parsed = new Date(clientUpdatedAt);
    if (Number.isNaN(parsed.getTime())) return now;
    return parsed.getTime() > maxFuture.getTime() ? maxFuture : parsed;
  }

  async getDailyHydration(userId: string, dateStr: string) {
    const { start, end } = this.parseDateBoundsUtc(dateStr);

    const [entries, latestMeasurement, settings, workoutLogs] = await Promise.all([
      this.prisma.hydrationLog.findMany({
        where: {
          userId,
          deletedAt: null,
          loggedAt: { gte: start, lte: end },
        },
        orderBy: { loggedAt: 'asc' },
      }),
      this.prisma.measurement.findFirst({
        where: {
          userId,
          deletedAt: null,
        },
        orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
        select: { weightKg: true },
      }),
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: { dailyWaterTargetMl: true },
      }),
      this.prisma.workoutLog.findMany({
        where: {
          userId,
          deletedAt: null,
          date: { gte: start, lte: end },
        },
        select: { durationMinutes: true },
      }),
    ]);

    let workoutMinutesToday = 0;
    for (const w of workoutLogs) {
      workoutMinutesToday += Math.max(0, Number(w.durationMinutes) || 0);
    }

    const customTargetMl = settings?.dailyWaterTargetMl ?? null;
    const targetMl = calculateHydrationTargetMl({
      weightKg: latestMeasurement?.weightKg ?? null,
      workoutMinutesToday,
      customTargetMl,
    });
    const summary = calculateDailyHydrationSummary(entries, targetMl);

    return {
      date: dateStr,
      ...summary,
      customTargetMl,
      entries,
    };
  }

  async logHydration(userId: string, dto: CreateHydrationLogDto) {
    const loggedAt = new Date(dto.loggedAt);
    if (Number.isNaN(loggedAt.getTime())) {
      throw new BadRequestException('Data loggedAt non valida.');
    }

    const safeTime = this.clampClientUpdatedAt(dto.clientUpdatedAt);
    const cleanClientSideId = dto.clientSideId?.trim() || undefined;
    const amountMl = Math.round(dto.amountMl);
    const cleanNotes =
      dto.notes !== undefined ? dto.notes?.trim() || null : undefined;

    if (cleanClientSideId) {
      const existing = await this.prisma.hydrationLog.findUnique({
        where: {
          userId_clientSideId: {
            userId,
            clientSideId: cleanClientSideId,
          },
        },
      });

      if (existing) {
        if (existing.clientUpdatedAt && safeTime < existing.clientUpdatedAt) {
          return { status: 'REJECTED_STALE', winner: existing };
        }

        const updated = await this.prisma.hydrationLog.update({
          where: { id: existing.id },
          data: {
            amountMl,
            loggedAt,
            notes: cleanNotes !== undefined ? cleanNotes : existing.notes,
            deletedAt: null,
            clientUpdatedAt: safeTime,
          },
        });
        return { status: 'APPLIED', data: updated };
      }
    }

    const created = await this.prisma.hydrationLog.create({
      data: {
        userId,
        clientSideId: cleanClientSideId,
        amountMl,
        loggedAt,
        notes: cleanNotes ?? null,
        clientUpdatedAt: safeTime,
      },
    });

    return { status: 'APPLIED', data: created };
  }

  async removeHydration(userId: string, id: string) {
    const log = await this.prisma.hydrationLog.findUnique({ where: { id } });
    if (!log || log.deletedAt) {
      throw new NotFoundException('Log idratazione non trovato.');
    }
    if (log.userId !== userId) {
      throw new ForbiddenException('Non autorizzato.');
    }

    return this.prisma.hydrationLog.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }
}
