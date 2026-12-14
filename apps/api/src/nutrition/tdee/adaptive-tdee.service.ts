import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  calculateAdaptiveTdee,
  normalizeTargetModeSettings,
  type AdaptiveCheckInProposal,
  type TargetModeSettings,
  type WeightTrendResult,
} from '@harukaizen/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CreateAdaptiveCheckInDto,
  RespondAdaptiveCheckInDto,
} from './adaptive-tdee.dto.js';

export interface AdaptiveTdeeOverviewResult {
  weightTrend: WeightTrendResult;
  proposal: AdaptiveCheckInProposal;
  activeAdaptiveTdeeKcal: number | null;
  targetModeSettings: TargetModeSettings;
  history: unknown[];
}

@Injectable()
export class AdaptiveTdeeService {
  constructor(private readonly prisma: PrismaService) {}

  private clampWindowDays(raw?: number): number {
    const num = Number(raw);
    if (!Number.isFinite(num)) return 14;
    return Math.min(28, Math.max(7, Math.trunc(num)));
  }

  private toUtcDateString(value: Date | string): string {
    if (value instanceof Date) {
      return value.toISOString().slice(0, 10);
    }
    return String(value).slice(0, 10);
  }

  private async computeAdaptiveState(userId: string, rawWindowDays?: number) {
    const windowDays = this.clampWindowDays(rawWindowDays);
    const now = new Date();
    const todayUtc = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const endOfToday = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate(),
        23,
        59,
        59,
        999,
      ),
    );

    const windowStartObj = new Date(todayUtc);
    windowStartObj.setUTCDate(windowStartObj.getUTCDate() - windowDays);
    const windowStartDate = windowStartObj.toISOString().slice(0, 10);
    const windowEndDate = todayUtc.toISOString().slice(0, 10);

    const fetchDays = Math.max(windowDays, 28);
    const fetchStartDate = new Date(todayUtc);
    fetchStartDate.setUTCDate(fetchStartDate.getUTCDate() - fetchDays);

    const [user, measurements, nutritionLogs, history] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          heightCm: true,
          sex: true,
          birthDate: true,
          lifestyleMultiplier: true,
          userSettings: true,
        },
      }),
      this.prisma.measurement.findMany({
        where: {
          userId,
          deletedAt: null,
          recordedAt: {
            gte: fetchStartDate,
            lte: endOfToday,
          },
        },
        orderBy: { recordedAt: 'asc' },
        select: {
          recordedAt: true,
          weightKg: true,
        },
      }),
      this.prisma.nutritionLog.findMany({
        where: {
          userId,
          deletedAt: null,
          loggedAt: {
            gte: fetchStartDate,
            lte: endOfToday,
          },
        },
        select: {
          loggedAt: true,
          caloriesConsumed: true,
        },
        orderBy: { loggedAt: 'asc' },
      }),
      this.prisma.adaptiveTdeeCheckIn.findMany({
        where: {
          userId,
          deletedAt: null,
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    if (!user) {
      throw new NotFoundException('Utente non trovato.');
    }

    const settings = user.userSettings;
    const targetModeSettings = normalizeTargetModeSettings(
      settings?.targetModeSettings,
    );
    const fallbackWeightKg =
      measurements.length > 0
        ? measurements[measurements.length - 1].weightKg
        : 75;

    const weighIns = measurements.map((m) => ({
      date: this.toUtcDateString(m.recordedAt),
      weightKg: m.weightKg,
    }));

    const intakeByDate = new Map<string, number>();
    for (const log of nutritionLogs) {
      const dateKey = this.toUtcDateString(log.loggedAt);
      const kcal = Number(log.caloriesConsumed);
      if (!Number.isFinite(kcal) || kcal < 0) continue;
      intakeByDate.set(dateKey, (intakeByDate.get(dateKey) ?? 0) + kcal);
    }

    const dailyIntakes = Array.from(intakeByDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, calories]) => ({ date, calories }));

    const { weightTrend, proposal } = calculateAdaptiveTdee({
      weighIns,
      dailyIntakes,
      previousAdaptiveTdeeKcal: targetModeSettings.activeAdaptiveTdeeKcal,
      windowStartDate,
      windowEndDate,
      tdeeInput: {
        heightCm: user.heightCm ?? 175,
        sex: (user.sex as 'M' | 'F') ?? 'M',
        birthDate: user.birthDate,
        lifestyleMultiplier: user.lifestyleMultiplier ?? 1.2,
        targetMode: (settings?.targetMode as 'AUTO' | 'MANUAL') ?? 'AUTO',
        goalType:
          (settings?.goalType as 'CUT' | 'MAINTENANCE' | 'BULK') ??
          'MAINTENANCE',
        deficitPct: settings?.deficitPct,
        surplusPct: settings?.surplusPct,
        proteinPerKg: settings?.proteinPerKg,
        fatPct: settings?.fatPct,
        isPregnant: settings?.isPregnant,
        isLactating: settings?.isLactating,
        manualTargets: {
          targetCalories: settings?.targetCalories,
          targetProteinG: settings?.targetProteinG,
          targetCarbsG: settings?.targetCarbsG,
          targetFatG: settings?.targetFatG,
          targetFiberG: settings?.targetFiberG,
        },
        fallbackWeightKg,
      },
    });

    return {
      weightTrend,
      proposal,
      targetModeSettings,
      history,
      windowStartDate,
      windowEndDate,
      fallbackWeightKg,
    };
  }

  async getOverview(
    userId: string,
    windowDays = 14,
  ): Promise<AdaptiveTdeeOverviewResult> {
    const state = await this.computeAdaptiveState(userId, windowDays);
    return {
      weightTrend: state.weightTrend,
      proposal: state.proposal,
      activeAdaptiveTdeeKcal: state.targetModeSettings.activeAdaptiveTdeeKcal,
      targetModeSettings: state.targetModeSettings,
      history: state.history,
    };
  }

  async createCheckIn(userId: string, dto: CreateAdaptiveCheckInDto) {
    const state = await this.computeAdaptiveState(userId, dto.windowDays);
    const { proposal, targetModeSettings, windowStartDate, windowEndDate, fallbackWeightKg } =
      state;

    if (dto.decision === 'ACCEPT' && !proposal.canPropose) {
      throw new BadRequestException(proposal.rationale);
    }

    const decision: 'ACCEPTED' | 'DISMISSED' | 'PENDING' | 'BLOCKED' =
      dto.decision === 'ACCEPT'
        ? 'ACCEPTED'
        : dto.decision === 'DISMISS'
          ? 'DISMISSED'
          : proposal.canPropose
            ? 'PENDING'
            : 'BLOCKED';

    const cleanClientSideId = dto.clientSideId?.trim() || undefined;
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      if (cleanClientSideId) {
        const existing = await tx.adaptiveTdeeCheckIn.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId: cleanClientSideId,
            },
          },
        });
        if (existing) {
          const currentSettings = await tx.userSettings.findUnique({
            where: { userId },
            select: { targetModeSettings: true },
          });
          const normalizedSettings = normalizeTargetModeSettings(
            currentSettings?.targetModeSettings,
          );
          return {
            checkIn: existing,
            proposal,
            activeAdaptiveTdeeKcal: normalizedSettings.activeAdaptiveTdeeKcal,
            targetModeSettings: normalizedSettings,
            idempotent: true,
          };
        }
      }

      const safeWindowStart = new Date(
        `${proposal.windowStart ?? windowStartDate}T00:00:00.000Z`,
      );
      const safeWindowEnd = new Date(
        `${proposal.windowEnd ?? windowEndDate}T00:00:00.000Z`,
      );
      const safeEstimatedTdee =
        proposal.estimatedTdeeKcal ??
        proposal.priorTdeeKcal ??
        proposal.baselineMifflinTdeeKcal ??
        proposal.previousTargetKcal;

      const checkIn = await tx.adaptiveTdeeCheckIn.create({
        data: {
          userId,
          clientSideId: cleanClientSideId,
          windowStart: safeWindowStart,
          windowEnd: safeWindowEnd,
          weighInCount: proposal.weighInDaysCount,
          nutritionDayCount: proposal.nutritionDaysCount,
          trendWeightStartKg: proposal.trendWeightStartKg ?? fallbackWeightKg,
          trendWeightEndKg: proposal.trendWeightEndKg ?? fallbackWeightKg,
          avgDailyIntakeKcal: proposal.avgDailyIntakeKcal ?? 0,
          priorTdeeKcal: proposal.priorTdeeKcal,
          estimatedTdeeKcal: safeEstimatedTdee,
          confidence: proposal.confidence,
          previousTargetKcal: proposal.previousTargetKcal,
          proposedTargetKcal: proposal.proposedTargetKcal,
          proposedProteinG: proposal.proposedProteinG,
          proposedCarbsG: proposal.proposedCarbsG,
          proposedFatG: proposal.proposedFatG,
          decision,
          rationale: proposal.rationale,
          respondedAt:
            decision === 'ACCEPTED' || decision === 'DISMISSED' ? now : null,
          clientUpdatedAt: now,
        },
      });

      let nextTargetModeSettings = targetModeSettings;

      if (decision === 'ACCEPTED' && proposal.estimatedTdeeKcal !== null) {
        const currentSettings = await tx.userSettings.findUnique({
          where: { userId },
          select: { targetModeSettings: true },
        });
        const existingRaw =
          currentSettings?.targetModeSettings &&
          typeof currentSettings.targetModeSettings === 'object' &&
          !Array.isArray(currentSettings.targetModeSettings)
            ? (currentSettings.targetModeSettings as Record<string, unknown>)
            : {};

        nextTargetModeSettings = normalizeTargetModeSettings({
          ...existingRaw,
          activeAdaptiveTdeeKcal: proposal.estimatedTdeeKcal,
        });

        await tx.userSettings.upsert({
          where: { userId },
          update: {
            targetModeSettings: nextTargetModeSettings as any,
            clientUpdatedAt: now,
          },
          create: {
            userId,
            targetModeSettings: nextTargetModeSettings as any,
            clientUpdatedAt: now,
          },
        });
      }

      return {
        checkIn,
        proposal,
        activeAdaptiveTdeeKcal: nextTargetModeSettings.activeAdaptiveTdeeKcal,
        targetModeSettings: nextTargetModeSettings,
      };
    });
  }

  async respondToCheckIn(
    userId: string,
    id: string,
    dto: RespondAdaptiveCheckInDto,
  ) {
    const existing = await this.prisma.adaptiveTdeeCheckIn.findUnique({
      where: { id },
    });

    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Check-in adattivo non trovato.');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException(
        'Non autorizzato a rispondere a questo check-in.',
      );
    }
    if (dto.decision === 'ACCEPT' && existing.decision === 'BLOCKED') {
      throw new BadRequestException(
        existing.rationale ||
          'Questo check-in è bloccato e non può essere accettato.',
      );
    }

    const now = new Date();
    const nextDecision = dto.decision === 'ACCEPT' ? 'ACCEPTED' : 'DISMISSED';

    return this.prisma.$transaction(async (tx) => {
      const updatedCheckIn = await tx.adaptiveTdeeCheckIn.update({
        where: { id: existing.id },
        data: {
          decision: nextDecision,
          respondedAt: now,
          clientUpdatedAt: now,
        },
      });

      const currentSettings = await tx.userSettings.findUnique({
        where: { userId },
        select: { targetModeSettings: true },
      });
      const existingRaw =
        currentSettings?.targetModeSettings &&
        typeof currentSettings.targetModeSettings === 'object' &&
        !Array.isArray(currentSettings.targetModeSettings)
          ? (currentSettings.targetModeSettings as Record<string, unknown>)
          : {};

      let nextTargetModeSettings = normalizeTargetModeSettings(existingRaw);

      if (nextDecision === 'ACCEPTED') {
        nextTargetModeSettings = normalizeTargetModeSettings({
          ...existingRaw,
          activeAdaptiveTdeeKcal: existing.estimatedTdeeKcal,
        });

        await tx.userSettings.upsert({
          where: { userId },
          update: {
            targetModeSettings: nextTargetModeSettings as any,
            clientUpdatedAt: now,
          },
          create: {
            userId,
            targetModeSettings: nextTargetModeSettings as any,
            clientUpdatedAt: now,
          },
        });
      }

      return {
        checkIn: updatedCheckIn,
        activeAdaptiveTdeeKcal: nextTargetModeSettings.activeAdaptiveTdeeKcal,
        targetModeSettings: nextTargetModeSettings,
      };
    });
  }
}
