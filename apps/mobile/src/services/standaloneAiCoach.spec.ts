import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BiometricSource,
  HrvMetricType,
  WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
} from '@harukaizen/shared';
import { NodeSqliteAdapter } from '../../test/nodeSqliteAdapter';
import { initializeDatabase, resetDatabaseForTests } from '../db/client';
import { upsertDailyBiometricFromServer } from '../db/repositories/biometricsRepository';
import { createHydrationLog } from '../db/repositories/hydrationRepository';
import { createWorkoutLog } from '../db/repositories/workoutRepository';
import { updateLocalSettings } from '../db/repositories/settingsRepository';
import {
  buildLocalWellnessContext,
  generateDeterministicStandaloneReport,
} from './standaloneAiCoach';

describe('standaloneAiCoach (Sprint 11 Hybrid Enrichment)', () => {
  let db: NodeSqliteAdapter;

  beforeEach(async () => {
    db = new NodeSqliteAdapter(':memory:');
    await initializeDatabase(db, {
      skipSeed: true,
      skipLegacyMigration: true,
    });
  });

  afterEach(() => {
    resetDatabaseForTests();
    try {
      db.closeSync();
    } catch {
      // resetDatabaseForTests may already close the connection
    }
  });

  it('includes local hydration, wearable biometrics (Anti-Double-Counting), and muscle volume in context and report', () => {
    const todayYmd = new Date().toISOString().slice(0, 10);

    createHydrationLog(
      {
        amountMl: 750,
        loggedAt: `${todayYmd}T10:00:00.000Z`,
      },
      db,
    );

    upsertDailyBiometricFromServer(
      {
        id: 'bio-1',
        dateKey: todayYmd,
        source: BiometricSource.HEALTH_CONNECT,
        steps: 9420,
        sleepMinutes: 465,
        restingHeartRateBpm: 54,
        hrvMs: 68.5,
        hrvType: HrvMetricType.RMSSD,
        weightKg: 74.2,
        activeCaloriesKcal: 510,
      },
      db,
    );

    const nowIso = new Date().toISOString();
    db.runSync(
      `INSERT INTO local_exercises (id, name, category, primary_muscle_group, secondary_muscle_groups_json, is_unilateral, default_met_value, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'ex-bench-1',
        'Panca Piana Bilanciere',
        'CHEST',
        'CHEST',
        JSON.stringify(['TRICEPS', 'ANTERIOR_DELT']),
        0,
        5.0,
        nowIso,
        nowIso,
      ],
    );

    createWorkoutLog(
      {
        dayNameSnapshot: 'Push A',
        date: `${todayYmd}T12:00:00.000Z`,
        durationMinutes: 45,
        exercises: [
          {
            exerciseId: 'ex-bench-1',
            exerciseNameSnapshot: 'Panca Piana Bilanciere',
            sets: [
              { setType: 'WORKING', weightKg: 80, repsCompleted: 8 },
              { setType: 'WORKING', weightKg: 80, repsCompleted: 8 },
              { setType: 'WORKING', weightKg: 80, repsCompleted: 8 },
            ],
          },
        ],
      },
      db,
    );

    const snapshot = buildLocalWellnessContext();
    expect(snapshot.hydrationMl).toBe(750);
    expect(snapshot.biometrics).toMatchObject({
      dateKey: todayYmd,
      steps: 9420,
      sleepMinutes: 465,
      restingHeartRateBpm: 54,
      hrvMs: 68.5,
      hrvType: HrvMetricType.RMSSD,
      activeCaloriesKcal: 510,
      activeCaloriesDisclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
    });
    expect(snapshot.contextText).toContain('Idratazione oggi: 750');
    expect(snapshot.contextText).toContain('9420');
    expect(snapshot.contextText).toContain(WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT);
    expect(snapshot.muscleVolume?.totalEffectiveSets).toBeGreaterThan(0);

    const report = generateDeterministicStandaloneReport(snapshot);
    expect(report.isByokAi).toBe(false);
    expect(report.highlights.some((h) => h.includes('Idratazione: 750'))).toBe(true);
    expect(report.highlights.some((h) => h.includes('9420 passi'))).toBe(true);
    expect(report.highlights.some((h) => h.includes(WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT))).toBe(true);
    expect(report.highlights.some((h) => h.includes('Volume muscolare settimanale'))).toBe(true);
  });

  it('evaluates clinicalGuardrails for pregnancy and injects warnings into contextText', () => {
    updateLocalSettings(
      { isPregnant: true, targetMode: 'MANUAL', targetCalories: 1100 },
      undefined,
      db,
    );
    const snapshot = buildLocalWellnessContext();
    expect(snapshot.clinicalGuardrails.isPregnant).toBe(true);
    expect(snapshot.clinicalGuardrails.blockPrescriptiveDeficit).toBe(true);
    expect(snapshot.clinicalGuardrails.requiresClinicalWarning).toBe(true);
    expect(snapshot.contextText).toContain('Guardie cliniche attive');
  });
});
