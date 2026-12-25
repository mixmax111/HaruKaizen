import { describe, expect, it } from 'vitest';
import {
  ANATOMICAL_MUSCLE_GROUPS,
  ANATOMICAL_MUSCLE_LABELS_IT,
  AnatomicalMuscleGroup,
  DEFAULT_MUSCLE_VOLUME_THRESHOLDS,
  LEGACY_MACRO_CATEGORIES,
  LEGACY_MACRO_LABELS_IT,
  MUSCLE_TO_LEGACY_MACRO,
  MuscleVolumeStatus,
  SEED_EXERCISE_MUSCLE_MAP,
  buildSeedExerciseId,
  calculateMuscleVolumeHeatmap,
  classifyMuscleVolumeStatus,
  findSeedExerciseMuscles,
  isAnatomicalMuscleGroup,
  normalizeSecondaryMuscleGroups,
  resolveExerciseMuscles,
  resolveMuscleVolumeThresholds,
  validateMuscleVolumeThresholds,
} from './muscle-volume.js';

describe('Muscle Volume Heatmap Pure Domain Engine (Spec A1)', () => {
  it('defines complete 13-group taxonomy, Italian labels, and deterministic 6-macro legacy mapping', () => {
    expect(ANATOMICAL_MUSCLE_GROUPS).toHaveLength(13);
    expect(new Set(ANATOMICAL_MUSCLE_GROUPS).size).toBe(13);
    expect(LEGACY_MACRO_CATEGORIES).toHaveLength(6);

    for (const group of ANATOMICAL_MUSCLE_GROUPS) {
      expect(isAnatomicalMuscleGroup(group)).toBe(true);
      expect(ANATOMICAL_MUSCLE_LABELS_IT[group]).toBeTruthy();
      expect(LEGACY_MACRO_CATEGORIES).toContain(MUSCLE_TO_LEGACY_MACRO[group]);
      expect(DEFAULT_MUSCLE_VOLUME_THRESHOLDS[group]).toBeDefined();
      expect(
        validateMuscleVolumeThresholds(DEFAULT_MUSCLE_VOLUME_THRESHOLDS[group]).valid,
      ).toBe(true);
    }

    for (const macro of LEGACY_MACRO_CATEGORIES) {
      expect(LEGACY_MACRO_LABELS_IT[macro]).toBeTruthy();
    }

    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.CHEST]).toBe('CHEST');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.LATS]).toBe('BACK');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.UPPER_BACK]).toBe('BACK');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.QUADS]).toBe('LEGS');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.HAMSTRINGS]).toBe('LEGS');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.GLUTES]).toBe('LEGS');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.CALVES]).toBe('LEGS');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.FRONT_DELT]).toBe('SHOULDERS');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.SIDE_DELT]).toBe('SHOULDERS');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.REAR_DELT]).toBe('SHOULDERS');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.BICEPS]).toBe('ARMS');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.TRICEPS]).toBe('ARMS');
    expect(MUSCLE_TO_LEGACY_MACRO[AnatomicalMuscleGroup.CORE]).toBe('CORE');

    expect(isAnatomicalMuscleGroup('INVALID')).toBe(false);
    expect(isAnatomicalMuscleGroup('chest')).toBe(false);
    expect(isAnatomicalMuscleGroup(null)).toBe(false);
  });

  it('contains valid, deduplicated mappings for all 58 seeded exercises (54 resistance + 4 cardio)', () => {
    const entries = Object.values(SEED_EXERCISE_MUSCLE_MAP);
    expect(entries).toHaveLength(58);

    const resistance = entries.filter((e) => e.category !== 'CARDIO');
    const cardio = entries.filter((e) => e.category === 'CARDIO');
    expect(resistance).toHaveLength(54);
    expect(cardio).toHaveLength(4);

    for (const entry of resistance) {
      expect(entry.id).toBe(buildSeedExerciseId(entry.name));
      expect(entry.primaryMuscleGroup).not.toBeNull();
      expect(isAnatomicalMuscleGroup(entry.primaryMuscleGroup)).toBe(true);
      // Primary must never appear in secondaries
      expect(entry.secondaryMuscleGroups).not.toContain(entry.primaryMuscleGroup);
      // Secondaries must be unique
      expect(new Set(entry.secondaryMuscleGroups).size).toBe(
        entry.secondaryMuscleGroups.length,
      );
      for (const sec of entry.secondaryMuscleGroups) {
        expect(isAnatomicalMuscleGroup(sec)).toBe(true);
      }
    }

    for (const entry of cardio) {
      expect(entry.id).toBe(buildSeedExerciseId(entry.name));
      expect(entry.primaryMuscleGroup).toBeNull();
      expect(entry.secondaryMuscleGroups).toEqual([]);
      expect(entry.isUnilateral).toBe(false);
    }

    // Lookup by seed ID and by name
    const benchById = findSeedExerciseMuscles('seed-panca-piana-con-bilanciere');
    const benchByName = findSeedExerciseMuscles(null, 'Panca Piana con Bilanciere');
    expect(benchById?.primaryMuscleGroup).toBe(AnatomicalMuscleGroup.CHEST);
    expect(benchByName?.id).toBe('seed-panca-piana-con-bilanciere');
  });

  it('deduplicates secondary muscles against primary and resolves legacy custom exercises cleanly', () => {
    expect(
      normalizeSecondaryMuscleGroups(AnatomicalMuscleGroup.CHEST, [
        'CHEST',
        'front_delt',
        'TRICEPS',
        'TRICEPS',
        'UNKNOWN',
      ]),
    ).toEqual([AnatomicalMuscleGroup.FRONT_DELT, AnatomicalMuscleGroup.TRICEPS]);

    // Explicit anatomical columns override seed/fallback and still deduplicate
    const explicitResolved = resolveExerciseMuscles({
      id: 'custom-1',
      name: 'Panca Custom',
      category: 'CHEST',
      primaryMuscleGroup: 'CHEST',
      secondaryMuscleGroups: ['CHEST', 'TRICEPS', 'TRICEPS'],
      isUnilateral: false,
    });
    expect(explicitResolved).toEqual({
      primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
      secondaryMuscleGroups: [AnatomicalMuscleGroup.TRICEPS],
      isUnilateral: false,
    });

    // Legacy keyword + category fallbacks
    expect(
      resolveExerciseMuscles({ name: 'French Press Manubri', category: 'ARMS' })
        .primaryMuscleGroup,
    ).toBe(AnatomicalMuscleGroup.TRICEPS);
    expect(
      resolveExerciseMuscles({ name: 'Leg Curl Seduto', category: 'LEGS' })
        .primaryMuscleGroup,
    ).toBe(AnatomicalMuscleGroup.HAMSTRINGS);
    expect(
      resolveExerciseMuscles({ name: 'Corsa Lenta', category: 'CARDIO' }),
    ).toEqual({
      primaryMuscleGroup: null,
      secondaryMuscleGroups: [],
      isUnilateral: false,
    });
  });

  it('calculates fractional volume for compound exercises, configurable secondaryWeight, and exact decimal precision', () => {
    const result = calculateMuscleVolumeHeatmap({
      sessions: [
        {
          logId: 'log-1',
          exercises: [
            {
              exerciseId: 'seed-panca-piana-con-bilanciere',
              exerciseName: 'Panca Piana con Bilanciere',
              sets: [
                { setType: 'WORKING', repsCompleted: 8, weightKg: 80 },
                { setType: 'WORKING', repsCompleted: 8, weightKg: 80 },
                { setType: 'WORKING', repsCompleted: 8, weightKg: 80 },
              ],
            },
            {
              exerciseId: 'seed-military-press-con-bilanciere',
              exerciseName: 'Military Press con Bilanciere',
              sets: [{ setType: 'WORKING', repsCompleted: 6, weightKg: 50 }],
            },
          ],
        },
      ],
    });

    const byMuscle = new Map(result.muscles.map((m) => [m.muscleGroup, m]));

    // CHEST: 3 primary sets = 3.0
    expect(byMuscle.get(AnatomicalMuscleGroup.CHEST)?.primarySets).toBe(3);
    expect(byMuscle.get(AnatomicalMuscleGroup.CHEST)?.secondarySets).toBe(0);
    expect(byMuscle.get(AnatomicalMuscleGroup.CHEST)?.effectiveSets).toBe(3);

    // FRONT_DELT: 1 primary (Military) + 3 * 0.5 secondary (Bench) = 2.5
    const frontDelt = byMuscle.get(AnatomicalMuscleGroup.FRONT_DELT)!;
    expect(frontDelt.primarySets).toBe(1);
    expect(frontDelt.secondarySets).toBe(1.5);
    expect(frontDelt.effectiveSets).toBe(2.5);
    expect(frontDelt.breakdown).toHaveLength(2);

    // TRICEPS: 3 * 0.5 (Bench) + 1 * 0.5 (Military) = 2.0
    const triceps = byMuscle.get(AnatomicalMuscleGroup.TRICEPS)!;
    expect(triceps.primarySets).toBe(0);
    expect(triceps.secondarySets).toBe(2);
    expect(triceps.effectiveSets).toBe(2);

    // Exact decimal precision (0.25) via configurable secondaryWeight
    const quarterResult = calculateMuscleVolumeHeatmap({
      secondaryWeight: 0.25,
      sessions: [
        {
          logId: 'log-q',
          exercises: [
            {
              exerciseId: 'seed-panca-piana-con-bilanciere',
              exerciseName: 'Panca Piana con Bilanciere',
              sets: [{ setType: 'WORKING' }],
            },
          ],
        },
      ],
    });
    const qTriceps = quarterResult.muscles.find(
      (m) => m.muscleGroup === AnatomicalMuscleGroup.TRICEPS,
    )!;
    expect(qTriceps.secondarySets).toBe(0.25);
    expect(qTriceps.effectiveSets).toBe(0.25);

    // Legacy 6-macro rollup verifies SHOULDERS = FRONT_DELT + SIDE_DELT + REAR_DELT
    const shouldersMacro = result.macroSummary.find(
      (m) => m.macroCategory === 'SHOULDERS',
    )!;
    // Military gives 1.0 FRONT_DELT + 0.5 SIDE_DELT; Bench gives 1.5 FRONT_DELT => 3.0 total
    expect(shouldersMacro.effectiveSets).toBe(3);
    expect(shouldersMacro.primarySets).toBe(1);
    expect(shouldersMacro.secondarySets).toBe(2);
  });

  it('excludes warmup sets (both isWarmup & WARMUP setType), skipped exercises, and incomplete sets with diagnostics', () => {
    const result = calculateMuscleVolumeHeatmap({
      sessions: [
        {
          logId: 'log-w',
          exercises: [
            {
              exerciseId: 'seed-squat-posteriore-con-bilanciere',
              exerciseName: 'Squat Posteriore con Bilanciere',
              sets: [
                { setType: 'WARMUP', repsCompleted: 10, weightKg: 60 },
                { isWarmup: true, setType: 'WORKING', repsCompleted: 5, weightKg: 90 },
                { setType: 'WORKING', repsCompleted: 5, weightKg: 110 },
                { setType: 'FAILURE', repsCompleted: 4, weightKg: 110 },
                { setType: 'WORKING', isCompleted: false, repsCompleted: 5, weightKg: 110 },
              ],
            },
            {
              exerciseId: 'seed-leg-extension-quadricipiti',
              exerciseName: 'Leg Extension (Quadricipiti)',
              isSkipped: true,
              sets: [{ setType: 'WORKING', repsCompleted: 12, weightKg: 50 }],
            },
          ],
        },
      ],
    });

    expect(result.periodStats.totalSessions).toBe(1);
    expect(result.periodStats.totalValidWorkingSets).toBe(2);
    expect(result.periodStats.warmupSetsExcluded).toBe(2);

    const quads = result.muscles.find(
      (m) => m.muscleGroup === AnatomicalMuscleGroup.QUADS,
    )!;
    expect(quads.effectiveSets).toBe(2);
  });

  it('counts unilateral exercises as 1 set per execution by default and 2 sets only when explicitly overridden', () => {
    const baseSession = [
      {
        logId: 'log-uni',
        exercises: [
          {
            exerciseId: 'seed-rematore-con-manubrio-singolo',
            exerciseName: 'Rematore con Manubrio Singolo',
            sets: [
              { setType: 'WORKING', repsCompleted: 10, weightKg: 28 },
              { setType: 'WORKING', repsCompleted: 10, weightKg: 28 },
              { setType: 'WORKING', repsCompleted: 10, weightKg: 28 },
            ],
          },
        ],
      },
    ];

    const defaultRes = calculateMuscleVolumeHeatmap({ sessions: baseSession });
    const latsDefault = defaultRes.muscles.find(
      (m) => m.muscleGroup === AnatomicalMuscleGroup.LATS,
    )!;
    expect(latsDefault.primarySets).toBe(3);

    const overrideRes = calculateMuscleVolumeHeatmap({
      sessions: baseSession,
      unilateralDoubleCountOverride: true,
    });
    const latsOverride = overrideRes.muscles.find(
      (m) => m.muscleGroup === AnatomicalMuscleGroup.LATS,
    )!;
    expect(latsOverride.primarySets).toBe(6);
  });

  it('resolves 3-tier MEV/MAV/MRV thresholds with partial null fallback and enforces validation rules', () => {
    const resolved = resolveMuscleVolumeThresholds(
      AnatomicalMuscleGroup.CHEST,
      { mev: 10, mavMin: null, mavMax: 18, mrv: null },
      { mev: null, mavMin: 13, mavMax: null, mrv: 24 },
    );

    expect(resolved.values).toEqual({
      mev: 10, // from USER (mesocycle was null)
      mavMin: 13, // from MESOCYCLE
      mavMax: 18, // from USER (mesocycle was null)
      mrv: 24, // from MESOCYCLE
    });
    expect(resolved.source).toBe('MESOCYCLE');
    expect(resolved.fieldSources).toEqual({
      mev: 'USER',
      mavMin: 'MESOCYCLE',
      mavMax: 'USER',
      mrv: 'MESOCYCLE',
    });

    const userOnly = resolveMuscleVolumeThresholds(
      AnatomicalMuscleGroup.CHEST,
      { mev: 9 },
      null,
    );
    expect(userOnly.source).toBe('USER');
    expect(userOnly.values.mev).toBe(9);
    expect(userOnly.values.mrv).toBe(
      DEFAULT_MUSCLE_VOLUME_THRESHOLDS[AnatomicalMuscleGroup.CHEST].mrv,
    );

    // Validation checks: 0 <= mev <= mavMin <= mavMax <= mrv
    expect(
      validateMuscleVolumeThresholds({ mev: 0, mavMin: 0, mavMax: 0, mrv: 0 }).valid,
    ).toBe(true);
    expect(
      validateMuscleVolumeThresholds({ mev: -1, mavMin: 10, mavMax: 16, mrv: 20 }).valid,
    ).toBe(false);
    expect(
      validateMuscleVolumeThresholds({ mev: 12, mavMin: 10, mavMax: 16, mrv: 20 }).valid,
    ).toBe(false);
    expect(
      validateMuscleVolumeThresholds({ mev: 8, mavMin: 18, mavMax: 16, mrv: 20 }).valid,
    ).toBe(false);
    expect(
      validateMuscleVolumeThresholds({ mev: 8, mavMin: 12, mavMax: 22, mrv: 20 }).valid,
    ).toBe(false);
    expect(
      validateMuscleVolumeThresholds({
        mev: Number.NaN,
        mavMin: 12,
        mavMax: 18,
        mrv: 20,
      }).valid,
    ).toBe(false);
  });

  it('classifies all 5 heatmap states accurately and distinguishes NO_DATA from 0 volume with sessions', () => {
    const thresholds = { mev: 8, mavMin: 12, mavMax: 18, mrv: 22 };

    // 1. NO_DATA when 0 valid working sets in period
    expect(classifyMuscleVolumeStatus(0, 0, thresholds)).toEqual({
      status: MuscleVolumeStatus.NO_DATA,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: false,
    });

    // 2. BELOW_MEV with 0 volume when other muscles had valid working sets in period
    expect(classifyMuscleVolumeStatus(0, 10, thresholds)).toEqual({
      status: MuscleVolumeStatus.BELOW_MEV,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: true,
    });

    expect(classifyMuscleVolumeStatus(7.5, 10, thresholds)).toEqual({
      status: MuscleVolumeStatus.BELOW_MEV,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: false,
    });

    // 3. OPTIMAL_MAV (between mev and mavMin => inIdealMavRange false; between mavMin and mavMax => true)
    expect(classifyMuscleVolumeStatus(8, 10, thresholds)).toEqual({
      status: MuscleVolumeStatus.OPTIMAL_MAV,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: false,
    });
    expect(classifyMuscleVolumeStatus(12, 12, thresholds)).toEqual({
      status: MuscleVolumeStatus.OPTIMAL_MAV,
      inIdealMavRange: true,
      isZeroVolumeWithSessions: false,
    });
    expect(classifyMuscleVolumeStatus(18, 18, thresholds)).toEqual({
      status: MuscleVolumeStatus.OPTIMAL_MAV,
      inIdealMavRange: true,
      isZeroVolumeWithSessions: false,
    });

    // 4. APPROACHING_MRV
    expect(classifyMuscleVolumeStatus(18.5, 20, thresholds)).toEqual({
      status: MuscleVolumeStatus.APPROACHING_MRV,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: false,
    });
    expect(classifyMuscleVolumeStatus(22, 22, thresholds)).toEqual({
      status: MuscleVolumeStatus.APPROACHING_MRV,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: false,
    });

    // 5. OVER_MRV
    expect(classifyMuscleVolumeStatus(22.5, 25, thresholds)).toEqual({
      status: MuscleVolumeStatus.OVER_MRV,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: false,
    });

    // Cardio-only session produces NO_DATA across all 13 muscles
    const cardioOnly = calculateMuscleVolumeHeatmap({
      sessions: [
        {
          logId: 'cardio-1',
          exercises: [
            {
              exerciseId: 'seed-corsa-su-tapis-roulant',
              exerciseName: 'Corsa su Tapis Roulant',
              category: 'CARDIO',
              sets: [{ setType: 'WORKING', repsCompleted: 1 }],
            },
          ],
        },
      ],
    });
    expect(cardioOnly.periodStats.totalValidWorkingSets).toBe(0);
    expect(
      cardioOnly.muscles.every((m) => m.status === MuscleVolumeStatus.NO_DATA),
    ).toBe(true);
  });
});
