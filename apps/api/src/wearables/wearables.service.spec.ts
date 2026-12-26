import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { BiometricSource, WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT } from '@harukaizen/shared';
import { WearablesService } from './wearables.service.js';

describe('WearablesService', () => {
  const secret = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
  let prisma: any;
  let cryptoService: any;
  let service: WearablesService;

  beforeEach(() => {
    prisma = {
      wearableConnection: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        upsert: vi.fn(),
      },
      biometricSample: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
      dailyBiometric: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      measurement: {
        findMany: vi.fn(),
        create: vi.fn(),
      },
      $transaction: vi.fn(async (fn: any) => fn(prisma)),
    };
    cryptoService = {
      encrypt: vi.fn((val: string) => `enc:${val}`),
      decrypt: vi.fn((val: string) => val.replace(/^enc:/, '')),
    };
    service = new WearablesService(prisma, cryptoService);
  });

  it('verifies valid HMAC-SHA256 webhook signature (${timestamp}.${rawBody}) and rejects missing, tampered, timestamp-swapped, or stale requests', () => {
    const body = Buffer.from(JSON.stringify({ dateKey: '2026-12-25', steps: 5000 }));
    const nowSec = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', secret)
      .update(Buffer.concat([Buffer.from(`${nowSec}.`, 'utf8'), body]))
      .digest('hex');

    expect(() =>
      service.verifyWebhookSignature(body, secret, `sha256=${sig}`, String(nowSec), nowSec * 1000),
    ).not.toThrow();

    // Tampered timestamp with original signature -> rejected
    expect(() =>
      service.verifyWebhookSignature(body, secret, `sha256=${sig}`, String(nowSec + 1), nowSec * 1000),
    ).toThrow(UnauthorizedException);

    expect(() =>
      service.verifyWebhookSignature(body, secret, undefined, String(nowSec), nowSec * 1000),
    ).toThrow(UnauthorizedException);

    expect(() =>
      service.verifyWebhookSignature(body, secret, `sha256=${'0'.repeat(64)}`, String(nowSec), nowSec * 1000),
    ).toThrow(UnauthorizedException);

    // 10 minutes stale -> rejected (even if validly signed for stale timestamp)
    const staleSec = nowSec - 600;
    const staleSig = createHmac('sha256', secret)
      .update(Buffer.concat([Buffer.from(`${staleSec}.`, 'utf8'), body]))
      .digest('hex');
    expect(() =>
      service.verifyWebhookSignature(body, secret, `sha256=${staleSig}`, String(staleSec), nowSec * 1000),
    ).toThrow(UnauthorizedException);
  });

  it('enforces Anti-Echo and MANUAL weight priority within ±15m & <0.1 kg on import', async () => {
    prisma.biometricSample.findUnique.mockResolvedValue(null);
    prisma.measurement.findMany.mockResolvedValue([
      {
        weightKg: 75.0,
        measuredAt: new Date('2026-12-25T07:00:00.000Z'),
        recordedAt: new Date('2026-12-25T00:00:00.000Z'),
        source: BiometricSource.MANUAL,
        externalId: null,
      },
    ]);
    prisma.wearableConnection.upsert.mockResolvedValue({});

    const payload = JSON.stringify([
      {
        externalId: 'echo-1',
        sourceApp: 'com.harukaizen.sovereign',
        dateKey: '2026-12-25',
        steps: 9000,
      },
      {
        externalId: 'dup-weight-1',
        dateKey: '2026-12-25',
        measuredAt: '2026-12-25T07:10:00.000Z',
        weightKg: 75.05,
      },
    ]);

    const report = await service.importFile('u1', 'garmin.json', Buffer.from(payload, 'utf8'));
    expect(report.imported).toBe(0);
    expect(report.skipped_duplicates).toBe(2);
    expect(prisma.measurement.create).not.toHaveBeenCalled();
  });

  it('pullSync filters strictly to SERVER_WEARABLE_SOURCES and returns cursor + disclaimer', async () => {
    const t = new Date('2026-12-25T10:00:00.000Z');
    prisma.dailyBiometric.findMany.mockResolvedValue([
      {
        id: 'db-1',
        dateKey: '2026-12-25',
        source: BiometricSource.GARMIN_WEBHOOK,
        steps: 8000,
        sleepMinutes: 420,
        restingHeartRateBpm: 55,
        hrvMs: 60,
        hrvType: 'RMSSD',
        weightKg: 75,
        activeCaloriesKcal: 400,
        updatedAt: t,
        deletedAt: null,
      },
    ]);

    const res = await service.pullSync('u1', { limit: 10 });
    const whereJson = JSON.stringify(prisma.dailyBiometric.findMany.mock.calls[0][0].where);
    expect(whereJson).toContain('GARMIN_WEBHOOK');
    expect(whereJson).not.toContain('HEALTH_CONNECT');
    expect(whereJson).not.toContain('APPLE_HEALTHKIT');
    expect(res.records).toHaveLength(1);
    expect(res.next_cursor).toBeNull();
    expect(res.activeCaloriesDisclaimer).toBe(WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT);
  });
});
