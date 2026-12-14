import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DEFAULT_MEAL_SLOTS, MealSlotsService } from './meal-slots.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';

describe('MealSlotsService — Atomic Default Slot Initialization (02b-10)', () => {
  let service: MealSlotsService;

  describe('Advisory lock & double-checked transaction', () => {
    let storedSlots: Array<{
      id: string;
      userId: string;
      name: string;
      slotOrder: number;
      deletedAt: Date | null;
      clientUpdatedAt: Date;
    }>;
    let createManyCalls: number;
    let advisoryLockCalls: number;
    let lockChain: Promise<void>;
    let mockPrisma: any;

    beforeEach(() => {
      storedSlots = [];
      createManyCalls = 0;
      advisoryLockCalls = 0;
      lockChain = Promise.resolve();

      mockPrisma = {
        $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => {
          let release!: () => void;
          const previous = lockChain;
          lockChain = new Promise<void>((resolve) => {
            release = resolve;
          });

          const tx = {
            $executeRaw: vi.fn(async () => {
              advisoryLockCalls += 1;
              await previous;
              return 1;
            }),
            mealSlot: {
              findMany: vi.fn(async ({ where }: any) => {
                // Yield microtask to verify lock serialization under concurrent callers
                await Promise.resolve();
                return storedSlots
                  .filter(
                    (s) => s.userId === where.userId && s.deletedAt === (where.deletedAt ?? null),
                  )
                  .sort((a, b) => a.slotOrder - b.slotOrder);
              }),
              createMany: vi.fn(async ({ data }: any) => {
                createManyCalls += 1;
                for (const item of data) {
                  storedSlots.push({
                    id: `slot-${storedSlots.length + 1}`,
                    deletedAt: null,
                    ...item,
                  });
                }
                return { count: data.length };
              }),
            },
          };

          try {
            return await cb(tx);
          } finally {
            release();
          }
        }),
      };

      service = new MealSlotsService(mockPrisma as unknown as PrismaService);
    });

    it('serializes concurrent initial list() calls via advisory lock and creates defaults exactly once', async () => {
      const [first, second, third] = await Promise.all([
        service.list('user-concurrent-1'),
        service.list('user-concurrent-1'),
        service.list('user-concurrent-1'),
      ]);

      expect(advisoryLockCalls).toBe(3);
      expect(createManyCalls).toBe(1);
      expect(storedSlots).toHaveLength(DEFAULT_MEAL_SLOTS.length);
      expect(first).toHaveLength(4);
      expect(second).toHaveLength(4);
      expect(third).toHaveLength(4);
      expect(first.map((s) => s.name)).toEqual(['Colazione', 'Pranzo', 'Cena', 'Spuntini']);
      expect(second.map((s) => s.id)).toEqual(first.map((s) => s.id));
      expect(third.map((s) => s.id)).toEqual(first.map((s) => s.id));
    });

    it('skips createMany when slots already exist inside the transaction', async () => {
      storedSlots.push({
        id: 'existing-slot-1',
        userId: 'user-existing',
        name: 'Colazione',
        slotOrder: 0,
        deletedAt: null,
        clientUpdatedAt: new Date(),
      });

      const slots = await service.getOrCreateDefaultSlots('user-existing');

      expect(advisoryLockCalls).toBe(1);
      expect(createManyCalls).toBe(0);
      expect(slots).toHaveLength(1);
      expect(slots[0].id).toBe('existing-slot-1');
    });
  });
});
