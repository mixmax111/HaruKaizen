import { describe, it, expect, beforeEach } from 'vitest';
import { PromptBuilderService } from './prompt-builder.service.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { CoachTone } from '@harukaizen/shared';

describe('PromptBuilderService', () => {
  let knowledgeService: KnowledgeService;
  let service: PromptBuilderService;

  beforeEach(() => {
    knowledgeService = new KnowledgeService();
    // Iniezione mock o reale
    service = new PromptBuilderService(knowledgeService);
  });

  it('should generate rigorous system prompt when RIGOROUS tone is selected', () => {
    const prompt = service.buildSystemPrompt(CoachTone.RIGOROUS);
    expect(prompt).toContain('RIGOROSO & SCIENTIFICO');
    expect(prompt).toContain('progressive overload');
  });

  it('should generate empathetic system prompt when EMPATHETIC tone is selected', () => {
    const prompt = service.buildSystemPrompt(CoachTone.EMPATHETIC);
    expect(prompt).toContain('EMPATICO & MOTIVAZIONALE');
    expect(prompt).toContain('supportivo');
  });

  it('should generate kaizen system prompt by default', () => {
    const prompt = service.buildSystemPrompt('KAIZEN');
    expect(prompt).toContain('KAIZEN');
    expect(prompt).toContain("Migliorare dell'1% ogni giorno");
  });

  it('should trigger clinical warning when male target calories < 1500 kcal', () => {
    const result = service.evaluateClinicalGuardrails({
      sex: 'M',
      targetKcal: 1400,
      heightCm: 180,
      weightKg: 80,
    });

    expect(result.requiresClinicalWarning).toBe(true);
    expect(result.warningReasons.some(r => r.includes('1500 kcal'))).toBe(true);
  });

  it('should trigger clinical warning when female target calories < 1200 kcal', () => {
    const result = service.evaluateClinicalGuardrails({
      sex: 'F',
      targetKcal: 1150,
      heightCm: 165,
      weightKg: 60,
    });

    expect(result.requiresClinicalWarning).toBe(true);
    expect(result.warningReasons.some(r => r.includes('1200 kcal'))).toBe(true);
  });

  it('should trigger clinical warning when BMI < 18.5', () => {
    const result = service.evaluateClinicalGuardrails({
      sex: 'F',
      targetKcal: 1800,
      heightCm: 175,
      weightKg: 50, // BMI = 50 / (1.75^2) = 16.3
    });

    expect(result.requiresClinicalWarning).toBe(true);
    expect(result.bmi).toBeLessThan(18.5);
    expect(result.warningReasons.some(r => r.includes('sottopeso'))).toBe(true);
  });

  it('should NOT trigger clinical warning when parameters are safe', () => {
    const result = service.evaluateClinicalGuardrails({
      sex: 'M',
      targetKcal: 2200,
      heightCm: 178,
      weightKg: 75, // BMI = 23.7
    });

    expect(result.requiresClinicalWarning).toBe(false);
    expect(result.warningReasons.length).toBe(0);
  });

  it('gates clinicalWarning output instruction on options.isPlanGeneration (03b-09)', () => {
    const insightPrompt = service.buildSystemPrompt(CoachTone.KAIZEN, {
      isPlanGeneration: false,
    });
    expect(insightPrompt).not.toContain("'clinicalWarning'");
    expect(insightPrompt).toContain("'coachMessage'");

    const defaultPrompt = service.buildSystemPrompt(CoachTone.KAIZEN);
    expect(defaultPrompt).not.toContain("'clinicalWarning'");

    const planPrompt = service.buildSystemPrompt(CoachTone.KAIZEN, {
      isPlanGeneration: true,
    });
    expect(planPrompt).toContain("popolare il campo 'clinicalWarning'");
  });

  it('slices an oversized single document to fit the 30,000-char context budget instead of dropping it (03b-09)', () => {
    const oversizedMarker = 'MARKER_INIZIO_ANALISI_EMATICHE_';
    const docContent = `${oversizedMarker}${'X'.repeat(35000)}END_MARKER`;

    const prompt = service.buildSystemPrompt(CoachTone.KAIZEN, {
      userDocuments: [
        {
          id: 'doc-1',
          title: 'Esami Completi',
          category: 'BLOODWORK',
          originalFilename: 'esami.pdf',
          extractedMarkdown: docContent,
        },
      ],
    });

    expect(prompt).toContain('--- DOCUMENTO: Esami Completi');
    expect(prompt).toContain(oversizedMarker);
    expect(prompt).toContain('30.000 caratteri');
    expect(prompt).not.toContain('END_MARKER');
  });

  it('slices subsequent documents to fit the remaining 30,000-char budget across multiple documents (03b-09)', () => {
    const prompt = service.buildSystemPrompt(CoachTone.KAIZEN, {
      userDocuments: [
        {
          id: 'doc-1',
          title: 'Doc Primo',
          category: 'MEDICAL_REPORT',
          originalFilename: 'doc1.pdf',
          extractedMarkdown: 'A'.repeat(20000),
        },
        {
          id: 'doc-2',
          title: 'Doc Secondo',
          category: 'BLOODWORK',
          originalFilename: 'doc2.pdf',
          extractedMarkdown: `SECOND_DOC_PREFIX_${'B'.repeat(20000)}SECOND_DOC_TAIL`,
        },
      ],
    });

    expect(prompt).toContain('Doc Primo');
    expect(prompt).toContain('Doc Secondo');
    expect(prompt).toContain('SECOND_DOC_PREFIX_');
    expect(prompt).not.toContain('SECOND_DOC_TAIL');
    expect(prompt).toContain('30.000 caratteri');
  });

  it('injects rigid prohibition against deficits and prescriptive plans for underage, pregnant, and lactating groups', () => {
    const today = new Date();
    const sixteenYearsAgo = new Date(
      today.getFullYear() - 16,
      today.getMonth(),
      today.getDate(),
    ).toISOString();

    for (const input of [
      { sex: 'M', heightCm: 170, weightKg: 65, birthDate: sixteenYearsAgo },
      { sex: 'F', heightCm: 165, weightKg: 62, isPregnant: true },
      { sex: 'F', heightCm: 165, weightKg: 62, isLactating: true },
    ]) {
      const check = service.evaluateClinicalGuardrails(input);
      expect(check.blockPrescriptiveDeficit).toBe(true);
      expect(check.requiresClinicalWarning).toBe(true);

      const prompt = service.buildSystemPrompt(CoachTone.KAIZEN, {
        clinicalCheck: check,
      });
      expect(prompt).toContain('DIVIETO ASSOLUTO DI DEFICIT E PIANI PRESCRITTIVI');
      expect(prompt).toContain('benessere generale, sonno, idratazione');
    }
  });
});
