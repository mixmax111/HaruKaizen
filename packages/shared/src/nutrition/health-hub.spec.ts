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
});
