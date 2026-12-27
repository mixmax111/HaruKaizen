import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { RedisService } from '../common/redis/redis.service.js';
import {
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as bcrypt from 'bcrypt';

describe('AuthService (Unit & Security Spec)', () => {
  let authService: AuthService;

  const mockPrismaService = {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  };

  const mockJwtService = {
    sign: vi.fn().mockReturnValue('mocked.jwt.token'),
    signAsync: vi.fn().mockResolvedValue('mocked.jwt.token'),
  };

  const mockConfigService = {
    getOrThrow: vi.fn((key: string) => {
      if (key === 'JWT_SECRET') return 'test_jwt_secret_at_least_32_characters_long';
      if (key === 'JWT_REFRESH_SECRET') return 'test_refresh_secret_at_least_32_chars';
      return '';
    }),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    authService = new AuthService(
      mockPrismaService as any,
      mockJwtService as any,
      mockConfigService as any,
    );
  });

  describe('login', () => {
    it('dovrebbe generare accessToken e refreshToken per credenziali valide', async () => {
      const plainPassword = 'PasswordSicura123!';
      const hashedPassword = await bcrypt.hash(plainPassword, 10);

      mockPrismaService.user.findUnique.mockResolvedValue({
        id: 'user-uuid-1',
        email: 'atleta@harukaizen.dev',
        passwordHash: hashedPassword,
        role: 'USER',
        totpSecretEncrypted: 'enc-secret',
        totpRecoveryCodesHash: [{ hash: 'h', usedAt: null }],
        llmApiKey: 'sk-secret',
      });

      const tokens = await authService.login({
        email: 'atleta@harukaizen.dev',
        password: plainPassword,
      });

      expect(tokens).toEqual({
        accessToken: 'mocked.jwt.token',
        refreshToken: 'mocked.jwt.token',
        user: {
          id: 'user-uuid-1',
          email: 'atleta@harukaizen.dev',
          role: 'USER',
        },
      });
      expect(mockJwtService.signAsync).toHaveBeenCalledTimes(2);
    });

    it('dovrebbe sollevare UnauthorizedException per password errata', async () => {
      const hashedPassword = await bcrypt.hash('PasswordCorretta123!', 10);

      mockPrismaService.user.findUnique.mockResolvedValue({
        id: 'user-uuid-1',
        email: 'atleta@harukaizen.dev',
        passwordHash: hashedPassword,
        role: 'USER',
      });

      await expect(
        authService.login({
          email: 'atleta@harukaizen.dev',
          password: 'PasswordSbagliata999!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('dovrebbe sollevare UnauthorizedException se l’utente non esiste', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue(null);

      await expect(
        authService.login({
          email: 'inesistente@harukaizen.dev',
          password: 'Password123!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('register', () => {
    it('dovrebbe sollevare ConflictException se l’email è già registrata', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        id: 'user-uuid-existing',
        email: 'giausata@harukaizen.dev',
      });

      await expect(
        authService.register({
          email: 'giausata@harukaizen.dev',
          password: 'Password123!',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('dovrebbe normalizzare email (trim + lowercase) in register e login', async () => {
      mockPrismaService.user.findUnique.mockResolvedValueOnce(null);
      mockPrismaService.user.create.mockResolvedValueOnce({
        id: 'user-norm-1',
        email: 'utente@harukaizen.dev',
        role: 'USER',
      });

      await authService.register({
        email: '  Utente@HaruKaizen.DEV ',
        password: 'Password123!',
      });

      expect(mockPrismaService.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'utente@harukaizen.dev' },
      });
      expect(mockPrismaService.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'utente@harukaizen.dev',
          }),
        }),
      );
    });
  });

  describe('refreshTokens', () => {
    it('dovrebbe rifiutare con UnauthorizedException se utente mancante o eliminato', async () => {
      mockPrismaService.user.findUnique.mockResolvedValueOnce(null);
      await expect(
        authService.refreshTokens({ sub: 'missing', email: 'a@b.c', role: 'USER' }),
      ).rejects.toThrow(UnauthorizedException);

      mockPrismaService.user.findUnique.mockResolvedValueOnce({
        id: 'deleted-1',
        email: 'a@b.c',
        role: 'USER',
        deletedAt: new Date(),
      });
      await expect(
        authService.refreshTokens({ sub: 'deleted-1', email: 'a@b.c', role: 'USER' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('dovrebbe emettere token usando email e role correnti dal DB', async () => {
      mockPrismaService.user.findUnique.mockResolvedValueOnce({
        id: 'user-1',
        email: 'updated@harukaizen.dev',
        role: 'ADMIN',
        deletedAt: null,
      });

      const res = await authService.refreshTokens({
        sub: 'user-1',
        email: 'old@harukaizen.dev',
        role: 'USER',
      });

      expect(res).toEqual({
        accessToken: 'mocked.jwt.token',
        refreshToken: 'mocked.jwt.token',
      });
      expect(mockJwtService.signAsync).toHaveBeenCalledWith(
        { sub: 'user-1', email: 'updated@harukaizen.dev', role: 'ADMIN' },
        expect.any(Object),
      );
      expect(mockJwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: 'user-1',
          email: 'updated@harukaizen.dev',
          role: 'ADMIN',
          jti: expect.any(String),
        }),
        expect.any(Object),
      );
    });
  });

  describe('Redis Refresh Token Session Store & Revocation', () => {
    it('persists auth:rt:${jti} -> userId with 604800s TTL on login and register when Redis is connected', async () => {
      const mockRedis = {
        ensureReady: vi.fn().mockResolvedValue(true),
        isConnected: vi.fn().mockReturnValue(true),
        get: vi.fn(),
        set: vi.fn().mockResolvedValue(undefined),
        del: vi.fn().mockResolvedValue(undefined),
      };
      const serviceWithRedis = new AuthService(
        mockPrismaService as any,
        { ...mockJwtService, verifyAsync: vi.fn() } as any,
        mockConfigService as any,
        mockRedis as any,
      );

      mockPrismaService.user.findUnique.mockResolvedValueOnce(null);
      mockPrismaService.user.create.mockResolvedValueOnce({
        id: 'user-redis-1',
        email: 'redis@harukaizen.dev',
        role: 'USER',
      });

      await serviceWithRedis.register({
        email: 'redis@harukaizen.dev',
        password: 'Password123!',
      });

      expect(mockRedis.set).toHaveBeenCalledWith(
        expect.stringMatching(/^auth:rt:[0-9a-f-]{36}$/),
        'user-redis-1',
        604800,
      );
    });

    it('rotates refresh token once on valid jti and rejects revoked/reused jti with UnauthorizedException', async () => {
      const mockRedis = {
        ensureReady: vi.fn().mockResolvedValue(true),
        isConnected: vi.fn().mockReturnValue(true),
        get: vi.fn(),
        set: vi.fn().mockResolvedValue(undefined),
        del: vi.fn().mockResolvedValue(undefined),
      };
      const serviceWithRedis = new AuthService(
        mockPrismaService as any,
        { ...mockJwtService, verifyAsync: vi.fn() } as any,
        mockConfigService as any,
        mockRedis as any,
      );

      mockPrismaService.user.findUnique.mockResolvedValue({
        id: 'user-redis-2',
        email: 'u2@harukaizen.dev',
        role: 'USER',
        deletedAt: null,
      });

      mockRedis.get.mockResolvedValueOnce('user-redis-2');
      const rotated = await serviceWithRedis.refreshTokens({
        sub: 'user-redis-2',
        email: 'u2@harukaizen.dev',
        role: 'USER',
        jti: 'old-jti-123',
      });

      expect(rotated.accessToken).toBe('mocked.jwt.token');
      expect(rotated.refreshToken).toBe('mocked.jwt.token');
      expect(mockRedis.del).toHaveBeenCalledWith('auth:rt:old-jti-123');
      expect(mockRedis.set).toHaveBeenCalledWith(
        expect.stringMatching(/^auth:rt:[0-9a-f-]{36}$/),
        'user-redis-2',
        604800,
      );

      // Reusing old-jti-123 (now missing/null in Redis) must reject
      mockRedis.get.mockResolvedValueOnce(null);
      await expect(
        serviceWithRedis.refreshTokens({
          sub: 'user-redis-2',
          email: 'u2@harukaizen.dev',
          role: 'USER',
          jti: 'old-jti-123',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('deletes auth:rt:${jti} from Redis on logout when refresh token is valid', async () => {
      const mockRedis = {
        ensureReady: vi.fn().mockResolvedValue(true),
        isConnected: vi.fn().mockReturnValue(true),
        get: vi.fn(),
        set: vi.fn(),
        del: vi.fn().mockResolvedValue(undefined),
      };
      const mockJwtWithVerify = {
        ...mockJwtService,
        verifyAsync: vi.fn().mockResolvedValue({
          sub: 'user-redis-3',
          email: 'u3@harukaizen.dev',
          role: 'USER',
          jti: 'logout-jti-999',
        }),
      };
      const serviceWithRedis = new AuthService(
        mockPrismaService as any,
        mockJwtWithVerify as any,
        mockConfigService as any,
        mockRedis as any,
      );

      await serviceWithRedis.logout('valid.refresh.jwt');
      expect(mockJwtWithVerify.verifyAsync).toHaveBeenCalledWith('valid.refresh.jwt', {
        secret: 'test_refresh_secret_at_least_32_chars',
        ignoreExpiration: true,
      });
      expect(mockRedis.del).toHaveBeenCalledWith('auth:rt:logout-jti-999');

      // Invalid/forged token does not throw or delete
      mockJwtWithVerify.verifyAsync.mockRejectedValueOnce(new Error('invalid signature'));
      await expect(serviceWithRedis.logout('forged.jwt')).resolves.toBeUndefined();
      expect(mockRedis.del).toHaveBeenCalledTimes(1);
    });
  });

  describe('QR Pairing Protocol (create, exchange, revoke)', () => {
    it('creates pairing code with 180s TTL, sha256 Redis key, reverse index, and consumes atomically once', async () => {
      process.env.REDIS_URL = 'redis://127.0.0.1:6399';
      const redisService = new RedisService();
      const setSpy = vi.spyOn(redisService, 'set');
      const getDelSpy = vi.spyOn(redisService, 'getDel');

      const serviceWithRedis = new AuthService(
        mockPrismaService as any,
        mockJwtService as any,
        mockConfigService as any,
        redisService,
      );

      try {
        const created = await serviceWithRedis.createPairing({
          sub: 'user-pair-1',
          email: 'pair@harukaizen.dev',
          role: 'USER',
        });

        expect(created.pairingId).toMatch(/^[0-9a-f-]{36}$/);
        expect(created.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(created.ttlSeconds).toBe(180);
        expect(new Date(created.expiresAt).getTime()).toBeGreaterThan(Date.now() + 170_000);

        const expectedHash = createHash('sha256').update(created.code).digest('hex');
        expect(setSpy).toHaveBeenCalledWith(
          `auth:pair:${expectedHash}`,
          JSON.stringify({
            pairingId: created.pairingId,
            userId: 'user-pair-1',
            email: 'pair@harukaizen.dev',
            role: 'USER',
          }),
          180,
        );
        expect(setSpy).toHaveBeenCalledWith(
          `auth:pair:id:${created.pairingId}`,
          JSON.stringify({
            userId: 'user-pair-1',
            codeHash: expectedHash,
          }),
          180,
        );

        mockPrismaService.user.findUnique.mockResolvedValueOnce({
          id: 'user-pair-1',
          email: 'pair@harukaizen.dev',
          role: 'USER',
          heightCm: 178,
          birthDate: new Date('1994-03-10'),
          sex: 'M',
          lifestyleMultiplier: 1.55,
          deletedAt: null,
        });

        const exchanged = await serviceWithRedis.exchangePairing(created.code);
        expect(getDelSpy).toHaveBeenCalledWith(`auth:pair:${expectedHash}`);
        expect(exchanged.accessToken).toBe('mocked.jwt.token');
        expect(exchanged.refreshToken).toBe('mocked.jwt.token');
        expect(exchanged.user).toEqual({
          id: 'user-pair-1',
          email: 'pair@harukaizen.dev',
          role: 'USER',
          heightCm: 178,
          birthDate: new Date('1994-03-10'),
          sex: 'M',
          lifestyleMultiplier: 1.55,
        });

        // Reverse index deleted and code cannot be reused
        expect(await redisService.get(`auth:pair:id:${created.pairingId}`)).toBeNull();
        await expect(serviceWithRedis.exchangePairing(created.code)).rejects.toThrow(
          UnauthorizedException,
        );
      } finally {
        await redisService.onModuleDestroy();
        delete process.env.REDIS_URL;
      }
    });

    it('rejects pairing exchange when user is deleted or missing', async () => {
      process.env.REDIS_URL = 'redis://127.0.0.1:6399';
      const redisService = new RedisService();
      const serviceWithRedis = new AuthService(
        mockPrismaService as any,
        mockJwtService as any,
        mockConfigService as any,
        redisService,
      );

      try {
        const created = await serviceWithRedis.createPairing({
          sub: 'deleted-user',
          email: 'gone@harukaizen.dev',
          role: 'USER',
        });

        mockPrismaService.user.findUnique.mockResolvedValueOnce({
          id: 'deleted-user',
          email: 'gone@harukaizen.dev',
          role: 'USER',
          deletedAt: new Date(),
        });

        await expect(serviceWithRedis.exchangePairing(created.code)).rejects.toThrow(
          UnauthorizedException,
        );
      } finally {
        await redisService.onModuleDestroy();
        delete process.env.REDIS_URL;
      }
    });

    it('revokes own pairing, rejects foreign user revocation with ForbiddenException, and returns { revoked: false } when expired', async () => {
      process.env.REDIS_URL = 'redis://127.0.0.1:6399';
      const redisService = new RedisService();
      const serviceWithRedis = new AuthService(
        mockPrismaService as any,
        mockJwtService as any,
        mockConfigService as any,
        redisService,
      );

      try {
        const created = await serviceWithRedis.createPairing({
          sub: 'owner-1',
          email: 'owner@harukaizen.dev',
          role: 'USER',
        });

        await expect(
          serviceWithRedis.revokePairing('attacker-2', created.pairingId),
        ).rejects.toThrow(ForbiddenException);

        const revoked = await serviceWithRedis.revokePairing('owner-1', created.pairingId);
        expect(revoked).toEqual({ revoked: true });

        // Exchanging revoked code must fail
        await expect(serviceWithRedis.exchangePairing(created.code)).rejects.toThrow(
          UnauthorizedException,
        );

        // Idempotent revoke on expired/already-revoked ID returns { revoked: false }
        expect(await serviceWithRedis.revokePairing('owner-1', created.pairingId)).toEqual({
          revoked: false,
        });
      } finally {
        await redisService.onModuleDestroy();
        delete process.env.REDIS_URL;
      }
    });

    it('throws ServiceUnavailableException when RedisService is not available', async () => {
      await expect(
        authService.createPairing({ sub: 'u1', email: 'u1@test.local', role: 'USER' }),
      ).rejects.toThrow(ServiceUnavailableException);
      await expect(authService.exchangePairing('some-code')).rejects.toThrow(
        ServiceUnavailableException,
      );
      await expect(
        authService.revokePairing('u1', '00000000-0000-0000-0000-000000000000'),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('AuthController exchangePairing sets refresh_token cookie and returns { accessToken, refreshToken, user }', async () => {
      const mockAuthSvc = {
        exchangePairing: vi.fn().mockResolvedValueOnce({
          accessToken: 'acc-1',
          refreshToken: 'ref-1',
          user: { id: 'u1', email: 'u1@harukaizen.dev', role: 'USER' },
        }),
      };
      const controller = new AuthController(mockAuthSvc as any, {} as any, {} as any);
      const res = { cookie: vi.fn() } as any;

      const response = await controller.exchangePairing({ code: 'pair-code-1' }, res);
      expect(res.cookie).toHaveBeenCalledWith(
        'refresh_token',
        'ref-1',
        expect.objectContaining({
          httpOnly: true,
          path: '/api/v1/auth',
        }),
      );
      expect(response).toEqual({
        accessToken: 'acc-1',
        refreshToken: 'ref-1',
        user: { id: 'u1', email: 'u1@harukaizen.dev', role: 'USER' },
      });
    });
  });

  describe('2FA challenge single-use jti replay protection', () => {
    async function expectExpired2faToken(promise: Promise<unknown>): Promise<void> {
      await expect(promise).rejects.toMatchObject({
        constructor: UnauthorizedException,
        response: expect.objectContaining({
          errorCode: 'EXPIRED_2FA_TOKEN',
        }),
      });
    }

    it('returns sanitized user on inline 2FA login without leaking sensitive fields', async () => {
      const plainPassword = 'PasswordSicura123!';
      const hashedPassword = await bcrypt.hash(plainPassword, 10);
      const mockTotp = {
        verifyCodeOrRecovery: vi.fn().mockResolvedValue('totp'),
      };
      const svc = new AuthService(
        mockPrismaService as any,
        mockJwtService as any,
        mockConfigService as any,
        undefined,
        mockTotp as any,
      );

      mockPrismaService.user.findUnique.mockResolvedValueOnce({
        id: 'user-inline-1',
        email: 'inline@harukaizen.dev',
        passwordHash: hashedPassword,
        role: 'USER',
        totpEnabled: true,
        totpSecretEncrypted: 'enc-secret',
        totpRecoveryCodesHash: [{ hash: 'h', usedAt: null }],
        llmApiKey: 'sk-secret',
        deletedAt: null,
      });

      const result = await svc.login({
        email: 'inline@harukaizen.dev',
        password: plainPassword,
        totpCode: '123456',
      });

      expect(mockTotp.verifyCodeOrRecovery).toHaveBeenCalledWith('user-inline-1', '123456');
      expect(result).toEqual({
        accessToken: 'mocked.jwt.token',
        refreshToken: 'mocked.jwt.token',
        user: {
          id: 'user-inline-1',
          email: 'inline@harukaizen.dev',
          role: 'USER',
        },
      });
    });

    it('stores jti in Redis and consumes it once after valid code verification, preserving INVALID_2FA_CODE and returning EXPIRED_2FA_TOKEN on replay', async () => {
      const plainPassword = 'PasswordSicura123!';
      const hashedPassword = await bcrypt.hash(plainPassword, 10);
      const mockTotp = {
        verifyCodeOrRecovery: vi.fn().mockResolvedValue('totp'),
      };
      const store = new Map<string, string>();
      const mockRedis = {
        ensureReady: vi.fn().mockResolvedValue(true),
        isConnected: vi.fn().mockReturnValue(true),
        get: vi.fn(async (k: string) => store.get(k) ?? null),
        set: vi.fn(async (k: string, v: string) => {
          store.set(k, v);
        }),
        del: vi.fn(async (k: string) => {
          store.delete(k);
        }),
        getDel: vi.fn(async (k: string) => {
          const val = store.get(k) ?? null;
          store.delete(k);
          return val;
        }),
      };
      const mockJwt = {
        signAsync: vi.fn(async (payload: Record<string, unknown>) => JSON.stringify(payload)),
        verifyAsync: vi.fn(async (token: string) => JSON.parse(token) as Record<string, unknown>),
      };
      const svc = new AuthService(
        mockPrismaService as any,
        mockJwt as any,
        mockConfigService as any,
        mockRedis as any,
        mockTotp as any,
      );

      mockPrismaService.user.findUnique.mockResolvedValue({
        id: 'user-2fa-1',
        email: '2fa@harukaizen.dev',
        passwordHash: hashedPassword,
        role: 'USER',
        totpEnabled: true,
        totpSecretEncrypted: 'enc-secret',
        totpRecoveryCodesHash: [{ hash: 'h', usedAt: null }],
        llmApiKey: 'sk-secret',
        deletedAt: null,
      });

      const challenge = await svc.login({
        email: '2fa@harukaizen.dev',
        password: plainPassword,
      });
      expect(challenge).toHaveProperty('requiresTwoFactor', true);
      const token = (challenge as { twoFactorToken: string }).twoFactorToken;
      const decoded = JSON.parse(token) as { jti: string };
      expect(decoded.jti).toMatch(/^[0-9a-f-]{36}$/);

      // Invalid code preserves INVALID_2FA_CODE and does not burn challenge jti
      mockTotp.verifyCodeOrRecovery.mockRejectedValueOnce(
        new UnauthorizedException({ message: 'invalid', errorCode: 'INVALID_2FA_CODE' }),
      );
      await expect(svc.completeTwoFactorLogin(token, '000000')).rejects.toMatchObject({
        constructor: UnauthorizedException,
        response: expect.objectContaining({
          errorCode: 'INVALID_2FA_CODE',
        }),
      });
      expect(store.get(`auth:2fa:challenge:${decoded.jti}`)).toBe('user-2fa-1');

      // Valid completion consumes jti via getDel and returns sanitized user
      const result = await svc.completeTwoFactorLogin(token, '123456');
      expect(result.accessToken).toBeTruthy();
      expect(result.refreshToken).toBeTruthy();
      expect(result.user).toEqual({
        id: 'user-2fa-1',
        email: '2fa@harukaizen.dev',
        role: 'USER',
      });
      expect(Object.keys(result.user).sort()).toEqual(['email', 'id', 'role']);
      expect(mockRedis.getDel).toHaveBeenCalledWith(`auth:2fa:challenge:${decoded.jti}`);

      // Second attempt reusing same twoFactorToken must fail with EXPIRED_2FA_TOKEN
      await expectExpired2faToken(svc.completeTwoFactorLogin(token, '654321'));
    });

    it('throws EXPIRED_2FA_TOKEN across all Redis failure branches including getDel race', async () => {
      const mockTotp = {
        verifyCodeOrRecovery: vi.fn().mockResolvedValue('totp'),
      };
      const store = new Map<string, string>();
      const mockRedis = {
        ensureReady: vi.fn().mockResolvedValue(true),
        isConnected: vi.fn().mockReturnValue(true),
        get: vi.fn(async (k: string) => store.get(k) ?? null),
        set: vi.fn(async (k: string, v: string) => {
          store.set(k, v);
        }),
        del: vi.fn(async (k: string) => {
          store.delete(k);
        }),
        getDel: vi.fn(async (k: string) => {
          const val = store.get(k) ?? null;
          store.delete(k);
          return val;
        }),
      };
      const mockJwt = {
        signAsync: vi.fn(async (payload: Record<string, unknown>) => JSON.stringify(payload)),
        verifyAsync: vi.fn(async (token: string) => JSON.parse(token) as Record<string, unknown>),
      };
      const svc = new AuthService(
        mockPrismaService as any,
        mockJwt as any,
        mockConfigService as any,
        mockRedis as any,
        mockTotp as any,
      );

      // (a) JWT verify failure / expired
      mockJwt.verifyAsync.mockRejectedValueOnce(new Error('jwt expired'));
      await expectExpired2faToken(svc.completeTwoFactorLogin('expired-token', '123456'));

      // (b) Wrong purpose, missing sub, missing jti
      const wrongPurpose = JSON.stringify({ sub: 'u1', jti: 'j1', purpose: 'other' });
      const missingSub = JSON.stringify({ jti: 'j1', purpose: '2fa_challenge' });
      const missingJti = JSON.stringify({ sub: 'u1', purpose: '2fa_challenge' });
      await expectExpired2faToken(svc.completeTwoFactorLogin(wrongPurpose, '123456'));
      await expectExpired2faToken(svc.completeTwoFactorLogin(missingSub, '123456'));
      await expectExpired2faToken(svc.completeTwoFactorLogin(missingJti, '123456'));

      // (c) Redis missing or mismatched jti before verify
      const validPayload = JSON.stringify({
        sub: 'u1',
        email: 'u1@harukaizen.dev',
        role: 'USER',
        jti: 'j-redis-1',
        purpose: '2fa_challenge',
      });
      await expectExpired2faToken(svc.completeTwoFactorLogin(validPayload, '123456'));
      store.set('auth:2fa:challenge:j-redis-1', 'other-user');
      await expectExpired2faToken(svc.completeTwoFactorLogin(validPayload, '123456'));

      // (d) User missing, deleted, or totpEnabled false
      store.set('auth:2fa:challenge:j-redis-1', 'u1');
      mockPrismaService.user.findUnique.mockResolvedValueOnce(null);
      await expectExpired2faToken(svc.completeTwoFactorLogin(validPayload, '123456'));

      mockPrismaService.user.findUnique.mockResolvedValueOnce({
        id: 'u1',
        email: 'u1@harukaizen.dev',
        role: 'USER',
        totpEnabled: true,
        deletedAt: new Date(),
      });
      await expectExpired2faToken(svc.completeTwoFactorLogin(validPayload, '123456'));

      mockPrismaService.user.findUnique.mockResolvedValueOnce({
        id: 'u1',
        email: 'u1@harukaizen.dev',
        role: 'USER',
        totpEnabled: false,
        deletedAt: null,
      });
      await expectExpired2faToken(svc.completeTwoFactorLogin(validPayload, '123456'));

      // (e) Redis getDel race returning null after verify
      mockPrismaService.user.findUnique.mockResolvedValueOnce({
        id: 'u1',
        email: 'u1@harukaizen.dev',
        role: 'USER',
        totpEnabled: true,
        deletedAt: null,
      });
      mockTotp.verifyCodeOrRecovery.mockImplementationOnce(async () => {
        store.delete('auth:2fa:challenge:j-redis-1');
        return 'totp';
      });
      await expectExpired2faToken(svc.completeTwoFactorLogin(validPayload, '123456'));
    });

    it('supports local Map fallback when Redis is absent and throws EXPIRED_2FA_TOKEN on missing, expired, or raced jti', async () => {
      const plainPassword = 'PasswordSicura123!';
      const hashedPassword = await bcrypt.hash(plainPassword, 10);
      const mockTotp = {
        verifyCodeOrRecovery: vi.fn().mockResolvedValue('totp'),
      };
      const mockJwt = {
        signAsync: vi.fn(async (payload: Record<string, unknown>) => JSON.stringify(payload)),
        verifyAsync: vi.fn(async (token: string) => JSON.parse(token) as Record<string, unknown>),
      };
      const svc = new AuthService(
        mockPrismaService as any,
        mockJwt as any,
        mockConfigService as any,
        undefined,
        mockTotp as any,
      );

      mockPrismaService.user.findUnique.mockResolvedValue({
        id: 'user-local-2fa',
        email: 'local2fa@harukaizen.dev',
        passwordHash: hashedPassword,
        role: 'USER',
        totpEnabled: true,
        deletedAt: null,
      });

      const challenge = await svc.login({
        email: 'local2fa@harukaizen.dev',
        password: plainPassword,
      });
      const token = (challenge as { twoFactorToken: string }).twoFactorToken;

      // Missing jti fails with EXPIRED_2FA_TOKEN
      const unknownToken = JSON.stringify({
        sub: 'user-local-2fa',
        email: 'local2fa@harukaizen.dev',
        role: 'USER',
        jti: '00000000-0000-0000-0000-000000000000',
        purpose: '2fa_challenge',
      });
      await expectExpired2faToken(svc.completeTwoFactorLogin(unknownToken, '123456'));

      // First valid completion succeeds with sanitized user
      const ok = await svc.completeTwoFactorLogin(token, '123456');
      expect(ok.user).toEqual({
        id: 'user-local-2fa',
        email: 'local2fa@harukaizen.dev',
        role: 'USER',
      });

      // Replay fails with EXPIRED_2FA_TOKEN
      await expectExpired2faToken(svc.completeTwoFactorLogin(token, '123456'));

      // Expired local Map entry fails with EXPIRED_2FA_TOKEN
      const challenge2 = await svc.login({
        email: 'local2fa@harukaizen.dev',
        password: plainPassword,
      });
      const token2 = (challenge2 as { twoFactorToken: string }).twoFactorToken;
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 301_000);
      try {
        await expectExpired2faToken(svc.completeTwoFactorLogin(token2, '123456'));
      } finally {
        nowSpy.mockRestore();
      }
      // Race during verify (entry removed/expired before consumption) fails with EXPIRED_2FA_TOKEN
      const challenge3 = await svc.login({
        email: 'local2fa@harukaizen.dev',
        password: plainPassword,
      });
      const token3 = (challenge3 as { twoFactorToken: string }).twoFactorToken;
      let raceSpy: ReturnType<typeof vi.spyOn> | undefined;
      mockTotp.verifyCodeOrRecovery.mockImplementationOnce(async () => {
        raceSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 301_000);
        return 'totp';
      });
      try {
        await expectExpired2faToken(svc.completeTwoFactorLogin(token3, '123456'));
      } finally {
        raceSpy?.mockRestore();
      }
    });
  });

  describe('AuthController login & login/2fa user pass-through', () => {
    it('forwards sanitized user and sets refresh_token cookie on login and verifyTwoFactorLogin', async () => {
      const mockAuthSvc = {
        login: vi.fn(),
        completeTwoFactorLogin: vi.fn(),
      };
      const controller = new AuthController(mockAuthSvc as any, {} as any, {} as any);
      const res = { cookie: vi.fn() } as any;
      const prevNodeEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'test';

      try {
        mockAuthSvc.login.mockResolvedValueOnce({
          accessToken: 'acc-login',
          refreshToken: 'ref-login',
          user: { id: 'u1', email: 'u1@harukaizen.dev', role: 'USER' },
        });
        const loginOut = await controller.login(
          { email: 'u1@harukaizen.dev', password: 'Password123!' },
          res,
        );
        expect(loginOut).toEqual({
          accessToken: 'acc-login',
          refreshToken: 'ref-login',
          user: { id: 'u1', email: 'u1@harukaizen.dev', role: 'USER' },
        });
        expect(res.cookie).toHaveBeenCalledWith(
          'refresh_token',
          'ref-login',
          expect.objectContaining({ httpOnly: true, path: '/api/v1/auth' }),
        );

        res.cookie.mockClear();
        mockAuthSvc.login.mockResolvedValueOnce({
          requiresTwoFactor: true,
          twoFactorToken: 'challenge-jwt',
        });
        const challengeOut = await controller.login(
          { email: 'u1@harukaizen.dev', password: 'Password123!' },
          res,
        );
        expect(challengeOut).toEqual({
          requiresTwoFactor: true,
          twoFactorToken: 'challenge-jwt',
        });
        expect(res.cookie).not.toHaveBeenCalled();

        mockAuthSvc.completeTwoFactorLogin.mockResolvedValueOnce({
          accessToken: 'acc-2fa',
          refreshToken: 'ref-2fa',
          user: { id: 'u1', email: 'u1@harukaizen.dev', role: 'USER' },
        });
        const verifyOut = await controller.verifyTwoFactorLogin(
          { twoFactorToken: 'challenge-jwt', code: '123456' },
          res,
        );
        expect(verifyOut).toEqual({
          accessToken: 'acc-2fa',
          refreshToken: 'ref-2fa',
          user: { id: 'u1', email: 'u1@harukaizen.dev', role: 'USER' },
        });
        expect(res.cookie).toHaveBeenCalledWith(
          'refresh_token',
          'ref-2fa',
          expect.objectContaining({ httpOnly: true, path: '/api/v1/auth' }),
        );
      } finally {
        process.env.NODE_ENV = prevNodeEnv;
      }
    });
  });

  describe('JwtStrategy purpose claim guard', () => {
    it('rejects any JWT carrying a non-undefined purpose claim and accepts standard access tokens', () => {
      const strategy = new JwtStrategy(mockConfigService as any);
      const validPayload = { sub: 'u1', email: 'u1@harukaizen.dev', role: 'USER' };
      expect(strategy.validate(validPayload)).toEqual(validPayload);

      expect(() =>
        strategy.validate({ ...validPayload, purpose: '2fa_challenge' }),
      ).toThrow(UnauthorizedException);
      expect(() =>
        strategy.validate({ ...validPayload, purpose: '' }),
      ).toThrow(UnauthorizedException);
      expect(() =>
        strategy.validate({ ...validPayload, purpose: null }),
      ).toThrow(UnauthorizedException);
    });
  });
});
