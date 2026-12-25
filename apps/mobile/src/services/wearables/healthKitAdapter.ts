import { NativeModules, Platform } from 'react-native';
import {
  BiometricSource,
  HrvMetricType,
  WearableMetricKind,
  attributeSleepToWakeDateKey,
  normalizeEnergyToKcal,
  normalizeWeightToKg,
} from '@harukaizen/shared';
import type {
  HealthAvailabilityStatus,
  HealthReadResult,
  HealthReadWindow,
  HealthSyncAdapter,
  RawBiometricReadRecord,
  WearableReadPermissions,
  WearableWritePermissions,
} from './types';

export interface NativeHealthKitBridge {
  isHealthDataAvailable(): Promise<boolean>;
  requestAuthorization(readTypes: string[], writeTypes: string[]): Promise<boolean>;
  queryStatisticsSum(identifier: string, fromIso: string, toIso: string): Promise<{ value: number; unit?: string }>;
  queryAnchoredChanges(input: {
    anchor?: string | null;
    fromIso: string;
    toIso: string;
  }): Promise<{
    newAnchor: string | null;
    deletedObjectIds: string[];
    sleepSamples?: { uuid: string; endDate: string; durationMinutes: number; bundleId?: string }[];
    restingHeartRates?: { uuid: string; startDate: string; bpm: number; bundleId?: string }[];
    hrvSdnnSamples?: { uuid: string; startDate: string; sdnnMs: number; bundleId?: string }[];
    weights?: { uuid: string; startDate: string; value: number; unit?: string; bundleId?: string }[];
  }>;
  saveWeightSample?(input: { weightKg: number; dateIso: string; externalId: string }): Promise<boolean>;
  saveWorkoutSample?(input: {
    title: string;
    startDateIso: string;
    endDateIso: string;
    externalId: string;
  }): Promise<boolean>;
}

let registeredBridge: NativeHealthKitBridge | null = null;

export function registerNativeHealthKitBridge(bridge: NativeHealthKitBridge | null) {
  registeredBridge = bridge;
}

function resolveBridge(): NativeHealthKitBridge | null {
  if (registeredBridge) return registeredBridge;
  const candidate = (NativeModules as Record<string, unknown>)?.HaruKaizenHealthKit as
    | NativeHealthKitBridge
    | undefined;
  return candidate && typeof candidate.queryAnchoredChanges === 'function' ? candidate : null;
}

export class HealthKitAdapter implements HealthSyncAdapter {
  readonly source = BiometricSource.APPLE_HEALTHKIT;

  async getAvailability(): Promise<HealthAvailabilityStatus> {
    if (Platform.OS !== 'ios') return 'UNAVAILABLE';
    const bridge = resolveBridge();
    if (!bridge) return 'UNAVAILABLE';
    try {
      const available = await bridge.isHealthDataAvailable();
      return available ? 'AVAILABLE' : 'UNAVAILABLE';
    } catch {
      return 'ERROR';
    }
  }

  async requestPermissions(
    read: WearableReadPermissions,
    write: WearableWritePermissions,
  ): Promise<{ granted: boolean; status: HealthAvailabilityStatus }> {
    const avail = await this.getAvailability();
    if (avail !== 'AVAILABLE') return { granted: false, status: avail };
    const bridge = resolveBridge();
    if (!bridge) return { granted: false, status: 'UNAVAILABLE' };

    const readTypes: string[] = [];
    if (read.steps) readTypes.push('HKQuantityTypeIdentifierStepCount');
    if (read.sleep) readTypes.push('HKCategoryTypeIdentifierSleepAnalysis');
    if (read.restingHeartRate) readTypes.push('HKQuantityTypeIdentifierRestingHeartRate');
    if (read.hrv) readTypes.push('HKQuantityTypeIdentifierHeartRateVariabilitySDNN');
    if (read.weight) readTypes.push('HKQuantityTypeIdentifierBodyMass');
    if (read.activeCalories) readTypes.push('HKQuantityTypeIdentifierActiveEnergyBurned');

    const writeTypes: string[] = [];
    if (write.syncWriteWeight) writeTypes.push('HKQuantityTypeIdentifierBodyMass');
    if (write.syncWriteWorkouts) writeTypes.push('HKWorkoutTypeIdentifier');

    try {
      const ok = await bridge.requestAuthorization(readTypes, writeTypes);
      return { granted: ok, status: ok ? 'AVAILABLE' : 'PERMISSION_DENIED' };
    } catch {
      return { granted: false, status: 'PERMISSION_DENIED' };
    }
  }

  async readIncremental(
    window: HealthReadWindow,
    permissions: WearableReadPermissions,
  ): Promise<HealthReadResult> {
    const avail = await this.getAvailability();
    if (avail !== 'AVAILABLE') {
      return { status: avail, records: [], deletedObjectIds: [], nextChangeToken: window.changeToken ?? null };
    }
    const bridge = resolveBridge();
    if (!bridge) {
      return { status: 'UNAVAILABLE', records: [], deletedObjectIds: [], nextChangeToken: window.changeToken ?? null };
    }

    try {
      const tz = window.timeZone ?? 'Europe/Rome';
      const todayKey = attributeSleepToWakeDateKey(window.toIso, tz);
      const records: RawBiometricReadRecord[] = [];

      if (permissions.steps) {
        const res = await bridge.queryStatisticsSum(
          'HKQuantityTypeIdentifierStepCount',
          window.fromIso,
          window.toIso,
        );
        records.push({
          externalId: `hk-steps:${todayKey}`,
          dateKey: todayKey,
          source: this.source,
          metric: WearableMetricKind.STEPS,
          steps: Math.max(0, Math.round(res.value)),
          recordedAt: window.toIso,
        });
      }

      if (permissions.activeCalories) {
        const res = await bridge.queryStatisticsSum(
          'HKQuantityTypeIdentifierActiveEnergyBurned',
          window.fromIso,
          window.toIso,
        );
        records.push({
          externalId: `hk-active-cal:${todayKey}`,
          dateKey: todayKey,
          source: this.source,
          metric: WearableMetricKind.ACTIVE_CALORIES,
          activeCaloriesKcal: normalizeEnergyToKcal(res.value, res.unit ?? 'kcal'),
          recordedAt: window.toIso,
        });
      }

      const anchored = await bridge.queryAnchoredChanges({
        anchor: window.changeToken ?? null,
        fromIso: window.fromIso,
        toIso: window.toIso,
      });

      if (permissions.sleep && anchored.sleepSamples) {
        for (const s of anchored.sleepSamples) {
          records.push({
            externalId: s.uuid,
            dateKey: attributeSleepToWakeDateKey(s.endDate, tz),
            source: this.source,
            sourceApp: s.bundleId ?? null,
            metric: WearableMetricKind.SLEEP,
            sleepMinutes: Math.max(0, Math.round(s.durationMinutes)),
            recordedAt: s.endDate,
          });
        }
      }

      if (permissions.restingHeartRate && anchored.restingHeartRates) {
        for (const r of anchored.restingHeartRates) {
          records.push({
            externalId: r.uuid,
            dateKey: attributeSleepToWakeDateKey(r.startDate, tz),
            source: this.source,
            sourceApp: r.bundleId ?? null,
            metric: WearableMetricKind.RESTING_HR,
            restingHeartRateBpm: Math.round(r.bpm),
            recordedAt: r.startDate,
          });
        }
      }

      if (permissions.hrv && anchored.hrvSdnnSamples) {
        for (const h of anchored.hrvSdnnSamples) {
          records.push({
            externalId: h.uuid,
            dateKey: attributeSleepToWakeDateKey(h.startDate, tz),
            source: this.source,
            sourceApp: h.bundleId ?? null,
            metric: WearableMetricKind.HRV,
            hrvMs: Math.round(h.sdnnMs * 10) / 10,
            hrvType: HrvMetricType.SDNN,
            recordedAt: h.startDate,
          });
        }
      }

      if (permissions.weight && anchored.weights) {
        for (const w of anchored.weights) {
          records.push({
            externalId: w.uuid,
            dateKey: attributeSleepToWakeDateKey(w.startDate, tz),
            source: this.source,
            sourceApp: w.bundleId ?? null,
            metric: WearableMetricKind.WEIGHT,
            weightKg: normalizeWeightToKg(w.value, w.unit ?? 'kg'),
            recordedAt: w.startDate,
          });
        }
      }

      return {
        status: 'AVAILABLE',
        records,
        deletedObjectIds: anchored.deletedObjectIds ?? [],
        nextChangeToken: anchored.newAnchor ?? window.changeToken ?? null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'HealthKit error';
      const status: HealthAvailabilityStatus = /permission|denied|revoked/i.test(msg)
        ? 'PERMISSION_DENIED'
        : 'ERROR';
      return {
        status,
        records: [],
        deletedObjectIds: [],
        nextChangeToken: window.changeToken ?? null,
        errorMessage: msg,
      };
    }
  }

  async writeWeight(weightKg: number, recordedAtIso: string, externalId: string): Promise<boolean> {
    const bridge = resolveBridge();
    if (!bridge?.saveWeightSample) return false;
    return bridge.saveWeightSample({ weightKg, dateIso: recordedAtIso, externalId });
  }

  async writeWorkout(payload: {
    externalId: string;
    title: string;
    startedAtIso: string;
    finishedAtIso: string;
  }): Promise<boolean> {
    const bridge = resolveBridge();
    if (!bridge?.saveWorkoutSample) return false;
    return bridge.saveWorkoutSample({
      title: payload.title,
      startDateIso: payload.startedAtIso,
      endDateIso: payload.finishedAtIso,
      externalId: payload.externalId,
    });
  }
}
