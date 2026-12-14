import { describe, expect, it } from 'vitest';
import {
  ADAPTIVE_TDEE_CONSTANTS,
  buildWeeklyCheckInProposal,
  calculateAdaptiveTdee,
  calculateWeightTrend,
} from './adaptive-tdee.js';

function addDaysIso(baseDate: string, days: number): string {
  const d = new Date(`${baseDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describe('Adaptive TDEE V2 Engine (EWMA & Regression)', () => {
  it('smooths fluctuating weigh-ins via EWMA with gap awareness and deduplicates same-day logs', () => {
    const start = '2026-11-01';
    const weighIns = [
      { date: start, weightKg: 80.0 },
      { date: addDaysIso(start, 1), weightKg: 81.2 }, // water spike
      { date: addDaysIso(start, 3), weightKg: 79.8 },
      { date: addDaysIso(start, 5), weightKg: 79.9 },
      { date: addDaysIso(start, 5), weightKg: 79.6 }, // same-day later weigh-in wins
      { date: addDaysIso(start, 7), weightKg: 79.4 },
    ];

    const trend = calculateWeightTrend(weighIns);
    expect(trend.weighInDaysCount).toBe(5);
    expect(trend.spanDays).toBe(7);
    expect(trend.startTrendWeightKg).toBe(80.0);
    // EWMA dampens spike & tracks gentle drop
    expect(trend.currentTrendWeightKg).toBeLessThan(80.2);
    expect(trend.series[1].trendWeightKg).toBeLessThan(80.5);
  });

  it('regresses energy expenditure accurately using 7700 kcal/kg, blends prior, and respects weekly shift clamp', () => {
    const start = '2026-11-01';
    // 14 days losing ~1.2 kg on 2550 kcal/day -> true expenditure exceeds 3000 kcal, well above ~2640 Mifflin prior
    const weighIns = Array.from({ length: 15 }, (_, i) => ({
      date: addDaysIso(start, i),
      weightKg: 80.0 - (i * 1.2) / 14,
    }));
    const dailyIntakes = Array.from({ length: 14 }, (_, i) => ({
      date: addDaysIso(start, i),
      calories: 2550,
    }));

    const { proposal } = calculateAdaptiveTdee({
      weighIns,
      dailyIntakes,
      tdeeInput: {
        heightCm: 180,
        sex: 'M',
        birthDate: '1994-05-10',
        lifestyleMultiplier: 1.5,
        targetMode: 'AUTO',
        goalType: 'CUT',
        deficitPct: 15,
      },
    });

    expect(proposal.status).toBe('READY');
    expect(proposal.canPropose).toBe(true);
    expect(proposal.confidence).toBe('HIGH');
    expect(proposal.estimatedTdeeKcal).not.toBeNull();
    expect(proposal.estimatedTdeeKcal!).toBeGreaterThan(proposal.priorTdeeKcal!);
    expect(proposal.estimatedTdeeKcal! - proposal.priorTdeeKcal!).toBeLessThanOrEqual(
      ADAPTIVE_TDEE_CONSTANTS.MAX_WEEKLY_TDEE_SHIFT_KCAL,
    );
    expect(Math.abs(proposal.calorieDeltaFromPrevious)).toBeLessThanOrEqual(
      ADAPTIVE_TDEE_CONSTANTS.MAX_WEEKLY_TARGET_DELTA_KCAL,
    );

    // Extreme low intake + weight gain is clamped to -MAX_WEEKLY_TDEE_SHIFT_KCAL (-150)
    const heavyGain = calculateAdaptiveTdee({
      weighIns: Array.from({ length: 15 }, (_, i) => ({
        date: addDaysIso(start, i),
        weightKg: 75.0 + (i * 1.5) / 14,
      })),
      dailyIntakes: Array.from({ length: 14 }, (_, i) => ({
        date: addDaysIso(start, i),
        calories: 1400,
      })),
      previousAdaptiveTdeeKcal: 2600,
      tdeeInput: {
        heightCm: 180,
        sex: 'M',
        birthDate: '1994-05-10',
        lifestyleMultiplier: 1.5,
        targetMode: 'AUTO',
        goalType: 'CUT',
        deficitPct: 15,
      },
    });
    expect(heavyGain.proposal.estimatedTdeeKcal).toBe(2450);
    expect(Math.abs(heavyGain.proposal.calorieDeltaFromPrevious)).toBeLessThanOrEqual(
      ADAPTIVE_TDEE_CONSTANTS.MAX_WEEKLY_TARGET_DELTA_KCAL,
    );
  });

  it('ignores incomplete food logging days (< 500 kcal) and requires 4 weigh-ins in 7+ days and 7 complete days', () => {
    const start = '2026-11-01';
    const weighIns = [
      { date: start, weightKg: 75 },
      { date: addDaysIso(start, 3), weightKg: 74.8 },
      { date: addDaysIso(start, 6), weightKg: 74.7 },
      { date: addDaysIso(start, 9), weightKg: 74.5 },
    ];
    // Only 6 valid >=500 kcal days plus two tiny (<500) incomplete days
    const dailyIntakes = [
      { date: addDaysIso(start, 0), calories: 1900 },
      { date: addDaysIso(start, 1), calories: 1850 },
      { date: addDaysIso(start, 2), calories: 250 }, // excluded incomplete
      { date: addDaysIso(start, 3), calories: 2000 },
      { date: addDaysIso(start, 4), calories: 1950 },
      { date: addDaysIso(start, 5), calories: 1920 },
      { date: addDaysIso(start, 6), calories: 1880 },
      { date: addDaysIso(start, 7), calories: 100 }, // excluded incomplete
    ];

    const proposal = buildWeeklyCheckInProposal({
      weighIns,
      dailyIntakes,
      tdeeInput: {
        heightCm: 175,
        sex: 'M',
        birthDate: '1992-01-01',
        lifestyleMultiplier: 1.4,
      },
    });

    expect(proposal.status).toBe('INSUFFICIENT_DATA');
    expect(proposal.canPropose).toBe(false);
    expect(proposal.nutritionDaysCount).toBe(6);
    expect(proposal.rationale).toContain('Servono almeno 4 pesate in 7+ giorni e 7 giorni di diario alimentare completo');
  });

  it('strictly blocks underage (<18), pregnant, lactating, and unknown DOB profiles', () => {
    const start = '2026-11-01';
    const weighIns = Array.from({ length: 8 }, (_, i) => ({
      date: addDaysIso(start, i),
      weightKg: 60 - i * 0.1,
    }));
    const dailyIntakes = Array.from({ length: 8 }, (_, i) => ({
      date: addDaysIso(start, i),
      calories: 1800,
    }));

    const underage = buildWeeklyCheckInProposal({
      weighIns,
      dailyIntakes,
      tdeeInput: { heightCm: 168, sex: 'F', birthDate: '2012-03-01' },
    });
    expect(underage.status).toBe('BLOCKED_SPECIAL_GROUP');
    expect(underage.canPropose).toBe(false);
    expect(underage.clinicalDisclaimer).toBeDefined();

    const pregnant = buildWeeklyCheckInProposal({
      weighIns,
      dailyIntakes,
      tdeeInput: { heightCm: 165, sex: 'F', birthDate: '1994-05-01', isPregnant: true },
    });
    expect(pregnant.status).toBe('BLOCKED_SPECIAL_GROUP');
    expect(pregnant.canPropose).toBe(false);

    const lactating = buildWeeklyCheckInProposal({
      weighIns,
      dailyIntakes,
      tdeeInput: { heightCm: 165, sex: 'F', birthDate: '1994-05-01', isLactating: true },
    });
    expect(lactating.status).toBe('BLOCKED_SPECIAL_GROUP');
    expect(lactating.canPropose).toBe(false);

    const unknownDob = buildWeeklyCheckInProposal({
      weighIns,
      dailyIntakes,
      tdeeInput: { heightCm: 175, sex: 'M', birthDate: null },
    });
    expect(unknownDob.status).toBe('BLOCKED_AGE_UNKNOWN');
    expect(unknownDob.canPropose).toBe(false);
  });

  it('never proposes targets below female (1200) or male (1500) caloric floors', () => {
    const start = '2026-11-01';
    // Female gaining slightly on low calories -> engine tries to lower TDEE & CUT target, but 1200 floor holds
    const weighIns = Array.from({ length: 10 }, (_, i) => ({
      date: addDaysIso(start, i),
      weightKg: 48.0 + i * 0.08,
    }));
    const dailyIntakes = Array.from({ length: 10 }, (_, i) => ({
      date: addDaysIso(start, i),
      calories: 1250,
    }));

    const femaleProposal = buildWeeklyCheckInProposal({
      weighIns,
      dailyIntakes,
      previousAdaptiveTdeeKcal: 1350,
      tdeeInput: {
        heightCm: 155,
        sex: 'F',
        birthDate: '1996-06-15',
        lifestyleMultiplier: 1.2,
        targetMode: 'AUTO',
        goalType: 'CUT',
        deficitPct: 25,
      },
    });

    expect(femaleProposal.status).toBe('READY');
    expect(femaleProposal.proposedTargetKcal).toBeGreaterThanOrEqual(1200);
    expect(femaleProposal.floorAdjustmentApplied).toBe(true);

    const maleProposal = buildWeeklyCheckInProposal({
      weighIns: weighIns.map((w) => ({ ...w, weightKg: 58.0 + 0.1 })),
      dailyIntakes: dailyIntakes.map((d) => ({ ...d, calories: 1400 })),
      previousAdaptiveTdeeKcal: 1600,
      tdeeInput: {
        heightCm: 168,
        sex: 'M',
        birthDate: '1996-06-15',
        lifestyleMultiplier: 1.2,
        targetMode: 'AUTO',
        goalType: 'CUT',
        deficitPct: 25,
      },
    });
    expect(maleProposal.proposedTargetKcal).toBeGreaterThanOrEqual(1500);
  });

  it('verifies exact gap-aware EWMA, 7700 kcal/kg blend arithmetic, date non-overflow, and coercion guards', () => {
    // Exact EWMA check: 80.0 -> (3d gap) 81.0 -> (10d gap clamped to 7d) 79.0
    const ewma = calculateWeightTrend([
      { date: '2026-11-01', weightKg: 80.0 },
      { date: '2026-11-04', weightKg: 81.0 },
      { date: '2026-11-14', weightKg: 79.0 },
      // Invalid calendar dates & out-of-range/coerced weights must be ignored
      { date: '2026-02-31', weightKg: 70.0 },
      { date: '2026-04-31', weightKg: 70.0 },
      { date: '2026-11-02', weightKg: 20 },
      { date: '2026-11-03', weightKg: 400 },
      { date: '2026-11-05', weightKg: true as unknown as number },
      { date: '2026-11-06', weightKg: null as unknown as number },
    ]);

    expect(ewma.weighInDaysCount).toBe(3);
    expect(ewma.spanDays).toBe(13);
    expect(ewma.series.map((p) => p.trendWeightKg)).toEqual([80, 80.49, 79.31]);

    // Exact 7700 regression & 0.35 prior blend with stable weight across 8 days
    const stableStart = '2026-11-01';
    const stableWeighIns = Array.from({ length: 8 }, (_, i) => ({
      date: addDaysIso(stableStart, i),
      weightKg: 80.0,
    }));
    const exactIntakes = [
      ...Array.from({ length: 7 }, (_, i) => ({
        date: addDaysIso(stableStart, i),
        calories: 2700,
      })),
      { date: '2026-02-31', calories: 9000 }, // overflow date ignored
      { date: addDaysIso(stableStart, 7), calories: true as unknown as number }, // boolean ignored
    ];

    const exactCheck = calculateAdaptiveTdee({
      weighIns: stableWeighIns,
      dailyIntakes: exactIntakes,
      previousAdaptiveTdeeKcal: 2500,
      tdeeInput: {
        heightCm: 180,
        sex: 'M',
        birthDate: '1994-05-10',
        lifestyleMultiplier: 1.5,
        targetMode: 'MANUAL',
        goalType: 'CUT',
        manualTargets: {
          targetCalories: 2250,
          targetProteinG: 170,
          targetCarbsG: 230,
          targetFatG: 72,
          targetFiberG: 32,
        },
      },
    });

    // 0.35 * 2700 + 0.65 * 2500 = 2570; MANUAL mode keeps targets untouched
    expect(exactCheck.proposal.status).toBe('READY');
    expect(exactCheck.proposal.confidence).toBe('LOW'); // 8 weigh-ins, 7 food days (<9 -> LOW)
    expect(exactCheck.proposal.estimatedTdeeKcal).toBe(2570);
    expect(exactCheck.proposal.proposedTargetKcal).toBe(2250);
    expect(exactCheck.proposal.calorieDeltaFromPrevious).toBe(0);

    // MEDIUM confidence boundary: 5 weigh-ins over 9 days + 9 food days
    const medConf = buildWeeklyCheckInProposal({
      weighIns: [
        { date: addDaysIso(stableStart, 0), weightKg: 75 },
        { date: addDaysIso(stableStart, 2), weightKg: 75 },
        { date: addDaysIso(stableStart, 4), weightKg: 75 },
        { date: addDaysIso(stableStart, 7), weightKg: 75 },
        { date: addDaysIso(stableStart, 9), weightKg: 75 },
      ],
      dailyIntakes: Array.from({ length: 9 }, (_, i) => ({
        date: addDaysIso(stableStart, i),
        calories: 2300,
      })),
      tdeeInput: { heightCm: 175, sex: 'M', birthDate: '1994-05-10' },
    });
    expect(medConf.status).toBe('READY');
    expect(medConf.confidence).toBe('MEDIUM');

    // LOW confidence boundary: exact minimum 4 weigh-ins over 7 days + 7 meal days
    const lowConf = buildWeeklyCheckInProposal({
      weighIns: [
        { date: addDaysIso(stableStart, 0), weightKg: 75 },
        { date: addDaysIso(stableStart, 2), weightKg: 75 },
        { date: addDaysIso(stableStart, 5), weightKg: 75 },
        { date: addDaysIso(stableStart, 7), weightKg: 75 },
      ],
      dailyIntakes: Array.from({ length: 7 }, (_, i) => ({
        date: addDaysIso(stableStart, i),
        calories: 2300,
      })),
      tdeeInput: { heightCm: 175, sex: 'M', birthDate: '1994-05-10' },
    });
    expect(lowConf.status).toBe('READY');
    expect(lowConf.confidence).toBe('LOW');

    // Absolute MIN_TDEE_KCAL (1100) and MAX_TDEE_KCAL (5500) clamps
    const absMin = buildWeeklyCheckInProposal({
      weighIns: Array.from({ length: 8 }, (_, i) => ({
        date: addDaysIso(stableStart, i),
        weightKg: 60 + i * 0.25,
      })),
      dailyIntakes: Array.from({ length: 8 }, (_, i) => ({
        date: addDaysIso(stableStart, i),
        calories: 700,
      })),
      previousAdaptiveTdeeKcal: 1150,
      tdeeInput: { heightCm: 165, sex: 'F', birthDate: '1994-05-10' },
    });
    expect(absMin.estimatedTdeeKcal).toBe(ADAPTIVE_TDEE_CONSTANTS.MIN_TDEE_KCAL);

    const absMax = buildWeeklyCheckInProposal({
      weighIns: Array.from({ length: 8 }, (_, i) => ({
        date: addDaysIso(stableStart, i),
        weightKg: 95 - i * 0.25,
      })),
      dailyIntakes: Array.from({ length: 8 }, (_, i) => ({
        date: addDaysIso(stableStart, i),
        calories: 5400,
      })),
      previousAdaptiveTdeeKcal: 5450,
      tdeeInput: { heightCm: 195, sex: 'M', birthDate: '1994-05-10' },
    });
    expect(absMax.estimatedTdeeKcal).toBe(ADAPTIVE_TDEE_CONSTANTS.MAX_TDEE_KCAL);
  });
});
