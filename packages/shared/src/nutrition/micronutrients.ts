export const MICRONUTRIENT_KEYS = [
  'vitaminAMcg',
  'vitaminCMg',
  'vitaminDMcg',
  'vitaminEMg',
  'vitaminKMcg',
  'vitaminB1Mg',
  'vitaminB2Mg',
  'vitaminB6Mg',
  'vitaminB12Mcg',
  'folateMcg',
  'calciumMg',
  'ironMg',
  'magnesiumMg',
  'potassiumMg',
  'sodiumMg',
  'zincMg',
  'phosphorusMg',
  'seleniumMcg',
] as const;

export type MicronutrientKey = (typeof MICRONUTRIENT_KEYS)[number];
export type MicronutrientMap = Partial<Record<MicronutrientKey, number>>;
export type MicronutrientGroup = 'VITAMIN' | 'MINERAL';
export type MicronutrientStatus = 'LOW' | 'ON_TRACK' | 'OPTIMAL' | 'LIMIT_EXCEEDED';

export interface MicronutrientDefinition {
  key: MicronutrientKey;
  labelIt: string;
  group: MicronutrientGroup;
  unit: 'mg' | 'µg';
  rdiMale: number;
  rdiFemale: number;
  isUpperLimit?: boolean;
}

export const MICRONUTRIENT_DEFINITIONS: readonly MicronutrientDefinition[] = [
  // Vitamine (10)
  { key: 'vitaminAMcg', labelIt: 'Vitamina A (RAE)', group: 'VITAMIN', unit: 'µg', rdiMale: 700, rdiFemale: 600 },
  { key: 'vitaminCMg', labelIt: 'Vitamina C', group: 'VITAMIN', unit: 'mg', rdiMale: 105, rdiFemale: 85 },
  { key: 'vitaminDMcg', labelIt: 'Vitamina D', group: 'VITAMIN', unit: 'µg', rdiMale: 15, rdiFemale: 15 },
  { key: 'vitaminEMg', labelIt: 'Vitamina E', group: 'VITAMIN', unit: 'mg', rdiMale: 13, rdiFemale: 12 },
  { key: 'vitaminKMcg', labelIt: 'Vitamina K', group: 'VITAMIN', unit: 'µg', rdiMale: 140, rdiFemale: 140 },
  { key: 'vitaminB1Mg', labelIt: 'Vitamina B1 (Tiamina)', group: 'VITAMIN', unit: 'mg', rdiMale: 1.2, rdiFemale: 1.1 },
  { key: 'vitaminB2Mg', labelIt: 'Vitamina B2 (Riboflavina)', group: 'VITAMIN', unit: 'mg', rdiMale: 1.6, rdiFemale: 1.3 },
  { key: 'vitaminB6Mg', labelIt: 'Vitamina B6', group: 'VITAMIN', unit: 'mg', rdiMale: 1.3, rdiFemale: 1.3 },
  { key: 'vitaminB12Mcg', labelIt: 'Vitamina B12', group: 'VITAMIN', unit: 'µg', rdiMale: 2.4, rdiFemale: 2.4 },
  { key: 'folateMcg', labelIt: 'Folati (Vit. B9)', group: 'VITAMIN', unit: 'µg', rdiMale: 400, rdiFemale: 400 },
  // Minerali (8)
  { key: 'calciumMg', labelIt: 'Calcio', group: 'MINERAL', unit: 'mg', rdiMale: 1000, rdiFemale: 1000 },
  { key: 'ironMg', labelIt: 'Ferro', group: 'MINERAL', unit: 'mg', rdiMale: 10, rdiFemale: 18 },
  { key: 'magnesiumMg', labelIt: 'Magnesio', group: 'MINERAL', unit: 'mg', rdiMale: 350, rdiFemale: 300 },
  { key: 'potassiumMg', labelIt: 'Potassio', group: 'MINERAL', unit: 'mg', rdiMale: 3900, rdiFemale: 3900 },
  { key: 'sodiumMg', labelIt: 'Sodio', group: 'MINERAL', unit: 'mg', rdiMale: 2000, rdiFemale: 2000, isUpperLimit: true },
  { key: 'zincMg', labelIt: 'Zinco', group: 'MINERAL', unit: 'mg', rdiMale: 12, rdiFemale: 9 },
  { key: 'phosphorusMg', labelIt: 'Fosforo', group: 'MINERAL', unit: 'mg', rdiMale: 700, rdiFemale: 700 },
  { key: 'seleniumMcg', labelIt: 'Selenio', group: 'MINERAL', unit: 'µg', rdiMale: 55, rdiFemale: 55 },
] as const;

export interface DailyMicronutrientItemSummary {
  key: MicronutrientKey;
  labelIt: string;
  group: MicronutrientGroup;
  unit: 'mg' | 'µg';
  total: number;
  target: number;
  percentOfRdi: number;
  isUpperLimit: boolean;
  status: MicronutrientStatus;
}

export interface DailyMicronutrientSummary {
  items: DailyMicronutrientItemSummary[];
  trackedLogsCount: number;
  totalLogsCount: number;
  isPartial: boolean;
  completenessPct: number;
}

const VALID_KEYS = new Set<string>(MICRONUTRIENT_KEYS);

function roundMicro(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeMicronutrients(raw: unknown): MicronutrientMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const normalized: MicronutrientMap = {};
  const entries = Object.entries(raw as Record<string, unknown>);

  for (const [key, val] of entries) {
    if (!VALID_KEYS.has(key)) continue;
    if (
      val === null ||
      val === undefined ||
      typeof val === 'boolean' ||
      (typeof val !== 'number' && typeof val !== 'string')
    ) {
      continue;
    }
    const numeric = typeof val === 'string' && val.trim() === '' ? Number.NaN : Number(val);
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1_000_000) continue;
    normalized[key as MicronutrientKey] = roundMicro(numeric);
  }

  return normalized;
}

export function scaleMicronutrientsForGrams(
  per100g: MicronutrientMap | null | undefined,
  quantityG: number,
): MicronutrientMap | null {
  if (!per100g || !Number.isFinite(quantityG) || quantityG <= 0) {
    return null;
  }

  const normalized = normalizeMicronutrients(per100g);
  const keys = Object.keys(normalized) as MicronutrientKey[];
  if (keys.length === 0) {
    return null;
  }

  const ratio = quantityG / 100;
  const scaled: MicronutrientMap = {};
  for (const key of keys) {
    const base = normalized[key];
    if (base !== undefined) {
      scaled[key] = roundMicro(base * ratio);
    }
  }
  return scaled;
}

export function aggregateDailyMicronutrients(
  logs: Array<{ micronutrients?: MicronutrientMap | null | undefined }>,
  sex: 'M' | 'F' = 'M',
): DailyMicronutrientSummary {
  const totalLogsCount = logs.length;
  let trackedLogsCount = 0;

  const totals: Record<MicronutrientKey, number> = {
    vitaminAMcg: 0,
    vitaminCMg: 0,
    vitaminDMcg: 0,
    vitaminEMg: 0,
    vitaminKMcg: 0,
    vitaminB1Mg: 0,
    vitaminB2Mg: 0,
    vitaminB6Mg: 0,
    vitaminB12Mcg: 0,
    folateMcg: 0,
    calciumMg: 0,
    ironMg: 0,
    magnesiumMg: 0,
    potassiumMg: 0,
    sodiumMg: 0,
    zincMg: 0,
    phosphorusMg: 0,
    seleniumMcg: 0,
  };

  for (const log of logs) {
    const clean = normalizeMicronutrients(log.micronutrients);
    const keys = Object.keys(clean) as MicronutrientKey[];
    if (keys.length > 0) {
      trackedLogsCount += 1;
      for (const k of keys) {
        const val = clean[k];
        if (val !== undefined) {
          totals[k] += val;
        }
      }
    }
  }

  const items: DailyMicronutrientItemSummary[] = MICRONUTRIENT_DEFINITIONS.map((def) => {
    const target = sex === 'F' ? def.rdiFemale : def.rdiMale;
    const total = roundMicro(totals[def.key]);
    const percentOfRdi = target > 0 ? Math.round((total / target) * 100) : 0;
    const isUpperLimit = Boolean(def.isUpperLimit);

    let status: MicronutrientStatus;
    if (isUpperLimit) {
      status = total > target ? 'LIMIT_EXCEEDED' : total >= target * 0.85 ? 'ON_TRACK' : 'OPTIMAL';
    } else if (percentOfRdi >= 100) {
      status = 'OPTIMAL';
    } else if (percentOfRdi >= 60) {
      status = 'ON_TRACK';
    } else {
      status = 'LOW';
    }

    return {
      key: def.key,
      labelIt: def.labelIt,
      group: def.group,
      unit: def.unit,
      total,
      target,
      percentOfRdi,
      isUpperLimit,
      status,
    };
  });

  const isPartial = totalLogsCount > 0 && trackedLogsCount < totalLogsCount;
  const completenessPct =
    totalLogsCount === 0 ? 100 : Math.round((trackedLogsCount / totalLogsCount) * 100);

  return {
    items,
    trackedLogsCount,
    totalLogsCount,
    isPartial,
    completenessPct,
  };
}
