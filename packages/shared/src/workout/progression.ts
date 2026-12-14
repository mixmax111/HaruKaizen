export type OneRmFormula = 'EPLEY' | 'BRZYCKI' | 'AVERAGE';
export type PrType = 'WEIGHT_PR' | 'E1RM_PR' | 'VOLUME_PR';
export type OverloadAction =
  | 'INCREASE_WEIGHT'
  | 'ADD_REP'
  | 'HOLD_AND_CONSOLIDATE'
  | 'ESTABLISH_BASELINE';

export interface ExerciseSetSample {
  orderIndex?: number | null;
  setOrder?: number | null;
  setType?: string | null;
  repsCompleted?: number | null;
  weightKg?: number | null;
  rpe?: number | null;
}

export interface ExerciseHistorySession {
  logId: string;
  date: string;
  dayNameSnapshot?: string | null;
  isSkipped?: boolean | null;
  sets: ExerciseSetSample[];
}

export interface GhostSetEntry {
  setOrder: number;
  setType: string;
  weightKg: number;
  repsCompleted: number;
  rpe: number | null;
  estimated1RmKg: number;
}

export interface OverloadRecommendation {
  action: OverloadAction;
  recommendedWeightKg: number | null;
  recommendedReps: number | null;
  weightIncrementKg: number;
  repsTargetRange: {
    minReps: number;
    maxReps: number;
  };
  rationale: string;
}

export interface ExercisePersonalRecordsSummary {
  bestWeightKg: number;
  best1RmKg: number;
  bestSessionVolumeKg: number;
  best1RmDate: string | null;
  bestWeightDate: string | null;
  bestVolumeDate: string | null;
}

export interface ExercisePrDetectionResult {
  priorBestWeightKg: number;
  priorBest1RmKg: number;
  priorBestSessionVolumeKg: number;
  currentBestWeightKg: number;
  currentBest1RmKg: number;
  currentSessionVolumeKg: number;
  newPrTypes: PrType[];
  perSetPrFlags: Record<number, PrType[]>;
}

export interface ExerciseProgressionPoint {
  logId: string;
  date: string;
  dayNameSnapshot: string;
  maxWeightKg: number;
  bestEpley1RmKg: number;
  bestBrzycki1RmKg: number;
  estimated1RmKg: number;
  totalVolumeKg: number;
  workingSetsCount: number;
  totalWorkingReps: number;
  bestSetReps: number;
  isPr1Rm: boolean;
  isPrWeight: boolean;
  isPrVolume: boolean;
}

export interface ExerciseProgressionSeriesResult {
  exerciseId?: string;
  exerciseName?: string;
  points: ExerciseProgressionPoint[];
  allTimeBest1RmKg: number;
  allTimeBestWeightKg: number;
  allTimeBestSessionVolumeKg: number;
  totalSessions: number;
  trendDelta1RmPct: number | null;
  personalRecords: ExercisePersonalRecordsSummary;
}

export interface GhostAndOverloadResult {
  hasHistory: boolean;
  lastSessionDate: string | null;
  lastDayName: string | null;
  ghostSets: GhostSetEntry[];
  overload: OverloadRecommendation;
  personalRecords: ExercisePersonalRecordsSummary;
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

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function isWorkingSet(set: ExerciseSetSample): boolean {
  const normalizedType = String(set.setType ?? 'WORKING')
    .trim()
    .toUpperCase();
  return normalizedType !== 'WARMUP';
}

function parseSessionTimestamp(dateStr: string): number {
  const ts = Date.parse(dateStr);
  return Number.isNaN(ts) ? 0 : ts;
}

export function calculateEstimated1RM(
  weightKg: number,
  reps: number,
  formula: OneRmFormula = 'EPLEY',
): {
  epley1RmKg: number;
  brzycki1RmKg: number;
  estimated1RmKg: number;
  formulaUsed: OneRmFormula;
} {
  const cleanWeight = parseStrictFiniteNumber(weightKg);
  const cleanRepsRaw = parseStrictFiniteNumber(reps);
  const cleanReps = cleanRepsRaw !== null ? Math.trunc(cleanRepsRaw) : null;

  if (
    cleanWeight === null ||
    cleanWeight <= 0 ||
    cleanReps === null ||
    cleanReps <= 0
  ) {
    return {
      epley1RmKg: 0,
      brzycki1RmKg: 0,
      estimated1RmKg: 0,
      formulaUsed: formula,
    };
  }

  if (cleanReps === 1) {
    const exact = round1(cleanWeight);
    return {
      epley1RmKg: exact,
      brzycki1RmKg: exact,
      estimated1RmKg: exact,
      formulaUsed: formula,
    };
  }

  const clampedReps = Math.min(36, cleanReps);
  const epley = round1(cleanWeight * (1 + clampedReps / 30));
  const brzycki = round1(cleanWeight * (36 / (37 - clampedReps)));

  let estimated = epley;
  if (formula === 'BRZYCKI') {
    estimated = brzycki;
  } else if (formula === 'AVERAGE') {
    estimated = clampedReps > 12 ? epley : round1((epley + brzycki) / 2);
  }

  return {
    epley1RmKg: epley,
    brzycki1RmKg: brzycki,
    estimated1RmKg: estimated,
    formulaUsed: formula,
  };
}

export function parseRepsTargetRange(repsTarget?: string | null): {
  minReps: number;
  maxReps: number;
} {
  if (!repsTarget || typeof repsTarget !== 'string') {
    return { minReps: 8, maxReps: 12 };
  }

  const trimmed = repsTarget.trim();
  const rangeMatch = trimmed.match(/(\d+)\s*[-–/]\s*(\d+)/);
  if (rangeMatch) {
    const a = Math.max(1, Math.min(50, Number(rangeMatch[1])));
    const b = Math.max(1, Math.min(50, Number(rangeMatch[2])));
    return { minReps: Math.min(a, b), maxReps: Math.max(a, b) };
  }

  const singleMatch = trimmed.match(/(\d+)/);
  if (singleMatch) {
    const val = Math.max(1, Math.min(50, Number(singleMatch[1])));
    return { minReps: val, maxReps: val };
  }

  return { minReps: 8, maxReps: 12 };
}

function summarizeWorkingMetrics(
  sets: ExerciseSetSample[],
  formula: OneRmFormula = 'EPLEY',
) {
  let maxWeightKg = 0;
  let bestEpley1RmKg = 0;
  let bestBrzycki1RmKg = 0;
  let best1RmKg = 0;
  let totalVolumeKg = 0;
  let workingSetsCount = 0;
  let totalWorkingReps = 0;
  let bestSetReps = 0;

  for (const s of sets) {
    if (!isWorkingSet(s)) continue;
    const w = parseStrictFiniteNumber(s.weightKg);
    const rRaw = parseStrictFiniteNumber(s.repsCompleted);
    const r = rRaw !== null ? Math.trunc(rRaw) : null;
    if (w === null || w < 0 || r === null || r <= 0) continue;

    workingSetsCount += 1;
    totalWorkingReps += r;
    if (w > maxWeightKg) {
      maxWeightKg = round2(w);
      bestSetReps = r;
    } else if (w === maxWeightKg && r > bestSetReps) {
      bestSetReps = r;
    }

    if (w > 0) {
      totalVolumeKg += w * r;
      const calc = calculateEstimated1RM(w, r, formula);
      if (calc.epley1RmKg > bestEpley1RmKg) bestEpley1RmKg = calc.epley1RmKg;
      if (calc.brzycki1RmKg > bestBrzycki1RmKg) bestBrzycki1RmKg = calc.brzycki1RmKg;
      if (calc.estimated1RmKg > best1RmKg) best1RmKg = calc.estimated1RmKg;
    }
  }

  return {
    maxWeightKg: round2(maxWeightKg),
    bestEpley1RmKg: round1(bestEpley1RmKg),
    bestBrzycki1RmKg: round1(bestBrzycki1RmKg),
    estimated1RmKg: round1(best1RmKg),
    totalVolumeKg: round1(totalVolumeKg),
    workingSetsCount,
    totalWorkingReps,
    bestSetReps,
  };
}

export function buildExerciseProgressionSeries(
  sessions: ExerciseHistorySession[],
  formula: OneRmFormula = 'EPLEY',
  meta?: { exerciseId?: string; exerciseName?: string },
): ExerciseProgressionSeriesResult {
  const sorted = [...sessions]
    .filter((s) => !s.isSkipped)
    .sort((a, b) => parseSessionTimestamp(a.date) - parseSessionTimestamp(b.date));

  const points: ExerciseProgressionPoint[] = [];
  let runningBestWeight = 0;
  let runningBest1Rm = 0;
  let runningBestVolume = 0;
  let bestWeightDate: string | null = null;
  let best1RmDate: string | null = null;
  let bestVolumeDate: string | null = null;
  let hasPriorWorkingSession = false;

  for (const session of sorted) {
    const metrics = summarizeWorkingMetrics(session.sets ?? [], formula);
    if (metrics.workingSetsCount === 0) continue;

    const isPrWeight =
      hasPriorWorkingSession &&
      runningBestWeight > 0 &&
      metrics.maxWeightKg > runningBestWeight;
    const isPr1Rm =
      hasPriorWorkingSession &&
      runningBest1Rm > 0 &&
      metrics.estimated1RmKg > runningBest1Rm;
    const isPrVolume =
      hasPriorWorkingSession &&
      runningBestVolume > 0 &&
      metrics.totalVolumeKg > runningBestVolume;

    if (metrics.maxWeightKg > runningBestWeight) {
      runningBestWeight = metrics.maxWeightKg;
      bestWeightDate = session.date;
    }
    if (metrics.estimated1RmKg > runningBest1Rm) {
      runningBest1Rm = metrics.estimated1RmKg;
      best1RmDate = session.date;
    }
    if (metrics.totalVolumeKg > runningBestVolume) {
      runningBestVolume = metrics.totalVolumeKg;
      bestVolumeDate = session.date;
    }
    hasPriorWorkingSession = true;

    points.push({
      logId: session.logId,
      date: session.date,
      dayNameSnapshot: session.dayNameSnapshot?.trim() || 'Sessione',
      maxWeightKg: metrics.maxWeightKg,
      bestEpley1RmKg: metrics.bestEpley1RmKg,
      bestBrzycki1RmKg: metrics.bestBrzycki1RmKg,
      estimated1RmKg: metrics.estimated1RmKg,
      totalVolumeKg: metrics.totalVolumeKg,
      workingSetsCount: metrics.workingSetsCount,
      totalWorkingReps: metrics.totalWorkingReps,
      bestSetReps: metrics.bestSetReps,
      isPr1Rm,
      isPrWeight,
      isPrVolume,
    });
  }

  let trendDelta1RmPct: number | null = null;
  if (points.length >= 2 && points[0].estimated1RmKg > 0) {
    trendDelta1RmPct = round1(
      ((points[points.length - 1].estimated1RmKg - points[0].estimated1RmKg) /
        points[0].estimated1RmKg) *
        100,
    );
  }

  return {
    exerciseId: meta?.exerciseId,
    exerciseName: meta?.exerciseName,
    points,
    allTimeBest1RmKg: round1(runningBest1Rm),
    allTimeBestWeightKg: round2(runningBestWeight),
    allTimeBestSessionVolumeKg: round1(runningBestVolume),
    totalSessions: points.length,
    trendDelta1RmPct,
    personalRecords: {
      bestWeightKg: round2(runningBestWeight),
      best1RmKg: round1(runningBest1Rm),
      bestSessionVolumeKg: round1(runningBestVolume),
      best1RmDate,
      bestWeightDate,
      bestVolumeDate,
    },
  };
}

export function detectExercisePRs(
  priorSessions: ExerciseHistorySession[],
  currentSets: ExerciseSetSample[],
  formula: OneRmFormula = 'EPLEY',
): ExercisePrDetectionResult {
  const series = buildExerciseProgressionSeries(priorSessions, formula);
  const priorBestWeightKg = series.allTimeBestWeightKg;
  const priorBest1RmKg = series.allTimeBest1RmKg;
  const priorBestSessionVolumeKg = series.allTimeBestSessionVolumeKg;

  const sortedCurrent = [...currentSets].sort((a, b) => {
    const oa = parseStrictFiniteNumber(a.setOrder ?? a.orderIndex) ?? 0;
    const ob = parseStrictFiniteNumber(b.setOrder ?? b.orderIndex) ?? 0;
    return oa - ob;
  });

  const currentMetrics = summarizeWorkingMetrics(sortedCurrent, formula);
  const perSetPrFlags: Record<number, PrType[]> = {};

  let runningWeight = priorBestWeightKg;
  let running1Rm = priorBest1RmKg;

  sortedCurrent.forEach((s, idx) => {
    if (!isWorkingSet(s)) return;
    const setOrder = parseStrictFiniteNumber(s.setOrder ?? s.orderIndex) ?? idx + 1;
    const w = parseStrictFiniteNumber(s.weightKg);
    const rRaw = parseStrictFiniteNumber(s.repsCompleted);
    const r = rRaw !== null ? Math.trunc(rRaw) : null;
    if (w === null || w <= 0 || r === null || r <= 0) return;

    const flags: PrType[] = [];
    if (priorBestWeightKg > 0 && w > runningWeight) {
      flags.push('WEIGHT_PR');
      runningWeight = round2(w);
    }

    const e1rm = calculateEstimated1RM(w, r, formula).estimated1RmKg;
    if (priorBest1RmKg > 0 && e1rm > running1Rm) {
      flags.push('E1RM_PR');
      running1Rm = e1rm;
    }

    if (flags.length > 0) {
      perSetPrFlags[setOrder] = flags;
    }
  });

  const newPrTypes: PrType[] = [];
  if (priorBestWeightKg > 0 && currentMetrics.maxWeightKg > priorBestWeightKg) {
    newPrTypes.push('WEIGHT_PR');
  }
  if (priorBest1RmKg > 0 && currentMetrics.estimated1RmKg > priorBest1RmKg) {
    newPrTypes.push('E1RM_PR');
  }
  if (
    priorBestSessionVolumeKg > 0 &&
    currentMetrics.totalVolumeKg > priorBestSessionVolumeKg
  ) {
    newPrTypes.push('VOLUME_PR');
  }

  return {
    priorBestWeightKg,
    priorBest1RmKg,
    priorBestSessionVolumeKg,
    currentBestWeightKg: currentMetrics.maxWeightKg,
    currentBest1RmKg: currentMetrics.estimated1RmKg,
    currentSessionVolumeKg: currentMetrics.totalVolumeKg,
    newPrTypes,
    perSetPrFlags,
  };
}

function resolveIncrementKg(
  lastWeightKg: number,
  equipment?: string | null,
  category?: string | null,
): number {
  const eq = String(equipment ?? '').toLowerCase();
  const cat = String(category ?? '').toLowerCase();
  if (
    eq.includes('barbell') ||
    eq.includes('bilanciere') ||
    cat === 'legs' ||
    cat === 'back'
  ) {
    return 2.5;
  }
  if (lastWeightKg > 0 && lastWeightKg < 20) {
    return 1.25;
  }
  return 2.0;
}

export function buildExerciseGhostAndOverload(
  priorSessions: ExerciseHistorySession[],
  options?: {
    repsTarget?: string | null;
    equipment?: string | null;
    category?: string | null;
    formula?: OneRmFormula;
  },
): GhostAndOverloadResult {
  const formula = options?.formula ?? 'EPLEY';
  const repsTargetRange = parseRepsTargetRange(options?.repsTarget);
  const series = buildExerciseProgressionSeries(priorSessions, formula);

  const sortedNewest = [...priorSessions]
    .filter((s) => !s.isSkipped && Array.isArray(s.sets) && s.sets.length > 0)
    .sort((a, b) => parseSessionTimestamp(b.date) - parseSessionTimestamp(a.date));

  const chosenSession =
    sortedNewest.find((s) =>
      s.sets.some((st) => {
        const reps = parseStrictFiniteNumber(st.repsCompleted);
        return isWorkingSet(st) && reps !== null && reps > 0;
      }),
    ) ?? sortedNewest[0];

  if (!chosenSession) {
    return {
      hasHistory: false,
      lastSessionDate: null,
      lastDayName: null,
      ghostSets: [],
      overload: {
        action: 'ESTABLISH_BASELINE',
        recommendedWeightKg: null,
        recommendedReps: repsTargetRange.minReps,
        weightIncrementKg: 2.5,
        repsTargetRange,
        rationale:
          'Prima sessione registrata: imposta un carico tecnico gestibile per costruire il riferimento iniziale.',
      },
      personalRecords: series.personalRecords,
    };
  }

  const orderedSets = [...chosenSession.sets].sort((a, b) => {
    const oa = parseStrictFiniteNumber(a.setOrder ?? a.orderIndex) ?? 0;
    const ob = parseStrictFiniteNumber(b.setOrder ?? b.orderIndex) ?? 0;
    return oa - ob;
  });

  const ghostSets: GhostSetEntry[] = [];
  for (let i = 0; i < orderedSets.length; i++) {
    const s = orderedSets[i];
    const setOrder = parseStrictFiniteNumber(s.setOrder ?? s.orderIndex) ?? i + 1;
    const w = Math.max(0, round2(parseStrictFiniteNumber(s.weightKg) ?? 0));
    const r = Math.max(0, Math.trunc(parseStrictFiniteNumber(s.repsCompleted) ?? 0));
    const rpeRaw = parseStrictFiniteNumber(s.rpe);
    const rpe = rpeRaw !== null && rpeRaw >= 1 && rpeRaw <= 10 ? round1(rpeRaw) : null;
    const setType = String(s.setType ?? 'WORKING').trim().toUpperCase() || 'WORKING';
    const e1rm = calculateEstimated1RM(w, r, formula).estimated1RmKg;

    ghostSets.push({
      setOrder,
      setType,
      weightKg: w,
      repsCompleted: r,
      rpe,
      estimated1RmKg: e1rm,
    });
  }

  const workingGhost = ghostSets.filter((g) => g.setType !== 'WARMUP' && g.repsCompleted > 0);
  if (workingGhost.length === 0) {
    return {
      hasHistory: ghostSets.length > 0,
      lastSessionDate: chosenSession.date,
      lastDayName: chosenSession.dayNameSnapshot?.trim() || null,
      ghostSets,
      overload: {
        action: 'ESTABLISH_BASELINE',
        recommendedWeightKg: null,
        recommendedReps: repsTargetRange.minReps,
        weightIncrementKg: 2.5,
        repsTargetRange,
        rationale:
          'Nessuna serie allenante valida trovata nella sessione precedente: registra il riferimento base.',
      },
      personalRecords: series.personalRecords,
    };
  }

  const topWeight = Math.max(...workingGhost.map((g) => g.weightKg));
  const avgReps = Math.round(
    workingGhost.reduce((sum, g) => sum + g.repsCompleted, 0) / workingGhost.length,
  );
  const validRpes = workingGhost
    .map((g) => g.rpe)
    .filter((v): v is number => v !== null);
  const maxRpe = validRpes.length > 0 ? Math.max(...validRpes) : null;

  const incrementKg = resolveIncrementKg(
    topWeight,
    options?.equipment,
    options?.category,
  );

  const allHitMax = workingGhost.every((g) => g.repsCompleted >= repsTargetRange.maxReps);
  const anyBelowMin = workingGhost.some((g) => g.repsCompleted < repsTargetRange.minReps);

  let overload: OverloadRecommendation;
  if (allHitMax && (maxRpe === null || maxRpe <= 8.5) && topWeight > 0) {
    const nextWeight = round2(topWeight + incrementKg);
    overload = {
      action: 'INCREASE_WEIGHT',
      recommendedWeightKg: nextWeight,
      recommendedReps: repsTargetRange.minReps,
      weightIncrementKg: incrementKg,
      repsTargetRange,
      rationale: `Tutte le serie hanno chiuso a ${repsTargetRange.maxReps}+ rip.${
        maxRpe !== null ? ` con RPE ${maxRpe}` : ''
      }: proponiamo +${incrementKg} kg (${nextWeight} kg × ${repsTargetRange.minReps} rip.).`,
    };
  } else if ((maxRpe !== null && maxRpe >= 9.5) || anyBelowMin) {
    overload = {
      action: 'HOLD_AND_CONSOLIDATE',
      recommendedWeightKg: topWeight,
      recommendedReps: Math.max(repsTargetRange.minReps, avgReps),
      weightIncrementKg: incrementKg,
      repsTargetRange,
      rationale:
        maxRpe !== null && maxRpe >= 9.5
          ? `RPE ${maxRpe} molto elevato nell'ultima seduta: mantieni ${topWeight} kg e consolida tecnica e margine.`
          : `Mantieni ${topWeight} kg fino al raggiungimento uniforme di almeno ${repsTargetRange.minReps} rip. per serie.`,
    };
  } else {
    const nextReps = Math.min(repsTargetRange.maxReps, Math.max(repsTargetRange.minReps, avgReps + 1));
    overload = {
      action: 'ADD_REP',
      recommendedWeightKg: topWeight,
      recommendedReps: nextReps,
      weightIncrementKg: incrementKg,
      repsTargetRange,
      rationale: `Ottima progressione: mantieni ${topWeight} kg e punta a ${nextReps} rip. per avvicinarti al tetto del range.`,
    };
  }

  return {
    hasHistory: true,
    lastSessionDate: chosenSession.date,
    lastDayName: chosenSession.dayNameSnapshot?.trim() || null,
    ghostSets,
    overload,
    personalRecords: series.personalRecords,
  };
}
