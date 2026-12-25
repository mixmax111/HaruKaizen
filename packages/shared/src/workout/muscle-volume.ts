/**
 * Motore Dominio Puro — Heatmap Volume Muscolare (Spec A1, Sprint 8)
 *
 * Proprietà:
 * - Zero dipendenze `node:*` (compatibile Node API, Next.js browser, Expo RN Hermes).
 * - 13 gruppi anatomici primari + retrocompatibilità deterministica con 6 macro-categorie legacy.
 * - Conteggio frazionato delle serie (1.0 primario, 0.5 secondario configurabile), esclusione warmup,
 *   deduplicazione primario/secondario, regola unilaterale, precisione decimale interna.
 * - Risoluzione soglie MEV/MAV/MRV a 3 livelli (mesocycle -> user -> system default) e classificazione a 5 stati.
 */

// ─────────────────────────────────────────────────────────────────────────────
// 1. TASSONOMIA ANATOMICA (13 GRUPPI) & MAPPING LEGACY (6 MACRO)
// ─────────────────────────────────────────────────────────────────────────────

export enum AnatomicalMuscleGroup {
  CHEST = 'CHEST',
  LATS = 'LATS',
  UPPER_BACK = 'UPPER_BACK',
  QUADS = 'QUADS',
  HAMSTRINGS = 'HAMSTRINGS',
  GLUTES = 'GLUTES',
  CALVES = 'CALVES',
  FRONT_DELT = 'FRONT_DELT',
  SIDE_DELT = 'SIDE_DELT',
  REAR_DELT = 'REAR_DELT',
  BICEPS = 'BICEPS',
  TRICEPS = 'TRICEPS',
  CORE = 'CORE',
}

export const ANATOMICAL_MUSCLE_GROUPS: readonly AnatomicalMuscleGroup[] = [
  AnatomicalMuscleGroup.CHEST,
  AnatomicalMuscleGroup.LATS,
  AnatomicalMuscleGroup.UPPER_BACK,
  AnatomicalMuscleGroup.QUADS,
  AnatomicalMuscleGroup.HAMSTRINGS,
  AnatomicalMuscleGroup.GLUTES,
  AnatomicalMuscleGroup.CALVES,
  AnatomicalMuscleGroup.FRONT_DELT,
  AnatomicalMuscleGroup.SIDE_DELT,
  AnatomicalMuscleGroup.REAR_DELT,
  AnatomicalMuscleGroup.BICEPS,
  AnatomicalMuscleGroup.TRICEPS,
  AnatomicalMuscleGroup.CORE,
] as const;

export type LegacyMacroCategory =
  | 'CHEST'
  | 'BACK'
  | 'LEGS'
  | 'SHOULDERS'
  | 'ARMS'
  | 'CORE';

export const LEGACY_MACRO_CATEGORIES: readonly LegacyMacroCategory[] = [
  'CHEST',
  'BACK',
  'LEGS',
  'SHOULDERS',
  'ARMS',
  'CORE',
] as const;

export const MUSCLE_TO_LEGACY_MACRO: Record<
  AnatomicalMuscleGroup,
  LegacyMacroCategory
> = {
  [AnatomicalMuscleGroup.CHEST]: 'CHEST',
  [AnatomicalMuscleGroup.LATS]: 'BACK',
  [AnatomicalMuscleGroup.UPPER_BACK]: 'BACK',
  [AnatomicalMuscleGroup.QUADS]: 'LEGS',
  [AnatomicalMuscleGroup.HAMSTRINGS]: 'LEGS',
  [AnatomicalMuscleGroup.GLUTES]: 'LEGS',
  [AnatomicalMuscleGroup.CALVES]: 'LEGS',
  [AnatomicalMuscleGroup.FRONT_DELT]: 'SHOULDERS',
  [AnatomicalMuscleGroup.SIDE_DELT]: 'SHOULDERS',
  [AnatomicalMuscleGroup.REAR_DELT]: 'SHOULDERS',
  [AnatomicalMuscleGroup.BICEPS]: 'ARMS',
  [AnatomicalMuscleGroup.TRICEPS]: 'ARMS',
  [AnatomicalMuscleGroup.CORE]: 'CORE',
};

export const ANATOMICAL_MUSCLE_LABELS_IT: Record<
  AnatomicalMuscleGroup,
  string
> = {
  [AnatomicalMuscleGroup.CHEST]: 'Petto',
  [AnatomicalMuscleGroup.LATS]: 'Dorsali',
  [AnatomicalMuscleGroup.UPPER_BACK]: 'Schiena Alta',
  [AnatomicalMuscleGroup.QUADS]: 'Quadricipiti',
  [AnatomicalMuscleGroup.HAMSTRINGS]: 'Femorali',
  [AnatomicalMuscleGroup.GLUTES]: 'Glutei',
  [AnatomicalMuscleGroup.CALVES]: 'Polpacci',
  [AnatomicalMuscleGroup.FRONT_DELT]: 'Deltoidi Anteriori',
  [AnatomicalMuscleGroup.SIDE_DELT]: 'Deltoidi Laterali',
  [AnatomicalMuscleGroup.REAR_DELT]: 'Deltoidi Posteriori',
  [AnatomicalMuscleGroup.BICEPS]: 'Bicipiti',
  [AnatomicalMuscleGroup.TRICEPS]: 'Tricipiti',
  [AnatomicalMuscleGroup.CORE]: 'Core',
};

export const LEGACY_MACRO_LABELS_IT: Record<LegacyMacroCategory, string> = {
  CHEST: 'Petto',
  BACK: 'Schiena',
  LEGS: 'Gambe',
  SHOULDERS: 'Spalle',
  ARMS: 'Braccia',
  CORE: 'Core',
};

const ANATOMICAL_MUSCLE_GROUP_SET: ReadonlySet<string> = new Set(
  ANATOMICAL_MUSCLE_GROUPS,
);

export function isAnatomicalMuscleGroup(
  val: unknown,
): val is AnatomicalMuscleGroup {
  return typeof val === 'string' && ANATOMICAL_MUSCLE_GROUP_SET.has(val);
}

export function parseAnatomicalMuscleGroup(
  val: unknown,
): AnatomicalMuscleGroup | null {
  if (typeof val !== 'string') return null;
  const normalized = val.trim().toUpperCase();
  return isAnatomicalMuscleGroup(normalized) ? normalized : null;
}

/**
 * Deduplica i gruppi muscolari secondari e rimuove l'eventuale muscolo primario
 * garantendo che lo stesso gruppo non venga mai contato sia come primario sia come secondario.
 */
export function normalizeSecondaryMuscleGroups(
  primary: AnatomicalMuscleGroup | null,
  secondaries?: readonly string[] | null,
): AnatomicalMuscleGroup[] {
  if (!Array.isArray(secondaries) || secondaries.length === 0) {
    return [];
  }

  const seen = new Set<AnatomicalMuscleGroup>();
  const result: AnatomicalMuscleGroup[] = [];

  for (const raw of secondaries) {
    const parsed = parseAnatomicalMuscleGroup(raw);
    if (!parsed) continue;
    if (primary !== null && parsed === primary) continue;
    if (seen.has(parsed)) continue;
    seen.add(parsed);
    result.push(parsed);
  }

  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. MAPPING 58 ESERCIZI SEED & RISOLUTORE LEGACY FALLBACK
// ─────────────────────────────────────────────────────────────────────────────

export interface ExerciseMuscleMapping {
  primaryMuscleGroup: AnatomicalMuscleGroup | null;
  secondaryMuscleGroups: readonly AnatomicalMuscleGroup[];
  isUnilateral: boolean;
}

export interface SeedExerciseMuscleMapping extends ExerciseMuscleMapping {
  id: string;
  name: string;
  category: LegacyMacroCategory | 'CARDIO';
}

export function buildSeedExerciseId(name: string): string {
  return `seed-${name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')}`;
}

interface RawSeedExerciseMappingDef {
  name: string;
  category: LegacyMacroCategory | 'CARDIO';
  primaryMuscleGroup: AnatomicalMuscleGroup | null;
  secondaryMuscleGroups: readonly AnatomicalMuscleGroup[];
  isUnilateral: boolean;
}

const RAW_SEED_EXERCISE_MAPPINGS: readonly RawSeedExerciseMappingDef[] = [
  // --- CHEST (9) ---
  {
    name: 'Panca Piana con Bilanciere',
    category: 'CHEST',
    primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Panca Inclinata con Manubri',
    category: 'CHEST',
    primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Panca Declinata con Bilanciere',
    category: 'CHEST',
    primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Spinte con Manubri su Piana',
    category: 'CHEST',
    primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Croci ai Cavi ad Altezza Spalle',
    category: 'CHEST',
    primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
    secondaryMuscleGroups: [AnatomicalMuscleGroup.FRONT_DELT],
    isUnilateral: false,
  },
  {
    name: 'Croci con Manubri su Panca',
    category: 'CHEST',
    primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
    secondaryMuscleGroups: [AnatomicalMuscleGroup.FRONT_DELT],
    isUnilateral: false,
  },
  {
    name: 'Dip alle Parallele (Chest Dip)',
    category: 'CHEST',
    primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Piegamenti sulle Braccia',
    category: 'CHEST',
    primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.TRICEPS,
      AnatomicalMuscleGroup.CORE,
    ],
    isUnilateral: false,
  },
  {
    name: 'Chest Press a Leva Verticale',
    category: 'CHEST',
    primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ],
    isUnilateral: false,
  },

  // --- BACK (10) ---
  {
    name: 'Stacco da Terra Tradizionale',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.UPPER_BACK,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.HAMSTRINGS,
      AnatomicalMuscleGroup.GLUTES,
      AnatomicalMuscleGroup.LATS,
      AnatomicalMuscleGroup.CORE,
    ],
    isUnilateral: false,
  },
  {
    name: 'Trazioni alla Sbarra (Pull-ups)',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.LATS,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.UPPER_BACK,
      AnatomicalMuscleGroup.BICEPS,
      AnatomicalMuscleGroup.REAR_DELT,
    ],
    isUnilateral: false,
  },
  {
    name: 'Trazioni Presa Supina (Chin-ups)',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.LATS,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.BICEPS,
      AnatomicalMuscleGroup.UPPER_BACK,
    ],
    isUnilateral: false,
  },
  {
    name: 'Rematore con Bilanciere a 45°',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.UPPER_BACK,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.LATS,
      AnatomicalMuscleGroup.REAR_DELT,
      AnatomicalMuscleGroup.BICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Rematore con Manubrio Singolo',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.LATS,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.UPPER_BACK,
      AnatomicalMuscleGroup.REAR_DELT,
      AnatomicalMuscleGroup.BICEPS,
    ],
    isUnilateral: true,
  },
  {
    name: 'Lat Machine al Petto Presa Larga',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.LATS,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.UPPER_BACK,
      AnatomicalMuscleGroup.BICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Pulley Basso al Cavo',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.UPPER_BACK,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.LATS,
      AnatomicalMuscleGroup.REAR_DELT,
      AnatomicalMuscleGroup.BICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'T-Bar Row con Supporto Petto',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.UPPER_BACK,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.LATS,
      AnatomicalMuscleGroup.REAR_DELT,
      AnatomicalMuscleGroup.BICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Face Pull con Corda al Cavo',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.REAR_DELT,
    secondaryMuscleGroups: [AnatomicalMuscleGroup.UPPER_BACK],
    isUnilateral: false,
  },
  {
    name: 'Estensioni Lombari (Hyperextension)',
    category: 'BACK',
    primaryMuscleGroup: AnatomicalMuscleGroup.UPPER_BACK,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.GLUTES,
      AnatomicalMuscleGroup.HAMSTRINGS,
    ],
    isUnilateral: false,
  },

  // --- LEGS (11) ---
  {
    name: 'Squat Posteriore con Bilanciere',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.QUADS,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.GLUTES,
      AnatomicalMuscleGroup.CORE,
    ],
    isUnilateral: false,
  },
  {
    name: 'Front Squat con Bilanciere',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.QUADS,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.GLUTES,
      AnatomicalMuscleGroup.CORE,
      AnatomicalMuscleGroup.UPPER_BACK,
    ],
    isUnilateral: false,
  },
  {
    name: 'Leg Press a 45°',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.QUADS,
    secondaryMuscleGroups: [AnatomicalMuscleGroup.GLUTES],
    isUnilateral: false,
  },
  {
    name: 'Affondi Camminati con Manubri',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.QUADS,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.GLUTES,
      AnatomicalMuscleGroup.HAMSTRINGS,
    ],
    isUnilateral: true,
  },
  {
    name: 'Stacco Rumeno con Bilanciere',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.HAMSTRINGS,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.GLUTES,
      AnatomicalMuscleGroup.UPPER_BACK,
    ],
    isUnilateral: false,
  },
  {
    name: 'Squat Bulgaro con Manubri',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.QUADS,
    secondaryMuscleGroups: [AnatomicalMuscleGroup.GLUTES],
    isUnilateral: true,
  },
  {
    name: 'Hip Thrust con Bilanciere',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.GLUTES,
    secondaryMuscleGroups: [AnatomicalMuscleGroup.HAMSTRINGS],
    isUnilateral: false,
  },
  {
    name: 'Leg Curl Sdraiato (Femorali)',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.HAMSTRINGS,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Leg Extension (Quadricipiti)',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.QUADS,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Calf Raise in Piedi alla Macchina',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.CALVES,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Hack Squat Machine',
    category: 'LEGS',
    primaryMuscleGroup: AnatomicalMuscleGroup.QUADS,
    secondaryMuscleGroups: [AnatomicalMuscleGroup.GLUTES],
    isUnilateral: false,
  },

  // --- SHOULDERS (8) ---
  {
    name: 'Military Press con Bilanciere',
    category: 'SHOULDERS',
    primaryMuscleGroup: AnatomicalMuscleGroup.FRONT_DELT,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.SIDE_DELT,
      AnatomicalMuscleGroup.TRICEPS,
      AnatomicalMuscleGroup.CORE,
    ],
    isUnilateral: false,
  },
  {
    name: 'Lento Avanti con Manubri da Seduti',
    category: 'SHOULDERS',
    primaryMuscleGroup: AnatomicalMuscleGroup.FRONT_DELT,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.SIDE_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Alzate Laterali con Manubri',
    category: 'SHOULDERS',
    primaryMuscleGroup: AnatomicalMuscleGroup.SIDE_DELT,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Alzate Laterali al Cavo Singolo',
    category: 'SHOULDERS',
    primaryMuscleGroup: AnatomicalMuscleGroup.SIDE_DELT,
    secondaryMuscleGroups: [],
    isUnilateral: true,
  },
  {
    name: 'Alzate Posteriori a 90° (Deltoidi Post)',
    category: 'SHOULDERS',
    primaryMuscleGroup: AnatomicalMuscleGroup.REAR_DELT,
    secondaryMuscleGroups: [AnatomicalMuscleGroup.UPPER_BACK],
    isUnilateral: false,
  },
  {
    name: 'Tirate al Mento con Bilanciere',
    category: 'SHOULDERS',
    primaryMuscleGroup: AnatomicalMuscleGroup.SIDE_DELT,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.UPPER_BACK,
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.BICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Arnold Press con Manubri',
    category: 'SHOULDERS',
    primaryMuscleGroup: AnatomicalMuscleGroup.FRONT_DELT,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.SIDE_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ],
    isUnilateral: false,
  },
  {
    name: 'Shoulder Press Isolatela Macchina',
    category: 'SHOULDERS',
    primaryMuscleGroup: AnatomicalMuscleGroup.FRONT_DELT,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.SIDE_DELT,
      AnatomicalMuscleGroup.TRICEPS,
    ],
    isUnilateral: false,
  },

  // --- ARMS (10) ---
  {
    name: 'Curl con Bilanciere Sagomato EZ',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.BICEPS,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Curl Alternato con Manubri in Piedi',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.BICEPS,
    secondaryMuscleGroups: [],
    isUnilateral: true,
  },
  {
    name: 'Hammer Curl con Manubri',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.BICEPS,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Curl su Panca Scott',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.BICEPS,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Curl ai Cavi con Barra Dritta',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.BICEPS,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Pushdown Tricipiti con Corda ai Cavi',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.TRICEPS,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'French Press su Panca con Bilanciere EZ',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.TRICEPS,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Dip tra Panche per Tricipiti',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.TRICEPS,
    secondaryMuscleGroups: [
      AnatomicalMuscleGroup.FRONT_DELT,
      AnatomicalMuscleGroup.CHEST,
    ],
    isUnilateral: false,
  },
  {
    name: 'Estensioni Tricipiti con Manubrio dietro la Nuca',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.TRICEPS,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Kickback per Tricipiti al Cavo',
    category: 'ARMS',
    primaryMuscleGroup: AnatomicalMuscleGroup.TRICEPS,
    secondaryMuscleGroups: [],
    isUnilateral: true,
  },

  // --- CORE (6) ---
  {
    name: 'Crunch a Terra a Gambe Flesse',
    category: 'CORE',
    primaryMuscleGroup: AnatomicalMuscleGroup.CORE,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Plank Isometrico su Gomiti',
    category: 'CORE',
    primaryMuscleGroup: AnatomicalMuscleGroup.CORE,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Hanging Leg Raise alla Sbarra',
    category: 'CORE',
    primaryMuscleGroup: AnatomicalMuscleGroup.CORE,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Russian Twist a Corpo Libero',
    category: 'CORE',
    primaryMuscleGroup: AnatomicalMuscleGroup.CORE,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Ab Wheel Rollout con Ruota',
    category: 'CORE',
    primaryMuscleGroup: AnatomicalMuscleGroup.CORE,
    secondaryMuscleGroups: [AnatomicalMuscleGroup.LATS],
    isUnilateral: false,
  },
  {
    name: 'Woodchopper ai Cavi Diagonale',
    category: 'CORE',
    primaryMuscleGroup: AnatomicalMuscleGroup.CORE,
    secondaryMuscleGroups: [],
    isUnilateral: true,
  },

  // --- CARDIO (4) ---
  {
    name: 'Corsa su Tapis Roulant',
    category: 'CARDIO',
    primaryMuscleGroup: null,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Vogatore Indoor (Rowing)',
    category: 'CARDIO',
    primaryMuscleGroup: null,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Cyclette Stazionaria ad Intervalli',
    category: 'CARDIO',
    primaryMuscleGroup: null,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
  {
    name: 'Salto della Corda Continuo',
    category: 'CARDIO',
    primaryMuscleGroup: null,
    secondaryMuscleGroups: [],
    isUnilateral: false,
  },
];

const _seedMap: Record<string, SeedExerciseMuscleMapping> = {};
const _seedNameMap: Record<string, SeedExerciseMuscleMapping> = {};

for (const raw of RAW_SEED_EXERCISE_MAPPINGS) {
  const id = buildSeedExerciseId(raw.name);
  const entry: SeedExerciseMuscleMapping = {
    id,
    name: raw.name,
    category: raw.category,
    primaryMuscleGroup: raw.primaryMuscleGroup,
    secondaryMuscleGroups: normalizeSecondaryMuscleGroups(
      raw.primaryMuscleGroup,
      raw.secondaryMuscleGroups,
    ),
    isUnilateral: raw.isUnilateral,
  };
  _seedMap[id] = entry;
  _seedNameMap[raw.name.trim().toLowerCase()] = entry;
}

export const SEED_EXERCISE_MUSCLE_MAP: Readonly<
  Record<string, SeedExerciseMuscleMapping>
> = _seedMap;

export function findSeedExerciseMuscles(
  id?: string | null,
  name?: string | null,
): SeedExerciseMuscleMapping | null {
  if (typeof id === 'string') {
    const cleanId = id.trim();
    if (cleanId && cleanId in SEED_EXERCISE_MUSCLE_MAP) {
      return SEED_EXERCISE_MUSCLE_MAP[cleanId];
    }
  }

  if (typeof name === 'string') {
    const cleanName = name.trim();
    if (cleanName) {
      const byExactName = _seedNameMap[cleanName.toLowerCase()];
      if (byExactName) {
        return byExactName;
      }
      const derivedId = buildSeedExerciseId(cleanName);
      if (derivedId in SEED_EXERCISE_MUSCLE_MAP) {
        return SEED_EXERCISE_MUSCLE_MAP[derivedId];
      }
    }
  }

  return null;
}

function inferUnilateralFromName(name?: string | null): boolean {
  if (typeof name !== 'string' || !name.trim()) return false;
  const lower = name.toLowerCase();
  return (
    lower.includes('singol') ||
    lower.includes('unilateral') ||
    lower.includes('single') ||
    lower.includes('alternat') ||
    lower.includes('bulgar') ||
    lower.includes('affond') ||
    lower.includes('lunge') ||
    lower.includes('kickback') ||
    lower.includes('woodchopper')
  );
}

function inferMusclesFromKeywordsAndCategory(
  name?: string | null,
  category?: string | null,
): AnatomicalMuscleGroup | null {
  const normalizedCategory =
    typeof category === 'string' ? category.trim().toUpperCase() : '';
  if (normalizedCategory === 'CARDIO') {
    return null;
  }

  const lower = typeof name === 'string' ? name.toLowerCase() : '';

  if (lower) {
    if (
      lower.includes('face pull') ||
      lower.includes('posteriori') ||
      lower.includes('rear delt') ||
      lower.includes('reverse fly')
    ) {
      return AnatomicalMuscleGroup.REAR_DELT;
    }
    if (
      lower.includes('alzate laterali') ||
      lower.includes('lateral raise') ||
      lower.includes('tirate al mento') ||
      lower.includes('upright row')
    ) {
      return AnatomicalMuscleGroup.SIDE_DELT;
    }
    if (
      lower.includes('military') ||
      lower.includes('lento avanti') ||
      lower.includes('arnold') ||
      lower.includes('shoulder press') ||
      lower.includes('overhead press')
    ) {
      return AnatomicalMuscleGroup.FRONT_DELT;
    }
    if (
      lower.includes('tricipit') ||
      lower.includes('tricep') ||
      lower.includes('pushdown') ||
      lower.includes('french press') ||
      lower.includes('skull') ||
      lower.includes('kickback')
    ) {
      return AnatomicalMuscleGroup.TRICEPS;
    }
    if (
      lower.includes('leg curl') ||
      lower.includes('femorali') ||
      lower.includes('rumeno') ||
      lower.includes('romanian') ||
      lower.includes('rdl') ||
      lower.includes('hamstring')
    ) {
      return AnatomicalMuscleGroup.HAMSTRINGS;
    }
    if (lower.includes('bicipit') || lower.includes('bicep') || lower.includes('curl')) {
      return AnatomicalMuscleGroup.BICEPS;
    }
    if (
      lower.includes('hip thrust') ||
      lower.includes('glute') ||
      lower.includes('ponte glutei')
    ) {
      return AnatomicalMuscleGroup.GLUTES;
    }
    if (lower.includes('calf') || lower.includes('polpacc')) {
      return AnatomicalMuscleGroup.CALVES;
    }
    if (
      lower.includes('squat') ||
      lower.includes('leg press') ||
      lower.includes('leg ext') ||
      lower.includes('quadricipit') ||
      lower.includes('affond') ||
      lower.includes('lunge')
    ) {
      return AnatomicalMuscleGroup.QUADS;
    }
    if (
      lower.includes('lat machine') ||
      lower.includes('trazioni') ||
      lower.includes('pull-up') ||
      lower.includes('chin-up') ||
      lower.includes('pullup') ||
      lower.includes('pulldown')
    ) {
      return AnatomicalMuscleGroup.LATS;
    }
    if (
      lower.includes('rematore') ||
      lower.includes('pulley') ||
      lower.includes('row') ||
      lower.includes('stacco') ||
      lower.includes('deadlift') ||
      lower.includes('lombari') ||
      lower.includes('hyperextension')
    ) {
      return AnatomicalMuscleGroup.UPPER_BACK;
    }
    if (
      lower.includes('panca') ||
      lower.includes('croci') ||
      lower.includes('chest') ||
      lower.includes('piegamenti') ||
      lower.includes('push-up') ||
      lower.includes('pushup') ||
      lower.includes('bench')
    ) {
      return AnatomicalMuscleGroup.CHEST;
    }
    if (
      lower.includes('crunch') ||
      lower.includes('plank') ||
      lower.includes('addominal') ||
      lower.includes('ab wheel') ||
      lower.includes('leg raise') ||
      lower.includes('russian twist') ||
      lower.includes('woodchopper')
    ) {
      return AnatomicalMuscleGroup.CORE;
    }
  }

  switch (normalizedCategory) {
    case 'CHEST':
      return AnatomicalMuscleGroup.CHEST;
    case 'BACK':
      return AnatomicalMuscleGroup.LATS;
    case 'LEGS':
      return AnatomicalMuscleGroup.QUADS;
    case 'SHOULDERS':
      return AnatomicalMuscleGroup.FRONT_DELT;
    case 'ARMS':
      return AnatomicalMuscleGroup.BICEPS;
    case 'CORE':
      return AnatomicalMuscleGroup.CORE;
    default:
      return null;
  }
}

export interface ResolveExerciseMusclesInput {
  id?: string | null;
  name?: string | null;
  category?: string | null;
  primaryMuscleGroup?: string | null;
  secondaryMuscleGroups?: readonly string[] | null;
  isUnilateral?: boolean | null;
}

export interface ResolvedExerciseMuscles {
  primaryMuscleGroup: AnatomicalMuscleGroup | null;
  secondaryMuscleGroups: AnatomicalMuscleGroup[];
  isUnilateral: boolean;
}

/**
 * Risolve i gruppi muscolari di un esercizio dando priorità alle colonne anatomiche esplicite,
 * poi al mapping canonico dei 58 esercizi seed (per ID o nome), e infine al fallback deterministico
 * su keyword + categoria legacy (restituendo `null` per `CARDIO`).
 */
export function resolveExerciseMuscles(
  input: ResolveExerciseMusclesInput,
): ResolvedExerciseMuscles {
  const seedMatch = findSeedExerciseMuscles(input.id, input.name);
  const explicitPrimary = parseAnatomicalMuscleGroup(input.primaryMuscleGroup);

  if (explicitPrimary !== null) {
    const rawSecondaries =
      input.secondaryMuscleGroups !== undefined &&
      input.secondaryMuscleGroups !== null
        ? input.secondaryMuscleGroups
        : seedMatch?.secondaryMuscleGroups ?? [];
    return {
      primaryMuscleGroup: explicitPrimary,
      secondaryMuscleGroups: normalizeSecondaryMuscleGroups(
        explicitPrimary,
        rawSecondaries,
      ),
      isUnilateral:
        typeof input.isUnilateral === 'boolean'
          ? input.isUnilateral
          : seedMatch?.isUnilateral ?? inferUnilateralFromName(input.name),
    };
  }

  if (seedMatch) {
    if (seedMatch.primaryMuscleGroup === null) {
      return {
        primaryMuscleGroup: null,
        secondaryMuscleGroups: [],
        isUnilateral:
          typeof input.isUnilateral === 'boolean'
            ? input.isUnilateral
            : seedMatch.isUnilateral,
      };
    }

    const rawSecondaries =
      input.secondaryMuscleGroups !== undefined &&
      input.secondaryMuscleGroups !== null
        ? input.secondaryMuscleGroups
        : seedMatch.secondaryMuscleGroups;

    return {
      primaryMuscleGroup: seedMatch.primaryMuscleGroup,
      secondaryMuscleGroups: normalizeSecondaryMuscleGroups(
        seedMatch.primaryMuscleGroup,
        rawSecondaries,
      ),
      isUnilateral:
        typeof input.isUnilateral === 'boolean'
          ? input.isUnilateral
          : seedMatch.isUnilateral,
    };
  }

  const fallbackPrimary = inferMusclesFromKeywordsAndCategory(
    input.name,
    input.category,
  );
  if (fallbackPrimary === null) {
    return {
      primaryMuscleGroup: null,
      secondaryMuscleGroups: [],
      isUnilateral:
        typeof input.isUnilateral === 'boolean'
          ? input.isUnilateral
          : false,
    };
  }

  return {
    primaryMuscleGroup: fallbackPrimary,
    secondaryMuscleGroups: normalizeSecondaryMuscleGroups(
      fallbackPrimary,
      input.secondaryMuscleGroups,
    ),
    isUnilateral:
      typeof input.isUnilateral === 'boolean'
        ? input.isUnilateral
        : inferUnilateralFromName(input.name),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. SOGLIE MEV / MAV / MRV A 3 LIVELLI & VALIDAZIONE
// ─────────────────────────────────────────────────────────────────────────────

export interface MuscleVolumeThresholdValues {
  mev: number;
  mavMin: number;
  mavMax: number;
  mrv: number;
}

export interface MuscleVolumeThresholdOverride {
  mev?: number | null;
  mavMin?: number | null;
  mavMax?: number | null;
  mrv?: number | null;
}

export type ThresholdResolutionSource = 'MESOCYCLE' | 'USER' | 'DEFAULT';

export type ThresholdFieldSources = Record<
  keyof MuscleVolumeThresholdValues,
  ThresholdResolutionSource
>;

export interface ResolvedMuscleVolumeThresholds {
  values: MuscleVolumeThresholdValues;
  source: ThresholdResolutionSource;
  fieldSources: ThresholdFieldSources;
}

export const DEFAULT_MUSCLE_VOLUME_THRESHOLDS: Readonly<
  Record<AnatomicalMuscleGroup, MuscleVolumeThresholdValues>
> = {
  [AnatomicalMuscleGroup.CHEST]: { mev: 8, mavMin: 12, mavMax: 20, mrv: 22 },
  [AnatomicalMuscleGroup.LATS]: { mev: 10, mavMin: 12, mavMax: 20, mrv: 25 },
  [AnatomicalMuscleGroup.UPPER_BACK]: { mev: 8, mavMin: 12, mavMax: 20, mrv: 25 },
  [AnatomicalMuscleGroup.QUADS]: { mev: 8, mavMin: 12, mavMax: 18, mrv: 20 },
  [AnatomicalMuscleGroup.HAMSTRINGS]: { mev: 6, mavMin: 10, mavMax: 16, mrv: 20 },
  [AnatomicalMuscleGroup.GLUTES]: { mev: 4, mavMin: 8, mavMax: 14, mrv: 16 },
  [AnatomicalMuscleGroup.CALVES]: { mev: 8, mavMin: 12, mavMax: 16, mrv: 20 },
  [AnatomicalMuscleGroup.FRONT_DELT]: { mev: 4, mavMin: 6, mavMax: 12, mrv: 16 },
  [AnatomicalMuscleGroup.SIDE_DELT]: { mev: 8, mavMin: 16, mavMax: 22, mrv: 26 },
  [AnatomicalMuscleGroup.REAR_DELT]: { mev: 6, mavMin: 12, mavMax: 18, mrv: 22 },
  [AnatomicalMuscleGroup.BICEPS]: { mev: 8, mavMin: 12, mavMax: 18, mrv: 22 },
  [AnatomicalMuscleGroup.TRICEPS]: { mev: 6, mavMin: 10, mavMax: 14, mrv: 18 },
  [AnatomicalMuscleGroup.CORE]: { mev: 6, mavMin: 10, mavMax: 16, mrv: 20 },
};

export interface ThresholdValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateMuscleVolumeThresholds(
  values: MuscleVolumeThresholdValues,
): ThresholdValidationResult {
  const errors: string[] = [];
  const { mev, mavMin, mavMax, mrv } = values;

  const isValidNum = (n: unknown): n is number =>
    typeof n === 'number' && Number.isFinite(n);

  if (!isValidNum(mev)) errors.push('MEV deve essere un numero finito.');
  if (!isValidNum(mavMin)) errors.push('MAV min deve essere un numero finito.');
  if (!isValidNum(mavMax)) errors.push('MAV max deve essere un numero finito.');
  if (!isValidNum(mrv)) errors.push('MRV deve essere un numero finito.');

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  if (mev < 0) {
    errors.push('MEV deve essere >= 0.');
  }
  if (mev > mavMin) {
    errors.push('MEV deve essere <= MAV min.');
  }
  if (mavMin > mavMax) {
    errors.push('MAV min deve essere <= MAV max.');
  }
  if (mavMax > mrv) {
    errors.push('MAV max deve essere <= MRV.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function pickFiniteThresholdField(
  mesocycleVal: number | null | undefined,
  userVal: number | null | undefined,
  defaultVal: number,
): { value: number; source: ThresholdResolutionSource } {
  if (typeof mesocycleVal === 'number' && Number.isFinite(mesocycleVal)) {
    return { value: mesocycleVal, source: 'MESOCYCLE' };
  }
  if (typeof userVal === 'number' && Number.isFinite(userVal)) {
    return { value: userVal, source: 'USER' };
  }
  return { value: defaultVal, source: 'DEFAULT' };
}

/**
 * Risolve le soglie per un gruppo anatomico con fallback per singolo campo:
 * mesocycleOverride -> userOverride -> DEFAULT_MUSCLE_VOLUME_THRESHOLDS.
 */
export function resolveMuscleVolumeThresholds(
  muscleGroup: AnatomicalMuscleGroup,
  userOverride?: MuscleVolumeThresholdOverride | null,
  mesocycleOverride?: MuscleVolumeThresholdOverride | null,
): ResolvedMuscleVolumeThresholds {
  const defaults = DEFAULT_MUSCLE_VOLUME_THRESHOLDS[muscleGroup];

  const mevRes = pickFiniteThresholdField(
    mesocycleOverride?.mev,
    userOverride?.mev,
    defaults.mev,
  );
  const mavMinRes = pickFiniteThresholdField(
    mesocycleOverride?.mavMin,
    userOverride?.mavMin,
    defaults.mavMin,
  );
  const mavMaxRes = pickFiniteThresholdField(
    mesocycleOverride?.mavMax,
    userOverride?.mavMax,
    defaults.mavMax,
  );
  const mrvRes = pickFiniteThresholdField(
    mesocycleOverride?.mrv,
    userOverride?.mrv,
    defaults.mrv,
  );

  const fieldSources: ThresholdFieldSources = {
    mev: mevRes.source,
    mavMin: mavMinRes.source,
    mavMax: mavMaxRes.source,
    mrv: mrvRes.source,
  };

  const sources = Object.values(fieldSources);
  let source: ThresholdResolutionSource = 'DEFAULT';
  if (sources.includes('MESOCYCLE')) {
    source = 'MESOCYCLE';
  } else if (sources.includes('USER')) {
    source = 'USER';
  }

  return {
    values: {
      mev: mevRes.value,
      mavMin: mavMinRes.value,
      mavMax: mavMaxRes.value,
      mrv: mrvRes.value,
    },
    source,
    fieldSources,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. CLASSIFICAZIONE A 5 STATI & MOTORE DI AGGREGAZIONE VOLUME FRAZIONATO
// ─────────────────────────────────────────────────────────────────────────────

export enum MuscleVolumeStatus {
  NO_DATA = 'NO_DATA',
  BELOW_MEV = 'BELOW_MEV',
  OPTIMAL_MAV = 'OPTIMAL_MAV',
  APPROACHING_MRV = 'APPROACHING_MRV',
  OVER_MRV = 'OVER_MRV',
}

export interface MuscleVolumeClassification {
  status: MuscleVolumeStatus;
  inIdealMavRange: boolean;
  isZeroVolumeWithSessions: boolean;
}

export function classifyMuscleVolumeStatus(
  effectiveSets: number,
  totalValidWorkingSetsInPeriod: number,
  thresholds: MuscleVolumeThresholdValues,
): MuscleVolumeClassification {
  if (totalValidWorkingSetsInPeriod <= 0) {
    return {
      status: MuscleVolumeStatus.NO_DATA,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: false,
    };
  }

  if (effectiveSets < thresholds.mev) {
    return {
      status: MuscleVolumeStatus.BELOW_MEV,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: effectiveSets === 0,
    };
  }

  if (effectiveSets <= thresholds.mavMax) {
    return {
      status: MuscleVolumeStatus.OPTIMAL_MAV,
      inIdealMavRange:
        effectiveSets >= thresholds.mavMin &&
        effectiveSets <= thresholds.mavMax,
      isZeroVolumeWithSessions: false,
    };
  }

  if (effectiveSets <= thresholds.mrv) {
    return {
      status: MuscleVolumeStatus.APPROACHING_MRV,
      inIdealMavRange: false,
      isZeroVolumeWithSessions: false,
    };
  }

  return {
    status: MuscleVolumeStatus.OVER_MRV,
    inIdealMavRange: false,
    isZeroVolumeWithSessions: false,
  };
}

export interface HeatmapSetInput {
  setType?: string | null;
  isWarmup?: boolean | null;
  repsCompleted?: number | null;
  weightKg?: number | null;
  isCompleted?: boolean | null;
}

export interface HeatmapExerciseInput {
  exerciseId?: string | null;
  exerciseName?: string | null;
  category?: string | null;
  primaryMuscleGroup?: string | null;
  secondaryMuscleGroups?: readonly string[] | null;
  isUnilateral?: boolean | null;
  isSkipped?: boolean | null;
  sets: readonly HeatmapSetInput[];
}

export interface HeatmapSessionInput {
  logId?: string | null;
  exercises: readonly HeatmapExerciseInput[];
}

export interface CalculateMuscleVolumeHeatmapInput {
  sessions: readonly HeatmapSessionInput[];
  secondaryWeight?: number;
  unilateralDoubleCountOverride?: boolean;
  userThresholds?:
    | Partial<
        Record<AnatomicalMuscleGroup, MuscleVolumeThresholdOverride | null>
      >
    | null;
  mesocycleThresholds?:
    | Partial<
        Record<AnatomicalMuscleGroup, MuscleVolumeThresholdOverride | null>
      >
    | null;
  weeksDivisor?: number;
}

export interface MuscleVolumeBreakdownItem {
  exerciseId: string | null;
  exerciseName: string;
  role: 'PRIMARY' | 'SECONDARY';
  rawSets: number;
  weight: number;
  contribution: number;
}

export interface MuscleVolumeHeatmapEntry {
  muscleGroup: AnatomicalMuscleGroup;
  labelIt: string;
  legacyMacroCategory: LegacyMacroCategory;
  effectiveSets: number;
  primarySets: number;
  secondarySets: number;
  thresholds: MuscleVolumeThresholdValues;
  thresholdSource: ThresholdResolutionSource;
  fieldSources: ThresholdFieldSources;
  status: MuscleVolumeStatus;
  inIdealMavRange: boolean;
  isZeroVolumeWithSessions: boolean;
  breakdown: MuscleVolumeBreakdownItem[];
}

export interface LegacyMacroVolumeSummary {
  macroCategory: LegacyMacroCategory;
  labelIt: string;
  effectiveSets: number;
  primarySets: number;
  secondarySets: number;
  muscles: AnatomicalMuscleGroup[];
}

export interface MuscleVolumePeriodStats {
  totalSessions: number;
  totalValidWorkingSets: number;
  warmupSetsExcluded: number;
}

export interface MuscleVolumeHeatmapResult {
  muscles: MuscleVolumeHeatmapEntry[];
  macroSummary: LegacyMacroVolumeSummary[];
  periodStats: MuscleVolumePeriodStats;
}

function isWarmupSet(set: HeatmapSetInput): boolean {
  if (set.isWarmup === true) return true;
  const normalizedType = String(set.setType ?? '')
    .trim()
    .toUpperCase();
  return normalizedType === 'WARMUP';
}

interface MutableMuscleAccumulator {
  primarySets: number;
  secondarySets: number;
  breakdownMap: Map<string, MuscleVolumeBreakdownItem>;
}

/**
 * Calcola la heatmap completa del volume muscolare sui 13 gruppi anatomici
 * + riepilogo sulle 6 macro-categorie legacy.
 */
export function calculateMuscleVolumeHeatmap(
  input: CalculateMuscleVolumeHeatmapInput,
): MuscleVolumeHeatmapResult {
  const sessions = Array.isArray(input.sessions) ? input.sessions : [];
  const rawSecondaryWeight = input.secondaryWeight;
  const secondaryWeight =
    typeof rawSecondaryWeight === 'number' &&
    Number.isFinite(rawSecondaryWeight) &&
    rawSecondaryWeight >= 0
      ? rawSecondaryWeight
      : 0.5;
  const unilateralMultiplier =
    input.unilateralDoubleCountOverride === true ? 2 : 1;
  const rawDivisor = input.weeksDivisor;
  const divisor =
    typeof rawDivisor === 'number' &&
    Number.isFinite(rawDivisor) &&
    rawDivisor > 0
      ? rawDivisor
      : 1;

  const accumulators = new Map<AnatomicalMuscleGroup, MutableMuscleAccumulator>();
  for (const muscle of ANATOMICAL_MUSCLE_GROUPS) {
    accumulators.set(muscle, {
      primarySets: 0,
      secondarySets: 0,
      breakdownMap: new Map(),
    });
  }

  let totalValidWorkingSets = 0;
  let warmupSetsExcluded = 0;

  const addContribution = (
    muscle: AnatomicalMuscleGroup,
    role: 'PRIMARY' | 'SECONDARY',
    exerciseId: string | null,
    exerciseName: string,
    rawSets: number,
    weight: number,
  ) => {
    const acc = accumulators.get(muscle);
    if (!acc) return;

    const contribution = rawSets * weight;
    if (role === 'PRIMARY') {
      acc.primarySets += contribution;
    } else {
      acc.secondarySets += contribution;
    }

    const key = `${exerciseId ?? ''}::${exerciseName}::${role}::${weight}`;
    const existing = acc.breakdownMap.get(key);
    if (existing) {
      existing.rawSets += rawSets;
      existing.contribution += contribution;
    } else {
      acc.breakdownMap.set(key, {
        exerciseId,
        exerciseName,
        role,
        rawSets,
        weight,
        contribution,
      });
    }
  };

  for (const session of sessions) {
    const exercises = Array.isArray(session.exercises)
      ? session.exercises
      : [];

    for (const exercise of exercises) {
      if (exercise.isSkipped === true) {
        continue;
      }

      const sets = Array.isArray(exercise.sets) ? exercise.sets : [];
      let exerciseValidWorkingSets = 0;

      for (const set of sets) {
        if (set.isCompleted === false) {
          continue;
        }
        if (isWarmupSet(set)) {
          warmupSetsExcluded += 1;
          continue;
        }
        exerciseValidWorkingSets += 1;
      }

      if (exerciseValidWorkingSets === 0) {
        continue;
      }

      const resolvedMuscles = resolveExerciseMuscles({
        id: exercise.exerciseId,
        name: exercise.exerciseName,
        category: exercise.category,
        primaryMuscleGroup: exercise.primaryMuscleGroup,
        secondaryMuscleGroups: exercise.secondaryMuscleGroups,
        isUnilateral: exercise.isUnilateral,
      });

      if (resolvedMuscles.primaryMuscleGroup === null) {
        continue;
      }

      totalValidWorkingSets += exerciseValidWorkingSets;

      const rawSets = resolvedMuscles.isUnilateral
        ? exerciseValidWorkingSets * unilateralMultiplier
        : exerciseValidWorkingSets;

      const exerciseId =
        typeof exercise.exerciseId === 'string' && exercise.exerciseId.trim()
          ? exercise.exerciseId.trim()
          : null;
      const exerciseName =
        typeof exercise.exerciseName === 'string' &&
        exercise.exerciseName.trim()
          ? exercise.exerciseName.trim()
          : 'Esercizio';

      const primaryWeight = 1.0 / divisor;
      addContribution(
        resolvedMuscles.primaryMuscleGroup,
        'PRIMARY',
        exerciseId,
        exerciseName,
        rawSets,
        primaryWeight,
      );

      const effectiveSecondaryWeight = secondaryWeight / divisor;
      if (effectiveSecondaryWeight > 0) {
        for (const secondaryMuscle of resolvedMuscles.secondaryMuscleGroups) {
          addContribution(
            secondaryMuscle,
            'SECONDARY',
            exerciseId,
            exerciseName,
            rawSets,
            effectiveSecondaryWeight,
          );
        }
      }
    }
  }

  const muscles: MuscleVolumeHeatmapEntry[] = ANATOMICAL_MUSCLE_GROUPS.map(
    (muscleGroup) => {
      const acc = accumulators.get(muscleGroup)!;
      const primarySets = acc.primarySets;
      const secondarySets = acc.secondarySets;
      const effectiveSets = primarySets + secondarySets;

      const resolvedThresholds = resolveMuscleVolumeThresholds(
        muscleGroup,
        input.userThresholds?.[muscleGroup] ?? null,
        input.mesocycleThresholds?.[muscleGroup] ?? null,
      );

      const classification = classifyMuscleVolumeStatus(
        effectiveSets,
        totalValidWorkingSets,
        resolvedThresholds.values,
      );

      return {
        muscleGroup,
        labelIt: ANATOMICAL_MUSCLE_LABELS_IT[muscleGroup],
        legacyMacroCategory: MUSCLE_TO_LEGACY_MACRO[muscleGroup],
        effectiveSets,
        primarySets,
        secondarySets,
        thresholds: resolvedThresholds.values,
        thresholdSource: resolvedThresholds.source,
        fieldSources: resolvedThresholds.fieldSources,
        status: classification.status,
        inIdealMavRange: classification.inIdealMavRange,
        isZeroVolumeWithSessions: classification.isZeroVolumeWithSessions,
        breakdown: Array.from(acc.breakdownMap.values()),
      };
    },
  );

  const macroSummary: LegacyMacroVolumeSummary[] = LEGACY_MACRO_CATEGORIES.map(
    (macroCategory) => {
      const matchingEntries = muscles.filter(
        (m) => m.legacyMacroCategory === macroCategory,
      );
      return {
        macroCategory,
        labelIt: LEGACY_MACRO_LABELS_IT[macroCategory],
        effectiveSets: matchingEntries.reduce(
          (sum, m) => sum + m.effectiveSets,
          0,
        ),
        primarySets: matchingEntries.reduce((sum, m) => sum + m.primarySets, 0),
        secondarySets: matchingEntries.reduce(
          (sum, m) => sum + m.secondarySets,
          0,
        ),
        muscles: matchingEntries.map((m) => m.muscleGroup),
      };
    },
  );

  return {
    muscles,
    macroSummary,
    periodStats: {
      totalSessions: sessions.length,
      totalValidWorkingSets,
      warmupSetsExcluded,
    },
  };
}
