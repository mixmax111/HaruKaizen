import {
  Injectable,
  Optional,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../common/redis/redis.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { JwtPayload } from './strategies/jwt.strategy.js';

const BCRYPT_ROUNDS = 12;
const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL = '7d';
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 604800

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @Optional() private readonly redis?: RedisService,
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

  async login(dto: LoginDto): Promise<AuthTokens> {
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

    return this.generateTokens({ sub: user.id, email: user.email, role: user.role });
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
