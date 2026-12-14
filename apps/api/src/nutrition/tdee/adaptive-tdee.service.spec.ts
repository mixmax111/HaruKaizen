import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DEFAULT_TARGET_MODE_SETTINGS } from '@harukaizen/shared';
import { AdaptiveTdeeService } from './adaptive-tdee.service.js';
import {
  CreateAdaptiveCheckInDto,
  RespondAdaptiveCheckInDto,
} from './adaptive-tdee.dto.js';
import { PrismaService } from '../../prisma/prisma.service.js';

function isoDaysAgo(daysAgo: number): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo, 12, 0, 0),
  );
}

describe('AdaptiveTdeeService', () => {
  let service: AdaptiveTdeeService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      $transaction: vi.fn(async (cb) => cb(mockPrisma)),
      user: {
        findUnique: vi.fn(),
      },
      userSettings: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
      },
      measurement: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      nutritionLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      adaptiveTdeeCheckIn: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
        update: vi.fn(),
      },
    };

    service = new AdaptiveTdeeService(mockPrisma as unknown as PrismaService);
  });

  function setupReadyUserData(targetModeSettings: unknown = null) {
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      heightCm: 180,
      sex: 'M',
      birthDate: new Date('1994-05-10'),
      lifestyleMultiplier: 1.5,
      userSettings: {
        targetMode: 'AUTO',
        goalType: 'CUT',
        deficitPct: 15,
        surplusPct: 10,
        proteinPerKg: 2.0,
        fatPct: 25,
        isPregnant: false,
        isLactating: false,
        targetModeSettings,
      },
    });

    // 10 weigh-ins over last 13 days losing ~1 kg
    const measurements = Array.from({ length: 10 }, (_, idx) => {
      const daysAgo = 13 - idx;
      return {
        recordedAt: isoDaysAgo(daysAgo),
        weightKg: 80.0 - idx * 0.12,
      };
    });
    mockPrisma.measurement.findMany.mockResolvedValueOnce(measurements);

    // 10 nutrition days (~2400 kcal split across 2 meals/day)
    const logs = Array.from({ length: 10 }, (_, idx) => {
      const daysAgo = 13 - idx;
      const loggedAt = isoDaysAgo(daysAgo);
      return [
        { loggedAt, caloriesConsumed: 1100 },
        { loggedAt, caloriesConsumed: 1300 },
      ];
    }).flat();
    mockPrisma.nutritionLog.findMany.mockResolvedValueOnce(logs);
  }

  it('getOverview clamps windowDays 7..28, groups daily nutrition logs, and computes ready proposal', async () => {
    setupReadyUserData({
      dayTypeCyclingEnabled: true,
      activeAdaptiveTdeeKcal: 2600,
    });
    mockPrisma.adaptiveTdeeCheckIn.findMany.mockResolvedValueOnce([
      { id: 'prev-checkin-1', decision: 'ACCEPTED', estimatedTdeeKcal: 2600 },
    ]);

    const res = await service.getOverview('user-1', 99); // clamped to 28

    expect(res.activeAdaptiveTdeeKcal).toBe(2600);
    expect(res.targetModeSettings.dayTypeCyclingEnabled).toBe(true);
    expect(res.history).toHaveLength(1);
    expect(res.proposal.status).toBe('READY');
    expect(res.proposal.canPropose).toBe(true);
    expect(res.proposal.avgDailyIntakeKcal).toBe(2400);
    expect(res.proposal.estimatedTdeeKcal).not.toBeNull();
    expect(res.weightTrend.weighInDaysCount).toBe(10);

    // Ensure measurement query fetched >= 28 days ascending
    const measQuery = mockPrisma.measurement.findMany.mock.calls[0][0];
    expect(measQuery.orderBy).toEqual({ recordedAt: 'asc' });
    const fetchSpanDays = Math.round(
      (measQuery.where.recordedAt.lte.getTime() - measQuery.where.recordedAt.gte.getTime()) /
        86_400_000,
    );
    expect(fetchSpanDays).toBeGreaterThanOrEqual(28);
  });

  it('getOverview throws NotFoundException when user does not exist', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    await expect(service.getOverview('missing-user', 14)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('createCheckIn throws BadRequestException on ACCEPT when data is insufficient or user is blocked', async () => {
    // Insufficient data user
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      heightCm: 175,
      sex: 'M',
      birthDate: new Date('1992-01-01'),
      lifestyleMultiplier: 1.4,
      userSettings: null,
    });
    mockPrisma.measurement.findMany.mockResolvedValueOnce([
      { recordedAt: isoDaysAgo(2), weightKg: 75 },
    ]);
    mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([
      { loggedAt: isoDaysAgo(1), caloriesConsumed: 2000 },
    ]);

    await expect(
      service.createCheckIn('user-1', { windowDays: 14, decision: 'ACCEPT' }),
    ).rejects.toThrow(BadRequestException);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();

    // Special group (pregnant) user
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-2',
      heightCm: 165,
      sex: 'F',
      birthDate: new Date('1994-01-01'),
      lifestyleMultiplier: 1.3,
      userSettings: { isPregnant: true },
    });
    mockPrisma.measurement.findMany.mockResolvedValueOnce([]);
    mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([]);

    await expect(
      service.createCheckIn('user-2', { decision: 'ACCEPT' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('createCheckIn stores BLOCKED check-in cleanly with non-null fallbacks when data is missing and decision is omitted', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      heightCm: 175,
      sex: 'M',
      birthDate: null,
      lifestyleMultiplier: 1.2,
      userSettings: null,
    });
    mockPrisma.measurement.findMany.mockResolvedValueOnce([]);
    mockPrisma.nutritionLog.findMany.mockResolvedValueOnce([]);
    mockPrisma.adaptiveTdeeCheckIn.create.mockImplementationOnce(async ({ data }: any) => ({
      id: 'chk-blocked-1',
      ...data,
    }));

    const res = await service.createCheckIn('user-1', { windowDays: 7 });

    expect(res.checkIn.decision).toBe('BLOCKED');
    expect(res.checkIn.windowStart).toBeInstanceOf(Date);
    expect(res.checkIn.windowEnd).toBeInstanceOf(Date);
    expect(res.checkIn.estimatedTdeeKcal).toBeGreaterThan(0);
    expect(res.activeAdaptiveTdeeKcal).toBeNull();
    expect(mockPrisma.userSettings.upsert).not.toHaveBeenCalled();
  });

  it('createCheckIn with ACCEPT atomically creates ACCEPTED check-in and preserves existing targetModeSettings', async () => {
    setupReadyUserData({
      dayTypeCyclingEnabled: true,
      workoutDayCalorieDeltaPct: 12,
      scheduledWorkoutDays: [1, 3, 5],
    });
    mockPrisma.adaptiveTdeeCheckIn.create.mockImplementationOnce(async ({ data }: any) => ({
      id: 'chk-acc-1',
      ...data,
    }));
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      targetModeSettings: {
        dayTypeCyclingEnabled: true,
        workoutDayCalorieDeltaPct: 12,
        scheduledWorkoutDays: [1, 3, 5],
      },
    });
    mockPrisma.userSettings.upsert.mockResolvedValueOnce({ id: 'set-1' });

    const res = await service.createCheckIn('user-1', {
      windowDays: 14,
      decision: 'ACCEPT',
      clientSideId: 'cs-chk-1',
    });

    expect(res.checkIn.decision).toBe('ACCEPTED');
    expect(res.checkIn.respondedAt).toBeInstanceOf(Date);
    expect(res.activeAdaptiveTdeeKcal).toBe(res.proposal.estimatedTdeeKcal);
    expect(res.targetModeSettings).toEqual({
      ...DEFAULT_TARGET_MODE_SETTINGS,
      dayTypeCyclingEnabled: true,
      workoutDayCalorieDeltaPct: 12,
      scheduledWorkoutDays: [1, 3, 5],
      activeAdaptiveTdeeKcal: res.proposal.estimatedTdeeKcal,
    });
    expect(mockPrisma.userSettings.upsert).toHaveBeenCalledTimes(1);
  });

  it('createCheckIn enforces idempotency on userId_clientSideId', async () => {
    setupReadyUserData();
    mockPrisma.adaptiveTdeeCheckIn.findUnique.mockResolvedValueOnce({
      id: 'existing-chk-1',
      clientSideId: 'cs-dup-1',
      decision: 'PENDING',
      estimatedTdeeKcal: 2520,
    });
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      targetModeSettings: { activeAdaptiveTdeeKcal: null },
    });

    const res = await service.createCheckIn('user-1', {
      clientSideId: 'cs-dup-1',
    });

    expect((res as any).idempotent).toBe(true);
    expect(res.checkIn.id).toBe('existing-chk-1');
    expect(mockPrisma.adaptiveTdeeCheckIn.create).not.toHaveBeenCalled();
  });

  it('respondToCheckIn enforces ownership, not-deleted, non-BLOCKED guard, and updates UserSettings on ACCEPT', async () => {
    mockPrisma.adaptiveTdeeCheckIn.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.respondToCheckIn('user-1', 'chk-missing', { decision: 'ACCEPT' }),
    ).rejects.toThrow(NotFoundException);

    mockPrisma.adaptiveTdeeCheckIn.findUnique.mockResolvedValueOnce({
      id: 'chk-foreign',
      userId: 'user-2',
      deletedAt: null,
      decision: 'PENDING',
    });
    await expect(
      service.respondToCheckIn('user-1', 'chk-foreign', { decision: 'ACCEPT' }),
    ).rejects.toThrow(ForbiddenException);

    mockPrisma.adaptiveTdeeCheckIn.findUnique.mockResolvedValueOnce({
      id: 'chk-blocked',
      userId: 'user-1',
      deletedAt: null,
      decision: 'BLOCKED',
      rationale: 'Bloccato per dati insufficienti',
    });
    await expect(
      service.respondToCheckIn('user-1', 'chk-blocked', { decision: 'ACCEPT' }),
    ).rejects.toThrow(BadRequestException);

    // Valid ACCEPT on PENDING check-in
    mockPrisma.adaptiveTdeeCheckIn.findUnique.mockResolvedValueOnce({
      id: 'chk-pending',
      userId: 'user-1',
      deletedAt: null,
      decision: 'PENDING',
      estimatedTdeeKcal: 2680,
    });
    mockPrisma.adaptiveTdeeCheckIn.update.mockImplementationOnce(async ({ data }: any) => ({
      id: 'chk-pending',
      userId: 'user-1',
      estimatedTdeeKcal: 2680,
      ...data,
    }));
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      targetModeSettings: { dayTypeCyclingEnabled: true },
    });
    mockPrisma.userSettings.upsert.mockResolvedValueOnce({ id: 'set-1' });

    const accepted = await service.respondToCheckIn('user-1', 'chk-pending', {
      decision: 'ACCEPT',
    });
    expect(accepted.checkIn.decision).toBe('ACCEPTED');
    expect(accepted.checkIn.respondedAt).toBeInstanceOf(Date);
    expect(accepted.activeAdaptiveTdeeKcal).toBe(2680);
    expect(accepted.targetModeSettings.dayTypeCyclingEnabled).toBe(true);

    // Valid DISMISS preserves existing activeAdaptiveTdeeKcal without overwriting
    mockPrisma.adaptiveTdeeCheckIn.findUnique.mockResolvedValueOnce({
      id: 'chk-pending-2',
      userId: 'user-1',
      deletedAt: null,
      decision: 'PENDING',
      estimatedTdeeKcal: 2900,
    });
    mockPrisma.adaptiveTdeeCheckIn.update.mockImplementationOnce(async ({ data }: any) => ({
      id: 'chk-pending-2',
      userId: 'user-1',
      estimatedTdeeKcal: 2900,
      ...data,
    }));
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      targetModeSettings: { activeAdaptiveTdeeKcal: 2680 },
    });

    const dismissed = await service.respondToCheckIn('user-1', 'chk-pending-2', {
      decision: 'DISMISS',
    });
    expect(dismissed.checkIn.decision).toBe('DISMISSED');
    expect(dismissed.activeAdaptiveTdeeKcal).toBe(2680);
    expect(mockPrisma.userSettings.upsert).toHaveBeenCalledTimes(1);
  });

  describe('Adaptive TDEE DTO Validation', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });

    it('validates CreateAdaptiveCheckInDto and RespondAdaptiveCheckInDto strictly', async () => {
      const validCreate = plainToInstance(CreateAdaptiveCheckInDto, {
        windowDays: 14,
        decision: 'ACCEPT',
        clientSideId: 'cs-1',
      });
      expect(await validate(validCreate)).toHaveLength(0);

      await expect(
        pipe.transform(
          { decision: 'APPROVE' },
          { type: 'body', metatype: RespondAdaptiveCheckInDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          { decision: 'ACCEPT', extraField: 'hack' },
          { type: 'body', metatype: CreateAdaptiveCheckInDto },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
