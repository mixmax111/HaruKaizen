import { describe, expect, it } from 'vitest';
import { parsePairingUri, validateServerUrl } from './pairingUri';

describe('validateServerUrl', () => {
  it('accepts LAN HTTP server and strips trailing slashes and /api/v1', () => {
    const res = validateServerUrl('http://192.168.1.42:8002/api/v1/');
    expect(res).toEqual({
      ok: true,
      serverUrl: 'http://192.168.1.42:8002',
      apiBaseUrl: 'http://192.168.1.42:8002/api/v1',
    });
  });

  it('accepts HTTPS custom domain with subpath', () => {
    const res = validateServerUrl('https://fit.example.org/kaizen/');
    expect(res).toEqual({
      ok: true,
      serverUrl: 'https://fit.example.org/kaizen',
      apiBaseUrl: 'https://fit.example.org/kaizen/api/v1',
    });
  });

  it('accepts localhost for local development', () => {
    const res = validateServerUrl('http://localhost:8002');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.apiBaseUrl).toBe('http://localhost:8002/api/v1');
    }
  });

  it('rejects link-local metadata 169.254.x.x, metadata.google.internal, and 0.0.0.0', () => {
    expect(validateServerUrl('http://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(validateServerUrl('http://metadata.google.internal').ok).toBe(false);
    expect(validateServerUrl('http://0.0.0.0:8002').ok).toBe(false);
    expect(validateServerUrl('http://[::]:8002').ok).toBe(false);
  });

  it('rejects embedded credentials and non-http protocols', () => {
    expect(validateServerUrl('http://admin:secret@192.168.1.10:8002').ok).toBe(false);
    expect(validateServerUrl('ftp://192.168.1.10:21').ok).toBe(false);
    expect(validateServerUrl('javascript:alert(1)').ok).toBe(false);
  });
});

describe('parsePairingUri', () => {
  it('parses valid harukaizen://pair URI with URL-encoded LAN server and pairing code', () => {
    const raw =
      'harukaizen://pair?v=1&server=http%3A%2F%2F192.168.1.42%3A8002%2F&code=HKZ-9284-AB';
    const res = parsePairingUri(raw);
    expect(res).toEqual({
      ok: true,
      data: {
        version: '1',
        serverUrl: 'http://192.168.1.42:8002',
        apiBaseUrl: 'http://192.168.1.42:8002/api/v1',
        code: 'HKZ-9284-AB',
      },
    });
  });

  it('rejects invalid schemes, wrong host action, unsupported version, and bad code', () => {
    expect(parsePairingUri('https://harukaizen.app/pair?v=1&server=https://x.it&code=ABCD').ok).toBe(
      false,
    );
    expect(parsePairingUri('harukaizen://login?v=1&server=https://x.it&code=ABCD').ok).toBe(false);
    expect(parsePairingUri('harukaizen://pair?v=2&server=https://x.it&code=ABCD').ok).toBe(false);
    expect(parsePairingUri('harukaizen://pair?v=1&server=https://x.it&code=ab').ok).toBe(false);
    expect(parsePairingUri('harukaizen://pair?v=1&server=https://x.it&code=ab%20cd').ok).toBe(
      false,
    );
  });

  it('rejects SSRF-like server targets inside pairing QR payload', () => {
    const ssrfQr = 'harukaizen://pair?v=1&server=http://169.254.169.254&code=PAIR1234';
    expect(parsePairingUri(ssrfQr).ok).toBe(false);
  });
});
