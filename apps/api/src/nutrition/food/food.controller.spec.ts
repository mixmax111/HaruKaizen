import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication, ExecutionContext, ValidationPipe } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import request from 'supertest';
import { FoodController } from './food.controller.js';
import { FoodService } from './food.service.js';
import { FoodAggregatorService } from './food-aggregator.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import type { JwtPayload } from '../../auth/strategies/jwt.strategy.js';

describe('FoodController — NEW-01 JwtPayload.sub & Ownership Isolation Spec', () => {
  const userA: JwtPayload = {
    sub: 'user-a-uuid',
    email: 'usera@harukaizen.dev',
    role: 'USER',
  };
  const userB: JwtPayload = {
    sub: 'user-b-uuid',
    email: 'userb@harukaizen.dev',
    role: 'USER',
  };

  describe('Controller Guard & user.sub Delegation', () => {
    let controller: FoodController;
    let mockFoodService: {
      findByBarcode: ReturnType<typeof vi.fn>;
      search: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      copyOnWrite: ReturnType<typeof vi.fn>;
      restoreOriginal: ReturnType<typeof vi.fn>;
      syncProviderReference: ReturnType<typeof vi.fn>;
      findById: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
      mockFoodService = {
        findByBarcode: vi.fn().mockResolvedValue({ id: 'food-1' }),
        search: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ status: 'APPLIED', data: { id: 'food-1' } }),
        copyOnWrite: vi.fn().mockResolvedValue({ status: 'APPLIED', data: { id: 'cow-1' } }),
        restoreOriginal: vi.fn().mockResolvedValue({ success: true }),
        syncProviderReference: vi.fn().mockResolvedValue({ id: 'ref-1' }),
        findById: vi.fn().mockResolvedValue({ id: 'food-1' }),
      };

      controller = new FoodController(mockFoodService as unknown as FoodService);
    });

    it('applies JwtAuthGuard at controller level', () => {
      const classGuards = Reflect.getMetadata('__guards__', FoodController) || [];
      expect(classGuards).toContain(JwtAuthGuard);
    });

    it('propagates user.sub (not user.id) across all endpoints', async () => {
      await controller.getByBarcode('8001234567890', userA);
      expect(mockFoodService.findByBarcode).toHaveBeenCalledWith('8001234567890', userA.sub);

      await controller.getByBarcode('8001234567890', undefined);
      expect(mockFoodService.findByBarcode).toHaveBeenCalledWith('8001234567890', undefined);

      const createDto = {
        name: 'Avena Privata',
        calories100g: 370,
        protein100g: 13,
        carbs100g: 60,
        fat100g: 7,
      };
      await controller.create(userA, createDto);
      expect(mockFoodService.create).toHaveBeenCalledWith(userA.sub, createDto);

      const updateDto = { calories100g: 380 };
      await controller.copyOnWrite(userA, 'food-global-1', updateDto);
      expect(mockFoodService.copyOnWrite).toHaveBeenCalledWith(userA.sub, 'food-global-1', updateDto);

      await controller.restoreOriginal(userA, 'food-cow-1');
      expect(mockFoodService.restoreOriginal).toHaveBeenCalledWith(userA.sub, 'food-cow-1');

      const syncDto = { source: 'OPEN_FOOD_FACTS', externalId: '8001234567890' };
      await controller.syncReference(userA, syncDto);
      expect(mockFoodService.syncProviderReference).toHaveBeenCalledWith(userA.sub, syncDto);

      await controller.getById('food-1', userA);
      expect(mockFoodService.findById).toHaveBeenCalledWith('food-1', userA.sub);

      await controller.getById('food-1', undefined);
      expect(mockFoodService.findById).toHaveBeenCalledWith('food-1', undefined);
    });
  });

  describe('HTTP @CurrentUser() Decorator & Ownership Isolation', () => {
    let currentUser: JwtPayload = userA;
    let app: INestApplication;
    const foodStore = new Map<string, any>();

    beforeEach(async () => {
      foodStore.clear();
      currentUser = userA;

      foodStore.set('global-food-1', {
        id: 'global-food-1',
        userId: null,
        name: 'Banana Globale',
        barcode: '1234567890123',
        calories100g: 89,
        protein100g: 1.1,
        carbs100g: 22.8,
        fat100g: 0.3,
        fiber100g: 2.6,
        sodium100g: 1,
        servingSizeG: 120,
        isVerified: true,
        isUserEdited: false,
        basedOnId: null,
        source: 'OPEN_FOOD_FACTS',
        externalId: '1234567890123',
        deletedAt: null,
      });

      const mockPrisma = {
        foodItem: {
          findUnique: vi.fn(async ({ where }: any) => {
            if (where.id) {
              return foodStore.get(where.id) ?? null;
            }
            if (where.userId_clientSideId) {
              for (const item of foodStore.values()) {
                if (
                  item.userId === where.userId_clientSideId.userId &&
                  item.clientSideId === where.userId_clientSideId.clientSideId
                ) {
                  return item;
                }
              }
            }
            return null;
          }),
          create: vi.fn(async ({ data }: any) => {
            const id = `food-${foodStore.size + 1}`;
            const record = { id, deletedAt: null, ...data };
            foodStore.set(id, record);
            return record;
          }),
          update: vi.fn(async ({ where, data }: any) => {
            const existing = foodStore.get(where.id);
            const updated = { ...existing, ...data };
            foodStore.set(where.id, updated);
            return updated;
          }),
        },
      };

      const mockAggregator = {
        findByBarcode: vi.fn(async (barcode: string, userId?: string) => {
          const items = Array.from(foodStore.values()).filter(
            (item) => item.barcode === barcode && !item.deletedAt,
          );
          return (
            items.find((item) => item.userId === userId) ??
            items.find((item) => item.userId === null) ??
            null
          );
        }),
        search: vi.fn().mockResolvedValue([]),
      };

      const mockCache = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockResolvedValue(undefined),
      };

      const moduleRef = await Test.createTestingModule({
        controllers: [FoodController],
        providers: [
          FoodService,
          { provide: PrismaService, useValue: mockPrisma },
          { provide: FoodAggregatorService, useValue: mockAggregator },
          { provide: CACHE_MANAGER, useValue: mockCache },
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({
          canActivate: (ctx: ExecutionContext) => {
            const req = ctx.switchToHttp().getRequest();
            req.user = currentUser;
            return true;
          },
        })
        .compile();

      app = moduleRef.createNestApplication();
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
        }),
      );
      await app.init();
    });

    afterEach(async () => {
      await app.close();
    });

    it('isolates private food and CoW overrides between userA and userB via HTTP @CurrentUser()', async () => {
      currentUser = userA;
      const createRes = await request(app.getHttpServer())
        .post('/food')
        .send({
          name: 'Private Protein Shake',
          calories100g: 150,
          protein100g: 30,
          carbs100g: 4,
          fat100g: 1.5,
        })
        .expect(201);

      expect(createRes.body.status).toBe('APPLIED');
      const privateId = createRes.body.data.id;
      expect(createRes.body.data.userId).toBe(userA.sub);

      // User A can read own private food
      await request(app.getHttpServer()).get(`/food/${privateId}`).expect(200);

      // User B cannot read or mutate User A's private food
      currentUser = userB;
      await request(app.getHttpServer()).get(`/food/${privateId}`).expect(403);
      await request(app.getHttpServer())
        .put(`/food/${privateId}/cow`)
        .send({ calories100g: 999 })
        .expect(403);
      await request(app.getHttpServer()).post(`/food/${privateId}/restore`).expect(403);

      // User A creates CoW copy of global food and sees their override via barcode
      currentUser = userA;
      const cowRes = await request(app.getHttpServer())
        .put('/food/global-food-1/cow')
        .send({ calories100g: 95 })
        .expect(200);

      expect(cowRes.body.status).toBe('APPLIED');
      const cowId = cowRes.body.data.id;
      expect(cowRes.body.data.userId).toBe(userA.sub);
      expect(cowRes.body.data.basedOnId).toBe('global-food-1');

      const barcodeAsA = await request(app.getHttpServer())
        .get('/food/barcode/1234567890123')
        .expect(200);
      expect(barcodeAsA.body.calories100g).toBe(95);

      currentUser = userB;
      const barcodeAsB = await request(app.getHttpServer())
        .get('/food/barcode/1234567890123')
        .expect(200);
      expect(barcodeAsB.body.calories100g).toBe(89);

      // User B cannot restore User A's CoW copy
      await request(app.getHttpServer()).post(`/food/${cowId}/restore`).expect(403);

      // User A restores original
      currentUser = userA;
      const restoreRes = await request(app.getHttpServer())
        .post(`/food/${cowId}/restore`)
        .expect(201);
      expect(restoreRes.body.success).toBe(true);
      expect(restoreRes.body.restoredOriginal.id).toBe('global-food-1');
    });
  });
});
