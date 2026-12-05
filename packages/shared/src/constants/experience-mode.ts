import { ExperienceMode } from '../enums/index.js';

export const DEFAULT_EXPERIENCE_MODE = ExperienceMode.SIMPLE;

export const EXPERIENCE_MODE_VALUES = [
  ExperienceMode.SIMPLE,
  ExperienceMode.ADVANCED,
] as const;

export interface ExperienceModeMeta {
  value: ExperienceMode;
  label: string;
  shortLabel: string;
  description: string;
}

export const EXPERIENCE_MODE_METADATA: Record<ExperienceMode, ExperienceModeMeta> = {
  [ExperienceMode.SIMPLE]: {
    value: ExperienceMode.SIMPLE,
    label: 'Semplice',
    shortLabel: 'Semplice',
    description:
      'Interfaccia calma ed essenziale: calorie, macro principali, allenamento rapido e timer di recupero.',
  },
  [ExperienceMode.ADVANCED]: {
    value: ExperienceMode.ADVANCED,
    label: 'Avanzata',
    shortLabel: 'Avanzata',
    description:
      'Strumenti pro completi: RPE, tipo di serie, parametri TDEE manuali, documenti RAG, bozze AI e export CSV/JSON.',
  },
};

export function isExperienceMode(value: unknown): value is ExperienceMode {
  return value === ExperienceMode.SIMPLE || value === ExperienceMode.ADVANCED;
}

export function normalizeExperienceMode(value: unknown): ExperienceMode {
  return isExperienceMode(value) ? value : DEFAULT_EXPERIENCE_MODE;
}
