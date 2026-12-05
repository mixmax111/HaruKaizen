import { describe, expect, it } from 'vitest';
import * as ExpoCrypto from 'expo-crypto';
import { generateUuid } from './uuid';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('generateUuid (expo-crypto)', () => {
  it('generates valid unique RFC-4122 v4 UUIDs via expo-crypto randomUUID', () => {
    const generated = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const id = generateUuid();
      expect(id).toMatch(UUID_V4_REGEX);
      generated.add(id);
    }
    expect(generated.size).toBe(50);
    expect(ExpoCrypto.randomUUID).toHaveBeenCalledTimes(50);
  });
});
