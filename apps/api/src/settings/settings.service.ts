import { Injectable, NotFoundException } from '@nestjs/common';
import {
  normalizeGymPlatePreferences,
  normalizeTargetModeSettings,
} from '@harukaizen/shared';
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

    const {
      llmApiKey,
      targetModeSettings,
      gymPlatePreferences,
      ...safeSettings
    } = settings;
    return {
      ...safeSettings,
      targetModeSettings: normalizeTargetModeSettings(targetModeSettings),
      gymPlatePreferences: normalizeGymPlatePreferences(gymPlatePreferences),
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
    const {
      llmApiKey,
      clientUpdatedAt,
      targetModeSettings,
      gymPlatePreferences,
      ...otherFields
    } = dto;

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
      const {
        llmApiKey: existingKey,
        targetModeSettings: existingTargetModeSettings,
        gymPlatePreferences: existingGymPlatePreferences,
        ...safeExisting
      } = existing;
      return {
        ...safeExisting,
        targetModeSettings: normalizeTargetModeSettings(existingTargetModeSettings),
        gymPlatePreferences: normalizeGymPlatePreferences(
          existingGymPlatePreferences,
        ),
        hasApiKey: Boolean(existingKey),
      };
    }

    const data: Record<string, unknown> = {
      ...otherFields,
      clientUpdatedAt: safeClientUpdatedAt,
    };

    if (targetModeSettings !== undefined) {
      const baseTargetModeSettings = normalizeTargetModeSettings(
        existing.targetModeSettings,
      );
      data['targetModeSettings'] = normalizeTargetModeSettings({
        ...baseTargetModeSettings,
        ...targetModeSettings,
      });
    }

    if (gymPlatePreferences !== undefined) {
      const basePlatePrefs = normalizeGymPlatePreferences(
        existing.gymPlatePreferences,
      );
      data['gymPlatePreferences'] = normalizeGymPlatePreferences({
        ...basePlatePrefs,
        ...gymPlatePreferences,
      });
    }

    if (llmApiKey !== undefined) {
      data['llmApiKey'] = llmApiKey ? this.crypto.encrypt(llmApiKey) : null;
    }

    const updated = await this.prisma.userSettings.update({
      where: { userId },
      data,
    });

    const {
      llmApiKey: _key,
      targetModeSettings: updatedTargetModeSettings,
      gymPlatePreferences: updatedGymPlatePreferences,
      ...safeUpdated
    } = updated;
    return {
      ...safeUpdated,
      targetModeSettings: normalizeTargetModeSettings(updatedTargetModeSettings),
      gymPlatePreferences: normalizeGymPlatePreferences(
        updatedGymPlatePreferences,
      ),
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

