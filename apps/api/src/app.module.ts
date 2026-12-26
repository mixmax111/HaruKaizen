import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { validateEnv } from './config/env.validation.js';
import { CryptoModule } from './crypto/crypto.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { MeasurementsModule } from './measurements/measurements.module.js';
import { NutritionModule } from './nutrition/nutrition.module.js';
import { WorkoutModule } from './workout/workout.module.js';
import { AiModule } from './ai/ai.module.js';
import { MediaModule } from './media/media.module.js';
import { DocumentsModule } from './documents/documents.module.js';
import { PortabilityModule } from './portability/portability.module.js';
import { SyncModule } from './sync/sync.module.js';
import { WearablesModule } from './wearables/wearables.module.js';
import { McpModule } from './mcp/mcp.module.js';
import { AdminModule } from './admin/admin.module.js';
import { HealthModule } from './common/health/health.module.js';
import { RedisModule } from './common/redis/redis.module.js';
import { RedisService } from './common/redis/redis.service.js';
import { ThrottlerStorageRedisService } from './common/throttler/throttler-storage-redis.service.js';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard.js';

@Module({
  imports: [
    // ── Infrastruttura ──────────────────────────────────────────────────
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    PrismaModule,    // Database (globale)
    RedisModule,     // Redis (globale)
    CryptoModule,    // AES-256-GCM (usato da SettingsModule)
    HealthModule,    // Health probes (/api/v1/health)
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redis: RedisService) => ({
        throttlers: [
          {
            name: 'default',
            ttl: 60000,
            limit: 120,
          },
        ],
        storage: new ThrottlerStorageRedisService(redis),
      }),
    }),

    // ── Sprint 1 — Auth & Core ──────────────────────────────────────────
    AuthModule,
    UsersModule,
    SettingsModule,
    MeasurementsModule,

    // ── Sprint 2 — Nutrizione ─────────────────────────────────────────
    NutritionModule,

    // ── Sprint 3 — Allenamento ────────────────────────────────────────
    WorkoutModule,

    // ── Sprint 4 — AI Engine ──────────────────────────────────────────
    AiModule,

    // ── Sprint 5 — Media & Progress Tracking ──────────────────────────
    MediaModule,

    // ── Engineering Spec A — Documents (Semi-RAG) ─────────────────────
    DocumentsModule,

    // ── Engineering Spec B — Data Portability & Offline Sync ──────────
    PortabilityModule,
    SyncModule,

    // ── Sprint 10 — Wearables Bridge ──────────────────────────────────
    WearablesModule,

    // ── Sprint 11 — MCP Read-Only, API Tokens & Admin Diagnostics ─────
    McpModule,
    AdminModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AppModule {}
