import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { sha256, solveAltcha, toBase64 } from '../lib/altcha-solver';

test.describe('ALTCHA solver UTF-8 correctness (BUG 04-10)', () => {
  test('hashes and base64-encodes multi-byte UTF-8 strings accurately', async () => {
    const samples = ['', 'abc', 'caffè 🚀', 'caffè 🚀:42', 'àèìòù 日本語 💪'];

    for (const sample of samples) {
      const expectedSha = createHash('sha256').update(sample, 'utf8').digest('hex');
      const expectedB64 = Buffer.from(sample, 'utf8').toString('base64');

      expect(sha256(sample)).toBe(expectedSha);
      expect(toBase64(sample)).toBe(expectedB64);
    }
  });

  test('solves an ALTCHA PoW challenge containing multi-byte UTF-8 salt', async () => {
    const salt = 'caffè 🚀:';
    const targetNonce = 42;
    const challengeHash = createHash('sha256')
      .update(`${salt}${targetNonce}`, 'utf8')
      .digest('hex');

    const result = await solveAltcha({
      algorithm: 'SHA-256',
      challenge: challengeHash,
      maxnumber: 100,
      salt,
      signature: 'sig-utf8-✓',
    });

    expect(result.solution.number).toBe(targetNonce);
    const decodedJson = Buffer.from(result.base64Payload, 'base64').toString('utf8');
    expect(JSON.parse(decodedJson)).toEqual(result.solution);
  });
});
