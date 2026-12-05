import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { UpdateSettingsDto } from './dto/update-settings.dto.js';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
  ) {}

  async findByUserId(userId: string) {
    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
    });

    if (!settings) throw new NotFoundException('Impostazioni non trovate.');

    const { llmApiKey, ...safeSettings } = settings;
    return {
      ...safeSettings,
      hasApiKey: Boolean(llmApiKey),
    };
  }

  /**
   * Limita clientUpdatedAt a serverNow + 5 minuti (coerente con SyncService.clampClientUpdatedAt).
   */
  private clampClientUpdatedAt(clientUpdatedAt?: string | null): Date {
    const now = new Date();
    const maxFuture = new Date(now.getTime() + 5 * 60 * 1000);
    if (!clientUpdatedAt) return now;

    const parsed = new Date(clientUpdatedAt);
    if (Number.isNaN(parsed.getTime())) return now;
    return parsed.getTime() > maxFuture.getTime() ? maxFuture : parsed;
  }

  /**
   * Aggiorna le impostazioni utente con tutela LWW su clientUpdatedAt:
   * - Se clientUpdatedAt è omesso (es. Web PATCH live), applica l'aggiornamento e marca il timestamp server corrente.
   * - Se clientUpdatedAt è esplicito ma precedente allo stato server, preserva lo stato più recente senza sovrascrivere.
   */
  async update(userId: string, dto: UpdateSettingsDto) {
    const { llmApiKey, clientUpdatedAt, ...otherFields } = dto;

    const existing = await this.prisma.userSettings.findUnique({
      where: { userId },
    });
    if (!existing) throw new NotFoundException('Impostazioni non trovate.');

    const safeClientUpdatedAt =
      clientUpdatedAt !== undefined
        ? this.clampClientUpdatedAt(clientUpdatedAt)
        : new Date();

    if (
      clientUpdatedAt !== undefined &&
      existing.clientUpdatedAt &&
      safeClientUpdatedAt < existing.clientUpdatedAt
    ) {
      const { llmApiKey: existingKey, ...safeExisting } = existing;
      return {
        ...safeExisting,
        hasApiKey: Boolean(existingKey),
      };
    }

    const data: Record<string, unknown> = {
      ...otherFields,
      clientUpdatedAt: safeClientUpdatedAt,
    };

    if (llmApiKey !== undefined) {
      data['llmApiKey'] = llmApiKey ? this.crypto.encrypt(llmApiKey) : null;
    }

    const updated = await this.prisma.userSettings.update({
      where: { userId },
      data,
    });

    const { llmApiKey: _key, ...safeUpdated } = updated;
    return {
      ...safeUpdated,
      hasApiKey: Boolean(updated.llmApiKey),
    };
  }

  async getDecryptedApiKey(userId: string): Promise<string | null> {
    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { llmApiKey: true },
    });

    if (!settings?.llmApiKey) return null;
    return this.crypto.decrypt(settings.llmApiKey);
  }
}

