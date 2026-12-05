import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthService } from './auth.service.js';
import { UnauthorizedException, ConflictException } from '@nestjs/common';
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
});
