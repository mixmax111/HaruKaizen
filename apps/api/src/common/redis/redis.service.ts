import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

const DEFAULT_REDIS_URL = 'redis://127.0.0.1:6379';
const RECONNECT_COOLDOWN_MS = 5000;

const INCR_WITH_PEXPIRE_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  return { current, tonumber(ARGV[1]) }
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return { current, pttl }
`;

interface MemoryKvEntry {
  value: string;
  expiresAt?: number;
}

interface MemoryCounterEntry {
  count: number;
  expiresAt: number;
}

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly redisUrl: string;
  private client: Redis;
  private connectingPromise: Promise<boolean> | null = null;
  private lastFailedAttemptAt = 0;
  private destroyed = false;

  private readonly memoryKv = new Map<string, MemoryKvEntry>();
  private readonly memoryCounters = new Map<string, MemoryCounterEntry>();

  constructor(@Optional() private readonly config?: ConfigService) {
    this.redisUrl =
      this.config?.get<string>('REDIS_URL') ||
      process.env.REDIS_URL ||
      DEFAULT_REDIS_URL;
    this.client = this.createClient();
  }

  private createClient(): Redis {
    const client = new Redis(this.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      connectTimeout: 500,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });

    client.on('error', (err: Error) => {
      if (!this.destroyed) {
        this.logger.warn(`Redis connection warning (${this.redisUrl}): ${err.message}`);
      }
    });

    return client;
  }

  async onModuleInit(): Promise<void> {
    await this.ping();
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    this.memoryKv.clear();
    this.memoryCounters.clear();

    try {
      if (this.client.status === 'ready' || this.client.status === 'connect') {
        await this.client.quit();
      } else {
        this.client.disconnect();
      }
    } catch {
      this.client.disconnect();
    }
  }

  isConnected(): boolean {
    return !this.destroyed && this.client.status === 'ready';
  }

  async ensureReady(): Promise<boolean> {
    if (this.destroyed) {
      return false;
    }
    if (this.client.status === 'ready') {
      return true;
    }
    if (Date.now() - this.lastFailedAttemptAt < RECONNECT_COOLDOWN_MS) {
      return false;
    }
    if (this.connectingPromise) {
      return this.connectingPromise;
    }

    this.connectingPromise = (async () => {
      try {
        if (this.client.status === 'end') {
          this.client = this.createClient();
        }
        if (this.client.status === 'wait') {
          await this.client.connect();
        }
        return this.client.status === 'ready';
      } catch {
        this.lastFailedAttemptAt = Date.now();
        return false;
      } finally {
        this.connectingPromise = null;
      }
    })();

    return this.connectingPromise;
  }

  async ping(): Promise<boolean> {
    try {
      const ready = await this.ensureReady();
      if (!ready) {
        return false;
      }
      const res = await this.client.ping();
      return res === 'PONG';
    } catch {
      this.lastFailedAttemptAt = Date.now();
      return false;
    }
  }

  async info(section = 'memory'): Promise<string | null> {
    if (await this.ensureReady()) {
      try {
        return await this.client.info(section);
      } catch {
        this.lastFailedAttemptAt = Date.now();
      }
    }
    return null;
  }

  async get(key: string): Promise<string | null> {
    if (await this.ensureReady()) {
      try {
        return await this.client.get(key);
      } catch {
        this.lastFailedAttemptAt = Date.now();
      }
    }

    return this.getFromMemory(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const normalizedTtl =
      ttlSeconds !== undefined && ttlSeconds > 0 ? Math.ceil(ttlSeconds) : undefined;

    if (await this.ensureReady()) {
      try {
        if (normalizedTtl) {
          await this.client.set(key, value, 'EX', normalizedTtl);
        } else {
          await this.client.set(key, value);
        }
        return;
      } catch {
        this.lastFailedAttemptAt = Date.now();
      }
    }

    this.setInMemory(key, value, normalizedTtl);
  }

  async del(key: string): Promise<void> {
    if (await this.ensureReady()) {
      try {
        await this.client.del(key);
        return;
      } catch {
        this.lastFailedAttemptAt = Date.now();
      }
    }

    this.memoryKv.delete(key);
    this.memoryCounters.delete(key);
  }

  async getDel(key: string): Promise<string | null> {
    if (await this.ensureReady()) {
      try {
        return await this.client.getdel(key);
      } catch {
        this.lastFailedAttemptAt = Date.now();
      }
    }

    return this.getDelFromMemory(key);
  }

  async incrWithPexpire(
    key: string,
    ttlMs: number,
  ): Promise<{ count: number; ttlMs: number }> {
    const safeTtlMs = Math.max(1, Math.ceil(ttlMs));

    if (await this.ensureReady()) {
      try {
        const result = (await this.client.eval(
          INCR_WITH_PEXPIRE_LUA,
          1,
          key,
          String(safeTtlMs),
        )) as [number | string, number | string];

        const count = Number(result?.[0] ?? 1);
        const remainingMs = Math.max(1, Number(result?.[1] ?? safeTtlMs));
        return { count, ttlMs: remainingMs };
      } catch {
        this.lastFailedAttemptAt = Date.now();
      }
    }

    return this.incrInMemory(key, safeTtlMs);
  }

  private getFromMemory(key: string): string | null {
    const entry = this.memoryKv.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt !== undefined && Date.now() >= entry.expiresAt) {
      this.memoryKv.delete(key);
      return null;
    }
    return entry.value;
  }

  private getDelFromMemory(key: string): string | null {
    const entry = this.memoryKv.get(key);
    if (!entry) {
      return null;
    }
    this.memoryKv.delete(key);
    if (entry.expiresAt !== undefined && Date.now() >= entry.expiresAt) {
      return null;
    }
    return entry.value;
  }

  private setInMemory(key: string, value: string, ttlSeconds?: number): void {
    const expiresAt = ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined;
    this.memoryKv.set(key, { value, expiresAt });
  }

  private incrInMemory(
    key: string,
    ttlMs: number,
  ): { count: number; ttlMs: number } {
    const now = Date.now();
    const existing = this.memoryCounters.get(key);

    if (!existing || now >= existing.expiresAt) {
      const expiresAt = now + ttlMs;
      this.memoryCounters.set(key, { count: 1, expiresAt });
      return { count: 1, ttlMs };
    }

    existing.count += 1;
    return {
      count: existing.count,
      ttlMs: Math.max(1, existing.expiresAt - now),
    };
  }
}
