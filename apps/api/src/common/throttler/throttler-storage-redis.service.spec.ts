import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ThrottlerStorageRedisService } from './throttler-storage-redis.service.js';
import { RedisService } from '../redis/redis.service.js';

describe('ThrottlerStorageRedisService', () => {
  let mockRedis: {
    incrWithPexpire: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockRedis = {
      incrWithPexpire: vi.fn(),
    };
  });

  it('uses RedisService.incrWithPexpire and marks blocked when totalHits > limit', async () => {
    const storage = new ThrottlerStorageRedisService(mockRedis as unknown as RedisService);

    mockRedis.incrWithPexpire
      .mockResolvedValueOnce({ count: 1, ttlMs: 60000 })
      .mockResolvedValueOnce({ count: 15, ttlMs: 45200 })
      .mockResolvedValueOnce({ count: 16, ttlMs: 44800 });

    const first = await storage.increment('ip-key', 60000, 15, 60000, 'default');
    expect(first).toEqual({
      totalHits: 1,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });

    const atLimit = await storage.increment('ip-key', 60000, 15, 60000, 'default');
    expect(atLimit).toEqual({
      totalHits: 15,
      timeToExpire: 46,
      isBlocked: false,
      timeToBlockExpire: 0,
    });

    const overLimit = await storage.increment('ip-key', 60000, 15, 60000, 'default');
    expect(overLimit).toEqual({
      totalHits: 16,
      timeToExpire: 45,
      isBlocked: true,
      timeToBlockExpire: 45,
    });

    expect(mockRedis.incrWithPexpire).toHaveBeenCalledWith('throttle:default:ip-key', 60000);
  });

  it('falls back safely to in-memory map when RedisService is missing or throws', async () => {
    const offlineStorage = new ThrottlerStorageRedisService();
    const r1 = await offlineStorage.increment('offline-k', 60000, 2, 60000, 'default');
    const r2 = await offlineStorage.increment('offline-k', 60000, 2, 60000, 'default');
    const r3 = await offlineStorage.increment('offline-k', 60000, 2, 60000, 'default');

    expect(r1.totalHits).toBe(1);
    expect(r1.isBlocked).toBe(false);
    expect(r2.totalHits).toBe(2);
    expect(r2.isBlocked).toBe(false);
    expect(r3.totalHits).toBe(3);
    expect(r3.isBlocked).toBe(true);

    mockRedis.incrWithPexpire.mockRejectedValueOnce(new Error('Redis down'));
    const errorFallbackStorage = new ThrottlerStorageRedisService(mockRedis as unknown as RedisService);
    const rErr = await errorFallbackStorage.increment('err-k', 60000, 5, 60000, 'default');
    expect(rErr.totalHits).toBe(1);
    expect(rErr.isBlocked).toBe(false);
  });
});
