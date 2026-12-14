import { describe, expect, it } from 'vitest';
import {
  buildExerciseGhostAndOverload,
  buildExerciseProgressionSeries,
  calculateEstimated1RM,
  detectExercisePRs,
  parseRepsTargetRange,
  type ExerciseHistorySession,
} from './../index.js';

describe('Gym Pro Progression Engine (1RM, PRs, Ghost Sets & Overload)', () => {
  it('computes Epley, Brzycki, and Average 1RM accurately with 1-rep identity and coercion guards', () => {
    expect(calculateEstimated1RM(100, 1, 'EPLEY').estimated1RmKg).toBe(100);
    expect(calculateEstimated1RM(100, 1, 'BRZYCKI').estimated1RmKg).toBe(100);

    const bench5 = calculateEstimated1RM(100, 5, 'EPLEY');
    expect(bench5.epley1RmKg).toBe(116.7); // 100 * (1 + 5/30) = 116.666 -> 116.7
    expect(bench5.brzycki1RmKg).toBe(112.5); // 100 * (36 / 32) = 112.5

    const avg5 = calculateEstimated1RM(100, 5, 'AVERAGE');
    expect(avg5.estimated1RmKg).toBe(114.6);

    // Reps > 12 falls back to Epley in AVERAGE mode so Brzycki does not spike aggressively
    const highRepAvg = calculateEstimated1RM(60, 20, 'AVERAGE');
    expect(highRepAvg.estimated1RmKg).toBe(highRepAvg.epley1RmKg);

    // Invalid / coerced inputs safely zero out
    expect(calculateEstimated1RM(0, 8).estimated1RmKg).toBe(0);
    expect(calculateEstimated1RM(100, 0).estimated1RmKg).toBe(0);
    expect(
      calculateEstimated1RM(true as unknown as number, '' as unknown as number).estimated1RmKg,
    ).toBe(0);
  });

  it('parses repsTarget ranges cleanly and selects newest working session for ghost + progressive overload', () => {
    expect(parseRepsTargetRange('8-12')).toEqual({ minReps: 8, maxReps: 12 });
    expect(parseRepsTargetRange('5')).toEqual({ minReps: 5, maxReps: 5 });
    expect(parseRepsTargetRange(null)).toEqual({ minReps: 8, maxReps: 12 });

    const baselineOnly = buildExerciseGhostAndOverload([], { repsTarget: '6-8' });
    expect(baselineOnly.hasHistory).toBe(false);
    expect(baselineOnly.overload.action).toBe('ESTABLISH_BASELINE');

    // All sets hit 12+ reps with low RPE -> INCREASE_WEIGHT (+2.5kg barbell -> 82.5kg x 8)
    const readyToIncrease = buildExerciseGhostAndOverload(
      [
        {
          logId: 'old',
          date: '2026-12-01T10:00:00Z',
          sets: [{ orderIndex: 1, setType: 'WORKING', weightKg: 75, repsCompleted: 12, rpe: 8 }],
        },
        {
          logId: 'recent',
          date: '2026-12-08T10:00:00Z',
          dayNameSnapshot: 'Push A',
          sets: [
            { orderIndex: 1, setType: 'WARMUP', weightKg: 40, repsCompleted: 10 },
            { orderIndex: 2, setType: 'WORKING', weightKg: 80, repsCompleted: 12, rpe: 8 },
            { orderIndex: 3, setType: 'WORKING', weightKg: 80, repsCompleted: 12, rpe: 8.5 },
          ],
        },
      ],
      { repsTarget: '8-12', equipment: 'Barbell', category: 'CHEST' },
    );

    expect(readyToIncrease.hasHistory).toBe(true);
    expect(readyToIncrease.ghostSets).toHaveLength(3);
    expect(readyToIncrease.overload.action).toBe('INCREASE_WEIGHT');
    expect(readyToIncrease.overload.recommendedWeightKg).toBe(82.5);
    expect(readyToIncrease.overload.recommendedReps).toBe(8);

    // Mid-range reps -> ADD_REP (+1 rep)
    const addRep = buildExerciseGhostAndOverload(
      [
        {
          logId: 's1',
          date: '2026-12-10T10:00:00Z',
          sets: [
            { orderIndex: 1, setType: 'WORKING', weightKg: 24, repsCompleted: 9, rpe: 8 },
            { orderIndex: 2, setType: 'WORKING', weightKg: 24, repsCompleted: 9, rpe: 8 },
          ],
        },
      ],
      { repsTarget: '8-12', equipment: 'Dumbbell', category: 'SHOULDERS' },
    );
    expect(addRep.overload.action).toBe('ADD_REP');
    expect(addRep.overload.recommendedWeightKg).toBe(24);
    expect(addRep.overload.recommendedReps).toBe(10);

    // RPE >= 9.5 or below minReps -> HOLD_AND_CONSOLIDATE
    const holdHighRpe = buildExerciseGhostAndOverload(
      [
        {
          logId: 's2',
          date: '2026-12-10T10:00:00Z',
          sets: [{ orderIndex: 1, setType: 'WORKING', weightKg: 100, repsCompleted: 12, rpe: 9.5 }],
        },
      ],
      { repsTarget: '8-12', equipment: 'Barbell' },
    );
    expect(holdHighRpe.overload.action).toBe('HOLD_AND_CONSOLIDATE');
    expect(holdHighRpe.overload.recommendedWeightKg).toBe(100);
  });

  it('detects new WEIGHT_PR, E1RM_PR, and VOLUME_PR while excluding WARMUP sets and first-ever sessions', () => {
    // First-ever session must NOT emit false PRs against 0 baseline
    const firstSession = detectExercisePRs([], [
      { orderIndex: 1, setType: 'WORKING', weightKg: 100, repsCompleted: 5 },
    ]);
    expect(firstSession.newPrTypes).toEqual([]);
    expect(firstSession.perSetPrFlags).toEqual({});

    const priorSessions: ExerciseHistorySession[] = [
      {
        logId: 'prev-1',
        date: '2026-12-01T10:00:00Z',
        sets: [
          { orderIndex: 1, setType: 'WARMUP', weightKg: 120, repsCompleted: 1 }, // warmup ignored!
          { orderIndex: 2, setType: 'WORKING', weightKg: 95, repsCompleted: 5 }, // 1RM 110.8, vol 475
          { orderIndex: 3, setType: 'WORKING', weightKg: 95, repsCompleted: 5 }, // total vol 950
        ],
      },
    ];

    const prCheck = detectExercisePRs(priorSessions, [
      { setOrder: 1, setType: 'WARMUP', weightKg: 130, repsCompleted: 1 }, // ignored warmup
      { setOrder: 2, setType: 'WORKING', weightKg: 100, repsCompleted: 5 }, // beats both weight (100>95) and 1RM (116.7>110.8)
      { setOrder: 3, setType: 'WORKING', weightKg: 100, repsCompleted: 6 }, // beats e1RM again (120>116.7)
    ]);

    expect(prCheck.priorBestWeightKg).toBe(95);
    expect(prCheck.newPrTypes).toEqual(expect.arrayContaining(['WEIGHT_PR', 'E1RM_PR', 'VOLUME_PR']));
    expect(prCheck.perSetPrFlags[1]).toBeUndefined();
    expect(prCheck.perSetPrFlags[2]).toEqual(['WEIGHT_PR', 'E1RM_PR']);
    expect(prCheck.perSetPrFlags[3]).toEqual(['E1RM_PR']);
  });

  it('builds chronological longitudinal progression series with running PR flags and 1RM trend delta', () => {
    const series = buildExerciseProgressionSeries(
      [
        {
          logId: 'l2',
          date: '2026-12-08T10:00:00Z',
          dayNameSnapshot: 'Day B',
          sets: [
            { orderIndex: 1, setType: 'WORKING', weightKg: 105, repsCompleted: 5 },
            { orderIndex: 2, setType: 'WORKING', weightKg: 105, repsCompleted: 5 },
          ],
        },
        {
          logId: 'l1',
          date: '2026-12-01T10:00:00Z',
          dayNameSnapshot: 'Day A',
          sets: [
            { orderIndex: 1, setType: 'WORKING', weightKg: 100, repsCompleted: 5 },
            { orderIndex: 2, setType: 'WORKING', weightKg: 100, repsCompleted: 5 },
          ],
        },
        {
          logId: 'skipped',
          date: '2026-12-05T10:00:00Z',
          isSkipped: true,
          sets: [{ orderIndex: 1, setType: 'WORKING', weightKg: 150, repsCompleted: 5 }],
        },
      ],
      'EPLEY',
      { exerciseId: 'ex-1', exerciseName: 'Squat' },
    );

    expect(series.totalSessions).toBe(2);
    expect(series.points[0].logId).toBe('l1');
    expect(series.points[0].isPrWeight).toBe(false);
    expect(series.points[1].logId).toBe('l2');
    expect(series.points[1].isPrWeight).toBe(true);
    expect(series.points[1].isPr1Rm).toBe(true);
    expect(series.points[1].isPrVolume).toBe(true);
    expect(series.allTimeBestWeightKg).toBe(105);
    expect(series.trendDelta1RmPct).toBeGreaterThan(4);
  });
});
