import { Controller, Get, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../decorators/public.decorator.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  @Public()
  @Get()
  async check() {
    const start = performance.now();
    let dbStatus: 'CONNECTED' | 'DISCONNECTED' = 'CONNECTED';

    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      dbStatus = 'DISCONNECTED';
    }

    const dbLatencyMs = +(performance.now() - start).toFixed(2);
    const redisHealthy = this.redis ? await this.redis.ping() : false;
    const redisStatus: 'CONNECTED' | 'DISCONNECTED' = redisHealthy ? 'CONNECTED' : 'DISCONNECTED';

    const payload = {
      status: dbStatus === 'CONNECTED' ? 'ok' : 'error',
      dbEngine: 'PostgreSQL 17 (Prisma 7)',
      dbStatus,
      dbLatencyMs,
      redisStatus,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };

    if (dbStatus !== 'CONNECTED') {
      throw new ServiceUnavailableException(payload);
    }

    return payload;
  }
}
