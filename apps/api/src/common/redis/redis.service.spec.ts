import { describe, it, expect, afterEach } from 'vitest';
import { RedisService } from './redis.service.js';

describe('RedisService (Graceful Fallback Spec)', () => {
  let service: RedisService | undefined;

  afterEach(async () => {
    if (service) {
      await service.onModuleDestroy();
      service = undefined;
    }
  });

  it('falls back cleanly to in-memory KV and counters when Redis is unreachable', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:6399';
    service = new RedisService();

    expect(service.isConnected()).toBe(false);
    expect(await service.ping()).toBe(false);

    await service.set('test:key', 'value-1', 60);
    expect(await service.get('test:key')).toBe('value-1');

    await service.del('test:key');
    expect(await service.get('test:key')).toBeNull();

    const first = await service.incrWithPexpire('throttle:k1', 60000);
    const second = await service.incrWithPexpire('throttle:k1', 60000);
    expect(first.count).toBe(1);
    expect(second.count).toBe(2);
    expect(second.ttlMs).toBeGreaterThan(0);

    delete process.env.REDIS_URL;
  });

  it('atomically gets and deletes keys via getDel in memory fallback mode', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:6399';
    service = new RedisService();

    await service.set('pair:one-time', '{"pairingId":"p1"}', 180);
    expect(await service.getDel('pair:one-time')).toBe('{"pairingId":"p1"}');
    expect(await service.getDel('pair:one-time')).toBeNull();
    expect(await service.get('pair:one-time')).toBeNull();
    expect(await service.getDel('pair:missing')).toBeNull();

    // Expired key returns null and is deleted
    await service.set('pair:expired', 'stale', 1);
    (service as any).memoryKv.get('pair:expired').expiresAt = Date.now() - 10;
    expect(await service.getDel('pair:expired')).toBeNull();
    expect((service as any).memoryKv.has('pair:expired')).toBe(false);

    delete process.env.REDIS_URL;
  });

  it('delegates getDel to connected Redis client getdel command', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:6399';
    service = new RedisService();
    const mockGetdel = vi.fn().mockResolvedValueOnce('payload-json').mockResolvedValueOnce(null);
    (service as any).client = {
      status: 'ready',
      getdel: mockGetdel,
      quit: vi.fn().mockResolvedValue('OK'),
      disconnect: vi.fn(),
    };

    expect(await service.getDel('auth:pair:hash1')).toBe('payload-json');
    expect(await service.getDel('auth:pair:hash1')).toBeNull();
    expect(mockGetdel).toHaveBeenCalledTimes(2);
    expect(mockGetdel).toHaveBeenCalledWith('auth:pair:hash1');

    delete process.env.REDIS_URL;
  });
});

