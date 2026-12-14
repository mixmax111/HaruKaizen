import { PHYSIOLOGICAL_LIMITS, type TdeeEngineResult } from './tdee-engine.js';

export type DayType = 'WORKOUT' | 'REST';
export type DayTypeSource = 'WORKOUT_LOG' | 'SCHEDULE' | 'DEFAULT';

export interface TargetModeSettings {
  dayTypeCyclingEnabled: boolean;
  workoutDayCalorieDeltaPct: number; // 0..25
  restDayCalorieDeltaPct: number; // -20..0
  carbsModulationPriority: boolean;
  scheduledWorkoutDays: number[]; // ISO weekdays 1 (Mon) .. 7 (Sun)
  autoDetectFromWorkoutLogs: boolean;
  activeAdaptiveTdeeKcal: number | null;
}

export const DEFAULT_TARGET_MODE_SETTINGS: TargetModeSettings = {
  dayTypeCyclingEnabled: false,
  workoutDayCalorieDeltaPct: 10,
  restDayCalorieDeltaPct: -10,
  carbsModulationPriority: true,
  scheduledWorkoutDays: [],
  autoDetectFromWorkoutLogs: true,
  activeAdaptiveTdeeKcal: null,
};

export interface DayTypeTargetModulationResult {
  dayType: DayType;
  isModulated: boolean;
  targetCalories: number;
  targetProteinG: number;
  targetCarbsG: number;
  targetFatG: number;
  targetFiberG: number;
  calorieDeltaKcal: number;
  carbDeltaG: number;
  floorAdjustmentApplied: boolean;
  advisoryWarnings: string[];
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseStrictFiniteNumber(value: unknown): number | null {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    (typeof value !== 'number' && typeof value !== 'string')
  ) {
    return null;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function normalizeTargetModeSettings(raw: unknown): TargetModeSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_TARGET_MODE_SETTINGS,
      scheduledWorkoutDays: [...DEFAULT_TARGET_MODE_SETTINGS.scheduledWorkoutDays],
    };
  }

  const obj = raw as Record<string, unknown>;

  const dayTypeCyclingEnabled =
    typeof obj.dayTypeCyclingEnabled === 'boolean'
      ? obj.dayTypeCyclingEnabled
      : DEFAULT_TARGET_MODE_SETTINGS.dayTypeCyclingEnabled;

  const rawWorkoutPct = parseStrictFiniteNumber(obj.workoutDayCalorieDeltaPct);
  const workoutDayCalorieDeltaPct =
    rawWorkoutPct !== null
      ? Math.round(clampNumber(rawWorkoutPct, 0, 25) * 10) / 10
      : DEFAULT_TARGET_MODE_SETTINGS.workoutDayCalorieDeltaPct;

  const rawRestPct = parseStrictFiniteNumber(obj.restDayCalorieDeltaPct);
  const restDayCalorieDeltaPct =
    rawRestPct !== null
      ? Math.round(clampNumber(rawRestPct, -20, 0) * 10) / 10
      : DEFAULT_TARGET_MODE_SETTINGS.restDayCalorieDeltaPct;

  const carbsModulationPriority =
    typeof obj.carbsModulationPriority === 'boolean'
      ? obj.carbsModulationPriority
      : DEFAULT_TARGET_MODE_SETTINGS.carbsModulationPriority;

  const scheduledWorkoutDays = Array.isArray(obj.scheduledWorkoutDays)
    ? Array.from(
        new Set(
          obj.scheduledWorkoutDays
            .map((d) => parseStrictFiniteNumber(d))
            .filter(
              (d): d is number =>
                d !== null && Number.isInteger(d) && d >= 1 && d <= 7,
            ),
        ),
      ).sort((a, b) => a - b)
    : [];

  const autoDetectFromWorkoutLogs =
    typeof obj.autoDetectFromWorkoutLogs === 'boolean'
      ? obj.autoDetectFromWorkoutLogs
      : DEFAULT_TARGET_MODE_SETTINGS.autoDetectFromWorkoutLogs;

  let activeAdaptiveTdeeKcal: number | null = null;
  const parsedAdaptive = parseStrictFiniteNumber(obj.activeAdaptiveTdeeKcal);
  if (parsedAdaptive !== null && parsedAdaptive >= 1100 && parsedAdaptive <= 5500) {
    activeAdaptiveTdeeKcal = Math.round(parsedAdaptive);
  }

  return {
    dayTypeCyclingEnabled,
    workoutDayCalorieDeltaPct,
    restDayCalorieDeltaPct,
    carbsModulationPriority,
    scheduledWorkoutDays,
    autoDetectFromWorkoutLogs,
    activeAdaptiveTdeeKcal,
  };
}

export function resolveDayType(
  dateStr: string,
  hasWorkoutLogOnDate: boolean,
  settings: TargetModeSettings,
): { dayType: DayType; source: DayTypeSource } {
  if (settings.autoDetectFromWorkoutLogs && hasWorkoutLogOnDate) {
    return { dayType: 'WORKOUT', source: 'WORKOUT_LOG' };
  }

  const normalizedDate = dateStr.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) {
    const parsed = new Date(`${normalizedDate}T12:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) {
      const isoWeekday = parsed.getUTCDay() || 7;
      if (settings.scheduledWorkoutDays.includes(isoWeekday)) {
        return { dayType: 'WORKOUT', source: 'SCHEDULE' };
      }
    }
  }

  return { dayType: 'REST', source: 'DEFAULT' };
}

export function applyDayTypeTargetModulation(
  baseTargets: TdeeEngineResult,
  weightKg: number,
  sex: 'M' | 'F',
  dayType: DayType,
  settings: TargetModeSettings,
): DayTypeTargetModulationResult {
  const advisoryWarnings = [...baseTargets.advisoryWarnings];

  if (!settings.dayTypeCyclingEnabled || baseTargets.isSpecialGroup || !baseTargets.isAgeKnown) {
    return {
      dayType,
      isModulated: false,
      targetCalories: baseTargets.targetCalories,
      targetProteinG: baseTargets.targetProteinG,
      targetCarbsG: baseTargets.targetCarbsG,
      targetFatG: baseTargets.targetFatG,
      targetFiberG: baseTargets.targetFiberG,
      calorieDeltaKcal: 0,
      carbDeltaG: 0,
      floorAdjustmentApplied: baseTargets.floorAdjustmentApplied,
      advisoryWarnings,
    };
  }

  const pct =
    dayType === 'WORKOUT'
      ? settings.workoutDayCalorieDeltaPct
      : settings.restDayCalorieDeltaPct;

  const rawModulatedKcal = Math.round(baseTargets.targetCalories * (1 + pct / 100));
  const minFloor =
    sex === 'M'
      ? PHYSIOLOGICAL_LIMITS.MIN_CALORIC_FLOOR_MALE
      : PHYSIOLOGICAL_LIMITS.MIN_CALORIC_FLOOR_FEMALE;

  let floorAdjustmentApplied = baseTargets.floorAdjustmentApplied;
  let modulatedCalories = rawModulatedKcal;
  if (rawModulatedKcal < minFloor) {
    modulatedCalories = minFloor;
    floorAdjustmentApplied = true;
    advisoryWarnings.push(
      `Il target del giorno di riposo (${rawModulatedKcal} kcal) è stato protetto al pavimento minimo di sicurezza fisiologica (${minFloor} kcal).`,
    );
  }

  const calorieDeltaKcal = modulatedCalories - baseTargets.targetCalories;
  const targetProteinG = baseTargets.targetProteinG;
  const safeWeightKg = Math.max(25, Number.isFinite(weightKg) ? weightKg : 70);
  const minFatG = Math.round(safeWeightKg * PHYSIOLOGICAL_LIMITS.MIN_FAT_PER_KG);
  const PRACTICAL_MIN_CARBS_G = 30;

  let targetCarbsG = baseTargets.targetCarbsG;
  let targetFatG = baseTargets.targetFatG;

  if (settings.carbsModulationPriority) {
    const desiredCarbsG = Math.round(baseTargets.targetCarbsG + calorieDeltaKcal / 4);
    if (desiredCarbsG >= PRACTICAL_MIN_CARBS_G) {
      targetCarbsG = desiredCarbsG;
    } else {
      targetCarbsG = PRACTICAL_MIN_CARBS_G;
      const remainingKcalForFat = Math.max(
        minFatG * 9,
        modulatedCalories - targetProteinG * 4 - targetCarbsG * 4,
      );
      targetFatG = Math.max(minFatG, Math.round(remainingKcalForFat / 9));
    }
  } else {
    // Distribuzione bilanciata carboidrati/grassi mantendo le proteine costanti
    const remainingKcal = Math.max(0, modulatedCalories - targetProteinG * 4);
    const currentNonProteinKcal = Math.max(1, baseTargets.targetCarbsG * 4 + baseTargets.targetFatG * 9);
    const carbShare = (baseTargets.targetCarbsG * 4) / currentNonProteinKcal;
    const rawCarbsG = Math.round((remainingKcal * carbShare) / 4);
    targetCarbsG = Math.max(PRACTICAL_MIN_CARBS_G, rawCarbsG);
    targetFatG = Math.max(
      minFatG,
      Math.round((remainingKcal - targetCarbsG * 4) / 9),
    );
  }

  const targetFiberG = Math.round(
    (modulatedCalories / 1000) * PHYSIOLOGICAL_LIMITS.FIBER_PER_1000_KCAL,
  );
  const carbDeltaG = targetCarbsG - baseTargets.targetCarbsG;

  return {
    dayType,
    isModulated: calorieDeltaKcal !== 0 || carbDeltaG !== 0,
    targetCalories: modulatedCalories,
    targetProteinG,
    targetCarbsG,
    targetFatG,
    targetFiberG,
    calorieDeltaKcal,
    carbDeltaG,
    floorAdjustmentApplied,
    advisoryWarnings,
  };
}
