import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreatePersonalTokenDto } from './dto/tokens.dto.js';

export const PERSONAL_TOKEN_PREFIX = 'hk_pat_';

export interface AuthenticatedPersonalToken {
  tokenId: string;
  userId: string;
  email: string;
  role: string;
  scopes: string[];
}

export function hashPersonalToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

@Injectable()
export class TokensService {
  constructor(private readonly prisma: PrismaService) {}

  async listTokens(userId: string) {
    const tokens = await this.prisma.personalApiToken.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        lastUsedAt: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return tokens.map((t) => ({
      ...t,
      lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
      expiresAt: t.expiresAt?.toISOString() ?? null,
      revokedAt: t.revokedAt?.toISOString() ?? null,
      createdAt: t.createdAt.toISOString(),
    }));
  }

  async createToken(userId: string, dto: CreatePersonalTokenDto) {
    const rawToken = `${PERSONAL_TOKEN_PREFIX}${randomBytes(24).toString('base64url')}`;
    const tokenHash = hashPersonalToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 12);
    const scopes = dto.scopes && dto.scopes.length > 0 ? [...new Set(dto.scopes)] : ['mcp:read'];
    const expiresAt = dto.expiresInDays
      ? new Date(Date.now() + dto.expiresInDays * 86_400_000)
      : null;

    const created = await this.prisma.personalApiToken.create({
      data: {
        userId,
        name: dto.name.trim(),
        tokenPrefix,
        tokenHash,
        scopes,
        expiresAt,
      },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    return {
      ...created,
      token: rawToken,
      expiresAt: created.expiresAt?.toISOString() ?? null,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async revokeToken(userId: string, tokenId: string) {
    const existing = await this.prisma.personalApiToken.findUnique({
      where: { id: tokenId },
      select: { id: true, userId: true, revokedAt: true },
    });
    if (!existing) {
      throw new NotFoundException('Token API non trovato.');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('Non puoi revocare un token di un altro utente.');
    }
    if (existing.revokedAt) {
      return { id: existing.id, revoked: true, revokedAt: existing.revokedAt.toISOString() };
    }

    const updated = await this.prisma.personalApiToken.update({
      where: { id: tokenId },
      data: { revokedAt: new Date() },
      select: { id: true, revokedAt: true },
    });

    return {
      id: updated.id,
      revoked: true,
      revokedAt: updated.revokedAt?.toISOString() ?? null,
    };
  }

  async authenticateToken(rawToken: string): Promise<AuthenticatedPersonalToken> {
    const trimmed = rawToken.trim();
    if (!trimmed.startsWith(PERSONAL_TOKEN_PREFIX)) {
      throw new UnauthorizedException('Token personale non valido.');
    }

    const tokenHash = hashPersonalToken(trimmed);
    const record = await this.prisma.personalApiToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            deletedAt: true,
          },
        },
      },
    });

    if (!record || record.revokedAt || !record.user || record.user.deletedAt) {
      throw new UnauthorizedException('Token personale revocato o non valido.');
    }
    if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Token personale scaduto.');
    }

    await this.prisma.personalApiToken.update({
      where: { id: record.id },
      data: { lastUsedAt: new Date() },
    });

    return {
      tokenId: record.id,
      userId: record.user.id,
      email: record.user.email,
      role: record.user.role,
      scopes: record.scopes,
    };
  }
}
