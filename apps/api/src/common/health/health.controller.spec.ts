import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { HealthController } from './health.controller.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../redis/redis.service.js';

describe('HealthController', () => {
  let controller: HealthController;
  let mockPrisma: any;
  let mockConfig: any;
  let mockRedis: any;

  beforeEach(() => {
    mockPrisma = {
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    };
    mockConfig = {
      get: vi.fn().mockReturnValue('redis://127.0.0.1:6379'),
    };
    mockRedis = {
      ping: vi.fn().mockResolvedValue(true),
    };

    controller = new HealthController(
      mockPrisma as unknown as PrismaService,
      mockConfig as unknown as ConfigService,
      mockRedis as unknown as RedisService,
    );
  });

  it('should return live PostgreSQL and Redis CONNECTED runtime telemetry', async () => {
    const res = await controller.check();

    expect(res.status).toBe('ok');
    expect(res.dbEngine).toBe('PostgreSQL 17 (Prisma 7)');
    expect(res.dbStatus).toBe('CONNECTED');
    expect(typeof res.dbLatencyMs).toBe('number');
    expect(res.redisStatus).toBe('CONNECTED');
    expect(typeof res.uptimeSeconds).toBe('number');
    expect(mockPrisma.$queryRaw).toHaveBeenCalled();
    expect(mockRedis.ping).toHaveBeenCalled();
  });

  it('should return DISCONNECTED for redisStatus when Redis ping fails', async () => {
    mockRedis.ping.mockResolvedValueOnce(false);
    const res = await controller.check();

    expect(res.status).toBe('ok');
    expect(res.dbStatus).toBe('CONNECTED');
    expect(res.redisStatus).toBe('DISCONNECTED');
  });

  it('should handle missing RedisService gracefully as DISCONNECTED', async () => {
    const withoutRedis = new HealthController(
      mockPrisma as unknown as PrismaService,
      mockConfig as unknown as ConfigService,
    );
    const res = await withoutRedis.check();
    expect(res.redisStatus).toBe('DISCONNECTED');
  });

  it('should apply @SkipThrottle() metadata on HealthController', () => {
    const reflector = new Reflector();
    const skipDefault = reflector.get<boolean>('THROTTLER:SKIPdefault', HealthController);
    expect(skipDefault).toBe(true);
  });

  it('should throw ServiceUnavailableException (503) with health payload on database disconnection', async () => {
    mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('Connection lost'));

    try {
      await controller.check();
      expect.unreachable('Expected ServiceUnavailableException');
    } catch (err) {
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      const response = (err as ServiceUnavailableException).getResponse() as Record<string, any>;
      expect(response.status).toBe('error');
      expect(response.dbStatus).toBe('DISCONNECTED');
    }
  });
});

