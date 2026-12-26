import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';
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
      });

      const tokens = await authService.login({
        email: 'atleta@harukaizen.dev',
        password: plainPassword,
      });

      expect(tokens).toHaveProperty('accessToken', 'mocked.jwt.token');
      expect(tokens).toHaveProperty('refreshToken', 'mocked.jwt.token');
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
    it('stores jti in Redis/local fallback and consumes it once after valid code verification', async () => {
      const plainPassword = 'PasswordSicura123!';
      const hashedPassword = await bcrypt.hash(plainPassword, 10);
      const mockTotp = {
        verifyCodeOrRecovery: vi.fn().mockResolvedValue(true),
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
        signAsync: vi.fn(async (payload: any) => JSON.stringify(payload)),
        verifyAsync: vi.fn(async (token: string) => JSON.parse(token)),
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
        deletedAt: null,
      });

      const challenge = await svc.login({
        email: '2fa@harukaizen.dev',
        password: plainPassword,
      });
      expect(challenge).toHaveProperty('requiresTwoFactor', true);
      const token = (challenge as { twoFactorToken: string }).twoFactorToken;
      const decoded = JSON.parse(token);
      expect(decoded.jti).toMatch(/^[0-9a-f-]{36}$/);

      // Invalid code does not burn challenge jti
      mockTotp.verifyCodeOrRecovery.mockRejectedValueOnce(new UnauthorizedException('invalid'));
      await expect(svc.completeTwoFactorLogin(token, '000000')).rejects.toThrow(
        UnauthorizedException,
      );

      // Valid completion consumes jti via getDel
      const tokens = await svc.completeTwoFactorLogin(token, '123456');
      expect(tokens.accessToken).toBeTruthy();
      expect(mockRedis.getDel).toHaveBeenCalledWith(`auth:2fa:challenge:${decoded.jti}`);

      // Second attempt reusing same twoFactorToken must fail
      await expect(svc.completeTwoFactorLogin(token, '654321')).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });
});
