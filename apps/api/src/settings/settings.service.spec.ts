import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ExperienceMode } from '@harukaizen/shared';
import { SettingsService } from './settings.service.js';
import { UpdateSettingsDto } from './dto/update-settings.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CryptoService } from '../crypto/crypto.service.js';

describe('SettingsService', () => {
  let service: SettingsService;
  let mockPrisma: any;
  let mockCrypto: any;

  beforeEach(() => {
    mockPrisma = {
      userSettings: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
    };
    mockCrypto = {
      encrypt: vi.fn((val: string) => `enc:${val}`),
      decrypt: vi.fn((val: string) => val.replace(/^enc:/, '')),
    };
    service = new SettingsService(
      mockPrisma as unknown as PrismaService,
      mockCrypto as unknown as CryptoService,
    );
  });

  it('findByUserId returns experienceMode and strips llmApiKey into hasApiKey', async () => {
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: 'enc:secret',
      experienceMode: ExperienceMode.ADVANCED,
      isDarkMode: false,
    });

    const res = await service.findByUserId('user-1');

    expect(res.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(res.hasApiKey).toBe(true);
    expect((res as any).llmApiKey).toBeUndefined();
  });

  it('findByUserId throws NotFoundException when settings are absent', async () => {
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce(null);
    await expect(service.findByUserId('missing')).rejects.toThrow(NotFoundException);
  });

  it('update updates experienceMode and stamps clientUpdatedAt when omitted', async () => {
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: null,
      experienceMode: ExperienceMode.SIMPLE,
      clientUpdatedAt: null,
    });
    mockPrisma.userSettings.update.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: 'enc:my-key',
      experienceMode: ExperienceMode.ADVANCED,
      clientUpdatedAt: new Date(),
    });

    const before = Date.now();
    const res = await service.update('user-1', {
      experienceMode: ExperienceMode.ADVANCED,
      llmApiKey: 'my-key',
    });

    expect(mockCrypto.encrypt).toHaveBeenCalledWith('my-key');
    expect(mockPrisma.userSettings.update).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: expect.objectContaining({
        experienceMode: ExperienceMode.ADVANCED,
        llmApiKey: 'enc:my-key',
        clientUpdatedAt: expect.any(Date),
      }),
    });
    const stamped: Date = mockPrisma.userSettings.update.mock.calls[0][0].data.clientUpdatedAt;
    expect(stamped.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(res.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(res.hasApiKey).toBe(true);
    expect((res as any).llmApiKey).toBeUndefined();
  });

  it('update clamps future clientUpdatedAt to serverNow + 5 minutes', async () => {
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: null,
      experienceMode: ExperienceMode.SIMPLE,
      clientUpdatedAt: null,
    });
    mockPrisma.userSettings.update.mockImplementationOnce(async ({ data }: any) => ({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: null,
      ...data,
    }));

    const farFuture = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const res = await service.update('user-1', {
      experienceMode: ExperienceMode.ADVANCED,
      clientUpdatedAt: farFuture,
    });

    const stamped: Date = mockPrisma.userSettings.update.mock.calls[0][0].data.clientUpdatedAt;
    expect(stamped.getTime()).toBeLessThanOrEqual(Date.now() + 5 * 60 * 1000 + 2000);
    expect(res.experienceMode).toBe(ExperienceMode.ADVANCED);
  });

  it('update preserves newer server settings when explicit clientUpdatedAt is older (LWW)', async () => {
    const newerServerTime = new Date('2026-12-05T12:00:00.000Z');
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: 'enc:secret',
      experienceMode: ExperienceMode.ADVANCED,
      clientUpdatedAt: newerServerTime,
    });

    const res = await service.update('user-1', {
      experienceMode: ExperienceMode.SIMPLE,
      clientUpdatedAt: '2026-12-05T11:00:00.000Z',
    });

    expect(mockPrisma.userSettings.update).not.toHaveBeenCalled();
    expect(res.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(res.hasApiKey).toBe(true);
    expect((res as any).llmApiKey).toBeUndefined();
  });

  describe('UpdateSettingsDto validation', () => {
    it('accepts valid experienceMode and clientUpdatedAt ISO date string', async () => {
      const dto = plainToInstance(UpdateSettingsDto, {
        experienceMode: ExperienceMode.ADVANCED,
        clientUpdatedAt: '2026-12-05T12:00:00.000Z',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects invalid experienceMode and invalid clientUpdatedAt', async () => {
      const dto = plainToInstance(UpdateSettingsDto, {
        experienceMode: 'ULTRA_PRO',
        clientUpdatedAt: 'not-an-iso-date',
      });
      const errors = await validate(dto);
      const props = errors.map((e) => e.property);
      expect(props).toContain('experienceMode');
      expect(props).toContain('clientUpdatedAt');
    });

    it('rejects null on experienceMode and all non-nullable UserSettings fields via validate() and ValidationPipe (HTTP 400)', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });
      const nonNullableFields = [
        'experienceMode',
        'timezone',
        'locale',
        'isDarkMode',
        'targetMode',
        'goalType',
        'deficitPct',
        'surplusPct',
        'proteinPerKg',
        'fatPct',
        'calorieBalanceMode',
        'burnedCalorieRecoveryPct',
        'isPregnant',
        'isLactating',
        'aiDailyRequestLimit',
        'clientUpdatedAt',
      ] as const;

      for (const field of nonNullableFields) {
        const dto = plainToInstance(UpdateSettingsDto, { [field]: null });
        const errors = await validate(dto);
        expect(errors.map((e) => e.property)).toContain(field);

        await expect(
          pipe.transform({ [field]: null }, { type: 'body', metatype: UpdateSettingsDto }),
        ).rejects.toThrow(BadRequestException);
      }
    });

    it('accepts undefined optionality and preserves null clearing on nullable UserSettings fields', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const emptyDto = plainToInstance(UpdateSettingsDto, {});
      expect(await validate(emptyDto)).toHaveLength(0);

      const nullablePayload = {
        llmApiKey: null,
        preferredLlmProvider: null,
        preferredLlmModel: null,
        customLlmBaseUrl: null,
        targetWeightKg: null,
        fcmPushToken: null,
        targetCalories: null,
        targetProteinG: null,
        targetCarbsG: null,
        targetFatG: null,
        targetFiberG: null,
      };
      const nullableDto = plainToInstance(UpdateSettingsDto, nullablePayload);
      expect(await validate(nullableDto)).toHaveLength(0);

      const transformed = await pipe.transform(nullablePayload, {
        type: 'body',
        metatype: UpdateSettingsDto,
      });
      expect(transformed.customLlmBaseUrl).toBeNull();
      expect(transformed.targetWeightKg).toBeNull();
    });

    it('rejects null or non-object targetModeSettings and accepts partial object', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      await expect(
        pipe.transform(
          { targetModeSettings: null },
          { type: 'body', metatype: UpdateSettingsDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          { targetModeSettings: ['invalid'] },
          { type: 'body', metatype: UpdateSettingsDto },
        ),
      ).rejects.toThrow(BadRequestException);

      const valid = await pipe.transform(
        { targetModeSettings: { dayTypeCyclingEnabled: true, workoutDayCalorieDeltaPct: 15 } },
        { type: 'body', metatype: UpdateSettingsDto },
      );
      expect(valid.targetModeSettings).toEqual({
        dayTypeCyclingEnabled: true,
        workoutDayCalorieDeltaPct: 15,
      });
    });
  });

  describe('targetModeSettings normalization & merging', () => {
    it('findByUserId returns predictable default targetModeSettings when DB column is null', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        targetModeSettings: null,
      });

      const res = await service.findByUserId('user-1');

      expect(res.targetModeSettings).toEqual({
        dayTypeCyclingEnabled: false,
        workoutDayCalorieDeltaPct: 10,
        restDayCalorieDeltaPct: -10,
        carbsModulationPriority: true,
        scheduledWorkoutDays: [],
        autoDetectFromWorkoutLogs: true,
        activeAdaptiveTdeeKcal: null,
      });
    });

    it('update merges partial targetModeSettings into existing normalized settings and clamps bounds', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        clientUpdatedAt: null,
        targetModeSettings: {
          dayTypeCyclingEnabled: true,
          activeAdaptiveTdeeKcal: 2650,
          scheduledWorkoutDays: [1, 3],
        },
      });
      mockPrisma.userSettings.update.mockImplementationOnce(async ({ data }: any) => ({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        ...data,
      }));

      const res = await service.update('user-1', {
        targetModeSettings: {
          workoutDayCalorieDeltaPct: 40, // clamped to 25
          restDayCalorieDeltaPct: -35, // clamped to -20
          scheduledWorkoutDays: [5, 1, 9, 3],
        },
      });

      expect(res.targetModeSettings).toEqual({
        dayTypeCyclingEnabled: true,
        workoutDayCalorieDeltaPct: 25,
        restDayCalorieDeltaPct: -20,
        carbsModulationPriority: true,
        scheduledWorkoutDays: [1, 3, 5],
        autoDetectFromWorkoutLogs: true,
        activeAdaptiveTdeeKcal: 2650,
      });
    });
  });

  describe('dailyWaterTargetMl (Sprint 5 Hydration Target)', () => {
    it('updates dailyWaterTargetMl to 3200 and resets back to null', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        dailyWaterTargetMl: null,
        clientUpdatedAt: null,
      });
      mockPrisma.userSettings.update.mockImplementationOnce(async ({ data }: any) => ({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        ...data,
      }));

      const setRes = await service.update('user-1', {
        dailyWaterTargetMl: 3200,
      });

      expect(setRes.dailyWaterTargetMl).toBe(3200);
      expect(mockPrisma.userSettings.update).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: expect.objectContaining({
          dailyWaterTargetMl: 3200,
        }),
      });

      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        dailyWaterTargetMl: 3200,
        clientUpdatedAt: null,
      });
      mockPrisma.userSettings.update.mockImplementationOnce(async ({ data }: any) => ({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        ...data,
      }));

      const resetRes = await service.update('user-1', {
        dailyWaterTargetMl: null,
      });

      expect(resetRes.dailyWaterTargetMl).toBeNull();
      expect(mockPrisma.userSettings.update).toHaveBeenLastCalledWith({
        where: { userId: 'user-1' },
        data: expect.objectContaining({
          dailyWaterTargetMl: null,
        }),
      });
    });

    it('validates dailyWaterTargetMl bounds (1000..6000 integer or null) via ValidationPipe', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const validTarget = await pipe.transform(
        { dailyWaterTargetMl: 3200 },
        { type: 'body', metatype: UpdateSettingsDto },
      );
      expect(validTarget.dailyWaterTargetMl).toBe(3200);

      const validNull = await pipe.transform(
        { dailyWaterTargetMl: null },
        { type: 'body', metatype: UpdateSettingsDto },
      );
      expect(validNull.dailyWaterTargetMl).toBeNull();

      await expect(
        pipe.transform(
          { dailyWaterTargetMl: 999 },
          { type: 'body', metatype: UpdateSettingsDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          { dailyWaterTargetMl: 6001 },
          { type: 'body', metatype: UpdateSettingsDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          { dailyWaterTargetMl: 2500.5 },
          { type: 'body', metatype: UpdateSettingsDto },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('gymPlatePreferences (Sprint 7 Gym Pro)', () => {
    it('findByUserId returns default 20kg metric barbell preferences when DB column is null', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        gymPlatePreferences: null,
      });

      const res = await service.findByUserId('user-1');

      expect(res.gymPlatePreferences).toEqual({
        barbellWeightKg: 20,
        availablePlatesKg: [25, 20, 15, 10, 5, 2.5, 1.25],
      });
    });

    it('update merges partial gymPlatePreferences and ValidationPipe rejects non-object', async () => {
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        clientUpdatedAt: null,
        gymPlatePreferences: {
          barbellWeightKg: 15,
          availablePlatesKg: [20, 10, 5, 2.5],
        },
      });
      mockPrisma.userSettings.update.mockImplementationOnce(async ({ data }: any) => ({
        id: 'set-1',
        userId: 'user-1',
        llmApiKey: null,
        ...data,
      }));

      const res = await service.update('user-1', {
        gymPlatePreferences: {
          barbellWeightKg: 10,
        },
      });

      expect(res.gymPlatePreferences).toEqual({
        barbellWeightKg: 10,
        availablePlatesKg: [20, 10, 5, 2.5],
      });

      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });
      await expect(
        pipe.transform(
          { gymPlatePreferences: 'invalid-string' },
          { type: 'body', metatype: UpdateSettingsDto },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});

