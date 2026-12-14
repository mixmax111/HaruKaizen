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

export function calculateHydrationTargetMl(input: CalculateHydrationTargetInput): number {
  if (
    input.customTargetMl !== null &&
    input.customTargetMl !== undefined &&
    Number.isFinite(input.customTargetMl) &&
    input.customTargetMl >= HYDRATION_LIMITS.MIN_TARGET_ML &&
    input.customTargetMl <= HYDRATION_LIMITS.MAX_TARGET_ML
  ) {
    return Math.round(input.customTargetMl);
  }

  const rawWeight = Number(input.weightKg);
  if (!Number.isFinite(rawWeight) || rawWeight <= 0) {
    const workoutBonusOnly =
      Number.isFinite(input.workoutMinutesToday) && (input.workoutMinutesToday ?? 0) > 0
        ? Math.round(((input.workoutMinutesToday ?? 0) / 60) * 500)
        : 0;
    const rounded = Math.round((HYDRATION_LIMITS.DEFAULT_TARGET_ML + workoutBonusOnly) / 50) * 50;
    return Math.min(4500, Math.max(1500, rounded));
  }

  const clampedWeight = Math.min(160, Math.max(35, rawWeight));
  const workoutMins = Math.max(0, Number(input.workoutMinutesToday) || 0);
  const workoutBonusMl = Math.round((workoutMins / 60) * 500);
  const rawMl = clampedWeight * 35 + workoutBonusMl;
  const rounded50 = Math.round(rawMl / 50) * 50;
  return Math.min(4500, Math.max(1500, rounded50));
}

export function calculateDailyHydrationSummary(
  entries: Array<{ amountMl: number }>,
  targetMl: number,
): DailyHydrationSummary {
  const safeTarget =
    Number.isFinite(targetMl) && targetMl >= HYDRATION_LIMITS.MIN_TARGET_ML
      ? Math.round(targetMl)
      : HYDRATION_LIMITS.DEFAULT_TARGET_ML;

  let totalMl = 0;
  let entriesCount = 0;
  for (const e of entries) {
    const ml = Number(e.amountMl);
    if (Number.isFinite(ml) && ml > 0) {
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
