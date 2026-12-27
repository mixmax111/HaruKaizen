import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import request from 'supertest';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { ExperienceMode, MutationType } from '@harukaizen/shared';
import { AppModule } from '../src/app.module.js';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UsersService } from '../src/users/users.service.js';
import { generateTotpCode } from '../src/auth/totp.util.js';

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
  let creaFoodId = '';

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

    app = moduleFixture.createNestApplication({ rawBody: true });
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
      if (creaFoodId) {
        await prisma.foodItem.deleteMany({ where: { id: creaFoodId } });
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
    expect(loginRes.body.data.user).toEqual({
      id: expect.any(String),
      email: userAEmail,
      role: 'USER',
    });
    expect(Object.keys(loginRes.body.data.user).sort()).toEqual(['email', 'id', 'role']);
    expect(loginRes.body.data.user.passwordHash).toBeUndefined();
    expect(loginRes.body.data.user.totpSecretEncrypted).toBeUndefined();
    expect(loginRes.body.data.user.totpRecoveryCodesHash).toBeUndefined();
    expect(loginRes.body.data.user.llmApiKey).toBeUndefined();
    const cookieRt = extractCookieValue(loginRes.headers['set-cookie'], 'refresh_token');
    expect(cookieRt).toBe(userARefreshToken);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    expect(meRes.body.data.email).toBe(userAEmail);
    expect(meRes.body.data.passwordHash).toBeUndefined();
    userAId = meRes.body.data.id;
    expect(loginRes.body.data.user.id).toBe(userAId);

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

  it('Flow 7: Nutrition V2/V3, CREA catalog, Hydration, 18 Micronutrients, Adaptive TDEE & Sync parity', async () => {
    const todayDate = new Date().toISOString().slice(0, 10);
    const yesterdayObj = new Date(Date.now() - 86_400_000);
    const yesterdayDate = yesterdayObj.toISOString().slice(0, 10);
    const creaSearchToken = `E2ECrea${runPrefix.slice(-6)}`;

    const creaFood = await prisma.foodItem.create({
      data: {
        name: `${creaSearchToken} Parmigiano CREA`,
        source: 'CREA_INRAN',
        externalId: `${runPrefix}_CREA_E2E`,
        isVerified: true,
        calories100g: 398,
        protein100g: 32.4,
        carbs100g: 0,
        fat100g: 29.7,
        fiber100g: 0,
        sodium100g: 650,
        servingSizeG: 20,
        micronutrients: {
          calciumMg: 1160,
          vitaminB12Mcg: 1.4,
          sodiumMg: 650,
          phosphorusMg: 680,
        },
      },
    });
    creaFoodId = creaFood.id;

    // 1. CREA food search + micronutrient exposure
    const searchRes = await request(app.getHttpServer())
      .get(`/api/v1/food/search?q=${encodeURIComponent(creaSearchToken)}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    const foundCrea = (searchRes.body.data as Array<{ id: string; source: string; micronutrients?: Record<string, number> }>).find(
      (f) => f.id === creaFoodId,
    );
    expect(foundCrea).toBeDefined();
    expect(foundCrea?.source).toBe('CREA_INRAN');
    expect(foundCrea?.micronutrients?.calciumMg).toBe(1160);

    // 2. Favorites CRUD lifecycle
    await request(app.getHttpServer())
      .post('/api/v1/nutrition/fast-log/favorites')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        foodItemId: creaFoodId,
        defaultQuantityG: 150,
        defaultMealType: 'LUNCH',
      })
      .expect(201);

    const favListRes = await request(app.getHttpServer())
      .get('/api/v1/nutrition/fast-log/favorites')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(
      (favListRes.body.data as Array<{ foodItemId: string }>).some((f) => f.foodItemId === creaFoodId),
    ).toBe(true);

    await request(app.getHttpServer())
      .delete(`/api/v1/nutrition/fast-log/favorites/${creaFoodId}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/nutrition/fast-log/favorites')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        foodItemId: creaFoodId,
        defaultQuantityG: 150,
        defaultMealType: 'LUNCH',
      })
      .expect(201);

    // 3. Log 150g yesterday -> recents -> copy-day to today -> verify micronutrient scaling & preservation
    await request(app.getHttpServer())
      .post('/api/v1/nutrition/logs')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        entryType: 'FOOD_ITEM',
        foodItemId: creaFoodId,
        quantityG: 150,
        loggedAt: `${yesterdayDate}T12:30:00.000Z`,
        mealType: 'LUNCH',
      })
      .expect(201);

    const recentsRes = await request(app.getHttpServer())
      .get('/api/v1/nutrition/fast-log/recents?limit=10')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(
      (recentsRes.body.data as Array<{ foodItemId?: string | null }>).some(
        (r) => r.foodItemId === creaFoodId,
      ),
    ).toBe(true);

    const copyDayRes = await request(app.getHttpServer())
      .post('/api/v1/nutrition/logs/copy-day')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        sourceDate: yesterdayDate,
        targetDate: todayDate,
      })
      .expect(201);
    expect(copyDayRes.body.data.copiedCount).toBeGreaterThanOrEqual(1);
    const copiedLog = (copyDayRes.body.data.logs as Array<{ micronutrientsConsumed?: Record<string, number> }>)[0];
    expect(copiedLog?.micronutrientsConsumed?.calciumMg).toBe(1740);
    expect(copiedLog?.micronutrientsConsumed?.sodiumMg).toBe(975);

    // 4. Configure V3 Day Cycling + custom 2800ml hydration target
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        dailyWaterTargetMl: 2800,
        targetModeSettings: {
          dayTypeCyclingEnabled: true,
          workoutDayCalorieDeltaPct: 12,
          restDayCalorieDeltaPct: -10,
          carbsModulationPriority: true,
          scheduledWorkoutDays: [1, 2, 3, 4, 5, 6, 7],
          autoDetectFromWorkoutLogs: true,
        },
      })
      .expect(200);

    // 5. Hydration POST + GET + DELETE
    await request(app.getHttpServer())
      .post('/api/v1/nutrition/hydration')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        amountMl: 500,
        loggedAt: `${todayDate}T10:00:00.000Z`,
      })
      .expect(201);

    const hyd750Res = await request(app.getHttpServer())
      .post('/api/v1/nutrition/hydration')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        amountMl: 750,
        loggedAt: `${todayDate}T11:00:00.000Z`,
      })
      .expect(201);
    const hyd750Id = hyd750Res.body.data?.data?.id ?? hyd750Res.body.data?.id;
    expect(hyd750Id).toEqual(expect.any(String));

    const hydGet1250 = await request(app.getHttpServer())
      .get(`/api/v1/nutrition/hydration?date=${todayDate}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(hydGet1250.body.data.totalMl).toBe(1250);
    expect(hydGet1250.body.data.targetMl).toBe(2800);

    await request(app.getHttpServer())
      .delete(`/api/v1/nutrition/hydration/${hyd750Id}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    // 6. Verify Nutrition Summary integrates V3 dayType, Hydration, and 18 Micronutrients
    const summaryRes = await request(app.getHttpServer())
      .get(`/api/v1/nutrition/summary?date=${todayDate}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    expect(summaryRes.body.data.targets.dayType).toBe('WORKOUT');
    expect(summaryRes.body.data.targets.isDayTypeModulated).toBe(true);
    expect(summaryRes.body.data.hydration.totalMl).toBe(500);
    expect(summaryRes.body.data.hydration.targetMl).toBe(2800);
    expect(summaryRes.body.data.micronutrients.items).toHaveLength(18);
    expect(summaryRes.body.data.micronutrients.trackedLogsCount).toBeGreaterThanOrEqual(1);
    const summaryCalcium = (
      summaryRes.body.data.micronutrients.items as Array<{ key: string; total: number }>
    ).find((i) => i.key === 'calciumMg');
    expect(summaryCalcium?.total).toBeGreaterThanOrEqual(1740);

    // 7. Seed 8 historical days via Sync for Adaptive TDEE V2 check-in -> ACCEPT
    const syncTs = new Date(Date.now() + 8000).toISOString();
    const adaptiveMutations: Array<Record<string, unknown>> = [];
    for (let offset = 8; offset >= 1; offset -= 1) {
      const dStr = new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
      adaptiveMutations.push({
        id: `${runPrefix}_tdee_w_${offset}`,
        type: MutationType.CREATE_MEASUREMENT,
        timestamp: syncTs,
        payload: {
          weightKg: Number((79.4 - (8 - offset) * 0.1).toFixed(1)),
          recordedAt: `${dStr}T08:00:00.000Z`,
        },
      });
      if (offset <= 7) {
        adaptiveMutations.push({
          id: `${runPrefix}_tdee_n_${offset}`,
          type: MutationType.CREATE_NUTRITION_LOG,
          timestamp: syncTs,
          payload: {
            entryType: 'QUICK_ADD',
            customFoodName: `${runPrefix} Daily Meal D${offset}`,
            loggedAt: `${dStr}T13:00:00.000Z`,
            caloriesConsumed: 2100,
            proteinConsumed: 155,
            carbsConsumed: 210,
            fatConsumed: 68,
          },
        });
      }
    }
    const hydSyncId = `${runPrefix}_hyd_sync`;
    adaptiveMutations.push({
      id: hydSyncId,
      type: MutationType.CREATE_HYDRATION_LOG,
      timestamp: syncTs,
      payload: {
        amountMl: 300,
        loggedAt: `${todayDate}T15:00:00.000Z`,
        notes: 'Sync bottle',
      },
    });

    const adaptiveBatchRes = await request(app.getHttpServer())
      .post('/api/v1/sync/batch')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ mutations: adaptiveMutations })
      .expect(201);
    expect(
      (adaptiveBatchRes.body.data.results as Array<{ status: string }>).every(
        (r) => r.status === 'SYNCED',
      ),
    ).toBe(true);

    const tdeeOverviewRes = await request(app.getHttpServer())
      .get('/api/v1/nutrition/adaptive-tdee?windowDays=14')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(tdeeOverviewRes.body.data.proposal.status).toBe('READY');
    expect(tdeeOverviewRes.body.data.proposal.canPropose).toBe(true);

    const checkInRes = await request(app.getHttpServer())
      .post('/api/v1/nutrition/adaptive-tdee/check-in')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ windowDays: 14, decision: 'ACCEPT' })
      .expect(201);
    expect(checkInRes.body.data.checkIn.decision).toBe('ACCEPTED');
    expect(checkInRes.body.data.activeAdaptiveTdeeKcal).toEqual(expect.any(Number));

    // Confirm Sync pull exposes hydrationLogs and dailyWaterTargetMl
    const pullHealthRes = await request(app.getHttpServer())
      .get('/api/v1/sync/pull')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(pullHealthRes.body.data.changes.settings.dailyWaterTargetMl).toBe(2800);
    expect(
      (pullHealthRes.body.data.changes.hydrationLogs as Array<{ clientSideId?: string }>).some(
        (h) => h.clientSideId === hydSyncId,
      ),
    ).toBe(true);
  });

  it('Flow 9: Sprint 8 Weekly Muscle Volume Heatmap (MEV/MAV/MRV), Supersets/Circuits & Sync parity', async () => {
    const exListRes = await request(app.getHttpServer())
      .get('/api/v1/exercises')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    const catalog = exListRes.body.data as Array<{
      id: string;
      name: string;
      primaryMuscleGroup?: string | null;
      secondaryMuscleGroups?: string[];
    }>;
    const bench =
      catalog.find((e) => e.name.toLowerCase().includes('panca piana')) ?? catalog[0];
    const row =
      catalog.find(
        (e) => e.id !== bench?.id && e.primaryMuscleGroup !== bench?.primaryMuscleGroup,
      ) ?? catalog[1];
    expect(bench).toBeDefined();
    expect(row).toBeDefined();

    // 1. Create WorkoutPlan with a valid 2-exercise SUPERSET + an invalid 1-exercise block (must auto-dissolve to STRAIGHT)
    const soloExtra = catalog.find((e) => e.id !== bench.id && e.id !== row.id) ?? bench;
    const planRes = await request(app.getHttpServer())
      .post('/api/v1/workout/plans')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        name: 'Sprint 8 Superset Plan',
        isActive: true,
        workoutDays: [
          {
            name: 'Giorno A Superset',
            orderIndex: 0,
            exercises: [
              {
                exerciseId: bench.id,
                orderIndex: 0,
                sets: 2,
                repsTarget: '8-10',
                restSeconds: 90,
                blockId: 'blk-superset-a',
                blockType: 'SUPERSET',
                blockPosition: 1,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 15,
              },
              {
                exerciseId: row.id,
                orderIndex: 1,
                sets: 2,
                repsTarget: '10-12',
                restSeconds: 90,
                blockId: 'blk-superset-a',
                blockType: 'SUPERSET',
                blockPosition: 2,
                roundRestSeconds: 120,
                intraBlockRestSeconds: 15,
              },
              {
                exerciseId: soloExtra.id,
                orderIndex: 2,
                sets: 2,
                repsTarget: '12',
                restSeconds: 60,
                blockId: 'blk-orphan-solo',
                blockType: 'SUPERSET',
                blockPosition: 1,
                roundRestSeconds: 90,
              },
            ],
          },
        ],
      })
      .expect(201);

    const createdDayExercises = planRes.body.data.workoutDays[0].exercises as Array<{
      blockId: string | null;
      blockType: string;
      blockPosition: number | null;
      roundRestSeconds: number | null;
      intraBlockRestSeconds: number | null;
    }>;
    expect(createdDayExercises[0].blockType).toBe('SUPERSET');
    expect(createdDayExercises[0].blockId).toBe('blk-superset-a');
    expect(createdDayExercises[0].roundRestSeconds).toBe(120);
    expect(createdDayExercises[0].intraBlockRestSeconds).toBe(15);
    expect(createdDayExercises[1].blockType).toBe('SUPERSET');
    expect(createdDayExercises[1].blockPosition).toBe(2);
    // 1-exercise orphan block auto-dissolved to STRAIGHT
    expect(createdDayExercises[2].blockType).toBe('STRAIGHT');
    expect(createdDayExercises[2].blockId).toBeNull();

    // 2. Start WorkoutLog, add exercises, commit working + warmup sets, test Undo DELETE, skip, reorder & finish
    const startRes = await request(app.getHttpServer())
      .post('/api/v1/workout/logs/start')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        planId: planRes.body.data.id,
        dayNameSnapshot: 'Giorno A Superset',
        date: new Date().toISOString(),
      })
      .expect(201);
    const logId = startRes.body.data.id as string;

    const exARes = await request(app.getHttpServer())
      .post(`/api/v1/workout/logs/${logId}/exercises`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        exerciseId: bench.id,
        exerciseNameSnapshot: bench.name,
        orderIndex: 0,
        blockId: 'blk-live-a',
        blockType: 'SUPERSET',
        blockPosition: 1,
        roundRestSeconds: 120,
        intraBlockRestSeconds: 15,
      })
      .expect(201);
    const exAId = exARes.body.data.id as string;

    const exBRes = await request(app.getHttpServer())
      .post(`/api/v1/workout/logs/${logId}/exercises`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        exerciseId: row.id,
        exerciseNameSnapshot: row.name,
        orderIndex: 1,
        blockId: 'blk-live-a',
        blockType: 'SUPERSET',
        blockPosition: 2,
        roundRestSeconds: 120,
        intraBlockRestSeconds: 15,
      })
      .expect(201);
    const exBId = exBRes.body.data.id as string;

    // Warmup set (excluded from heatmap)
    await request(app.getHttpServer())
      .post(`/api/v1/workout/logs/exercises/${exAId}/sets`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        orderIndex: 1,
        setOrder: 1,
        setType: 'WARMUP',
        weightKg: 40,
        repsCompleted: 10,
        clientSideId: randomUUID(),
      })
      .expect(201);

    // Working set logged then undone via DELETE
    const undoClientId = randomUUID();
    const undoSetRes = await request(app.getHttpServer())
      .post(`/api/v1/workout/logs/exercises/${exAId}/sets`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        orderIndex: 2,
        setOrder: 2,
        setType: 'WORKING',
        weightKg: 80,
        repsCompleted: 8,
        clientSideId: undoClientId,
      })
      .expect(201);
    await request(app.getHttpServer())
      .delete(`/api/v1/workout/logs/exercises/${exAId}/sets/${undoSetRes.body.data.id}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    // Two working sets on A1 and one working set on A2
    for (let i = 0; i < 2; i += 1) {
      await request(app.getHttpServer())
        .post(`/api/v1/workout/logs/exercises/${exAId}/sets`)
        .set('Authorization', `Bearer ${userAAccessToken}`)
        .send({
          orderIndex: i + 2,
          setOrder: i + 2,
          setType: 'WORKING',
          weightKg: 80,
          repsCompleted: 8,
          clientSideId: randomUUID(),
        })
        .expect(201);
    }
    await request(app.getHttpServer())
      .post(`/api/v1/workout/logs/exercises/${exBId}/sets`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        orderIndex: 1,
        setOrder: 1,
        setType: 'WORKING',
        weightKg: 60,
        repsCompleted: 10,
        clientSideId: randomUUID(),
      })
      .expect(201);

    // Skip toggle on/off & reorder
    await request(app.getHttpServer())
      .patch(`/api/v1/workout/logs/exercises/${exBId}/skip`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ isSkipped: true })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/workout/logs/exercises/${exBId}/skip`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ isSkipped: false })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/workout/logs/${logId}/exercises/reorder`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        exercises: [
          {
            id: exBId,
            orderIndex: 0,
            blockId: 'blk-live-a',
            blockType: 'SUPERSET',
            blockPosition: 1,
            roundRestSeconds: 120,
            intraBlockRestSeconds: 15,
          },
          {
            id: exAId,
            orderIndex: 1,
            blockId: 'blk-live-a',
            blockType: 'SUPERSET',
            blockPosition: 2,
            roundRestSeconds: 120,
            intraBlockRestSeconds: 15,
          },
        ],
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/workout/logs/${logId}/finish`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(201);

    // 3. Weekly Muscle Volume Heatmap (13 groups, fractional sets, warmup excluded, dual camel/snake aliases)
    const heatmapRes = await request(app.getHttpServer())
      .get('/api/v1/workout/volume/heatmap?weeks=1')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    const muscles = heatmapRes.body.data.muscles as Array<{
      muscleGroup: string;
      muscle_group: string;
      effectiveSets: number;
      effective_sets: number;
      primarySets: number;
      secondarySets: number;
    }>;
    expect(muscles).toHaveLength(13);
    const benchMuscle = muscles.find((m) => m.muscleGroup === bench.primaryMuscleGroup);
    expect(benchMuscle).toBeDefined();
    expect(benchMuscle?.muscle_group).toBe(bench.primaryMuscleGroup);
    expect(benchMuscle?.effectiveSets).toBe(benchMuscle?.effective_sets);
    expect(benchMuscle?.primarySets).toBeGreaterThanOrEqual(2);
    expect(
      (heatmapRes.body.data.macroSummary as Array<{ macroCategory: string }>).map(
        (m) => m.macroCategory,
      ),
    ).toEqual(expect.arrayContaining(['CHEST', 'BACK', 'LEGS', 'SHOULDERS', 'ARMS', 'CORE']));

    // 4. Threshold validation (MEV > MRV rejected 400) + 3-tier override + DELETE reset
    await request(app.getHttpServer())
      .put('/api/v1/workout/volume/thresholds')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        thresholds: [{ muscleGroup: 'CHEST', mev: 20, mavMin: 12, mavMax: 16, mrv: 10 }],
      })
      .expect(400);

    await request(app.getHttpServer())
      .put('/api/v1/workout/volume/thresholds')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        thresholds: [{ muscleGroup: 'CHEST', mev: 2, mavMin: 8, mavMax: 14, mrv: 18 }],
      })
      .expect(200);

    const customHeatmap = await request(app.getHttpServer())
      .get('/api/v1/workout/volume/heatmap?weeks=1')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    const chestCustom = (
      customHeatmap.body.data.muscles as Array<{
        muscleGroup: string;
        thresholdSource: string;
        thresholds: { mev: number };
      }>
    ).find((m) => m.muscleGroup === 'CHEST');
    expect(chestCustom?.thresholdSource).toBe('USER');
    expect(chestCustom?.thresholds.mev).toBe(2);

    await request(app.getHttpServer())
      .delete('/api/v1/workout/volume/thresholds/CHEST')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    // 5. Sync Batch & Pull parity for UPSERT_MUSCLE_THRESHOLD and superset CREATE_WORKOUT_LOG
    const thrSyncId = randomUUID();
    const logSyncId = randomUUID();
    const syncTs = new Date().toISOString();
    const batchRes = await request(app.getHttpServer())
      .post('/api/v1/sync/batch')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({
        mutations: [
          {
            id: thrSyncId,
            type: MutationType.UPSERT_MUSCLE_THRESHOLD,
            timestamp: syncTs,
            payload: {
              muscleGroup: 'LATS',
              mesocycleKey: 'meso-e2e',
              mev: 6,
              mavMin: 10,
              mavMax: 16,
              mrv: 22,
            },
          },
          {
            id: logSyncId,
            type: MutationType.CREATE_WORKOUT_LOG,
            timestamp: syncTs,
            payload: {
              clientSideId: logSyncId,
              dayNameSnapshot: 'Sync Superset Session',
              date: syncTs,
              finishedAt: syncTs,
              exercises: [
                {
                  exerciseId: bench.id,
                  exerciseNameSnapshot: bench.name,
                  orderIndex: 0,
                  blockId: 'sync-blk-1',
                  blockType: 'SUPERSET',
                  blockPosition: 1,
                  roundRestSeconds: 90,
                  sets: [{ orderIndex: 1, setOrder: 1, setType: 'WORKING', weightKg: 70, repsCompleted: 8 }],
                },
                {
                  exerciseId: row.id,
                  exerciseNameSnapshot: row.name,
                  orderIndex: 1,
                  blockId: 'sync-blk-1',
                  blockType: 'SUPERSET',
                  blockPosition: 2,
                  roundRestSeconds: 90,
                  sets: [{ orderIndex: 1, setOrder: 1, setType: 'WORKING', weightKg: 55, repsCompleted: 10 }],
                },
              ],
            },
          },
        ],
      })
      .expect(201);
    expect(
      (batchRes.body.data.results as Array<{ status: string }>).every(
        (r) => r.status === 'SYNCED',
      ),
    ).toBe(true);

    const pullRes = await request(app.getHttpServer())
      .get('/api/v1/sync/pull')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(
      (
        pullRes.body.data.changes.muscleVolumeThresholds as Array<{
          muscleGroup?: string;
          mesocycleKey?: string;
        }>
      ).some((t) => t.muscleGroup === 'LATS' && t.mesocycleKey === 'meso-e2e'),
    ).toBe(true);
    expect(
      (pullRes.body.data.changes.workoutLogs as Array<{ clientSideId?: string }>).some(
        (l) => l.clientSideId === logSyncId,
      ),
    ).toBe(true);
  });

  it('Flow 10: Wearables Bridge (HMAC webhook, replay/invalid 401, CSV/JSON/TCX/XXE import, weight dedup, sync pagination, Anti-Double-Counting)', async () => {
    const todayDate = new Date().toISOString().slice(0, 10);

    // 1. Connection creation exposes initial secret once, second GET hides it
    const conn1 = await request(app.getHttpServer())
      .get('/api/v1/wearables/connection')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    const userToken = conn1.body.data.userToken as string;
    const initialSecret = conn1.body.data.webhookSecret as string;
    expect(userToken).toBeTruthy();
    expect(initialSecret).toMatch(/^[a-f0-9]{64}$/);

    const conn2 = await request(app.getHttpServer())
      .get('/api/v1/wearables/connection')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(conn2.body.data.hasSecret).toBe(true);
    expect(conn2.body.data.webhookSecret).toBeNull();

    // 2. Rotate secret
    const rot = await request(app.getHttpServer())
      .post('/api/v1/wearables/connection/rotate')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(201);
    const rotatedSecret = rot.body.data.webhookSecret as string;
    expect(rotatedSecret).toMatch(/^[a-f0-9]{64}$/);
    expect(rotatedSecret).not.toBe(initialSecret);

    // 3. Switch user to ACTIVE calorie mode & snapshot nutrition summary BEFORE wearable activeCalories
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ calorieBalanceMode: 'ACTIVE', burnedCalorieRecoveryPct: 100 })
      .expect(200);

    const summaryBefore = await request(app.getHttpServer())
      .get(`/api/v1/nutrition/summary?date=${todayDate}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    const webhookPayload = JSON.stringify({
      date: todayDate,
      externalId: `${runPrefix}_wh_1`,
      steps: 10420,
      sleepMinutes: 455,
      restingHeartRateBpm: 52,
      hrvMs: 68.5,
      hrvType: 'RMSSD',
      activeCaloriesKcal: 650,
    });
    const freshTs = String(Math.floor(Date.now() / 1000));
    const staleTs = String(Math.floor((Date.now() - 10 * 60 * 1000) / 1000));
    const validSig = `sha256=${createHmac('sha256', rotatedSecret).update(`${freshTs}.${webhookPayload}`).digest('hex')}`;
    const staleSig = `sha256=${createHmac('sha256', rotatedSecret).update(`${staleTs}.${webhookPayload}`).digest('hex')}`;

    // Missing headers -> 401
    await request(app.getHttpServer())
      .post(`/api/v1/wearables/webhook/${userToken}`)
      .set('Content-Type', 'application/json')
      .send(webhookPayload)
      .expect(401);

    // Invalid signature -> 401
    await request(app.getHttpServer())
      .post(`/api/v1/wearables/webhook/${userToken}`)
      .set('Content-Type', 'application/json')
      .set('X-Timestamp', freshTs)
      .set('X-Signature-256', `sha256=${'0'.repeat(64)}`)
      .send(webhookPayload)
      .expect(401);

    // Tampered timestamp with original signature -> 401
    await request(app.getHttpServer())
      .post(`/api/v1/wearables/webhook/${userToken}`)
      .set('Content-Type', 'application/json')
      .set('X-Timestamp', String(Number(freshTs) + 1))
      .set('X-Signature-256', validSig)
      .send(webhookPayload)
      .expect(401);

    // Expired timestamp -> 401
    await request(app.getHttpServer())
      .post(`/api/v1/wearables/webhook/${userToken}`)
      .set('Content-Type', 'application/json')
      .set('X-Timestamp', staleTs)
      .set('X-Signature-256', staleSig)
      .send(webhookPayload)
      .expect(401);

    // Valid webhook -> 202 imported
    const whOk = await request(app.getHttpServer())
      .post(`/api/v1/wearables/webhook/${userToken}`)
      .set('Content-Type', 'application/json')
      .set('X-Timestamp', freshTs)
      .set('X-Signature-256', validSig)
      .send(webhookPayload)
      .expect(202);
    expect(whOk.body.data.accepted).toBe(true);
    expect(whOk.body.data.imported).toBe(1);
    expect(whOk.body.data.skipped_duplicates).toBe(0);

    // Replay same payload -> 202 skipped duplicate
    const whReplay = await request(app.getHttpServer())
      .post(`/api/v1/wearables/webhook/${userToken}`)
      .set('Content-Type', 'application/json')
      .set('X-Timestamp', freshTs)
      .set('X-Signature-256', validSig)
      .send(webhookPayload)
      .expect(202);
    expect(whReplay.body.data.imported).toBe(0);
    expect(whReplay.body.data.skipped_duplicates).toBe(1);

    // Anti-Double-Counting: wearable activeCaloriesKcal MUST NOT change nutrition summary budget
    const summaryAfter = await request(app.getHttpServer())
      .get(`/api/v1/nutrition/summary?date=${todayDate}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(summaryAfter.body.data.burnedCalories).toEqual(summaryBefore.body.data.burnedCalories);
    expect(summaryAfter.body.data.targets.calories).toEqual(summaryBefore.body.data.targets.calories);

    // 4. Import Garmin CSV + duplicate re-import
    const csvContent = [
      'date,steps,sleep,resting_hr,hrv_rmssd,active_calories,external_id',
      `2026-08-10,8500,420,54,61,${320},${runPrefix}_csv_1`,
      'bad-date,1000,400,55,60,200,bad_row',
    ].join('\n');

    const csvImport1 = await request(app.getHttpServer())
      .post('/api/v1/wearables/import')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .attach('file', Buffer.from(csvContent, 'utf8'), { filename: 'garmin.csv', contentType: 'text/csv' })
      .expect(201);
    expect(csvImport1.body.data.imported).toBe(1);
    expect(csvImport1.body.data.failed).toBe(1);
    expect(csvImport1.body.data.errors.length).toBeGreaterThanOrEqual(1);

    const csvImport2 = await request(app.getHttpServer())
      .post('/api/v1/wearables/import')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .attach('file', Buffer.from(csvContent, 'utf8'), { filename: 'garmin.csv', contentType: 'text/csv' })
      .expect(201);
    expect(csvImport2.body.data.imported).toBe(0);
    expect(csvImport2.body.data.skipped_duplicates).toBe(1);

    // 5. XXE-safe TCX XML import (rejects DOCTYPE, accepts clean TCX)
    const xxeTcx = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><TrainingCenterDatabase/>`;
    await request(app.getHttpServer())
      .post('/api/v1/wearables/import')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ filename: 'evil.tcx', format: 'tcx', content: xxeTcx })
      .expect(400);

    const cleanTcx = `<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity Sport="Running"><Id>2026-08-11T07:00:00Z</Id><Lap StartTime="2026-08-11T07:00:00Z"><Calories>410</Calories></Lap></Activity></Activities></TrainingCenterDatabase>`;
    const tcxOk = await request(app.getHttpServer())
      .post('/api/v1/wearables/import')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ filename: 'run.tcx', format: 'tcx', content: cleanTcx })
      .expect(201);
    expect(tcxOk.body.data.imported).toBe(1);

    // 6. Temporal weight dedup: MANUAL measurement wins within ±15 min & <0.1 kg
    await prisma.measurement.create({
      data: {
        userId: userAId,
        weightKg: 79.2,
        source: 'MANUAL',
        recordedAt: new Date('2026-08-15T00:00:00.000Z'),
        measuredAt: new Date('2026-08-15T07:05:00.000Z'),
      },
    });
    const dupWeightJson = JSON.stringify([
      {
        date: '2026-08-15',
        externalId: `${runPrefix}_wdup_1`,
        weightKg: 79.24,
        measuredAt: '2026-08-15T07:10:00.000Z',
      },
    ]);
    const wDupRes = await request(app.getHttpServer())
      .post('/api/v1/wearables/import')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ filename: 'weights.json', format: 'json', content: dupWeightJson })
      .expect(201);
    expect(wDupRes.body.data.imported).toBe(0);
    expect(wDupRes.body.data.skipped_duplicates).toBe(1);

    // 7. Paginated pull sync strictly returns server-side sources
    const page1 = await request(app.getHttpServer())
      .get('/api/v1/wearables/sync?limit=1')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(page1.body.data.records).toHaveLength(1);
    expect(page1.body.data.next_cursor).toBeTruthy();
    expect(page1.body.data.server_time).toBeTruthy();
    const rec1 = page1.body.data.records[0] as { id: string; source: string };
    expect(['GARMIN_WEBHOOK', 'GARMIN_CSV', 'GARMIN_JSON', 'GARMIN_TCX', 'OPEN_WEARABLES']).toContain(rec1.source);

    const page2 = await request(app.getHttpServer())
      .get(`/api/v1/wearables/sync?limit=1&cursor=${encodeURIComponent(page1.body.data.next_cursor as string)}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(page2.body.data.records).toHaveLength(1);
    expect(page2.body.data.records[0].id).not.toBe(rec1.id);

    // 8. Daily endpoint returns mandatory Anti-Double-Counting disclaimer
    const dailyRes = await request(app.getHttpServer())
      .get(`/api/v1/wearables/daily?from=2026-08-01&to=${todayDate}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(dailyRes.body.data.activeCaloriesDisclaimer).toContain(
      'Solo informativo — non sommato al bilancio calorico',
    );
    expect(dailyRes.body.data.latest.steps).toBe(10420);
    expect(dailyRes.body.data.latest.hrv.type).toBe('RMSSD');
    expect(dailyRes.body.data.latest.hrv.ms).toBe(68.5);
    expect(dailyRes.body.data.latest.activeCalories.includedInCalorieBalance).toBe(false);
  });

  it('Flow 11: Sprint 11 2FA TOTP, Personal API Tokens/MCP (read-only + IDOR) & Admin RBAC', async () => {
    // 1. 2FA TOTP lifecycle
    const initialStatus = await request(app.getHttpServer())
      .get('/api/v1/auth/2fa/status')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(initialStatus.body.data.enabled).toBe(false);

    const setupRes = await request(app.getHttpServer())
      .post('/api/v1/auth/2fa/setup')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(201);
    const { secret, otpauthUrl } = setupRes.body.data as { secret: string; otpauthUrl: string };
    expect(secret).toBeTruthy();
    expect(otpauthUrl).toContain('otpauth://totp/');

    const enableCode = generateTotpCode(secret, Date.now());
    const enableRes = await request(app.getHttpServer())
      .post('/api/v1/auth/2fa/enable')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ code: enableCode })
      .expect(200);
    expect(enableRes.body.data.enabled).toBe(true);
    const recoveryCodes = enableRes.body.data.recoveryCodes as string[];
    expect(recoveryCodes).toHaveLength(8);

    // Users/me never leaks encrypted TOTP secret or recovery hashes
    const meWith2fa = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(meWith2fa.body.data.totpEnabled).toBe(true);
    expect(meWith2fa.body.data.totpSecretEncrypted).toBeUndefined();
    expect(meWith2fa.body.data.totpRecoveryCodesHash).toBeUndefined();

    // Login without TOTP returns challenge
    const challengeAltcha = await fetchSolvedAltcha();
    const loginChallengeRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: userAEmail,
        password,
        altchaPayload: challengeAltcha,
      })
      .expect(200);
    expect(loginChallengeRes.body.data.requiresTwoFactor).toBe(true);
    const twoFactorToken = loginChallengeRes.body.data.twoFactorToken as string;
    expect(twoFactorToken).toBeTruthy();

    // Pre-2FA challenge token must never grant access to protected routes
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${twoFactorToken}`)
      .expect(401);

    // Invalid code rejected with structured INVALID_2FA_CODE
    const invalidCodeRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login/2fa')
      .send({ twoFactorToken, code: '000000' })
      .expect(401);
    expect(invalidCodeRes.body.error.code).toBe('HTTP_401');
    expect(invalidCodeRes.body.error.errorCode).toBe('INVALID_2FA_CODE');

    // Whitespace-only code bypasses @IsNotEmpty and returns INVALID_2FA_CODE
    const whitespaceCodeRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login/2fa')
      .send({ twoFactorToken, code: '   ' })
      .expect(401);
    expect(whitespaceCodeRes.body.error.code).toBe('HTTP_401');
    expect(whitespaceCodeRes.body.error.errorCode).toBe('INVALID_2FA_CODE');

    // Replaying the TOTP step used during enable must fail with INVALID_2FA_CODE
    const totpReplayRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login/2fa')
      .send({ twoFactorToken, code: enableCode })
      .expect(401);
    expect(totpReplayRes.body.error.code).toBe('HTTP_401');
    expect(totpReplayRes.body.error.errorCode).toBe('INVALID_2FA_CODE');

    // Malformed twoFactorToken rejected with EXPIRED_2FA_TOKEN
    const malformedTokenRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login/2fa')
      .send({ twoFactorToken: 'not-a-valid-jwt', code: '123456' })
      .expect(401);
    expect(malformedTokenRes.body.error.code).toBe('HTTP_401');
    expect(malformedTokenRes.body.error.errorCode).toBe('EXPIRED_2FA_TOKEN');

    // Single-use recovery code succeeds and returns sanitized user
    const usedRecovery = recoveryCodes[0];
    const login2faOk = await request(app.getHttpServer())
      .post('/api/v1/auth/login/2fa')
      .send({ twoFactorToken, code: usedRecovery })
      .expect(200);
    expect(login2faOk.body.data.accessToken).toEqual(expect.any(String));
    expect(login2faOk.body.data.refreshToken).toEqual(expect.any(String));
    expect(login2faOk.body.data.user).toEqual({
      id: userAId,
      email: userAEmail,
      role: 'USER',
    });
    expect(Object.keys(login2faOk.body.data.user).sort()).toEqual(['email', 'id', 'role']);
    expect(login2faOk.body.data.user.passwordHash).toBeUndefined();
    expect(login2faOk.body.data.user.totpSecretEncrypted).toBeUndefined();
    expect(login2faOk.body.data.user.totpRecoveryCodesHash).toBeUndefined();
    expect(login2faOk.body.data.user.llmApiKey).toBeUndefined();

    // Replaying the exact same twoFactorToken (even with an unused recovery code) must fail with EXPIRED_2FA_TOKEN
    const reusedTokenRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login/2fa')
      .send({ twoFactorToken, code: recoveryCodes[2] })
      .expect(401);
    expect(reusedTokenRes.body.error.code).toBe('HTTP_401');
    expect(reusedTokenRes.body.error.errorCode).toBe('EXPIRED_2FA_TOKEN');

    // Replaying same recovery code must fail with INVALID_2FA_CODE
    const replayAltcha = await fetchSolvedAltcha();
    const replayChallenge = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: userAEmail,
        password,
        altchaPayload: replayAltcha,
      })
      .expect(200);
    const reusedRecoveryRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login/2fa')
      .send({
        twoFactorToken: replayChallenge.body.data.twoFactorToken,
        code: usedRecovery,
      })
      .expect(401);
    expect(reusedRecoveryRes.body.error.code).toBe('HTTP_401');
    expect(reusedRecoveryRes.body.error.errorCode).toBe('INVALID_2FA_CODE');

    // Inline recovery code login returns sanitized user without sensitive fields
    const inlineAltcha = await fetchSolvedAltcha();
    const inlineLoginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: userAEmail,
        password,
        recoveryCode: recoveryCodes[3],
        altchaPayload: inlineAltcha,
      })
      .expect(200);
    expect(inlineLoginRes.body.data.accessToken).toEqual(expect.any(String));
    expect(inlineLoginRes.body.data.refreshToken).toEqual(expect.any(String));
    expect(inlineLoginRes.body.data.user).toEqual({
      id: userAId,
      email: userAEmail,
      role: 'USER',
    });
    expect(Object.keys(inlineLoginRes.body.data.user).sort()).toEqual(['email', 'id', 'role']);
    expect(inlineLoginRes.body.data.user.passwordHash).toBeUndefined();
    expect(inlineLoginRes.body.data.user.totpSecretEncrypted).toBeUndefined();
    expect(inlineLoginRes.body.data.user.totpRecoveryCodesHash).toBeUndefined();
    expect(inlineLoginRes.body.data.user.llmApiKey).toBeUndefined();

    // Disable 2FA using password + second unused recovery code
    await request(app.getHttpServer())
      .post('/api/v1/auth/2fa/disable')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ password, code: recoveryCodes[1] })
      .expect(200);
    const afterDisable = await request(app.getHttpServer())
      .get('/api/v1/auth/2fa/status')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    expect(afterDisable.body.data.enabled).toBe(false);
    expect(afterDisable.body.data.remainingRecoveryCodes).toBe(0);

    // 2. Personal API Tokens (hk_pat_*) & Read-Only MCP
    const createTokRes = await request(app.getHttpServer())
      .post('/api/v1/tokens')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ name: 'Claude Desktop E2E', scopes: ['mcp:read'], expiresInDays: 30 })
      .expect(201);
    const createdTokenId = createTokRes.body.data.id as string;
    const rawPat = createTokRes.body.data.token as string;
    expect(rawPat.startsWith('hk_pat_')).toBe(true);

    const listTokRes = await request(app.getHttpServer())
      .get('/api/v1/tokens')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);
    const listedToken = (listTokRes.body.data as Array<Record<string, unknown>>).find(
      (t) => t.id === createdTokenId,
    );
    expect(listedToken).toBeTruthy();
    expect(listedToken?.tokenHash).toBeUndefined();
    expect(listedToken?.token).toBeUndefined();

    // MCP initialize
    const mcpInit = await request(app.getHttpServer())
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${rawPat}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
      .expect(200);
    expect(mcpInit.body.data.result.protocolVersion).toBe('2025-03-26');

    // MCP tools/list -> 5 read-only tools
    const mcpList = await request(app.getHttpServer())
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${rawPat}`)
      .send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
      .expect(200);
    const tools = mcpList.body.data.result.tools as Array<{
      name: string;
      annotations: { readOnlyHint: boolean };
    }>;
    expect(tools).toHaveLength(5);
    expect(tools.every((t) => t.annotations.readOnlyHint === true)).toBe(true);

    // MCP tools/call -> sanitized payload
    const mcpCall = await request(app.getHttpServer())
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${rawPat}`)
      .send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_wellness_summary', arguments: { days: 7 } },
      })
      .expect(200);
    const callText = mcpCall.body.data.result.content[0].text as string;
    expect(callText).not.toContain('passwordHash');
    expect(callText).not.toContain('totpSecretEncrypted');
    expect(callText).not.toContain('tokenHash');

    // MCP unknown / mutating method -> -32601
    const mcpMut = await request(app.getHttpServer())
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${rawPat}`)
      .send({ jsonrpc: '2.0', id: 4, method: 'tools/delete_all' })
      .expect(200);
    expect(mcpMut.body.data.error.code).toBe(-32601);

    // IDOR: User B cannot revoke User A's token
    await request(app.getHttpServer())
      .delete(`/api/v1/tokens/${createdTokenId}`)
      .set('Authorization', `Bearer ${userBAccessToken}`)
      .expect(403);

    // Owner revokes token -> immediate 401 on MCP
    await request(app.getHttpServer())
      .delete(`/api/v1/tokens/${createdTokenId}`)
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${rawPat}`)
      .send({ jsonrpc: '2.0', id: 5, method: 'tools/list' })
      .expect(401);

    // 3. Admin RBAC: regular USER gets 403, promoted ADMIN gets 200
    await request(app.getHttpServer())
      .get('/api/v1/admin/system')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .expect(403);

    const userBRecord = await prisma.user.findUnique({ where: { email: userBEmail } });
    expect(userBRecord).toBeTruthy();
    await prisma.user.update({
      where: { id: userBRecord!.id },
      data: { role: 'ADMIN' },
    });
    try {
      const adminAltcha = await fetchSolvedAltcha();
      const adminLogin = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: userBEmail,
          password,
          altchaPayload: adminAltcha,
        })
        .expect(200);
      const adminToken = adminLogin.body.data.accessToken as string;
      const diagRes = await request(app.getHttpServer())
        .get('/api/v1/admin/system')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(diagRes.body.data.version).toBe('1.0.0-rc1');
      expect(diagRes.body.data.database.status).toBe('ok');
      expect(diagRes.body.data.database.counts.users).toBeGreaterThanOrEqual(2);
      expect(diagRes.body.data.runtime.nodeVersion).toBeTruthy();
    } finally {
      await prisma.user.update({
        where: { id: userBRecord!.id },
        data: { role: 'USER' },
      });
    }
  });

  it('Flow 8: GDPR Export & Account Delete (export-data -> delete account -> subsequent /users/me rejected)', async () => {
    const exportRes = await request(app.getHttpServer())
      .post('/api/v1/users/export-data')
      .set('Authorization', `Bearer ${userAAccessToken}`)
      .send({ confirmPassword: password })
      .expect(201);

    expect(exportRes.body.data.exportMetadata.version).toBe('1.0.0-rc1');
    expect(exportRes.body.data.profile.id).toBe(userAId);
    expect(exportRes.body.data.profile.email).toBe(userAEmail);
    expect(exportRes.body.data.profile.totpSecretEncrypted).toBeUndefined();
    expect(exportRes.body.data.profile.totpRecoveryCodesHash).toBeUndefined();
    expect(exportRes.body.data.settings.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(exportRes.body.data.settings.dailyWaterTargetMl).toBe(2800);
    expect(exportRes.body.data.measurements.length).toBeGreaterThanOrEqual(1);
    expect(exportRes.body.data.workoutPlans.length).toBeGreaterThanOrEqual(1);
    expect(exportRes.body.data.hydrationLogs.length).toBeGreaterThanOrEqual(1);
    expect(exportRes.body.data.favoriteFoods.length).toBeGreaterThanOrEqual(1);
    expect(exportRes.body.data.adaptiveCheckIns.length).toBeGreaterThanOrEqual(1);
    expect(exportRes.body.data.dailyBiometrics.length).toBeGreaterThanOrEqual(1);
    expect(exportRes.body.data.biometricSamples.length).toBeGreaterThanOrEqual(1);
    expect(exportRes.body.data.wearableConnection.encryptedWebhookSecret).toBeUndefined();
    expect(Array.isArray(exportRes.body.data.personalApiTokens)).toBe(true);
    for (const tok of exportRes.body.data.personalApiTokens as Array<Record<string, unknown>>) {
      expect(tok.tokenHash).toBeUndefined();
    }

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
