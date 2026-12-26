import { describe, expect, it } from 'vitest';
import {
  PERSISTENT_MEDICAL_DISCLAIMER_IT,
  evaluateClinicalGuardrails,
} from './clinical-guardrails.js';
import { calculateNutritionalTargets } from './tdee-engine.js';

describe('evaluateClinicalGuardrails & MANUAL floor warning', () => {
  it('exposes the persistent Italian medical disclaimer', () => {
    expect(PERSISTENT_MEDICAL_DISCLAIMER_IT).toContain('non fornisce diagnosi');
    expect(PERSISTENT_MEDICAL_DISCLAIMER_IT).toContain('medico o nutrizionista');
  });

  it('blocks prescriptive deficits for underage users via birthDate or flag', () => {
    const today = new Date();
    const sixteenYearsAgo = new Date(
      today.getFullYear() - 16,
      today.getMonth(),
      today.getDate(),
    );

    const byDate = evaluateClinicalGuardrails({
      sex: 'M',
      heightCm: 170,
      weightKg: 65,
      targetKcal: 2000,
      birthDate: sixteenYearsAgo.toISOString(),
    });
    expect(byDate.isUnderage).toBe(true);
    expect(byDate.isSpecialGroup).toBe(true);
    expect(byDate.blockPrescriptiveDeficit).toBe(true);
    expect(byDate.requiresClinicalWarning).toBe(true);
    expect(byDate.warningReasons.some((r) => r.includes('<18 anni'))).toBe(true);

    const byFlag = evaluateClinicalGuardrails({ isUnderage: true });
    expect(byFlag.isUnderage).toBe(true);
    expect(byFlag.blockPrescriptiveDeficit).toBe(true);
  });

  it('blocks prescriptive deficits during pregnancy and lactation', () => {
    const pregnant = evaluateClinicalGuardrails({
      sex: 'F',
      heightCm: 165,
      weightKg: 62,
      targetKcal: 1900,
      isPregnant: true,
    });
    expect(pregnant.isPregnant).toBe(true);
    expect(pregnant.isSpecialGroup).toBe(true);
    expect(pregnant.blockPrescriptiveDeficit).toBe(true);
    expect(pregnant.warningReasons.some((r) => r.includes('Gravidanza'))).toBe(true);

    const lactating = evaluateClinicalGuardrails({
      sex: 'F',
      heightCm: 165,
      weightKg: 62,
      targetKcal: 2000,
      isLactating: true,
    });
    expect(lactating.isLactating).toBe(true);
    expect(lactating.isSpecialGroup).toBe(true);
    expect(lactating.blockPrescriptiveDeficit).toBe(true);
    expect(lactating.warningReasons.some((r) => r.includes('Allattamento'))).toBe(true);
  });

  it('flags BMI < 18.5 as underweight and blocks prescriptive deficits', () => {
    const result = evaluateClinicalGuardrails({
      sex: 'F',
      heightCm: 175,
      weightKg: 50,
      targetKcal: 1800,
    });
    expect(result.bmi).toBe(16.3);
    expect(result.blockPrescriptiveDeficit).toBe(true);
    expect(result.requiresClinicalWarning).toBe(true);
    expect(result.warningReasons.some((r) => r.includes('sottopeso'))).toBe(true);
  });

  it('applies 1500 kcal floor for males and 1200 kcal floor for females/unspecified', () => {
    const maleBelow = evaluateClinicalGuardrails({ sex: 'M', targetKcal: 1400 });
    expect(maleBelow.minSafeFloorKcal).toBe(1500);
    expect(maleBelow.isBelowCaloricFloor).toBe(true);
    expect(maleBelow.requiresClinicalWarning).toBe(true);

    const femaleBelow = evaluateClinicalGuardrails({
      sex: 'F',
      targetKcal: 1150,
      targetMode: 'MANUAL',
    });
    expect(femaleBelow.minSafeFloorKcal).toBe(1200);
    expect(femaleBelow.isBelowCaloricFloor).toBe(true);
    expect(femaleBelow.warningReasons[0]).toContain('1200 kcal');
    expect(femaleBelow.warningReasons[0]).toContain('manualmente');

    const unspecifiedBelow = evaluateClinicalGuardrails({ targetKcal: 1199 });
    expect(unspecifiedBelow.minSafeFloorKcal).toBe(1200);
    expect(unspecifiedBelow.isBelowCaloricFloor).toBe(true);

    const safe = evaluateClinicalGuardrails({
      sex: 'M',
      heightCm: 178,
      weightKg: 75,
      age: 30,
      targetKcal: 2100,
    });
    expect(safe.requiresClinicalWarning).toBe(false);
    expect(safe.blockPrescriptiveDeficit).toBe(false);
    expect(safe.isBelowCaloricFloor).toBe(false);
  });

  it('warns without blocking in MANUAL mode and clamps in AUTO mode', () => {
    const manualMale = calculateNutritionalTargets({
      sex: 'M',
      weightKg: 80,
      heightCm: 180,
      birthDate: '1992-05-10',
      targetMode: 'MANUAL',
      manualTargets: { targetCalories: 1350 },
    });
    expect(manualMale.targetCalories).toBe(1350);
    expect(manualMale.floorAdjustmentApplied).toBe(false);
    expect(manualMale.advisoryWarnings.some((w) => w.includes('1500 kcal'))).toBe(true);

    const manualFemale = calculateNutritionalTargets({
      sex: 'F',
      weightKg: 58,
      heightCm: 165,
      birthDate: '1994-05-10',
      targetMode: 'MANUAL',
      manualTargets: { targetCalories: 1050 },
    });
    expect(manualFemale.targetCalories).toBe(1050);
    expect(manualFemale.floorAdjustmentApplied).toBe(false);
    expect(manualFemale.advisoryWarnings.some((w) => w.includes('1200 kcal'))).toBe(true);

    const autoFemale = calculateNutritionalTargets({
      sex: 'F',
      weightKg: 42,
      heightCm: 152,
      birthDate: '1994-05-10',
      lifestyleMultiplier: 1.2,
      targetMode: 'AUTO',
      goalType: 'CUT',
      deficitPct: 25,
    });
    expect(autoFemale.targetCalories).toBe(1200);
    expect(autoFemale.floorAdjustmentApplied).toBe(true);
  });
});
