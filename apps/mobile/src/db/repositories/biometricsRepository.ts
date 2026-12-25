import {
  WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
  aggregateDailyBiometricCard,
  type DailyBiometricCardSnapshot,
  type HrvMetricType,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';

export interface LocalBiometricSampleRecord {
  id: string;
  dateKey: string;
  source: string;
  externalId: string;
  sourceApp: string | null;
  steps: number | null;
  sleepMinutes: number | null;
  restingHeartRateBpm: number | null;
  hrvMs: number | null;
  hrvType: string | null;
  weightKg: number | null;
  activeCaloriesKcal: number | null;
  recordedAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface LocalDailyBiometricRecord {
  id: string;
  dateKey: string;
  source: string;
  steps: number | null;
  sleepMinutes: number | null;
  restingHeartRateBpm: number | null;
  hrvMs: number | null;
  hrvType: string | null;
  weightKg: number | null;
  activeCaloriesKcal: number | null;
  updatedAt: string;
  deletedAt: string | null;
}

export interface LocalHealthSyncStateRecord {
  provider: string;
  enabled: boolean;
  changeToken: string | null;
  readPermissionsJson: string | null;
  writePermissionsJson: string | null;
  lastSyncAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface UpsertBiometricSampleInput {
  dateKey: string;
  source: string;
  externalId: string;
  sourceApp?: string | null;
  steps?: number | null;
  sleepMinutes?: number | null;
  restingHeartRateBpm?: number | null;
  hrvMs?: number | null;
  hrvType?: HrvMetricType | string | null;
  weightKg?: number | null;
  activeCaloriesKcal?: number | null;
  recordedAt: string;
}

export interface UpsertDailyBiometricFromServerInput {
  id?: string;
  dateKey: string;
  source: string;
  steps?: number | null;
  sleepMinutes?: number | null;
  restingHeartRateBpm?: number | null;
  hrvMs?: number | null;
  hrvType?: string | null;
  weightKg?: number | null;
  activeCaloriesKcal?: number | null;
  updatedAt?: string;
  deletedAt?: string | null;
  deleted_at?: string | null;
}

export interface MeasurementDedupRow {
  id: string;
  weightKg: number;
  recordedAt: string;
  measuredAt: string | null;
  source: string;
  externalId: string | null;
}

interface RawDailyBiometricRow {
  id: string;
  date_key: string;
  source: string;
  steps: number | null;
  sleep_minutes: number | null;
  resting_heart_rate_bpm: number | null;
  hrv_ms: number | null;
  hrv_type: string | null;
  weight_kg: number | null;
  active_calories_kcal: number | null;
  updated_at: string;
  deleted_at: string | null;
}

interface RawSampleRow {
  id: string;
  date_key: string;
  source: string;
  external_id: string;
  source_app: string | null;
  steps: number | null;
  sleep_minutes: number | null;
  resting_heart_rate_bpm: number | null;
  hrv_ms: number | null;
  hrv_type: string | null;
  weight_kg: number | null;
  active_calories_kcal: number | null;
  recorded_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface RawHealthSyncStateRow {
  provider: string;
  enabled: number;
  change_token: string | null;
  read_permissions_json: string | null;
  write_permissions_json: string | null;
  last_sync_at: string | null;
  last_status: string | null;
  last_error: string | null;
  updated_at: string;
}

function mapDailyRow(row: RawDailyBiometricRow): LocalDailyBiometricRecord {
  return {
    id: row.id,
    dateKey: row.date_key,
    source: row.source,
    steps: row.steps,
    sleepMinutes: row.sleep_minutes,
    restingHeartRateBpm: row.resting_heart_rate_bpm,
    hrvMs: row.hrv_ms,
    hrvType: row.hrv_type,
    weightKg: row.weight_kg,
    activeCaloriesKcal: row.active_calories_kcal,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapSampleRow(row: RawSampleRow): LocalBiometricSampleRecord {
  return {
    id: row.id,
    dateKey: row.date_key,
    source: row.source,
    externalId: row.external_id,
    sourceApp: row.source_app,
    steps: row.steps,
    sleepMinutes: row.sleep_minutes,
    restingHeartRateBpm: row.resting_heart_rate_bpm,
    hrvMs: row.hrv_ms,
    hrvType: row.hrv_type,
    weightKg: row.weight_kg,
    activeCaloriesKcal: row.active_calories_kcal,
    recordedAt: row.recorded_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function upsertBiometricSample(
  input: UpsertBiometricSampleInput,
  db: SQLiteExecutor = getDatabase(),
): LocalBiometricSampleRecord {
  const now = new Date().toISOString();
  const id = generateUuid();

  db.runSync(
    `INSERT INTO local_biometric_samples (
      id, date_key, source, external_id, source_app,
      steps, sleep_minutes, resting_heart_rate_bpm,
      hrv_ms, hrv_type, weight_kg, active_calories_kcal,
      recorded_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(source, external_id) DO UPDATE SET
      date_key = excluded.date_key,
      source_app = COALESCE(excluded.source_app, local_biometric_samples.source_app),
      steps = excluded.steps,
      sleep_minutes = excluded.sleep_minutes,
      resting_heart_rate_bpm = excluded.resting_heart_rate_bpm,
      hrv_ms = excluded.hrv_ms,
      hrv_type = excluded.hrv_type,
      weight_kg = excluded.weight_kg,
      active_calories_kcal = excluded.active_calories_kcal,
      recorded_at = excluded.recorded_at,
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      id,
      input.dateKey,
      input.source,
      input.externalId,
      input.sourceApp ?? null,
      input.steps ?? null,
      input.sleepMinutes ?? null,
      input.restingHeartRateBpm ?? null,
      input.hrvMs ?? null,
      input.hrvType ?? null,
      input.weightKg ?? null,
      input.activeCaloriesKcal ?? null,
      input.recordedAt,
      now,
    ],
  );

  const saved = db.getFirstSync<RawSampleRow>(
    `SELECT * FROM local_biometric_samples WHERE source = ? AND external_id = ? LIMIT 1`,
    [input.source, input.externalId],
  );
  if (!saved) {
    throw new Error('Impossibile leggere il campione biometrico appena salvato.');
  }
  return mapSampleRow(saved);
}

export function softDeleteBiometricSampleByExternalId(
  source: string,
  externalId: string,
  db: SQLiteExecutor = getDatabase(),
): string | null {
  const existing = db.getFirstSync<{ id: string; date_key: string }>(
    `SELECT id, date_key FROM local_biometric_samples
     WHERE source = ? AND external_id = ? AND deleted_at IS NULL
     LIMIT 1`,
    [source, externalId],
  );
  if (!existing) return null;

  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_biometric_samples SET deleted_at = ?, updated_at = ? WHERE id = ?`,
    [now, now, existing.id],
  );

  // Also soft-delete any linked wearable weight measurement created from this externalId
  db.runSync(
    `UPDATE local_measurements
     SET deleted_at = ?, updated_at = ?
     WHERE source = ? AND external_id = ? AND deleted_at IS NULL`,
    [now, now, source, externalId],
  );

  return existing.date_key;
}

export function recomputeDailyBiometricForDateAndSource(
  dateKey: string,
  source: string,
  db: SQLiteExecutor = getDatabase(),
): LocalDailyBiometricRecord | null {
  const samples = db.getAllSync<RawSampleRow>(
    `SELECT * FROM local_biometric_samples
     WHERE date_key = ? AND source = ? AND deleted_at IS NULL
     ORDER BY recorded_at ASC, updated_at ASC`,
    [dateKey, source],
  );

  const now = new Date().toISOString();
  if (samples.length === 0) {
    db.runSync(
      `UPDATE local_daily_biometrics
       SET deleted_at = ?, updated_at = ?
       WHERE date_key = ? AND source = ? AND deleted_at IS NULL`,
      [now, now, dateKey, source],
    );
    return null;
  }

  let steps: number | null = null;
  let sleepMinutes: number | null = null;
  let restingHeartRateBpm: number | null = null;
  let hrvMs: number | null = null;
  let hrvType: string | null = null;
  let weightKg: number | null = null;
  let activeCaloriesKcal: number | null = null;

  for (const s of samples) {
    // Steps and activeCalories arrive as native daily aggregates -> keep latest non-null
    if (s.steps !== null) steps = Math.max(steps ?? 0, s.steps);
    if (s.active_calories_kcal !== null) {
      activeCaloriesKcal = Math.max(activeCaloriesKcal ?? 0, s.active_calories_kcal);
    }
    if (s.sleep_minutes !== null) {
      sleepMinutes = (sleepMinutes ?? 0) + s.sleep_minutes;
    }
    if (s.resting_heart_rate_bpm !== null) {
      restingHeartRateBpm = s.resting_heart_rate_bpm;
    }
    if (s.hrv_ms !== null) {
      hrvMs = s.hrv_ms;
      hrvType = s.hrv_type;
    }
    if (s.weight_kg !== null) {
      weightKg = s.weight_kg;
    }
  }

  const id = generateUuid();
  db.runSync(
    `INSERT INTO local_daily_biometrics (
      id, date_key, source,
      steps, sleep_minutes, resting_heart_rate_bpm,
      hrv_ms, hrv_type, weight_kg, active_calories_kcal,
      updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(date_key, source) DO UPDATE SET
      steps = excluded.steps,
      sleep_minutes = excluded.sleep_minutes,
      resting_heart_rate_bpm = excluded.resting_heart_rate_bpm,
      hrv_ms = excluded.hrv_ms,
      hrv_type = excluded.hrv_type,
      weight_kg = excluded.weight_kg,
      active_calories_kcal = excluded.active_calories_kcal,
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      id,
      dateKey,
      source,
      steps,
      sleepMinutes,
      restingHeartRateBpm,
      hrvMs,
      hrvType,
      weightKg,
      activeCaloriesKcal,
      now,
    ],
  );

  const saved = db.getFirstSync<RawDailyBiometricRow>(
    `SELECT * FROM local_daily_biometrics WHERE date_key = ? AND source = ? LIMIT 1`,
    [dateKey, source],
  );
  return saved ? mapDailyRow(saved) : null;
}

export function upsertDailyBiometricFromServer(
  record: UpsertDailyBiometricFromServerInput,
  db: SQLiteExecutor = getDatabase(),
): LocalDailyBiometricRecord {
  const now = record.updatedAt ?? new Date().toISOString();
  const deletedAt = record.deletedAt ?? record.deleted_at ?? null;
  const id = record.id || generateUuid();

  db.runSync(
    `INSERT INTO local_daily_biometrics (
      id, date_key, source,
      steps, sleep_minutes, resting_heart_rate_bpm,
      hrv_ms, hrv_type, weight_kg, active_calories_kcal,
      updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(date_key, source) DO UPDATE SET
      steps = excluded.steps,
      sleep_minutes = excluded.sleep_minutes,
      resting_heart_rate_bpm = excluded.resting_heart_rate_bpm,
      hrv_ms = excluded.hrv_ms,
      hrv_type = excluded.hrv_type,
      weight_kg = excluded.weight_kg,
      active_calories_kcal = excluded.active_calories_kcal,
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at`,
    [
      id,
      record.dateKey,
      record.source,
      record.steps ?? null,
      record.sleepMinutes ?? null,
      record.restingHeartRateBpm ?? null,
      record.hrvMs ?? null,
      record.hrvType ?? null,
      record.weightKg ?? null,
      record.activeCaloriesKcal ?? null,
      now,
      deletedAt,
    ],
  );

  const saved = db.getFirstSync<RawDailyBiometricRow>(
    `SELECT * FROM local_daily_biometrics WHERE date_key = ? AND source = ? LIMIT 1`,
    [record.dateKey, record.source],
  );
  if (!saved) {
    throw new Error('Impossibile leggere il record biometrico giornaliero salvato.');
  }
  return mapDailyRow(saved);
}

export function listDailyBiometrics(
  fromDateKey?: string,
  toDateKey?: string,
  db: SQLiteExecutor = getDatabase(),
): LocalDailyBiometricRecord[] {
  const rows =
    fromDateKey && toDateKey
      ? db.getAllSync<RawDailyBiometricRow>(
          `SELECT * FROM local_daily_biometrics
           WHERE deleted_at IS NULL AND date_key >= ? AND date_key <= ?
           ORDER BY date_key DESC, updated_at DESC`,
          [fromDateKey, toDateKey],
        )
      : db.getAllSync<RawDailyBiometricRow>(
          `SELECT * FROM local_daily_biometrics
           WHERE deleted_at IS NULL
           ORDER BY date_key DESC, updated_at DESC
           LIMIT 90`,
        );
  return rows.map(mapDailyRow);
}

export function getDailyBiometricsCard(
  dateKey: string = new Date().toISOString().slice(0, 10),
  db: SQLiteExecutor = getDatabase(),
): DailyBiometricCardSnapshot & { activeCaloriesDisclaimer: string } {
  const rows = db.getAllSync<RawDailyBiometricRow>(
    `SELECT * FROM local_daily_biometrics
     WHERE deleted_at IS NULL AND date_key = ?
     ORDER BY updated_at DESC`,
    [dateKey],
  );

  const snapshot = aggregateDailyBiometricCard(
    dateKey,
    rows.map((row) => ({
      dateKey: row.date_key,
      steps: row.steps,
      sleepMinutes: row.sleep_minutes,
      restingHeartRateBpm: row.resting_heart_rate_bpm,
      hrvMs: row.hrv_ms,
      hrvType: row.hrv_type,
      weightKg: row.weight_kg,
      activeCaloriesKcal: row.active_calories_kcal,
      sources: [row.source],
      updatedAt: row.updated_at,
    })),
  );

  return {
    ...snapshot,
    activeCaloriesDisclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
  };
}

export function getLatestAvailableBiometricsCard(
  db: SQLiteExecutor = getDatabase(),
): DailyBiometricCardSnapshot & { activeCaloriesDisclaimer: string } {
  const todayKey = new Date().toISOString().slice(0, 10);
  const today = getDailyBiometricsCard(todayKey, db);
  if (today.sources.length > 0) return today;

  const latestRow = db.getFirstSync<{ date_key: string }>(
    `SELECT date_key FROM local_daily_biometrics
     WHERE deleted_at IS NULL
     ORDER BY date_key DESC
     LIMIT 1`,
  );
  if (!latestRow) return today;
  return getDailyBiometricsCard(latestRow.date_key, db);
}

export function getHealthSyncState(
  provider: string,
  db: SQLiteExecutor = getDatabase(),
): LocalHealthSyncStateRecord | null {
  const row = db.getFirstSync<RawHealthSyncStateRow>(
    `SELECT * FROM local_health_sync_state WHERE provider = ? LIMIT 1`,
    [provider],
  );
  if (!row) return null;
  return {
    provider: row.provider,
    enabled: Boolean(row.enabled),
    changeToken: row.change_token,
    readPermissionsJson: row.read_permissions_json,
    writePermissionsJson: row.write_permissions_json,
    lastSyncAt: row.last_sync_at,
    lastStatus: row.last_status,
    lastError: row.last_error,
    updatedAt: row.updated_at,
  };
}

export function saveHealthSyncState(
  input: {
    provider: string;
    enabled?: boolean;
    changeToken?: string | null;
    readPermissionsJson?: string | null;
    writePermissionsJson?: string | null;
    lastSyncAt?: string | null;
    lastStatus?: string | null;
    lastError?: string | null;
  },
  db: SQLiteExecutor = getDatabase(),
): LocalHealthSyncStateRecord {
  const existing = getHealthSyncState(input.provider, db);
  const now = new Date().toISOString();

  const enabled = input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing?.enabled ? 1 : 0;
  const changeToken =
    input.changeToken !== undefined ? input.changeToken : (existing?.changeToken ?? null);
  const readPermissionsJson =
    input.readPermissionsJson !== undefined
      ? input.readPermissionsJson
      : (existing?.readPermissionsJson ?? null);
  const writePermissionsJson =
    input.writePermissionsJson !== undefined
      ? input.writePermissionsJson
      : (existing?.writePermissionsJson ?? null);
  const lastSyncAt =
    input.lastSyncAt !== undefined ? input.lastSyncAt : (existing?.lastSyncAt ?? null);
  const lastStatus =
    input.lastStatus !== undefined ? input.lastStatus : (existing?.lastStatus ?? null);
  const lastError = input.lastError !== undefined ? input.lastError : (existing?.lastError ?? null);

  db.runSync(
    `INSERT INTO local_health_sync_state (
      provider, enabled, change_token, read_permissions_json, write_permissions_json,
      last_sync_at, last_status, last_error, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider) DO UPDATE SET
      enabled = excluded.enabled,
      change_token = excluded.change_token,
      read_permissions_json = excluded.read_permissions_json,
      write_permissions_json = excluded.write_permissions_json,
      last_sync_at = excluded.last_sync_at,
      last_status = excluded.last_status,
      last_error = excluded.last_error,
      updated_at = excluded.updated_at`,
    [
      input.provider,
      enabled,
      changeToken,
      readPermissionsJson,
      writePermissionsJson,
      lastSyncAt,
      lastStatus,
      lastError,
      now,
    ],
  );

  const saved = getHealthSyncState(input.provider, db);
  if (!saved) {
    throw new Error('Impossibile leggere lo stato sync wearable salvato.');
  }
  return saved;
}

export function listMeasurementsForDedup(
  dateKey: string,
  db: SQLiteExecutor = getDatabase(),
): MeasurementDedupRow[] {
  const rows = db.getAllSync<{
    id: string;
    weight_kg: number;
    recorded_at: string;
    measured_at: string | null;
    source: string | null;
    external_id: string | null;
  }>(
    `SELECT id, weight_kg, recorded_at, measured_at, source, external_id
     FROM local_measurements
     WHERE deleted_at IS NULL
       AND (recorded_at LIKE ? OR measured_at LIKE ?)`,
    [`${dateKey}%`, `${dateKey}%`],
  );

  return rows.map((r) => ({
    id: r.id,
    weightKg: r.weight_kg,
    recordedAt: r.recorded_at,
    measuredAt: r.measured_at,
    source: r.source ?? 'MANUAL',
    externalId: r.external_id,
  }));
}

export function insertWearableWeightMeasurement(
  input: {
    weightKg: number;
    recordedAtIso: string;
    dateKey: string;
    source: string;
    externalId: string;
    sourceApp?: string | null;
  },
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  const id = generateUuid();
  db.runSync(
    `INSERT INTO local_measurements (
      id, client_side_id, weight_kg, recorded_at, source, external_id, source_app, measured_at,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'LOCAL_ONLY', ?, ?, ?, NULL)
    ON CONFLICT(client_side_id) DO NOTHING`,
    [
      id,
      `${input.source}:${input.externalId}`,
      input.weightKg,
      input.dateKey,
      input.source,
      input.externalId,
      input.sourceApp ?? null,
      input.recordedAtIso,
      now,
      now,
      now,
    ],
  );
}
