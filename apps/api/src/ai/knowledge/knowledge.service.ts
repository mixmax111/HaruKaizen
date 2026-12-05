import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

@Injectable()
export class KnowledgeService implements OnModuleInit {
  private readonly logger = new Logger(KnowledgeService.name);
  private hypertrophyGuidelines: string = '';
  private nutritionTdeeRules: string = '';
  private bloodworkSafety: string = '';
  private combinedKnowledge: string = '';

  async onModuleInit() {
    await this.loadStaticKnowledge();
  }

  async loadStaticKnowledge(): Promise<void> {
    try {
      // Risoluzione directory knowledge compatibile sia con esecuzione da TypeScript sia da dist/ compilato
      const currentDir = path.dirname(fileURLToPath(import.meta.url));

      // Prova il path locale o di fallback rispetto alla root monorepo / apps/api
      const possibleDirs = [
        currentDir,
        path.resolve(process.cwd(), 'apps/api/dist/ai/knowledge'),
        path.resolve(process.cwd(), 'dist/ai/knowledge'),
        path.resolve(process.cwd(), 'apps/api/src/ai/knowledge'),
        path.resolve(process.cwd(), 'src/ai/knowledge'),
      ];

      let resolvedDir = currentDir;
      for (const dir of possibleDirs) {
        try {
          await fs.access(path.join(dir, 'hypertrophy-guidelines.md'));
          resolvedDir = dir;
          break;
        } catch {
          // continua a cercare
        }
      }

      const requiredFiles = [
        'hypertrophy-guidelines.md',
        'nutrition-tdee-rules.md',
        'bloodwork-safety.md',
      ] as const;

      const missingFiles: string[] = [];
      const [hypertrophy, nutrition, bloodwork] = await Promise.all(
        requiredFiles.map(async (filename) => {
          const fullPath = path.join(resolvedDir, filename);
          try {
            const content = await fs.readFile(fullPath, 'utf-8');
            if (!content.trim()) {
              missingFiles.push(`${filename} (vuoto)`);
            }
            return content;
          } catch {
            missingFiles.push(filename);
            return '';
          }
        }),
      );

      this.hypertrophyGuidelines = hypertrophy.trim();
      this.nutritionTdeeRules = nutrition.trim();
      this.bloodworkSafety = bloodwork.trim();

      this.combinedKnowledge = [
        '### STATIC CLINICAL & HYPERTROPHY GUIDELINES (SOURCE OF TRUTH)',
        '--- HYPERTROPHY VOLUME LANDMARKS & PROGRESSION ---',
        this.hypertrophyGuidelines,
        '--- NUTRITION & TDEE SCIENTIFIC PARAMETERS ---',
        this.nutritionTdeeRules,
        '--- CLINICAL BLOODWORK SAFETY & RED-FLAG BIOMARKERS ---',
        this.bloodworkSafety,
      ].join('\n\n');

      if (missingFiles.length > 0) {
        this.logger.warn(
          `KnowledgeService: file di knowledge mancanti o vuoti in "${resolvedDir}": ${missingFiles.join(', ')}`,
        );
      } else {
        this.logger.log(
          `KnowledgeService inizializzato con successo da "${resolvedDir}" (${this.combinedKnowledge.length} caratteri caricati in RAM).`,
        );
      }
    } catch (err: any) {
      this.logger.error(`Impossibile caricare i file di knowledge statico: ${err.message}`, err.stack);
    }
  }

  getCombinedKnowledge(): string {
    return this.combinedKnowledge;
  }

  getHypertrophyGuidelines(): string {
    return this.hypertrophyGuidelines;
  }

  getNutritionTdeeRules(): string {
    return this.nutritionTdeeRules;
  }

  getBloodworkSafety(): string {
    return this.bloodworkSafety;
  }
}

