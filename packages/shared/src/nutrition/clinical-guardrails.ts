import { calculateAge } from './age.js';
import { PHYSIOLOGICAL_LIMITS } from './tdee-engine.js';

export const PERSISTENT_MEDICAL_DISCLAIMER_IT =
  'HaruKaizen è uno strumento informativo di tracciamento fitness e nutrizione, non fornisce diagnosi né prescrizioni mediche. Consulta un medico o nutrizionista prima di modifiche dietetiche rilevanti.';

export interface ClinicalGuardrailsInput {
  sex?: string | null;
  heightCm?: number | null;
  weightKg?: number | null;
  targetKcal?: number | null;
  birthDate?: Date | string | null;
  age?: number | null;
  isUnderage?: boolean | null;
  isPregnant?: boolean | null;
  isLactating?: boolean | null;
  targetMode?: 'AUTO' | 'MANUAL' | string | null;
}

export interface ClinicalGuardrailsResult {
  bmi: number | null;
  isUnderage: boolean;
  isPregnant: boolean;
  isLactating: boolean;
  isSpecialGroup: boolean;
  minSafeFloorKcal: number;
  isBelowCaloricFloor: boolean;
  blockPrescriptiveDeficit: boolean;
  requiresClinicalWarning: boolean;
  warningReasons: string[];
}

export function getMinSafeCaloricFloorKcal(sex?: string | null): number {
  return sex === 'M'
    ? PHYSIOLOGICAL_LIMITS.MIN_CALORIC_FLOOR_MALE
    : PHYSIOLOGICAL_LIMITS.MIN_CALORIC_FLOOR_FEMALE;
}

/**
 * Valutazione deterministica condivisa (API, Web, Mobile) delle guardie cliniche.
 * Utilizzata prima delle invocazioni AI Coach e per avvisi in modalità manuale.
 */
export function evaluateClinicalGuardrails(
  input: ClinicalGuardrailsInput,
): ClinicalGuardrailsResult {
  const warningReasons: string[] = [];
  let bmi: number | null = null;
  let isUnderweight = false;

  if (
    typeof input.heightCm === 'number' &&
    Number.isFinite(input.heightCm) &&
    input.heightCm > 0 &&
    typeof input.weightKg === 'number' &&
    Number.isFinite(input.weightKg) &&
    input.weightKg > 0
  ) {
    const heightM = input.heightCm / 100;
    bmi = Number((input.weightKg / (heightM * heightM)).toFixed(1));
    if (bmi < 18.5) {
      isUnderweight = true;
      warningReasons.push(
        `Indice di Massa Corporea (BMI = ${bmi}) sotto la soglia di sicurezza di 18.5 (sottopeso). Rischio clinico per protocolli restrittivi.`,
      );
    }
  }

  let isUnderage = Boolean(input.isUnderage);
  if (!isUnderage && typeof input.age === 'number' && Number.isFinite(input.age)) {
    isUnderage = input.age < 18;
  } else if (!isUnderage && input.birthDate) {
    try {
      isUnderage = calculateAge(input.birthDate) < 18;
    } catch {
      // Data di nascita non valida: non solleviamo eccezioni in pre-check
    }
  }

  const isPregnant = Boolean(input.isPregnant);
  const isLactating = Boolean(input.isLactating);
  const isSpecialGroup = isUnderage || isPregnant || isLactating;

  if (isUnderage) {
    warningReasons.push(
      'Utente in età evolutiva (<18 anni): i deficit calorici e i piani prescrittivi sono vietati; è necessario il supporto di pediatra o dietista.',
    );
  }
  if (isPregnant) {
    warningReasons.push(
      'Gravidanza attiva: deficit calorici, protocolli di dimagrimento e piani prescrittivi non sono consentiti senza supervisione ostetrica o nutrizionistica.',
    );
  }
  if (isLactating) {
    warningReasons.push(
      'Allattamento attivo: deficit calorici, protocolli restrittivi e piani prescrittivi non sono consentiti senza supervisione medica o nutrizionistica.',
    );
  }

  const minSafeFloorKcal = getMinSafeCaloricFloorKcal(input.sex);
  const hasTarget =
    typeof input.targetKcal === 'number' &&
    Number.isFinite(input.targetKcal) &&
    input.targetKcal > 0;
  const isBelowCaloricFloor = hasTarget && (input.targetKcal as number) < minSafeFloorKcal;

  if (isBelowCaloricFloor) {
    const labelSex =
      input.sex === 'M' ? 'maschile' : input.sex === 'F' ? 'femminile' : 'generale';
    const modeNote =
      input.targetMode === 'MANUAL'
        ? ' (impostato manualmente: proseguire solo se prescritto da un professionista sanitario)'
        : '';
    warningReasons.push(
      `Target calorico (${Math.round(input.targetKcal as number)} kcal) inferiore al minimo clinico ${labelSex} di sicurezza (${minSafeFloorKcal} kcal/die)${modeNote}.`,
    );
  }

  const blockPrescriptiveDeficit = isSpecialGroup || isUnderweight;
  const requiresClinicalWarning = warningReasons.length > 0;

  return {
    bmi,
    isUnderage,
    isPregnant,
    isLactating,
    isSpecialGroup,
    minSafeFloorKcal,
    isBelowCaloricFloor,
    blockPrescriptiveDeficit,
    requiresClinicalWarning,
    warningReasons,
  };
}
