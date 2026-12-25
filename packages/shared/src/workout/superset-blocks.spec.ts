import { describe, it, expect } from 'vitest';
import {
  WorkoutBlockType,
  DEFAULT_ROUND_REST_SECONDS,
  formatBlockAlphabetLabel,
  normalizeExerciseBlocks,
  assignBlockLabels,
  createBlockFromExercises,
  removeExerciseFromBlock,
  dissolveBlock,
  isWarmupSet,
  getNextActiveSet,
  resolveUndoSetEffect,
  type LiveSessionState,
  type LiveSessionExerciseState,
} from './superset-blocks.js';

function makeWorkingSets(prefix: string, count: number, completedCount = 0) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `${prefix}-s${idx + 1}`,
    setType: 'WORKING',
    isWarmup: false,
    isCompleted: idx < completedCount,
    orderIndex: idx + 1,
  }));
}

describe('Superset & Circuit Blocks State Machine (packages/shared)', () => {
  describe('Block Normalization, Classification & Dissolution (Spec A2 §1)', () => {
    it('classifies 2 grouped exercises as SUPERSET and 3+ grouped exercises as CIRCUIT', () => {
      const normalized = normalizeExerciseBlocks([
        { id: 'ex-1', blockId: 'blk-1', roundRestSeconds: 120 },
        { id: 'ex-2', blockId: 'blk-1', roundRestSeconds: 120 },
        { id: 'ex-3', blockId: 'blk-2', roundRestSeconds: 90, intraBlockRestSeconds: 15 },
        { id: 'ex-4', blockId: 'blk-2' },
        { id: 'ex-5', blockId: 'blk-2' },
      ]);

      expect(normalized[0].blockType).toBe(WorkoutBlockType.SUPERSET);
      expect(normalized[0].blockPosition).toBe(1);
      expect(normalized[0].roundRestSeconds).toBe(120);
      expect(normalized[1].blockType).toBe(WorkoutBlockType.SUPERSET);
      expect(normalized[1].blockPosition).toBe(2);

      expect(normalized[2].blockType).toBe(WorkoutBlockType.CIRCUIT);
      expect(normalized[2].blockPosition).toBe(1);
      expect(normalized[2].intraBlockRestSeconds).toBe(15);
      expect(normalized[3].blockType).toBe(WorkoutBlockType.CIRCUIT);
      expect(normalized[3].blockPosition).toBe(2);
      expect(normalized[3].roundRestSeconds).toBe(90);
      expect(normalized[3].intraBlockRestSeconds).toBe(15);
      expect(normalized[4].blockType).toBe(WorkoutBlockType.CIRCUIT);
      expect(normalized[4].blockPosition).toBe(3);
    });

    it('dissolves any block with fewer than 2 exercises back to STRAIGHT', () => {
      const normalized = normalizeExerciseBlocks([
        {
          id: 'ex-orphan',
          blockId: 'blk-orphan',
          blockType: WorkoutBlockType.SUPERSET,
          blockPosition: 1,
          roundRestSeconds: 120,
          intraBlockRestSeconds: 20,
        },
        {
          id: 'ex-blank',
          blockId: '   ',
          blockType: WorkoutBlockType.CIRCUIT,
          blockPosition: 2,
          roundRestSeconds: 90,
        },
      ]);

      for (const ex of normalized) {
        expect(ex.blockId).toBeNull();
        expect(ex.blockType).toBe(WorkoutBlockType.STRAIGHT);
        expect(ex.blockPosition).toBeNull();
        expect(ex.roundRestSeconds).toBeNull();
        expect(ex.intraBlockRestSeconds).toBeNull();
      }
    });

    it('dissolves a 2-exercise SUPERSET to STRAIGHT when removing 1 exercise via removeExerciseFromBlock', () => {
      const created = createBlockFromExercises(
        [{ id: 'ex-1' }, { id: 'ex-2' }, { id: 'ex-3' }],
        ['ex-1', 'ex-2'],
        { blockId: 'blk-a', roundRestSeconds: 105, intraBlockRestSeconds: 10 },
      );

      expect(created[0].blockType).toBe(WorkoutBlockType.SUPERSET);
      expect(created[1].blockType).toBe(WorkoutBlockType.SUPERSET);
      expect(created[2].blockType).toBe(WorkoutBlockType.STRAIGHT);

      const afterRemove = removeExerciseFromBlock(created, 'ex-1');
      expect(afterRemove[0].blockId).toBeNull();
      expect(afterRemove[0].blockType).toBe(WorkoutBlockType.STRAIGHT);
      expect(afterRemove[1].blockId).toBeNull();
      expect(afterRemove[1].blockType).toBe(WorkoutBlockType.STRAIGHT);
      expect(afterRemove[1].blockPosition).toBeNull();
      expect(afterRemove[1].roundRestSeconds).toBeNull();
      expect(afterRemove[1].intraBlockRestSeconds).toBeNull();
    });

    it('shrinks a 3-exercise CIRCUIT to a 2-exercise SUPERSET when 1 exercise is removed', () => {
      const created = createBlockFromExercises(
        [{ id: 'ex-1' }, { id: 'ex-2' }, { id: 'ex-3' }],
        [0, 1, 2],
        { blockId: 'blk-c', roundRestSeconds: 90 },
      );
      expect(created[0].blockType).toBe(WorkoutBlockType.CIRCUIT);

      const afterRemove = removeExerciseFromBlock(created, 1);
      expect(afterRemove[0].blockType).toBe(WorkoutBlockType.SUPERSET);
      expect(afterRemove[0].blockPosition).toBe(1);
      expect(afterRemove[1].blockType).toBe(WorkoutBlockType.STRAIGHT);
      expect(afterRemove[2].blockType).toBe(WorkoutBlockType.SUPERSET);
      expect(afterRemove[2].blockPosition).toBe(2);
    });

    it('dissolveBlock clears all members of a target block without touching other blocks', () => {
      const initial = normalizeExerciseBlocks([
        { id: '1', blockId: 'b1' },
        { id: '2', blockId: 'b1' },
        { id: '3', blockId: 'b2' },
        { id: '4', blockId: 'b2' },
      ]);
      const dissolved = dissolveBlock(initial, 'b1');

      expect(dissolved[0].blockType).toBe(WorkoutBlockType.STRAIGHT);
      expect(dissolved[1].blockType).toBe(WorkoutBlockType.STRAIGHT);
      expect(dissolved[2].blockType).toBe(WorkoutBlockType.SUPERSET);
      expect(dissolved[3].blockType).toBe(WorkoutBlockType.SUPERSET);
    });

    it('sanitizes invalid rest durations and preserves explicit 0 rest', () => {
      const normalized = normalizeExerciseBlocks([
        { id: '1', blockId: 'b1', roundRestSeconds: -15, intraBlockRestSeconds: -5 },
        { id: '2', blockId: 'b1', roundRestSeconds: Number.NaN, intraBlockRestSeconds: 0 },
      ]);

      expect(normalized[0].roundRestSeconds).toBe(DEFAULT_ROUND_REST_SECONDS);
      expect(normalized[0].intraBlockRestSeconds).toBe(0);
      expect(normalized[1].roundRestSeconds).toBe(DEFAULT_ROUND_REST_SECONDS);
      expect(normalized[1].intraBlockRestSeconds).toBe(0);
    });
  });

  describe('Dynamic Alphabetic Labeling (A1, A2, B1, B2, B3)', () => {
    it('assigns dynamic labels A1/A2 and B1/B2/B3 in first-appearance order while leaving straight null', () => {
      const labeled = assignBlockLabels([
        { id: 'straight-1', blockId: null },
        { id: 'sup-1', blockId: 'blk-alpha', blockPosition: 2 },
        { id: 'sup-2', blockId: 'blk-alpha', blockPosition: 1 },
        { id: 'orphan', blockId: 'blk-single' },
        { id: 'cir-1', blockId: 'blk-beta' },
        { id: 'cir-2', blockId: 'blk-beta' },
        { id: 'cir-3', blockId: 'blk-beta' },
      ]);

      expect(labeled[0].blockLabel).toBeNull();
      expect(labeled[0].blockSlotLabel).toBeNull();

      expect(labeled[1].blockLabel).toBe('A');
      expect(labeled[1].blockSlotLabel).toBe('A2');
      expect(labeled[2].blockLabel).toBe('A');
      expect(labeled[2].blockSlotLabel).toBe('A1');

      expect(labeled[3].blockLabel).toBeNull();
      expect(labeled[3].blockSlotLabel).toBeNull();

      expect(labeled[4].blockLabel).toBe('B');
      expect(labeled[4].blockSlotLabel).toBe('B1');
      expect(labeled[5].blockLabel).toBe('B');
      expect(labeled[5].blockSlotLabel).toBe('B2');
      expect(labeled[6].blockLabel).toBe('B');
      expect(labeled[6].blockSlotLabel).toBe('B3');
    });

    it('formats block labels past Z as AA, AB', () => {
      expect(formatBlockAlphabetLabel(0)).toBe('A');
      expect(formatBlockAlphabetLabel(25)).toBe('Z');
      expect(formatBlockAlphabetLabel(26)).toBe('AA');
      expect(formatBlockAlphabetLabel(27)).toBe('AB');
    });
  });

  describe('getNextActiveSet — Straight & Unknown Sets', () => {
    it('returns SET_NOT_FOUND safely when completedSetId does not exist', () => {
      const decision = getNextActiveSet({ exercises: [] }, 'missing-set');
      expect(decision.reason).toBe('SET_NOT_FOUND');
      expect(decision.timerAction).toBe('NONE');
      expect(decision.restSeconds).toBe(0);
      expect(decision.nextExerciseId).toBeNull();
      expect(decision.nextSetId).toBeNull();
    });

    it('advances through a straight exercise and transitions to next exercise then completes session', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'ex-1',
            exerciseName: 'Squat',
            restSeconds: 120,
            sets: makeWorkingSets('ex1', 2, 1),
          },
          {
            id: 'ex-2',
            exerciseName: 'Leg Curl',
            restSeconds: 75,
            sets: makeWorkingSets('ex2', 1, 0),
          },
        ],
      };

      const d1 = getNextActiveSet(session, 'ex1-s1');
      expect(d1.reason).toBe('STRAIGHT_NEXT_SET');
      expect(d1.nextExerciseId).toBe('ex-1');
      expect(d1.nextSetId).toBe('ex1-s2');
      expect(d1.timerAction).toBe('END_OF_ROUND');
      expect(d1.restSeconds).toBe(120);
      expect(d1.blockCompleted).toBe(false);

      session.exercises[0].sets[1].isCompleted = true;
      const d2 = getNextActiveSet(session, 'ex1-s2');
      expect(d2.reason).toBe('BLOCK_COMPLETED');
      expect(d2.blockCompleted).toBe(true);
      expect(d2.sessionCompleted).toBe(false);
      expect(d2.nextExerciseId).toBe('ex-2');
      expect(d2.nextSetId).toBe('ex2-s1');
      expect(d2.timerAction).toBe('END_OF_ROUND');
      expect(d2.restSeconds).toBe(120);

      session.exercises[1].sets[0].isCompleted = true;
      const d3 = getNextActiveSet(session, 'ex2-s1');
      expect(d3.reason).toBe('SESSION_COMPLETED');
      expect(d3.blockCompleted).toBe(true);
      expect(d3.sessionCompleted).toBe(true);
      expect(d3.timerAction).toBe('NONE');
      expect(d3.restSeconds).toBe(0);
    });
  });

  describe('getNextActiveSet — 2-Exercise Superset & 3-Exercise Circuit Rotation', () => {
    it('rotates 2-exercise superset A1 -> A2 (NONE when intra=0) -> END_OF_ROUND -> A1', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            exerciseName: 'Panca Piana',
            blockId: 'sup-a',
            blockPosition: 1,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 0,
            sets: makeWorkingSets('a1', 2, 0),
          },
          {
            id: 'a2',
            exerciseName: 'Rematore',
            blockId: 'sup-a',
            blockPosition: 2,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 0,
            sets: makeWorkingSets('a2', 2, 0),
          },
        ],
      };

      // Round 1: complete A1 set 1
      session.exercises[0].sets[0].isCompleted = true;
      const r1a = getNextActiveSet(session, 'a1-s1');
      expect(r1a.reason).toBe('INTRA_BLOCK_TRANSITION');
      expect(r1a.completedSlotLabel).toBe('A1');
      expect(r1a.nextExerciseId).toBe('a2');
      expect(r1a.nextSetId).toBe('a2-s1');
      expect(r1a.nextSlotLabel).toBe('A2');
      expect(r1a.timerAction).toBe('NONE');
      expect(r1a.restSeconds).toBe(0);
      expect(r1a.bannerLabel).toBeNull();

      // Round 1: complete A2 set 1 -> END_OF_ROUND to A1 set 2
      session.exercises[1].sets[0].isCompleted = true;
      const r1b = getNextActiveSet(session, 'a2-s1');
      expect(r1b.reason).toBe('END_OF_ROUND_WRAP');
      expect(r1b.nextExerciseId).toBe('a1');
      expect(r1b.nextSetId).toBe('a1-s2');
      expect(r1b.nextSlotLabel).toBe('A1');
      expect(r1b.roundCompleted).toBe(1);
      expect(r1b.nextRound).toBe(2);
      expect(r1b.timerAction).toBe('END_OF_ROUND');
      expect(r1b.restSeconds).toBe(90);
      expect(r1b.bannerLabel).toBe('Recupero Giro 1 — Prossimo: A1');
    });

    it('triggers INTRA_BLOCK micro-pause when intraBlockRestSeconds > 0', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'sup-a',
            blockPosition: 1,
            roundRestSeconds: 120,
            intraBlockRestSeconds: 15,
            sets: makeWorkingSets('a1', 2, 1),
          },
          {
            id: 'a2',
            blockId: 'sup-a',
            blockPosition: 2,
            roundRestSeconds: 120,
            intraBlockRestSeconds: 15,
            sets: makeWorkingSets('a2', 2, 0),
          },
        ],
      };

      const d = getNextActiveSet(session, 'a1-s1');
      expect(d.reason).toBe('INTRA_BLOCK_TRANSITION');
      expect(d.timerAction).toBe('INTRA_BLOCK');
      expect(d.restSeconds).toBe(15);
      expect(d.nextSlotLabel).toBe('A2');
      expect(d.bannerLabel).toBe('Transizione ad A2');
    });

    it('rotates 3-exercise circuit A1 -> A2 -> A3 -> END_OF_ROUND -> A1', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'cir-a',
            blockPosition: 1,
            roundRestSeconds: 100,
            intraBlockRestSeconds: 10,
            sets: makeWorkingSets('a1', 2, 0),
          },
          {
            id: 'a2',
            blockId: 'cir-a',
            blockPosition: 2,
            roundRestSeconds: 100,
            intraBlockRestSeconds: 10,
            sets: makeWorkingSets('a2', 2, 0),
          },
          {
            id: 'a3',
            blockId: 'cir-a',
            blockPosition: 3,
            roundRestSeconds: 100,
            intraBlockRestSeconds: 10,
            sets: makeWorkingSets('a3', 2, 0),
          },
        ],
      };

      session.exercises[0].sets[0].isCompleted = true;
      const d1 = getNextActiveSet(session, 'a1-s1');
      expect(d1.nextSlotLabel).toBe('A2');
      expect(d1.timerAction).toBe('INTRA_BLOCK');
      expect(d1.bannerLabel).toBe('Transizione ad A2');

      session.exercises[1].sets[0].isCompleted = true;
      const d2 = getNextActiveSet(session, 'a2-s1');
      expect(d2.nextSlotLabel).toBe('A3');
      expect(d2.timerAction).toBe('INTRA_BLOCK');
      expect(d2.bannerLabel).toBe('Transizione ad A3');

      session.exercises[2].sets[0].isCompleted = true;
      const d3 = getNextActiveSet(session, 'a3-s1');
      expect(d3.nextSlotLabel).toBe('A1');
      expect(d3.nextSetId).toBe('a1-s2');
      expect(d3.timerAction).toBe('END_OF_ROUND');
      expect(d3.restSeconds).toBe(100);
      expect(d3.bannerLabel).toBe('Recupero Giro 1 — Prossimo: A1');
    });
  });

  describe('getNextActiveSet — Asymmetric Sets (Spec A2 §2)', () => {
    it('handles A1=4 sets, A2=3 sets: rounds 1..3 rotate A1->A2->Rest, round 4 finishes block on A1', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'sup-asym',
            blockPosition: 1,
            roundRestSeconds: 90,
            intraBlockRestSeconds: null,
            sets: makeWorkingSets('a1', 4, 0),
          },
          {
            id: 'a2',
            blockId: 'sup-asym',
            blockPosition: 2,
            roundRestSeconds: 90,
            intraBlockRestSeconds: null,
            sets: makeWorkingSets('a2', 3, 0),
          },
        ],
      };

      // Complete rounds 1..3
      for (let round = 1; round <= 3; round += 1) {
        session.exercises[0].sets[round - 1].isCompleted = true;
        const afterA1 = getNextActiveSet(session, `a1-s${round}`);
        expect(afterA1.nextExerciseId).toBe('a2');
        expect(afterA1.nextSetId).toBe(`a2-s${round}`);

        session.exercises[1].sets[round - 1].isCompleted = true;
        const afterA2 = getNextActiveSet(session, `a2-s${round}`);
        expect(afterA2.nextExerciseId).toBe('a1');
        expect(afterA2.nextSetId).toBe(`a1-s${round + 1}`);
        expect(afterA2.timerAction).toBe('END_OF_ROUND');
        expect(afterA2.restSeconds).toBe(90);
        expect(afterA2.bannerLabel).toBe(`Recupero Giro ${round} — Prossimo: A1`);
      }

      // Round 4: complete A1 set 4 -> A2 exhausted -> session complete
      session.exercises[0].sets[3].isCompleted = true;
      const afterA1R4 = getNextActiveSet(session, 'a1-s4');
      expect(afterA1R4.blockCompleted).toBe(true);
      expect(afterA1R4.sessionCompleted).toBe(true);
      expect(afterA1R4.reason).toBe('SESSION_COMPLETED');
    });

    it('handles A1=5 sets, A2=3 sets: round 4 loops back to A1 set 5 with ASYMMETRIC_ROUND_CONTINUATION and roundRestSeconds', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'sup-asym5',
            blockPosition: 1,
            roundRestSeconds: 95,
            sets: makeWorkingSets('a1', 5, 4), // sets 1..4 completed
          },
          {
            id: 'a2',
            blockId: 'sup-asym5',
            blockPosition: 2,
            roundRestSeconds: 95,
            sets: makeWorkingSets('a2', 3, 3), // all 3 completed
          },
        ],
      };

      const d = getNextActiveSet(session, 'a1-s4');
      expect(d.reason).toBe('ASYMMETRIC_ROUND_CONTINUATION');
      expect(d.nextExerciseId).toBe('a1');
      expect(d.nextSetId).toBe('a1-s5');
      expect(d.nextSlotLabel).toBe('A1');
      expect(d.roundCompleted).toBe(4);
      expect(d.nextRound).toBe(5);
      expect(d.timerAction).toBe('END_OF_ROUND');
      expect(d.restSeconds).toBe(95);
      expect(d.bannerLabel).toBe('Recupero Giro 4 — Prossimo: A1');
    });

    it('handles A1=3 sets, A2=4 sets: after A2 set 3 continues to A2 set 4 with roundRestSeconds', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'sup-asym24',
            blockPosition: 1,
            roundRestSeconds: 80,
            sets: makeWorkingSets('a1', 3, 3),
          },
          {
            id: 'a2',
            blockId: 'sup-asym24',
            blockPosition: 2,
            roundRestSeconds: 80,
            sets: makeWorkingSets('a2', 4, 3),
          },
        ],
      };

      const d = getNextActiveSet(session, 'a2-s3');
      expect(d.reason).toBe('ASYMMETRIC_ROUND_CONTINUATION');
      expect(d.nextExerciseId).toBe('a2');
      expect(d.nextSetId).toBe('a2-s4');
      expect(d.timerAction).toBe('END_OF_ROUND');
      expect(d.restSeconds).toBe(80);
      expect(d.bannerLabel).toBe('Recupero Giro 3 — Prossimo: A2');
    });
  });

  describe('Edge Cases: Warmup Exclusion, Skip, On-the-Fly Sets, Out-of-Order, AutoAdvance, Block->Block', () => {
    it('excludes warmup sets from block rotation and roundRestSeconds', () => {
      expect(isWarmupSet({ isWarmup: true })).toBe(true);
      expect(isWarmupSet({ setType: 'WARMUP' })).toBe(true);
      expect(isWarmupSet({ setType: 'WORKING', isWarmup: false })).toBe(false);

      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'sup-w',
            blockPosition: 1,
            roundRestSeconds: 120,
            intraBlockRestSeconds: 20,
            sets: [
              { id: 'a1-wu1', setType: 'WARMUP', isWarmup: true, isCompleted: true },
              { id: 'a1-wu2', setType: 'WARMUP', isWarmup: false, isCompleted: false },
              { id: 'a1-w1', setType: 'WORKING', isCompleted: false },
            ],
          },
          {
            id: 'a2',
            blockId: 'sup-w',
            blockPosition: 2,
            roundRestSeconds: 120,
            intraBlockRestSeconds: 20,
            sets: [{ id: 'a2-w1', setType: 'WORKING', isCompleted: false }],
          },
        ],
      };

      const d1 = getNextActiveSet(session, 'a1-wu1');
      expect(d1.reason).toBe('WARMUP_EXCLUDED');
      expect(d1.timerAction).toBe('NONE');
      expect(d1.restSeconds).toBe(0);
      expect(d1.nextExerciseId).toBe('a1');
      expect(d1.nextSetId).toBe('a1-wu2');

      session.exercises[0].sets[1].isCompleted = true;
      const d2 = getNextActiveSet(session, 'a1-wu2');
      expect(d2.reason).toBe('WARMUP_EXCLUDED');
      expect(d2.timerAction).toBe('NONE');
      expect(d2.restSeconds).toBe(0);
      expect(d2.nextExerciseId).toBe('a1');
      expect(d2.nextSetId).toBe('a1-w1');
    });

    it('skips an exercise flagged isSkipped mid-circuit while keeping slot labels intact', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'cir-skip',
            blockPosition: 1,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 10,
            sets: makeWorkingSets('a1', 2, 1),
          },
          {
            id: 'a2',
            blockId: 'cir-skip',
            blockPosition: 2,
            isSkipped: true,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 10,
            sets: makeWorkingSets('a2', 2, 0),
          },
          {
            id: 'a3',
            blockId: 'cir-skip',
            blockPosition: 3,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 10,
            sets: makeWorkingSets('a3', 2, 0),
          },
        ],
      };

      const d1 = getNextActiveSet(session, 'a1-s1');
      expect(d1.nextExerciseId).toBe('a3');
      expect(d1.nextSlotLabel).toBe('A3');
      expect(d1.timerAction).toBe('INTRA_BLOCK');

      session.exercises[2].sets[0].isCompleted = true;
      const d2 = getNextActiveSet(session, 'a3-s1');
      expect(d2.nextExerciseId).toBe('a1');
      expect(d2.nextSetId).toBe('a1-s2');
      expect(d2.timerAction).toBe('END_OF_ROUND');
    });

    it('handles working sets added on-the-fly mid-session', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'sup-otf',
            blockPosition: 1,
            roundRestSeconds: 90,
            sets: makeWorkingSets('a1', 2, 2),
          },
          {
            id: 'a2',
            blockId: 'sup-otf',
            blockPosition: 2,
            roundRestSeconds: 90,
            sets: makeWorkingSets('a2', 2, 2),
          },
        ],
      };

      // User adds an extra working set on A1 on-the-fly before completing A2 set 2
      session.exercises[0].sets.push({
        id: 'a1-s3-extra',
        setType: 'WORKING',
        isWarmup: false,
        isCompleted: false,
        orderIndex: 3,
      });

      const d = getNextActiveSet(session, 'a2-s2');
      expect(d.blockCompleted).toBe(false);
      expect(d.nextExerciseId).toBe('a1');
      expect(d.nextSetId).toBe('a1-s3-extra');
      expect(d.timerAction).toBe('END_OF_ROUND');
      expect(d.restSeconds).toBe(90);
    });

    it('handles out-of-order manual completion (tapping A2 before A1 without skipping A1)', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'sup-ooo',
            blockPosition: 1,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 0,
            sets: makeWorkingSets('a1', 2, 0),
          },
          {
            id: 'a2',
            blockId: 'sup-ooo',
            blockPosition: 2,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 0,
            sets: makeWorkingSets('a2', 2, 0),
          },
        ],
      };

      // User manually completes A2 set 1 before A1 set 1
      session.exercises[1].sets[0].isCompleted = true;
      const d1 = getNextActiveSet(session, 'a2-s1');
      expect(d1.nextExerciseId).toBe('a1');
      expect(d1.nextSetId).toBe('a1-s1');
      expect(d1.nextSlotLabel).toBe('A1');
      expect(d1.timerAction).toBe('NONE'); // round 1 isn't finished yet!
      expect(d1.reason).toBe('INTRA_BLOCK_TRANSITION');

      // Now user completes A1 set 1 -> Round 1 complete -> END_OF_ROUND to A1 set 2
      session.exercises[0].sets[0].isCompleted = true;
      const d2 = getNextActiveSet(session, 'a1-s1');
      expect(d2.nextExerciseId).toBe('a1');
      expect(d2.nextSetId).toBe('a1-s2');
      expect(d2.timerAction).toBe('END_OF_ROUND');
      expect(d2.restSeconds).toBe(90);
      expect(d2.reason).toBe('END_OF_ROUND_WRAP');
    });

    it('respects autoAdvanceEnabled: false by still computing rest timer and recommendation while setting autoAdvanceApplied: false', () => {
      const session: LiveSessionState = {
        exercises: [
          {
            id: 'a1',
            blockId: 'sup-manual',
            blockPosition: 1,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 15,
            autoAdvanceEnabled: false,
            sets: makeWorkingSets('a1', 2, 1),
          },
          {
            id: 'a2',
            blockId: 'sup-manual',
            blockPosition: 2,
            roundRestSeconds: 90,
            intraBlockRestSeconds: 15,
            autoAdvanceEnabled: false,
            sets: makeWorkingSets('a2', 2, 0),
          },
        ],
      };

      const d1 = getNextActiveSet(session, 'a1-s1');
      expect(d1.autoAdvanceApplied).toBe(false);
      expect(d1.reason).toBe('AUTO_ADVANCE_DISABLED');
      expect(d1.timerAction).toBe('INTRA_BLOCK');
      expect(d1.restSeconds).toBe(15);
      expect(d1.nextExerciseId).toBe('a2');
      expect(d1.nextSetId).toBe('a2-s1');

      session.exercises[1].sets[0].isCompleted = true;
      const d2 = getNextActiveSet(session, 'a2-s1');
      expect(d2.autoAdvanceApplied).toBe(false);
      expect(d2.reason).toBe('AUTO_ADVANCE_DISABLED');
      expect(d2.timerAction).toBe('END_OF_ROUND');
      expect(d2.restSeconds).toBe(90);
      expect(d2.nextExerciseId).toBe('a1');
      expect(d2.nextSetId).toBe('a1-s2');
    });

    it('transitions cleanly from completed Block A to Block B (B1)', () => {
      const exercises: LiveSessionExerciseState[] = [
        {
          id: 'a1',
          blockId: 'blk-a',
          blockPosition: 1,
          roundRestSeconds: 90,
          sets: makeWorkingSets('a1', 1, 1),
        },
        {
          id: 'a2',
          blockId: 'blk-a',
          blockPosition: 2,
          roundRestSeconds: 90,
          sets: makeWorkingSets('a2', 1, 1),
        },
        {
          id: 'b1',
          blockId: 'blk-b',
          blockPosition: 1,
          roundRestSeconds: 120,
          sets: makeWorkingSets('b1', 2, 0),
        },
        {
          id: 'b2',
          blockId: 'blk-b',
          blockPosition: 2,
          roundRestSeconds: 120,
          sets: makeWorkingSets('b2', 2, 0),
        },
      ];

      const d = getNextActiveSet({ exercises }, 'a2-s1');
      expect(d.blockCompleted).toBe(true);
      expect(d.sessionCompleted).toBe(false);
      expect(d.reason).toBe('BLOCK_COMPLETED');
      expect(d.nextExerciseId).toBe('b1');
      expect(d.nextSetId).toBe('b1-s1');
      expect(d.nextSlotLabel).toBe('B1');
      expect(d.timerAction).toBe('END_OF_ROUND');
      expect(d.restSeconds).toBe(90);
      expect(d.bannerLabel).toBe('Blocco completato — Prossimo: B1');
    });
  });

  describe('resolveUndoSetEffect (Spec A2 §5)', () => {
    const session: LiveSessionState = {
      exercises: [
        {
          id: 'a1',
          blockId: 'blk-a',
          blockPosition: 1,
          roundRestSeconds: 90,
          sets: makeWorkingSets('a1', 2, 1),
        },
        {
          id: 'a2',
          blockId: 'blk-a',
          blockPosition: 2,
          roundRestSeconds: 90,
          sets: makeWorkingSets('a2', 2, 1),
        },
        {
          id: 'straight-b',
          blockId: null,
          sets: makeWorkingSets('sb', 2, 0),
        },
      ],
    };

    it('cancels active END_OF_ROUND rest timer and restores focus to A2 when A2 trigger set is undone', () => {
      const effect = resolveUndoSetEffect(session, 'a2-s1', {
        status: 'REST',
        lastCompletedSetClientId: 'a2-s1',
        restKind: 'END_OF_ROUND',
        blockId: 'blk-a',
      });

      expect(effect.cancelRestTimer).toBe(true);
      expect(effect.focusExerciseId).toBe('a2');
      expect(effect.focusSetId).toBe('a2-s1');
      expect(effect.focusSlotLabel).toBe('A2');
    });

    it('does not cancel timer if timer is already IDLE or belongs to a different trigger/block', () => {
      const idleEffect = resolveUndoSetEffect(session, 'a2-s1', {
        status: 'IDLE',
        lastCompletedSetClientId: 'a2-s1',
        restKind: 'END_OF_ROUND',
      });
      expect(idleEffect.cancelRestTimer).toBe(false);
      expect(idleEffect.focusExerciseId).toBe('a2');

      const unrelatedEffect = resolveUndoSetEffect(session, 'sb-s1', {
        status: 'REST',
        lastCompletedSetClientId: 'a2-s1',
        restKind: 'END_OF_ROUND',
        blockId: 'blk-a',
      });
      expect(unrelatedEffect.cancelRestTimer).toBe(false);
      expect(unrelatedEffect.focusExerciseId).toBe('straight-b');
      expect(unrelatedEffect.focusSlotLabel).toBeNull();
    });

    it('returns null focus safely if undoneSetId does not exist', () => {
      const missing = resolveUndoSetEffect(session, 'non-existent', {
        status: 'REST',
      });
      expect(missing).toEqual({
        cancelRestTimer: false,
        focusExerciseId: null,
        focusSetId: null,
        focusSlotLabel: null,
      });
    });
  });
});
