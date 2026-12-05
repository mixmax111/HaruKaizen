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
});
