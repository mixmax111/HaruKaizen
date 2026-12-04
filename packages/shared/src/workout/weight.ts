/**
 * Modulo Risoluzione Fisiologica del Peso Utente (packages/shared)
 * 
 * Implementa la logica di fallback a cascata stabilita nel progetto HaruKaizen:
 * 1. Ultima misurazione storica con `recordedAt <= data allenamento`.
 * 2. Se assente, peso attuale da profilo (ultima misurazione registrata in assoluto).
 * 3. Se non esistono misurazioni valide (`weightKg > 0`), restituisce `null` (peso sconosciuto).
 * 
 * Warning consultivo: se la misurazione selezionata è più vecchia di `warningThresholdDays` (default 90 giorni)
 * rispetto alla data di riferimento del workout, emette `weightWarning: "peso non aggiornato"`.
 */

export interface MeasurementRecord {
  weightKg?: number | null;
  recordedAt?: Date | string | null;
  createdAt?: Date | string | null;
}

interface NormalizedMeasurement extends MeasurementRecord {
  weightKg: number;
  recordedAt: Date | string;
}

export interface ResolveUserWeightOptions {
  measurements?: MeasurementRecord[] | null;
  workoutDate?: Date | string | null;
  warningThresholdDays?: number;
}

export interface ResolveUserWeightResult {
  weightKg: number | null;
  source: 'HISTORICAL' | 'LATEST' | 'UNKNOWN';
  weightWarning: string | null;
  daysSinceMeasurement: number | null;
  selectedMeasurement: MeasurementRecord | null;
}

/**
 * Risolve in modo puro e deterministico il peso corporeo da applicare al workout.
 */
export function resolveUserWeightKg(
  options: ResolveUserWeightOptions,
): ResolveUserWeightResult {
  const {
    measurements,
    workoutDate,
    warningThresholdDays = 90,
  } = options;

  const unknownResult: ResolveUserWeightResult = {
    weightKg: null,
    source: 'UNKNOWN',
    weightWarning: null,
    daysSinceMeasurement: null,
    selectedMeasurement: null,
  };

  if (!measurements || !Array.isArray(measurements) || measurements.length === 0) {
    return unknownResult;
  }

  // Filtra misurazioni valide con peso numerico > 0 e normalizza recordedAt
  const validList: NormalizedMeasurement[] = [];
  for (const m of measurements) {
    if (!m) continue;
    const w = Number(m.weightKg);
    if (isNaN(w) || w <= 0) continue;
    const rec = m.recordedAt || (m as any).date || m.createdAt || new Date();
    const t = new Date(rec).getTime();
    if (isNaN(t)) continue;
    validList.push({
      ...m,
      weightKg: w,
      recordedAt: rec,
    });
  }

  if (validList.length === 0) {
    return unknownResult;
  }

  const refDate = workoutDate && !isNaN(new Date(workoutDate).getTime())
    ? new Date(workoutDate)
    : new Date();
  const refTime = refDate.getTime();

  const compareDesc = (a: NormalizedMeasurement, b: NormalizedMeasurement) => {
    const recDiff = new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime();
    if (recDiff !== 0) return recDiff;
    const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return (isNaN(createdB) ? 0 : createdB) - (isNaN(createdA) ? 0 : createdA);
  };

  // 1. Cerca misurazioni storiche con recordedAt <= workoutDate
  const historical = validList
    .filter((m) => new Date(m.recordedAt).getTime() <= refTime)
    .sort(compareDesc);

  let selected: NormalizedMeasurement | null = null;
  let source: 'HISTORICAL' | 'LATEST' = 'HISTORICAL';

  if (historical.length > 0) {
    selected = historical[0];
    source = 'HISTORICAL';
  } else {
    // 2. Fallback su ultima misurazione in assoluto a profilo
    const sortedAll = [...validList].sort(compareDesc);
    selected = sortedAll[0];
    source = 'LATEST';
  }

  const selectedTime = new Date(selected.recordedAt).getTime();
  const diffMs = Math.abs(refTime - selectedTime);
  const diffDays = Math.round((diffMs / (1000 * 60 * 60 * 24)) * 10) / 10;

  const isOld = diffDays > warningThresholdDays;
  const weightWarning = isOld ? 'peso non aggiornato' : null;

  return {
    weightKg: Number(selected.weightKg),
    source,
    weightWarning,
    daysSinceMeasurement: diffDays,
    selectedMeasurement: selected,
  };
}

