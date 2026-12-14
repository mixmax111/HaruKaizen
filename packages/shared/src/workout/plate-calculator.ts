export const STANDARD_METRIC_PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25] as const;

export interface GymPlatePreferences {
  barbellWeightKg: number;
  availablePlatesKg: number[];
}

export const DEFAULT_GYM_PLATE_PREFERENCES: GymPlatePreferences = {
  barbellWeightKg: 20,
  availablePlatesKg: [...STANDARD_METRIC_PLATES_KG],
};

export type PlateColorToken =
  | 'red'
  | 'blue'
  | 'yellow'
  | 'green'
  | 'white'
  | 'charcoal'
  | 'silver'
  | 'slate';

export interface PlateSideAllocation {
  weightKg: number;
  count: number;
  color: PlateColorToken;
}

export interface BarbellPlateCalculation {
  status: 'EXACT' | 'APPROXIMATE' | 'BELOW_BARBELL';
  targetWeightKg: number;
  achievedWeightKg: number;
  barbellWeightKg: number;
  perSideKg: number;
  achievedPerSideKg: number;
  remainderKg: number;
  platesPerSide: PlateSideAllocation[];
  summaryText: string;
}

export interface WarmupRampStep {
  orderIndex: number;
  label: string;
  percentOfWorking: number;
  weightKg: number;
  reps: number;
  restSeconds: number;
  setType: 'WARMUP';
  platesSummary: string;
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

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function getPlateColor(plateKg: number): PlateColorToken {
  switch (plateKg) {
    case 25:
      return 'red';
    case 20:
      return 'blue';
    case 15:
      return 'yellow';
    case 10:
      return 'green';
    case 5:
      return 'white';
    case 2.5:
      return 'charcoal';
    case 1.25:
      return 'silver';
    default:
      return 'slate';
  }
}

export function normalizeGymPlatePreferences(raw: unknown): GymPlatePreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      barbellWeightKg: DEFAULT_GYM_PLATE_PREFERENCES.barbellWeightKg,
      availablePlatesKg: [...DEFAULT_GYM_PLATE_PREFERENCES.availablePlatesKg],
    };
  }

  const obj = raw as Record<string, unknown>;
  const rawBarbell = parseStrictFiniteNumber(obj.barbellWeightKg);
  const barbellWeightKg =
    rawBarbell !== null && rawBarbell >= 0 && rawBarbell <= 50
      ? round2(rawBarbell)
      : DEFAULT_GYM_PLATE_PREFERENCES.barbellWeightKg;

  const cleanPlates = Array.isArray(obj.availablePlatesKg)
    ? Array.from(
        new Set(
          obj.availablePlatesKg
            .map((p) => parseStrictFiniteNumber(p))
            .filter(
              (p): p is number => p !== null && p >= 0.25 && p <= 50,
            )
            .map((p) => round2(p)),
        ),
      ).sort((a, b) => b - a)
    : [];

  return {
    barbellWeightKg,
    availablePlatesKg:
      cleanPlates.length > 0
        ? cleanPlates
        : [...DEFAULT_GYM_PLATE_PREFERENCES.availablePlatesKg],
  };
}

export function calculateBarbellPlates(
  targetWeightKg: number,
  prefs?: Partial<GymPlatePreferences> | null,
): BarbellPlateCalculation {
  const normalized = normalizeGymPlatePreferences(prefs ?? DEFAULT_GYM_PLATE_PREFERENCES);
  const targetParsed = parseStrictFiniteNumber(targetWeightKg);
  const target = targetParsed !== null && targetParsed >= 0 ? round2(targetParsed) : 0;

  if (target < normalized.barbellWeightKg) {
    return {
      status: 'BELOW_BARBELL',
      targetWeightKg: target,
      achievedWeightKg: normalized.barbellWeightKg,
      barbellWeightKg: normalized.barbellWeightKg,
      perSideKg: 0,
      achievedPerSideKg: 0,
      remainderKg: round2(target - normalized.barbellWeightKg),
      platesPerSide: [],
      summaryText: `Solo bilanciere (${normalized.barbellWeightKg} kg)`,
    };
  }

  const perSideTarget = round2((target - normalized.barbellWeightKg) / 2);
  let remainingPerSide = perSideTarget;
  const platesPerSide: PlateSideAllocation[] = [];
  let achievedPerSide = 0;

  for (const plateKg of normalized.availablePlatesKg) {
    if (plateKg <= 0) continue;
    const count = Math.floor((remainingPerSide + 1e-6) / plateKg);
    if (count > 0) {
      platesPerSide.push({
        weightKg: plateKg,
        count,
        color: getPlateColor(plateKg),
      });
      const added = count * plateKg;
      achievedPerSide += added;
      remainingPerSide = Math.max(0, round2(remainingPerSide - added));
    }
  }

  achievedPerSide = round2(achievedPerSide);
  const achievedWeightKg = round2(normalized.barbellWeightKg + achievedPerSide * 2);
  const remainderKg = round2(target - achievedWeightKg);
  const status: BarbellPlateCalculation['status'] =
    Math.abs(remainderKg) < 0.01 ? 'EXACT' : 'APPROXIMATE';

  const summaryText =
    platesPerSide.length === 0
      ? `Solo bilanciere (${normalized.barbellWeightKg} kg)`
      : `Per lato: ${platesPerSide
          .map((p) => (p.count > 1 ? `${p.count}×${p.weightKg}` : `${p.weightKg}`))
          .join(' + ')} kg`;

  return {
    status,
    targetWeightKg: target,
    achievedWeightKg,
    barbellWeightKg: normalized.barbellWeightKg,
    perSideKg: perSideTarget,
    achievedPerSideKg: achievedPerSide,
    remainderKg,
    platesPerSide,
    summaryText,
  };
}

export function generateWarmupRamp(
  workingWeightKg: number,
  workingReps = 8,
  prefs?: Partial<GymPlatePreferences> | null,
): WarmupRampStep[] {
  const normalized = normalizeGymPlatePreferences(prefs ?? DEFAULT_GYM_PLATE_PREFERENCES);
  const parsedWork = parseStrictFiniteNumber(workingWeightKg);
  const workWeight = parsedWork !== null && parsedWork > 0 ? round2(parsedWork) : 0;
  const parsedReps = parseStrictFiniteNumber(workingReps);
  const safeWorkReps =
    parsedReps !== null && parsedReps >= 1 ? Math.min(30, Math.trunc(parsedReps)) : 8;

  const barbell = normalized.barbellWeightKg;
  if (workWeight <= barbell) {
    return [
      {
        orderIndex: 1,
        label: 'Attivazione tecnica (bilanciere vuoto)',
        percentOfWorking: 100,
        weightKg: barbell,
        reps: Math.min(10, Math.max(5, safeWorkReps)),
        restSeconds: 45,
        setType: 'WARMUP',
        platesSummary: `Solo bilanciere (${barbell} kg)`,
      },
    ];
  }

  const minPlate =
    normalized.availablePlatesKg[normalized.availablePlatesKg.length - 1] ?? 1.25;
  const stepUnit = Math.max(0.5, minPlate * 2);
  const roundToStep = (raw: number) =>
    Math.max(barbell, Math.round(raw / stepUnit) * stepUnit);

  const rawStages: Array<{ label: string; weightKg: number; reps: number; restSeconds: number }> = [
    {
      label: 'Bilanciere vuoto',
      weightKg: barbell,
      reps: 10,
      restSeconds: 45,
    },
    {
      label: 'Avvicinamento 50%',
      weightKg: roundToStep(workWeight * 0.5),
      reps: 6,
      restSeconds: 60,
    },
    {
      label: 'Avvicinamento 70%',
      weightKg: roundToStep(workWeight * 0.7),
      reps: 4,
      restSeconds: 75,
    },
    {
      label: 'Potenziamento 85%',
      weightKg: roundToStep(workWeight * 0.85),
      reps: Math.min(2, safeWorkReps),
      restSeconds: 90,
    },
  ];

  const steps: WarmupRampStep[] = [];
  let prevWeight = -1;

  for (const stage of rawStages) {
    const calc = calculateBarbellPlates(stage.weightKg, normalized);
    const actualWeight = calc.achievedWeightKg;
    if (actualWeight >= workWeight && steps.length > 0) continue;
    if (actualWeight === prevWeight) continue;
    prevWeight = actualWeight;

    steps.push({
      orderIndex: steps.length + 1,
      label: stage.label,
      percentOfWorking: workWeight > 0 ? Math.round((actualWeight / workWeight) * 100) : 100,
      weightKg: actualWeight,
      reps: stage.reps,
      restSeconds: stage.restSeconds,
      setType: 'WARMUP',
      platesSummary: calc.summaryText,
    });
  }

  return steps;
}
