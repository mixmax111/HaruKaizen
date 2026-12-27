import {
  Injectable,
  Optional,
  ConflictException,
  UnauthorizedException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../common/redis/redis.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { JwtPayload } from './strategies/jwt.strategy.js';
import { TotpService } from './totp.service.js';

const BCRYPT_ROUNDS = 12;
const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL = '7d';
const TWO_FACTOR_CHALLENGE_TTL = '5m';
const TWO_FACTOR_CHALLENGE_TTL_SECONDS = 300;
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 604800
export const PAIRING_TTL_SECONDS = 180;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface SanitizedAuthUser {
  id: string;
  email: string;
  role: string;
}

export interface AuthenticatedLoginResult extends AuthTokens {
  user: SanitizedAuthUser;
}

export interface TwoFactorChallengeResult {
  requiresTwoFactor: true;
  twoFactorToken: string;
}

export type LoginResult = AuthenticatedLoginResult | TwoFactorChallengeResult;

export interface CreatePairingResult {
  pairingId: string;
  code: string;
  expiresAt: string;
  ttlSeconds: number;
}

export interface PairingUserProfile {
  id: string;
  email: string;
  role: string;
  heightCm?: number | null;
  birthDate?: Date | null;
  sex?: string | null;
  lifestyleMultiplier?: number;
}

export interface PairingExchangeResult extends AuthTokens {
  user: PairingUserProfile;
}

@Injectable()
export class AuthService {
  private readonly localTwoFactorChallenges = new Map<string, { userId: string; expiresAt: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly totpService?: TotpService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthTokens> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      throw new ConflictException('Email già in uso.');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    const user = await this.prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        authProvider: 'local',
        userSettings: { create: {} },
      },
    });

    return this.generateTokens({ sub: user.id, email: user.email, role: user.role });
  }

  async login(dto: LoginDto): Promise<LoginResult> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Credenziali non valide.');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException('Credenziali non valide.');
    }

    if (user.totpEnabled) {
      const providedCode = dto.totpCode?.trim() || dto.recoveryCode?.trim();
      if (providedCode && this.totpService) {
        await this.totpService.verifyCodeOrRecovery(user.id, providedCode);
        const tokens = await this.generateTokens({ sub: user.id, email: user.email, role: user.role });
        return { ...tokens, user: this.sanitizeAuthUser(user) };
      }

      const challengeJti = randomUUID();
      if (this.redis) {
        await this.redis.set(
          `auth:2fa:challenge:${challengeJti}`,
          user.id,
          TWO_FACTOR_CHALLENGE_TTL_SECONDS,
        );
      } else {
        const nowMs = Date.now();
        for (const [k, v] of this.localTwoFactorChallenges.entries()) {
          if (nowMs >= v.expiresAt) this.localTwoFactorChallenges.delete(k);
        }
        this.localTwoFactorChallenges.set(challengeJti, {
          userId: user.id,
          expiresAt: nowMs + TWO_FACTOR_CHALLENGE_TTL_SECONDS * 1000,
        });
      }

      const twoFactorToken = await this.jwt.signAsync(
        {
          sub: user.id,
          email: user.email,
          role: user.role,
          purpose: '2fa_challenge',
          jti: challengeJti,
        },
        {
          secret: this.config.getOrThrow('JWT_SECRET'),
          expiresIn: TWO_FACTOR_CHALLENGE_TTL,
        },
      );
      return {
        requiresTwoFactor: true,
        twoFactorToken,
      };
    }

    const tokens = await this.generateTokens({ sub: user.id, email: user.email, role: user.role });
    return { ...tokens, user: this.sanitizeAuthUser(user) };
  }

  async completeTwoFactorLogin(
    twoFactorToken: string,
    code: string,
  ): Promise<AuthenticatedLoginResult> {
    if (!this.totpService) {
      throw new ServiceUnavailableException('Servizio 2FA non disponibile.');
    }

    let payload: JwtPayload & { purpose?: string };
    try {
      payload = await this.jwt.verifyAsync<JwtPayload & { purpose?: string }>(twoFactorToken, {
        secret: this.config.getOrThrow('JWT_SECRET'),
      });
    } catch {
      throw new UnauthorizedException({
        message: 'Sessione 2FA scaduta o non valida. Ripeti il login.',
        errorCode: 'EXPIRED_2FA_TOKEN',
      });
    }

    if (payload.purpose !== '2fa_challenge' || !payload.sub || !payload.jti) {
      throw new UnauthorizedException({
        message: 'Token di sfida 2FA non valido.',
        errorCode: 'EXPIRED_2FA_TOKEN',
      });
    }

    const challengeKey = `auth:2fa:challenge:${payload.jti}`;
    if (this.redis) {
      const storedUserId = await this.redis.get(challengeKey);
      if (!storedUserId || storedUserId !== payload.sub) {
        throw new UnauthorizedException({
          message: 'Sessione 2FA già utilizzata o scaduta. Ripeti il login.',
          errorCode: 'EXPIRED_2FA_TOKEN',
        });
      }
    } else {
      const entry = this.localTwoFactorChallenges.get(payload.jti);
      if (!entry || entry.userId !== payload.sub || Date.now() >= entry.expiresAt) {
        this.localTwoFactorChallenges.delete(payload.jti);
        throw new UnauthorizedException({
          message: 'Sessione 2FA già utilizzata o scaduta. Ripeti il login.',
          errorCode: 'EXPIRED_2FA_TOKEN',
        });
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user || user.deletedAt || !user.totpEnabled) {
      throw new UnauthorizedException({
        message: 'Utente non trovato o 2FA non attiva.',
        errorCode: 'EXPIRED_2FA_TOKEN',
      });
    }

    await this.totpService.verifyCodeOrRecovery(user.id, code);

    // Consumo atomico monouso del jti dopo verifica valida
    if (this.redis) {
      const consumed = await this.redis.getDel(challengeKey);
      if (!consumed || consumed !== payload.sub) {
        throw new UnauthorizedException({
          message: 'Sessione 2FA già utilizzata. Ripeti il login.',
          errorCode: 'EXPIRED_2FA_TOKEN',
        });
      }
    } else {
      const entry = this.localTwoFactorChallenges.get(payload.jti);
      this.localTwoFactorChallenges.delete(payload.jti);
      if (!entry || entry.userId !== payload.sub || Date.now() >= entry.expiresAt) {
        throw new UnauthorizedException({
          message: 'Sessione 2FA già utilizzata. Ripeti il login.',
          errorCode: 'EXPIRED_2FA_TOKEN',
        });
      }
    }

    const tokens = await this.generateTokens({ sub: user.id, email: user.email, role: user.role });
    return { ...tokens, user: this.sanitizeAuthUser(user) };
  }

  async refreshTokens(payload: JwtPayload): Promise<AuthTokens> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });

    if (!user || user.deletedAt) {
      throw new UnauthorizedException('Utente non trovato o disabilitato.');
    }

    const redisReady = await this.isRedisConnected();
    if (redisReady && payload.jti) {
      const rtKey = `auth:rt:${payload.jti}`;
      const storedUserId = await this.redis!.get(rtKey);
      if (storedUserId !== user.id) {
        throw new UnauthorizedException('Refresh token revocato o non valido.');
      }
      await this.redis!.del(rtKey);
    }

    return this.generateTokens({ sub: user.id, email: user.email, role: user.role });
  }

  async logout(refreshToken?: string): Promise<void> {
    if (!refreshToken) {
      return;
    }

    let jti: string | undefined;
    try {
      const verified = await this.jwt.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.config.getOrThrow('JWT_REFRESH_SECRET'),
        ignoreExpiration: true,
      });
      jti = verified?.jti;
    } catch {
      return;
    }

    if (jti && (await this.isRedisConnected())) {
      await this.redis!.del(`auth:rt:${jti}`);
    }
  }

  async createPairing(user: JwtPayload): Promise<CreatePairingResult> {
    if (!this.redis) {
      throw new ServiceUnavailableException('Servizio di pairing non disponibile.');
    }

    const code = randomBytes(32).toString('base64url');
    const pairingId = randomUUID();
    const codeHash = this.hashPairingCode(code);
    const expiresAt = new Date(Date.now() + PAIRING_TTL_SECONDS * 1000).toISOString();

    await Promise.all([
      this.redis.set(
        `auth:pair:${codeHash}`,
        JSON.stringify({
          pairingId,
          userId: user.sub,
          email: user.email,
          role: user.role,
        }),
        PAIRING_TTL_SECONDS,
      ),
      this.redis.set(
        `auth:pair:id:${pairingId}`,
        JSON.stringify({
          userId: user.sub,
          codeHash,
        }),
        PAIRING_TTL_SECONDS,
      ),
    ]);

    return {
      pairingId,
      code,
      expiresAt,
      ttlSeconds: PAIRING_TTL_SECONDS,
    };
  }

  async exchangePairing(code: string): Promise<PairingExchangeResult> {
    if (!this.redis) {
      throw new ServiceUnavailableException('Servizio di pairing non disponibile.');
    }

    const trimmedCode = typeof code === 'string' ? code.trim() : '';
    if (!trimmedCode) {
      throw new UnauthorizedException('Codice di pairing non valido o scaduto.');
    }

    const codeHash = this.hashPairingCode(trimmedCode);
    const rawPayload = await this.redis.getDel(`auth:pair:${codeHash}`);

    if (!rawPayload) {
      throw new UnauthorizedException('Codice di pairing non valido, scaduto o già utilizzato.');
    }

    let payload: { pairingId?: string; userId?: string; email?: string; role?: string };
    try {
      payload = JSON.parse(rawPayload);
    } catch {
      throw new UnauthorizedException('Payload di pairing non valido.');
    }

    if (!payload?.pairingId || !payload?.userId) {
      throw new UnauthorizedException('Dati di pairing incompleti.');
    }

    await this.redis.del(`auth:pair:id:${payload.pairingId}`);

    const user = await this.prisma.user.findUnique({
      where: { id: payload.userId },
    });

    if (!user || user.deletedAt) {
      throw new UnauthorizedException('Utente non trovato o disabilitato.');
    }

    const tokens = await this.generateTokens({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        ...(user.heightCm !== undefined && { heightCm: user.heightCm }),
        ...(user.birthDate !== undefined && { birthDate: user.birthDate }),
        ...(user.sex !== undefined && { sex: user.sex }),
        ...(user.lifestyleMultiplier !== undefined && {
          lifestyleMultiplier: user.lifestyleMultiplier,
        }),
      },
    };
  }

  async revokePairing(userId: string, pairingId: string): Promise<{ revoked: boolean }> {
    if (!this.redis) {
      throw new ServiceUnavailableException('Servizio di pairing non disponibile.');
    }

    const indexKey = `auth:pair:id:${pairingId}`;
    const rawIndex = await this.redis.get(indexKey);
    if (!rawIndex) {
      return { revoked: false };
    }

    let record: { userId?: string; codeHash?: string };
    try {
      record = JSON.parse(rawIndex);
    } catch {
      await this.redis.del(indexKey);
      return { revoked: false };
    }

    if (record.userId !== userId) {
      throw new ForbiddenException('Non puoi revocare una sessione di pairing di un altro utente.');
    }

    const deletions: Promise<void>[] = [this.redis.del(indexKey)];
    if (record.codeHash) {
      deletions.push(this.redis.del(`auth:pair:${record.codeHash}`));
    }
    await Promise.all(deletions);

    return { revoked: true };
  }

  private sanitizeAuthUser(user: { id: string; email: string; role: string }): SanitizedAuthUser {
    return {
      id: user.id,
      email: user.email,
      role: user.role,
    };
  }

  private hashPairingCode(code: string): string {
    return createHash('sha256').update(code).digest('hex');
  }

  private async isRedisConnected(): Promise<boolean> {
    if (!this.redis) {
      return false;
    }
    if (typeof this.redis.ensureReady === 'function') {
      return this.redis.ensureReady();
    }
    if (typeof this.redis.isConnected === 'function') {
      return this.redis.isConnected();
    }
    return true;
  }

  private async generateTokens(payload: Omit<JwtPayload, 'jti'>): Promise<AuthTokens> {
    const jti = randomUUID();
    const accessPayload: JwtPayload = {
      sub: payload.sub,
      email: payload.email,
      role: payload.role,
    };
    const refreshPayload: JwtPayload = {
      sub: payload.sub,
      email: payload.email,
      role: payload.role,
      jti,
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(accessPayload, {
        secret: this.config.getOrThrow('JWT_SECRET'),
        expiresIn: ACCESS_TOKEN_TTL,
      }),
      this.jwt.signAsync(refreshPayload, {
        secret: this.config.getOrThrow('JWT_REFRESH_SECRET'),
        expiresIn: REFRESH_TOKEN_TTL,
      }),
    ]);

    if (await this.isRedisConnected()) {
      await this.redis!.set(`auth:rt:${jti}`, payload.sub, REFRESH_TOKEN_TTL_SECONDS);
    }

    return { accessToken, refreshToken };
  }
}
