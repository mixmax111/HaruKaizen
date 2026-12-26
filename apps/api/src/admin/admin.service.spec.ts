import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AdminService } from './admin.service.js';

describe('AdminService', () => {
  const originalBackupDir = process.env.BACKUP_DIR;
  let tempDirs: string[] = [];

  const mockPrisma = {
    $queryRaw: vi.fn(),
    user: { count: vi.fn() },
    workoutLog: { count: vi.fn() },
    nutritionLog: { count: vi.fn() },
    dailyBiometric: { count: vi.fn() },
    aiInsightReport: { count: vi.fn() },
    personalApiToken: { count: vi.fn() },
  };

  const mockRedis = {
    ping: vi.fn(),
    info: vi.fn(),
  };

  let service: AdminService;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.BACKUP_DIR = '/non-existent-backup-dir-harukaizen-test';
    service = new AdminService(mockPrisma as never, mockRedis as never);
  });

  afterEach(async () => {
    if (originalBackupDir === undefined) {
      delete process.env.BACKUP_DIR;
    } else {
      process.env.BACKUP_DIR = originalBackupDir;
    }
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true });
    }
    tempDirs = [];
  });

  it('restituisce diagnostica completa con backupDirStatus NOT_FOUND se la directory manca', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    mockPrisma.user.count.mockResolvedValue(4);
    mockPrisma.workoutLog.count.mockResolvedValue(12);
    mockPrisma.nutritionLog.count.mockResolvedValue(35);
    mockPrisma.dailyBiometric.count.mockResolvedValue(7);
    mockPrisma.aiInsightReport.count.mockResolvedValue(2);
    mockPrisma.personalApiToken.count.mockResolvedValue(1);
    mockRedis.ping.mockResolvedValue(true);
    mockRedis.info.mockResolvedValue(
      '# Memory\r\nused_memory_human:1.42M\r\nmaxmemory_human:0B\r\nmem_fragmentation_ratio:2.10\r\n',
    );

    const result = await service.getSystemDiagnostics();

    expect(result.version).toBe('1.0.0-rc1');
    expect(result.status).toBe('ok');
    expect(result.database.status).toBe('ok');
    expect(result.database.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.database.counts).toEqual({
      users: 4,
      workoutLogs: 12,
      nutritionLogs: 35,
      dailyBiometrics: 7,
      aiInsightReports: 2,
      personalApiTokens: 1,
    });
    expect(result.redis).toEqual({
      status: 'ok',
      usedMemoryHuman: '1.42M',
      maxMemoryHuman: '0B',
      memFragmentationRatio: '2.10',
    });
    expect(result.backupDirStatus).toBe('NOT_FOUND');
    expect(result.backups).toEqual([]);
  });

  it('elenca correttamente i file .sql.gz/.sql dalla BACKUP_DIR escludendo dotfiles e altri file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'hk-backups-'));
    tempDirs.push(dir);
    process.env.BACKUP_DIR = dir;

    await writeFile(join(dir, 'harukaizen_db_20261226_010000.sql.gz'), 'gz1');
    await writeFile(join(dir, 'manual_dump.sql'), 'select 1;');
    await writeFile(join(dir, '.hidden.sql.gz'), 'ignored');
    await writeFile(join(dir, 'notes.txt'), 'ignored');

    mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    mockPrisma.user.count.mockResolvedValue(1);
    mockPrisma.workoutLog.count.mockResolvedValue(0);
    mockPrisma.nutritionLog.count.mockResolvedValue(0);
    mockPrisma.dailyBiometric.count.mockResolvedValue(0);
    mockPrisma.aiInsightReport.count.mockResolvedValue(0);
    mockPrisma.personalApiToken.count.mockResolvedValue(0);
    mockRedis.ping.mockResolvedValue(true);
    mockRedis.info.mockResolvedValue(null);

    const result = await service.getSystemDiagnostics();

    expect(result.backupDirStatus).toBe('AVAILABLE');
    expect(result.backups.map((b) => b.filename).sort()).toEqual([
      'harukaizen_db_20261226_010000.sql.gz',
      'manual_dump.sql',
    ]);
  });

  it('segnala stato degraded quando database o Redis falliscono senza esporre eccezioni', async () => {
    mockPrisma.$queryRaw.mockRejectedValue(new Error('conn refused'));
    mockRedis.ping.mockResolvedValue(false);

    const result = await service.getSystemDiagnostics();

    expect(result.status).toBe('degraded');
    expect(result.database).toEqual({
      status: 'error',
      latencyMs: null,
      counts: null,
    });
    expect(result.redis.status).toBe('degraded');
  });
});
