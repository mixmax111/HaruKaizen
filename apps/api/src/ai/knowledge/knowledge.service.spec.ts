import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { KnowledgeService } from './knowledge.service.js';

describe('KnowledgeService (AI Knowledge Assets)', () => {
  it('loads all 3 clinical markdown knowledge files without empty guidelines', async () => {
    const service = new KnowledgeService();
    await service.loadStaticKnowledge();

    expect(service.getHypertrophyGuidelines().length).toBeGreaterThan(100);
    expect(service.getNutritionTdeeRules().length).toBeGreaterThan(100);
    expect(service.getBloodworkSafety().length).toBeGreaterThan(100);
    expect(service.getCombinedKnowledge()).toContain(
      'STATIC CLINICAL & HYPERTROPHY GUIDELINES',
    );
  });

  it('has markdown assets emitted under dist/ai/knowledge after build', async () => {
    const distKnowledgeDir = path.resolve(process.cwd(), 'dist/ai/knowledge');
    const dirExists = await fs
      .access(distKnowledgeDir)
      .then(() => true)
      .catch(() => false);

    if (dirExists) {
      await expect(
        fs.access(path.join(distKnowledgeDir, 'hypertrophy-guidelines.md')),
      ).resolves.toBeUndefined();
      await expect(
        fs.access(path.join(distKnowledgeDir, 'nutrition-tdee-rules.md')),
      ).resolves.toBeUndefined();
      await expect(
        fs.access(path.join(distKnowledgeDir, 'bloodwork-safety.md')),
      ).resolves.toBeUndefined();
    }
  });
});
