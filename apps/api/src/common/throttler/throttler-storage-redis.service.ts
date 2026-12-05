import { Injectable, Optional } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { RedisService } from '../redis/redis.service.js';

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

interface MemoryThrottleEntry {
  totalHits: number;
  expiresAt: number;
}

@Injectable()
export class ThrottlerStorageRedisService implements ThrottlerStorage {
  private readonly memoryStore = new Map<string, MemoryThrottleEntry>();

  constructor(@Optional() private readonly redis?: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    _blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const storageKey = `throttle:${throttlerName}:${key}`;
    const effectiveTtlMs = Math.max(1, Math.ceil(ttl));

    let totalHits: number;
    let ttlRemainingMs: number;

    if (this.redis) {
      try {
        const res = await this.redis.incrWithPexpire(storageKey, effectiveTtlMs);
        totalHits = res.count;
        ttlRemainingMs = res.ttlMs;
      } catch {
        const fallback = this.incrementMemory(storageKey, effectiveTtlMs);
        totalHits = fallback.count;
        ttlRemainingMs = fallback.ttlMs;
      }
    } else {
      const fallback = this.incrementMemory(storageKey, effectiveTtlMs);
      totalHits = fallback.count;
      ttlRemainingMs = fallback.ttlMs;
    }

    const timeToExpire = Math.max(1, Math.ceil(ttlRemainingMs / 1000));
    const isBlocked = totalHits > limit;

    return {
      totalHits,
      timeToExpire,
      isBlocked,
      timeToBlockExpire: isBlocked ? timeToExpire : 0,
    };
  }

  private incrementMemory(
    key: string,
    ttlMs: number,
  ): { count: number; ttlMs: number } {
    const now = Date.now();

    if (this.memoryStore.size > 5000) {
      for (const [entryKey, entry] of this.memoryStore.entries()) {
        if (now >= entry.expiresAt) {
          this.memoryStore.delete(entryKey);
        }
      }
    }

    const existing = this.memoryStore.get(key);
    if (!existing || now >= existing.expiresAt) {
      this.memoryStore.set(key, {
        totalHits: 1,
        expiresAt: now + ttlMs,
      });
      return { count: 1, ttlMs };
    }

    existing.totalHits += 1;
    return {
      count: existing.totalHits,
      ttlMs: Math.max(1, existing.expiresAt - now),
    };
  }
}
