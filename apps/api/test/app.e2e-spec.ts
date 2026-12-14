import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import request from 'supertest';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { createHash, randomBytes } from 'node:crypto';
import { ExperienceMode, MutationType } from '@harukaizen/shared';
import { AppModule } from '../src/app.module.js';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UsersService } from '../src/users/users.service.js';

interface AltchaChallengePayload {
  algorithm: string;
  challenge: string;
  maxnumber: number;
  salt: string;
  signature: string;
}

function solveAltchaPow(challenge: AltchaChallengePayload): string {
  for (let n = 0; n <= challenge.maxnumber; n++) {
    const hash = createHash('sha256')
      .update(challenge.salt + n)
      .digest('hex');
    if (hash === challenge.challenge) {
      return Buffer.from(
        JSON.stringify({
          algorithm: challenge.algorithm,
          challenge: challenge.challenge,
          number: n,
          salt: challenge.salt,
          signature: challenge.signature,
        }),
      ).toString('base64');
    }
  }
  throw new Error('Failed to solve ALTCHA challenge within maxnumber');
}

function extractCookieValue(
  setCookieHeader: string | string[] | undefined,
  cookieName: string,
): string | undefined {
  if (!setCookieHeader) return undefined;
  const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const prefix = `${cookieName}=`;
  for (const raw of cookies) {
    const firstPart = raw.split(';')[0]?.trim();
    if (firstPart?.startsWith(prefix)) {
      return firstPart.slice(prefix.length);
    }
  }
  return undefined;
}

describe('HaruKaizen API — Full HTTP E2E Suite (Supertest + PG17 + Redis 7)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usersService: UsersService;

  const runPrefix = `e2e_${Date.now()}_${randomBytes(4).toString('hex')}`;
  const userAEmail = `${runPrefix}_user_a@test.local`;
  const userBEmail = `${runPrefix}_user_b@test.local`;
  const password = 'HaruKaizenE2E!2026';

  let userAId = '';
  let userBId = '';
  let userAAccessToken = '';
  let userARefreshToken = '';
  let userBAccessToken = '';
  let globalFoodId = '';
  let globalFoodBarcode = '';

  async function fetchSolvedAltcha(): Promise<string> {
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/altcha-challenge')
      .expect(200);

    const challenge = res.body?.data as AltchaChallengePayload;
    expect(challenge).toBeDefined();
    expect(challenge.algorithm).toBe('SHA-256');
    return solveAltchaPow(challenge);
  }

  beforeAll(async () => {
    process.env.NODE_ENV ??= 'test';
    process.env.DATABASE_URL ??=
      'postgresql://harukaizen:harukaizen_secret@127.0.0.1:5433/harukaizen_db?schema=public';
    process.env.REDIS_URL ??= 'redis://127.0.0.1:6379';
    process.env.JWT_SECRET ??= 'test_jwt_secret_at_least_32_characters_long';
    process.env.JWT_REFRESH_SECRET ??= 'test_refresh_secret_at_least_32_chars';
    process.env.ENCRYPTION_KEY ??=
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.ALTCHA_HMAC_KEY ??= 'test_altcha_hmac_key_local';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(helmet());
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: '1',
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new TransformInterceptor());

    await app.init();

    prisma = app.get(PrismaService);
    usersService = app.get(UsersService);
  });

  afterAll(async () => {
    try {
      if (userAId) {
        const stillExistsA = await prisma.user.findUnique({ where: { id: userAId } });
        if (stillExistsA) {
          await usersService.deleteAccount(userAId, password);
        }
      }
      if (userBId) {
        const stillExistsB = await prisma.user.findUnique({ where: { id: userBId } });
        if (stillExistsB) {
          await usersService.deleteAccount(userBId, password);
        }
      }
      if (globalFoodId) {
        await prisma.foodItem.deleteMany({ where: { id: globalFoodId } });
      }
      await prisma.exercise.deleteMany({
        where: { name: { startsWith: runPrefix } },
      });
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('Flow 1: GET /api/v1/health returns 200 with healthy database and cache probe', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.dbStatus).toBe('CONNECTED');
    expect(res.body.meta.path).toBe('/api/v1/health');
  });

  it('Flow 2: Auth lifecycle (ALTCHA -> register -> login -> users/me -> refresh rotation -> logout & replay 401)', async () => {
    const regAltcha = await fetchSolvedAltcha();

    const registerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: userAEmail,
        password,
        altchaPayload: regAltcha,
      })
      .expect(201);

    expect(registerRes.body.data.accessToken).toEqual(expect.any(String));
    expect(registerRes.body.data.refreshToken).toEqual(expect.any(String));

    const loginAltcha = await fetchSolvedAltcha();
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: userAEmail,
        password,
        altchaPayload: loginAltcha,
      })
      .expect(200);

    userAAccessToken = loginRes.body.data.accessToken;
    userARefreshToken = loginRes.body.data.refreshToken;
    const cookieRt = extractCookieValue(loginRes.headers['set-cookie'], 'refresh_token');
    expect(cookieRt).toBe(userARefreshToken);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    expect(meRes.body.data.email).toBe(userAEmail);
    expect(meRes.body.data.passwordHash).toBeUndefined();
    userAId = meRes.body.data.id;

    // Refresh token rotation
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refresh_token=${userARefreshToken}`)
      .expect(200);

    const rotatedAccessToken = refreshRes.body.data.accessToken;
    const rotatedRefreshToken = refreshRes.body.data.refreshToken;
    expect(rotatedAccessToken).toEqual(expect.any(String));
    expect(rotatedRefreshToken).toEqual(expect.any(String));
    expect(rotatedRefreshToken).not.toBe(userARefreshToken);

    // Replaying the rotated-out refresh token must be rejected (401)
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refresh_token=${userARefreshToken}`)
      .expect(401);

    // Logout revokes the active refresh token
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', `refresh_token=${rotatedRefreshToken}`)
      .expect(200);

    // Replaying the revoked refresh token after logout must fail with 401
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refresh_token=${rotatedRefreshToken}`)
      .expect(401);

    // Re-login User A for subsequent flows
    const reloginAltcha = await fetchSolvedAltcha();
    const reloginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: userAEmail,
        password,
        altchaPayload: reloginAltcha,
      })
      .expect(200);

    userAAccessToken = reloginRes.body.data.accessToken;
    userARefreshToken = reloginRes.body.data.refreshToken;
  });

  it('Flow 3: QR Pairing lifecycle (create -> exchange -> replay 401 -> create & revoke -> exchange revoked 401)', async () => {
    const createRes1 = await request(app.getHttpServer())
      .post('/api/v1/auth/pairing/create')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(201);

    const { pairingId: pairingId1, code: code1, ttlSeconds } = createRes1.body.data;
    expect(pairingId1).toEqual(expect.any(String));
    expect(code1).toEqual(expect.any(String));
    expect(ttlSeconds).toBe(180);

    const exchangeRes = await request(app.getHttpServer())
      .post('/api/v1/auth/pairing/exchange')
      .send({ code: code1 })
      .expect(200);

    expect(exchangeRes.body.data.accessToken).toEqual(expect.any(String));
    expect(exchangeRes.body.data.refreshToken).toEqual(expect.any(String));
    expect(exchangeRes.body.data.user.email).toBe(userAEmail);

    // One-time code replay must return 401
    await request(app.getHttpServer())
      .post('/api/v1/auth/pairing/exchange')
      .send({ code: code1 })
      .expect(401);

    // Create second pairing session and revoke it before exchange
    const createRes2 = await request(app.getHttpServer())
      .post('/api/v1/auth/pairing/create')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(201);

    const { pairingId: pairingId2, code: code2 } = createRes2.body.data;

    const revokeRes = await request(app.getHttpServer())
      .delete(`/api/v1/auth/pairing/${pairingId2}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    expect(revokeRes.body.data).toEqual({ revoked: true });

    await request(app.getHttpServer())
      .post('/api/v1/auth/pairing/exchange')
      .send({ code: code2 })
      .expect(401);
  });

  it('Flow 4: Food CoW & NEW-01 ownership isolation (private food + CoW override + cross-user 403 + restore)', async () => {
    // Register User B for cross-tenant isolation verification
    const userBAltcha = await fetchSolvedAltcha();
    const userBRegRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: userBEmail,
        password,
        altchaPayload: userBAltcha,
      })
      .expect(201);
    userBAccessToken = userBRegRes.body.data.accessToken;

    const userBMeRes = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${userBAccessToken}`)
      .expect(200);
    userBId = userBMeRes.body.data.id;

    // User A creates a private food item
    const privateFoodRes = await request(app.getHttpServer())
      .post('/api/v1/food')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        name: `${runPrefix} Private Whey`,
        calories100g: 390,
        protein100g: 80,
        carbs100g: 6,
        fat100g: 4,
      })
      .expect(201);

    expect(privateFoodRes.body.data.status).toBe('APPLIED');
    const privateFoodId = privateFoodRes.body.data.data.id;
    expect(privateFoodRes.body.data.data.userId).toBe(userAId);

    // User B cannot read or CoW-mutate User A's private food
    await request(app.getHttpServer())
      .get(`/api/v1/food/${privateFoodId}`)
      .set('Authorization', `Bearer ${userBAccessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .put(`/api/v1/food/${privateFoodId}/cow`)
      .set('Authorization', `Bearer ${userBAccessToken}`)
      .send({ calories100g: 999 })
      .expect(403);

    // Seed a global food row to exercise CoW override & restoreOriginal
    globalFoodBarcode = `8099${Date.now()}`;
    const globalFood = await prisma.foodItem.create({
      data: {
        name: `${runPrefix} Global Greek Yogurt`,
        barcode: globalFoodBarcode,
        calories100g: 60,
        protein100g: 10,
        carbs100g: 4,
        fat100g: 0.4,
        userId: null,
        source: 'OPEN_FOOD_FACTS',
        externalId: globalFoodBarcode,
      },
    });
    globalFoodId = globalFood.id;

    // User A creates a CoW override
    const cowRes = await request(app.getHttpServer())
      .put(`/api/v1/food/${globalFoodId}/cow`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        calories100g: 65,
        protein100g: 11,
      })
      .expect(200);

    expect(cowRes.body.data.status).toBe('APPLIED');
    const cowFoodId = cowRes.body.data.data.id;
    expect(cowFoodId).not.toBe(globalFoodId);
    expect(cowRes.body.data.data.userId).toBe(userAId);
    expect(cowRes.body.data.data.basedOnId).toBe(globalFoodId);

    // NEW-01: User A gets their CoW override via barcode lookup, while User B sees global original
    const barcodeUserARes = await request(app.getHttpServer())
      .get(`/api/v1/food/barcode/${globalFoodBarcode}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(barcodeUserARes.body.data.id).toBe(cowFoodId);
    expect(barcodeUserARes.body.data.calories100g).toBe(65);

    const barcodeUserBRes = await request(app.getHttpServer())
      .get(`/api/v1/food/barcode/${globalFoodBarcode}`)
      .set('Authorization', `Bearer ${userBAccessToken}`)
      .expect(200);
    expect(barcodeUserBRes.body.data.id).toBe(globalFoodId);
    expect(barcodeUserBRes.body.data.calories100g).toBe(60);

    // User B is blocked from accessing or restoring User A's CoW override
    await request(app.getHttpServer())
      .get(`/api/v1/food/${cowFoodId}`)
      .set('Authorization', `Bearer ${userBAccessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/food/${cowFoodId}/restore`)
      .set('Authorization', `Bearer ${userBAccessToken}`)
      .expect(403);

    // User A restores the global original
    const restoreRes = await request(app.getHttpServer())
      .post(`/api/v1/food/${cowFoodId}/restore`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(201);

    expect(restoreRes.body.data.success).toBe(true);
    expect(restoreRes.body.data.restoredOriginal.id).toBe(globalFoodId);

    await request(app.getHttpServer())
      .get(`/api/v1/food/${cowFoodId}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(404);
  });

  it('Flow 5: ExperienceMode settings (GET SIMPLE -> PATCH ADVANCED -> GET confirms ADVANCED)', async () => {
    const initialRes = await request(app.getHttpServer())
      .get('/api/v1/settings')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    expect(initialRes.body.data.experienceMode).toBe(ExperienceMode.SIMPLE);

    const patchRes = await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ experienceMode: ExperienceMode.ADVANCED })
      .expect(200);

    expect(patchRes.body.data.experienceMode).toBe(ExperienceMode.ADVANCED);

    const confirmRes = await request(app.getHttpServer())
      .get('/api/v1/settings')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    expect(confirmRes.body.data.experienceMode).toBe(ExperienceMode.ADVANCED);

    // ValidationPipe rejects invalid enum values
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ experienceMode: 'INVALID_MODE' })
      .expect(400);
  });

  it('Flow 6: Bidirectional Sync Push/Pull (batch mutations, idempotency replay, pull & tombstone)', async () => {
    const futureTimestamp = new Date(Date.now() + 5000).toISOString();
    const keepMeasId = `${runPrefix}_meas_keep`;
    const deleteMeasId = `${runPrefix}_meas_del`;
    const workoutPlanId = `${runPrefix}_plan_1`;
    const profileMutId = `${runPrefix}_profile_1`;
    const deleteMutId = `${runPrefix}_delete_1`;

    const batch1Res = await request(app.getHttpServer())
      .post('/api/v1/sync/batch')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        mutations: [
          {
            id: profileMutId,
            type: MutationType.UPDATE_PROFILE,
            timestamp: futureTimestamp,
            payload: {
              heightCm: 181,
              sex: 'M',
              birthDate: '1994-06-15',
              lifestyleMultiplier: 1.55,
            },
          },
          {
            id: keepMeasId,
            type: MutationType.CREATE_MEASUREMENT,
            timestamp: futureTimestamp,
            payload: {
              weightKg: 78.4,
              recordedAt: new Date().toISOString(),
            },
          },
          {
            id: deleteMeasId,
            type: MutationType.CREATE_MEASUREMENT,
            timestamp: futureTimestamp,
            payload: {
              weightKg: 79.9,
              recordedAt: new Date().toISOString(),
            },
          },
          {
            id: workoutPlanId,
            type: MutationType.CREATE_WORKOUT_PLAN,
            timestamp: futureTimestamp,
            payload: {
              name: `${runPrefix} Hypertrophy Split`,
              isActive: true,
              workoutDays: [
                {
                  name: 'Day 1 - Upper',
                  orderIndex: 1,
                  exercises: [
                    {
                      exerciseName: `${runPrefix} Incline Bench`,
                      category: 'CHEST',
                      sets: 4,
                      repsTarget: '8-10',
                      restSeconds: 120,
                    },
                  ],
                },
              ],
            },
          },
        ],
      })
      .expect(201);

    const batch1Results = batch1Res.body.data.results as Array<{
      id: string;
      status: string;
      serverId?: string;
    }>;
    expect(batch1Results).toHaveLength(4);
    expect(batch1Results.every((r) => r.status === 'SYNCED')).toBe(true);

    const keptMeasServerId = batch1Results.find((r) => r.id === keepMeasId)?.serverId;
    const planServerId = batch1Results.find((r) => r.id === workoutPlanId)?.serverId;
    expect(keptMeasServerId).toEqual(expect.any(String));
    expect(planServerId).toEqual(expect.any(String));

    const sinceBeforeDelete = new Date().toISOString();
    await new Promise((resolve) => setTimeout(resolve, 25));

    // Replay duplicate clientSideIds + execute DELETE_RECORD
    const batch2Res = await request(app.getHttpServer())
      .post('/api/v1/sync/batch')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        mutations: [
          {
            id: keepMeasId,
            type: MutationType.CREATE_MEASUREMENT,
            timestamp: futureTimestamp,
            payload: {
              weightKg: 78.4,
            },
          },
          {
            id: workoutPlanId,
            type: MutationType.CREATE_WORKOUT_PLAN,
            timestamp: futureTimestamp,
            payload: {
              name: `${runPrefix} Hypertrophy Split`,
            },
          },
          {
            id: deleteMutId,
            type: MutationType.DELETE_RECORD,
            timestamp: new Date(Date.now() + 6000).toISOString(),
            payload: {
              entityType: 'MEASUREMENT',
              clientSideId: deleteMeasId,
            },
          },
        ],
      })
      .expect(201);

    const batch2Results = batch2Res.body.data.results as Array<{
      id: string;
      status: string;
      serverId?: string;
    }>;
    expect(batch2Results.find((r) => r.id === keepMeasId)).toMatchObject({
      status: 'ALREADY_SYNCED',
      serverId: keptMeasServerId,
    });
    expect(batch2Results.find((r) => r.id === workoutPlanId)).toMatchObject({
      status: 'ALREADY_SYNCED',
      serverId: planServerId,
    });
    expect(batch2Results.find((r) => r.id === deleteMutId)?.status).toBe('SYNCED');

    // Initial pull confirms active userProfile, measurements, and workoutPlans
    const fullPullRes = await request(app.getHttpServer())
      .get('/api/v1/sync/pull')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    const changes = fullPullRes.body.data.changes;
    expect(changes.userProfile).toMatchObject({
      id: userAId,
      heightCm: 181,
      sex: 'M',
      lifestyleMultiplier: 1.55,
    });
    expect(changes.measurements.some((m: any) => m.clientSideId === keepMeasId)).toBe(true);
    expect(changes.measurements.some((m: any) => m.clientSideId === deleteMeasId)).toBe(false);
    expect(changes.workoutPlans.some((p: any) => p.clientSideId === workoutPlanId)).toBe(true);

    // Delta pull since before delete confirms tombstone with deletedAt populated
    const deltaPullRes = await request(app.getHttpServer())
      .get(`/api/v1/sync/pull?since=${encodeURIComponent(sinceBeforeDelete)}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    const deletedMeasurement = deltaPullRes.body.data.changes.measurements.find(
      (m: any) => m.clientSideId === deleteMeasId,
    );
    expect(deletedMeasurement).toBeDefined();
    expect(deletedMeasurement.deletedAt).not.toBeNull();
  });

  it('Flow 7: GDPR Export & Account Delete (export-data -> delete account -> subsequent /users/me rejected)', async () => {
    const exportRes = await request(app.getHttpServer())
      .post('/api/v1/users/export-data')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ confirmPassword: password })
      .expect(201);

    expect(exportRes.body.data.profile.id).toBe(userAId);
    expect(exportRes.body.data.profile.email).toBe(userAEmail);
    expect(exportRes.body.data.settings.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(exportRes.body.data.measurements.length).toBeGreaterThanOrEqual(1);
    expect(exportRes.body.data.workoutPlans.length).toBeGreaterThanOrEqual(1);

    const deleteRes = await request(app.getHttpServer())
      .delete('/api/v1/users/account')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ confirmPassword: password })
      .expect(200);

    expect(deleteRes.body.data.success).toBe(true);

    // Subsequent authenticated request and refresh token exchange must be rejected
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refresh_token=${userARefreshToken}`)
      .expect(401);
  });
});
