import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BiometricSource,
  SERVER_WEARABLE_SOURCE_STRINGS,
  WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
  aggregateDailyBiometricCard,
  isSelfEchoSourceApp,
  shouldSkipWeightAsDuplicate,
  type DailyBiometricCardSnapshot,
} from '@harukaizen/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { CryptoService } from '../crypto/crypto.service.js';
import {
  parseWearableContent,
  type ParsedWearableDailyRecord,
} from './wearables-parser.js';

const MAX_REPLAY_SKEW_SECONDS = 300;
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

export interface WearableImportReport {
  format: string;
  imported: number;
  skipped_duplicates: number;
  failed: number;
  errors: string[];
}

export interface WearableSyncCursor {
  updatedAt: string;
  id: string;
}

@Injectable()
export class WearablesService {
  private readonly logger = new Logger(WearablesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
  ) {}

  private buildWebhookUrl(userToken: string, baseUrl?: string): string {
    const cleanBase = (baseUrl ?? process.env.API_PUBLIC_URL ?? '').replace(/\/+$/, '');
    const path = `/api/v1/wearables/webhook/${userToken}`;
    return cleanBase ? `${cleanBase}${path}` : path;
  }

  private generateSecretAndToken() {
    return {
      userToken: randomBytes(18).toString('base64url'),
      webhookSecret: randomBytes(32).toString('hex'),
    };
  }

  async getOrCreateConnection(userId: string, baseUrl?: string) {
    const existing = await this.prisma.wearableConnection.findUnique({
      where: { userId },
    });

    if (existing) {
      return {
        id: existing.id,
        userToken: existing.userToken,
        webhookUrl: this.buildWebhookUrl(existing.userToken, baseUrl),
        enabled: existing.enabled,
        hasSecret: Boolean(existing.encryptedWebhookSecret),
        webhookSecret: null as string | null,
        lastWebhookAt: existing.lastWebhookAt?.toISOString() ?? null,
        lastImportAt: existing.lastImportAt?.toISOString() ?? null,
        secretRotatedAt: existing.secretRotatedAt.toISOString(),
        disclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
      };
    }

    const { userToken, webhookSecret } = this.generateSecretAndToken();
    const created = await this.prisma.wearableConnection.create({
      data: {
        userId,
        userToken,
        encryptedWebhookSecret: this.cryptoService.encrypt(webhookSecret),
        enabled: true,
        secretRotatedAt: new Date(),
      },
    });

    return {
      id: created.id,
      userToken: created.userToken,
      webhookUrl: this.buildWebhookUrl(created.userToken, baseUrl),
      enabled: created.enabled,
      hasSecret: true,
      webhookSecret,
      lastWebhookAt: null,
      lastImportAt: null,
      secretRotatedAt: created.secretRotatedAt.toISOString(),
      disclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
    };
  }

  async rotateConnectionSecret(userId: string, baseUrl?: string) {
    const existing = await this.prisma.wearableConnection.findUnique({
      where: { userId },
    });
    const { userToken: freshToken, webhookSecret } = this.generateSecretAndToken();
    const encryptedWebhookSecret = this.cryptoService.encrypt(webhookSecret);
    const now = new Date();

    const updated = existing
      ? await this.prisma.wearableConnection.update({
          where: { userId },
          data: {
            encryptedWebhookSecret,
            secretRotatedAt: now,
            enabled: true,
          },
        })
      : await this.prisma.wearableConnection.create({
          data: {
            userId,
            userToken: freshToken,
            encryptedWebhookSecret,
            enabled: true,
            secretRotatedAt: now,
          },
        });

    return {
      id: updated.id,
      userToken: updated.userToken,
      webhookUrl: this.buildWebhookUrl(updated.userToken, baseUrl),
      enabled: updated.enabled,
      hasSecret: true,
      webhookSecret,
      lastWebhookAt: updated.lastWebhookAt?.toISOString() ?? null,
      lastImportAt: updated.lastImportAt?.toISOString() ?? null,
      secretRotatedAt: updated.secretRotatedAt.toISOString(),
      disclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
    };
  }

  verifyWebhookSignature(
    rawBody: Buffer,
    secret: string,
    signatureHeader: string | undefined,
    timestampHeader: string | undefined,
    nowMs: number = Date.now(),
  ): void {
    if (!signatureHeader || !timestampHeader) {
      throw new UnauthorizedException('Firma HMAC o header X-Timestamp mancante.');
    }

    const trimmedTs = timestampHeader.trim();
    const parsedTs = Number(trimmedTs);
    if (!Number.isFinite(parsedTs)) {
      throw new UnauthorizedException('Header X-Timestamp non valido.');
    }
    const tsMs = parsedTs > 1e12 ? parsedTs : parsedTs * 1000;
    const skewSeconds = Math.abs(nowMs - tsMs) / 1000;
    if (skewSeconds > MAX_REPLAY_SKEW_SECONDS) {
      throw new UnauthorizedException('Richiesta webhook scaduta (anti-replay ±5 min).');
    }

    const cleanedSig = signatureHeader.trim().replace(/^sha256=/i, '');
    if (!/^[a-fA-F0-9]{64}$/.test(cleanedSig)) {
      throw new UnauthorizedException('Formato firma X-Signature-256 non valido.');
    }

    const signedMessage = Buffer.concat([Buffer.from(`${trimmedTs}.`, 'utf8'), rawBody]);
    const expectedBuf = createHmac('sha256', secret).update(signedMessage).digest();
    const receivedBuf = Buffer.from(cleanedSig, 'hex');

    if (expectedBuf.length !== receivedBuf.length || !timingSafeEqual(expectedBuf, receivedBuf)) {
      throw new UnauthorizedException('Firma HMAC-SHA256 webhook non valida.');
    }
  }

  private async ingestRecords(
    userId: string,
    records: readonly ParsedWearableDailyRecord[],
    initialErrors: readonly string[],
    format: string,
  ): Promise<WearableImportReport> {
    let imported = 0;
    let skippedDuplicates = 0;
    let failed = initialErrors.length;
    const errors: string[] = [...initialErrors];

    for (const rec of records) {
      try {
        if (isSelfEchoSourceApp(rec.sourceApp)) {
          skippedDuplicates += 1;
          continue;
        }

        const existingSample = await this.prisma.biometricSample.findUnique({
          where: {
            userId_source_externalId: {
              userId,
              source: rec.source,
              externalId: rec.externalId,
            },
          },
          select: { id: true },
        });

        if (existingSample) {
          skippedDuplicates += 1;
          continue;
        }

        // Deduplica peso contro misurazioni MANUAL/esistenti entro ±15 min & <0.1 kg
        let acceptedWeightKg: number | null = rec.weightKg ?? null;
        if (acceptedWeightKg !== null && acceptedWeightKg > 0) {
          const measuredDate = rec.measuredAt ? new Date(rec.measuredAt) : new Date(`${rec.dateKey}T07:00:00.000Z`);
          const windowStart = new Date(measuredDate.getTime() - 24 * 60 * 60 * 1000);
          const windowEnd = new Date(measuredDate.getTime() + 24 * 60 * 60 * 1000);

          const existingWeights = await this.prisma.measurement.findMany({
            where: {
              userId,
              deletedAt: null,
              OR: [
                { recordedAt: new Date(`${rec.dateKey}T00:00:00.000Z`) },
                { measuredAt: { gte: windowStart, lte: windowEnd } },
              ],
            },
            select: {
              weightKg: true,
              measuredAt: true,
              recordedAt: true,
              source: true,
              externalId: true,
            },
          });

          const dedup = shouldSkipWeightAsDuplicate(
            {
              weightKg: acceptedWeightKg,
              measuredAt: measuredDate,
              source: rec.source,
              externalId: rec.externalId,
            },
            existingWeights,
          );

          if (dedup.skip) {
            acceptedWeightKg = null;
            // Se il record contiene SOLO il peso duplicato, contalo come skipped_duplicate
            const hasOtherMetrics =
              rec.steps != null ||
              rec.sleepMinutes != null ||
              rec.restingHeartRateBpm != null ||
              rec.hrvMs != null ||
              rec.activeCaloriesKcal != null;
            if (!hasOtherMetrics) {
              skippedDuplicates += 1;
              continue;
            }
          } else {
            await this.prisma.measurement.create({
              data: {
                userId,
                weightKg: acceptedWeightKg,
                recordedAt: new Date(`${rec.dateKey}T00:00:00.000Z`),
                measuredAt: measuredDate,
                source: rec.source,
                externalId: rec.externalId,
                sourceApp: rec.sourceApp ?? null,
              },
            });
          }
        }

        const recordedAtDate = rec.measuredAt
          ? new Date(rec.measuredAt)
          : new Date(`${rec.dateKey}T00:00:00.000Z`);

        await this.prisma.$transaction(async (tx) => {
          await tx.biometricSample.create({
            data: {
              userId,
              dateKey: rec.dateKey,
              source: rec.source,
              externalId: rec.externalId,
              sourceApp: rec.sourceApp ?? null,
              steps: rec.steps ?? null,
              sleepMinutes: rec.sleepMinutes ?? null,
              restingHeartRateBpm: rec.restingHeartRateBpm ?? null,
              hrvMs: rec.hrvMs ?? null,
              hrvType: rec.hrvType ?? null,
              weightKg: acceptedWeightKg,
              activeCaloriesKcal: rec.activeCaloriesKcal ?? null,
              recordedAt: Number.isNaN(recordedAtDate.getTime())
                ? new Date(`${rec.dateKey}T00:00:00.000Z`)
                : recordedAtDate,
            },
          });

          const prevDaily = await tx.dailyBiometric.findUnique({
            where: {
              userId_dateKey_source: {
                userId,
                dateKey: rec.dateKey,
                source: rec.source,
              },
            },
          });

          if (prevDaily) {
            await tx.dailyBiometric.update({
              where: { id: prevDaily.id },
              data: {
                steps: rec.steps ?? prevDaily.steps,
                sleepMinutes: rec.sleepMinutes ?? prevDaily.sleepMinutes,
                restingHeartRateBpm: rec.restingHeartRateBpm ?? prevDaily.restingHeartRateBpm,
                hrvMs: rec.hrvMs ?? prevDaily.hrvMs,
                hrvType: rec.hrvType ?? prevDaily.hrvType,
                weightKg: acceptedWeightKg ?? prevDaily.weightKg,
                activeCaloriesKcal: rec.activeCaloriesKcal ?? prevDaily.activeCaloriesKcal,
                deletedAt: null,
              },
            });
          } else {
            await tx.dailyBiometric.create({
              data: {
                userId,
                dateKey: rec.dateKey,
                source: rec.source,
                steps: rec.steps ?? null,
                sleepMinutes: rec.sleepMinutes ?? null,
                restingHeartRateBpm: rec.restingHeartRateBpm ?? null,
                hrvMs: rec.hrvMs ?? null,
                hrvType: rec.hrvType ?? null,
                weightKg: acceptedWeightKg,
                activeCaloriesKcal: rec.activeCaloriesKcal ?? null,
              },
            });
          }
        });

        imported += 1;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Errore inserimento record';
        if (message.includes('Unique constraint') || (err as { code?: string })?.code === 'P2002') {
          skippedDuplicates += 1;
        } else {
          failed += 1;
          errors.push(`Record ${rec.externalId}: ${message}`);
        }
      }
    }

    return {
      format,
      imported,
      skipped_duplicates: skippedDuplicates,
      failed,
      errors,
    };
  }

  async handleWebhook(
    userToken: string,
    rawBody: Buffer | undefined,
    signatureHeader: string | undefined,
    timestampHeader: string | undefined,
  ) {
    if (!rawBody || rawBody.length === 0) {
      throw new UnauthorizedException('Payload webhook vuoto.');
    }

    const connection = await this.prisma.wearableConnection.findUnique({
      where: { userToken },
    });
    if (!connection || !connection.enabled) {
      throw new UnauthorizedException('Connessione wearable non trovata o disabilitata.');
    }

    const secret = this.cryptoService.decrypt(connection.encryptedWebhookSecret);
    this.verifyWebhookSignature(rawBody, secret, signatureHeader, timestampHeader);

    const text = rawBody.toString('utf8');
    const parsed = parseWearableContent(text, 'webhook.json', 'json', BiometricSource.GARMIN_WEBHOOK);
    const report = await this.ingestRecords(
      connection.userId,
      parsed.records,
      parsed.errors,
      'webhook',
    );

    await this.prisma.wearableConnection.update({
      where: { id: connection.id },
      data: { lastWebhookAt: new Date() },
    });

    this.logger.log(
      `Webhook wearable user=${connection.userId} imported=${report.imported} skipped=${report.skipped_duplicates} failed=${report.failed}`,
    );

    return {
      accepted: true,
      ...report,
    };
  }

  async importFile(
    userId: string,
    filename: string | undefined,
    buffer: Buffer,
    formatOverride?: string,
  ): Promise<WearableImportReport> {
    if (buffer.length === 0) {
      throw new BadRequestException('File vuoto.');
    }
    if (buffer.length > MAX_IMPORT_BYTES) {
      throw new BadRequestException('Il file supera il limite massimo di 10 MB.');
    }

    let parsed;
    try {
      parsed = parseWearableContent(
        buffer.toString('utf8'),
        filename,
        formatOverride,
        BiometricSource.GARMIN_JSON,
      );
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Formato file non valido.');
    }

    const report = await this.ingestRecords(userId, parsed.records, parsed.errors, parsed.format);

    await this.prisma.wearableConnection.upsert({
      where: { userId },
      update: { lastImportAt: new Date() },
      create: {
        userId,
        ...(() => {
          const { userToken, webhookSecret } = this.generateSecretAndToken();
          return {
            userToken,
            encryptedWebhookSecret: this.cryptoService.encrypt(webhookSecret),
            enabled: true,
            lastImportAt: new Date(),
            secretRotatedAt: new Date(),
          };
        })(),
      },
    });

    return report;
  }

  async getDailyBiometrics(userId: string, from?: string, to?: string) {
    const todayKey = new Date().toISOString().slice(0, 10);
    const defaultFrom = new Date(Date.now() - 13 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const fromKey = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : defaultFrom;
    const toKey = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : todayKey;

    const rows = await this.prisma.dailyBiometric.findMany({
      where: {
        userId,
        deletedAt: null,
        dateKey: { gte: fromKey, lte: toKey },
      },
      orderBy: [{ dateKey: 'desc' }, { updatedAt: 'desc' }],
    });

    const grouped = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = grouped.get(row.dateKey) ?? [];
      list.push(row);
      grouped.set(row.dateKey, list);
    }

    const days: DailyBiometricCardSnapshot[] = [];
    for (const [dateKey, list] of grouped.entries()) {
      days.push(
        aggregateDailyBiometricCard(
          dateKey,
          list.map((item) => ({
            dateKey: item.dateKey,
            steps: item.steps,
            sleepMinutes: item.sleepMinutes,
            restingHeartRateBpm: item.restingHeartRateBpm,
            hrvMs: item.hrvMs,
            hrvType: item.hrvType,
            weightKg: item.weightKg,
            activeCaloriesKcal: item.activeCaloriesKcal,
            sources: [item.source],
            updatedAt: item.updatedAt,
          })),
        ),
      );
    }

    const latest =
      days.find((d) => d.dateKey === todayKey) ??
      days[0] ??
      aggregateDailyBiometricCard(todayKey, []);

    return {
      range: { from: fromKey, to: toKey },
      latest,
      days,
      activeCaloriesDisclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
    };
  }

  private decodeCursor(cursor?: string): WearableSyncCursor | null {
    if (!cursor) return null;
    try {
      const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Partial<WearableSyncCursor>;
      if (typeof parsed.updatedAt === 'string' && typeof parsed.id === 'string') {
        const dt = Date.parse(parsed.updatedAt);
        if (!Number.isNaN(dt)) {
          return { updatedAt: parsed.updatedAt, id: parsed.id };
        }
      }
    } catch {
      // Ignore malformed cursor and throw 400 below
    }
    throw new BadRequestException('Cursor di sincronizzazione wearable non valido.');
  }

  private encodeCursor(cursor: WearableSyncCursor): string {
    return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
  }

  async pullSync(
    userId: string,
    query: { since?: string; cursor?: string; limit?: number },
  ) {
    const serverTime = new Date().toISOString();
    const limit = Math.min(200, Math.max(1, query.limit ?? 50));
    const parsedSince = query.since ? Date.parse(query.since) : Number.NaN;
    const sinceDate = Number.isNaN(parsedSince) ? null : new Date(parsedSince);
    const decodedCursor = this.decodeCursor(query.cursor);

    const whereClauses: Record<string, unknown>[] = [
      { userId },
      { source: { in: [...SERVER_WEARABLE_SOURCE_STRINGS] } },
    ];
    if (sinceDate) {
      whereClauses.push({ updatedAt: { gt: sinceDate } });
    }
    if (decodedCursor) {
      const cursorDate = new Date(decodedCursor.updatedAt);
      whereClauses.push({
        OR: [
          { updatedAt: { gt: cursorDate } },
          { updatedAt: cursorDate, id: { gt: decodedCursor.id } },
        ],
      });
    }

    const rows = await this.prisma.dailyBiometric.findMany({
      where: { AND: whereClauses },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const last = slice[slice.length - 1];
    const nextCursor = hasMore && last
      ? this.encodeCursor({ updatedAt: last.updatedAt.toISOString(), id: last.id })
      : null;

    return {
      records: slice.map((r) => ({
        id: r.id,
        dateKey: r.dateKey,
        source: r.source,
        steps: r.steps,
        sleepMinutes: r.sleepMinutes,
        restingHeartRateBpm: r.restingHeartRateBpm,
        hrvMs: r.hrvMs,
        hrvType: r.hrvType,
        weightKg: r.weightKg,
        activeCaloriesKcal: r.activeCaloriesKcal,
        updatedAt: r.updatedAt.toISOString(),
        deletedAt: r.deletedAt?.toISOString() ?? null,
        deleted_at: r.deletedAt?.toISOString() ?? null,
      })),
      next_cursor: nextCursor,
      server_time: serverTime,
      activeCaloriesDisclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
    };
  }
}
