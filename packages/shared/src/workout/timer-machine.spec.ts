import { describe, it, expect } from 'vitest';
import {
  createInitialTimerState,
  timerMachineReducer,
  TimerMachineState,
} from './timer-machine.js';

describe('Live Workout Timer State Machine (packages/shared)', () => {
  const baseTime = 1700000000000; // t0 in ms

  describe('Initial State & Defaults', () => {
    it('creates initial state in IDLE with FORCED mode as default', () => {
      const state = createInitialTimerState();
      expect(state.status).toBe('IDLE');
      expect(state.mode).toBe('FORCED');
      expect(state.canStartNextSet).toBe(true);
      expect(state.actualRestSeconds).toBeNull();
      expect(state.lastCompletedSetClientId).toBeNull();
      expect(state.targetEndTime).toBeNull();
      expect(state.secondsRemaining).toBe(0);
    });

    it('allows overriding mode to ADVISORY in initial state', () => {
      const state = createInitialTimerState({ mode: 'ADVISORY' });
      expect(state.mode).toBe('ADVISORY');
    });
  });

  describe('FORCED vs ADVISORY Rest Modes on FINISH_SET', () => {
    it('in FORCED mode: locks canStartNextSet to false until timer expires or SKIP_REST', () => {
      const state = createInitialTimerState({ mode: 'FORCED' });
      const nextState = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 },
        baseTime,
      );

      expect(nextState.status).toBe('REST');
      expect(nextState.canStartNextSet).toBe(false);
      expect(nextState.secondsRemaining).toBe(60);
      expect(nextState.targetEndTime).toBe(baseTime + 60000);
      expect(nextState.lastCompletedSetClientId).toBe('set-1');
      expect(nextState.restStartedAtMs).toBe(baseTime);
    });

    it('in ADVISORY mode: keeps canStartNextSet = true during REST countdown', () => {
      const state = createInitialTimerState({ mode: 'ADVISORY' });
      const nextState = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 90 },
        baseTime,
      );

      expect(nextState.status).toBe('REST');
      expect(nextState.canStartNextSet).toBe(true);
      expect(nextState.secondsRemaining).toBe(90);
    });
  });

  describe('Timer Expiry & SKIP_REST Behavior', () => {
    it('natural expiry on TICK transitions REST to NEXT_SET and unlocks canStartNextSet', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 30 },
        baseTime,
      );
      expect(state.canStartNextSet).toBe(false);

      // Advance by 15s
      state = timerMachineReducer(state, { type: 'TICK', nowMs: baseTime + 15000 }, baseTime + 15000);
      expect(state.status).toBe('REST');
      expect(state.secondsRemaining).toBe(15);
      expect(state.canStartNextSet).toBe(false);

      // Advance by 30s (timer expires)
      state = timerMachineReducer(state, { type: 'TICK', nowMs: baseTime + 30000 }, baseTime + 30000);
      expect(state.status).toBe('NEXT_SET');
      expect(state.secondsRemaining).toBe(0);
      expect(state.targetEndTime).toBeNull();
      expect(state.canStartNextSet).toBe(true);
    });

    it('SKIP_REST unlocks canStartNextSet immediately while keeping restStartedAtMs for actualRestSeconds measurement', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 },
        baseTime,
      );

      // User skips rest at 20s
      state = timerMachineReducer(state, { type: 'SKIP_REST' }, baseTime + 20000);
      expect(state.status).toBe('NEXT_SET');
      expect(state.canStartNextSet).toBe(true);
      expect(state.secondsRemaining).toBe(0);
      // Measurement continues ticking
      expect(state.restStartedAtMs).toBe(baseTime);

      // When user starts next set at 25s, actualRestSeconds is 25s!
      state = timerMachineReducer(state, { type: 'START_WORK', clientSideId: 'set-2' }, baseTime + 25000);
      expect(state.status).toBe('WORK');
      expect(state.actualRestSeconds).toBe(25);
      expect(state.lastCompletedSetClientId).toBe('set-1');
    });
  });

  describe('Pause & Resume Tracking with actualRestSeconds', () => {
    it('deducts paused duration from actualRestSeconds when starting next work set', () => {
      let state = createInitialTimerState();
      // Finish set-1 at t0, rest 60s
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 },
        baseTime,
      );

      // Pause at t0 + 10s
      state = timerMachineReducer(state, { type: 'PAUSE' }, baseTime + 10000);
      expect(state.status).toBe('PAUSED');
      expect(state.previousStatus).toBe('REST');
      expect(state.pausedAtMs).toBe(baseTime + 10000);

      // Resume at t0 + 30s (paused for 20s)
      state = timerMachineReducer(state, { type: 'RESUME' }, baseTime + 30000);
      expect(state.status).toBe('REST');
      expect(state.pausedAccumulatedMs).toBe(20000);
      expect(state.pausedAtMs).toBeNull();
      // Target end time deferred by 20s
      expect(state.targetEndTime).toBe(baseTime + 80000);

      // User starts next work set at t0 + 50s
      // Total wall clock elapsed = 50s, minus 20s pause = 30s actual rest!
      state = timerMachineReducer(state, { type: 'START_WORK', clientSideId: 'set-2' }, baseTime + 50000);
      expect(state.status).toBe('WORK');
      expect(state.actualRestSeconds).toBe(30);
    });
  });

  describe('Quick Adjustments (+/- 15s)', () => {
    it('ADD_SECONDS increases targetEndTime and secondsRemaining', () => {
      let state = createInitialTimerState();
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 },
        baseTime,
      );

      state = timerMachineReducer(state, { type: 'ADD_SECONDS', seconds: 15 }, baseTime);
      expect(state.secondsRemaining).toBe(75);
      expect(state.targetEndTime).toBe(baseTime + 75000);
      expect(state.totalDurationSeconds).toBe(75);
    });

    it('SUBTRACT_SECONDS decreases remaining time clamped to current time', () => {
      let state = createInitialTimerState();
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 20 },
        baseTime,
      );

      state = timerMachineReducer(state, { type: 'SUBTRACT_SECONDS', seconds: 15 }, baseTime);
      expect(state.secondsRemaining).toBe(5);
      expect(state.targetEndTime).toBe(baseTime + 5000);
      expect(state.totalDurationSeconds).toBe(5);
    });
  });

  describe('Clock Rollback & Clock Jump Protection', () => {
    it('protects against system clock jumping backwards by 30 minutes', () => {
      let state = createInitialTimerState();
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 },
        baseTime,
      );

      // Clock jumps back 30 minutes (nowMs = baseTime - 1800000)
      const jumpedBackMs = baseTime - 1800000;
      state = timerMachineReducer(state, { type: 'TICK', nowMs: jumpedBackMs }, jumpedBackMs);

      // secondsRemaining must not explode to 1860 seconds, it must be capped to totalDurationSeconds
      expect(state.secondsRemaining).toBeLessThanOrEqual(60);
      expect(state.secondsRemaining).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Pure JSON Serializability Round-Trip', () => {
    it('serializes to JSON and restores perfectly without state loss', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-alpha', restSeconds: 90 },
        baseTime,
      );
      state = timerMachineReducer(state, { type: 'PAUSE' }, baseTime + 15000);

      const jsonStr = JSON.stringify(state);
      const restored: TimerMachineState = JSON.parse(jsonStr);

      expect(restored).toEqual(state);

      // State machine continues normally from restored state
      const resumed = timerMachineReducer(restored, { type: 'RESUME' }, baseTime + 25000);
      expect(resumed.status).toBe('REST');
      expect(resumed.pausedAccumulatedMs).toBe(10000);
    });
  });

  describe('Last Set Without Rest & FINISH_SESSION Behavior', () => {
    it('transitions immediately to NEXT_SET if restSeconds is 0', () => {
      const state = createInitialTimerState({ mode: 'FORCED' });
      const nextState = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'final-set', restSeconds: 0 },
        baseTime,
      );

      expect(nextState.status).toBe('NEXT_SET');
      expect(nextState.canStartNextSet).toBe(true);
      expect(nextState.targetEndTime).toBeNull();
      expect(nextState.secondsRemaining).toBe(0);
    });

    it('FINISH_SESSION without START_WORK has null actualRestSeconds', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(state, { type: 'FINISH_SET', clientSideId: 'final-set', restSeconds: 60 }, baseTime);

      // User finishes session directly without starting another work set
      state = timerMachineReducer(state, { type: 'FINISH_SESSION' }, baseTime + 15000);
      expect(state.status).toBe('DONE');
      expect(state.actualRestSeconds).toBeNull();
      expect(state.canStartNextSet).toBe(false);
    });
  });

  describe('PREPARATION and Recovery Measurement Continuity', () => {
    it('PREPARATION between REST and WORK does not reset restStartedAtMs', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      // Finish set 1 at t0, rest 60s
      state = timerMachineReducer(state, { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 }, baseTime);

      // Advance by 30s
      state = timerMachineReducer(state, { type: 'TICK', nowMs: baseTime + 30000 }, baseTime + 30000);

      // Start preparation for next set (10s)
      state = timerMachineReducer(state, { type: 'START_PREPARATION', durationSeconds: 10 }, baseTime + 30000);
      expect(state.status).toBe('PREPARATION');
      expect(state.restStartedAtMs).toBe(baseTime); // Non azzerato!

      // Preparation finishes at t0 + 40s -> START_WORK
      state = timerMachineReducer(state, { type: 'START_WORK', clientSideId: 'set-2' }, baseTime + 40000);
      expect(state.status).toBe('WORK');
      expect(state.actualRestSeconds).toBe(40); // 30s rest + 10s prep
      expect(state.lastCompletedSetClientId).toBe('set-1');
    });
  });

  describe('TICK Idempotence and Invalid Event Rejection', () => {
    it('repeated TICK at same nowMs is idempotent', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(state, { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 }, baseTime);

      const tick1 = timerMachineReducer(state, { type: 'TICK', nowMs: baseTime + 10000 }, baseTime + 10000);
      const tick2 = timerMachineReducer(tick1, { type: 'TICK', nowMs: baseTime + 10000 }, baseTime + 10000);
      expect(tick1).toEqual(tick2);
    });

    it('ignores invalid events for the current state without side effects', () => {
      const state = createInitialTimerState(); // IDLE
      const afterResume = timerMachineReducer(state, { type: 'RESUME' }, baseTime);
      expect(afterResume).toBe(state);

      const afterPause = timerMachineReducer(state, { type: 'PAUSE' }, baseTime);
      expect(afterPause).toBe(state);

      const afterSkip = timerMachineReducer(state, { type: 'SKIP_REST' }, baseTime);
      expect(afterSkip).toBe(state);
    });

    it('natural rest expiry transitions to NEXT_SET with canStart true and keeps rest measurement open until START_WORK', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      // Inizia recupero di 60s
      state = timerMachineReducer(
        state,
        { type: 'START_REST', clientSideId: 'set-alpha', restSeconds: 60 },
        baseTime,
      );
      expect(state.status).toBe('REST');
      expect(state.canStartNextSet).toBe(false);
      expect(state.restStartedAtMs).toBe(baseTime);

      // TICK dopo 65s (scadenza naturale del recupero)
      const afterExpiry = timerMachineReducer(
        state,
        { type: 'TICK', nowMs: baseTime + 65000 },
        baseTime + 65000,
      );
      expect(afterExpiry.status).toBe('NEXT_SET');
      expect(afterExpiry.canStartNextSet).toBe(true);
      expect(afterExpiry.secondsRemaining).toBe(0);
      expect(afterExpiry.targetEndTime).toBeNull();
      // Misurazione NON chiusa: restStartedAtMs è preservato e actualRestSeconds non è ancora calcolato
      expect(afterExpiry.restStartedAtMs).toBe(baseTime);
      expect(afterExpiry.actualRestSeconds).toBeNull();

      // Quando l'utente avvia la serie successiva a t0 + 75s (ha atteso 15s in più dopo la fine del timer)
      const nextWork = timerMachineReducer(
        afterExpiry,
        { type: 'START_WORK', clientSideId: 'set-beta' },
        baseTime + 75000,
      );
      expect(nextWork.status).toBe('WORK');
      expect(nextWork.actualRestSeconds).toBe(75); // Misurazione chiusa correttamente a 75s
      expect(nextWork.lastCompletedSetClientId).toBe('set-alpha');
    });

    it('FINISH_WORK without START_REST transitions to NEXT_SET without starting rest timer and ignores invalid sequences safely', () => {
      let state = createInitialTimerState();
      state = timerMachineReducer(state, { type: 'START_WORK', clientSideId: 'set-1' }, baseTime);
      expect(state.status).toBe('WORK');

      // FINISH_WORK senza START_REST (es. utente salta o non pianifica recupero)
      state = timerMachineReducer(state, { type: 'FINISH_WORK', clientSideId: 'set-1' }, baseTime + 45000);
      expect(state.status).toBe('NEXT_SET');
      expect(state.lastCompletedSetClientId).toBe('set-1');
      expect(state.canStartNextSet).toBe(true);
      expect(state.restStartedAtMs).toBeNull();
      expect(state.targetEndTime).toBeNull();

      // Sequenze non valide ignorate senza eccezioni:
      // 1. FINISH_WORK chiamato quando non in WORK
      const finishWorkAgain = timerMachineReducer(state, { type: 'FINISH_WORK', clientSideId: 'set-1' }, baseTime + 46000);
      expect(finishWorkAgain).toBe(state);

      // 2. SKIP_REST quando non in REST o PAUSED
      const skipWhenNotRest = timerMachineReducer(state, { type: 'SKIP_REST' }, baseTime + 47000);
      expect(skipWhenNotRest).toBe(state);

      // 3. RESUME quando non in PAUSED
      const resumeWhenNotPaused = timerMachineReducer(state, { type: 'RESUME' }, baseTime + 48000);
      expect(resumeWhenNotPaused).toBe(state);

      // 4. ADD_SECONDS / SUBTRACT_SECONDS senza targetEndTime
      const addWithoutTarget = timerMachineReducer(state, { type: 'ADD_SECONDS', seconds: 15 }, baseTime + 49000);
      expect(addWithoutTarget).toBe(state);

      // 5. EXTEND_REST quando non in REST
      const extendWhenNotRest = timerMachineReducer(state, { type: 'EXTEND_REST', additionalSeconds: 30 }, baseTime + 50000);
      expect(extendWhenNotRest).toBe(state);
    });

    it('START_WORK after PREPARATION with pause resets pause accumulator and sets work state correctly', () => {
      let state = createInitialTimerState();
      // Avvia preparazione di 30s
      state = timerMachineReducer(
        state,
        { type: 'START_PREPARATION', durationSeconds: 30 },
        baseTime,
      );
      expect(state.status).toBe('PREPARATION');
      expect(state.secondsRemaining).toBe(30);
      expect(state.targetEndTime).toBe(baseTime + 30000);

      // Pausa a 10s dall'inizio
      state = timerMachineReducer(state, { type: 'PAUSE' }, baseTime + 10000);
      expect(state.status).toBe('PAUSED');
      expect(state.previousStatus).toBe('PREPARATION');
      expect(state.pausedAtMs).toBe(baseTime + 10000);

      // Ripresa dopo 15s di pausa (a baseTime + 25000)
      state = timerMachineReducer(state, { type: 'RESUME' }, baseTime + 25000);
      expect(state.status).toBe('PREPARATION');
      expect(state.pausedAccumulatedMs).toBe(15000);
      expect(state.targetEndTime).toBe(baseTime + 45000); // 30s durata + 15s pausa

      // TICK a baseTime + 45000 (completamento naturale preparazione)
      state = timerMachineReducer(state, { type: 'TICK', nowMs: baseTime + 45000 }, baseTime + 45000);
      expect(state.status).toBe('WORK');
      expect(state.canStartNextSet).toBe(true);

      // Avvio esplicito di START_WORK a tempo (es. isometrico 45s)
      state = timerMachineReducer(
        state,
        { type: 'START_WORK', clientSideId: 'time-set-1', isTimeBased: true, durationSeconds: 45 },
        baseTime + 45000,
      );
      expect(state.status).toBe('WORK');
      expect(state.targetEndTime).toBe(baseTime + 45000 + 45000);
      expect(state.secondsRemaining).toBe(45);
      // pausedAccumulatedMs azzerato per la nuova serie di lavoro
      expect(state.pausedAccumulatedMs).toBe(0);
    });

    it('distinguishes EXTEND_REST (modifying planned rest target) from ADD_SECONDS (delta offset)', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      // Inizia recupero di 60s
      state = timerMachineReducer(
        state,
        { type: 'START_REST', clientSideId: 'set-1', restSeconds: 60 },
        baseTime,
      );
      expect(state.totalDurationSeconds).toBe(60);
      expect(state.targetEndTime).toBe(baseTime + 60000);

      // A 20s, l'utente estende il recupero portandolo a 90s totali (EXTEND_REST)
      state = timerMachineReducer(
        state,
        { type: 'EXTEND_REST', targetRestSeconds: 90 },
        baseTime + 20000,
      );
      expect(state.totalDurationSeconds).toBe(90);
      expect(state.targetEndTime).toBe(baseTime + 90000);
      expect(state.secondsRemaining).toBe(70);

      // ADD_SECONDS aggiunge un incremento secco di +15s (portando il target a 105s totali)
      state = timerMachineReducer(
        state,
        { type: 'ADD_SECONDS', seconds: 15 },
        baseTime + 20000,
      );
      expect(state.totalDurationSeconds).toBe(105);
      expect(state.targetEndTime).toBe(baseTime + 105000);
      expect(state.secondsRemaining).toBe(85);
    });

    it('preserves accurate secondsRemaining on EXTEND_REST, ADD_SECONDS, SUBTRACT_SECONDS, and RESUME while PAUSED', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 },
        baseTime,
      );

      // Pause after 10s (50s remaining)
      state = timerMachineReducer(state, { type: 'PAUSE' }, baseTime + 10000);
      expect(state.status).toBe('PAUSED');

      // While paused for 60s (nowMs = baseTime + 70000 > targetEndTime), adjust timer
      state = timerMachineReducer(
        state,
        { type: 'EXTEND_REST', additionalSeconds: 30 },
        baseTime + 70000,
      );
      expect(state.secondsRemaining).toBe(80);

      state = timerMachineReducer(state, { type: 'ADD_SECONDS', seconds: 10 }, baseTime + 70000);
      expect(state.secondsRemaining).toBe(90);

      state = timerMachineReducer(state, { type: 'SUBTRACT_SECONDS', seconds: 25 }, baseTime + 70000);
      expect(state.secondsRemaining).toBe(65);

      // Resume at baseTime + 70000 -> 60s pause added to targetEndTime
      state = timerMachineReducer(state, { type: 'RESUME' }, baseTime + 70000);
      expect(state.status).toBe('REST');
      expect(state.secondsRemaining).toBe(65);
      expect(state.pausedAccumulatedMs).toBe(60000);
    });

    it('recomputes secondsRemaining on RESUME even when PAUSE occurred between ticks', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 },
        baseTime,
      );

      // Pause at +12s without an intervening TICK (secondsRemaining was 60)
      state = timerMachineReducer(state, { type: 'PAUSE' }, baseTime + 12000);
      // Resume after 20s pause
      state = timerMachineReducer(state, { type: 'RESUME' }, baseTime + 32000);

      expect(state.status).toBe('REST');
      expect(state.secondsRemaining).toBe(48);
    });

    it('accounts for paused duration and clears previousStatus when SKIP_REST is dispatched while PAUSED', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(
        state,
        { type: 'FINISH_SET', clientSideId: 'set-1', restSeconds: 60 },
        baseTime,
      );

      // Pause at +10s
      state = timerMachineReducer(state, { type: 'PAUSE' }, baseTime + 10000);
      expect(state.previousStatus).toBe('REST');

      // Skip rest after 30s pause (at +40s)
      state = timerMachineReducer(state, { type: 'SKIP_REST' }, baseTime + 40000);
      expect(state.status).toBe('NEXT_SET');
      expect(state.previousStatus).toBeUndefined();
      expect(state.pausedAtMs).toBeNull();
      expect(state.pausedAccumulatedMs).toBe(30000);

      // Start work 5s later (at +45s): actual rest = 10s + 5s = 15s (30s pause excluded)
      state = timerMachineReducer(state, { type: 'START_WORK', clientSideId: 'set-2' }, baseTime + 45000);
      expect(state.actualRestSeconds).toBe(15);
    });
  });

  describe('Superset & Circuit Rest Kinds (INTRA_BLOCK, END_OF_ROUND, CANCEL_REST, RESET_ALL)', () => {
    it('defaults restKind to STANDARD and restContextLabel to null when omitted', () => {
      const initial = createInitialTimerState();
      expect(initial.restKind).toBe('STANDARD');
      expect(initial.restContextLabel).toBeNull();

      const resting = timerMachineReducer(
        initial,
        { type: 'FINISH_SET', clientSideId: 'set-std', restSeconds: 60 },
        baseTime,
      );
      expect(resting.status).toBe('REST');
      expect(resting.restKind).toBe('STANDARD');
      expect(resting.restContextLabel).toBeNull();
    });

    it('handles INTRA_BLOCK micro-pause start, skip, and natural completion', () => {
      const initial = createInitialTimerState({ mode: 'ADVISORY' });

      // Start intra-block micro-pause (15s)
      const intra = timerMachineReducer(
        initial,
        {
          type: 'START_REST',
          clientSideId: 'a1-set-1',
          restSeconds: 15,
          restKind: 'INTRA_BLOCK',
          restContextLabel: 'Transizione ad A2',
        },
        baseTime,
      );
      expect(intra.status).toBe('REST');
      expect(intra.restKind).toBe('INTRA_BLOCK');
      expect(intra.restContextLabel).toBe('Transizione ad A2');
      expect(intra.secondsRemaining).toBe(15);

      // Skip micro-pause resets restKind and clears restContextLabel
      const skipped = timerMachineReducer(intra, { type: 'SKIP_REST' }, baseTime + 5000);
      expect(skipped.status).toBe('NEXT_SET');
      expect(skipped.restKind).toBe('STANDARD');
      expect(skipped.restContextLabel).toBeNull();
      expect(skipped.canStartNextSet).toBe(true);

      // Start another INTRA_BLOCK micro-pause via FINISH_SET and let it complete naturally
      const intra2 = timerMachineReducer(
        skipped,
        {
          type: 'FINISH_SET',
          clientSideId: 'a2-set-1',
          restSeconds: 10,
          restKind: 'INTRA_BLOCK',
          restContextLabel: 'Transizione ad A3',
        },
        baseTime + 10000,
      );
      expect(intra2.restKind).toBe('INTRA_BLOCK');
      expect(intra2.restContextLabel).toBe('Transizione ad A3');

      const completed = timerMachineReducer(
        intra2,
        { type: 'TICK', nowMs: baseTime + 20000 },
        baseTime + 20000,
      );
      expect(completed.status).toBe('NEXT_SET');
      expect(completed.restKind).toBe('STANDARD');
      expect(completed.restContextLabel).toBeNull();
      expect(completed.targetEndTime).toBeNull();
    });

    it('handles END_OF_ROUND with context label across PAUSE/RESUME and completion', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(
        state,
        {
          type: 'FINISH_SET',
          clientSideId: 'a2-round-1',
          restSeconds: 90,
          restKind: 'END_OF_ROUND',
          restContextLabel: 'Recupero Giro 1 — Prossimo: A1',
        },
        baseTime,
      );

      expect(state.status).toBe('REST');
      expect(state.restKind).toBe('END_OF_ROUND');
      expect(state.restContextLabel).toBe('Recupero Giro 1 — Prossimo: A1');
      expect(state.canStartNextSet).toBe(false);

      // Pause & Resume preserves restKind and restContextLabel
      state = timerMachineReducer(state, { type: 'PAUSE' }, baseTime + 10000);
      expect(state.status).toBe('PAUSED');
      expect(state.restKind).toBe('END_OF_ROUND');
      expect(state.restContextLabel).toBe('Recupero Giro 1 — Prossimo: A1');

      state = timerMachineReducer(state, { type: 'RESUME' }, baseTime + 25000);
      expect(state.status).toBe('REST');
      expect(state.restKind).toBe('END_OF_ROUND');
      expect(state.restContextLabel).toBe('Recupero Giro 1 — Prossimo: A1');

      // Natural expiry clears context label and resets restKind
      state = timerMachineReducer(state, { type: 'TICK', nowMs: baseTime + 105000 }, baseTime + 105000);
      expect(state.status).toBe('NEXT_SET');
      expect(state.restKind).toBe('STANDARD');
      expect(state.restContextLabel).toBeNull();
      expect(state.canStartNextSet).toBe(true);
    });

    it('CANCEL_REST from REST and PAUSED returns to IDLE and preserves workout progress', () => {
      let state = createInitialTimerState({
        mode: 'FORCED',
        currentExerciseIndex: 2,
        currentSetIndex: 1,
        actualRestSeconds: 75,
      });

      // Start END_OF_ROUND rest
      state = timerMachineReducer(
        state,
        {
          type: 'FINISH_SET',
          clientSideId: 'a2-set-2',
          restSeconds: 90,
          restKind: 'END_OF_ROUND',
          restContextLabel: 'Recupero Giro 2 — Prossimo: A1',
        },
        baseTime,
      );
      expect(state.status).toBe('REST');

      // Undo while REST
      const cancelledFromRest = timerMachineReducer(
        state,
        { type: 'CANCEL_REST', nowMs: baseTime + 5000 },
        baseTime + 5000,
      );
      expect(cancelledFromRest.status).toBe('IDLE');
      expect(cancelledFromRest.restKind).toBe('STANDARD');
      expect(cancelledFromRest.restContextLabel).toBeNull();
      expect(cancelledFromRest.targetEndTime).toBeNull();
      expect(cancelledFromRest.secondsRemaining).toBe(0);
      expect(cancelledFromRest.totalDurationSeconds).toBe(0);
      expect(cancelledFromRest.restStartedAtMs).toBeNull();
      expect(cancelledFromRest.pausedAtMs).toBeNull();
      expect(cancelledFromRest.pausedAccumulatedMs).toBe(0);
      expect(cancelledFromRest.canStartNextSet).toBe(true);
      // Preserves workout progress
      expect(cancelledFromRest.currentExerciseIndex).toBe(2);
      expect(cancelledFromRest.currentSetIndex).toBe(1);
      expect(cancelledFromRest.actualRestSeconds).toBe(75);
      expect(cancelledFromRest.mode).toBe('FORCED');

      // Start INTRA_BLOCK rest, pause, then CANCEL_REST from PAUSED
      let pausedState = timerMachineReducer(
        cancelledFromRest,
        {
          type: 'START_REST',
          clientSideId: 'a1-set-3',
          restSeconds: 20,
          restKind: 'INTRA_BLOCK',
          restContextLabel: 'Transizione ad A2',
        },
        baseTime + 10000,
      );
      pausedState = timerMachineReducer(pausedState, { type: 'PAUSE' }, baseTime + 15000);
      expect(pausedState.status).toBe('PAUSED');

      const cancelledFromPaused = timerMachineReducer(
        pausedState,
        { type: 'CANCEL_REST' },
        baseTime + 20000,
      );
      expect(cancelledFromPaused.status).toBe('IDLE');
      expect(cancelledFromPaused.previousStatus).toBeUndefined();
      expect(cancelledFromPaused.restKind).toBe('STANDARD');
      expect(cancelledFromPaused.restContextLabel).toBeNull();
      expect(cancelledFromPaused.pausedAtMs).toBeNull();
      expect(cancelledFromPaused.restStartedAtMs).toBeNull();
      expect(cancelledFromPaused.currentExerciseIndex).toBe(2);
      expect(cancelledFromPaused.currentSetIndex).toBe(1);

      // CANCEL_REST from NEXT_SET (after timer completed) also resets to IDLE
      let completedRest = timerMachineReducer(
        cancelledFromPaused,
        {
          type: 'START_REST',
          clientSideId: 'a1-set-4',
          restSeconds: 10,
          restKind: 'END_OF_ROUND',
          restContextLabel: 'Recupero Giro 3 — Prossimo: A1',
        },
        baseTime + 21000,
      );
      completedRest = timerMachineReducer(
        completedRest,
        { type: 'TICK', nowMs: baseTime + 31000 },
        baseTime + 31000,
      );
      expect(completedRest.status).toBe('NEXT_SET');
      const cancelledFromCompleted = timerMachineReducer(
        completedRest,
        { type: 'CANCEL_REST', nowMs: baseTime + 32000 },
        baseTime + 32000,
      );
      expect(cancelledFromCompleted.status).toBe('IDLE');
      expect(cancelledFromCompleted.restKind).toBe('STANDARD');
      expect(cancelledFromCompleted.restContextLabel).toBeNull();
      expect(cancelledFromCompleted.currentExerciseIndex).toBe(2);
      expect(cancelledFromCompleted.currentSetIndex).toBe(1);

      // CANCEL_REST on IDLE is a no-op
      const noop = timerMachineReducer(cancelledFromCompleted, { type: 'CANCEL_REST' }, baseTime + 35000);
      expect(noop).toBe(cancelledFromCompleted);
    });

    it('RESET_ALL resets restKind, restContextLabel, and all progress back to IDLE', () => {
      let state = createInitialTimerState({
        mode: 'ADVISORY',
        currentExerciseIndex: 3,
        currentSetIndex: 2,
      });
      state = timerMachineReducer(
        state,
        {
          type: 'START_REST',
          clientSideId: 'b1-set-2',
          restSeconds: 60,
          restKind: 'END_OF_ROUND',
          restContextLabel: 'Recupero Giro 2 — Prossimo: B1',
        },
        baseTime,
      );

      const reset = timerMachineReducer(state, { type: 'RESET_ALL' }, baseTime + 10000);
      expect(reset.status).toBe('IDLE');
      expect(reset.mode).toBe('ADVISORY');
      expect(reset.restKind).toBe('STANDARD');
      expect(reset.restContextLabel).toBeNull();
      expect(reset.currentExerciseIndex).toBe(0);
      expect(reset.currentSetIndex).toBe(0);
      expect(reset.lastCompletedSetClientId).toBeNull();
    });

    it('preserves restKind and restContextLabel across JSON serialization/hydration round-trip', () => {
      let state = createInitialTimerState({ mode: 'FORCED' });
      state = timerMachineReducer(
        state,
        {
          type: 'FINISH_SET',
          clientSideId: 'c1-set-1',
          restSeconds: 45,
          restKind: 'END_OF_ROUND',
          restContextLabel: 'Recupero Giro 1 — Prossimo: C1',
        },
        baseTime,
      );

      const restored: TimerMachineState = JSON.parse(JSON.stringify(state));
      expect(restored).toEqual(state);
      expect(restored.restKind).toBe('END_OF_ROUND');
      expect(restored.restContextLabel).toBe('Recupero Giro 1 — Prossimo: C1');

      const ticked = timerMachineReducer(restored, { type: 'TICK', nowMs: baseTime + 15000 }, baseTime + 15000);
      expect(ticked.secondsRemaining).toBe(30);
      expect(ticked.restKind).toBe('END_OF_ROUND');
      expect(ticked.restContextLabel).toBe('Recupero Giro 1 — Prossimo: C1');
    });
  });
});

