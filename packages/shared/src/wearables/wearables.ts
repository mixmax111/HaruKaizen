/**
 * Shared Wearables Bridge engine (Sprint 10 — Spec A3 & A4).
 *
 * Invariants:
 * - Anti-Echo: ignores any record originating from `com.harukaizen.sovereign`.
 * - Weight Temporal Dedup: `MANUAL` takes priority within ±15 min & < 0.1 kg.
 * - Sleep Attribution: Sleep sessions are attributed to the wake-up local date key.
 * - Anti-Double-Counting: Wearable `activeCaloriesKcal` is STRICTLY display-only and
 *   NEVER added to `WorkoutLog` or `calculateDailyCalorieBalance`.
 */

export enum BiometricSource {
  MANUAL = 'MANUAL',
  HEALTH_CONNECT = 'HEALTH_CONNECT',
  APPLE_HEALTHKIT = 'APPLE_HEALTHKIT',
  GARMIN_WEBHOOK = 'GARMIN_WEBHOOK',
  GARMIN_CSV = 'GARMIN_CSV',
  GARMIN_JSON = 'GARMIN_JSON',
  GARMIN_TCX = 'GARMIN_TCX',
  OPEN_WEARABLES = 'OPEN_WEARABLES',
}

export const SERVER_WEARABLE_SOURCES: readonly BiometricSource[] = [
  BiometricSource.GARMIN_WEBHOOK,
  BiometricSource.GARMIN_CSV,
  BiometricSource.GARMIN_JSON,
  BiometricSource.GARMIN_TCX,
  BiometricSource.OPEN_WEARABLES,
];

export const SERVER_WEARABLE_SOURCE_STRINGS: readonly string[] = SERVER_WEARABLE_SOURCES;

export enum HrvMetricType {
  RMSSD = 'RMSSD',
  SDNN = 'SDNN',
}

export enum WearableMetricKind {
  STEPS = 'STEPS',
  SLEEP = 'SLEEP',
  RESTING_HR = 'RESTING_HR',
  HRV = 'HRV',
  WEIGHT = 'WEIGHT',
  ACTIVE_CALORIES = 'ACTIVE_CALORIES',
}

export const HARUKAIZEN_APP_IDENTIFIER = 'com.harukaizen.sovereign';

export const WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT =
  'Solo informativo — non sommato al bilancio calorico';

export const WEIGHT_DEDUP_WINDOW_MS = 15 * 60 * 1000;
export const WEIGHT_DEDUP_DELTA_KG = 0.1;

export function isServerWearableSource(source: string | null | undefined): boolean {
  if (!source) return false;
  return SERVER_WEARABLE_SOURCE_STRINGS.includes(source);
}

export function isSelfEchoSourceApp(sourceApp?: string | null): boolean {
  if (!sourceApp) return false;
  const normalized = sourceApp.trim().toLowerCase();
  return (
    normalized === HARUKAIZEN_APP_IDENTIFIER ||
    normalized.startsWith(`${HARUKAIZEN_APP_IDENTIFIER}.`)
  );
}

export interface IncomingWeightCandidate {
  weightKg: number;
  measuredAt: Date | string;
  source: BiometricSource | string;
  externalId?: string | null;
}

export interface ExistingWeightRecord {
  weightKg: number;
  measuredAt?: Date | string | null;
  recordedAt?: Date | string;
  source?: string | null;
  externalId?: string | null;
}

export interface WeightDedupDecision {
  skip: boolean;
  reason?: 'EXACT_EXTERNAL_ID' | 'MANUAL_TEMPORAL_PRIORITY' | 'TEMPORAL_DUPLICATE';
}

function toTimestampMs(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function shouldSkipWeightAsDuplicate(
  incoming: IncomingWeightCandidate,
  existing: readonly ExistingWeightRecord[],
): WeightDedupDecision {
  const incomingMs = toTimestampMs(incoming.measuredAt);

  for (const row of existing) {
    if (
      incoming.externalId &&
      row.externalId &&
      row.source === incoming.source &&
      row.externalId === incoming.externalId
    ) {
      return { skip: true, reason: 'EXACT_EXTERNAL_ID' };
    }

    const rowMs = toTimestampMs(row.measuredAt ?? row.recordedAt);
    if (incomingMs === null || rowMs === null) continue;

    const withinWindow = Math.abs(incomingMs - rowMs) <= WEIGHT_DEDUP_WINDOW_MS;
    const withinDelta = Math.abs(incoming.weightKg - row.weightKg) < WEIGHT_DEDUP_DELTA_KG;

    if (withinWindow && withinDelta) {
      const existingIsManual = (row.source ?? BiometricSource.MANUAL) === BiometricSource.MANUAL;
      const incomingIsManual = incoming.source === BiometricSource.MANUAL;
      if (existingIsManual && !incomingIsManual) {
        return { skip: true, reason: 'MANUAL_TEMPORAL_PRIORITY' };
      }
      if (!incomingIsManual) {
        return { skip: true, reason: 'TEMPORAL_DUPLICATE' };
      }
    }
  }

  return { skip: false };
}

/**
 * Attributes a sleep session strictly to its wake-up local date key (`YYYY-MM-DD`).
 */
export function attributeSleepToWakeDateKey(
  endTimeIso: string | Date,
  timeZone: string = 'Europe/Rome',
): string {
  const endDate = endTimeIso instanceof Date ? endTimeIso : new Date(endTimeIso);
  if (Number.isNaN(endDate.getTime())) {
    throw new Error(`Invalid sleep end timestamp: ${String(endTimeIso)}`);
  }

  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(endDate);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to UTC ISO date key when timezone identifier is unavailable
  }

  return endDate.toISOString().slice(0, 10);
}

export function normalizeWeightToKg(value: number, unit: string = 'kg'): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid weight value: ${value}`);
  }
  const normalizedUnit = unit.trim().toLowerCase();
  if (normalizedUnit === 'lb' || normalizedUnit === 'lbs' || normalizedUnit === 'pound' || normalizedUnit === 'pounds') {
    return Math.round(value * 0.45359237 * 100) / 100;
  }
  if (normalizedUnit === 'g' || normalizedUnit === 'grams') {
    return Math.round((value / 1000) * 100) / 100;
  }
  return Math.round(value * 100) / 100;
}

export function normalizeEnergyToKcal(value: number, unit: string = 'kcal'): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid energy value: ${value}`);
  }
  const normalizedUnit = unit.trim().toLowerCase();
  if (normalizedUnit === 'kj' || normalizedUnit === 'kilojoule' || normalizedUnit === 'kilojoules') {
    return Math.round((value / 4.184) * 10) / 10;
  }
  if (normalizedUnit === 'j' || normalizedUnit === 'joule' || normalizedUnit === 'joules') {
    return Math.round((value / 4184) * 10) / 10;
  }
  return Math.round(value * 10) / 10;
}

export interface DailyBiometricRecordInput {
  dateKey: string;
  steps?: number | null;
  sleepMinutes?: number | null;
  restingHeartRateBpm?: number | null;
  hrvMs?: number | null;
  hrvType?: HrvMetricType | string | null;
  weightKg?: number | null;
  activeCaloriesKcal?: number | null;
  sources?: readonly string[];
  updatedAt?: Date | string | null;
}

export interface DailyBiometricCardSnapshot {
  dateKey: string;
  steps: number | null;
  sleepMinutes: number | null;
  restingHeartRateBpm: number | null;
  hrv: {
    ms: number | null;
    type: HrvMetricType | null;
  };
  weightKg: number | null;
  activeCalories: {
    kcal: number | null;
    includedInCalorieBalance: false;
    disclaimer: typeof WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT;
  };
  sources: string[];
}

function parseHrvType(value: string | null | undefined): HrvMetricType | null {
  if (value === HrvMetricType.RMSSD) return HrvMetricType.RMSSD;
  if (value === HrvMetricType.SDNN) return HrvMetricType.SDNN;
  return null;
}

/**
 * Aggregates one or more daily biometric rows into the 6-metric overview card snapshot
 * while strictly marking `activeCalories` as informational only.
 */
export function aggregateDailyBiometricCard(
  dateKey: string,
  records: readonly DailyBiometricRecordInput[],
): DailyBiometricCardSnapshot {
  let steps: number | null = null;
  let sleepMinutes: number | null = null;
  let restingHeartRateBpm: number | null = null;
  let hrvMs: number | null = null;
  let hrvType: HrvMetricType | null = null;
  let weightKg: number | null = null;
  let activeCaloriesKcal: number | null = null;
  const sourceSet = new Set<string>();

  for (const row of records) {
    if (row.dateKey !== dateKey) continue;
    if (typeof row.steps === 'number' && Number.isFinite(row.steps)) {
      steps = Math.max(steps ?? 0, Math.round(row.steps));
    }
    if (typeof row.sleepMinutes === 'number' && Number.isFinite(row.sleepMinutes)) {
      sleepMinutes = Math.max(sleepMinutes ?? 0, Math.round(row.sleepMinutes));
    }
    if (
      typeof row.restingHeartRateBpm === 'number' &&
      Number.isFinite(row.restingHeartRateBpm) &&
      row.restingHeartRateBpm > 0
    ) {
      restingHeartRateBpm = Math.round(row.restingHeartRateBpm);
    }
    if (typeof row.hrvMs === 'number' && Number.isFinite(row.hrvMs) && row.hrvMs > 0) {
      hrvMs = Math.round(row.hrvMs * 10) / 10;
      hrvType = parseHrvType(row.hrvType) ?? hrvType;
    }
    if (typeof row.weightKg === 'number' && Number.isFinite(row.weightKg) && row.weightKg > 0) {
      weightKg = Math.round(row.weightKg * 100) / 100;
    }
    if (
      typeof row.activeCaloriesKcal === 'number' &&
      Number.isFinite(row.activeCaloriesKcal) &&
      row.activeCaloriesKcal >= 0
    ) {
      activeCaloriesKcal = Math.max(
        activeCaloriesKcal ?? 0,
        Math.round(row.activeCaloriesKcal * 10) / 10,
      );
    }
    if (row.sources) {
      for (const s of row.sources) {
        if (s) sourceSet.add(s);
      }
    }
  }

  return {
    dateKey,
    steps,
    sleepMinutes,
    restingHeartRateBpm,
    hrv: { ms: hrvMs, type: hrvType },
    weightKg,
    activeCalories: {
      kcal: activeCaloriesKcal,
      includedInCalorieBalance: false,
      disclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
    },
    sources: [...sourceSet].sort(),
  };
}
