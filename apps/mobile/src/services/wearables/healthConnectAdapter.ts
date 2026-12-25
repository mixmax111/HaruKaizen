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

export interface NativeHealthConnectBridge {
  initialize(): Promise<boolean>;
  getSdkStatus(): Promise<'AVAILABLE' | 'UNAVAILABLE'>;
  requestPermissions(permissions: { accessType: 'read' | 'write'; recordType: string }[]): Promise<unknown[]>;
  aggregateSteps(fromIso: string, toIso: string): Promise<number>;
  aggregateActiveCalories(fromIso: string, toIso: string): Promise<{ value: number; unit?: string }>;
  readChanges(input: {
    changeToken?: string | null;
    fromIso: string;
    toIso: string;
  }): Promise<{
    nextChangesToken: string | null;
    deletedObjectIds: string[];
    sleepSessions?: { id: string; endTime: string; durationMinutes: number; sourceApp?: string }[];
    restingHeartRates?: { id: string; time: string; bpm: number; sourceApp?: string }[];
    hrvSamples?: { id: string; time: string; rmssdMs: number; sourceApp?: string }[];
    weights?: { id: string; time: string; value: number; unit?: string; sourceApp?: string }[];
  }>;
  insertWeight?(input: { weightKg: number; time: string; clientRecordId: string }): Promise<boolean>;
  insertExerciseSession?(input: {
    title: string;
    startTime: string;
    endTime: string;
    clientRecordId: string;
  }): Promise<boolean>;
}

let registeredBridge: NativeHealthConnectBridge | null = null;

export function registerNativeHealthConnectBridge(bridge: NativeHealthConnectBridge | null) {
  registeredBridge = bridge;
}

function resolveBridge(): NativeHealthConnectBridge | null {
  if (registeredBridge) return registeredBridge;
  const candidate = (NativeModules as Record<string, unknown>)?.HaruKaizenHealthConnect as
    | NativeHealthConnectBridge
    | undefined;
  return candidate && typeof candidate.readChanges === 'function' ? candidate : null;
}

export class HealthConnectAdapter implements HealthSyncAdapter {
  readonly source = BiometricSource.HEALTH_CONNECT;

  async getAvailability(): Promise<HealthAvailabilityStatus> {
    if (Platform.OS !== 'android') return 'UNAVAILABLE';
    const bridge = resolveBridge();
    if (!bridge) return 'UNAVAILABLE';
    try {
      const ok = await bridge.initialize();
      if (!ok) return 'UNAVAILABLE';
      const status = await bridge.getSdkStatus();
      return status === 'AVAILABLE' ? 'AVAILABLE' : 'UNAVAILABLE';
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

    const perms: { accessType: 'read' | 'write'; recordType: string }[] = [];
    if (read.steps) perms.push({ accessType: 'read', recordType: 'Steps' });
    if (read.sleep) perms.push({ accessType: 'read', recordType: 'SleepSession' });
    if (read.restingHeartRate) perms.push({ accessType: 'read', recordType: 'RestingHeartRate' });
    if (read.hrv) perms.push({ accessType: 'read', recordType: 'HeartRateVariabilityRmssd' });
    if (read.weight) perms.push({ accessType: 'read', recordType: 'Weight' });
    if (read.activeCalories) perms.push({ accessType: 'read', recordType: 'ActiveCaloriesBurned' });
    // Opt-in write scopes (default false)
    if (write.syncWriteWeight) perms.push({ accessType: 'write', recordType: 'Weight' });
    if (write.syncWriteWorkouts) perms.push({ accessType: 'write', recordType: 'ExerciseSession' });

    try {
      const granted = await bridge.requestPermissions(perms);
      if (!Array.isArray(granted) || granted.length === 0) {
        return { granted: false, status: 'PERMISSION_DENIED' };
      }
      return { granted: true, status: 'AVAILABLE' };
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

      // Native aggregate queries prevent double-counting overlapping step/calorie sources
      if (permissions.steps) {
        const steps = await bridge.aggregateSteps(window.fromIso, window.toIso);
        records.push({
          externalId: `hc-steps:${todayKey}`,
          dateKey: todayKey,
          source: this.source,
          metric: WearableMetricKind.STEPS,
          steps: Math.max(0, Math.round(steps)),
          recordedAt: window.toIso,
        });
      }

      if (permissions.activeCalories) {
        const cal = await bridge.aggregateActiveCalories(window.fromIso, window.toIso);
        records.push({
          externalId: `hc-active-cal:${todayKey}`,
          dateKey: todayKey,
          source: this.source,
          metric: WearableMetricKind.ACTIVE_CALORIES,
          activeCaloriesKcal: normalizeEnergyToKcal(cal.value, cal.unit ?? 'kcal'),
          recordedAt: window.toIso,
        });
      }

      const changes = await bridge.readChanges({
        changeToken: window.changeToken ?? null,
        fromIso: window.fromIso,
        toIso: window.toIso,
      });

      if (permissions.sleep && changes.sleepSessions) {
        for (const s of changes.sleepSessions) {
          records.push({
            externalId: s.id,
            dateKey: attributeSleepToWakeDateKey(s.endTime, tz),
            source: this.source,
            sourceApp: s.sourceApp ?? null,
            metric: WearableMetricKind.SLEEP,
            sleepMinutes: Math.max(0, Math.round(s.durationMinutes)),
            recordedAt: s.endTime,
          });
        }
      }

      if (permissions.restingHeartRate && changes.restingHeartRates) {
        for (const r of changes.restingHeartRates) {
          records.push({
            externalId: r.id,
            dateKey: attributeSleepToWakeDateKey(r.time, tz),
            source: this.source,
            sourceApp: r.sourceApp ?? null,
            metric: WearableMetricKind.RESTING_HR,
            restingHeartRateBpm: Math.round(r.bpm),
            recordedAt: r.time,
          });
        }
      }

      if (permissions.hrv && changes.hrvSamples) {
        for (const h of changes.hrvSamples) {
          records.push({
            externalId: h.id,
            dateKey: attributeSleepToWakeDateKey(h.time, tz),
            source: this.source,
            sourceApp: h.sourceApp ?? null,
            metric: WearableMetricKind.HRV,
            hrvMs: Math.round(h.rmssdMs * 10) / 10,
            hrvType: HrvMetricType.RMSSD,
            recordedAt: h.time,
          });
        }
      }

      if (permissions.weight && changes.weights) {
        for (const w of changes.weights) {
          records.push({
            externalId: w.id,
            dateKey: attributeSleepToWakeDateKey(w.time, tz),
            source: this.source,
            sourceApp: w.sourceApp ?? null,
            metric: WearableMetricKind.WEIGHT,
            weightKg: normalizeWeightToKg(w.value, w.unit ?? 'kg'),
            recordedAt: w.time,
          });
        }
      }

      return {
        status: 'AVAILABLE',
        records,
        deletedObjectIds: changes.deletedObjectIds ?? [],
        nextChangeToken: changes.nextChangesToken ?? window.changeToken ?? null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Health Connect error';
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
    if (!bridge?.insertWeight) return false;
    return bridge.insertWeight({ weightKg, time: recordedAtIso, clientRecordId: externalId });
  }

  async writeWorkout(payload: {
    externalId: string;
    title: string;
    startedAtIso: string;
    finishedAtIso: string;
  }): Promise<boolean> {
    const bridge = resolveBridge();
    if (!bridge?.insertExerciseSession) return false;
    return bridge.insertExerciseSession({
      title: payload.title,
      startTime: payload.startedAtIso,
      endTime: payload.finishedAtIso,
      clientRecordId: payload.externalId,
    });
  }
}
