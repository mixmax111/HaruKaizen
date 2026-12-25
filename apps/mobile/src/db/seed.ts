import {
  CREA_INRAN_FOODS,
  SEED_EXERCISE_MUSCLE_MAP,
  resolveExerciseMuscles,
  type MicronutrientMap,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from './client';

export interface SeedExerciseDefinition {
  name: string;
  category: 'CHEST' | 'BACK' | 'LEGS' | 'SHOULDERS' | 'ARMS' | 'CORE' | 'CARDIO';
  equipment: 'BARBELL' | 'DUMBBELL' | 'CABLE' | 'BODYWEIGHT' | 'MACHINE';
  defaultMetValue: number;
}

export interface SeedFoodDefinition {
  barcode: string;
  name: string;
  calories100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
  fiber100g: number;
  sodium100g: number;
  micronutrients?: MicronutrientMap;
}

export interface SeedMealSlotDefinition {
  id: string;
  name: string;
  slotOrder: number;
}

export function buildSeedExerciseId(name: string): string {
  return `seed-${name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')}`;
}

export function buildSeedFoodId(barcode: string): string {
  return `seed-food-${barcode}`;
}

export function buildCreaFoodId(externalId: string): string {
  return `crea-${externalId.toLowerCase()}`;
}

export const CERTIFIED_MICRONUTRIENTS_BY_BARCODE: Record<string, MicronutrientMap> = {
  '8001234000010': { vitaminEMg: 0.7, vitaminB1Mg: 0.52, vitaminB2Mg: 0.14, vitaminB6Mg: 0.12, folateMcg: 32, calciumMg: 52, ironMg: 4.2, magnesiumMg: 148, potassiumMg: 362, sodiumMg: 5, zincMg: 3.6, phosphorusMg: 410, seleniumMcg: 29 },
  '8001234000027': { vitaminB1Mg: 0.09, vitaminB2Mg: 0.14, vitaminB6Mg: 0.6, vitaminB12Mcg: 0.4, folateMcg: 4, calciumMg: 12, ironMg: 0.7, magnesiumMg: 28, potassiumMg: 330, sodiumMg: 65, zincMg: 0.9, phosphorusMg: 225, seleniumMcg: 24 },
  '8001234000034': { vitaminB1Mg: 0.07, vitaminB2Mg: 0.02, vitaminB6Mg: 0.16, folateMcg: 8, calciumMg: 28, ironMg: 0.8, magnesiumMg: 25, potassiumMg: 115, sodiumMg: 2, zincMg: 1.1, phosphorusMg: 115, seleniumMcg: 15 },
  '8001234000041': { vitaminAMcg: 160, vitaminDMcg: 2.0, vitaminEMg: 1.1, vitaminB1Mg: 0.07, vitaminB2Mg: 0.45, vitaminB6Mg: 0.14, vitaminB12Mcg: 1.1, folateMcg: 47, calciumMg: 53, ironMg: 1.7, magnesiumMg: 12, potassiumMg: 135, sodiumMg: 142, zincMg: 1.3, phosphorusMg: 195, seleniumMcg: 30 },
  '8001234000058': { vitaminEMg: 22.4, vitaminKMcg: 60.2, ironMg: 0.4, potassiumMg: 1, sodiumMg: 0 },
  '8001234000065': { vitaminB2Mg: 0.35, vitaminB12Mcg: 1.2, calciumMg: 420, magnesiumMg: 65, potassiumMg: 510, sodiumMg: 120, zincMg: 1.4, phosphorusMg: 350 },
  '8001234000072': { vitaminDMcg: 2.0, vitaminB6Mg: 0.35, vitaminB12Mcg: 2.5, calciumMg: 14, ironMg: 1.3, magnesiumMg: 30, potassiumMg: 230, sodiumMg: 350, zincMg: 0.8, phosphorusMg: 195, seleniumMcg: 75 },
  '8001234000089': { vitaminAMcg: 15, vitaminDMcg: 11.0, vitaminEMg: 1.8, vitaminB1Mg: 0.22, vitaminB2Mg: 0.16, vitaminB6Mg: 0.65, vitaminB12Mcg: 3.2, folateMcg: 25, calciumMg: 14, ironMg: 0.5, magnesiumMg: 29, potassiumMg: 390, sodiumMg: 55, zincMg: 0.6, phosphorusMg: 250, seleniumMcg: 38 },
  '8001234000096': { vitaminEMg: 25.6, vitaminB1Mg: 0.21, vitaminB2Mg: 1.14, vitaminB6Mg: 0.14, folateMcg: 44, calciumMg: 269, ironMg: 3.7, magnesiumMg: 270, potassiumMg: 733, sodiumMg: 1, zincMg: 3.1, phosphorusMg: 481, seleniumMcg: 4.1 },
  '8001234000102': { vitaminB2Mg: 0.24, vitaminB6Mg: 0.06, vitaminB12Mcg: 0.75, folateMcg: 12, calciumMg: 112, magnesiumMg: 11, potassiumMg: 141, sodiumMg: 40, zincMg: 0.5, phosphorusMg: 135, seleniumMcg: 10 },
};

/**
 * Exact 58 exercises mirrored verbatim from prisma/seed.ts:99-171.
 */
export const SEED_EXERCISES: readonly SeedExerciseDefinition[] = [
  // --- CHEST (9) ---
  { name: 'Panca Piana con Bilanciere', category: 'CHEST', equipment: 'BARBELL', defaultMetValue: 6.0 },
  { name: 'Panca Inclinata con Manubri', category: 'CHEST', equipment: 'DUMBBELL', defaultMetValue: 5.5 },
  { name: 'Panca Declinata con Bilanciere', category: 'CHEST', equipment: 'BARBELL', defaultMetValue: 5.5 },
  { name: 'Spinte con Manubri su Piana', category: 'CHEST', equipment: 'DUMBBELL', defaultMetValue: 5.5 },
  { name: 'Croci ai Cavi ad Altezza Spalle', category: 'CHEST', equipment: 'CABLE', defaultMetValue: 4.5 },
  { name: 'Croci con Manubri su Panca', category: 'CHEST', equipment: 'DUMBBELL', defaultMetValue: 4.5 },
  { name: 'Dip alle Parallele (Chest Dip)', category: 'CHEST', equipment: 'BODYWEIGHT', defaultMetValue: 6.5 },
  { name: 'Piegamenti sulle Braccia', category: 'CHEST', equipment: 'BODYWEIGHT', defaultMetValue: 4.8 },
  { name: 'Chest Press a Leva Verticale', category: 'CHEST', equipment: 'MACHINE', defaultMetValue: 5.0 },

  // --- BACK (10) ---
  { name: 'Stacco da Terra Tradizionale', category: 'BACK', equipment: 'BARBELL', defaultMetValue: 7.5 },
  { name: 'Trazioni alla Sbarra (Pull-ups)', category: 'BACK', equipment: 'BODYWEIGHT', defaultMetValue: 6.5 },
  { name: 'Trazioni Presa Supina (Chin-ups)', category: 'BACK', equipment: 'BODYWEIGHT', defaultMetValue: 6.0 },
  { name: 'Rematore con Bilanciere a 45°', category: 'BACK', equipment: 'BARBELL', defaultMetValue: 6.0 },
  { name: 'Rematore con Manubrio Singolo', category: 'BACK', equipment: 'DUMBBELL', defaultMetValue: 5.5 },
  { name: 'Lat Machine al Petto Presa Larga', category: 'BACK', equipment: 'CABLE', defaultMetValue: 5.0 },
  { name: 'Pulley Basso al Cavo', category: 'BACK', equipment: 'CABLE', defaultMetValue: 5.0 },
  { name: 'T-Bar Row con Supporto Petto', category: 'BACK', equipment: 'MACHINE', defaultMetValue: 5.5 },
  { name: 'Face Pull con Corda al Cavo', category: 'BACK', equipment: 'CABLE', defaultMetValue: 4.0 },
  { name: 'Estensioni Lombari (Hyperextension)', category: 'BACK', equipment: 'BODYWEIGHT', defaultMetValue: 4.0 },

  // --- LEGS (11) ---
  { name: 'Squat Posteriore con Bilanciere', category: 'LEGS', equipment: 'BARBELL', defaultMetValue: 7.0 },
  { name: 'Front Squat con Bilanciere', category: 'LEGS', equipment: 'BARBELL', defaultMetValue: 7.0 },
  { name: 'Leg Press a 45°', category: 'LEGS', equipment: 'MACHINE', defaultMetValue: 6.0 },
  { name: 'Affondi Camminati con Manubri', category: 'LEGS', equipment: 'DUMBBELL', defaultMetValue: 6.0 },
  { name: 'Stacco Rumeno con Bilanciere', category: 'LEGS', equipment: 'BARBELL', defaultMetValue: 6.0 },
  { name: 'Squat Bulgaro con Manubri', category: 'LEGS', equipment: 'DUMBBELL', defaultMetValue: 6.0 },
  { name: 'Hip Thrust con Bilanciere', category: 'LEGS', equipment: 'BARBELL', defaultMetValue: 6.0 },
  { name: 'Leg Curl Sdraiato (Femorali)', category: 'LEGS', equipment: 'MACHINE', defaultMetValue: 4.5 },
  { name: 'Leg Extension (Quadricipiti)', category: 'LEGS', equipment: 'MACHINE', defaultMetValue: 4.5 },
  { name: 'Calf Raise in Piedi alla Macchina', category: 'LEGS', equipment: 'MACHINE', defaultMetValue: 4.0 },
  { name: 'Hack Squat Machine', category: 'LEGS', equipment: 'MACHINE', defaultMetValue: 6.5 },

  // --- SHOULDERS (8) ---
  { name: 'Military Press con Bilanciere', category: 'SHOULDERS', equipment: 'BARBELL', defaultMetValue: 6.0 },
  { name: 'Lento Avanti con Manubri da Seduti', category: 'SHOULDERS', equipment: 'DUMBBELL', defaultMetValue: 5.5 },
  { name: 'Alzate Laterali con Manubri', category: 'SHOULDERS', equipment: 'DUMBBELL', defaultMetValue: 4.0 },
  { name: 'Alzate Laterali al Cavo Singolo', category: 'SHOULDERS', equipment: 'CABLE', defaultMetValue: 4.0 },
  { name: 'Alzate Posteriori a 90° (Deltoidi Post)', category: 'SHOULDERS', equipment: 'DUMBBELL', defaultMetValue: 4.0 },
  { name: 'Tirate al Mento con Bilanciere', category: 'SHOULDERS', equipment: 'BARBELL', defaultMetValue: 5.0 },
  { name: 'Arnold Press con Manubri', category: 'SHOULDERS', equipment: 'DUMBBELL', defaultMetValue: 5.5 },
  { name: 'Shoulder Press Isolatela Macchina', category: 'SHOULDERS', equipment: 'MACHINE', defaultMetValue: 5.0 },

  // --- ARMS (10) ---
  { name: 'Curl con Bilanciere Sagomato EZ', category: 'ARMS', equipment: 'BARBELL', defaultMetValue: 4.5 },
  { name: 'Curl Alternato con Manubri in Piedi', category: 'ARMS', equipment: 'DUMBBELL', defaultMetValue: 4.5 },
  { name: 'Hammer Curl con Manubri', category: 'ARMS', equipment: 'DUMBBELL', defaultMetValue: 4.5 },
  { name: 'Curl su Panca Scott', category: 'ARMS', equipment: 'MACHINE', defaultMetValue: 4.5 },
  { name: 'Curl ai Cavi con Barra Dritta', category: 'ARMS', equipment: 'CABLE', defaultMetValue: 4.5 },
  { name: 'Pushdown Tricipiti con Corda ai Cavi', category: 'ARMS', equipment: 'CABLE', defaultMetValue: 4.5 },
  { name: 'French Press su Panca con Bilanciere EZ', category: 'ARMS', equipment: 'BARBELL', defaultMetValue: 5.0 },
  { name: 'Dip tra Panche per Tricipiti', category: 'ARMS', equipment: 'BODYWEIGHT', defaultMetValue: 4.8 },
  { name: 'Estensioni Tricipiti con Manubrio dietro la Nuca', category: 'ARMS', equipment: 'DUMBBELL', defaultMetValue: 4.5 },
  { name: 'Kickback per Tricipiti al Cavo', category: 'ARMS', equipment: 'CABLE', defaultMetValue: 4.0 },

  // --- CORE (6) ---
  { name: 'Crunch a Terra a Gambe Flesse', category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 3.8 },
  { name: 'Plank Isometrico su Gomiti', category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 4.0 },
  { name: 'Hanging Leg Raise alla Sbarra', category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 5.0 },
  { name: 'Russian Twist a Corpo Libero', category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 4.0 },
  { name: 'Ab Wheel Rollout con Ruota', category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 5.0 },
  { name: 'Woodchopper ai Cavi Diagonale', category: 'CORE', equipment: 'CABLE', defaultMetValue: 4.5 },

  // --- CARDIO (4) ---
  { name: 'Corsa su Tapis Roulant', category: 'CARDIO', equipment: 'MACHINE', defaultMetValue: 9.5 },
  { name: 'Vogatore Indoor (Rowing)', category: 'CARDIO', equipment: 'MACHINE', defaultMetValue: 8.0 },
  { name: 'Cyclette Stazionaria ad Intervalli', category: 'CARDIO', equipment: 'MACHINE', defaultMetValue: 7.5 },
  { name: 'Salto della Corda Continuo', category: 'CARDIO', equipment: 'BODYWEIGHT', defaultMetValue: 10.0 },
];

/**
 * Exact 10 certified foods mirrored verbatim from prisma/seed.ts:195-296.
 */
export const SEED_CERTIFIED_FOODS: readonly SeedFoodDefinition[] = [
  {
    barcode: '8001234000010',
    name: 'Fiocchi di Avena Integrale',
    calories100g: 370,
    protein100g: 13.5,
    carbs100g: 59.0,
    fat100g: 7.0,
    fiber100g: 10.0,
    sodium100g: 5.0,
  },
  {
    barcode: '8001234000027',
    name: 'Petto di Pollo Fresco',
    calories100g: 110,
    protein100g: 23.5,
    carbs100g: 0.0,
    fat100g: 1.2,
    fiber100g: 0.0,
    sodium100g: 65.0,
  },
  {
    barcode: '8001234000034',
    name: 'Riso Basmati Bianco',
    calories100g: 350,
    protein100g: 8.5,
    carbs100g: 78.0,
    fat100g: 0.8,
    fiber100g: 1.5,
    sodium100g: 2.0,
  },
  {
    barcode: '8001234000041',
    name: 'Uovo Intero di Gallina',
    calories100g: 143,
    protein100g: 12.6,
    carbs100g: 0.7,
    fat100g: 9.9,
    fiber100g: 0.0,
    sodium100g: 142.0,
  },
  {
    barcode: '8001234000058',
    name: 'Olio Extra Vergine di Oliva',
    calories100g: 884,
    protein100g: 0.0,
    carbs100g: 0.0,
    fat100g: 100.0,
    fiber100g: 0.0,
    sodium100g: 0.0,
  },
  {
    barcode: '8001234000065',
    name: 'Whey Protein Isolate (Proteine del Siero)',
    calories100g: 380,
    protein100g: 85.0,
    carbs100g: 2.5,
    fat100g: 1.5,
    fiber100g: 0.5,
    sodium100g: 120.0,
  },
  {
    barcode: '8001234000072',
    name: 'Tonno al Naturale Sgocciolato',
    calories100g: 105,
    protein100g: 25.0,
    carbs100g: 0.0,
    fat100g: 0.6,
    fiber100g: 0.0,
    sodium100g: 350.0,
  },
  {
    barcode: '8001234000089',
    name: 'Salmone Fresco Selvaggio',
    calories100g: 206,
    protein100g: 22.0,
    carbs100g: 0.0,
    fat100g: 13.0,
    fiber100g: 0.0,
    sodium100g: 55.0,
  },
  {
    barcode: '8001234000096',
    name: 'Mandorle Sgusciate Naturali',
    calories100g: 579,
    protein100g: 21.2,
    carbs100g: 9.1,
    fat100g: 49.9,
    fiber100g: 12.5,
    sodium100g: 1.0,
  },
  {
    barcode: '8001234000102',
    name: 'Yogurt Greco 0% Grassi',
    calories100g: 57,
    protein100g: 10.3,
    carbs100g: 4.0,
    fat100g: 0.2,
    fiber100g: 0.0,
    sodium100g: 40.0,
  },
];

/**
 * Exact 4 default meal slots mirrored from apps/api/src/nutrition/meal-slots/meal-slots.service.ts:15-20.
 */
export const SEED_MEAL_SLOTS: readonly SeedMealSlotDefinition[] = [
  { id: 'seed-slot-colazione', name: 'Colazione', slotOrder: 0 },
  { id: 'seed-slot-pranzo', name: 'Pranzo', slotOrder: 1 },
  { id: 'seed-slot-cena', name: 'Cena', slotOrder: 2 },
  { id: 'seed-slot-spuntini', name: 'Spuntini', slotOrder: 3 },
];

/**
 * Idempotently populates local SQLite with the 58 verified exercises, 10 certified foods,
 * 100 CREA/INRAN Italian foods with micronutrients, 4 default meal slots (when no active meal slots exist),
 * and default settings row.
 */
export function seedDatabase(db: SQLiteExecutor): {
  exercisesCount: number;
  foodsCount: number;
  certifiedFoodsCount: number;
  creaFoodsCount: number;
  mealSlotsInserted: number;
} {
  const now = new Date().toISOString();
  let mealSlotsInserted = 0;

  db.withTransactionSync(() => {
    // 1. Default local settings row (idempotent)
    const hasSettingsRow = db.getFirstSync<{ id: string }>(
      `SELECT id FROM local_settings LIMIT 1`,
    );
    if (!hasSettingsRow) {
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
    }

    // 2. 58 verified exercises (fast map pre-check to skip per-row writes on repeated boots)
    const existingExRows = db.getAllSync<{
      id: string;
      name: string;
      category: string;
      equipment: string | null;
      default_met_value: number;
      primary_muscle_group: string | null;
      secondary_muscle_groups_json: string | null;
      is_unilateral: number;
      is_verified: number;
    }>(
      `SELECT id, name, category, equipment, default_met_value,
              primary_muscle_group, secondary_muscle_groups_json, is_unilateral, is_verified
       FROM local_exercises
       WHERE id LIKE 'seed-%'`,
    );
    const existingExById = new Map(existingExRows.map((row) => [row.id, row]));

    for (const ex of SEED_EXERCISES) {
      const id = buildSeedExerciseId(ex.name);
      const muscleMapping =
        SEED_EXERCISE_MUSCLE_MAP[id] ??
        resolveExerciseMuscles({ id, name: ex.name, category: ex.category });
      const primaryMuscleGroup = muscleMapping.primaryMuscleGroup;
      const secondaryMuscleGroupsJson = JSON.stringify([
        ...muscleMapping.secondaryMuscleGroups,
      ]);
      const isUnilateral = muscleMapping.isUnilateral ? 1 : 0;

      const existing = existingExById.get(id);
      if (
        existing &&
        existing.is_verified === 1 &&
        existing.name === ex.name &&
        existing.category === ex.category &&
        (existing.equipment ?? '') === (ex.equipment ?? '') &&
        existing.default_met_value === ex.defaultMetValue &&
        (existing.primary_muscle_group ?? null) === primaryMuscleGroup &&
        (existing.secondary_muscle_groups_json ?? null) === secondaryMuscleGroupsJson &&
        Number(existing.is_unilateral ?? 0) === isUnilateral
      ) {
        continue;
      }

      db.runSync(
        `INSERT INTO local_exercises (
          id, client_side_id, server_id, name, category, equipment,
          default_met_value, primary_muscle_group, secondary_muscle_groups_json, is_unilateral,
          is_verified, sync_status, client_updated_at, created_at, updated_at, deleted_at
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'SYNCED', NULL, ?, ?, NULL)
        ON CONFLICT(id) DO UPDATE SET
          server_id = COALESCE(local_exercises.server_id, excluded.server_id),
          name = excluded.name,
          category = excluded.category,
          equipment = excluded.equipment,
          default_met_value = excluded.default_met_value,
          primary_muscle_group = COALESCE(local_exercises.primary_muscle_group, excluded.primary_muscle_group),
          secondary_muscle_groups_json = COALESCE(local_exercises.secondary_muscle_groups_json, excluded.secondary_muscle_groups_json),
          is_unilateral = CASE
            WHEN local_exercises.primary_muscle_group IS NULL AND local_exercises.secondary_muscle_groups_json IS NULL
            THEN excluded.is_unilateral
            ELSE local_exercises.is_unilateral
          END,
          is_verified = 1,
          updated_at = excluded.updated_at
        WHERE local_exercises.is_verified = 0
           OR local_exercises.name != excluded.name
           OR local_exercises.category != excluded.category
           OR COALESCE(local_exercises.equipment, '') != COALESCE(excluded.equipment, '')
           OR local_exercises.default_met_value != excluded.default_met_value
           OR (local_exercises.primary_muscle_group IS NULL AND excluded.primary_muscle_group IS NOT NULL)
           OR local_exercises.secondary_muscle_groups_json IS NULL`,
        [
          id,
          id,
          ex.name,
          ex.category,
          ex.equipment,
          ex.defaultMetValue,
          primaryMuscleGroup,
          secondaryMuscleGroupsJson,
          isUnilateral,
          now,
          now,
        ],
      );
    }

    // 3. 10 certified foods with micronutrients backfill
    const existingCertRows = db.getAllSync<{
      id: string;
      barcode: string | null;
      source: string;
      micronutrients_json: string | null;
      deleted_at: string | null;
    }>(
      `SELECT id, barcode, source, micronutrients_json, deleted_at
       FROM local_food_items
       WHERE id LIKE 'seed-food-%' OR source = 'CERTIFIED_SEED'`,
    );
    const existingCertById = new Map(existingCertRows.map((row) => [row.id, row]));
    const existingCertByBarcode = new Map(
      existingCertRows
        .filter((row) => row.barcode && row.source === 'CERTIFIED_SEED' && row.deleted_at === null)
        .map((row) => [row.barcode!, row]),
    );

    for (const food of SEED_CERTIFIED_FOODS) {
      const id = buildSeedFoodId(food.barcode);
      const micros = CERTIFIED_MICRONUTRIENTS_BY_BARCODE[food.barcode] ?? food.micronutrients;
      const microsJson =
        micros && Object.keys(micros).length > 0 ? JSON.stringify(micros) : null;
      const existing = existingCertById.get(id) ?? existingCertByBarcode.get(food.barcode);

      if (!existing) {
        db.runSync(
          `INSERT INTO local_food_items (
            id, client_side_id, server_id, name, brand, barcode,
            calories_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sodium_100g,
            micronutrients_json, serving_size_g, is_verified, is_user_edited, based_on_id, source,
            fetched_at, external_id, sync_status, client_updated_at,
            created_at, updated_at, deleted_at
          ) VALUES (?, NULL, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, 0, NULL, 'CERTIFIED_SEED', NULL, NULL, 'SYNCED', NULL, ?, ?, NULL)`,
          [
            id,
            food.name,
            food.barcode,
            food.calories100g,
            food.protein100g,
            food.carbs100g,
            food.fat100g,
            food.fiber100g,
            food.sodium100g,
            microsJson,
            now,
            now,
          ],
        );
      } else if (
        existing.deleted_at === null &&
        microsJson &&
        (!existing.micronutrients_json || !existing.micronutrients_json.trim())
      ) {
        db.runSync(
          `UPDATE local_food_items
           SET micronutrients_json = ?,
               updated_at = ?
           WHERE id = ?`,
          [microsJson, now, existing.id],
        );
      }
    }

    // 4. 100 CREA/INRAN Italian foods (fast map check + single-txn insert + FTS5 auto-trigger)
    const existingCreaRows = db.getAllSync<{
      id: string;
      external_id: string | null;
      micronutrients_json: string | null;
      deleted_at: string | null;
    }>(
      `SELECT id, external_id, micronutrients_json, deleted_at
       FROM local_food_items
       WHERE id LIKE 'crea-%' OR source = 'CREA_INRAN'`,
    );
    const existingCreaById = new Map(existingCreaRows.map((row) => [row.id, row]));
    const existingCreaByExternalId = new Map(
      existingCreaRows
        .filter((row) => typeof row.external_id === 'string' && row.deleted_at === null)
        .map((row) => [row.external_id!, row]),
    );

    for (const item of CREA_INRAN_FOODS) {
      const id = buildCreaFoodId(item.externalId);
      const microsJson = JSON.stringify(item.micronutrients);
      const existing =
        existingCreaById.get(id) ?? existingCreaByExternalId.get(item.externalId);

      if (!existing) {
        db.runSync(
          `INSERT OR IGNORE INTO local_food_items (
            id, client_side_id, server_id, name, brand, barcode,
            calories_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sodium_100g,
            micronutrients_json, serving_size_g, is_verified, is_user_edited, based_on_id, source,
            fetched_at, external_id, sync_status, client_updated_at,
            created_at, updated_at, deleted_at
          ) VALUES (?, ?, NULL, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, NULL, 'CREA_INRAN', NULL, ?, 'SYNCED', NULL, ?, ?, NULL)`,
          [
            id,
            id,
            item.name.normalize('NFC'),
            item.calories100g,
            item.protein100g,
            item.carbs100g,
            item.fat100g,
            item.fiber100g,
            item.sodium100g,
            microsJson,
            item.servingSizeG,
            item.externalId,
            now,
            now,
          ],
        );
      } else if (
        existing.deleted_at === null &&
        (!existing.micronutrients_json || !existing.micronutrients_json.trim())
      ) {
        db.runSync(
          `UPDATE local_food_items
           SET micronutrients_json = ?,
               serving_size_g = COALESCE(serving_size_g, ?),
               is_verified = 1,
               updated_at = ?
           WHERE id = ?`,
          [microsJson, item.servingSizeG, now, existing.id],
        );
      }
    }

    // 5. 4 default meal slots (only when no active non-deleted meal slots exist)
    const slotCountRow = db.getFirstSync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM local_meal_slots WHERE deleted_at IS NULL`,
    );
    if (Number(slotCountRow?.count ?? 0) === 0) {
      for (const slot of SEED_MEAL_SLOTS) {
        const clientSideIdTaken = db.getFirstSync<{ id: string }>(
          `SELECT id FROM local_meal_slots WHERE client_side_id = ? AND id != ? LIMIT 1`,
          [slot.id, slot.id],
        );
        const res = db.runSync(
          `INSERT OR IGNORE INTO local_meal_slots (
            id, client_side_id, server_id, name, slot_order, is_active,
            sync_status, client_updated_at, created_at, updated_at, deleted_at
          ) VALUES (?, ?, NULL, ?, ?, 1, 'LOCAL_ONLY', ?, ?, ?, NULL)`,
          [slot.id, clientSideIdTaken ? null : slot.id, slot.name, slot.slotOrder, now, now, now],
        );
        mealSlotsInserted += res.changes;
      }
    }
  });

  return {
    exercisesCount: SEED_EXERCISES.length,
    foodsCount: SEED_CERTIFIED_FOODS.length + CREA_INRAN_FOODS.length,
    certifiedFoodsCount: SEED_CERTIFIED_FOODS.length,
    creaFoodsCount: CREA_INRAN_FOODS.length,
    mealSlotsInserted,
  };
}
