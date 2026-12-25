import type { BiometricSource, HrvMetricType, WearableMetricKind } from '@harukaizen/shared';

export interface WearableReadPermissions {
  steps: boolean;
  sleep: boolean;
  restingHeartRate: boolean;
  hrv: boolean;
  weight: boolean;
  activeCalories: boolean;
}

export interface WearableWritePermissions {
  syncWriteWorkouts: boolean;
  syncWriteWeight: boolean;
}

export const DEFAULT_READ_PERMISSIONS: WearableReadPermissions = {
  steps: true,
  sleep: true,
  restingHeartRate: true,
  hrv: true,
  weight: true,
  activeCalories: true,
};

export const DEFAULT_WRITE_PERMISSIONS: WearableWritePermissions = {
  syncWriteWorkouts: false,
  syncWriteWeight: false,
};

export type HealthAvailabilityStatus =
  | 'AVAILABLE'
  | 'UNAVAILABLE'
  | 'PERMISSION_DENIED'
  | 'ERROR';

export interface HealthReadWindow {
  fromIso: string;
  toIso: string;
  changeToken?: string | null;
  timeZone?: string;
}

export interface RawBiometricReadRecord {
  externalId: string;
  dateKey: string;
  source: BiometricSource;
  sourceApp?: string | null;
  metric: WearableMetricKind;
  steps?: number | null;
  sleepMinutes?: number | null;
  restingHeartRateBpm?: number | null;
  hrvMs?: number | null;
  hrvType?: HrvMetricType | null;
  weightKg?: number | null;
  activeCaloriesKcal?: number | null;
  recordedAt: string;
}

export interface HealthReadResult {
  status: HealthAvailabilityStatus;
  records: RawBiometricReadRecord[];
  deletedObjectIds: string[];
  nextChangeToken: string | null;
  errorMessage?: string;
}

export interface HealthSyncAdapter {
  readonly source: BiometricSource;
  getAvailability(): Promise<HealthAvailabilityStatus>;
  requestPermissions(
    read: WearableReadPermissions,
    write: WearableWritePermissions,
  ): Promise<{ granted: boolean; status: HealthAvailabilityStatus }>;
  readIncremental(
    window: HealthReadWindow,
    permissions: WearableReadPermissions,
  ): Promise<HealthReadResult>;
  writeWeight?(weightKg: number, recordedAtIso: string, externalId: string): Promise<boolean>;
  writeWorkout?(payload: {
    externalId: string;
    title: string;
    startedAtIso: string;
    finishedAtIso: string;
    caloriesBurnedKcal?: number | null;
  }): Promise<boolean>;
}
