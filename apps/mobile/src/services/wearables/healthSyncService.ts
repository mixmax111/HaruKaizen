import { Platform } from 'react-native';
import {
  BiometricSource,
  isSelfEchoSourceApp,
  shouldSkipWeightAsDuplicate,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../../db/client';
import { getDatabase } from '../../db/client';
import {
  getHealthSyncState,
  insertWearableWeightMeasurement,
  listMeasurementsForDedup,
  recomputeDailyBiometricForDateAndSource,
  saveHealthSyncState,
  softDeleteBiometricSampleByExternalId,
  upsertBiometricSample,
} from '../../db/repositories/biometricsRepository';
import { HealthConnectAdapter } from './healthConnectAdapter';
import { HealthKitAdapter } from './healthKitAdapter';
import {
  DEFAULT_READ_PERMISSIONS,
  DEFAULT_WRITE_PERMISSIONS,
  type HealthAvailabilityStatus,
  type HealthSyncAdapter,
  type WearableReadPermissions,
  type WearableWritePermissions,
} from './types';

export interface HealthSyncOutcome {
  status: HealthAvailabilityStatus;
  provider: BiometricSource;
  imported: number;
  skippedEcho: number;
  skippedDuplicateWeights: number;
  deleted: number;
  nextChangeToken: string | null;
  errorMessage?: string;
}

export interface HealthSyncPreferences {
  enabled: boolean;
  read: WearableReadPermissions;
  write: WearableWritePermissions;
}

export function getDefaultPlatformHealthAdapter(): HealthSyncAdapter {
  return Platform.OS === 'ios' ? new HealthKitAdapter() : new HealthConnectAdapter();
}

export function loadHealthSyncPreferences(
  provider: BiometricSource,
  db: SQLiteExecutor = getDatabase(),
): HealthSyncPreferences {
  const state = getHealthSyncState(provider, db);
  if (!state) {
    return {
      enabled: false,
      read: { ...DEFAULT_READ_PERMISSIONS },
      write: { ...DEFAULT_WRITE_PERMISSIONS },
    };
  }

  let read = { ...DEFAULT_READ_PERMISSIONS };
  let write = { ...DEFAULT_WRITE_PERMISSIONS };

  if (state.readPermissionsJson) {
    try {
      read = { ...read, ...(JSON.parse(state.readPermissionsJson) as Partial<WearableReadPermissions>) };
    } catch {
      // keep defaults
    }
  }
  if (state.writePermissionsJson) {
    try {
      write = { ...write, ...(JSON.parse(state.writePermissionsJson) as Partial<WearableWritePermissions>) };
    } catch {
      // keep defaults
    }
  }

  return {
    enabled: state.enabled,
    read,
    write: {
      syncWriteWorkouts: Boolean(write.syncWriteWorkouts),
      syncWriteWeight: Boolean(write.syncWriteWeight),
    },
  };
}

export function saveHealthSyncPreferences(
  provider: BiometricSource,
  prefs: Partial<HealthSyncPreferences>,
  db: SQLiteExecutor = getDatabase(),
): void {
  const current = loadHealthSyncPreferences(provider, db);
  const nextRead = prefs.read ? { ...current.read, ...prefs.read } : current.read;
  const nextWrite = prefs.write
    ? {
        syncWriteWorkouts: Boolean(prefs.write.syncWriteWorkouts),
        syncWriteWeight: Boolean(prefs.write.syncWriteWeight),
      }
    : current.write;

  saveHealthSyncState(
    {
      provider,
      enabled: prefs.enabled ?? current.enabled,
      readPermissionsJson: JSON.stringify(nextRead),
      writePermissionsJson: JSON.stringify(nextWrite),
    },
    db,
  );
}

/**
 * Orchestrates incremental on-device biometric sync (Google Health Connect / Apple HealthKit).
 * Strict invariants:
 * - Anti-Echo: skips any sample written by com.harukaizen.sovereign.
 * - Temporal weight dedup: MANUAL measurement wins within ±15 min & <0.1 kg.
 * - Anti-Double-Counting: NEVER writes active calories to local_workout_logs or calorie balance.
 * - Graceful degradation: PERMISSION_DENIED / UNAVAILABLE never throws or wipes local data.
 */
export async function syncOnDeviceHealthData(
  options: {
    adapter?: HealthSyncAdapter;
    db?: SQLiteExecutor;
    now?: Date;
    timeZone?: string;
    windowHours?: number;
  } = {},
): Promise<HealthSyncOutcome> {
  const adapter = options.adapter ?? getDefaultPlatformHealthAdapter();
  const db = options.db ?? getDatabase();
  const now = options.now ?? new Date();
  const windowHours = options.windowHours ?? 24;
  const fromIso = new Date(now.getTime() - windowHours * 60 * 60 * 1000).toISOString();
  const toIso = now.toISOString();

  const state = getHealthSyncState(adapter.source, db);
  const prefs = loadHealthSyncPreferences(adapter.source, db);

  const result = await adapter.readIncremental(
    {
      fromIso,
      toIso,
      changeToken: state?.changeToken ?? null,
      timeZone: options.timeZone ?? 'Europe/Rome',
    },
    prefs.read,
  );

  if (result.status !== 'AVAILABLE') {
    saveHealthSyncState(
      {
        provider: adapter.source,
        lastStatus: result.status,
        lastError: result.errorMessage ?? null,
      },
      db,
    );
    return {
      status: result.status,
      provider: adapter.source,
      imported: 0,
      skippedEcho: 0,
      skippedDuplicateWeights: 0,
      deleted: 0,
      nextChangeToken: state?.changeToken ?? null,
      errorMessage: result.errorMessage,
    };
  }

  let imported = 0;
  let skippedEcho = 0;
  let skippedDuplicateWeights = 0;
  let deleted = 0;
  const dirtyDateKeys = new Set<string>();

  db.withTransactionSync(() => {
    for (const delId of result.deletedObjectIds) {
      const affectedDateKey = softDeleteBiometricSampleByExternalId(adapter.source, delId, db);
      if (affectedDateKey) {
        deleted += 1;
        dirtyDateKeys.add(affectedDateKey);
      }
    }

    for (const rec of result.records) {
      if (isSelfEchoSourceApp(rec.sourceApp)) {
        skippedEcho += 1;
        continue;
      }

      let acceptedWeightKg: number | null = rec.weightKg ?? null;
      if (acceptedWeightKg !== null && acceptedWeightKg > 0) {
        const existingWeights = listMeasurementsForDedup(rec.dateKey, db).map((m) => ({
          weightKg: m.weightKg,
          measuredAt: m.measuredAt ?? m.recordedAt,
          recordedAt: m.recordedAt,
          source: m.source,
          externalId: m.externalId,
        }));

        const dedup = shouldSkipWeightAsDuplicate(
          {
            weightKg: acceptedWeightKg,
            measuredAt: rec.recordedAt,
            source: rec.source,
            externalId: rec.externalId,
          },
          existingWeights,
        );

        if (dedup.skip) {
          skippedDuplicateWeights += 1;
          acceptedWeightKg = null;
          const hasOtherMetric =
            rec.steps != null ||
            rec.sleepMinutes != null ||
            rec.restingHeartRateBpm != null ||
            rec.hrvMs != null ||
            rec.activeCaloriesKcal != null;
          if (!hasOtherMetric) {
            continue;
          }
        } else {
          insertWearableWeightMeasurement(
            {
              weightKg: acceptedWeightKg,
              recordedAtIso: rec.recordedAt,
              dateKey: rec.dateKey,
              source: rec.source,
              externalId: rec.externalId,
              sourceApp: rec.sourceApp ?? null,
            },
            db,
          );
        }
      }

      upsertBiometricSample(
        {
          dateKey: rec.dateKey,
          source: rec.source,
          externalId: rec.externalId,
          sourceApp: rec.sourceApp ?? null,
          steps: rec.steps ?? null,
          sleepMinutes: rec.sleepMinutes ?? null,
          restingHeartRateBpm: rec.restingHeartRateBpm ?? null,
          hrvMs: rec.hrvMs ?? null,
          hrvType: rec.hrvType ?? null,
          weightKg: acceptedWeightKg,
          activeCaloriesKcal: rec.activeCaloriesKcal ?? null,
          recordedAt: rec.recordedAt,
        },
        db,
      );
      imported += 1;
      dirtyDateKeys.add(rec.dateKey);
    }

    for (const dk of dirtyDateKeys) {
      recomputeDailyBiometricForDateAndSource(dk, adapter.source, db);
    }

    saveHealthSyncState(
      {
        provider: adapter.source,
        enabled: true,
        changeToken: result.nextChangeToken,
        lastSyncAt: toIso,
        lastStatus: 'AVAILABLE',
        lastError: null,
      },
      db,
    );
  });

  return {
    status: 'AVAILABLE',
    provider: adapter.source,
    imported,
    skippedEcho,
    skippedDuplicateWeights,
    deleted,
    nextChangeToken: result.nextChangeToken,
  };
}

export async function writeWeightIfEnabled(
  weightKg: number,
  recordedAtIso: string,
  externalId: string,
  options: { adapter?: HealthSyncAdapter; db?: SQLiteExecutor } = {},
): Promise<boolean> {
  const adapter = options.adapter ?? getDefaultPlatformHealthAdapter();
  const db = options.db ?? getDatabase();
  const prefs = loadHealthSyncPreferences(adapter.source, db);
  if (!prefs.enabled || !prefs.write.syncWriteWeight || !adapter.writeWeight) {
    return false;
  }
  try {
    return await adapter.writeWeight(weightKg, recordedAtIso, externalId);
  } catch {
    return false;
  }
}

export async function writeWorkoutIfEnabled(
  payload: {
    externalId: string;
    title: string;
    startedAtIso: string;
    finishedAtIso: string;
    caloriesBurnedKcal?: number | null;
  },
  options: { adapter?: HealthSyncAdapter; db?: SQLiteExecutor } = {},
): Promise<boolean> {
  const adapter = options.adapter ?? getDefaultPlatformHealthAdapter();
  const db = options.db ?? getDatabase();
  const prefs = loadHealthSyncPreferences(adapter.source, db);
  if (!prefs.enabled || !prefs.write.syncWriteWorkouts || !adapter.writeWorkout) {
    return false;
  }
  try {
    return await adapter.writeWorkout(payload);
  } catch {
    return false;
  }
}
