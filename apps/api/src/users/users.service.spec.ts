import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExperienceMode } from '@harukaizen/shared';
import { UsersService } from './users.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('UsersService', () => {
  let service: UsersService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      user: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      userSettings: {
        findUnique: vi.fn(),
      },
      measurement: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      nutritionLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      hydrationLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      mealSlot: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      recipe: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      foodItem: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      userFavoriteFood: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      adaptiveTdeeCheckIn: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      workoutPlan: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      workoutLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      userDocument: {
        findMany: vi.fn().mockResolvedValue([]),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      muscleVolumeThreshold: {
        findMany: vi.fn().mockResolvedValue([]),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      wearableConnection: {
        findUnique: vi.fn().mockResolvedValue(null),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      dailyBiometric: {
        findMany: vi.fn().mockResolvedValue([]),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      biometricSample: {
        findMany: vi.fn().mockResolvedValue([]),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      personalApiToken: {
        findMany: vi.fn().mockResolvedValue([]),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: vi.fn(),
    };
    mockPrisma.$transaction.mockImplementation(async (cb: (tx: any) => Promise<any>) => cb(mockPrisma));
    service = new UsersService(mockPrisma as unknown as PrismaService);
  });

  it('findMe explicitly selects experienceMode in userSettings and strips passwordHash and TOTP secrets', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      email: 'test@harukaizen.local',
      passwordHash: 'secret-hash',
      totpEnabled: true,
      totpSecretEncrypted: 'enc-totp',
      totpRecoveryCodesHash: [{ hash: 'abc', usedAt: null }],
      role: 'USER',
      userSettings: {
        experienceMode: ExperienceMode.SIMPLE,
        isDarkMode: false,
      },
    });

    const result = await service.findMe('user-1');

    expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      include: {
        userSettings: {
          select: expect.objectContaining({
            experienceMode: true,
            targetModeSettings: true,
            dailyWaterTargetMl: true,
            gymPlatePreferences: true,
            syncWriteWorkouts: true,
            syncWriteWeight: true,
            healthConnectEnabled: true,
            appleHealthEnabled: true,
          }),
        },
      },
    });
    expect((result as any).passwordHash).toBeUndefined();
    expect((result as any).totpSecretEncrypted).toBeUndefined();
    expect((result as any).totpRecoveryCodesHash).toBeUndefined();
    expect((result as any).totpEnabled).toBe(true);
    expect(result.userSettings?.experienceMode).toBe(ExperienceMode.SIMPLE);
  });

  it('exportData explicitly selects experienceMode and includes favoriteFoods, adaptiveCheckIns, hydrationLogs, muscleVolumeThresholds, wearables, and personalApiTokens (no secrets)', async () => {
    // First call from verifyPasswordOrThrow (no passwordHash => OAuth/local skip)
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ passwordHash: null, authProvider: 'google' })
      .mockResolvedValueOnce({
        id: 'user-1',
        email: 'test@harukaizen.local',
        role: 'USER',
        totpEnabled: false,
      });
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      timezone: 'Europe/Rome',
      locale: 'it-IT',
      experienceMode: ExperienceMode.ADVANCED,
      isDarkMode: false,
      targetModeSettings: { dayTypeCyclingEnabled: true },
      dailyWaterTargetMl: 3000,
      gymPlatePreferences: { barbellWeightKg: 15, availablePlatesKg: [20, 10, 5] },
      syncWriteWorkouts: false,
      syncWriteWeight: false,
      healthConnectEnabled: true,
      appleHealthEnabled: false,
    });
    mockPrisma.hydrationLog.findMany.mockResolvedValueOnce([
      { id: 'hyd-1', amountMl: 500 },
    ]);
    mockPrisma.userFavoriteFood.findMany.mockResolvedValueOnce([
      { id: 'fav-1', foodItemId: 'food-1' },
    ]);
    mockPrisma.adaptiveTdeeCheckIn.findMany.mockResolvedValueOnce([
      { id: 'chk-1', estimatedTdeeKcal: 2550, decision: 'ACCEPTED' },
    ]);
    mockPrisma.muscleVolumeThreshold.findMany.mockResolvedValueOnce([
      {
        id: 'mvt-1',
        userId: 'user-1',
        mesocycleKey: '',
        muscleGroup: 'CHEST',
        mev: 10,
        mavMin: 14,
        mavMax: 20,
        mrv: 24,
      },
    ]);
    mockPrisma.wearableConnection.findUnique.mockResolvedValueOnce({
      id: 'wc-1',
      userToken: 'tok-123',
      enabled: true,
    });
    mockPrisma.dailyBiometric.findMany.mockResolvedValueOnce([
      { id: 'db-1', dateKey: '2026-12-25', source: 'GARMIN_CSV', steps: 9500 },
    ]);
    mockPrisma.biometricSample.findMany.mockResolvedValueOnce([
      { id: 'bs-1', dateKey: '2026-12-25', source: 'GARMIN_CSV', externalId: 'ext-1' },
    ]);
    mockPrisma.personalApiToken.findMany.mockResolvedValueOnce([
      { id: 'pat-1', name: 'Claude Desktop', tokenPrefix: 'hk_pat_abcd1', scopes: ['mcp:read'] },
    ]);

    const exported = await service.exportData('user-1');

    expect(mockPrisma.userSettings.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: expect.objectContaining({
        experienceMode: true,
        targetModeSettings: true,
        dailyWaterTargetMl: true,
        gymPlatePreferences: true,
        syncWriteWorkouts: true,
        syncWriteWeight: true,
        healthConnectEnabled: true,
        appleHealthEnabled: true,
      }),
    });
    expect(mockPrisma.wearableConnection.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: {
        id: true,
        userToken: true,
        enabled: true,
        lastWebhookAt: true,
        lastImportAt: true,
        secretRotatedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    expect(mockPrisma.personalApiToken.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        lastUsedAt: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(mockPrisma.muscleVolumeThreshold.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', deletedAt: null },
      orderBy: [{ mesocycleKey: 'asc' }, { muscleGroup: 'asc' }],
    });
    expect(exported.settings?.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(exported.settings?.dailyWaterTargetMl).toBe(3000);
    expect(exported.settings?.gymPlatePreferences).toEqual({
      barbellWeightKg: 15,
      availablePlatesKg: [20, 10, 5],
    });
    expect(exported.hydrationLogs).toHaveLength(1);
    expect(exported.favoriteFoods).toHaveLength(1);
    expect(exported.adaptiveCheckIns).toHaveLength(1);
    expect(exported.muscleVolumeThresholds).toHaveLength(1);
    expect(exported.muscleVolumeThresholds[0].muscleGroup).toBe('CHEST');
    expect(exported.wearableConnection?.userToken).toBe('tok-123');
    expect(exported.dailyBiometrics).toHaveLength(1);
    expect(exported.biometricSamples).toHaveLength(1);
    expect(exported.personalApiTokens).toHaveLength(1);
  });

  it('deleteAccount deletes muscleVolumeThresholds, wearables, and personalApiTokens inside the atomic transaction before deleting the user', async () => {
    const deletionOrder: string[] = [];
    const txMock: any = {
      nutritionLog: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      hydrationLog: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      userFavoriteFood: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      adaptiveTdeeCheckIn: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      recipeIngredient: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      recipe: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      mealSlot: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      workoutLogSet: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      workoutLogExercise: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      workoutLog: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      workoutDayExercise: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      workoutDay: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      workoutPlan: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      muscleVolumeThreshold: {
        deleteMany: vi.fn().mockImplementation(async () => {
          deletionOrder.push('muscleVolumeThreshold');
          return { count: 2 };
        }),
      },
      biometricSample: {
        deleteMany: vi.fn().mockImplementation(async () => {
          deletionOrder.push('biometricSample');
          return { count: 1 };
        }),
      },
      dailyBiometric: {
        deleteMany: vi.fn().mockImplementation(async () => {
          deletionOrder.push('dailyBiometric');
          return { count: 1 };
        }),
      },
      wearableConnection: {
        deleteMany: vi.fn().mockImplementation(async () => {
          deletionOrder.push('wearableConnection');
          return { count: 1 };
        }),
      },
      personalApiToken: {
        deleteMany: vi.fn().mockImplementation(async () => {
          deletionOrder.push('personalApiToken');
          return { count: 1 };
        }),
      },
      dietDayItem: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      dietDay: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      dietPlan: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      measurement: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      progressMedia: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      userDocument: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      aiInsightReport: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      foodItem: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      userSettings: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      user: {
        delete: vi.fn().mockImplementation(async () => {
          deletionOrder.push('user');
          return { id: 'user-1' };
        }),
      },
    };

    mockPrisma.user.findUnique.mockResolvedValueOnce({
      passwordHash: null,
      authProvider: 'google',
    });
    mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: any) => Promise<any>) => cb(txMock));

    const res = await service.deleteAccount('user-1');

    expect(res.success).toBe(true);
    expect(txMock.muscleVolumeThreshold.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(txMock.biometricSample.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(txMock.dailyBiometric.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(txMock.wearableConnection.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(txMock.personalApiToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(txMock.user.delete).toHaveBeenCalledWith({
      where: { id: 'user-1' },
    });
    expect(deletionOrder).toEqual([
      'muscleVolumeThreshold',
      'biometricSample',
      'dailyBiometric',
      'wearableConnection',
      'personalApiToken',
      'user',
    ]);
  });
});
