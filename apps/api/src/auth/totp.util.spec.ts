import { describe, it, expect } from 'vitest';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpCode,
  hashRecoveryCode,
  verifyTotpCode,
} from './totp.util.js';

describe('TOTP Utility (RFC 6238 / Base32)', () => {
  // RFC 6238 official SHA-1 test seed: ASCII "12345678901234567890"
  const rfcSeedBase32 = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

  it('round-trips Base32 encoding cleanly', () => {
    const raw = Buffer.from('HaruKaizen-2FA-Seed!', 'utf8');
    const encoded = base32Encode(raw);
    expect(base32Decode(encoded).equals(raw)).toBe(true);
  });

  it('matches official RFC 6238 SHA-1 test vectors', () => {
    expect(generateTotpCode(rfcSeedBase32, 59 * 1000, 30, 8)).toBe('94287082');
    expect(generateTotpCode(rfcSeedBase32, 1111111109 * 1000, 30, 8)).toBe('07081804');
    expect(generateTotpCode(rfcSeedBase32, 1234567890 * 1000, 30, 8)).toBe('89005924');
  });

  it('accepts ±1 step drift and rejects expired or malformed codes', () => {
    const baseMs = 1_760_000_000_000;
    const prevCode = generateTotpCode(rfcSeedBase32, baseMs - 30_000);
    const curCode = generateTotpCode(rfcSeedBase32, baseMs);
    const expiredCode = generateTotpCode(rfcSeedBase32, baseMs - 120_000);

    expect(verifyTotpCode(rfcSeedBase32, curCode, baseMs).valid).toBe(true);
    expect(verifyTotpCode(rfcSeedBase32, prevCode, baseMs).valid).toBe(true);
    expect(verifyTotpCode(rfcSeedBase32, expiredCode, baseMs).valid).toBe(false);
    expect(verifyTotpCode(rfcSeedBase32, 'abcdef', baseMs).valid).toBe(false);
    expect(verifyTotpCode(rfcSeedBase32, '123', baseMs).valid).toBe(false);
  });

  it('builds otpauth URI and hashes formatted recovery codes deterministically per user', () => {
    const uri = buildOtpAuthUri({ secret: rfcSeedBase32, email: 'zen@harukaizen.local' });
    expect(uri.startsWith('otpauth://totp/HaruKaizen%3Azen%40harukaizen.local?')).toBe(true);
    expect(uri).toContain(`secret=${rfcSeedBase32}`);

    const codes = generateRecoveryCodes(8);
    expect(codes).toHaveLength(8);
    expect(codes[0]).toMatch(/^[A-F0-9]{4}-[A-F0-9]{4}$/);
    expect(hashRecoveryCode('u1', codes[0])).toBe(hashRecoveryCode('u1', codes[0].toLowerCase().replace('-', ' ')));
    expect(hashRecoveryCode('u1', codes[0])).not.toBe(hashRecoveryCode('u2', codes[0]));
  });
});
