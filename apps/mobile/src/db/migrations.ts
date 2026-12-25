import { SEED_EXERCISE_MUSCLE_MAP } from '@harukaizen/shared';
import type { SQLiteExecutor } from './client';

export const CURRENT_DB_VERSION = 7;

export const CORE_TABLE_NAMES = [
  'local_profile',
  'local_settings',
  'local_meal_slots',
  'local_food_items',
  'local_recipes',
  'local_recipe_ingredients',
  'local_nutrition_logs',
  'local_hydration_logs',
  'local_measurements',
  'local_exercises',
  'local_workout_plans',
  'local_workout_days',
  'local_workout_day_exercises',
  'local_workout_logs',
  'local_workout_log_exercises',
  'local_workout_log_sets',
  'local_muscle_volume_thresholds',
  'local_daily_biometrics',
  'local_biometric_samples',
  'local_health_sync_state',
  'local_progress_media',
  'local_favorite_foods',
  'local_adaptive_check_ins',
  'outbox_mutations',
  'sync_state',
] as const;

const V1_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS local_profile (
  id TEXT PRIMARY KEY,
  server_user_id TEXT UNIQUE,
  email TEXT,
  role TEXT NOT NULL DEFAULT 'USER',
  diet_tracking_mode INTEGER NOT NULL DEFAULT 0,
  lifestyle_multiplier REAL NOT NULL DEFAULT 1.2,
  height_cm REAL,
  birth_date TEXT,
  sex TEXT,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS local_settings (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE,
  experience_mode TEXT NOT NULL DEFAULT 'SIMPLE' CHECK (experience_mode IN ('SIMPLE', 'ADVANCED')),
  preferred_llm_provider TEXT DEFAULT 'gemini',
  preferred_llm_model TEXT DEFAULT 'gemini-2.5-flash',
  custom_llm_base_url TEXT,
  timezone TEXT NOT NULL DEFAULT 'Europe/Rome',
  locale TEXT NOT NULL DEFAULT 'it-IT',
  fcm_push_token TEXT,
  target_weight_kg REAL,
  coach_tone TEXT NOT NULL DEFAULT 'KAIZEN',
  is_dark_mode INTEGER NOT NULL DEFAULT 0,
  target_mode TEXT NOT NULL DEFAULT 'AUTO',
  target_calories INTEGER,
  target_protein_g REAL,
  target_carbs_g REAL,
  target_fat_g REAL,
  target_fiber_g REAL,
  goal_type TEXT NOT NULL DEFAULT 'MAINTENANCE',
  deficit_pct REAL NOT NULL DEFAULT 15.0,
  surplus_pct REAL NOT NULL DEFAULT 10.0,
  protein_per_kg REAL NOT NULL DEFAULT 2.0,
  fat_pct REAL NOT NULL DEFAULT 25.0,
  calorie_balance_mode TEXT NOT NULL DEFAULT 'SIMPLE',
  burned_calorie_recovery_pct REAL NOT NULL DEFAULT 50.0,
  is_pregnant INTEGER NOT NULL DEFAULT 0,
  is_lactating INTEGER NOT NULL DEFAULT 0,
  ai_daily_request_limit INTEGER NOT NULL DEFAULT 20,
  has_api_key INTEGER NOT NULL DEFAULT 0,
  gym_plate_preferences_json TEXT,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_meal_slots (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  name TEXT NOT NULL,
  slot_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS local_food_items (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  name TEXT NOT NULL,
  brand TEXT,
  barcode TEXT,
  calories_100g REAL NOT NULL,
  protein_100g REAL NOT NULL,
  carbs_100g REAL NOT NULL,
  fat_100g REAL NOT NULL,
  fiber_100g REAL,
  sodium_100g REAL,
  serving_size_g REAL,
  is_verified INTEGER NOT NULL DEFAULT 0,
  is_user_edited INTEGER NOT NULL DEFAULT 0,
  based_on_id TEXT,
  source TEXT NOT NULL DEFAULT 'LOCAL',
  fetched_at TEXT,
  external_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE VIRTUAL TABLE IF NOT EXISTS food_search_fts USING fts5(
  name,
  brand,
  barcode,
  content='local_food_items',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS local_food_items_ai AFTER INSERT ON local_food_items BEGIN
  INSERT INTO food_search_fts(rowid, name, brand, barcode)
  VALUES (new.rowid, new.name, new.brand, new.barcode);
END;

CREATE TRIGGER IF NOT EXISTS local_food_items_ad AFTER DELETE ON local_food_items BEGIN
  INSERT INTO food_search_fts(food_search_fts, rowid, name, brand, barcode)
  VALUES ('delete', old.rowid, old.name, old.brand, old.barcode);
END;

CREATE TRIGGER IF NOT EXISTS local_food_items_au AFTER UPDATE ON local_food_items BEGIN
  INSERT INTO food_search_fts(food_search_fts, rowid, name, brand, barcode)
  VALUES ('delete', old.rowid, old.name, old.brand, old.barcode);
  INSERT INTO food_search_fts(rowid, name, brand, barcode)
  VALUES (new.rowid, new.name, new.brand, new.barcode);
END;

CREATE TABLE IF NOT EXISTS local_recipes (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  name TEXT NOT NULL,
  default_servings REAL NOT NULL DEFAULT 1,
  finished_weight_g REAL,
  notes TEXT,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS local_recipe_ingredients (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES local_recipes(id) ON DELETE CASCADE,
  food_item_id TEXT REFERENCES local_food_items(id) ON DELETE SET NULL,
  food_item_client_side_id TEXT,
  food_name_snapshot TEXT,
  quantity REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'g',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_nutrition_logs (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  food_item_id TEXT REFERENCES local_food_items(id) ON DELETE SET NULL,
  meal_slot_id TEXT REFERENCES local_meal_slots(id) ON DELETE SET NULL,
  recipe_id TEXT REFERENCES local_recipes(id) ON DELETE SET NULL,
  logged_at TEXT NOT NULL,
  meal_type TEXT NOT NULL,
  entry_type TEXT NOT NULL DEFAULT 'FOOD_ITEM',
  custom_food_name TEXT,
  recipe_name_snapshot TEXT,
  quantity_g REAL NOT NULL,
  calories_consumed REAL NOT NULL,
  protein_consumed REAL,
  carbs_consumed REAL,
  fat_consumed REAL,
  fiber_consumed REAL,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS local_measurements (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  weight_kg REAL NOT NULL,
  body_fat_percentage REAL,
  chest_cm REAL,
  arms_cm REAL,
  waist_cm REAL,
  legs_cm REAL,
  recorded_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS local_exercises (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  equipment TEXT,
  default_met_value REAL NOT NULL,
  primary_muscle_group TEXT,
  secondary_muscle_groups_json TEXT,
  is_unilateral INTEGER NOT NULL DEFAULT 0,
  is_verified INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE VIRTUAL TABLE IF NOT EXISTS exercises_fts USING fts5(
  name,
  category,
  equipment,
  content='local_exercises',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS local_exercises_ai AFTER INSERT ON local_exercises BEGIN
  INSERT INTO exercises_fts(rowid, name, category, equipment)
  VALUES (new.rowid, new.name, new.category, new.equipment);
END;

CREATE TRIGGER IF NOT EXISTS local_exercises_ad AFTER DELETE ON local_exercises BEGIN
  INSERT INTO exercises_fts(exercises_fts, rowid, name, category, equipment)
  VALUES ('delete', old.rowid, old.name, old.category, old.equipment);
END;

CREATE TRIGGER IF NOT EXISTS local_exercises_au AFTER UPDATE ON local_exercises BEGIN
  INSERT INTO exercises_fts(exercises_fts, rowid, name, category, equipment)
  VALUES ('delete', old.rowid, old.name, old.category, old.equipment);
  INSERT INTO exercises_fts(rowid, name, category, equipment)
  VALUES (new.rowid, new.name, new.category, new.equipment);
END;

CREATE TABLE IF NOT EXISTS local_workout_plans (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  name TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'USER',
  is_ai_isolated INTEGER NOT NULL DEFAULT 0,
  ai_reasoning TEXT,
  clinical_warning TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_public INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS local_workout_days (
  id TEXT PRIMARY KEY,
  workout_plan_id TEXT NOT NULL REFERENCES local_workout_plans(id) ON DELETE CASCADE,
  server_id TEXT UNIQUE,
  name TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 1,
  day_order INTEGER
);

CREATE TABLE IF NOT EXISTS local_workout_day_exercises (
  id TEXT PRIMARY KEY,
  workout_day_id TEXT NOT NULL REFERENCES local_workout_days(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES local_exercises(id),
  server_id TEXT UNIQUE,
  order_index INTEGER NOT NULL DEFAULT 1,
  sets INTEGER NOT NULL,
  reps_target TEXT NOT NULL,
  weight_target TEXT,
  weight_target_kg REAL,
  rpe_target INTEGER,
  rest_seconds INTEGER NOT NULL,
  notes TEXT,
  block_id TEXT,
  block_type TEXT NOT NULL DEFAULT 'STRAIGHT',
  block_position INTEGER,
  round_rest_seconds INTEGER,
  intra_block_rest_seconds INTEGER
);

CREATE TABLE IF NOT EXISTS local_workout_logs (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  plan_id TEXT REFERENCES local_workout_plans(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  day_name_snapshot TEXT NOT NULL DEFAULT 'Live Session',
  started_at TEXT,
  finished_at TEXT,
  duration_minutes INTEGER,
  calories_burned REAL,
  manual_calories_burned REAL,
  calorie_model_version INTEGER NOT NULL DEFAULT 1,
  gross_calories_burned REAL,
  notes TEXT,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS local_workout_log_exercises (
  id TEXT PRIMARY KEY,
  workout_log_id TEXT NOT NULL REFERENCES local_workout_logs(id) ON DELETE CASCADE,
  exercise_id TEXT REFERENCES local_exercises(id) ON DELETE SET NULL,
  server_id TEXT UNIQUE,
  order_index INTEGER NOT NULL DEFAULT 1,
  exercise_name_snapshot TEXT NOT NULL,
  notes TEXT,
  is_extra_exercise INTEGER NOT NULL DEFAULT 0,
  is_skipped INTEGER NOT NULL DEFAULT 0,
  block_id TEXT,
  block_type TEXT NOT NULL DEFAULT 'STRAIGHT',
  block_position INTEGER,
  round_rest_seconds INTEGER,
  intra_block_rest_seconds INTEGER
);

CREATE TABLE IF NOT EXISTS local_workout_log_sets (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  workout_log_exercise_id TEXT NOT NULL REFERENCES local_workout_log_exercises(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL DEFAULT 1,
  set_order INTEGER,
  set_type TEXT NOT NULL DEFAULT 'WORKING',
  reps_completed INTEGER,
  weight_kg REAL,
  rpe REAL,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS local_progress_media (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  local_file_uri TEXT,
  remote_media_url TEXT,
  media_type TEXT NOT NULL DEFAULT 'image',
  category TEXT,
  weight_kg REAL,
  notes TEXT,
  captured_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS outbox_mutations (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE NOT NULL,
  mutation_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  client_updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_state (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_food_items_deleted_at ON local_food_items(deleted_at);
CREATE INDEX IF NOT EXISTS idx_food_items_barcode ON local_food_items(barcode);
CREATE INDEX IF NOT EXISTS idx_meal_slots_order ON local_meal_slots(slot_order, deleted_at);
CREATE INDEX IF NOT EXISTS idx_recipes_deleted_at ON local_recipes(deleted_at);
CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_recipe ON local_recipe_ingredients(recipe_id);
CREATE INDEX IF NOT EXISTS idx_nutrition_logs_logged_at ON local_nutrition_logs(logged_at);
CREATE INDEX IF NOT EXISTS idx_nutrition_logs_deleted_at ON local_nutrition_logs(deleted_at);
CREATE INDEX IF NOT EXISTS idx_measurements_recorded_at ON local_measurements(recorded_at, deleted_at);
CREATE INDEX IF NOT EXISTS idx_exercises_category_deleted ON local_exercises(category, deleted_at);
CREATE INDEX IF NOT EXISTS idx_workout_plans_deleted_at ON local_workout_plans(deleted_at);
CREATE INDEX IF NOT EXISTS idx_workout_days_plan ON local_workout_days(workout_plan_id, order_index);
CREATE INDEX IF NOT EXISTS idx_workout_day_ex_day ON local_workout_day_exercises(workout_day_id, order_index);
CREATE INDEX IF NOT EXISTS idx_workout_logs_date_deleted ON local_workout_logs(date, deleted_at);
CREATE INDEX IF NOT EXISTS idx_workout_log_ex_log ON local_workout_log_exercises(workout_log_id);
CREATE INDEX IF NOT EXISTS idx_workout_log_sets_ex ON local_workout_log_sets(workout_log_exercise_id, order_index);
CREATE INDEX IF NOT EXISTS idx_progress_media_captured ON local_progress_media(captured_at, deleted_at);
CREATE INDEX IF NOT EXISTS idx_outbox_status_created ON outbox_mutations(status, created_at);
`;

const V3_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS local_favorite_foods (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  food_item_id TEXT NOT NULL REFERENCES local_food_items(id) ON DELETE CASCADE,
  default_quantity_g REAL,
  default_meal_type TEXT,
  pinned_order INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS local_adaptive_check_ins (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  weigh_in_count INTEGER NOT NULL,
  nutrition_day_count INTEGER NOT NULL,
  trend_weight_start_kg REAL NOT NULL,
  trend_weight_end_kg REAL NOT NULL,
  avg_daily_intake_kcal REAL NOT NULL,
  prior_tdee_kcal INTEGER,
  estimated_tdee_kcal INTEGER NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'LOW',
  previous_target_kcal INTEGER NOT NULL,
  proposed_target_kcal INTEGER NOT NULL,
  proposed_protein_g REAL NOT NULL,
  proposed_carbs_g REAL NOT NULL,
  proposed_fat_g REAL NOT NULL,
  decision TEXT NOT NULL DEFAULT 'PENDING',
  rationale TEXT NOT NULL,
  responded_at TEXT,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_favorite_foods_food_item ON local_favorite_foods(food_item_id);
CREATE INDEX IF NOT EXISTS idx_favorite_foods_deleted_at ON local_favorite_foods(food_item_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_favorite_foods_pinned_order ON local_favorite_foods(deleted_at, pinned_order, updated_at);
CREATE INDEX IF NOT EXISTS idx_adaptive_check_ins_created_deleted ON local_adaptive_check_ins(created_at, deleted_at);
CREATE INDEX IF NOT EXISTS idx_adaptive_check_ins_decision_deleted ON local_adaptive_check_ins(decision, deleted_at);
`;

const V4_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS local_hydration_logs (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  amount_ml INTEGER NOT NULL,
  logged_at TEXT NOT NULL,
  notes TEXT,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_hydration_logs_logged_at ON local_hydration_logs(logged_at, deleted_at);
`;

const V5_MIGRATION_SQL = `
CREATE INDEX IF NOT EXISTS idx_local_workout_logs_history ON local_workout_logs(deleted_at, finished_at, date);
CREATE INDEX IF NOT EXISTS idx_local_workout_log_ex_lookup ON local_workout_log_exercises(exercise_id, workout_log_id);
CREATE INDEX IF NOT EXISTS idx_local_workout_log_sets_order ON local_workout_log_sets(workout_log_exercise_id, order_index);
`;

const V6_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS local_muscle_volume_thresholds (
  id TEXT PRIMARY KEY,
  client_side_id TEXT UNIQUE,
  server_id TEXT UNIQUE,
  mesocycle_key TEXT NOT NULL DEFAULT '',
  muscle_group TEXT NOT NULL,
  mev REAL,
  mav_min REAL,
  mav_max REAL,
  mrv REAL,
  sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  client_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE(mesocycle_key, muscle_group)
);

CREATE INDEX IF NOT EXISTS idx_local_workout_day_exercises_block
  ON local_workout_day_exercises(workout_day_id, block_id);
CREATE INDEX IF NOT EXISTS idx_local_workout_log_exercises_order
  ON local_workout_log_exercises(workout_log_id, order_index);
CREATE INDEX IF NOT EXISTS idx_local_muscle_volume_thresholds_deleted
  ON local_muscle_volume_thresholds(deleted_at, mesocycle_key);
`;

function ensureColumnExists(
  db: SQLiteExecutor,
  tableName: string,
  columnName: string,
  columnDefinition: string,
): void {
  const columns = db.getAllSync<{ name: string }>(`PRAGMA table_info(${tableName});`);
  if (!columns.some((c) => c.name === columnName)) {
    db.execSync(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition};`);
  }
}

export function migrateToV5(db: SQLiteExecutor): void {
  ensureColumnExists(db, 'local_settings', 'gym_plate_preferences_json', 'TEXT');
  db.execSync(V5_MIGRATION_SQL);
}

export function migrateToV6(db: SQLiteExecutor): void {
  ensureColumnExists(db, 'local_exercises', 'primary_muscle_group', 'TEXT');
  ensureColumnExists(db, 'local_exercises', 'secondary_muscle_groups_json', 'TEXT');
  ensureColumnExists(db, 'local_exercises', 'is_unilateral', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumnExists(db, 'local_workout_day_exercises', 'block_id', 'TEXT');
  ensureColumnExists(
    db,
    'local_workout_day_exercises',
    'block_type',
    "TEXT NOT NULL DEFAULT 'STRAIGHT'",
  );
  ensureColumnExists(db, 'local_workout_day_exercises', 'block_position', 'INTEGER');
  ensureColumnExists(db, 'local_workout_day_exercises', 'round_rest_seconds', 'INTEGER');
  ensureColumnExists(db, 'local_workout_day_exercises', 'intra_block_rest_seconds', 'INTEGER');

  ensureColumnExists(db, 'local_workout_log_exercises', 'order_index', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumnExists(db, 'local_workout_log_exercises', 'block_id', 'TEXT');
  ensureColumnExists(
    db,
    'local_workout_log_exercises',
    'block_type',
    "TEXT NOT NULL DEFAULT 'STRAIGHT'",
  );
  ensureColumnExists(db, 'local_workout_log_exercises', 'block_position', 'INTEGER');
  ensureColumnExists(db, 'local_workout_log_exercises', 'round_rest_seconds', 'INTEGER');
  ensureColumnExists(db, 'local_workout_log_exercises', 'intra_block_rest_seconds', 'INTEGER');

  db.execSync(V6_MIGRATION_SQL);

  // Deterministic backfill of existing seeded exercises where primary_muscle_group IS NULL
  const unbackfilledSeedRows = db.getAllSync<{
    id: string;
    secondary_muscle_groups_json: string | null;
  }>(
    `SELECT id, secondary_muscle_groups_json
     FROM local_exercises
     WHERE id LIKE 'seed-%'
       AND primary_muscle_group IS NULL`,
  );

  for (const row of unbackfilledSeedRows) {
    const mapping = SEED_EXERCISE_MUSCLE_MAP[row.id];
    if (!mapping) continue;
    if (mapping.primaryMuscleGroup === null && row.secondary_muscle_groups_json !== null) {
      continue;
    }
    const secondaryJson = JSON.stringify([...mapping.secondaryMuscleGroups]);
    const isUnilateral = mapping.isUnilateral ? 1 : 0;
    db.runSync(
      `UPDATE local_exercises
       SET primary_muscle_group = ?,
           secondary_muscle_groups_json = ?,
           is_unilateral = ?
       WHERE id = ?`,
      [mapping.primaryMuscleGroup, secondaryJson, isUnilateral, row.id],
    );
  }
}

const V7_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS local_daily_biometrics (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  source TEXT NOT NULL,
  steps INTEGER,
  sleep_minutes INTEGER,
  resting_heart_rate_bpm INTEGER,
  hrv_ms REAL,
  hrv_type TEXT,
  weight_kg REAL,
  active_calories_kcal INTEGER,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE(date_key, source)
);

CREATE TABLE IF NOT EXISTS local_biometric_samples (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  source_app TEXT,
  steps INTEGER,
  sleep_minutes INTEGER,
  resting_heart_rate_bpm INTEGER,
  hrv_ms REAL,
  hrv_type TEXT,
  weight_kg REAL,
  active_calories_kcal INTEGER,
  recorded_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE(source, external_id)
);

CREATE TABLE IF NOT EXISTS local_health_sync_state (
  provider TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  change_token TEXT,
  read_permissions_json TEXT,
  write_permissions_json TEXT,
  last_sync_at TEXT,
  last_status TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_local_daily_biometrics_date_deleted
  ON local_daily_biometrics(date_key, deleted_at);
CREATE INDEX IF NOT EXISTS idx_local_biometric_samples_date_deleted
  ON local_biometric_samples(date_key, deleted_at);
CREATE INDEX IF NOT EXISTS idx_local_biometric_samples_source_ext
  ON local_biometric_samples(source, external_id);
CREATE INDEX IF NOT EXISTS idx_local_measurements_source_ext
  ON local_measurements(source, external_id);
`;

export function migrateToV7(db: SQLiteExecutor): void {
  ensureColumnExists(db, 'local_measurements', 'source', "TEXT NOT NULL DEFAULT 'MANUAL'");
  ensureColumnExists(db, 'local_measurements', 'external_id', 'TEXT');
  ensureColumnExists(db, 'local_measurements', 'source_app', 'TEXT');
  ensureColumnExists(db, 'local_measurements', 'measured_at', 'TEXT');

  ensureColumnExists(db, 'local_settings', 'sync_write_workouts', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'local_settings', 'sync_write_weight', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'local_settings', 'health_connect_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'local_settings', 'apple_health_enabled', 'INTEGER NOT NULL DEFAULT 0');

  db.execSync(V7_MIGRATION_SQL);
}

export function getUserVersion(db: SQLiteExecutor): number {
  const row = db.getFirstSync<{ user_version: number }>('PRAGMA user_version;');
  return Number(row?.user_version ?? 0);
}

/**
 * Runs schema migrations inside an exclusive transaction tracked via PRAGMA user_version.
 */
export function runMigrations(db: SQLiteExecutor): number {
  const currentVersion = getUserVersion(db);
  if (currentVersion >= CURRENT_DB_VERSION) {
    return currentVersion;
  }

  db.withTransactionSync(() => {
    const versionInTxn = getUserVersion(db);
    if (versionInTxn < 1) {
      db.execSync(V1_MIGRATION_SQL);
      db.execSync('PRAGMA user_version = 1;');
    }
    if (versionInTxn < 2) {
      ensureColumnExists(
        db,
        'local_settings',
        'app_mode',
        "TEXT NOT NULL DEFAULT 'UNBOARDED' CHECK (app_mode IN ('UNBOARDED', 'STANDALONE', 'CLOUD_PAIRED'))",
      );
      ensureColumnExists(db, 'local_settings', 'paired_user_id', 'TEXT');
      ensureColumnExists(db, 'local_settings', 'paired_email', 'TEXT');
      db.execSync('PRAGMA user_version = 2;');
    }
    if (versionInTxn < 3) {
      ensureColumnExists(db, 'local_settings', 'target_mode_settings_json', 'TEXT');
      db.execSync(V3_MIGRATION_SQL);
      db.execSync('PRAGMA user_version = 3;');
    }
    if (versionInTxn < 4) {
      ensureColumnExists(db, 'local_settings', 'daily_water_target_ml', 'INTEGER');
      ensureColumnExists(db, 'local_food_items', 'micronutrients_json', 'TEXT');
      ensureColumnExists(db, 'local_nutrition_logs', 'micronutrients_consumed_json', 'TEXT');
      db.execSync(V4_MIGRATION_SQL);
      db.execSync('PRAGMA user_version = 4;');
    }
    if (versionInTxn < 5) {
      migrateToV5(db);
      db.execSync('PRAGMA user_version = 5;');
    }
    if (versionInTxn < 6) {
      migrateToV6(db);
      db.execSync('PRAGMA user_version = 6;');
    }
    if (versionInTxn < 7) {
      migrateToV7(db);
      db.execSync('PRAGMA user_version = 7;');
    }
  });

  return getUserVersion(db);
}
