import { describe, expect, it } from 'vitest';
import { calculateNutritionalTargets } from './tdee-engine.js';
import {
  applyDayTypeTargetModulation,
  DEFAULT_TARGET_MODE_SETTINGS,
  normalizeTargetModeSettings,
  resolveDayType,
} from './day-type-targets.js';

describe('Workout / Rest Day V3 Target Modulation', () => {
  it('normalizes targetModeSettings and clamps bounds & scheduled weekdays cleanly', () => {
    const normalized = normalizeTargetModeSettings({
      dayTypeCyclingEnabled: true,
      workoutDayCalorieDeltaPct: 40, // clamped to 25
      restDayCalorieDeltaPct: -50, // clamped to -20
      scheduledWorkoutDays: [5, 1, 1, 9, 0, 3],
      activeAdaptiveTdeeKcal: 2650.4,
    });

    expect(normalized).toEqual({
      dayTypeCyclingEnabled: true,
      workoutDayCalorieDeltaPct: 25,
      restDayCalorieDeltaPct: -20,
      carbsModulationPriority: true,
      scheduledWorkoutDays: [1, 3, 5],
      autoDetectFromWorkoutLogs: true,
      activeAdaptiveTdeeKcal: 2650,
    });
  });

  it('resolves dayType prioritizing logged workouts over schedule when autoDetect is enabled', () => {
    const settings = {
      ...DEFAULT_TARGET_MODE_SETTINGS,
      dayTypeCyclingEnabled: true,
      scheduledWorkoutDays: [1, 3, 5], // Mon, Wed, Fri
      autoDetectFromWorkoutLogs: true,
    };

    // 2026-12-14 is Monday (ISO 1), 2026-12-15 is Tuesday (ISO 2)
    expect(resolveDayType('2026-12-15', true, settings)).toEqual({
      dayType: 'WORKOUT',
      source: 'WORKOUT_LOG',
    });
    expect(resolveDayType('2026-12-14', false, settings)).toEqual({
      dayType: 'WORKOUT',
      source: 'SCHEDULE',
    });
    expect(resolveDayType('2026-12-15', false, settings)).toEqual({
      dayType: 'REST',
      source: 'DEFAULT',
    });
  });

  it('modulates workout (+10%) and rest (-10%) calories into carbohydrates while keeping protein constant', () => {
    const baseTargets = calculateNutritionalTargets({
      weightKg: 80,
      heightCm: 180,
      sex: 'M',
      birthDate: '1993-04-12',
      lifestyleMultiplier: 1.5,
      targetMode: 'AUTO',
      goalType: 'MAINTENANCE',
    });

    const settings = {
      ...DEFAULT_TARGET_MODE_SETTINGS,
      dayTypeCyclingEnabled: true,
      workoutDayCalorieDeltaPct: 10,
      restDayCalorieDeltaPct: -10,
      carbsModulationPriority: true,
    };

    const workoutDay = applyDayTypeTargetModulation(baseTargets, 80, 'M', 'WORKOUT', settings);
    const restDay = applyDayTypeTargetModulation(baseTargets, 80, 'M', 'REST', settings);

    expect(workoutDay.isModulated).toBe(true);
    expect(workoutDay.targetCalories).toBe(Math.round(baseTargets.targetCalories * 1.1));
    expect(workoutDay.targetProteinG).toBe(baseTargets.targetProteinG);
    expect(workoutDay.targetCarbsG).toBeGreaterThan(baseTargets.targetCarbsG);
    expect(workoutDay.calorieDeltaKcal).toBeGreaterThan(0);

    expect(restDay.isModulated).toBe(true);
    expect(restDay.targetCalories).toBe(Math.round(baseTargets.targetCalories * 0.9));
    expect(restDay.targetProteinG).toBe(baseTargets.targetProteinG);
    expect(restDay.targetCarbsG).toBeLessThan(baseTargets.targetCarbsG);
    expect(restDay.calorieDeltaKcal).toBeLessThan(0);
  });

  it('enforces caloric safety floors on rest day and disables cycling for special groups', () => {
    const femaleLowTargets = calculateNutritionalTargets({
      weightKg: 50,
      heightCm: 158,
      sex: 'F',
      birthDate: '1995-01-01',
      lifestyleMultiplier: 1.2,
      targetMode: 'AUTO',
      goalType: 'CUT',
      deficitPct: 20,
    });
    const settings = {
      ...DEFAULT_TARGET_MODE_SETTINGS,
      dayTypeCyclingEnabled: true,
      restDayCalorieDeltaPct: -20,
    };

    const restFemale = applyDayTypeTargetModulation(femaleLowTargets, 50, 'F', 'REST', settings);
    expect(restFemale.targetCalories).toBeGreaterThanOrEqual(1200);
    expect(restFemale.floorAdjustmentApplied).toBe(true);

    const pregnantTargets = calculateNutritionalTargets({
      weightKg: 62,
      heightCm: 165,
      sex: 'F',
      birthDate: '1995-01-01',
      isPregnant: true,
    });
    const restPregnant = applyDayTypeTargetModulation(pregnantTargets, 62, 'F', 'REST', settings);
    expect(restPregnant.isModulated).toBe(false);
    expect(restPregnant.targetCalories).toBe(pregnantTargets.targetCalories);
  });

  it('rejects null/boolean/empty-string coercion, handles balanced modulation, and protects fat floor on low-carb rest days', () => {
    const coerced = normalizeTargetModeSettings({
      workoutDayCalorieDeltaPct: null,
      restDayCalorieDeltaPct: '',
      scheduledWorkoutDays: [true, false, null, '', 1, 7, 1.5],
      activeAdaptiveTdeeKcal: true,
    });
    expect(coerced.workoutDayCalorieDeltaPct).toBe(10);
    expect(coerced.restDayCalorieDeltaPct).toBe(-10);
    expect(coerced.scheduledWorkoutDays).toEqual([1, 7]);
    expect(coerced.activeAdaptiveTdeeKcal).toBeNull();

    // Sunday (ISO 7) scheduled workout + autoDetect disabled ignores hasWorkoutLogOnDate on Tuesday
    const schedOnlySettings = normalizeTargetModeSettings({
      dayTypeCyclingEnabled: true,
      scheduledWorkoutDays: [1, 7],
      autoDetectFromWorkoutLogs: false,
    });
    expect(resolveDayType('2026-12-20', false, schedOnlySettings)).toEqual({
      dayType: 'WORKOUT',
      source: 'SCHEDULE',
    });
    expect(resolveDayType('2026-12-15', true, schedOnlySettings)).toEqual({
      dayType: 'REST',
      source: 'DEFAULT',
    });

    // Balanced modulation (carbsModulationPriority = false) preserves protein and shifts both carbs and fat
    const base = calculateNutritionalTargets({
      weightKg: 82,
      heightCm: 182,
      sex: 'M',
      birthDate: '1992-03-15',
      lifestyleMultiplier: 1.55,
      targetMode: 'AUTO',
      goalType: 'BULK',
      surplusPct: 10,
    });
    const balancedWorkout = applyDayTypeTargetModulation(base, 82, 'M', 'WORKOUT', {
      ...DEFAULT_TARGET_MODE_SETTINGS,
      dayTypeCyclingEnabled: true,
      workoutDayCalorieDeltaPct: 15,
      carbsModulationPriority: false,
    });
    expect(balancedWorkout.targetProteinG).toBe(base.targetProteinG);
    expect(balancedWorkout.targetCarbsG).toBeGreaterThan(base.targetCarbsG);
    expect(balancedWorkout.targetFatG).toBeGreaterThan(base.targetFatG);

    // Low-carb manual rest day protects PRACTICAL_MIN_CARBS_G (30g) and MIN_FAT_PER_KG
    const manualLowCarb = calculateNutritionalTargets({
      weightKg: 70,
      heightCm: 175,
      sex: 'M',
      birthDate: '1992-03-15',
      targetMode: 'MANUAL',
      manualTargets: {
        targetCalories: 1700,
        targetProteinG: 160,
        targetCarbsG: 45,
        targetFatG: 98,
        targetFiberG: 24,
      },
    });
    const restLowCarb = applyDayTypeTargetModulation(manualLowCarb, 70, 'M', 'REST', {
      ...DEFAULT_TARGET_MODE_SETTINGS,
      dayTypeCyclingEnabled: true,
      restDayCalorieDeltaPct: -12,
      carbsModulationPriority: true,
    });
    expect(restLowCarb.targetCarbsG).toBeGreaterThanOrEqual(30);
    expect(restLowCarb.targetFatG).toBeGreaterThanOrEqual(Math.round(70 * 0.5));

    // Unknown DOB disables cycling
    const unknownDobTargets = calculateNutritionalTargets({
      weightKg: 70,
      heightCm: 175,
      sex: 'M',
      birthDate: null,
    });
    expect(
      applyDayTypeTargetModulation(unknownDobTargets, 70, 'M', 'WORKOUT', {
        ...DEFAULT_TARGET_MODE_SETTINGS,
        dayTypeCyclingEnabled: true,
      }).isModulated,
    ).toBe(false);
  });
});
