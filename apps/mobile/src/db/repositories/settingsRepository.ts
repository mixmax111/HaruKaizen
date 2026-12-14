import {
  DEFAULT_EXPERIENCE_MODE,
  DEFAULT_GYM_PLATE_PREFERENCES,
  DEFAULT_TARGET_MODE_SETTINGS,
  ExperienceMode,
  HYDRATION_LIMITS,
  isExperienceMode,
  normalizeExperienceMode,
  normalizeGymPlatePreferences,
  normalizeTargetModeSettings,
  type GymPlatePreferences,
  type TargetModeSettings,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';

export type AppMode = 'UNBOARDED' | 'STANDALONE' | 'CLOUD_PAIRED';

export function isAppMode(value: unknown): value is AppMode {
  return value === 'UNBOARDED' || value === 'STANDALONE' || value === 'CLOUD_PAIRED';
}

export function normalizeAppMode(value: unknown): AppMode {
  return isAppMode(value) ? value : 'UNBOARDED';
}

export function normalizeDailyWaterTargetMl(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (typeof value === 'boolean' || Array.isArray(value)) {
    return null;
  }
  const numeric = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  return Math.min(
    HYDRATION_LIMITS.MAX_TARGET_ML,
    Math.max(HYDRATION_LIMITS.MIN_TARGET_ML, Math.round(numeric)),
  );
}

export function parseTargetModeSettings(raw: unknown): TargetModeSettings {
  if (raw === null || raw === undefined) {
    return normalizeTargetModeSettings(DEFAULT_TARGET_MODE_SETTINGS);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return normalizeTargetModeSettings(DEFAULT_TARGET_MODE_SETTINGS);
    }
    try {
      return normalizeTargetModeSettings(JSON.parse(trimmed));
    } catch {
      return normalizeTargetModeSettings(DEFAULT_TARGET_MODE_SETTINGS);
    }
  }
  return normalizeTargetModeSettings(raw);
}

export function parseGymPlatePreferences(raw: unknown): GymPlatePreferences | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null;
      }
      return normalizeGymPlatePreferences(parsed);
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return normalizeGymPlatePreferences(raw);
  }
  return null;
}

export interface LocalSettingsRecord {
  id: string;
  userId: string | null;
  appMode: AppMode;
  pairedUserId: string | null;
  pairedEmail: string | null;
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
  dailyWaterTargetMl: number | null;
  gymPlatePreferences: GymPlatePreferences | null;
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
  targetModeSettings: TargetModeSettings;
  syncStatus: string;
  clientUpdatedAt: string | null;
  updatedAt: string;
}

interface RawSettingsRow {
  id: string;
  user_id: string | null;
  app_mode?: string | null;
  paired_user_id?: string | null;
  paired_email?: string | null;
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
  daily_water_target_ml?: number | null;
  gym_plate_preferences_json?: string | null;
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
  target_mode_settings_json?: string | null;
  sync_status: string;
  client_updated_at: string | null;
  updated_at: string;
}

function mapRow(row: RawSettingsRow): LocalSettingsRecord {
  return {
    id: row.id,
    userId: row.user_id,
    appMode: normalizeAppMode(row.app_mode),
    pairedUserId: row.paired_user_id ?? null,
    pairedEmail: row.paired_email ?? null,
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
    dailyWaterTargetMl: normalizeDailyWaterTargetMl(row.daily_water_target_ml),
    gymPlatePreferences: parseGymPlatePreferences(row.gym_plate_preferences_json),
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
    targetModeSettings: parseTargetModeSettings(row.target_mode_settings_json),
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

export function ensureLocalSettings(db: SQLiteExecutor = getDatabase()): LocalSettingsRecord {
  return mapRow(ensureDefaultSettingsRow(db));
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

export function getAppMode(db: SQLiteExecutor = getDatabase()): AppMode {
  const row = getActiveRow(db);
  return row ? normalizeAppMode(row.app_mode) : 'UNBOARDED';
}

export function setAppMode(
  mode: AppMode,
  pairingMeta?: {
    pairedUserId?: string | null;
    pairedEmail?: string | null;
  },
  db: SQLiteExecutor = getDatabase(),
): LocalSettingsRecord {
  const existing = ensureDefaultSettingsRow(db);
  const now = new Date().toISOString();
  const normalized = normalizeAppMode(mode);
  const hasPairedUserId = pairingMeta && pairingMeta.pairedUserId !== undefined;
  const hasPairedEmail = pairingMeta && pairingMeta.pairedEmail !== undefined;

  db.runSync(
    `UPDATE local_settings
     SET app_mode = ?,
         paired_user_id = CASE WHEN ? THEN ? ELSE paired_user_id END,
         paired_email = CASE WHEN ? THEN ? ELSE paired_email END,
         user_id = CASE WHEN ? AND ? IS NOT NULL THEN ? ELSE user_id END,
         updated_at = ?
     WHERE id = ?`,
    [
      normalized,
      hasPairedUserId ? 1 : 0,
      pairingMeta?.pairedUserId ?? null,
      hasPairedEmail ? 1 : 0,
      pairingMeta?.pairedEmail ?? null,
      hasPairedUserId ? 1 : 0,
      pairingMeta?.pairedUserId ?? null,
      pairingMeta?.pairedUserId ?? null,
      now,
      existing.id,
    ],
  );

  return getSettings(db);
}

export interface UpdateLocalSettingsInput {
  experienceMode?: ExperienceMode;
  preferredLlmProvider?: string | null;
  preferredLlmModel?: string | null;
  customLlmBaseUrl?: string | null;
  timezone?: string;
  locale?: string;
  targetWeightKg?: number | null;
  coachTone?: string;
  isDarkMode?: boolean;
  targetMode?: 'AUTO' | 'MANUAL' | string;
  targetCalories?: number | null;
  targetProteinG?: number | null;
  targetCarbsG?: number | null;
  targetFatG?: number | null;
  targetFiberG?: number | null;
  dailyWaterTargetMl?: number | null;
  gymPlatePreferences?: Partial<GymPlatePreferences> | GymPlatePreferences | null;
  goalType?: 'CUT' | 'MAINTENANCE' | 'BULK' | string;
  deficitPct?: number;
  surplusPct?: number;
  proteinPerKg?: number;
  fatPct?: number;
  calorieBalanceMode?: 'SIMPLE' | 'ACTIVE' | string;
  burnedCalorieRecoveryPct?: number;
  isPregnant?: boolean;
  isLactating?: boolean;
  hasApiKey?: boolean;
  targetModeSettings?: Partial<TargetModeSettings> | null;
}

export function updateLocalSettings(
  patch: UpdateLocalSettingsInput,
  options?: { clientUpdatedAt?: string; markSynced?: boolean; syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED' },
  db: SQLiteExecutor = getDatabase(),
): LocalSettingsRecord {
  const existing = ensureDefaultSettingsRow(db);
  const now = new Date().toISOString();
  const clientUpdatedAt = options?.clientUpdatedAt ?? now;
  const syncStatus = options?.markSynced ? 'SYNCED' : (options?.syncStatus ?? 'PENDING');
  const nextMode =
    patch.experienceMode !== undefined
      ? normalizeExperienceMode(patch.experienceMode)
      : normalizeExperienceMode(existing.experience_mode);

  const hasTargetModePatch = patch.targetModeSettings !== undefined;
  let nextTargetModeJson: string | null = null;
  if (hasTargetModePatch) {
    if (patch.targetModeSettings === null) {
      nextTargetModeJson = JSON.stringify(normalizeTargetModeSettings(null));
    } else {
      const currentTargetMode = parseTargetModeSettings(existing.target_mode_settings_json);
      const merged = normalizeTargetModeSettings({
        ...currentTargetMode,
        ...patch.targetModeSettings,
      });
      nextTargetModeJson = JSON.stringify(merged);
    }
  }

  const hasGymPlatePatch = patch.gymPlatePreferences !== undefined;
  let nextGymPlateJson: string | null = null;
  if (hasGymPlatePatch) {
    if (patch.gymPlatePreferences === null) {
      nextGymPlateJson = null;
    } else {
      const currentPlatePrefs = parseGymPlatePreferences(existing.gym_plate_preferences_json);
      const merged = normalizeGymPlatePreferences({
        ...(currentPlatePrefs ?? DEFAULT_GYM_PLATE_PREFERENCES),
        ...patch.gymPlatePreferences,
      });
      nextGymPlateJson = JSON.stringify(merged);
    }
  }

  db.runSync(
    `UPDATE local_settings
     SET experience_mode = ?,
         preferred_llm_provider = CASE WHEN ? THEN ? ELSE preferred_llm_provider END,
         preferred_llm_model = CASE WHEN ? THEN ? ELSE preferred_llm_model END,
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
         daily_water_target_ml = CASE WHEN ? THEN ? ELSE daily_water_target_ml END,
         goal_type = COALESCE(?, goal_type),
         deficit_pct = COALESCE(?, deficit_pct),
         surplus_pct = COALESCE(?, surplus_pct),
         protein_per_kg = COALESCE(?, protein_per_kg),
         fat_pct = COALESCE(?, fat_pct),
         calorie_balance_mode = COALESCE(?, calorie_balance_mode),
         burned_calorie_recovery_pct = COALESCE(?, burned_calorie_recovery_pct),
         is_pregnant = CASE WHEN ? THEN ? ELSE is_pregnant END,
         is_lactating = CASE WHEN ? THEN ? ELSE is_lactating END,
         has_api_key = CASE WHEN ? THEN ? ELSE has_api_key END,
         target_mode_settings_json = CASE WHEN ? THEN ? ELSE target_mode_settings_json END,
         gym_plate_preferences_json = CASE WHEN ? THEN ? ELSE gym_plate_preferences_json END,
         sync_status = ?,
         client_updated_at = ?,
         updated_at = ?
     WHERE id = ?`,
    [
      nextMode,
      patch.preferredLlmProvider !== undefined ? 1 : 0,
      patch.preferredLlmProvider ?? null,
      patch.preferredLlmModel !== undefined ? 1 : 0,
      patch.preferredLlmModel ?? null,
      patch.customLlmBaseUrl !== undefined ? 1 : 0,
      patch.customLlmBaseUrl ?? null,
      typeof patch.timezone === 'string' ? patch.timezone : null,
      typeof patch.locale === 'string' ? patch.locale : null,
      patch.targetWeightKg !== undefined ? 1 : 0,
      isFiniteNumber(patch.targetWeightKg) ? patch.targetWeightKg : null,
      typeof patch.coachTone === 'string' ? patch.coachTone : null,
      typeof patch.isDarkMode === 'boolean' ? 1 : 0,
      patch.isDarkMode ? 1 : 0,
      typeof patch.targetMode === 'string' ? patch.targetMode : null,
      patch.targetCalories !== undefined ? 1 : 0,
      isFiniteNumber(patch.targetCalories) ? Math.round(patch.targetCalories) : null,
      patch.targetProteinG !== undefined ? 1 : 0,
      isFiniteNumber(patch.targetProteinG) ? patch.targetProteinG : null,
      patch.targetCarbsG !== undefined ? 1 : 0,
      isFiniteNumber(patch.targetCarbsG) ? patch.targetCarbsG : null,
      patch.targetFatG !== undefined ? 1 : 0,
      isFiniteNumber(patch.targetFatG) ? patch.targetFatG : null,
      patch.targetFiberG !== undefined ? 1 : 0,
      isFiniteNumber(patch.targetFiberG) ? patch.targetFiberG : null,
      patch.dailyWaterTargetMl !== undefined ? 1 : 0,
      normalizeDailyWaterTargetMl(patch.dailyWaterTargetMl),
      typeof patch.goalType === 'string' ? patch.goalType : null,
      isFiniteNumber(patch.deficitPct) ? patch.deficitPct : null,
      isFiniteNumber(patch.surplusPct) ? patch.surplusPct : null,
      isFiniteNumber(patch.proteinPerKg) ? patch.proteinPerKg : null,
      isFiniteNumber(patch.fatPct) ? patch.fatPct : null,
      typeof patch.calorieBalanceMode === 'string' ? patch.calorieBalanceMode : null,
      isFiniteNumber(patch.burnedCalorieRecoveryPct) ? patch.burnedCalorieRecoveryPct : null,
      typeof patch.isPregnant === 'boolean' ? 1 : 0,
      patch.isPregnant ? 1 : 0,
      typeof patch.isLactating === 'boolean' ? 1 : 0,
      patch.isLactating ? 1 : 0,
      typeof patch.hasApiKey === 'boolean' ? 1 : 0,
      patch.hasApiKey ? 1 : 0,
      hasTargetModePatch ? 1 : 0,
      nextTargetModeJson,
      hasGymPlatePatch ? 1 : 0,
      nextGymPlateJson,
      syncStatus,
      clientUpdatedAt,
      now,
      existing.id,
    ],
  );

  return getSettings(db);
}

export function buildSettingsSyncPayload(settings: LocalSettingsRecord): Record<string, any> | null {
  const hasLocalModification =
    settings.syncStatus === 'PENDING' ||
    (settings.syncStatus === 'LOCAL_ONLY' && Boolean(settings.clientUpdatedAt));
  if (!hasLocalModification) {
    return null;
  }

  const payload: Record<string, any> = {
    experienceMode: settings.experienceMode,
    timezone: settings.timezone,
    locale: settings.locale,
    coachTone: settings.coachTone,
    isDarkMode: settings.isDarkMode,
    targetMode: settings.targetMode,
    goalType: settings.goalType,
    deficitPct: settings.deficitPct,
    surplusPct: settings.surplusPct,
    proteinPerKg: settings.proteinPerKg,
    fatPct: settings.fatPct,
    calorieBalanceMode: settings.calorieBalanceMode,
    burnedCalorieRecoveryPct: settings.burnedCalorieRecoveryPct,
    isPregnant: settings.isPregnant,
    isLactating: settings.isLactating,
    targetModeSettings: settings.targetModeSettings,
    dailyWaterTargetMl: settings.dailyWaterTargetMl,
    gymPlatePreferences: settings.gymPlatePreferences,
    clientUpdatedAt: settings.clientUpdatedAt || settings.updatedAt,
  };

  if (settings.preferredLlmProvider) payload.preferredLlmProvider = settings.preferredLlmProvider;
  if (settings.preferredLlmModel !== null) payload.preferredLlmModel = settings.preferredLlmModel;
  if (settings.customLlmBaseUrl !== null) payload.customLlmBaseUrl = settings.customLlmBaseUrl;
  if (settings.targetWeightKg !== null) payload.targetWeightKg = settings.targetWeightKg;
  if (settings.targetCalories !== null) payload.targetCalories = settings.targetCalories;
  if (settings.targetProteinG !== null) payload.targetProteinG = settings.targetProteinG;
  if (settings.targetCarbsG !== null) payload.targetCarbsG = settings.targetCarbsG;
  if (settings.targetFatG !== null) payload.targetFatG = settings.targetFatG;
  if (settings.targetFiberG !== null) payload.targetFiberG = settings.targetFiberG;

  return payload;
}

export const toServerSettingsPayload = buildSettingsSyncPayload;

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

  // Respect LWW if a pending/modified local modification exists:
  // - Never overwrite un-synced local PENDING settings with a null/empty/invalid server timestamp
  // - When both timestamps are valid, preserve local PENDING (or modified LOCAL_ONLY) if strictly newer
  const hasLocalModifiedPending =
    existing.sync_status === 'PENDING' ||
    (existing.sync_status === 'LOCAL_ONLY' && Boolean(existing.client_updated_at));
  if (hasLocalModifiedPending) {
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

  const rawIncomingTargetMode =
    settings.targetModeSettings !== undefined
      ? settings.targetModeSettings
      : settings.target_mode_settings;
  const hasIncomingTargetMode = rawIncomingTargetMode !== undefined;
  const incomingTargetModeJson = hasIncomingTargetMode
    ? JSON.stringify(parseTargetModeSettings(rawIncomingTargetMode))
    : null;

  const rawIncomingWaterTarget =
    settings.dailyWaterTargetMl !== undefined
      ? settings.dailyWaterTargetMl
      : settings.daily_water_target_ml;
  const hasIncomingWaterTarget = rawIncomingWaterTarget !== undefined;
  const incomingWaterTargetMl = hasIncomingWaterTarget
    ? normalizeDailyWaterTargetMl(rawIncomingWaterTarget)
    : null;

  const rawIncomingGymPlatePrefs =
    settings.gymPlatePreferences !== undefined
      ? settings.gymPlatePreferences
      : settings.gym_plate_preferences !== undefined
        ? settings.gym_plate_preferences
        : settings.gym_plate_preferences_json;
  const hasIncomingGymPlatePrefs = rawIncomingGymPlatePrefs !== undefined;
  const parsedIncomingGymPlatePrefs = hasIncomingGymPlatePrefs
    ? parseGymPlatePreferences(rawIncomingGymPlatePrefs)
    : null;
  const incomingGymPlatePrefsJson =
    hasIncomingGymPlatePrefs && parsedIncomingGymPlatePrefs !== null
      ? JSON.stringify(parsedIncomingGymPlatePrefs)
      : null;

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
         daily_water_target_ml = CASE WHEN ? THEN ? ELSE daily_water_target_ml END,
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
         target_mode_settings_json = CASE WHEN ? THEN ? ELSE target_mode_settings_json END,
         gym_plate_preferences_json = CASE WHEN ? THEN ? ELSE gym_plate_preferences_json END,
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
      hasIncomingWaterTarget ? 1 : 0,
      incomingWaterTargetMl,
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
      hasIncomingTargetMode ? 1 : 0,
      incomingTargetModeJson,
      hasIncomingGymPlatePrefs ? 1 : 0,
      incomingGymPlatePrefsJson,
      incomingClientUpdatedAt,
      now,
      existing.id,
    ],
  );

  return getSettings(db);
}
