import { describe, expect, it } from 'vitest';
import {
  aggregateDailyMicronutrients,
  calculateDailyHydrationSummary,
  calculateHydrationTargetMl,
  CREA_CATALOG_ATTRIBUTION,
  CREA_INRAN_FOODS,
  MICRONUTRIENT_DEFINITIONS,
  MICRONUTRIENT_KEYS,
  normalizeMicronutrients,
  scaleMicronutrientsForGrams,
  searchCreaCatalogLocally,
} from './../index.js';

describe('Sprint 5 Health Hub — Micronutrients, Hydration & CREA/INRAN Catalog', () => {
  it('defines 18 micronutrients, normalizes dirty payloads, scales linearly, and handles partial/excess states', () => {
    expect(MICRONUTRIENT_KEYS).toHaveLength(18);
    expect(MICRONUTRIENT_DEFINITIONS).toHaveLength(18);

    const normalized = normalizeMicronutrients({
      vitaminCMg: 42.555,
      ironMg: -5, // rejected
      sodiumMg: '1250.25',
      unknownKey: 999, // ignored
      calciumMg: 'NaN', // rejected
    });

    expect(normalized).toEqual({
      vitaminCMg: 42.56,
      sodiumMg: 1250.25,
    });

    const scaled = scaleMicronutrientsForGrams(normalized, 200);
    expect(scaled).toEqual({
      vitaminCMg: 85.12,
      sodiumMg: 2500.5,
    });
    expect(scaleMicronutrientsForGrams({}, 100)).toBeNull();
    expect(scaleMicronutrientsForGrams(normalized, 0)).toBeNull();

    const summary = aggregateDailyMicronutrients(
      [{ micronutrients: scaled }, { micronutrients: null }],
      'F',
    );
    expect(summary.trackedLogsCount).toBe(1);
    expect(summary.totalLogsCount).toBe(2);
    expect(summary.isPartial).toBe(true);
    expect(summary.completenessPct).toBe(50);

    const vitC = summary.items.find((i) => i.key === 'vitaminCMg')!;
    const sodium = summary.items.find((i) => i.key === 'sodiumMg')!;
    expect(vitC.target).toBe(85);
    expect(vitC.status).toBe('OPTIMAL');
    expect(sodium.isUpperLimit).toBe(true);
    expect(sodium.status).toBe('LIMIT_EXCEEDED');
  });

  it('computes hydration targets from weight + workout duration and respects custom overrides', () => {
    expect(calculateHydrationTargetMl({ weightKg: 70, workoutMinutesToday: 0 })).toBe(2450);
    expect(calculateHydrationTargetMl({ weightKg: 70, workoutMinutesToday: 60 })).toBe(2950);
    expect(
      calculateHydrationTargetMl({ weightKg: 70, workoutMinutesToday: 60, customTargetMl: 3300 }),
    ).toBe(3300);

    const summary = calculateDailyHydrationSummary(
      [{ amountMl: 500 }, { amountMl: 750 }, { amountMl: 250 }],
      2000,
    );
    expect(summary).toEqual({
      totalMl: 1500,
      targetMl: 2000,
      remainingMl: 500,
      percentComplete: 75,
      entriesCount: 3,
      isGoalReached: false,
    });

    const goalReached = calculateDailyHydrationSummary([{ amountMl: 2500 }], 2000);
    expect(goalReached.isGoalReached).toBe(true);
    expect(goalReached.percentComplete).toBe(100);
    expect(goalReached.remainingMl).toBe(0);
  });

  it('validates 100 unique CREA/INRAN Italian foods with Atwater sanity, micronutrients, attribution, and accent-insensitive search', () => {
    expect(CREA_CATALOG_ATTRIBUTION.sourceCode).toBe('CREA_INRAN');
    expect(CREA_INRAN_FOODS.length).toBeGreaterThanOrEqual(100);

    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    for (const food of CREA_INRAN_FOODS) {
      expect(seenIds.has(food.externalId)).toBe(false);
      expect(seenNames.has(food.name)).toBe(false);
      seenIds.add(food.externalId);
      seenNames.add(food.name);

      expect(food.calories100g).toBeGreaterThanOrEqual(0);
      expect(food.protein100g).toBeGreaterThanOrEqual(0);
      expect(food.carbs100g).toBeGreaterThanOrEqual(0);
      expect(food.fat100g).toBeGreaterThanOrEqual(0);
      expect(food.fiber100g).toBeGreaterThanOrEqual(0);
      expect(food.sodium100g).toBeGreaterThanOrEqual(0);

      // Standard Atwater check allowing fiber ~2 kcal/g variance
      const estimatedAtwater =
        food.protein100g * 4 + food.carbs100g * 4 + food.fat100g * 9 + food.fiber100g;
      const diff = Math.abs(food.calories100g - estimatedAtwater);
      expect(diff).toBeLessThanOrEqual(Math.max(30, food.calories100g * 0.15));

      const normalizedMicros = normalizeMicronutrients(food.micronutrients);
      expect(Object.keys(normalizedMicros).length).toBeGreaterThan(0);
    }

    const coffeeMatches = searchCreaCatalogLocally('caffe');
    expect(coffeeMatches.some((f) => f.externalId === 'CREA-0099')).toBe(true);
    expect(searchCreaCatalogLocally('parmigiano').some((f) => f.externalId === 'CREA-0050')).toBe(
      true,
    );
  });

  it('audits coercion rejection, linear CREA gram scaling, 100-item catalog invariants, RDI/sodium thresholds, and hydration bounds', () => {
    // 1. Coercion rejection in normalizeMicronutrients & completeness counting
    expect(
      normalizeMicronutrients({
        vitaminCMg: null,
        ironMg: undefined,
        calciumMg: false,
        sodiumMg: true,
        zincMg: '',
        potassiumMg: '   ',
        magnesiumMg: [10],
        vitaminDMcg: { value: 5 },
      }),
    ).toEqual({});

    const untrackedNullSummary = aggregateDailyMicronutrients(
      [{ micronutrients: { vitaminCMg: null as unknown as number } }],
      'M',
    );
    expect(untrackedNullSummary.trackedLogsCount).toBe(0);
    expect(untrackedNullSummary.totalLogsCount).toBe(1);
    expect(untrackedNullSummary.completenessPct).toBe(0);
    expect(untrackedNullSummary.isPartial).toBe(true);

    // 2. Exact linear scaling on real CREA items (CREA-0050 Parmigiano @ 37.5g, CREA-0001 Pasta @ 80g)
    const parmigiano = CREA_INRAN_FOODS.find((f) => f.externalId === 'CREA-0050')!;
    const scaledParm = scaleMicronutrientsForGrams(parmigiano.micronutrients, 37.5)!;
    expect(scaledParm.calciumMg).toBe(433.13); // 1155 * 0.375 = 433.125 -> 433.13
    expect(scaledParm.sodiumMg).toBe(243.75); // 650 * 0.375 = 243.75
    expect(scaledParm.phosphorusMg).toBe(258.75); // 690 * 0.375 = 258.75

    const pasta = CREA_INRAN_FOODS.find((f) => f.externalId === 'CREA-0001')!;
    const scaledPasta = scaleMicronutrientsForGrams(pasta.micronutrients, 80)!;
    expect(scaledPasta.ironMg).toBe(1.12); // 1.4 * 0.8
    expect(scaledPasta.seleniumMcg).toBe(36); // 45 * 0.8

    // 3. Full 100-item catalog sequential IDs, sodium parity, and full 18-key representation
    expect(CREA_INRAN_FOODS).toHaveLength(100);
    const coveredKeys = new Set<string>();
    CREA_INRAN_FOODS.forEach((food, idx) => {
      const expectedId = `CREA-${String(idx + 1).padStart(4, '0')}`;
      expect(food.externalId).toBe(expectedId);
      expect(food.micronutrients.sodiumMg).toBe(food.sodium100g);
      for (const [k, v] of Object.entries(food.micronutrients)) {
        if (typeof v === 'number' && v > 0) coveredKeys.add(k);
      }
    });
    for (const key of MICRONUTRIENT_KEYS) {
      expect(coveredKeys.has(key)).toBe(true);
    }

    // 4. Sodium boundaries (<85% OPTIMAL, 85%-100% ON_TRACK, >100% LIMIT_EXCEEDED) & Sex-specific targets
    expect(
      aggregateDailyMicronutrients([{ micronutrients: { sodiumMg: 1699 } }], 'M').items.find(
        (i) => i.key === 'sodiumMg',
      )?.status,
    ).toBe('OPTIMAL');
    expect(
      aggregateDailyMicronutrients([{ micronutrients: { sodiumMg: 1700 } }], 'M').items.find(
        (i) => i.key === 'sodiumMg',
      )?.status,
    ).toBe('ON_TRACK');
    expect(
      aggregateDailyMicronutrients([{ micronutrients: { sodiumMg: 2000 } }], 'M').items.find(
        (i) => i.key === 'sodiumMg',
      )?.status,
    ).toBe('ON_TRACK');
    expect(
      aggregateDailyMicronutrients([{ micronutrients: { sodiumMg: 2001 } }], 'M').items.find(
        (i) => i.key === 'sodiumMg',
      )?.status,
    ).toBe('LIMIT_EXCEEDED');

    const maleRdi = aggregateDailyMicronutrients([], 'M').items;
    const femaleRdi = aggregateDailyMicronutrients([], 'F').items;
    expect(maleRdi.find((i) => i.key === 'ironMg')?.target).toBe(10);
    expect(femaleRdi.find((i) => i.key === 'ironMg')?.target).toBe(18);
    expect(maleRdi.find((i) => i.key === 'vitaminCMg')?.target).toBe(105);
    expect(femaleRdi.find((i) => i.key === 'vitaminCMg')?.target).toBe(85);
    expect(maleRdi.find((i) => i.key === 'zincMg')?.target).toBe(12);
    expect(femaleRdi.find((i) => i.key === 'zincMg')?.target).toBe(9);

    // 5. Hydration boundaries, rounding, and coercion guards
    expect(calculateHydrationTargetMl({ weightKg: 30 })).toBe(1500);
    expect(calculateHydrationTargetMl({ weightKg: 65 })).toBe(2300); // 65*35=2275 -> nearest 50ml = 2300
    expect(calculateHydrationTargetMl({ weightKg: 180, workoutMinutesToday: 120 })).toBe(4500);
    expect(calculateHydrationTargetMl({ weightKg: null, workoutMinutesToday: 60 })).toBe(3000);
    expect(calculateHydrationTargetMl({ weightKg: 70, customTargetMl: 999 })).toBe(2450);
    expect(calculateHydrationTargetMl({ weightKg: 70, customTargetMl: 6001 })).toBe(2450);
    expect(
      calculateHydrationTargetMl({
        weightKg: true as unknown as number,
        customTargetMl: true as unknown as number,
        workoutMinutesToday: '' as unknown as number,
      }),
    ).toBe(2500);

    const safeHydrationSummary = calculateDailyHydrationSummary(
      [
        { amountMl: 500 },
        { amountMl: true as unknown as number },
        { amountMl: null as unknown as number },
        { amountMl: 0 },
        { amountMl: -50 },
      ],
      true as unknown as number,
    );
    expect(safeHydrationSummary).toEqual({
      totalMl: 500,
      targetMl: 2500,
      remainingMl: 2000,
      percentComplete: 20,
      entriesCount: 1,
      isGoalReached: false,
    });
  });
});
