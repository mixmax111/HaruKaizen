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
});
