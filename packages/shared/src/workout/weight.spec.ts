import { describe, it, expect } from 'vitest';
import {
  resolveUserWeightKg,
  MeasurementRecord,
  ResolveUserWeightResult,
} from './weight.js';

describe('resolveUserWeightKg (packages/shared)', () => {
  const workoutDate = new Date('2026-11-18T10:00:00Z');

  it('cascade case 1: selects latest historical measurement with recordedAt <= workoutDate', () => {
    const measurements: MeasurementRecord[] = [
      { weightKg: 82.5, recordedAt: '2026-10-01T08:00:00Z' },
      { weightKg: 80.0, recordedAt: '2026-11-15T08:00:00Z' }, // Nearest historical
      { weightKg: 78.0, recordedAt: '2026-11-20T08:00:00Z' }, // Future
    ];

    const result = resolveUserWeightKg({ measurements, workoutDate });

    expect(result.weightKg).toBe(80.0);
    expect(result.source).toBe('HISTORICAL');
    expect(result.weightWarning).toBeNull();
    expect(result.selectedMeasurement?.weightKg).toBe(80.0);
  });

  it('cascade case 2: falls back to latest profile measurement when no historical measurement <= workoutDate exists', () => {
    const measurements: MeasurementRecord[] = [
      { weightKg: 76.0, recordedAt: '2026-11-22T08:00:00Z' },
      { weightKg: 77.5, recordedAt: '2026-11-25T08:00:00Z' }, // Latest overall
    ];

    const result = resolveUserWeightKg({ measurements, workoutDate });

    expect(result.weightKg).toBe(77.5);
    expect(result.source).toBe('LATEST');
    expect(result.weightWarning).toBeNull();
  });

  it('cascade case 3: returns UNKNOWN and weightKg null when no measurements exist', () => {
    const emptyResult = resolveUserWeightKg({ measurements: [], workoutDate });
    expect(emptyResult.weightKg).toBeNull();
    expect(emptyResult.source).toBe('UNKNOWN');
    expect(emptyResult.weightWarning).toBeNull();

    const nullResult = resolveUserWeightKg({ measurements: null, workoutDate });
    expect(nullResult.weightKg).toBeNull();
    expect(nullResult.source).toBe('UNKNOWN');
  });

  it('cascade case 4: ignores invalid, non-positive or NaN weights', () => {
    const measurements: MeasurementRecord[] = [
      { weightKg: 0, recordedAt: '2026-11-10T08:00:00Z' },
      { weightKg: -5, recordedAt: '2026-11-12T08:00:00Z' },
      { weightKg: NaN, recordedAt: '2026-11-14T08:00:00Z' },
      { weightKg: null, recordedAt: '2026-11-16T08:00:00Z' },
    ];

    const result = resolveUserWeightKg({ measurements, workoutDate });
    expect(result.weightKg).toBeNull();
    expect(result.source).toBe('UNKNOWN');
  });

  it('generates advisory warning "peso non aggiornato" if measurement is older than 90 days', () => {
    // 100 days before workoutDate
    const oldDate = new Date(workoutDate.getTime() - 100 * 24 * 60 * 60 * 1000);
    const measurements: MeasurementRecord[] = [
      { weightKg: 85.0, recordedAt: oldDate },
    ];

    const result = resolveUserWeightKg({ measurements, workoutDate });

    expect(result.weightKg).toBe(85.0);
    expect(result.source).toBe('HISTORICAL');
    expect(result.weightWarning).toBe('peso non aggiornato');
    expect(result.daysSinceMeasurement).toBeGreaterThanOrEqual(99);
  });

  it('returns weightWarning null if measurement is recent (<= 90 days)', () => {
    // 30 days before workoutDate
    const recentDate = new Date(workoutDate.getTime() - 30 * 24 * 60 * 60 * 1000);
    const measurements: MeasurementRecord[] = [
      { weightKg: 85.0, recordedAt: recentDate },
    ];

    const result = resolveUserWeightKg({ measurements, workoutDate });

    expect(result.weightKg).toBe(85.0);
    expect(result.weightWarning).toBeNull();
  });

  it('does not mutate the original measurements array', () => {
    const measurements: MeasurementRecord[] = [
      { weightKg: 70, recordedAt: '2026-10-01T00:00:00Z' },
      { weightKg: 75, recordedAt: '2026-11-01T00:00:00Z' },
    ];
    const clone = [...measurements];

    resolveUserWeightKg({ measurements, workoutDate });
    expect(measurements).toEqual(clone);
  });

  it('tie-breaks same-day recordedAt measurements using createdAt desc and preserves decimals', () => {
    const measurements: MeasurementRecord[] = [
      {
        weightKg: 80,
        recordedAt: '2026-11-18T00:00:00.000Z',
        createdAt: '2026-11-18T08:00:00.000Z',
      },
      {
        weightKg: 80.5,
        recordedAt: '2026-11-18T00:00:00.000Z',
        createdAt: '2026-11-18T14:30:00.000Z',
      },
    ];

    const result = resolveUserWeightKg({
      measurements,
      workoutDate: new Date('2026-11-18T23:59:59Z'),
    });

    expect(result.weightKg).toBe(80.5);
    expect(result.source).toBe('HISTORICAL');
  });
});

