export const HYDRATION_QUICK_PRESETS_ML = [250, 500, 750] as const;

export const HYDRATION_LIMITS = {
  MIN_TARGET_ML: 1000,
  MAX_TARGET_ML: 6000,
  DEFAULT_TARGET_ML: 2500,
  MIN_ENTRY_ML: 10,
  MAX_ENTRY_ML: 3000,
} as const;

export interface CalculateHydrationTargetInput {
  weightKg?: number | null;
  workoutMinutesToday?: number | null;
  customTargetMl?: number | null;
}

export interface DailyHydrationSummary {
  totalMl: number;
  targetMl: number;
  remainingMl: number;
  percentComplete: number;
  entriesCount: number;
  isGoalReached: boolean;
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

export function calculateHydrationTargetMl(input: CalculateHydrationTargetInput): number {
  const customTarget = parseStrictFiniteNumber(input.customTargetMl);
  if (
    customTarget !== null &&
    customTarget >= HYDRATION_LIMITS.MIN_TARGET_ML &&
    customTarget <= HYDRATION_LIMITS.MAX_TARGET_ML
  ) {
    return Math.round(customTarget);
  }

  const rawWeight = parseStrictFiniteNumber(input.weightKg);
  const parsedWorkoutMins = parseStrictFiniteNumber(input.workoutMinutesToday);
  if (rawWeight === null || rawWeight <= 0) {
    const workoutBonusOnly =
      parsedWorkoutMins !== null && parsedWorkoutMins > 0
        ? Math.round((parsedWorkoutMins / 60) * 500)
        : 0;
    const rounded = Math.round((HYDRATION_LIMITS.DEFAULT_TARGET_ML + workoutBonusOnly) / 50) * 50;
    return Math.min(4500, Math.max(1500, rounded));
  }

  const clampedWeight = Math.min(160, Math.max(35, rawWeight));
  const workoutMins = Math.max(0, parsedWorkoutMins ?? 0);
  const workoutBonusMl = Math.round((workoutMins / 60) * 500);
  const rawMl = clampedWeight * 35 + workoutBonusMl;
  const rounded50 = Math.round(rawMl / 50) * 50;
  return Math.min(4500, Math.max(1500, rounded50));
}

export function calculateDailyHydrationSummary(
  entries: Array<{ amountMl: number }>,
  targetMl: number,
): DailyHydrationSummary {
  const parsedTarget = parseStrictFiniteNumber(targetMl);
  const safeTarget =
    parsedTarget !== null && parsedTarget >= HYDRATION_LIMITS.MIN_TARGET_ML
      ? Math.round(parsedTarget)
      : HYDRATION_LIMITS.DEFAULT_TARGET_ML;

  let totalMl = 0;
  let entriesCount = 0;
  for (const e of entries) {
    const ml = parseStrictFiniteNumber(e.amountMl);
    if (ml !== null && ml > 0) {
      totalMl += Math.round(ml);
      entriesCount += 1;
    }
  }

  const remainingMl = Math.max(0, safeTarget - totalMl);
  const percentComplete = Math.min(100, Math.round((totalMl / safeTarget) * 100));
  const isGoalReached = totalMl >= safeTarget;

  return {
    totalMl,
    targetMl: safeTarget,
    remainingMl,
    percentComplete,
    entriesCount,
    isGoalReached,
  };
}
