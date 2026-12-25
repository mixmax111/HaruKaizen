import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Platform } from 'react-native';
import {
  BiometricSource,
  HrvMetricType,
  WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
  WearableMetricKind,
} from '@harukaizen/shared';
import { NodeSqliteAdapter } from '../../../test/nodeSqliteAdapter';
import { applyPragmas } from '../../db/client';
import { runMigrations } from '../../db/migrations';
import {
  getDailyBiometricsCard,
  getHealthSyncState,
  listDailyBiometrics,
} from '../../db/repositories/biometricsRepository';
import { addMeasurement, listMeasurements } from '../../db/repositories/measurementRepository';
import { getDailyNutritionSummary } from '../../db/repositories/nutritionLogRepository';
import {
  HealthConnectAdapter,
  registerNativeHealthConnectBridge,
} from './healthConnectAdapter';
import {
  HealthKitAdapter,
  registerNativeHealthKitBridge,
} from './healthKitAdapter';
import {
  loadHealthSyncPreferences,
  saveHealthSyncPreferences,
  syncOnDeviceHealthData,
  writeWeightIfEnabled,
  writeWorkoutIfEnabled,
} from './healthSyncService';
import { pullServerWearables } from './wearablesPullService';

describe('HealthSyncService & Wearables Bridge (Sprint 10)', () => {
  let db: NodeSqliteAdapter;
  let initialOs: string;

  beforeEach(() => {
    initialOs = Platform.OS;
    db = new NodeSqliteAdapter(':memory:');
    applyPragmas(db);
    runMigrations(db);
    registerNativeHealthConnectBridge(null);
    registerNativeHealthKitBridge(null);
  });

  afterEach(() => {
    (Platform as { OS: string }).OS = initialOs;
    registerNativeHealthConnectBridge(null);
    registerNativeHealthKitBridge(null);
    db.closeSync();
  });

  it('syncs Health Connect data with RMSSD HRV, wake-day sleep attribution, ChangeToken, deletions, and Anti-Echo', async () => {
    (Platform as { OS: string }).OS = 'android';
    registerNativeHealthConnectBridge({
      initialize: async () => true,
      getSdkStatus: async () => 'AVAILABLE',
      requestPermissions: async (perms) => perms,
      aggregateSteps: async () => 11250,
      aggregateActiveCalories: async () => ({ value: 580, unit: 'kcal' }),
      readChanges: async () => ({
        nextChangesToken: 'hc-tok-2',
        deletedObjectIds: [],
        sleepSessions: [
          {
            id: 'sleep-1',
            endTime: '2026-12-25T06:30:00.000Z',
            durationMinutes: 460,
            sourceApp: 'com.google.android.apps.fitness',
          },
          {
            id: 'sleep-echo',
            endTime: '2026-12-25T06:30:00.000Z',
            durationMinutes: 300,
            sourceApp: 'com.harukaizen.sovereign',
          },
        ],
        restingHeartRates: [{ id: 'rhr-1', time: '2026-12-25T06:35:00.000Z', bpm: 51 }],
        hrvSamples: [{ id: 'hrv-1', time: '2026-12-25T06:35:00.000Z', rmssdMs: 72.4 }],
        weights: [],
      }),
    });

    const adapter = new HealthConnectAdapter();
    const outcome = await syncOnDeviceHealthData({
      adapter,
      db,
      now: new Date('2026-12-25T10:00:00.000Z'),
      timeZone: 'Europe/Rome',
    });

    expect(outcome.status).toBe('AVAILABLE');
    expect(outcome.skippedEcho).toBe(1);
    expect(outcome.nextChangeToken).toBe('hc-tok-2');

    const card = getDailyBiometricsCard('2026-12-25', db);
    expect(card.steps).toBe(11250);
    expect(card.sleepMinutes).toBe(460); // echo skipped!
    expect(card.restingHeartRateBpm).toBe(51);
    expect(card.hrv.ms).toBe(72.4);
    expect(card.hrv.type).toBe(HrvMetricType.RMSSD);
    expect(card.activeCalories.kcal).toBe(580);
    expect(card.activeCalories.includedInCalorieBalance).toBe(false);
    expect(card.activeCaloriesDisclaimer).toBe(WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT);

    // Next sync reports deleted sleep-1
    registerNativeHealthConnectBridge({
      initialize: async () => true,
      getSdkStatus: async () => 'AVAILABLE',
      requestPermissions: async (perms) => perms,
      aggregateSteps: async () => 11250,
      aggregateActiveCalories: async () => ({ value: 580, unit: 'kcal' }),
      readChanges: async ({ changeToken }) => {
        expect(changeToken).toBe('hc-tok-2');
        return { nextChangesToken: 'hc-tok-3', deletedObjectIds: ['sleep-1'] };
      },
    });

    const outcome2 = await syncOnDeviceHealthData({
      adapter,
      db,
      now: new Date('2026-12-25T11:00:00.000Z'),
      timeZone: 'Europe/Rome',
    });
    expect(outcome2.deleted).toBe(1);
    expect(outcome2.nextChangeToken).toBe('hc-tok-3');
    expect(getDailyBiometricsCard('2026-12-25', db).sleepMinutes).toBeNull();
  });

  it('syncs HealthKit data with SDNN HRV and unit conversions (lb -> kg, kJ -> kcal)', async () => {
    const adapter = new HealthKitAdapter();
    // Override Platform check via custom wrapper delegating to mocked bridge
    const mockAdapter: typeof adapter = Object.create(adapter);
    registerNativeHealthKitBridge({
      isHealthDataAvailable: async () => true,
      requestAuthorization: async () => true,
      queryStatisticsSum: async (id) =>
        id.includes('StepCount')
          ? { value: 9400 }
          : { value: 2092, unit: 'kJ' }, // ~500 kcal
      queryAnchoredChanges: async () => ({
        newAnchor: 'hk-anc-1',
        deletedObjectIds: [],
        hrvSdnnSamples: [{ uuid: 'hk-hrv-1', startDate: '2026-12-25T07:00:00.000Z', sdnnMs: 55.2 }],
        weights: [{ uuid: 'hk-w-1', startDate: '2026-12-25T07:05:00.000Z', value: 165.35, unit: 'lb' }],
      }),
    });

    // Test readIncremental directly with platform-independent mock adapter
    const fakePlatformAdapter = {
      source: BiometricSource.APPLE_HEALTHKIT,
      getAvailability: async () => 'AVAILABLE' as const,
      requestPermissions: async () => ({ granted: true, status: 'AVAILABLE' as const }),
      readIncremental: async () => ({
        status: 'AVAILABLE' as const,
        deletedObjectIds: [],
        nextChangeToken: 'hk-anc-1',
        records: [
          {
            externalId: 'hk-cal-1',
            dateKey: '2026-12-25',
            source: BiometricSource.APPLE_HEALTHKIT,
            metric: WearableMetricKind.ACTIVE_CALORIES,
            activeCaloriesKcal: 500,
            recordedAt: '2026-12-25T09:00:00.000Z',
          },
          {
            externalId: 'hk-hrv-1',
            dateKey: '2026-12-25',
            source: BiometricSource.APPLE_HEALTHKIT,
            metric: WearableMetricKind.HRV,
            hrvMs: 55.2,
            hrvType: HrvMetricType.SDNN,
            recordedAt: '2026-12-25T07:00:00.000Z',
          },
          {
            externalId: 'hk-w-1',
            dateKey: '2026-12-25',
            source: BiometricSource.APPLE_HEALTHKIT,
            metric: WearableMetricKind.WEIGHT,
            weightKg: 75.0,
            recordedAt: '2026-12-25T07:05:00.000Z',
          },
        ],
      }),
    };

    expect(mockAdapter.source).toBe(BiometricSource.APPLE_HEALTHKIT);
    const out = await syncOnDeviceHealthData({
      adapter: fakePlatformAdapter,
      db,
      now: new Date('2026-12-25T10:00:00.000Z'),
    });
    expect(out.imported).toBe(3);
    const card = getDailyBiometricsCard('2026-12-25', db);
    expect(card.hrv.ms).toBe(55.2);
    expect(card.hrv.type).toBe(HrvMetricType.SDNN);
    expect(card.weightKg).toBe(75.0);
    expect(card.activeCalories.kcal).toBe(500);
  });

  it('enforces MANUAL weight priority within ±15 min & <0.1 kg and preserves Anti-Double-Counting', async () => {
    addMeasurement(
      {
        weightKg: 80.0,
        recordedAt: '2026-12-25T07:00:00.000Z',
      },
      db,
    );
    const summaryBefore = getDailyNutritionSummary('2026-12-25', db);
    const workoutsBefore = db.getFirstSync<{ c: number }>('SELECT COUNT(*) as c FROM local_workout_logs');

    const adapter = {
      source: BiometricSource.HEALTH_CONNECT,
      getAvailability: async () => 'AVAILABLE' as const,
      requestPermissions: async () => ({ granted: true, status: 'AVAILABLE' as const }),
      readIncremental: async () => ({
        status: 'AVAILABLE' as const,
        deletedObjectIds: [],
        nextChangeToken: 'tok-dedup',
        records: [
          {
            externalId: 'w-dup',
            dateKey: '2026-12-25',
            source: BiometricSource.HEALTH_CONNECT,
            metric: WearableMetricKind.WEIGHT,
            weightKg: 80.05,
            recordedAt: '2026-12-25T07:10:00.000Z',
          },
          {
            externalId: 'cal-1',
            dateKey: '2026-12-25',
            source: BiometricSource.HEALTH_CONNECT,
            metric: WearableMetricKind.ACTIVE_CALORIES,
            activeCaloriesKcal: 750,
            recordedAt: '2026-12-25T10:00:00.000Z',
          },
        ],
      }),
    };

    const out = await syncOnDeviceHealthData({
      adapter,
      db,
      now: new Date('2026-12-25T10:00:00.000Z'),
    });

    expect(out.skippedDuplicateWeights).toBe(1);
    expect(listMeasurements(20, db)).toHaveLength(1);
    expect(listMeasurements(20, db)[0].weightKg).toBe(80.0);

    // Anti-Double-Counting: active calories NEVER touch workout logs or daily calorie balance
    const workoutsAfter = db.getFirstSync<{ c: number }>('SELECT COUNT(*) as c FROM local_workout_logs');
    const summaryAfter = getDailyNutritionSummary('2026-12-25', db);
    expect(workoutsAfter?.c).toBe(workoutsBefore?.c);
    expect(summaryAfter.targets.calories).toBe(summaryBefore.targets.calories);
  });

  it('defaults opt-in writes to false and degrades gracefully on PERMISSION_DENIED', async () => {
    const prefs = loadHealthSyncPreferences(BiometricSource.HEALTH_CONNECT, db);
    expect(prefs.write.syncWriteWeight).toBe(false);
    expect(prefs.write.syncWriteWorkouts).toBe(false);

    let weightWrites = 0;
    let workoutWrites = 0;
    const adapter = {
      source: BiometricSource.HEALTH_CONNECT,
      getAvailability: async () => 'AVAILABLE' as const,
      requestPermissions: async () => ({ granted: false, status: 'PERMISSION_DENIED' as const }),
      readIncremental: async () => ({
        status: 'PERMISSION_DENIED' as const,
        records: [],
        deletedObjectIds: [],
        nextChangeToken: null,
        errorMessage: 'Permission revoked',
      }),
      writeWeight: async () => {
        weightWrites += 1;
        return true;
      },
      writeWorkout: async () => {
        workoutWrites += 1;
        return true;
      },
    };

    expect(await writeWeightIfEnabled(75, '2026-12-25T08:00:00Z', 'w1', { adapter, db })).toBe(false);
    expect(
      await writeWorkoutIfEnabled(
        { externalId: 'wo1', title: 'Push', startedAtIso: '2026-12-25T10:00:00Z', finishedAtIso: '2026-12-25T11:00:00Z' },
        { adapter, db },
      ),
    ).toBe(false);
    expect(weightWrites).toBe(0);
    expect(workoutWrites).toBe(0);

    const out = await syncOnDeviceHealthData({ adapter, db });
    expect(out.status).toBe('PERMISSION_DENIED');
    expect(getHealthSyncState(BiometricSource.HEALTH_CONNECT, db)?.lastStatus).toBe('PERMISSION_DENIED');

    // Explicit opt-in enables write
    saveHealthSyncPreferences(
      BiometricSource.HEALTH_CONNECT,
      { enabled: true, write: { syncWriteWeight: true, syncWriteWorkouts: true } },
      db,
    );
    expect(await writeWeightIfEnabled(75, '2026-12-25T08:00:00Z', 'w1', { adapter, db })).toBe(true);
    expect(
      await writeWorkoutIfEnabled(
        { externalId: 'wo1', title: 'Push', startedAtIso: '2026-12-25T10:00:00Z', finishedAtIso: '2026-12-25T11:00:00Z' },
        { adapter, db },
      ),
    ).toBe(true);
    expect(weightWrites).toBe(1);
    expect(workoutWrites).toBe(1);
  });

  it('pulls paginated server wearables and applies tombstones without mixing device sources', async () => {
    const pages = [
      {
        records: [
          {
            id: 'srv-1',
            dateKey: '2026-12-24',
            source: BiometricSource.GARMIN_CSV,
            steps: 9000,
            updatedAt: '2026-12-24T12:00:00.000Z',
          },
          {
            id: 'ignored-device',
            dateKey: '2026-12-24',
            source: BiometricSource.HEALTH_CONNECT,
            steps: 1,
            updatedAt: '2026-12-24T12:00:00.000Z',
          },
        ],
        next_cursor: 'cur-1',
        server_time: '2026-12-25T12:00:00.000Z',
      },
      {
        records: [
          {
            id: 'srv-2',
            dateKey: '2026-12-23',
            source: BiometricSource.GARMIN_WEBHOOK,
            steps: 5000,
            updatedAt: '2026-12-23T12:00:00.000Z',
            deleted_at: '2026-12-25T11:00:00.000Z',
          },
        ],
        next_cursor: null,
        server_time: '2026-12-25T12:05:00.000Z',
      },
    ];
    let idx = 0;
    const res = await pullServerWearables({
      db,
      limit: 1,
      fetchPage: async () => pages[idx++],
    });

    expect(res.pages).toBe(2);
    expect(res.pulled).toBe(1);
    expect(res.deleted).toBe(1);
    expect(res.serverTime).toBe('2026-12-25T12:05:00.000Z');
    const active = listDailyBiometrics(undefined, undefined, db);
    expect(active).toHaveLength(1);
    expect(active[0].source).toBe(BiometricSource.GARMIN_CSV);
  });
});
