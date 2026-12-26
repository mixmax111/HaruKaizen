import { Injectable } from '@nestjs/common';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../common/redis/redis.service.js';

export interface BackupFileEntry {
  filename: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface SystemDiagnosticsResponse {
  version: string;
  environment: string;
  checkedAt: string;
  status: 'ok' | 'degraded';
  database: {
    status: 'ok' | 'error';
    latencyMs: number | null;
    counts: {
      users: number;
      workoutLogs: number;
      nutritionLogs: number;
      dailyBiometrics: number;
      aiInsightReports: number;
      personalApiTokens: number;
    } | null;
  };
  redis: {
    status: 'ok' | 'degraded';
    usedMemoryHuman: string | null;
    maxMemoryHuman: string | null;
    memFragmentationRatio: string | null;
  };
  runtime: {
    nodeVersion: string;
    uptimeSeconds: number;
    memoryMb: {
      rss: number;
      heapUsed: number;
      heapTotal: number;
    };
  };
  backupDir: string;
  backupDirStatus: 'AVAILABLE' | 'NOT_FOUND' | 'UNREADABLE';
  backups: BackupFileEntry[];
}

function parseRedisInfoValue(info: string, key: string): string | null {
  const regex = new RegExp(`^${key}:(.+)$`, 'm');
  const match = info.match(regex);
  return match?.[1]?.trim() || null;
}

function toMb(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getSystemDiagnostics(): Promise<SystemDiagnosticsResponse> {
    const backupDir = (process.env.BACKUP_DIR || '/backups').trim() || '/backups';

    const dbPromise = this.inspectDatabase();
    const redisPromise = this.inspectRedis();
    const backupsPromise = this.inspectBackups(backupDir);

    const [database, redis, backupInfo] = await Promise.all([
      dbPromise,
      redisPromise,
      backupsPromise,
    ]);

    const mem = process.memoryUsage();
    const status = database.status === 'ok' && redis.status === 'ok' ? 'ok' : 'degraded';

    return {
      version: '1.0.0-rc1',
      environment: process.env.NODE_ENV || 'development',
      checkedAt: new Date().toISOString(),
      status,
      database,
      redis,
      runtime: {
        nodeVersion: process.version,
        uptimeSeconds: Math.round(process.uptime()),
        memoryMb: {
          rss: toMb(mem.rss),
          heapUsed: toMb(mem.heapUsed),
          heapTotal: toMb(mem.heapTotal),
        },
      },
      backupDir,
      backupDirStatus: backupInfo.status,
      backups: backupInfo.backups,
    };
  }

  private async inspectDatabase(): Promise<SystemDiagnosticsResponse['database']> {
    const started = performance.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      const latencyMs = Math.round((performance.now() - started) * 10) / 10;
      const [
        users,
        workoutLogs,
        nutritionLogs,
        dailyBiometrics,
        aiInsightReports,
        personalApiTokens,
      ] = await Promise.all([
        this.prisma.user.count(),
        this.prisma.workoutLog.count({ where: { deletedAt: null } }),
        this.prisma.nutritionLog.count({ where: { deletedAt: null } }),
        this.prisma.dailyBiometric.count({ where: { deletedAt: null } }),
        this.prisma.aiInsightReport.count({ where: { deletedAt: null } }),
        this.prisma.personalApiToken.count({ where: { revokedAt: null } }),
      ]);
      return {
        status: 'ok',
        latencyMs,
        counts: {
          users,
          workoutLogs,
          nutritionLogs,
          dailyBiometrics,
          aiInsightReports,
          personalApiTokens,
        },
      };
    } catch {
      return {
        status: 'error',
        latencyMs: null,
        counts: null,
      };
    }
  }

  private async inspectRedis(): Promise<SystemDiagnosticsResponse['redis']> {
    try {
      const pong = await this.redis.ping();
      if (!pong) {
        return {
          status: 'degraded',
          usedMemoryHuman: null,
          maxMemoryHuman: null,
          memFragmentationRatio: null,
        };
      }
      const info = (typeof this.redis.info === 'function' ? await this.redis.info('memory') : null) ?? '';
      return {
        status: 'ok',
        usedMemoryHuman: info ? parseRedisInfoValue(info, 'used_memory_human') : null,
        maxMemoryHuman: info ? parseRedisInfoValue(info, 'maxmemory_human') : null,
        memFragmentationRatio: info ? parseRedisInfoValue(info, 'mem_fragmentation_ratio') : null,
      };
    } catch {
      return {
        status: 'degraded',
        usedMemoryHuman: null,
        maxMemoryHuman: null,
        memFragmentationRatio: null,
      };
    }
  }

  private async inspectBackups(
    backupDir: string,
  ): Promise<{ status: SystemDiagnosticsResponse['backupDirStatus']; backups: BackupFileEntry[] }> {
    try {
      const dirStats = await stat(backupDir);
      if (!dirStats.isDirectory()) {
        return { status: 'NOT_FOUND', backups: [] };
      }

      const entries = await readdir(backupDir);
      const candidates = entries.filter(
        (name) => !name.startsWith('.') && (name.endsWith('.sql.gz') || name.endsWith('.sql')),
      );

      const results: BackupFileEntry[] = [];
      for (const rawName of candidates) {
        const safeName = basename(rawName);
        if (safeName !== rawName) continue;
        try {
          const fileStats = await stat(join(backupDir, safeName));
          if (fileStats.isFile()) {
            results.push({
              filename: safeName,
              sizeBytes: fileStats.size,
              modifiedAt: fileStats.mtime.toISOString(),
            });
          }
        } catch {
          // Ignora file non leggibili o rimossi durante la scansione
        }
      }

      results.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
      return { status: 'AVAILABLE', backups: results };
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return { status: 'NOT_FOUND', backups: [] };
      }
      return { status: 'UNREADABLE', backups: [] };
    }
  }
}
