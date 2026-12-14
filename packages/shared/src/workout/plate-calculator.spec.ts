import { describe, expect, it } from 'vitest';
import {
  calculateBarbellPlates,
  generateWarmupRamp,
  normalizeGymPlatePreferences,
} from './../index.js';

describe('Gym Pro Barbell Plate Calculator & Warm-up Ramp Generator', () => {
  it('normalizes gym plate preferences while guarding against null/boolean/empty coercion', () => {
    expect(
      normalizeGymPlatePreferences({
        barbellWeightKg: true,
        availablePlatesKg: [null, false, '', 20, 10, 10, -5],
      }),
    ).toEqual({
      barbellWeightKg: 20,
      availablePlatesKg: [20, 10],
    });

    expect(normalizeGymPlatePreferences(null)).toEqual({
      barbellWeightKg: 20,
      availablePlatesKg: [25, 20, 15, 10, 5, 2.5, 1.25],
    });
  });

  it('allocates exact greedy metric plates per side, handles below-barbell targets, and computes approximate remainders', () => {
    // 102.5 kg with 20kg bar => 41.25 kg/side = 25 + 15 + 1.25
    const exact102 = calculateBarbellPlates(102.5);
    expect(exact102.status).toBe('EXACT');
    expect(exact102.achievedWeightKg).toBe(102.5);
    expect(exact102.perSideKg).toBe(41.25);
    expect(exact102.remainderKg).toBe(0);
    expect(exact102.platesPerSide).toEqual([
      { weightKg: 25, count: 1, color: 'red' },
      { weightKg: 15, count: 1, color: 'yellow' },
      { weightKg: 1.25, count: 1, color: 'silver' },
    ]);

    // 15 kg < 20 kg barbell
    const belowBar = calculateBarbellPlates(15);
    expect(belowBar.status).toBe('BELOW_BARBELL');
    expect(belowBar.achievedWeightKg).toBe(20);
    expect(belowBar.platesPerSide).toEqual([]);

    // Custom rack missing 1.25kg plate on 62.5kg -> achieved 60kg, remainder +2.5kg
    const approx = calculateBarbellPlates(62.5, {
      barbellWeightKg: 20,
      availablePlatesKg: [20, 10, 5],
    });
    expect(approx.status).toBe('APPROXIMATE');
    expect(approx.achievedWeightKg).toBe(60);
    expect(approx.remainderKg).toBe(2.5);
  });

  it('generates loadable non-duplicate progressive warm-up ramp strictly below working weight', () => {
    const ramp100 = generateWarmupRamp(100, 6);
    expect(ramp100.length).toBeGreaterThanOrEqual(3);
    expect(ramp100[0].weightKg).toBe(20);
    expect(ramp100[0].setType).toBe('WARMUP');
    for (let i = 1; i < ramp100.length; i++) {
      expect(ramp100[i].weightKg).toBeGreaterThan(ramp100[i - 1].weightKg);
      expect(ramp100[i].weightKg).toBeLessThan(100);
    }

    // Light load equal to barbell weight yields single empty-bar activation set
    const ramp20 = generateWarmupRamp(20, 8);
    expect(ramp20).toHaveLength(1);
    expect(ramp20[0].weightKg).toBe(20);
    expect(ramp20[0].setType).toBe('WARMUP');
  });
});
