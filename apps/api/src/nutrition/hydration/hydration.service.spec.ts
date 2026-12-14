import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { HydrationService } from './hydration.service.js';
import { CreateHydrationLogDto } from './hydration.dto.js';
import { PrismaService } from '../../prisma/prisma.service.js';

describe('HydrationService', () => {
  let service: HydrationService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      hydrationLog: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
        update: vi.fn(),
      },
      measurement: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      userSettings: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      workoutLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };

    service = new HydrationService(mockPrisma as unknown as PrismaService);
  });

  describe('getDailyHydration & calculateHydrationTargetMl integration', () => {
    it('calculates targetMl from weightKg + workout durationMinutes and summarizes daily entries', async () => {
      mockPrisma.hydrationLog.findMany.mockResolvedValueOnce([
        { id: 'h-1', amountMl: 500, loggedAt: new Date('2026-12-14T08:00:00.000Z') },
        { id: 'h-2', amountMl: 750, loggedAt: new Date('2026-12-14T13:00:00.000Z') },
      ]);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 80 });
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        dailyWaterTargetMl: null,
      });
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        { durationMinutes: 45 },
        { durationMinutes: 15 },
      ]);

      const res = await service.getDailyHydration('user-1', '2026-12-14');

      // 80kg * 35ml + (60/60)*500ml = 2800 + 500 = 3300ml
      expect(res.date).toBe('2026-12-14');
      expect(res.targetMl).toBe(3300);
      expect(res.customTargetMl).toBeNull();
      expect(res.totalMl).toBe(1250);
      expect(res.remainingMl).toBe(2050);
      expect(res.percentComplete).toBe(38);
      expect(res.entriesCount).toBe(2);
      expect(res.isGoalReached).toBe(false);
      expect(res.entries).toHaveLength(2);
    });

    it('overrides weight + workout calculation when customWaterTargetMl is configured', async () => {
      mockPrisma.hydrationLog.findMany.mockResolvedValueOnce([
        { id: 'h-1', amountMl: 2000, loggedAt: new Date('2026-12-14T10:00:00.000Z') },
        { id: 'h-2', amountMl: 1200, loggedAt: new Date('2026-12-14T18:00:00.000Z') },
      ]);
      mockPrisma.measurement.findFirst.mockResolvedValueOnce({ weightKg: 80 });
      mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
        dailyWaterTargetMl: 3000,
      });
      mockPrisma.workoutLog.findMany.mockResolvedValueOnce([
        { durationMinutes: 90 },
      ]);

      const res = await service.getDailyHydration('user-1', '2026-12-14');

      expect(res.customTargetMl).toBe(3000);
      expect(res.targetMl).toBe(3000);
      expect(res.totalMl).toBe(3200);
      expect(res.remainingMl).toBe(0);
      expect(res.percentComplete).toBe(100);
      expect(res.isGoalReached).toBe(true);
    });

    it('rejects invalid calendar dates with BadRequestException', async () => {
      await expect(
        service.getDailyHydration('user-1', '2026-02-30'),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.getDailyHydration('user-1', 'not-a-date'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('logHydration idempotency & LWW', () => {
    it('creates a new hydration log when clientSideId is absent or unseen', async () => {
      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce(null);
      mockPrisma.hydrationLog.create.mockResolvedValueOnce({
        id: 'hyd-1',
        userId: 'user-1',
        clientSideId: 'cs-hyd-1',
        amountMl: 500,
        notes: 'Post workout',
      });

      const res = await service.logHydration('user-1', {
        amountMl: 500,
        loggedAt: '2026-12-14T11:00:00.000Z',
        notes: '  Post workout  ',
        clientSideId: 'cs-hyd-1',
        clientUpdatedAt: '2026-12-14T11:00:00.000Z',
      });

      expect(res.status).toBe('APPLIED');
      expect(mockPrisma.hydrationLog.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-1',
          clientSideId: 'cs-hyd-1',
          amountMl: 500,
          loggedAt: new Date('2026-12-14T11:00:00.000Z'),
          notes: 'Post workout',
          clientUpdatedAt: new Date('2026-12-14T11:00:00.000Z'),
        },
      });
    });

    it('performs idempotent upsert on existing clientSideId when timestamp is newer and resets deletedAt', async () => {
      const existing = {
        id: 'hyd-srv-1',
        userId: 'user-1',
        clientSideId: 'cs-hyd-upsert',
        amountMl: 250,
        notes: 'Old note',
        deletedAt: new Date('2026-12-14T09:00:00.000Z'),
        clientUpdatedAt: new Date('2026-12-14T08:00:00.000Z'),
      };
      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce(existing);
      mockPrisma.hydrationLog.update.mockResolvedValueOnce({
        ...existing,
        amountMl: 750,
        notes: 'Updated bottle',
        deletedAt: null,
        clientUpdatedAt: new Date('2026-12-14T10:00:00.000Z'),
      });

      const res = await service.logHydration('user-1', {
        amountMl: 750,
        loggedAt: '2026-12-14T10:00:00.000Z',
        notes: 'Updated bottle',
        clientSideId: 'cs-hyd-upsert',
        clientUpdatedAt: '2026-12-14T10:00:00.000Z',
      });

      expect(res.status).toBe('APPLIED');
      expect(mockPrisma.hydrationLog.create).not.toHaveBeenCalled();
      expect(mockPrisma.hydrationLog.update).toHaveBeenCalledWith({
        where: { id: 'hyd-srv-1' },
        data: {
          amountMl: 750,
          loggedAt: new Date('2026-12-14T10:00:00.000Z'),
          notes: 'Updated bottle',
          deletedAt: null,
          clientUpdatedAt: new Date('2026-12-14T10:00:00.000Z'),
        },
      });
    });

    it('rejects stale clientSideId update via LWW and returns winner', async () => {
      const winner = {
        id: 'hyd-srv-2',
        userId: 'user-1',
        clientSideId: 'cs-hyd-lww',
        amountMl: 750,
        clientUpdatedAt: new Date('2026-12-14T12:00:00.000Z'),
        deletedAt: null,
      };
      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce(winner);

      const res = await service.logHydration('user-1', {
        amountMl: 250,
        loggedAt: '2026-12-14T10:00:00.000Z',
        clientSideId: 'cs-hyd-lww',
        clientUpdatedAt: '2026-12-14T10:00:00.000Z',
      });

      expect(res).toEqual({
        status: 'REJECTED_STALE',
        winner,
      });
      expect(mockPrisma.hydrationLog.update).not.toHaveBeenCalled();
      expect(mockPrisma.hydrationLog.create).not.toHaveBeenCalled();
    });

    it('rejects invalid loggedAt date', async () => {
      await expect(
        service.logHydration('user-1', {
          amountMl: 250,
          loggedAt: 'not-a-valid-date',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('removeHydration ownership & soft-delete', () => {
    it('throws NotFoundException when log is missing or already soft-deleted', async () => {
      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.removeHydration('user-1', 'missing-id'),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce({
        id: 'hyd-deleted',
        userId: 'user-1',
        deletedAt: new Date('2026-12-14T09:00:00.000Z'),
      });
      await expect(
        service.removeHydration('user-1', 'hyd-deleted'),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when another user owns the log', async () => {
      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce({
        id: 'hyd-foreign',
        userId: 'user-2',
        deletedAt: null,
      });

      await expect(
        service.removeHydration('user-1', 'hyd-foreign'),
      ).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.hydrationLog.update).not.toHaveBeenCalled();
    });

    it('soft-deletes owned log by setting deletedAt', async () => {
      mockPrisma.hydrationLog.findUnique.mockResolvedValueOnce({
        id: 'hyd-own',
        userId: 'user-1',
        deletedAt: null,
      });
      mockPrisma.hydrationLog.update.mockResolvedValueOnce({
        id: 'hyd-own',
        deletedAt: new Date(),
      });

      const res = await service.removeHydration('user-1', 'hyd-own');
      expect(res.id).toBe('hyd-own');
      expect(mockPrisma.hydrationLog.update).toHaveBeenCalledWith({
        where: { id: 'hyd-own' },
        data: { deletedAt: expect.any(Date) },
      });
    });
  });

  describe('CreateHydrationLogDto ValidationPipe', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });

    it('enforces amountMl 10..3000 integer, ISO loggedAt, and notes <= 200 chars', async () => {
      const valid = await pipe.transform(
        {
          amountMl: 500,
          loggedAt: '2026-12-14T10:00:00.000Z',
          notes: 'Acqua naturale',
          clientSideId: 'cs-1',
        },
        { type: 'body', metatype: CreateHydrationLogDto },
      );
      expect(valid.amountMl).toBe(500);

      await expect(
        pipe.transform(
          { amountMl: 5, loggedAt: '2026-12-14T10:00:00.000Z' },
          { type: 'body', metatype: CreateHydrationLogDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          { amountMl: 3001, loggedAt: '2026-12-14T10:00:00.000Z' },
          { type: 'body', metatype: CreateHydrationLogDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          { amountMl: 250.5, loggedAt: '2026-12-14T10:00:00.000Z' },
          { type: 'body', metatype: CreateHydrationLogDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            amountMl: 250,
            loggedAt: '2026-12-14T10:00:00.000Z',
            notes: 'x'.repeat(201),
          },
          { type: 'body', metatype: CreateHydrationLogDto },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
