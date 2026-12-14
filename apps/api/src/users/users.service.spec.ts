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
      },
    };
    service = new UsersService(mockPrisma as unknown as PrismaService);
  });

  it('findMe explicitly selects experienceMode in userSettings and strips passwordHash', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      email: 'test@harukaizen.local',
      passwordHash: 'secret-hash',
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
          }),
        },
      },
    });
    expect((result as any).passwordHash).toBeUndefined();
    expect(result.userSettings?.experienceMode).toBe(ExperienceMode.SIMPLE);
  });

  it('exportData explicitly selects experienceMode and includes favoriteFoods, adaptiveCheckIns, and hydrationLogs', async () => {
    // First call from verifyPasswordOrThrow (no passwordHash => OAuth/local skip)
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ passwordHash: null, authProvider: 'google' })
      .mockResolvedValueOnce({
        id: 'user-1',
        email: 'test@harukaizen.local',
        role: 'USER',
      });
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      timezone: 'Europe/Rome',
      locale: 'it-IT',
      experienceMode: ExperienceMode.ADVANCED,
      isDarkMode: false,
      targetModeSettings: { dayTypeCyclingEnabled: true },
      dailyWaterTargetMl: 3000,
      gymPlatePreferences: { barbellWeightKg: 15, availablePlatesKg: [20, 10, 5] },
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

    const exported = await service.exportData('user-1');

    expect(mockPrisma.userSettings.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: expect.objectContaining({
        experienceMode: true,
        targetModeSettings: true,
        dailyWaterTargetMl: true,
        gymPlatePreferences: true,
      }),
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
  });
});
