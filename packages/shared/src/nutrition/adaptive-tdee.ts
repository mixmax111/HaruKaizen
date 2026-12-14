import {
  calculateNutritionalTargets,
  CLINICAL_DISCLAIMER_SPECIAL_GROUP,
  PHYSIOLOGICAL_LIMITS,
  type TdeeEngineInput,
} from './tdee-engine.js';

export const ADAPTIVE_TDEE_CONSTANTS = {
  KCAL_PER_KG_BODYWEIGHT: 7700,
  EWMA_ALPHA: 0.2,
  MIN_WEIGH_IN_DAYS: 4,
  MIN_SPAN_DAYS: 7,
  MIN_NUTRITION_DAYS: 7,
  MIN_VALID_LOG_KCAL: 500,
  MAX_WEEKLY_TDEE_SHIFT_KCAL: 150,
  MAX_WEEKLY_TARGET_DELTA_KCAL: 200,
  ADAPTIVE_TDEE_BLEND_WEIGHT: 0.35,
  MIN_TDEE_KCAL: 1100,
  MAX_TDEE_KCAL: 5500,
} as const;

export interface WeighInPoint {
  date: string; // YYYY-MM-DD (or ISO string normalized to YYYY-MM-DD)
  weightKg: number;
}

export interface DailyNutritionPoint {
  date: string; // YYYY-MM-DD
  calories: number;
}

export interface WeightTrendPoint {
  date: string;
  rawWeightKg: number;
  trendWeightKg: number;
}

export interface WeightTrendResult {
  series: WeightTrendPoint[];
  currentTrendWeightKg: number | null;
  startTrendWeightKg: number | null;
  totalDeltaKg: number;
  weeklyDeltaKg: number;
  spanDays: number;
  weighInDaysCount: number;
}

export type AdaptiveCheckInStatus =
  | 'READY'
  | 'INSUFFICIENT_DATA'
  | 'BLOCKED_AGE_UNKNOWN'
  | 'BLOCKED_SPECIAL_GROUP';

export type AdaptiveConfidence = 'LOW' | 'MEDIUM' | 'HIGH';

export interface AdaptiveTdeeCalculationInput {
  weighIns: WeighInPoint[];
  dailyIntakes: DailyNutritionPoint[];
  tdeeInput: Omit<TdeeEngineInput, 'weightKg' | 'adaptiveTdeeOverride'> & {
    fallbackWeightKg?: number;
  };
  previousAdaptiveTdeeKcal?: number | null;
  windowStartDate?: string | null;
  windowEndDate?: string | null;
}

export interface AdaptiveCheckInProposal {
  status: AdaptiveCheckInStatus;
  canPropose: boolean;
  confidence: AdaptiveConfidence;
  windowStart: string | null;
  windowEnd: string | null;
  spanDays: number;
  weighInDaysCount: number;
  nutritionDaysCount: number;
  trendWeightStartKg: number | null;
  trendWeightEndKg: number | null;
  weeklyWeightDeltaKg: number;
  avgDailyIntakeKcal: number | null;
  baselineMifflinTdeeKcal: number | null;
  priorTdeeKcal: number | null;
  estimatedTdeeKcal: number | null;
  previousTargetKcal: number;
  proposedTargetKcal: number;
  proposedProteinG: number;
  proposedCarbsG: number;
  proposedFatG: number;
  proposedFiberG: number;
  calorieDeltaFromPrevious: number;
  floorAdjustmentApplied: boolean;
  advisoryWarnings: string[];
  clinicalDisclaimer?: string;
  rationale: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}/;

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

function toUtcDateKey(input: string): string | null {
  const trimmed = input?.trim();
  if (!trimmed || !DATE_RE.test(trimmed)) return null;
  const datePart = trimmed.slice(0, 10);
  const parsed = new Date(`${datePart}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10) === datePart ? datePart : null;
}

function diffDaysUtc(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T12:00:00Z`).getTime();
  const end = new Date(`${endDate}T12:00:00Z`).getTime();
  return Math.round((end - start) / 86_400_000);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function calculateWeightTrend(weighIns: WeighInPoint[]): WeightTrendResult {
  const byDate = new Map<string, number>();

  for (const item of weighIns) {
    const key = toUtcDateKey(item.date);
    if (!key) continue;
    const weight = parseStrictFiniteNumber(item.weightKg);
    if (weight === null || weight <= 20 || weight >= 400) continue;
    byDate.set(key, weight);
  }

  const sortedDates = Array.from(byDate.keys()).sort();
  if (sortedDates.length === 0) {
    return {
      series: [],
      currentTrendWeightKg: null,
      startTrendWeightKg: null,
      totalDeltaKg: 0,
      weeklyDeltaKg: 0,
      spanDays: 0,
      weighInDaysCount: 0,
    };
  }

  const series: WeightTrendPoint[] = [];
  let trend = byDate.get(sortedDates[0])!;

  for (let i = 0; i < sortedDates.length; i++) {
    const date = sortedDates[i];
    const rawWeightKg = byDate.get(date)!;

    if (i === 0) {
      trend = rawWeightKg;
    } else {
      const gapDays = clamp(diffDaysUtc(sortedDates[i - 1], date), 1, 7);
      const effectiveAlpha =
        1 - Math.pow(1 - ADAPTIVE_TDEE_CONSTANTS.EWMA_ALPHA, gapDays);
      trend = trend + effectiveAlpha * (rawWeightKg - trend);
    }

    series.push({
      date,
      rawWeightKg: round2(rawWeightKg),
      trendWeightKg: round2(trend),
    });
  }

  const first = series[0];
  const last = series[series.length - 1];
  const spanDays = Math.max(0, diffDaysUtc(first.date, last.date));
  const totalDeltaKg = round2(last.trendWeightKg - first.trendWeightKg);
  const weeklyDeltaKg = spanDays >= 1 ? round2((totalDeltaKg / spanDays) * 7) : 0;

  return {
    series,
    currentTrendWeightKg: last.trendWeightKg,
    startTrendWeightKg: first.trendWeightKg,
    totalDeltaKg,
    weeklyDeltaKg,
    spanDays,
    weighInDaysCount: series.length,
  };
}

function rebalanceMacrosForTargetCalories(
  targetCalories: number,
  weightKg: number,
  baseProteinG: number,
  fatPct: number,
): {
  targetProteinG: number;
  targetCarbsG: number;
  targetFatG: number;
  targetFiberG: number;
  advisoryWarnings: string[];
} {
  const advisoryWarnings: string[] = [];
  const safeWeightKg = Math.max(25, weightKg);
  let targetProteinG = baseProteinG;
  const minProteinG = Math.round(safeWeightKg * PHYSIOLOGICAL_LIMITS.PROTEIN_MIN_G_KG);
  const minFatG = Math.round(safeWeightKg * PHYSIOLOGICAL_LIMITS.MIN_FAT_PER_KG);
  let targetFatG = Math.max(minFatG, Math.round((targetCalories * (fatPct / 100)) / 9));

  const PRACTICAL_MIN_CARBS_G = 30;
  const minCarbsKcal = PRACTICAL_MIN_CARBS_G * 4;
  if (targetProteinG * 4 + targetFatG * 9 + minCarbsKcal > targetCalories) {
    const maxProteinGAllowed = Math.floor((targetCalories - targetFatG * 9 - minCarbsKcal) / 4);
    const adjustedProtein = Math.max(minProteinG, maxProteinGAllowed);
    if (adjustedProtein < targetProteinG) {
      targetProteinG = adjustedProtein;
      advisoryWarnings.push(
        `Per preservare almeno ${PRACTICAL_MIN_CARBS_G}g di carboidrati e i grassi essenziali, le proteine sono state scalate a ${targetProteinG}g.`,
      );
    }
  }

  const rawCarbsG = Math.round((targetCalories - targetProteinG * 4 - targetFatG * 9) / 4);
  const targetCarbsG = Math.max(PRACTICAL_MIN_CARBS_G, rawCarbsG);
  const targetFiberG = Math.round(
    (targetCalories / 1000) * PHYSIOLOGICAL_LIMITS.FIBER_PER_1000_KCAL,
  );

  return {
    targetProteinG,
    targetCarbsG,
    targetFatG,
    targetFiberG,
    advisoryWarnings,
  };
}

export function calculateAdaptiveTdee(
  input: AdaptiveTdeeCalculationInput,
): { weightTrend: WeightTrendResult; proposal: AdaptiveCheckInProposal } {
  const windowStartKey = input.windowStartDate ? toUtcDateKey(input.windowStartDate) : null;
  const windowEndKey = input.windowEndDate ? toUtcDateKey(input.windowEndDate) : null;

  const filteredWeighIns = input.weighIns.filter((w) => {
    const key = toUtcDateKey(w.date);
    if (!key) return false;
    if (windowStartKey && key < windowStartKey) return false;
    if (windowEndKey && key > windowEndKey) return false;
    return true;
  });

  const weightTrend = calculateWeightTrend(filteredWeighIns);

  // Somma calorie giornaliere solo sui giorni completi (>= 500 kcal) per evitare distorsioni da giorni non tracciati
  const intakeByDate = new Map<string, number>();
  for (const entry of input.dailyIntakes) {
    const key = toUtcDateKey(entry.date);
    if (!key) continue;
    if (windowStartKey && key < windowStartKey) continue;
    if (windowEndKey && key > windowEndKey) continue;
    const kcal = parseStrictFiniteNumber(entry.calories);
    if (kcal === null || kcal < 0) continue;
    intakeByDate.set(key, (intakeByDate.get(key) ?? 0) + kcal);
  }

  const validIntakeDays = Array.from(intakeByDate.entries())
    .filter(([, kcal]) => kcal >= ADAPTIVE_TDEE_CONSTANTS.MIN_VALID_LOG_KCAL)
    .sort(([a], [b]) => a.localeCompare(b));

  const nutritionDaysCount = validIntakeDays.length;
  const avgDailyIntakeKcal =
    nutritionDaysCount > 0
      ? Math.round(validIntakeDays.reduce((sum, [, kcal]) => sum + kcal, 0) / nutritionDaysCount)
      : null;

  const fallbackWeight = input.tdeeInput.fallbackWeightKg ?? 75;
  const activeWeightKg = weightTrend.currentTrendWeightKg ?? fallbackWeight;

  const baselineTargets = calculateNutritionalTargets({
    ...input.tdeeInput,
    weightKg: activeWeightKg,
    adaptiveTdeeOverride: null,
  });

  const currentTargets = calculateNutritionalTargets({
    ...input.tdeeInput,
    weightKg: activeWeightKg,
    adaptiveTdeeOverride: input.previousAdaptiveTdeeKcal ?? null,
  });

  const resolvedWindowStart =
    windowStartKey ?? weightTrend.series[0]?.date ?? validIntakeDays[0]?.[0] ?? null;
  const resolvedWindowEnd =
    windowEndKey ??
    weightTrend.series[weightTrend.series.length - 1]?.date ??
    validIntakeDays[validIntakeDays.length - 1]?.[0] ??
    null;

  if (!baselineTargets.isAgeKnown) {
    return {
      weightTrend,
      proposal: {
        status: 'BLOCKED_AGE_UNKNOWN',
        canPropose: false,
        confidence: 'LOW',
        windowStart: resolvedWindowStart,
        windowEnd: resolvedWindowEnd,
        spanDays: weightTrend.spanDays,
        weighInDaysCount: weightTrend.weighInDaysCount,
        nutritionDaysCount,
        trendWeightStartKg: weightTrend.startTrendWeightKg,
        trendWeightEndKg: weightTrend.currentTrendWeightKg,
        weeklyWeightDeltaKg: weightTrend.weeklyDeltaKg,
        avgDailyIntakeKcal,
        baselineMifflinTdeeKcal: baselineTargets.baseTdee,
        priorTdeeKcal: input.previousAdaptiveTdeeKcal ?? baselineTargets.baseTdee,
        estimatedTdeeKcal: null,
        previousTargetKcal: currentTargets.targetCalories,
        proposedTargetKcal: currentTargets.targetCalories,
        proposedProteinG: currentTargets.targetProteinG,
        proposedCarbsG: currentTargets.targetCarbsG,
        proposedFatG: currentTargets.targetFatG,
        proposedFiberG: currentTargets.targetFiberG,
        calorieDeltaFromPrevious: 0,
        floorAdjustmentApplied: currentTargets.floorAdjustmentApplied,
        advisoryWarnings: baselineTargets.advisoryWarnings,
        clinicalDisclaimer: baselineTargets.clinicalDisclaimer,
        rationale:
          'Data di nascita mancante nel profilo: completa i dati biometrici prima di attivare il check-in adattivo.',
      },
    };
  }

  if (baselineTargets.isSpecialGroup) {
    return {
      weightTrend,
      proposal: {
        status: 'BLOCKED_SPECIAL_GROUP',
        canPropose: false,
        confidence: 'LOW',
        windowStart: resolvedWindowStart,
        windowEnd: resolvedWindowEnd,
        spanDays: weightTrend.spanDays,
        weighInDaysCount: weightTrend.weighInDaysCount,
        nutritionDaysCount,
        trendWeightStartKg: weightTrend.startTrendWeightKg,
        trendWeightEndKg: weightTrend.currentTrendWeightKg,
        weeklyWeightDeltaKg: weightTrend.weeklyDeltaKg,
        avgDailyIntakeKcal,
        baselineMifflinTdeeKcal: baselineTargets.baseTdee,
        priorTdeeKcal: input.previousAdaptiveTdeeKcal ?? baselineTargets.baseTdee,
        estimatedTdeeKcal: null,
        previousTargetKcal: currentTargets.targetCalories,
        proposedTargetKcal: currentTargets.targetCalories,
        proposedProteinG: currentTargets.targetProteinG,
        proposedCarbsG: currentTargets.targetCarbsG,
        proposedFatG: currentTargets.targetFatG,
        proposedFiberG: currentTargets.targetFiberG,
        calorieDeltaFromPrevious: 0,
        floorAdjustmentApplied: currentTargets.floorAdjustmentApplied,
        advisoryWarnings: baselineTargets.advisoryWarnings,
        clinicalDisclaimer: CLINICAL_DISCLAIMER_SPECIAL_GROUP,
        rationale:
          'Adattamento automatico disabilitato per tutela clinica (minori di 18 anni, gravidanza o allattamento). Segui esclusivamente target manuali concordati con il medico.',
      },
    };
  }

  const hasEnoughWeighIns = weightTrend.weighInDaysCount >= ADAPTIVE_TDEE_CONSTANTS.MIN_WEIGH_IN_DAYS;
  const hasEnoughSpan = weightTrend.spanDays >= ADAPTIVE_TDEE_CONSTANTS.MIN_SPAN_DAYS;
  const hasEnoughNutrition = nutritionDaysCount >= ADAPTIVE_TDEE_CONSTANTS.MIN_NUTRITION_DAYS;

  if (!hasEnoughWeighIns || !hasEnoughSpan || !hasEnoughNutrition || avgDailyIntakeKcal === null) {
    return {
      weightTrend,
      proposal: {
        status: 'INSUFFICIENT_DATA',
        canPropose: false,
        confidence: 'LOW',
        windowStart: resolvedWindowStart,
        windowEnd: resolvedWindowEnd,
        spanDays: weightTrend.spanDays,
        weighInDaysCount: weightTrend.weighInDaysCount,
        nutritionDaysCount,
        trendWeightStartKg: weightTrend.startTrendWeightKg,
        trendWeightEndKg: weightTrend.currentTrendWeightKg,
        weeklyWeightDeltaKg: weightTrend.weeklyDeltaKg,
        avgDailyIntakeKcal,
        baselineMifflinTdeeKcal: baselineTargets.baseTdee,
        priorTdeeKcal: input.previousAdaptiveTdeeKcal ?? baselineTargets.baseTdee,
        estimatedTdeeKcal: null,
        previousTargetKcal: currentTargets.targetCalories,
        proposedTargetKcal: currentTargets.targetCalories,
        proposedProteinG: currentTargets.targetProteinG,
        proposedCarbsG: currentTargets.targetCarbsG,
        proposedFatG: currentTargets.targetFatG,
        proposedFiberG: currentTargets.targetFiberG,
        calorieDeltaFromPrevious: 0,
        floorAdjustmentApplied: currentTargets.floorAdjustmentApplied,
        advisoryWarnings: currentTargets.advisoryWarnings,
        rationale: `Servono almeno 4 pesate in 7+ giorni e 7 giorni di diario alimentare completo (>= ${ADAPTIVE_TDEE_CONSTANTS.MIN_VALID_LOG_KCAL} kcal/giorno). Attualmente: ${weightTrend.weighInDaysCount}/4 pesate (${weightTrend.spanDays}/7 giorni) e ${nutritionDaysCount}/7 giorni pasto.`,
      },
    };
  }

  const priorTdeeKcal =
    input.previousAdaptiveTdeeKcal != null &&
    input.previousAdaptiveTdeeKcal >= ADAPTIVE_TDEE_CONSTANTS.MIN_TDEE_KCAL &&
    input.previousAdaptiveTdeeKcal <= ADAPTIVE_TDEE_CONSTANTS.MAX_TDEE_KCAL
      ? Math.round(input.previousAdaptiveTdeeKcal)
      : baselineTargets.baseTdee ?? 2000;

  const deltaTrendKg = weightTrend.currentTrendWeightKg! - weightTrend.startTrendWeightKg!;
  const dailyEnergyBalanceFromWeight =
    (deltaTrendKg / weightTrend.spanDays) * ADAPTIVE_TDEE_CONSTANTS.KCAL_PER_KG_BODYWEIGHT;
  const rawEstimatedTdee = avgDailyIntakeKcal - dailyEnergyBalanceFromWeight;

  const blendedTdee =
    ADAPTIVE_TDEE_CONSTANTS.ADAPTIVE_TDEE_BLEND_WEIGHT * rawEstimatedTdee +
    (1 - ADAPTIVE_TDEE_CONSTANTS.ADAPTIVE_TDEE_BLEND_WEIGHT) * priorTdeeKcal;

  const shiftClampedTdee = clamp(
    blendedTdee,
    priorTdeeKcal - ADAPTIVE_TDEE_CONSTANTS.MAX_WEEKLY_TDEE_SHIFT_KCAL,
    priorTdeeKcal + ADAPTIVE_TDEE_CONSTANTS.MAX_WEEKLY_TDEE_SHIFT_KCAL,
  );
  const estimatedTdeeKcal = Math.round(
    clamp(
      shiftClampedTdee,
      ADAPTIVE_TDEE_CONSTANTS.MIN_TDEE_KCAL,
      ADAPTIVE_TDEE_CONSTANTS.MAX_TDEE_KCAL,
    ),
  );

  const confidence: AdaptiveConfidence =
    weightTrend.weighInDaysCount >= 8 && nutritionDaysCount >= 12
      ? 'HIGH'
      : weightTrend.weighInDaysCount >= 5 && nutritionDaysCount >= 9
      ? 'MEDIUM'
      : 'LOW';

  const rawProposal = calculateNutritionalTargets({
    ...input.tdeeInput,
    weightKg: activeWeightKg,
    adaptiveTdeeOverride: estimatedTdeeKcal,
  });

  const minFloor =
    input.tdeeInput.sex === 'M'
      ? PHYSIOLOGICAL_LIMITS.MIN_CALORIC_FLOOR_MALE
      : PHYSIOLOGICAL_LIMITS.MIN_CALORIC_FLOOR_FEMALE;

  const deltaFromPreviousRaw = rawProposal.targetCalories - currentTargets.targetCalories;
  const clampedDelta = clamp(
    deltaFromPreviousRaw,
    -ADAPTIVE_TDEE_CONSTANTS.MAX_WEEKLY_TARGET_DELTA_KCAL,
    ADAPTIVE_TDEE_CONSTANTS.MAX_WEEKLY_TARGET_DELTA_KCAL,
  );
  const uncappedTargetKcal = currentTargets.targetCalories + clampedDelta;
  let proposedTargetKcal = rawProposal.targetCalories;
  let floorAdjustmentApplied = rawProposal.floorAdjustmentApplied;
  const advisoryWarnings = [...rawProposal.advisoryWarnings];

  let proposedProteinG = rawProposal.targetProteinG;
  let proposedCarbsG = rawProposal.targetCarbsG;
  let proposedFatG = rawProposal.targetFatG;
  let proposedFiberG = rawProposal.targetFiberG;

  if (input.tdeeInput.targetMode !== 'MANUAL' && uncappedTargetKcal !== rawProposal.targetCalories) {
    if (uncappedTargetKcal < minFloor) {
      proposedTargetKcal = minFloor;
      floorAdjustmentApplied = true;
    } else {
      proposedTargetKcal = Math.round(uncappedTargetKcal);
    }

    const fatPct = clamp(
      input.tdeeInput.fatPct ?? PHYSIOLOGICAL_LIMITS.FAT_PCT_DEFAULT,
      PHYSIOLOGICAL_LIMITS.FAT_PCT_MIN,
      PHYSIOLOGICAL_LIMITS.FAT_PCT_MAX,
    );
    const rebalanced = rebalanceMacrosForTargetCalories(
      proposedTargetKcal,
      activeWeightKg,
      rawProposal.targetProteinG,
      fatPct,
    );
    proposedProteinG = rebalanced.targetProteinG;
    proposedCarbsG = rebalanced.targetCarbsG;
    proposedFatG = rebalanced.targetFatG;
    proposedFiberG = rebalanced.targetFiberG;
    for (const w of rebalanced.advisoryWarnings) {
      if (!advisoryWarnings.includes(w)) advisoryWarnings.push(w);
    }
  }

  const calorieDeltaFromPrevious = proposedTargetKcal - currentTargets.targetCalories;
  const trendArrow =
    weightTrend.weeklyDeltaKg > 0.05
      ? `+${weightTrend.weeklyDeltaKg} kg/sett`
      : `${weightTrend.weeklyDeltaKg} kg/sett`;

  const rationale =
    input.tdeeInput.targetMode === 'MANUAL'
      ? `Modalità MANUAL attiva: dispendio adattivo stimato a ${estimatedTdeeKcal} kcal/giorno (media assunta ${avgDailyIntakeKcal} kcal, trend peso ${trendArrow} su ${weightTrend.spanDays} giorni). I target manuali correnti non vengono sovrascritti automaticamente.`
      : `Dispendio adattivo stimato a ${estimatedTdeeKcal} kcal/giorno (assunzione media ${avgDailyIntakeKcal} kcal, trend peso ${trendArrow} su ${weightTrend.spanDays} giorni). Proposta target: ${proposedTargetKcal} kcal/giorno (${calorieDeltaFromPrevious >= 0 ? '+' : ''}${calorieDeltaFromPrevious} kcal rispetto all'attuale).`;

  return {
    weightTrend,
    proposal: {
      status: 'READY',
      canPropose: true,
      confidence,
      windowStart: weightTrend.series[0]?.date ?? resolvedWindowStart,
      windowEnd:
        weightTrend.series[weightTrend.series.length - 1]?.date ?? resolvedWindowEnd,
      spanDays: weightTrend.spanDays,
      weighInDaysCount: weightTrend.weighInDaysCount,
      nutritionDaysCount,
      trendWeightStartKg: weightTrend.startTrendWeightKg,
      trendWeightEndKg: weightTrend.currentTrendWeightKg,
      weeklyWeightDeltaKg: weightTrend.weeklyDeltaKg,
      avgDailyIntakeKcal,
      baselineMifflinTdeeKcal: baselineTargets.baseTdee,
      priorTdeeKcal,
      estimatedTdeeKcal,
      previousTargetKcal: currentTargets.targetCalories,
      proposedTargetKcal,
      proposedProteinG,
      proposedCarbsG,
      proposedFatG,
      proposedFiberG,
      calorieDeltaFromPrevious,
      floorAdjustmentApplied,
      advisoryWarnings,
      rationale,
    },
  };
}

export function buildWeeklyCheckInProposal(
  input: AdaptiveTdeeCalculationInput,
): AdaptiveCheckInProposal {
  return calculateAdaptiveTdee(input).proposal;
}
