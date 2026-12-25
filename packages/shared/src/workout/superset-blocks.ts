/**
 * Macchina a Stati Finita Pura e Normalizzazione Blocchi per Superset & Circuit (packages/shared)
 *
 * Spec A2:
 * - Normalizzazione deterministica dei blocchi con scioglimento automatico (< 2 esercizi -> STRAIGHT).
 * - Etichettatura dinamica ('A', 'B', ..., 'Z', 'AA'...) e slot ('A1', 'A2', 'A3'...).
 * - Auto-avanzamento nel Live Logger (rotazione intra-blocco, recupero fine giro,
 *   gestione set asimmetrici, esclusione warmup, skip esercizio, completamento fuori ordine,
 *   toggle autoAdvanceEnabled).
 * - Risoluzione effetto Undo/deselezione serie sul Rest Timer e sul focus attivo.
 * - Zero dipendenze `node:*`, puro TypeScript serializzabile in JSON.
 */

export enum WorkoutBlockType {
  STRAIGHT = 'STRAIGHT',
  SUPERSET = 'SUPERSET',
  CIRCUIT = 'CIRCUIT',
}

export const DEFAULT_ROUND_REST_SECONDS = 90;

export interface BlockMetadata {
  blockId: string | null;
  blockType: WorkoutBlockType;
  blockPosition: number | null;
  roundRestSeconds: number | null;
  intraBlockRestSeconds: number | null;
}

export type LabeledBlockExercise<T> = T & {
  blockLabel: string | null;
  blockSlotLabel: string | null;
};

export interface LiveSessionSetState {
  id: string;
  setType?: string;
  isWarmup?: boolean;
  isCompleted: boolean;
  orderIndex?: number;
}

export interface LiveSessionExerciseState {
  id: string;
  exerciseName?: string;
  orderIndex?: number;
  isSkipped?: boolean;
  restSeconds?: number | null;
  blockId?: string | null;
  blockType?: WorkoutBlockType | string | null;
  blockPosition?: number | null;
  roundRestSeconds?: number | null;
  intraBlockRestSeconds?: number | null;
  autoAdvanceEnabled?: boolean;
  sets: LiveSessionSetState[];
}

export interface LiveSessionState {
  exercises: LiveSessionExerciseState[];
}

export type SupersetTimerAction = 'NONE' | 'INTRA_BLOCK' | 'END_OF_ROUND';

export type NextActiveSetReason =
  | 'WARMUP_EXCLUDED'
  | 'INTRA_BLOCK_TRANSITION'
  | 'END_OF_ROUND_WRAP'
  | 'ASYMMETRIC_ROUND_CONTINUATION'
  | 'STRAIGHT_NEXT_SET'
  | 'BLOCK_COMPLETED'
  | 'SESSION_COMPLETED'
  | 'AUTO_ADVANCE_DISABLED'
  | 'SET_NOT_FOUND';

export interface NextActiveSetDecision {
  nextExerciseId: string | null;
  nextSetId: string | null;
  nextSlotLabel: string | null;
  completedSlotLabel: string | null;
  roundCompleted: number | null;
  nextRound: number | null;
  timerAction: SupersetTimerAction;
  restSeconds: number;
  bannerLabel: string | null;
  blockCompleted: boolean;
  sessionCompleted: boolean;
  autoAdvanceApplied: boolean;
  reason: NextActiveSetReason;
}

export interface CreateBlockOptions {
  blockId: string;
  roundRestSeconds?: number | null;
  intraBlockRestSeconds?: number | null;
}

export interface ActiveTimerMeta {
  status?: string;
  isActive?: boolean;
  lastCompletedSetClientId?: string | null;
  triggerSetId?: string | null;
  restKind?: 'STANDARD' | 'INTRA_BLOCK' | 'END_OF_ROUND' | SupersetTimerAction | null;
  blockId?: string | null;
  exerciseId?: string | null;
}

export interface UndoSetEffect {
  cancelRestTimer: boolean;
  focusExerciseId: string | null;
  focusSetId: string | null;
  focusSlotLabel: string | null;
}

function sanitizeNonNegativeInt(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.round(value);
}

function sanitizeBlockPosition(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) {
    return null;
  }
  return Math.round(value);
}

function normalizeBlockId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function makeStraightMetadata(): BlockMetadata {
  return {
    blockId: null,
    blockType: WorkoutBlockType.STRAIGHT,
    blockPosition: null,
    roundRestSeconds: null,
    intraBlockRestSeconds: null,
  };
}

/**
 * Converte un indice 0-based nell'etichetta alfabetica del blocco:
 * 0 -> 'A', 1 -> 'B', ..., 25 -> 'Z', 26 -> 'AA', 27 -> 'AB', ...
 */
export function formatBlockAlphabetLabel(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

/**
 * Normalizza i blocchi di un elenco esercizi (Spec A2 §1):
 * - Raggruppa per `blockId` non vuoto preservando l'ordine di prima apparizione.
 * - Scioglie automaticamente qualsiasi blocco con < 2 esercizi in `STRAIGHT`.
 * - Assegna `SUPERSET` (2 esercizi) o `CIRCUIT` (3+ esercizi) e `blockPosition` pulito `1..N`.
 * - Sanitizza `roundRestSeconds` (>= 0 int, fallback 90) e `intraBlockRestSeconds` (null o >= 0 int).
 */
export function normalizeExerciseBlocks<
  T extends Partial<Omit<BlockMetadata, 'blockType'>> & {
    blockType?: WorkoutBlockType | string | null;
  },
>(exercises: readonly T[]): Array<T & BlockMetadata> {
  interface IndexedEntry {
    index: number;
    item: T;
    pos: number | null;
  }

  const groups = new Map<string, IndexedEntry[]>();
  const cleanedIds: Array<string | null> = [];

  for (let i = 0; i < exercises.length; i += 1) {
    const item = exercises[i];
    const blockId = normalizeBlockId(item.blockId);
    cleanedIds.push(blockId);
    if (blockId !== null) {
      const list = groups.get(blockId) ?? [];
      list.push({
        index: i,
        item,
        pos: sanitizeBlockPosition(item.blockPosition),
      });
      groups.set(blockId, list);
    }
  }

  const resolvedByIndex = new Map<number, BlockMetadata>();

  for (const [blockId, entries] of groups.entries()) {
    if (entries.length < 2) {
      for (const entry of entries) {
        resolvedByIndex.set(entry.index, makeStraightMetadata());
      }
      continue;
    }

    const sorted = [...entries].sort((a, b) => {
      if (a.pos !== null && b.pos !== null && a.pos !== b.pos) {
        return a.pos - b.pos;
      }
      if (a.pos !== null && b.pos === null) {
        return -1;
      }
      if (a.pos === null && b.pos !== null) {
        return 1;
      }
      return a.index - b.index;
    });

    const blockType =
      sorted.length === 2 ? WorkoutBlockType.SUPERSET : WorkoutBlockType.CIRCUIT;

    let resolvedRoundRest: number | null = null;
    for (const entry of sorted) {
      const candidate = sanitizeNonNegativeInt(entry.item.roundRestSeconds);
      if (candidate !== null) {
        resolvedRoundRest = candidate;
        break;
      }
    }
    if (resolvedRoundRest === null) {
      resolvedRoundRest = DEFAULT_ROUND_REST_SECONDS;
    }

    let resolvedIntraRest: number | null = null;
    for (const entry of sorted) {
      const candidate = sanitizeNonNegativeInt(entry.item.intraBlockRestSeconds);
      if (candidate !== null) {
        resolvedIntraRest = candidate;
        break;
      }
    }

    for (let posIdx = 0; posIdx < sorted.length; posIdx += 1) {
      resolvedByIndex.set(sorted[posIdx].index, {
        blockId,
        blockType,
        blockPosition: posIdx + 1,
        roundRestSeconds: resolvedRoundRest,
        intraBlockRestSeconds: resolvedIntraRest,
      });
    }
  }

  return exercises.map((item, idx) => {
    const meta =
      cleanedIds[idx] !== null
        ? (resolvedByIndex.get(idx) ?? makeStraightMetadata())
        : makeStraightMetadata();
    return {
      ...item,
      ...meta,
    };
  });
}

/**
 * Assegna dinamicamente le etichette di blocco (`A`, `B`, `C`...) e di slot
 * (`A1`, `A2`, `A3`...) in ordine di prima apparizione dei blocchi validi (>= 2 esercizi).
 * Gli esercizi `STRAIGHT` ricevono `blockLabel: null` e `blockSlotLabel: null`.
 */
export function assignBlockLabels<
  T extends Partial<Omit<BlockMetadata, 'blockType'>> & {
    blockType?: WorkoutBlockType | string | null;
  },
>(exercises: readonly T[]): Array<LabeledBlockExercise<T>> {
  const normalized = normalizeExerciseBlocks(exercises);
  const blockLabels = new Map<string, string>();
  let nextBlockIdx = 0;

  for (const ex of normalized) {
    if (ex.blockId !== null && !blockLabels.has(ex.blockId)) {
      blockLabels.set(ex.blockId, formatBlockAlphabetLabel(nextBlockIdx));
      nextBlockIdx += 1;
    }
  }

  return exercises.map((ex, idx) => {
    const norm = normalized[idx];
    if (norm.blockId === null || norm.blockPosition === null) {
      return {
        ...ex,
        blockLabel: null,
        blockSlotLabel: null,
      };
    }

    const blockLabel = blockLabels.get(norm.blockId) ?? null;
    const blockSlotLabel =
      blockLabel !== null ? `${blockLabel}${norm.blockPosition}` : null;

    return {
      ...ex,
      blockLabel,
      blockSlotLabel,
    };
  });
}

/**
 * Crea un Superset/Circuito raggruppando gli esercizi selezionati (per indice o `id`)
 * e passando il risultato attraverso `normalizeExerciseBlocks`.
 */
export function createBlockFromExercises<
  T extends Partial<Omit<BlockMetadata, 'blockType'>> & {
    id?: string;
    blockType?: WorkoutBlockType | string | null;
  },
>(
  exercises: readonly T[],
  exerciseSelectors: readonly (number | string)[],
  options: CreateBlockOptions,
): Array<T & BlockMetadata> {
  const blockId = normalizeBlockId(options.blockId);
  if (blockId === null) {
    return normalizeExerciseBlocks(exercises);
  }

  const selectedOrder = new Map<number, number>();
  let rank = 1;

  for (const selector of exerciseSelectors) {
    let targetIdx = -1;
    if (typeof selector === 'number') {
      if (Number.isInteger(selector) && selector >= 0 && selector < exercises.length) {
        targetIdx = selector;
      }
    } else {
      targetIdx = exercises.findIndex((ex) => ex.id === selector);
    }

    if (targetIdx !== -1 && !selectedOrder.has(targetIdx)) {
      selectedOrder.set(targetIdx, rank);
      rank += 1;
    }
  }

  const sanitizedRoundRest =
    sanitizeNonNegativeInt(options.roundRestSeconds) ?? DEFAULT_ROUND_REST_SECONDS;
  const sanitizedIntraRest = sanitizeNonNegativeInt(options.intraBlockRestSeconds);

  const updated = exercises.map((ex, idx) => {
    const pos = selectedOrder.get(idx);
    if (pos === undefined) {
      return ex;
    }
    return {
      ...ex,
      blockId,
      blockType:
        selectedOrder.size >= 3 ? WorkoutBlockType.CIRCUIT : WorkoutBlockType.SUPERSET,
      blockPosition: pos,
      roundRestSeconds: sanitizedRoundRest,
      intraBlockRestSeconds: sanitizedIntraRest,
    };
  });

  return normalizeExerciseBlocks(updated);
}

/**
 * Rimuove un esercizio dal proprio blocco (per indice o `id`), sciogliendo automaticamente
 * l'eventuale blocco rimasto con un solo esercizio.
 */
export function removeExerciseFromBlock<
  T extends Partial<Omit<BlockMetadata, 'blockType'>> & {
    id?: string;
    blockType?: WorkoutBlockType | string | null;
  },
>(
  exercises: readonly T[],
  exerciseSelector: number | string,
): Array<T & BlockMetadata> {
  const targetIdx =
    typeof exerciseSelector === 'number'
      ? Number.isInteger(exerciseSelector) &&
        exerciseSelector >= 0 &&
        exerciseSelector < exercises.length
        ? exerciseSelector
        : -1
      : exercises.findIndex((ex) => ex.id === exerciseSelector);

  if (targetIdx === -1) {
    return normalizeExerciseBlocks(exercises);
  }

  const updated = exercises.map((ex, idx) =>
    idx === targetIdx ? { ...ex, ...makeStraightMetadata() } : ex,
  );
  return normalizeExerciseBlocks(updated);
}

/**
 * Scioglie esplicitamente un blocco identificato da `blockId`, riportando tutti i suoi
 * membri a `STRAIGHT`.
 */
export function dissolveBlock<
  T extends Partial<Omit<BlockMetadata, 'blockType'>> & {
    blockType?: WorkoutBlockType | string | null;
  },
>(exercises: readonly T[], blockId: string): Array<T & BlockMetadata> {
  const normalizedTarget = normalizeBlockId(blockId);
  if (normalizedTarget === null) {
    return normalizeExerciseBlocks(exercises);
  }

  const updated = exercises.map((ex) =>
    normalizeBlockId(ex.blockId) === normalizedTarget
      ? { ...ex, ...makeStraightMetadata() }
      : ex,
  );
  return normalizeExerciseBlocks(updated);
}

/**
 * Restituisce `true` se la serie è di riscaldamento (`isWarmup === true` o `setType === 'WARMUP'`).
 */
export function isWarmupSet(
  set: Pick<LiveSessionSetState, 'isWarmup' | 'setType'>,
): boolean {
  return set.isWarmup === true || set.setType === 'WARMUP';
}

type PreparedExercise = LabeledBlockExercise<LiveSessionExerciseState & BlockMetadata> & {
  orderedSets: LiveSessionSetState[];
  workingSets: LiveSessionSetState[];
  sessionPos: number;
};

function orderExercisesAndSets(sessionState: LiveSessionState): PreparedExercise[] {
  const raw = sessionState.exercises;
  const allExercisesOrdered =
    raw.length > 0 && raw.every((ex) => typeof ex.orderIndex === 'number' && Number.isFinite(ex.orderIndex));

  const sortedRaw = allExercisesOrdered
    ? [...raw]
        .map((ex, idx) => ({ ex, idx }))
        .sort((a, b) => {
          const diff = (a.ex.orderIndex as number) - (b.ex.orderIndex as number);
          return diff !== 0 ? diff : a.idx - b.idx;
        })
        .map((entry) => entry.ex)
    : [...raw];

  const normalized = normalizeExerciseBlocks(sortedRaw);
  const labeled = assignBlockLabels(normalized);

  return labeled.map((ex, sessionPos) => {
    const sets = ex.sets;
    const allSetsOrdered =
      sets.length > 0 &&
      sets.every((s) => typeof s.orderIndex === 'number' && Number.isFinite(s.orderIndex));

    const orderedSets = allSetsOrdered
      ? [...sets]
          .map((s, idx) => ({ s, idx }))
          .sort((a, b) => {
            const diff = (a.s.orderIndex as number) - (b.s.orderIndex as number);
            return diff !== 0 ? diff : a.idx - b.idx;
          })
          .map((entry) => entry.s)
      : [...sets];

    const workingSets = orderedSets.filter((s) => !isWarmupSet(s));

    return {
      ...ex,
      orderedSets,
      workingSets,
      sessionPos,
    };
  });
}

function getIncompleteWorkingSets(
  ex: PreparedExercise,
  completedSetId: string,
): Array<{ set: LiveSessionSetState; round: number }> {
  const result: Array<{ set: LiveSessionSetState; round: number }> = [];
  for (let i = 0; i < ex.workingSets.length; i += 1) {
    const s = ex.workingSets[i];
    if (!s.isCompleted && s.id !== completedSetId) {
      result.push({ set: s, round: i + 1 });
    }
  }
  return result;
}

function isAutoAdvanceEnabledForBlock(
  completedExercise: PreparedExercise,
  blockMembers: PreparedExercise[],
): boolean {
  if (completedExercise.autoAdvanceEnabled !== undefined) {
    return completedExercise.autoAdvanceEnabled;
  }
  if (blockMembers.some((m) => m.autoAdvanceEnabled === false)) {
    return false;
  }
  return true;
}

function findNextSessionIncompleteTarget(
  prepared: PreparedExercise[],
  fromSessionPos: number,
  excludedBlockId: string | null,
  completedExerciseId: string,
  completedSetId: string,
): { exercise: PreparedExercise; set: LiveSessionSetState; round: number } | null {
  const total = prepared.length;
  for (let offset = 1; offset <= total; offset += 1) {
    const idx = (fromSessionPos + offset) % total;
    const candidate = prepared[idx];
    if (candidate.isSkipped) continue;
    if (excludedBlockId !== null && candidate.blockId === excludedBlockId) continue;
    if (excludedBlockId === null && candidate.id === completedExerciseId) continue;

    const incomplete = getIncompleteWorkingSets(candidate, completedSetId);
    if (incomplete.length > 0) {
      return {
        exercise: candidate,
        set: incomplete[0].set,
        round: incomplete[0].round,
      };
    }
  }
  return null;
}

/**
 * State machine pura per il calcolo della serie successiva e dell'azione Rest Timer
 * al completamento di una serie nel Live Logger (Spec A2 §2 & §3).
 */
export function getNextActiveSet(
  sessionState: LiveSessionState,
  completedSetId: string,
): NextActiveSetDecision {
  const prepared = orderExercisesAndSets(sessionState);

  let completedExercise: PreparedExercise | null = null;
  let completedSet: LiveSessionSetState | null = null;

  for (const ex of prepared) {
    const found = ex.orderedSets.find((s) => s.id === completedSetId);
    if (found) {
      completedExercise = ex;
      completedSet = found;
      break;
    }
  }

  if (!completedExercise || !completedSet) {
    return {
      nextExerciseId: null,
      nextSetId: null,
      nextSlotLabel: null,
      completedSlotLabel: null,
      roundCompleted: null,
      nextRound: null,
      timerAction: 'NONE',
      restSeconds: 0,
      bannerLabel: null,
      blockCompleted: false,
      sessionCompleted: false,
      autoAdvanceApplied: false,
      reason: 'SET_NOT_FOUND',
    };
  }

  const completedSlotLabel = completedExercise.blockSlotLabel;

  // Spec A2 §3: Serie di warmup escluse dalla rotazione obbligatoria e da roundRestSeconds
  if (isWarmupSet(completedSet)) {
    const completedIdx = completedExercise.orderedSets.findIndex(
      (s) => s.id === completedSetId,
    );

    let nextWarmup: LiveSessionSetState | null = null;
    for (let i = completedIdx + 1; i < completedExercise.orderedSets.length; i += 1) {
      const candidate = completedExercise.orderedSets[i];
      if (!candidate.isCompleted && candidate.id !== completedSetId && isWarmupSet(candidate)) {
        nextWarmup = candidate;
        break;
      }
    }
    if (!nextWarmup) {
      nextWarmup =
        completedExercise.orderedSets.find(
          (s) => !s.isCompleted && s.id !== completedSetId && isWarmupSet(s),
        ) ?? null;
    }

    const firstIncompleteWorking =
      completedExercise.workingSets.find(
        (s) => !s.isCompleted && s.id !== completedSetId,
      ) ?? null;

    const targetSet = nextWarmup ?? firstIncompleteWorking;

    return {
      nextExerciseId: targetSet !== null ? completedExercise.id : null,
      nextSetId: targetSet?.id ?? null,
      nextSlotLabel: targetSet !== null ? completedSlotLabel : null,
      completedSlotLabel,
      roundCompleted: null,
      nextRound: null,
      timerAction: 'NONE',
      restSeconds: 0,
      bannerLabel: null,
      blockCompleted: false,
      sessionCompleted: false,
      autoAdvanceApplied: true,
      reason: 'WARMUP_EXCLUDED',
    };
  }

  const completedWorkingIdx = completedExercise.workingSets.findIndex(
    (s) => s.id === completedSetId,
  );
  const completedRound = completedWorkingIdx + 1;

  // ── Caso 1: Esercizio STRAIGHT ───────────────────────────────────────────────
  if (
    completedExercise.blockId === null ||
    completedExercise.blockType === WorkoutBlockType.STRAIGHT
  ) {
    const straightRest =
      sanitizeNonNegativeInt(completedExercise.restSeconds) ?? DEFAULT_ROUND_REST_SECONDS;

    let nextSameEx: { set: LiveSessionSetState; round: number } | null = null;
    for (let i = completedWorkingIdx + 1; i < completedExercise.workingSets.length; i += 1) {
      const s = completedExercise.workingSets[i];
      if (!s.isCompleted && s.id !== completedSetId) {
        nextSameEx = { set: s, round: i + 1 };
        break;
      }
    }
    if (!nextSameEx) {
      const earlier = getIncompleteWorkingSets(completedExercise, completedSetId);
      if (earlier.length > 0) {
        nextSameEx = earlier[0];
      }
    }

    if (nextSameEx) {
      return {
        nextExerciseId: completedExercise.id,
        nextSetId: nextSameEx.set.id,
        nextSlotLabel: null,
        completedSlotLabel: null,
        roundCompleted: completedRound,
        nextRound: nextSameEx.round,
        timerAction: straightRest > 0 ? 'END_OF_ROUND' : 'NONE',
        restSeconds: straightRest,
        bannerLabel: null,
        blockCompleted: false,
        sessionCompleted: false,
        autoAdvanceApplied: true,
        reason: 'STRAIGHT_NEXT_SET',
      };
    }

    const nextOther = findNextSessionIncompleteTarget(
      prepared,
      completedExercise.sessionPos,
      null,
      completedExercise.id,
      completedSetId,
    );

    if (!nextOther) {
      return {
        nextExerciseId: null,
        nextSetId: null,
        nextSlotLabel: null,
        completedSlotLabel: null,
        roundCompleted: completedRound,
        nextRound: null,
        timerAction: 'NONE',
        restSeconds: 0,
        bannerLabel: null,
        blockCompleted: true,
        sessionCompleted: true,
        autoAdvanceApplied: true,
        reason: 'SESSION_COMPLETED',
      };
    }

    const autoAdvanceEnabled = completedExercise.autoAdvanceEnabled !== false;
    const targetName =
      nextOther.exercise.blockSlotLabel ?? nextOther.exercise.exerciseName ?? null;

    return {
      nextExerciseId: nextOther.exercise.id,
      nextSetId: nextOther.set.id,
      nextSlotLabel: nextOther.exercise.blockSlotLabel,
      completedSlotLabel: null,
      roundCompleted: completedRound,
      nextRound: nextOther.round,
      timerAction: straightRest > 0 ? 'END_OF_ROUND' : 'NONE',
      restSeconds: straightRest,
      bannerLabel: targetName ? `Prossimo: ${targetName}` : null,
      blockCompleted: true,
      sessionCompleted: false,
      autoAdvanceApplied: autoAdvanceEnabled,
      reason: autoAdvanceEnabled ? 'BLOCK_COMPLETED' : 'AUTO_ADVANCE_DISABLED',
    };
  }

  // ── Caso 2: Esercizio in SUPERSET / CIRCUIT ──────────────────────────────────
  const blockMembers = prepared
    .filter((ex) => ex.blockId === completedExercise!.blockId)
    .sort((a, b) => (a.blockPosition ?? 0) - (b.blockPosition ?? 0));

  const activeBlockMembers = blockMembers.filter((ex) => !ex.isSkipped);
  const autoAdvanceEnabled = isAutoAdvanceEnabledForBlock(
    completedExercise,
    blockMembers,
  );

  const roundRest =
    sanitizeNonNegativeInt(completedExercise.roundRestSeconds) ??
    sanitizeNonNegativeInt(completedExercise.restSeconds) ??
    DEFAULT_ROUND_REST_SECONDS;
  const intraRest = sanitizeNonNegativeInt(completedExercise.intraBlockRestSeconds) ?? 0;

  const currentBlockPos = completedExercise.blockPosition ?? 0;

  // 2a. Scansione intra-giro verso i membri successivi (j > i) con set incompleto a giro <= r
  for (const member of activeBlockMembers) {
    if ((member.blockPosition ?? 0) <= currentBlockPos) {
      continue;
    }
    const incomplete = getIncompleteWorkingSets(member, completedSetId);
    const sameOrEarlierRound = incomplete.find((item) => item.round <= completedRound);
    if (sameOrEarlierRound) {
      const switchesExercise = member.id !== completedExercise.id;
      const autoApplied = switchesExercise ? autoAdvanceEnabled : true;
      return {
        nextExerciseId: member.id,
        nextSetId: sameOrEarlierRound.set.id,
        nextSlotLabel: member.blockSlotLabel,
        completedSlotLabel,
        roundCompleted: null,
        nextRound: sameOrEarlierRound.round,
        timerAction: intraRest > 0 ? 'INTRA_BLOCK' : 'NONE',
        restSeconds: intraRest,
        bannerLabel:
          intraRest > 0 && member.blockSlotLabel
            ? `Transizione ad ${member.blockSlotLabel}`
            : null,
        blockCompleted: false,
        sessionCompleted: false,
        autoAdvanceApplied: autoApplied,
        reason: autoApplied ? 'INTRA_BLOCK_TRANSITION' : 'AUTO_ADVANCE_DISABLED',
      };
    }
  }

  // 2b. Controllo completamento fuori ordine (es. utente tappa A2 prima di A1 nello stesso giro <= r)
  for (const member of activeBlockMembers) {
    if (member.id === completedExercise.id) {
      continue;
    }
    const incomplete = getIncompleteWorkingSets(member, completedSetId);
    const sameOrEarlierRound = incomplete.find((item) => item.round <= completedRound);
    if (sameOrEarlierRound) {
      const autoApplied = autoAdvanceEnabled;
      return {
        nextExerciseId: member.id,
        nextSetId: sameOrEarlierRound.set.id,
        nextSlotLabel: member.blockSlotLabel,
        completedSlotLabel,
        roundCompleted: null,
        nextRound: sameOrEarlierRound.round,
        timerAction: intraRest > 0 ? 'INTRA_BLOCK' : 'NONE',
        restSeconds: intraRest,
        bannerLabel:
          intraRest > 0 && member.blockSlotLabel
            ? `Transizione ad ${member.blockSlotLabel}`
            : null,
        blockCompleted: false,
        sessionCompleted: false,
        autoAdvanceApplied: autoApplied,
        reason: autoApplied ? 'INTRA_BLOCK_TRANSITION' : 'AUTO_ADVANCE_DISABLED',
      };
    }
  }

  // 2c. Fine giro: cerca il primo set di lavoro rimanente nel blocco (giro più basso, poi blockPosition)
  let earliestNext: {
    member: PreparedExercise;
    set: LiveSessionSetState;
    round: number;
  } | null = null;

  for (const member of activeBlockMembers) {
    const incomplete = getIncompleteWorkingSets(member, completedSetId);
    if (incomplete.length === 0) continue;
    const candidate = incomplete[0];
    if (
      !earliestNext ||
      candidate.round < earliestNext.round ||
      (candidate.round === earliestNext.round &&
        (member.blockPosition ?? 0) < (earliestNext.member.blockPosition ?? 0))
    ) {
      earliestNext = {
        member,
        set: candidate.set,
        round: candidate.round,
      };
    }
  }

  if (earliestNext) {
    const switchesExercise = earliestNext.member.id !== completedExercise.id;
    const autoApplied = switchesExercise ? autoAdvanceEnabled : true;
    const firstActiveMemberId = activeBlockMembers[0]?.id ?? null;
    const someMemberExhausted = activeBlockMembers.some(
      (m) => m.workingSets.length < earliestNext!.round,
    );
    const isAsymmetric =
      someMemberExhausted &&
      (earliestNext.member.id === completedExercise.id ||
        earliestNext.member.id !== firstActiveMemberId);

    const targetLabel =
      earliestNext.member.blockSlotLabel ?? earliestNext.member.exerciseName ?? '';

    const defaultReason: NextActiveSetReason = isAsymmetric
      ? 'ASYMMETRIC_ROUND_CONTINUATION'
      : 'END_OF_ROUND_WRAP';

    return {
      nextExerciseId: earliestNext.member.id,
      nextSetId: earliestNext.set.id,
      nextSlotLabel: earliestNext.member.blockSlotLabel,
      completedSlotLabel,
      roundCompleted: completedRound,
      nextRound: earliestNext.round,
      timerAction: roundRest > 0 ? 'END_OF_ROUND' : 'NONE',
      restSeconds: roundRest,
      bannerLabel:
        roundRest > 0 && targetLabel
          ? `Recupero Giro ${completedRound} — Prossimo: ${targetLabel}`
          : null,
      blockCompleted: false,
      sessionCompleted: false,
      autoAdvanceApplied: autoApplied,
      reason: autoApplied ? defaultReason : 'AUTO_ADVANCE_DISABLED',
    };
  }

  // 2d. Tutto il blocco è completato: avanza al blocco/esercizio successivo nella sessione
  const lastBlockMemberSessionPos = Math.max(
    ...blockMembers.map((m) => m.sessionPos),
  );
  const nextSessionTarget = findNextSessionIncompleteTarget(
    prepared,
    lastBlockMemberSessionPos,
    completedExercise.blockId,
    completedExercise.id,
    completedSetId,
  );

  if (!nextSessionTarget) {
    return {
      nextExerciseId: null,
      nextSetId: null,
      nextSlotLabel: null,
      completedSlotLabel,
      roundCompleted: completedRound,
      nextRound: null,
      timerAction: 'NONE',
      restSeconds: 0,
      bannerLabel: null,
      blockCompleted: true,
      sessionCompleted: true,
      autoAdvanceApplied: true,
      reason: 'SESSION_COMPLETED',
    };
  }

  const nextTargetName =
    nextSessionTarget.exercise.blockSlotLabel ??
    nextSessionTarget.exercise.exerciseName ??
    null;
  const autoApplied = autoAdvanceEnabled;

  return {
    nextExerciseId: nextSessionTarget.exercise.id,
    nextSetId: nextSessionTarget.set.id,
    nextSlotLabel: nextSessionTarget.exercise.blockSlotLabel,
    completedSlotLabel,
    roundCompleted: completedRound,
    nextRound: nextSessionTarget.round,
    timerAction: roundRest > 0 ? 'END_OF_ROUND' : 'NONE',
    restSeconds: roundRest,
    bannerLabel:
      roundRest > 0 && nextTargetName
        ? `Blocco completato — Prossimo: ${nextTargetName}`
        : null,
    blockCompleted: true,
    sessionCompleted: false,
    autoAdvanceApplied: autoApplied,
    reason: autoApplied ? 'BLOCK_COMPLETED' : 'AUTO_ADVANCE_DISABLED',
  };
}

/**
 * Risoluzione effetto Undo/deselezione serie (Spec A2 §5):
 * Quando l'utente deseleziona una serie completata (es. `A2`), annulla/mette in pausa
 * il rest timer attivo associato (fine giro o intra-blocco) e ripristina il focus
 * esattamente su `(undoneExerciseId, undoneSetId)`.
 */
export function resolveUndoSetEffect(
  sessionState: LiveSessionState,
  undoneSetId: string,
  activeTimerMeta?: ActiveTimerMeta,
): UndoSetEffect {
  const prepared = orderExercisesAndSets(sessionState);

  let undoneExercise: PreparedExercise | null = null;
  let undoneSet: LiveSessionSetState | null = null;

  for (const ex of prepared) {
    const found = ex.orderedSets.find((s) => s.id === undoneSetId);
    if (found) {
      undoneExercise = ex;
      undoneSet = found;
      break;
    }
  }

  if (!undoneExercise || !undoneSet) {
    return {
      cancelRestTimer: false,
      focusExerciseId: null,
      focusSetId: null,
      focusSlotLabel: null,
    };
  }

  let cancelRestTimer = false;

  if (activeTimerMeta === undefined) {
    cancelRestTimer = !isWarmupSet(undoneSet);
  } else {
    const timerRunning =
      activeTimerMeta.isActive ??
      (activeTimerMeta.status === undefined ||
        activeTimerMeta.status === 'REST' ||
        activeTimerMeta.status === 'PAUSED');

    if (timerRunning) {
      const triggerId =
        activeTimerMeta.triggerSetId ?? activeTimerMeta.lastCompletedSetClientId ?? null;
      const triggerMatches = triggerId !== null && triggerId === undoneSetId;
      const isBlockRest =
        activeTimerMeta.restKind === 'END_OF_ROUND' ||
        activeTimerMeta.restKind === 'INTRA_BLOCK';
      const blockMatches = Boolean(
        undoneExercise.blockId &&
          activeTimerMeta.blockId &&
          activeTimerMeta.blockId === undoneExercise.blockId,
      );
      const exerciseMatches = Boolean(
        activeTimerMeta.exerciseId && activeTimerMeta.exerciseId === undoneExercise.id,
      );
      const unscopedActiveTimer =
        triggerId === null &&
        !activeTimerMeta.blockId &&
        !activeTimerMeta.exerciseId &&
        !isWarmupSet(undoneSet);

      if (triggerMatches) {
        cancelRestTimer = true;
      } else if (isBlockRest && (blockMatches || exerciseMatches || unscopedActiveTimer)) {
        cancelRestTimer = true;
      } else if ((exerciseMatches || unscopedActiveTimer) && triggerId === null) {
        cancelRestTimer = true;
      }
    }
  }

  return {
    cancelRestTimer,
    focusExerciseId: undoneExercise.id,
    focusSetId: undoneSet.id,
    focusSlotLabel: undoneExercise.blockSlotLabel,
  };
}
