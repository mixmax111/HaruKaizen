import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { config } from 'dotenv';
import {
  CREA_INRAN_FOODS,
  SEED_EXERCISE_MUSCLE_MAP,
  findSeedExerciseMuscles,
} from '@harukaizen/shared';

config();

const connectionString = process.env.DATABASE_URL;
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('🌱 [Seed] Avvio popolamento database idempotente HaruKaizen...');

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. ACCOUNT ADMIN BASE — Sicuro per produzione (mai password hardcoded in prod)
  // ─────────────────────────────────────────────────────────────────────────────
  const isProduction = process.env.NODE_ENV === 'production';
  const seedAdminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || '';
  const seedAdminPassword = process.env.SEED_ADMIN_PASSWORD || '';

  if (isProduction) {
    if (seedAdminEmail && seedAdminPassword) {
      if (seedAdminPassword.length < 12) {
        throw new Error(
          'SEED_ADMIN_PASSWORD deve contenere almeno 12 caratteri in produzione (NODE_ENV=production).',
        );
      }
      const adminPasswordHash = await bcrypt.hash(seedAdminPassword, 12);
      const admin = await prisma.user.upsert({
        where: { email: seedAdminEmail },
        update: {
          role: 'ADMIN',
          passwordHash: adminPasswordHash,
        },
        create: {
          email: seedAdminEmail,
          passwordHash: adminPasswordHash,
          authProvider: 'LOCAL',
          role: 'ADMIN',
          heightCm: 180,
          birthDate: new Date('1990-01-01'),
          sex: 'M',
          lifestyleMultiplier: 1.55,
          userSettings: {
            create: {
              timezone: 'Europe/Rome',
              locale: 'it-IT',
              targetWeightKg: 80,
              coachTone: 'KAIZEN',
              isDarkMode: false,
            },
          },
        },
      });
      console.log(`✅ [Seed] Account amministratore di produzione configurato: ${admin.email}`);
    } else {
      console.log(
        'ℹ️ [Seed] NODE_ENV=production senza SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD: seed admin saltato.',
      );
    }
  } else {
    const devEmail = seedAdminEmail || 'admin@harukaizen.local';
    const devPassword = seedAdminPassword || 'AdminSecurePass2026!';
    const adminPasswordHash = await bcrypt.hash(devPassword, 10);

    const admin = await prisma.user.upsert({
      where: { email: devEmail },
      update: {
        role: 'ADMIN',
        passwordHash: adminPasswordHash,
      },
      create: {
        email: devEmail,
        passwordHash: adminPasswordHash,
        authProvider: 'LOCAL',
        role: 'ADMIN',
        heightCm: 180,
        birthDate: new Date('1990-01-01'),
        sex: 'M',
        lifestyleMultiplier: 1.55,
        userSettings: {
          create: {
            timezone: 'Europe/Rome',
            locale: 'it-IT',
            targetWeightKg: 80,
            coachTone: 'KAIZEN',
            isDarkMode: false,
          },
        },
      },
    });
    console.log(`✅ [Seed] Account amministratore verificato: Admin (${admin.email})`);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. CATALOGO ESERCIZI (50+ Esercizi essenziali suddivisi per biomeccanica)
  // ─────────────────────────────────────────────────────────────────────────────
  const exercises = [
    // --- CHEST (Pettorali) ---
    { name: 'Panca Piana con Bilanciere',       category: 'CHEST', equipment: 'BARBELL',    defaultMetValue: 6.0 },
    { name: 'Panca Inclinata con Manubri',      category: 'CHEST', equipment: 'DUMBBELL',   defaultMetValue: 5.5 },
    { name: 'Panca Declinata con Bilanciere',   category: 'CHEST', equipment: 'BARBELL',    defaultMetValue: 5.5 },
    { name: 'Spinte con Manubri su Piana',      category: 'CHEST', equipment: 'DUMBBELL',   defaultMetValue: 5.5 },
    { name: 'Croci ai Cavi ad Altezza Spalle',  category: 'CHEST', equipment: 'CABLE',      defaultMetValue: 4.5 },
    { name: 'Croci con Manubri su Panca',       category: 'CHEST', equipment: 'DUMBBELL',   defaultMetValue: 4.5 },
    { name: 'Dip alle Parallele (Chest Dip)',   category: 'CHEST', equipment: 'BODYWEIGHT', defaultMetValue: 6.5 },
    { name: 'Piegamenti sulle Braccia',         category: 'CHEST', equipment: 'BODYWEIGHT', defaultMetValue: 4.8 },
    { name: 'Chest Press a Leva Verticale',     category: 'CHEST', equipment: 'MACHINE',    defaultMetValue: 5.0 },

    // --- BACK (Dorsali & Catena Posteriore) ---
    { name: 'Stacco da Terra Tradizionale',     category: 'BACK', equipment: 'BARBELL',    defaultMetValue: 7.5 },
    { name: 'Trazioni alla Sbarra (Pull-ups)',  category: 'BACK', equipment: 'BODYWEIGHT', defaultMetValue: 6.5 },
    { name: 'Trazioni Presa Supina (Chin-ups)', category: 'BACK', equipment: 'BODYWEIGHT', defaultMetValue: 6.0 },
    { name: 'Rematore con Bilanciere a 45°',    category: 'BACK', equipment: 'BARBELL',    defaultMetValue: 6.0 },
    { name: 'Rematore con Manubrio Singolo',    category: 'BACK', equipment: 'DUMBBELL',   defaultMetValue: 5.5 },
    { name: 'Lat Machine al Petto Presa Larga', category: 'BACK', equipment: 'CABLE',      defaultMetValue: 5.0 },
    { name: 'Pulley Basso al Cavo',             category: 'BACK', equipment: 'CABLE',      defaultMetValue: 5.0 },
    { name: 'T-Bar Row con Supporto Petto',     category: 'BACK', equipment: 'MACHINE',    defaultMetValue: 5.5 },
    { name: 'Face Pull con Corda al Cavo',      category: 'BACK', equipment: 'CABLE',      defaultMetValue: 4.0 },
    { name: 'Estensioni Lombari (Hyperextension)', category: 'BACK', equipment: 'BODYWEIGHT', defaultMetValue: 4.0 },

    // --- LEGS (Quadricipiti, Femorali, Glutei, Polpacci) ---
    { name: 'Squat Posteriore con Bilanciere',  category: 'LEGS', equipment: 'BARBELL',    defaultMetValue: 7.0 },
    { name: 'Front Squat con Bilanciere',       category: 'LEGS', equipment: 'BARBELL',    defaultMetValue: 7.0 },
    { name: 'Leg Press a 45°',                  category: 'LEGS', equipment: 'MACHINE',    defaultMetValue: 6.0 },
    { name: 'Affondi Camminati con Manubri',    category: 'LEGS', equipment: 'DUMBBELL',   defaultMetValue: 6.0 },
    { name: 'Stacco Rumeno con Bilanciere',     category: 'LEGS', equipment: 'BARBELL',    defaultMetValue: 6.0 },
    { name: 'Squat Bulgaro con Manubri',        category: 'LEGS', equipment: 'DUMBBELL',   defaultMetValue: 6.0 },
    { name: 'Hip Thrust con Bilanciere',        category: 'LEGS', equipment: 'BARBELL',    defaultMetValue: 6.0 },
    { name: 'Leg Curl Sdraiato (Femorali)',     category: 'LEGS', equipment: 'MACHINE',    defaultMetValue: 4.5 },
    { name: 'Leg Extension (Quadricipiti)',     category: 'LEGS', equipment: 'MACHINE',    defaultMetValue: 4.5 },
    { name: 'Calf Raise in Piedi alla Macchina', category: 'LEGS', equipment: 'MACHINE',   defaultMetValue: 4.0 },
    { name: 'Hack Squat Machine',               category: 'LEGS', equipment: 'MACHINE',    defaultMetValue: 6.5 },

    // --- SHOULDERS (Deltoidi & Trapezio) ---
    { name: 'Military Press con Bilanciere',    category: 'SHOULDERS', equipment: 'BARBELL',    defaultMetValue: 6.0 },
    { name: 'Lento Avanti con Manubri da Seduti', category: 'SHOULDERS', equipment: 'DUMBBELL', defaultMetValue: 5.5 },
    { name: 'Alzate Laterali con Manubri',      category: 'SHOULDERS', equipment: 'DUMBBELL',   defaultMetValue: 4.0 },
    { name: 'Alzate Laterali al Cavo Singolo',  category: 'SHOULDERS', equipment: 'CABLE',      defaultMetValue: 4.0 },
    { name: 'Alzate Posteriori a 90° (Deltoidi Post)', category: 'SHOULDERS', equipment: 'DUMBBELL', defaultMetValue: 4.0 },
    { name: 'Tirate al Mento con Bilanciere',   category: 'SHOULDERS', equipment: 'BARBELL',    defaultMetValue: 5.0 },
    { name: 'Arnold Press con Manubri',         category: 'SHOULDERS', equipment: 'DUMBBELL',   defaultMetValue: 5.5 },
    { name: 'Shoulder Press Isolatela Macchina', category: 'SHOULDERS', equipment: 'MACHINE',   defaultMetValue: 5.0 },

    // --- ARMS (Bicipiti & Tricipiti) ---
    { name: 'Curl con Bilanciere Sagomato EZ',  category: 'ARMS', equipment: 'BARBELL',    defaultMetValue: 4.5 },
    { name: 'Curl Alternato con Manubri in Piedi', category: 'ARMS', equipment: 'DUMBBELL', defaultMetValue: 4.5 },
    { name: 'Hammer Curl con Manubri',          category: 'ARMS', equipment: 'DUMBBELL',   defaultMetValue: 4.5 },
    { name: 'Curl su Panca Scott',              category: 'ARMS', equipment: 'MACHINE',    defaultMetValue: 4.5 },
    { name: 'Curl ai Cavi con Barra Dritta',    category: 'ARMS', equipment: 'CABLE',      defaultMetValue: 4.5 },
    { name: 'Pushdown Tricipiti con Corda ai Cavi', category: 'ARMS', equipment: 'CABLE',   defaultMetValue: 4.5 },
    { name: 'French Press su Panca con Bilanciere EZ', category: 'ARMS', equipment: 'BARBELL', defaultMetValue: 5.0 },
    { name: 'Dip tra Panche per Tricipiti',     category: 'ARMS', equipment: 'BODYWEIGHT', defaultMetValue: 4.8 },
    { name: 'Estensioni Tricipiti con Manubrio dietro la Nuca', category: 'ARMS', equipment: 'DUMBBELL', defaultMetValue: 4.5 },
    { name: 'Kickback per Tricipiti al Cavo',   category: 'ARMS', equipment: 'CABLE',      defaultMetValue: 4.0 },

    // --- CORE (Addominali & Stabilità) ---
    { name: 'Crunch a Terra a Gambe Flesse',    category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 3.8 },
    { name: 'Plank Isometrico su Gomiti',       category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 4.0 },
    { name: 'Hanging Leg Raise alla Sbarra',    category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 5.0 },
    { name: 'Russian Twist a Corpo Libero',     category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 4.0 },
    { name: 'Ab Wheel Rollout con Ruota',       category: 'CORE', equipment: 'BODYWEIGHT', defaultMetValue: 5.0 },
    { name: 'Woodchopper ai Cavi Diagonale',    category: 'CORE', equipment: 'CABLE',      defaultMetValue: 4.5 },

    // --- CARDIO & RESISTENZA ---
    { name: 'Corsa su Tapis Roulant',           category: 'CARDIO', equipment: 'MACHINE',    defaultMetValue: 9.5 },
    { name: 'Vogatore Indoor (Rowing)',         category: 'CARDIO', equipment: 'MACHINE',    defaultMetValue: 8.0 },
    { name: 'Cyclette Stazionaria ad Intervalli', category: 'CARDIO', equipment: 'MACHINE',  defaultMetValue: 7.5 },
    { name: 'Salto della Corda Continuo',       category: 'CARDIO', equipment: 'BODYWEIGHT', defaultMetValue: 10.0 },
  ];

  let exerciseCount = 0;
  for (const ex of exercises) {
    const id = `seed-${ex.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')}`;
    const muscleMeta =
      SEED_EXERCISE_MUSCLE_MAP[id] ?? findSeedExerciseMuscles(id, ex.name);
    if (!muscleMeta) {
      throw new Error(
        `Missing SEED_EXERCISE_MUSCLE_MAP entry for seeded exercise ${id} (${ex.name})`,
      );
    }
    const secondaryMuscleGroups = [
      ...muscleMeta.secondaryMuscleGroups,
    ] as Prisma.InputJsonValue;

    await prisma.exercise.upsert({
      where: { id },
      update: {
        primaryMuscleGroup: muscleMeta.primaryMuscleGroup,
        secondaryMuscleGroups,
        isUnilateral: muscleMeta.isUnilateral,
      },
      create: {
        id,
        name: ex.name,
        category: ex.category,
        primaryMuscleGroup: muscleMeta.primaryMuscleGroup,
        secondaryMuscleGroups,
        isUnilateral: muscleMeta.isUnilateral,
        equipment: ex.equipment,
        defaultMetValue: ex.defaultMetValue,
        isVerified: true,
      },
    });
    exerciseCount++;
  }
  console.log(`✅ [Seed] Esercizi verificati idempotentemente: ${exerciseCount}`);

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. CIBI CERTIFICATI DI BASE (Verificati per 100g con Barcode univoci)
  // ─────────────────────────────────────────────────────────────────────────────
  const certifiedFoods = [
    {
      barcode:      '8001234000010',
      name:         'Fiocchi di Avena Integrale',
      calories100g: 370,
      protein100g:  13.5,
      carbs100g:    59.0,
      fat100g:      7.0,
      fiber100g:    10.0,
      sodium100g:   5.0,
    },
    {
      barcode:      '8001234000027',
      name:         'Petto di Pollo Fresco',
      calories100g: 110,
      protein100g:  23.5,
      carbs100g:    0.0,
      fat100g:      1.2,
      fiber100g:    0.0,
      sodium100g:   65.0,
    },
    {
      barcode:      '8001234000034',
      name:         'Riso Basmati Bianco',
      calories100g: 350,
      protein100g:  8.5,
      carbs100g:    78.0,
      fat100g:      0.8,
      fiber100g:    1.5,
      sodium100g:   2.0,
    },
    {
      barcode:      '8001234000041',
      name:         'Uovo Intero di Gallina',
      calories100g: 143,
      protein100g:  12.6,
      carbs100g:    0.7,
      fat100g:      9.9,
      fiber100g:    0.0,
      sodium100g:   142.0,
    },
    {
      barcode:      '8001234000058',
      name:         'Olio Extra Vergine di Oliva',
      calories100g: 884,
      protein100g:  0.0,
      carbs100g:    0.0,
      fat100g:      100.0,
      fiber100g:    0.0,
      sodium100g:   0.0,
    },
    {
      barcode:      '8001234000065',
      name:         'Whey Protein Isolate (Proteine del Siero)',
      calories100g: 380,
      protein100g:  85.0,
      carbs100g:    2.5,
      fat100g:      1.5,
      fiber100g:    0.5,
      sodium100g:   120.0,
    },
    {
      barcode:      '8001234000072',
      name:         'Tonno al Naturale Sgocciolato',
      calories100g: 105,
      protein100g:  25.0,
      carbs100g:    0.0,
      fat100g:      0.6,
      fiber100g:    0.0,
      sodium100g:   350.0,
    },
    {
      barcode:      '8001234000089',
      name:         'Salmone Fresco Selvaggio',
      calories100g: 206,
      protein100g:  22.0,
      carbs100g:    0.0,
      fat100g:      13.0,
      fiber100g:    0.0,
      sodium100g:   55.0,
    },
    {
      barcode:      '8001234000096',
      name:         'Mandorle Sgusciate Naturali',
      calories100g: 579,
      protein100g:  21.2,
      carbs100g:    9.1,
      fat100g:      49.9,
      fiber100g:    12.5,
      sodium100g:   1.0,
    },
    {
      barcode:      '8001234000102',
      name:         'Yogurt Greco 0% Grassi',
      calories100g: 57,
      protein100g:  10.3,
      carbs100g:    4.0,
      fat100g:      0.2,
      fiber100g:    0.0,
      sodium100g:   40.0,
    },
  ];

  const certifiedMicronutrientsByBarcode: Record<string, Record<string, number>> = {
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

  let foodCount = 0;
  for (const food of certifiedFoods) {
    const micros = certifiedMicronutrientsByBarcode[food.barcode] ?? {};
    const existing = await prisma.foodItem.findFirst({
      where: { barcode: food.barcode, userId: null, deletedAt: null },
      select: { id: true, micronutrients: true },
    });
    if (!existing) {
      await prisma.foodItem.create({
        data: {
          barcode:        food.barcode,
          name:           food.name,
          calories100g:   food.calories100g,
          protein100g:    food.protein100g,
          carbs100g:      food.carbs100g,
          fat100g:        food.fat100g,
          fiber100g:      food.fiber100g,
          sodium100g:     food.sodium100g,
          micronutrients: micros as Prisma.InputJsonValue,
          isVerified:     true,
          source:         'CERTIFIED_SEED',
        },
      });
    } else if (existing.micronutrients === null && Object.keys(micros).length > 0) {
      await prisma.foodItem.update({
        where: { id: existing.id },
        data: { micronutrients: micros as Prisma.InputJsonValue },
      });
    }
    foodCount++;
  }
  console.log(`✅ [Seed] Cibi certificati verificati idempotentemente: ${foodCount}`);

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. CATALOGO ITALIANO CREA / INRAN (100 Alimenti con Micronutrienti JSONB)
  // ─────────────────────────────────────────────────────────────────────────────
  const existingCreaRows = await prisma.foodItem.findMany({
    where: { userId: null, source: 'CREA_INRAN', deletedAt: null },
    select: { id: true, externalId: true, name: true, micronutrients: true },
  });

  const existingByExternalId = new Map(
    existingCreaRows
      .filter((row) => typeof row.externalId === 'string')
      .map((row) => [row.externalId!, row]),
  );

  const missingCrea = CREA_INRAN_FOODS.filter(
    (item) => !existingByExternalId.has(item.externalId),
  );

  if (missingCrea.length > 0) {
    await prisma.foodItem.createMany({
      data: missingCrea.map((item) => ({
        userId: null,
        name: item.name,
        barcode: null,
        calories100g: item.calories100g,
        protein100g: item.protein100g,
        carbs100g: item.carbs100g,
        fat100g: item.fat100g,
        fiber100g: item.fiber100g,
        sodium100g: item.sodium100g,
        servingSizeG: item.servingSizeG,
        micronutrients: item.micronutrients as Prisma.InputJsonValue,
        isVerified: true,
        source: 'CREA_INRAN',
        externalId: item.externalId,
      })),
    });
  }

  let creaBackfilled = 0;
  for (const item of CREA_INRAN_FOODS) {
    const existing = existingByExternalId.get(item.externalId);
    if (existing && existing.micronutrients === null) {
      await prisma.foodItem.update({
        where: { id: existing.id },
        data: { micronutrients: item.micronutrients as Prisma.InputJsonValue },
      });
      creaBackfilled++;
    }
  }

  console.log(
    `✅ [Seed] Catalogo CREA/INRAN verificato (${CREA_INRAN_FOODS.length} totali, ${missingCrea.length} inseriti, ${creaBackfilled} backfill micronutrienti).`,
  );

  console.log('\n🌸 [Seed] Data Seeding HaruKaizen completato con successo!');
}

main()
  .catch((e) => {
    console.error('❌ [Seed] Errore durante il seeding:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

