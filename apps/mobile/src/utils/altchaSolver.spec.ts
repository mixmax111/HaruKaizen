import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeUtf8, sha256, solveAltcha, toBase64 } from './altchaSolver';

function nodeSha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function nodeBase64(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

describe('altchaSolver (04-10 UTF-8 parity)', () => {
  const originalTextEncoder = globalThis.TextEncoder;

  afterEach(() => {
    globalThis.TextEncoder = originalTextEncoder;
  });

  it('matches Node UTF-8 SHA-256 for ASCII, boundary lengths, and multi-byte strings (caffè 🚀)', () => {
    const samples = [
      '',
      'abc',
      'hello world',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(63),
      'a'.repeat(64),
      'a'.repeat(65),
      'a'.repeat(130),
      'caffè 🚀',
      '€100 — àèéìòù 🚀🔥',
      '日本語テスト',
    ];

    for (const sample of samples) {
      expect(sha256(sample)).toBe(nodeSha256(sample));
    }
  });

  it('matches Node UTF-8 Base64 for ASCII and multi-byte strings (caffè 🚀) without btoa crashes', () => {
    const samples = [
      '',
      'a',
      'ab',
      'abc',
      'hello=world+123/',
      'caffè 🚀',
      JSON.stringify({ salt: 'caffè 🚀', signature: 'sig-àèìòù-🔥', number: 42 }),
    ];

    for (const sample of samples) {
      expect(toBase64(sample)).toBe(nodeBase64(sample));
      expect(Buffer.from(toBase64(sample), 'base64').toString('utf8')).toBe(sample);
    }
  });

  it('produces identical UTF-8 bytes, SHA-256, and Base64 when TextEncoder is unavailable (pure-JS fallback)', () => {
    // @ts-expect-error simulating older Hermes runtime without global TextEncoder
    globalThis.TextEncoder = undefined;

    const sample = 'caffè 🚀 — €99 日本語';
    expect(Array.from(encodeUtf8(sample))).toEqual(Array.from(Buffer.from(sample, 'utf8')));
    expect(sha256(sample)).toBe(nodeSha256(sample));
    expect(toBase64(sample)).toBe(nodeBase64(sample));
  });

  it('solves ALTCHA PoW challenges for both ASCII and multi-byte UTF-8 salts', async () => {
    const asciiSalt = 'harukaizen-ascii-salt?expires=9999999999999&';
    const asciiNumber = 17;
    const asciiRes = await solveAltcha({
      algorithm: 'SHA-256',
      challenge: nodeSha256(`${asciiSalt}${asciiNumber}`),
      maxnumber: 100,
      salt: asciiSalt,
      signature: 'sig-ascii',
    });
    expect(asciiRes.solution.number).toBe(asciiNumber);
    expect(JSON.parse(Buffer.from(asciiRes.base64Payload, 'base64').toString('utf8'))).toEqual(
      asciiRes.solution,
    );

    const utf8Salt = 'caffè-🚀?expires=9999999999999&';
    const utf8Number = 23;
    const utf8Res = await solveAltcha({
      algorithm: 'SHA-256',
      challenge: nodeSha256(`${utf8Salt}${utf8Number}`),
      maxnumber: 100,
      salt: utf8Salt,
      signature: 'sig-caffè-🚀',
    });
    expect(utf8Res.solution.number).toBe(utf8Number);
    expect(JSON.parse(Buffer.from(utf8Res.base64Payload, 'base64').toString('utf8'))).toEqual(
      utf8Res.solution,
    );
  });

  it('aborts cleanly when shouldAbort returns true and rejects when maxnumber is exceeded', async () => {
    await expect(
      solveAltcha(
        {
          algorithm: 'SHA-256',
          challenge: '0'.repeat(64),
          maxnumber: 5000,
          salt: 'caffè 🚀',
          signature: 'sig',
        },
        undefined,
        () => true,
      ),
    ).rejects.toThrow('ALTCHA_ABORTED');

    await expect(
      solveAltcha({
        algorithm: 'SHA-256',
        challenge: '0'.repeat(64),
        maxnumber: 10,
        salt: 'caffè 🚀',
        signature: 'sig',
      }),
    ).rejects.toThrow('Nessuna soluzione ALTCHA trovata');
  });
});
