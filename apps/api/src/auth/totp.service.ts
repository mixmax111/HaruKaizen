import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { RedisService } from '../common/redis/redis.service.js';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecretBase32,
  hashRecoveryCode,
  verifyTotpCode,
} from './totp.util.js';

interface StoredRecoveryCodeEntry {
  hash: string;
  usedAt: string | null;
}

function parseStoredRecoveryCodes(raw: unknown): StoredRecoveryCodeEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is StoredRecoveryCodeEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as StoredRecoveryCodeEntry).hash === 'string',
    )
    .map((item) => ({
      hash: item.hash,
      usedAt: typeof item.usedAt === 'string' ? item.usedAt : null,
    }));
}

@Injectable()
export class TotpService {
  private readonly localUsedSteps = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private cleanupExpiredLocalSteps(nowMs: number): void {
    for (const [k, exp] of this.localUsedSteps.entries()) {
      if (nowMs >= exp) {
        this.localUsedSteps.delete(k);
      }
    }
  }

  private async checkAndMarkStepUsed(userId: string, step: number): Promise<boolean> {
    const key = `auth:totp:used:${userId}:${step}`;
    if (this.redis) {
      const already = await this.redis.get(key);
      if (already) {
        return false;
      }
      await this.redis.set(key, '1', 90);
      return true;
    }

    const nowMs = Date.now();
    this.cleanupExpiredLocalSteps(nowMs);
    const existingExpiry = this.localUsedSteps.get(key);
    if (existingExpiry !== undefined && nowMs < existingExpiry) {
      return false;
    }
    this.localUsedSteps.set(key, nowMs + 90_000);
    return true;
  }

  async getStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        totpEnabled: true,
        totpEnabledAt: true,
        totpRecoveryCodesHash: true,
      },
    });
    if (!user) {
      throw new NotFoundException('Utente non trovato.');
    }
    const codes = parseStoredRecoveryCodes(user.totpRecoveryCodesHash);
    return {
      enabled: user.totpEnabled,
      enabledAt: user.totpEnabledAt?.toISOString() ?? null,
      remainingRecoveryCodes: codes.filter((c) => !c.usedAt).length,
    };
  }

  async beginSetup(userId: string, email: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, totpEnabled: true },
    });
    if (!user) {
      throw new NotFoundException('Utente non trovato.');
    }
    if (user.totpEnabled) {
      throw new BadRequestException('2FA TOTP è già attiva su questo account.');
    }

    const secret = generateTotpSecretBase32(20);
    const encrypted = this.crypto.encrypt(secret);

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        totpSecretEncrypted: encrypted,
        totpEnabled: false,
      },
    });

    return {
      secret,
      otpauthUrl: buildOtpAuthUri({ secret, email: email || user.email }),
      issuer: 'HaruKaizen',
    };
  }

  async enable(userId: string, code: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, totpEnabled: true, totpSecretEncrypted: true },
    });
    if (!user) {
      throw new NotFoundException('Utente non trovato.');
    }
    if (user.totpEnabled) {
      throw new BadRequestException('2FA TOTP è già attiva su questo account.');
    }
    if (!user.totpSecretEncrypted) {
      throw new BadRequestException('Avvia prima la configurazione 2FA (setup).');
    }

    const secret = this.crypto.decrypt(user.totpSecretEncrypted);
    const verification = verifyTotpCode(secret, code);
    if (!verification.valid || verification.matchedStep === null) {
      throw new UnauthorizedException('Codice TOTP non valido o scaduto.');
    }

    const stepFresh = await this.checkAndMarkStepUsed(userId, verification.matchedStep);
    if (!stepFresh) {
      throw new UnauthorizedException('Codice TOTP già utilizzato. Attendi il prossimo codice.');
    }

    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryEntries: StoredRecoveryCodeEntry[] = recoveryCodes.map((rc) => ({
      hash: hashRecoveryCode(userId, rc),
      usedAt: null,
    }));

    const now = new Date();
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        totpEnabled: true,
        totpEnabledAt: now,
        totpRecoveryCodesHash: recoveryEntries as unknown as object,
      },
    });

    return {
      enabled: true,
      enabledAt: now.toISOString(),
      recoveryCodes,
    };
  }

  async verifyCodeOrRecovery(userId: string, code: string): Promise<'totp' | 'recovery'> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        totpEnabled: true,
        totpSecretEncrypted: true,
        totpRecoveryCodesHash: true,
      },
    });
    if (!user || !user.totpEnabled || !user.totpSecretEncrypted) {
      throw new UnauthorizedException('Verifica 2FA non configurata per questo account.');
    }

    const trimmed = typeof code === 'string' ? code.trim() : '';
    if (!trimmed) {
      throw new UnauthorizedException({
        message: 'Codice 2FA mancante.',
        errorCode: 'INVALID_2FA_CODE',
      });
    }

    // 1. Tenta prima verifica TOTP a 6 cifre
    const secret = this.crypto.decrypt(user.totpSecretEncrypted);
    const verification = verifyTotpCode(secret, trimmed);
    if (verification.valid && verification.matchedStep !== null) {
      const stepFresh = await this.checkAndMarkStepUsed(userId, verification.matchedStep);
      if (!stepFresh) {
        throw new UnauthorizedException({
          message: 'Codice TOTP già utilizzato. Attendi il prossimo codice.',
          errorCode: 'INVALID_2FA_CODE',
        });
      }
      return 'totp';
    }

    // 2. Fallback: verifica codice di recupero monouso (constant-time)
    const candidateHash = hashRecoveryCode(userId, trimmed);
    const candidateBuf = Buffer.from(candidateHash, 'utf8');
    const entries = parseStoredRecoveryCodes(user.totpRecoveryCodesHash);
    const matchIndex = entries.findIndex((entry) => {
      if (entry.usedAt) return false;
      const entryBuf = Buffer.from(entry.hash, 'utf8');
      return entryBuf.length === candidateBuf.length && timingSafeEqual(entryBuf, candidateBuf);
    });
    if (matchIndex === -1) {
      throw new UnauthorizedException({
        message: 'Codice TOTP o di recupero non valido.',
        errorCode: 'INVALID_2FA_CODE',
      });
    }

    const nextEntries = entries.map((entry, idx) =>
      idx === matchIndex ? { ...entry, usedAt: new Date().toISOString() } : entry,
    );

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        totpRecoveryCodesHash: nextEntries as unknown as Prisma.InputJsonValue,
      },
    });

    return 'recovery';
  }

  async disable(userId: string, code: string, password?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true, totpEnabled: true },
    });
    if (!user) {
      throw new NotFoundException('Utente non trovato.');
    }
    if (!user.totpEnabled) {
      throw new BadRequestException('2FA TOTP non è attiva su questo account.');
    }
    if (user.passwordHash) {
      if (!password) {
        throw new BadRequestException('Inserisci la password attuale per disattivare la 2FA.');
      }
      const validPw = await bcrypt.compare(password, user.passwordHash);
      if (!validPw) {
        throw new UnauthorizedException('Password non valida.');
      }
    }

    await this.verifyCodeOrRecovery(userId, code);

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        totpEnabled: false,
        totpSecretEncrypted: null,
        totpRecoveryCodesHash: Prisma.DbNull,
        totpEnabledAt: null,
      },
    });

    return { enabled: false };
  }
}
