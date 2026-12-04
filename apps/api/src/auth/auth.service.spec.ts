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

      expect(res).toEqual({ accessToken: 'mocked.jwt.token' });
      expect(mockJwtService.signAsync).toHaveBeenCalledWith(
        { sub: 'user-1', email: 'updated@harukaizen.dev', role: 'ADMIN' },
        expect.any(Object),
      );
    });
  });
});
