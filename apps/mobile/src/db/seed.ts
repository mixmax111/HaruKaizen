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
 * 4 default meal slots (when no active meal slots exist), and default settings row.
 */
export function seedDatabase(db: SQLiteExecutor): {
  exercisesCount: number;
  foodsCount: number;
  mealSlotsInserted: number;
} {
  const now = new Date().toISOString();
  let mealSlotsInserted = 0;

  db.withTransactionSync(() => {
    // 1. Default local settings row (idempotent)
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

    // 2. 58 verified exercises
    for (const ex of SEED_EXERCISES) {
      const id = buildSeedExerciseId(ex.name);
      db.runSync(
        `INSERT INTO local_exercises (
          id, client_side_id, server_id, name, category, equipment,
          default_met_value, is_verified, sync_status, client_updated_at,
          created_at, updated_at, deleted_at
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, 1, 'SYNCED', NULL, ?, ?, NULL)
        ON CONFLICT(id) DO UPDATE SET
          server_id = COALESCE(local_exercises.server_id, excluded.server_id),
          name = excluded.name,
          category = excluded.category,
          equipment = excluded.equipment,
          default_met_value = excluded.default_met_value,
          is_verified = 1,
          updated_at = excluded.updated_at
        WHERE local_exercises.is_verified = 0
           OR local_exercises.name != excluded.name
           OR local_exercises.category != excluded.category
           OR COALESCE(local_exercises.equipment, '') != COALESCE(excluded.equipment, '')
           OR local_exercises.default_met_value != excluded.default_met_value`,
        [id, id, ex.name, ex.category, ex.equipment, ex.defaultMetValue, now, now],
      );
    }

    // 3. 10 certified foods
    for (const food of SEED_CERTIFIED_FOODS) {
      const id = buildSeedFoodId(food.barcode);
      const existing = db.getFirstSync<{ id: string }>(
        `SELECT id FROM local_food_items
         WHERE id = ? OR (barcode = ? AND source = 'CERTIFIED_SEED' AND deleted_at IS NULL)
         LIMIT 1`,
        [id, food.barcode],
      );
      if (!existing) {
        db.runSync(
          `INSERT INTO local_food_items (
            id, client_side_id, server_id, name, brand, barcode,
            calories_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sodium_100g,
            serving_size_g, is_verified, is_user_edited, based_on_id, source,
            fetched_at, external_id, sync_status, client_updated_at,
            created_at, updated_at, deleted_at
          ) VALUES (?, NULL, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, 1, 0, NULL, 'CERTIFIED_SEED', NULL, NULL, 'SYNCED', NULL, ?, ?, NULL)`,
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
            now,
            now,
          ],
        );
      }
    }

    // 4. 4 default meal slots (only when no active non-deleted meal slots exist)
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
    foodsCount: SEED_CERTIFIED_FOODS.length,
    mealSlotsInserted,
  };
}
