import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { TotpService } from './totp.service.js';
import { generateTotpCode } from './totp.util.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { CryptoService } from '../crypto/crypto.service.js';
import type { RedisService } from '../common/redis/redis.service.js';

async function expectInvalid2faCode(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    constructor: UnauthorizedException,
    response: expect.objectContaining({
      errorCode: 'INVALID_2FA_CODE',
    }),
  });
}

describe('TotpService', () => {
  let service: TotpService;
  let storedUser: Record<string, any>;
  let redisStore: Map<string, string>;

  beforeEach(() => {
    storedUser = {
      id: 'user-totp-1',
      email: 'totp@harukaizen.local',
      passwordHash: null,
      totpEnabled: false,
      totpSecretEncrypted: null,
      totpRecoveryCodesHash: null,
      totpEnabledAt: null,
    };
    redisStore = new Map();

    const mockPrisma = {
      user: {
        findUnique: vi.fn(async () => ({ ...storedUser })),
        update: vi.fn(async ({ data }: { data: Record<string, any> }) => {
          Object.assign(storedUser, data);
          return { ...storedUser };
        }),
      },
    };
    const mockCrypto = {
      encrypt: vi.fn((val: string) => `enc:${val}`),
      decrypt: vi.fn((val: string) => val.replace(/^enc:/, '')),
    };
    const mockRedis = {
      ensureReady: vi.fn(async () => true),
      get: vi.fn(async (k: string) => redisStore.get(k) ?? null),
      set: vi.fn(async (k: string, v: string) => {
        redisStore.set(k, v);
      }),
    };

    service = new TotpService(
      mockPrisma as unknown as PrismaService,
      mockCrypto as unknown as CryptoService,
      mockRedis as unknown as RedisService,
    );
  });

  it('completes setup -> enable -> anti-replay -> recovery single-use -> disable lifecycle', async () => {
    const setup = await service.beginSetup('user-totp-1', 'totp@harukaizen.local');
    expect(setup.secret).toBeTruthy();
    expect(setup.otpauthUrl).toContain('otpauth://totp/');
    expect(storedUser.totpEnabled).toBe(false);
    expect(storedUser.totpSecretEncrypted).toBe(`enc:${setup.secret}`);

    await expect(service.enable('user-totp-1', '000000')).rejects.toThrow(UnauthorizedException);

    const validCode = generateTotpCode(setup.secret);
    const enabled = await service.enable('user-totp-1', validCode);
    expect(enabled.enabled).toBe(true);
    expect(enabled.recoveryCodes).toHaveLength(8);

    // Whitespace-only and invalid codes return INVALID_2FA_CODE
    await expectInvalid2faCode(service.verifyCodeOrRecovery('user-totp-1', '   '));
    await expectInvalid2faCode(service.verifyCodeOrRecovery('user-totp-1', '000000'));

    // Anti-replay: same TOTP step cannot be reused
    await expectInvalid2faCode(service.verifyCodeOrRecovery('user-totp-1', validCode));

    // Recovery code works once, then fails on replay with INVALID_2FA_CODE
    const firstRecovery = enabled.recoveryCodes[0];
    expect(await service.verifyCodeOrRecovery('user-totp-1', firstRecovery)).toBe('recovery');
    expect((await service.getStatus('user-totp-1')).remainingRecoveryCodes).toBe(7);
    await expectInvalid2faCode(service.verifyCodeOrRecovery('user-totp-1', firstRecovery));

    // Disable with second recovery code
    const disabled = await service.disable('user-totp-1', enabled.recoveryCodes[1]);
    expect(disabled.enabled).toBe(false);
    expect(storedUser.totpEnabled).toBe(false);
    await expect(service.disable('user-totp-1', enabled.recoveryCodes[2])).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects TOTP replay even when Redis is absent using local TTL Map fallback', async () => {
    const localStored = {
      id: 'user-totp-2',
      email: 'offline-totp@harukaizen.local',
      passwordHash: null,
      totpEnabled: false,
      totpSecretEncrypted: null as string | null,
      totpRecoveryCodesHash: null as unknown,
      totpEnabledAt: null as Date | null,
    };
    const mockPrisma = {
      user: {
        findUnique: vi.fn(async () => ({ ...localStored })),
        update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          Object.assign(localStored, data);
          return { ...localStored };
        }),
      },
    };
    const mockCrypto = {
      encrypt: vi.fn((val: string) => `enc:${val}`),
      decrypt: vi.fn((val: string) => val.replace(/^enc:/, '')),
    };
    const offlineService = new TotpService(
      mockPrisma as unknown as PrismaService,
      mockCrypto as unknown as CryptoService,
      undefined,
    );

    const setup = await offlineService.beginSetup('user-totp-2', 'offline-totp@harukaizen.local');
    const code = generateTotpCode(setup.secret);
    await offlineService.enable('user-totp-2', code);
    await expectInvalid2faCode(offlineService.verifyCodeOrRecovery('user-totp-2', code));
  });
});
