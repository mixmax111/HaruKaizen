import {
  DEFAULT_EXPERIENCE_MODE,
  ExperienceMode,
  isExperienceMode,
  normalizeExperienceMode,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';

export interface LocalSettingsRecord {
  id: string;
  userId: string | null;
  experienceMode: ExperienceMode;
  preferredLlmProvider: string | null;
  preferredLlmModel: string | null;
  customLlmBaseUrl: string | null;
  timezone: string;
  locale: string;
  fcmPushToken: string | null;
  targetWeightKg: number | null;
  coachTone: string;
  isDarkMode: boolean;
  targetMode: string;
  targetCalories: number | null;
  targetProteinG: number | null;
  targetCarbsG: number | null;
  targetFatG: number | null;
  targetFiberG: number | null;
  goalType: string;
  deficitPct: number;
  surplusPct: number;
  proteinPerKg: number;
  fatPct: number;
  calorieBalanceMode: string;
  burnedCalorieRecoveryPct: number;
  isPregnant: boolean;
  isLactating: boolean;
  aiDailyRequestLimit: number;
  hasApiKey: boolean;
  syncStatus: string;
  clientUpdatedAt: string | null;
  updatedAt: string;
}

interface RawSettingsRow {
  id: string;
  user_id: string | null;
  experience_mode: string;
  preferred_llm_provider: string | null;
  preferred_llm_model: string | null;
  custom_llm_base_url: string | null;
  timezone: string;
  locale: string;
  fcm_push_token: string | null;
  target_weight_kg: number | null;
  coach_tone: string;
  is_dark_mode: number;
  target_mode: string;
  target_calories: number | null;
  target_protein_g: number | null;
  target_carbs_g: number | null;
  target_fat_g: number | null;
  target_fiber_g: number | null;
  goal_type: string;
  deficit_pct: number;
  surplus_pct: number;
  protein_per_kg: number;
  fat_pct: number;
  calorie_balance_mode: string;
  burned_calorie_recovery_pct: number;
  is_pregnant: number;
  is_lactating: number;
  ai_daily_request_limit: number;
  has_api_key: number;
  sync_status: string;
  client_updated_at: string | null;
  updated_at: string;
}

function mapRow(row: RawSettingsRow): LocalSettingsRecord {
  return {
    id: row.id,
    userId: row.user_id,
    experienceMode: normalizeExperienceMode(row.experience_mode),
    preferredLlmProvider: row.preferred_llm_provider,
    preferredLlmModel: row.preferred_llm_model,
    customLlmBaseUrl: row.custom_llm_base_url,
    timezone: row.timezone,
    locale: row.locale,
    fcmPushToken: row.fcm_push_token,
    targetWeightKg: row.target_weight_kg,
    coachTone: row.coach_tone,
    isDarkMode: Boolean(row.is_dark_mode),
    targetMode: row.target_mode,
    targetCalories: row.target_calories,
    targetProteinG: row.target_protein_g,
    targetCarbsG: row.target_carbs_g,
    targetFatG: row.target_fat_g,
    targetFiberG: row.target_fiber_g,
    goalType: row.goal_type,
    deficitPct: row.deficit_pct,
    surplusPct: row.surplus_pct,
    proteinPerKg: row.protein_per_kg,
    fatPct: row.fat_pct,
    calorieBalanceMode: row.calorie_balance_mode,
    burnedCalorieRecoveryPct: row.burned_calorie_recovery_pct,
    isPregnant: Boolean(row.is_pregnant),
    isLactating: Boolean(row.is_lactating),
    aiDailyRequestLimit: row.ai_daily_request_limit,
    hasApiKey: Boolean(row.has_api_key),
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    updatedAt: row.updated_at,
  };
}

function getActiveRow(db: SQLiteExecutor): RawSettingsRow | null {
  return db.getFirstSync<RawSettingsRow>(
    `SELECT * FROM local_settings
     ORDER BY CASE WHEN id = 'local-default' THEN 0 ELSE 1 END, updated_at DESC
     LIMIT 1`,
  );
}

export function ensureDefaultSettingsRow(db: SQLiteExecutor = getDatabase()): RawSettingsRow {
  const existing = getActiveRow(db);
  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  db.runSync(
    `INSERT OR IGNORE INTO local_settings (
      id, experience_mode, is_dark_mode, timezone, locale, coach_tone,
      target_mode, goal_type, deficit_pct, surplus_pct, protein_per_kg,
      fat_pct, calorie_balance_mode, burned_calorie_recovery_pct,
      is_pregnant, is_lactating, ai_daily_request_limit, has_api_key,
      sync_status, updated_at
    ) VALUES (
      'local-default', 'SIMPLE', 0, 'Europe/Rome', 'it-IT', 'KAIZEN',
      'AUTO', 'MAINTENANCE', 15.0, 10.0, 2.0,
      25.0, 'SIMPLE', 50.0,
      0, 0, 20, 0,
      'LOCAL_ONLY', ?
    )`,
    [now],
  );

  const created = getActiveRow(db);
  if (!created) {
    throw new Error('Impossibile inizializzare local_settings');
  }
  return created;
}

export function getSettings(db: SQLiteExecutor = getDatabase()): LocalSettingsRecord {
  const row = getActiveRow(db);
  if (!row) {
    return mapRow(ensureDefaultSettingsRow(db));
  }
  return mapRow(row);
}

export function getExperienceMode(db: SQLiteExecutor = getDatabase()): ExperienceMode {
  const row = getActiveRow(db);
  return row ? normalizeExperienceMode(row.experience_mode) : DEFAULT_EXPERIENCE_MODE;
}

export function setExperienceMode(
  mode: ExperienceMode,
  options?: { clientUpdatedAt?: string; markSynced?: boolean },
  db: SQLiteExecutor = getDatabase(),
): LocalSettingsRecord {
  const normalized = normalizeExperienceMode(mode);
  const existing = ensureDefaultSettingsRow(db);
  const now = new Date().toISOString();
  const clientUpdatedAt = options?.clientUpdatedAt ?? now;
  const syncStatus = options?.markSynced ? 'SYNCED' : 'PENDING';

  db.runSync(
    `UPDATE local_settings
     SET experience_mode = ?,
         client_updated_at = ?,
         sync_status = ?,
         updated_at = ?
     WHERE id = ?`,
    [normalized, clientUpdatedAt, syncStatus, now, existing.id],
  );

  return getSettings(db);
}

export function markSettingsSynced(
  clientUpdatedAt?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const existing = getActiveRow(db);
  if (!existing) return;
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_settings
     SET sync_status = 'SYNCED',
         client_updated_at = COALESCE(?, client_updated_at),
         updated_at = ?
     WHERE id = ?`,
    [clientUpdatedAt ?? null, now, existing.id],
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeValidTimestamp(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = new Date(trimmed).getTime();
  return Number.isFinite(ms) ? trimmed : null;
}

export function upsertSettingsFromServer(
  settings: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalSettingsRecord {
  const existing = ensureDefaultSettingsRow(db);
  const incomingClientUpdatedAt = normalizeValidTimestamp(settings.clientUpdatedAt);

  // Respect LWW if a pending local modification exists:
  // - Never overwrite un-synced local PENDING settings with a null/empty/invalid server timestamp
  // - When both timestamps are valid, preserve local PENDING if strictly newer
  if (existing.sync_status === 'PENDING') {
    if (!incomingClientUpdatedAt) {
      return mapRow(existing);
    }
    const existingMs = existing.client_updated_at
      ? new Date(existing.client_updated_at).getTime()
      : NaN;
    const incomingMs = new Date(incomingClientUpdatedAt).getTime();
    if (Number.isFinite(existingMs) && existingMs > incomingMs) {
      return mapRow(existing);
    }
  }

  const now = new Date().toISOString();
  const nextMode = isExperienceMode(settings.experienceMode)
    ? settings.experienceMode
    : normalizeExperienceMode(existing.experience_mode);

  db.runSync(
    `UPDATE local_settings
     SET user_id = COALESCE(?, user_id),
         experience_mode = ?,
         preferred_llm_provider = COALESCE(?, preferred_llm_provider),
         preferred_llm_model = COALESCE(?, preferred_llm_model),
         custom_llm_base_url = CASE WHEN ? THEN ? ELSE custom_llm_base_url END,
         timezone = COALESCE(?, timezone),
         locale = COALESCE(?, locale),
         target_weight_kg = CASE WHEN ? THEN ? ELSE target_weight_kg END,
         coach_tone = COALESCE(?, coach_tone),
         is_dark_mode = CASE WHEN ? THEN ? ELSE is_dark_mode END,
         target_mode = COALESCE(?, target_mode),
         target_calories = CASE WHEN ? THEN ? ELSE target_calories END,
         target_protein_g = CASE WHEN ? THEN ? ELSE target_protein_g END,
         target_carbs_g = CASE WHEN ? THEN ? ELSE target_carbs_g END,
         target_fat_g = CASE WHEN ? THEN ? ELSE target_fat_g END,
         target_fiber_g = CASE WHEN ? THEN ? ELSE target_fiber_g END,
         goal_type = COALESCE(?, goal_type),
         deficit_pct = COALESCE(?, deficit_pct),
         surplus_pct = COALESCE(?, surplus_pct),
         protein_per_kg = COALESCE(?, protein_per_kg),
         fat_pct = COALESCE(?, fat_pct),
         calorie_balance_mode = COALESCE(?, calorie_balance_mode),
         burned_calorie_recovery_pct = COALESCE(?, burned_calorie_recovery_pct),
         is_pregnant = CASE WHEN ? THEN ? ELSE is_pregnant END,
         is_lactating = CASE WHEN ? THEN ? ELSE is_lactating END,
         ai_daily_request_limit = COALESCE(?, ai_daily_request_limit),
         has_api_key = CASE WHEN ? THEN ? ELSE has_api_key END,
         sync_status = 'SYNCED',
         client_updated_at = COALESCE(?, client_updated_at),
         updated_at = ?
     WHERE id = ?`,
    [
      typeof settings.userId === 'string' ? settings.userId : null,
      nextMode,
      typeof settings.preferredLlmProvider === 'string' ? settings.preferredLlmProvider : null,
      typeof settings.preferredLlmModel === 'string' ? settings.preferredLlmModel : null,
      settings.customLlmBaseUrl !== undefined ? 1 : 0,
      settings.customLlmBaseUrl ?? null,
      typeof settings.timezone === 'string' ? settings.timezone : null,
      typeof settings.locale === 'string' ? settings.locale : null,
      settings.targetWeightKg !== undefined ? 1 : 0,
      isFiniteNumber(settings.targetWeightKg) ? settings.targetWeightKg : null,
      typeof settings.coachTone === 'string' ? settings.coachTone : null,
      typeof settings.isDarkMode === 'boolean' ? 1 : 0,
      settings.isDarkMode ? 1 : 0,
      typeof settings.targetMode === 'string' ? settings.targetMode : null,
      settings.targetCalories !== undefined ? 1 : 0,
      isFiniteNumber(settings.targetCalories) ? Math.round(settings.targetCalories) : null,
      settings.targetProteinG !== undefined ? 1 : 0,
      isFiniteNumber(settings.targetProteinG) ? settings.targetProteinG : null,
      settings.targetCarbsG !== undefined ? 1 : 0,
      isFiniteNumber(settings.targetCarbsG) ? settings.targetCarbsG : null,
      settings.targetFatG !== undefined ? 1 : 0,
      isFiniteNumber(settings.targetFatG) ? settings.targetFatG : null,
      settings.targetFiberG !== undefined ? 1 : 0,
      isFiniteNumber(settings.targetFiberG) ? settings.targetFiberG : null,
      typeof settings.goalType === 'string' ? settings.goalType : null,
      isFiniteNumber(settings.deficitPct) ? settings.deficitPct : null,
      isFiniteNumber(settings.surplusPct) ? settings.surplusPct : null,
      isFiniteNumber(settings.proteinPerKg) ? settings.proteinPerKg : null,
      isFiniteNumber(settings.fatPct) ? settings.fatPct : null,
      typeof settings.calorieBalanceMode === 'string' ? settings.calorieBalanceMode : null,
      isFiniteNumber(settings.burnedCalorieRecoveryPct) ? settings.burnedCalorieRecoveryPct : null,
      typeof settings.isPregnant === 'boolean' ? 1 : 0,
      settings.isPregnant ? 1 : 0,
      typeof settings.isLactating === 'boolean' ? 1 : 0,
      settings.isLactating ? 1 : 0,
      isFiniteNumber(settings.aiDailyRequestLimit) ? Math.trunc(settings.aiDailyRequestLimit) : null,
      typeof settings.hasApiKey === 'boolean' ? 1 : 0,
      settings.hasApiKey ? 1 : 0,
      incomingClientUpdatedAt,
      now,
      existing.id,
    ],
  );

  return getSettings(db);
}
