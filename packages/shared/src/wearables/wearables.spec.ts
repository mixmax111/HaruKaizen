import { describe, it, expect } from 'vitest';
import {
  BiometricSource,
  HARUKAIZEN_APP_IDENTIFIER,
  HrvMetricType,
  WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
  aggregateDailyBiometricCard,
  attributeSleepToWakeDateKey,
  isSelfEchoSourceApp,
  isServerWearableSource,
  normalizeEnergyToKcal,
  normalizeWeightToKg,
  shouldSkipWeightAsDuplicate,
} from './wearables.js';

describe('Shared Wearables Bridge Engine (Spec A3 & A4)', () => {
  it('blocks self-echo records from com.harukaizen.sovereign', () => {
    expect(isSelfEchoSourceApp(HARUKAIZEN_APP_IDENTIFIER)).toBe(true);
    expect(isSelfEchoSourceApp('COM.HARUKAIZEN.SOVEREIGN.DEV')).toBe(true);
    expect(isSelfEchoSourceApp('com.garmin.android.apps.connectmobile')).toBe(false);
    expect(isSelfEchoSourceApp(null)).toBe(false);
  });

  it('classifies strictly server-side wearable sources', () => {
    expect(isServerWearableSource(BiometricSource.GARMIN_WEBHOOK)).toBe(true);
    expect(isServerWearableSource(BiometricSource.GARMIN_CSV)).toBe(true);
    expect(isServerWearableSource(BiometricSource.GARMIN_TCX)).toBe(true);
    expect(isServerWearableSource(BiometricSource.OPEN_WEARABLES)).toBe(true);
    expect(isServerWearableSource(BiometricSource.HEALTH_CONNECT)).toBe(false);
    expect(isServerWearableSource(BiometricSource.APPLE_HEALTHKIT)).toBe(false);
    expect(isServerWearableSource(BiometricSource.MANUAL)).toBe(false);
  });

  it('prioritizes MANUAL weight within ±15 min & <0.1 kg and deduplicates exact externalId', () => {
    const baseTime = '2026-12-25T07:00:00.000Z';
    const existing = [
      {
        weightKg: 75.4,
        measuredAt: baseTime,
        source: BiometricSource.MANUAL,
        externalId: null,
      },
      {
        weightKg: 74.8,
        measuredAt: '2026-12-24T07:00:00.000Z',
        source: BiometricSource.GARMIN_WEBHOOK,
        externalId: 'garmin-w-1',
      },
    ];

    expect(
      shouldSkipWeightAsDuplicate(
        {
          weightKg: 75.45,
          measuredAt: '2026-12-25T07:10:00.000Z',
          source: BiometricSource.HEALTH_CONNECT,
        },
        existing,
      ),
    ).toEqual({ skip: true, reason: 'MANUAL_TEMPORAL_PRIORITY' });

    // Outside ±15 min window -> allowed
    expect(
      shouldSkipWeightAsDuplicate(
        {
          weightKg: 75.42,
          measuredAt: '2026-12-25T07:30:00.000Z',
          source: BiometricSource.HEALTH_CONNECT,
        },
        existing,
      ),
    ).toEqual({ skip: false });

    // >= 0.1 kg delta -> allowed
    expect(
      shouldSkipWeightAsDuplicate(
        {
          weightKg: 75.6,
          measuredAt: '2026-12-25T07:05:00.000Z',
          source: BiometricSource.HEALTH_CONNECT,
        },
        existing,
      ),
    ).toEqual({ skip: false });

    // Exact externalId -> skipped
    expect(
      shouldSkipWeightAsDuplicate(
        {
          weightKg: 74.8,
          measuredAt: '2026-12-24T07:00:00.000Z',
          source: BiometricSource.GARMIN_WEBHOOK,
          externalId: 'garmin-w-1',
        },
        existing,
      ),
    ).toEqual({ skip: true, reason: 'EXACT_EXTERNAL_ID' });
  });

  it('attributes sleep session strictly to wake-up local date key', () => {
    // 23:30 UTC on Dec 24 is 00:30 CET on Dec 25 in Europe/Rome
    expect(attributeSleepToWakeDateKey('2026-12-24T23:30:00.000Z', 'Europe/Rome')).toBe(
      '2026-12-25',
    );
  });

  it('normalizes lb/g to kg and kJ/J to kcal', () => {
    expect(normalizeWeightToKg(165.346, 'lb')).toBeCloseTo(75, 1);
    expect(normalizeWeightToKg(75500, 'g')).toBe(75.5);
    expect(normalizeEnergyToKcal(418.4, 'kJ')).toBe(100);
    expect(normalizeEnergyToKcal(418400, 'J')).toBe(100);
  });

  it('aggregates 6-metric card and strictly flags activeCalories as non-additive display-only', () => {
    const card = aggregateDailyBiometricCard('2026-12-25', [
      {
        dateKey: '2026-12-25',
        steps: 8420,
        sleepMinutes: 455,
        restingHeartRateBpm: 54,
        hrvMs: 62.4,
        hrvType: HrvMetricType.RMSSD,
        activeCaloriesKcal: 480,
        sources: [BiometricSource.HEALTH_CONNECT],
      },
      {
        dateKey: '2026-12-25',
        weightKg: 75.2,
        activeCaloriesKcal: 510,
        sources: [BiometricSource.GARMIN_WEBHOOK],
      },
      {
        dateKey: '2026-12-24',
        steps: 99999,
      },
    ]);

    expect(card.steps).toBe(8420);
    expect(card.sleepMinutes).toBe(455);
    expect(card.restingHeartRateBpm).toBe(54);
    expect(card.hrv).toEqual({ ms: 62.4, type: HrvMetricType.RMSSD });
    expect(card.weightKg).toBe(75.2);
    expect(card.activeCalories).toEqual({
      kcal: 510,
      includedInCalorieBalance: false,
      disclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
    });
    expect(card.sources).toEqual([BiometricSource.GARMIN_WEBHOOK, BiometricSource.HEALTH_CONNECT]);
  });
});
