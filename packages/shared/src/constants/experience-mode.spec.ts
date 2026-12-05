import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXPERIENCE_MODE,
  EXPERIENCE_MODE_METADATA,
  EXPERIENCE_MODE_VALUES,
  ExperienceMode,
  isExperienceMode,
  normalizeExperienceMode,
} from '../index.js';

describe('ExperienceMode constants and helpers', () => {
  it('defaults to SIMPLE and exposes exact enum values', () => {
    expect(DEFAULT_EXPERIENCE_MODE).toBe(ExperienceMode.SIMPLE);
    expect(EXPERIENCE_MODE_VALUES).toEqual(['SIMPLE', 'ADVANCED']);
    expect(ExperienceMode.SIMPLE).toBe('SIMPLE');
    expect(ExperienceMode.ADVANCED).toBe('ADVANCED');
  });

  it('provides Italian metadata for both SIMPLE and ADVANCED modes', () => {
    expect(EXPERIENCE_MODE_METADATA[ExperienceMode.SIMPLE].label).toBe('Semplice');
    expect(EXPERIENCE_MODE_METADATA[ExperienceMode.ADVANCED].label).toBe('Avanzata');
    expect(EXPERIENCE_MODE_METADATA[ExperienceMode.SIMPLE].description.length).toBeGreaterThan(10);
    expect(EXPERIENCE_MODE_METADATA[ExperienceMode.ADVANCED].description.length).toBeGreaterThan(10);
  });

  it('validates ExperienceMode strictly with isExperienceMode', () => {
    expect(isExperienceMode('SIMPLE')).toBe(true);
    expect(isExperienceMode('ADVANCED')).toBe(true);
    expect(isExperienceMode(ExperienceMode.SIMPLE)).toBe(true);
    expect(isExperienceMode(ExperienceMode.ADVANCED)).toBe(true);

    expect(isExperienceMode('simple')).toBe(false);
    expect(isExperienceMode('PRO')).toBe(false);
    expect(isExperienceMode('')).toBe(false);
    expect(isExperienceMode(null)).toBe(false);
    expect(isExperienceMode(undefined)).toBe(false);
    expect(isExperienceMode(123)).toBe(false);
    expect(isExperienceMode({})).toBe(false);
  });

  it('normalizes invalid or missing values safely to SIMPLE', () => {
    expect(normalizeExperienceMode('ADVANCED')).toBe(ExperienceMode.ADVANCED);
    expect(normalizeExperienceMode('SIMPLE')).toBe(ExperienceMode.SIMPLE);
    expect(normalizeExperienceMode('invalid')).toBe(ExperienceMode.SIMPLE);
    expect(normalizeExperienceMode(null)).toBe(ExperienceMode.SIMPLE);
    expect(normalizeExperienceMode(undefined)).toBe(ExperienceMode.SIMPLE);
    expect(normalizeExperienceMode(42)).toBe(ExperienceMode.SIMPLE);
  });
});
