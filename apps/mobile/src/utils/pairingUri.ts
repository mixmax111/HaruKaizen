export interface ParsedPairingUri {
  version: '1';
  serverUrl: string;
  apiBaseUrl: string;
  code: string;
}

export type PairingUriValidationResult =
  | { ok: true; data: ParsedPairingUri }
  | { ok: false; error: string };

export type ServerUrlValidationResult =
  | { ok: true; serverUrl: string; apiBaseUrl: string }
  | { ok: false; error: string };

/**
 * Normalizes and validates a self-hosted HaruKaizen server URL.
 * Allows http/https (including LAN IPs and localhost for self-hosted Docker),
 * while rejecting link-local cloud metadata (169.254.*), unspecified addresses (0.0.0.0),
 * credentials embedded in URLs, and non-HTTP schemes.
 */
export function validateServerUrl(rawServerUrl: string): ServerUrlValidationResult {
  const trimmed = typeof rawServerUrl === 'string' ? rawServerUrl.trim() : '';
  if (!trimmed) {
    return { ok: false, error: 'URL del server mancante.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'URL del server non valido.' };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') {
    return { ok: false, error: 'Il server deve usare il protocollo http:// o https://.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URL non valido: credenziali incorporate non consentite.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { ok: false, error: 'Host del server mancante.' };
  }

  if (hostname === '0.0.0.0' || hostname === '::' || hostname === '::0') {
    return { ok: false, error: 'Indirizzo del server non valido (0.0.0.0 non consentito).' };
  }

  if (hostname.startsWith('169.254.') || hostname === 'metadata.google.internal') {
    return { ok: false, error: 'Indirizzo di rete link-local non consentito (169.254.x.x).' };
  }

  // Strip trailing slashes and optional /api/v1 suffix to keep clean canonical base URLs
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (cleanPath.toLowerCase().endsWith('/api/v1')) {
    cleanPath = cleanPath.slice(0, -'/api/v1'.length).replace(/\/+$/, '');
  }

  const serverUrl = `${protocol}//${parsed.host}${cleanPath}`;
  const apiBaseUrl = `${serverUrl}/api/v1`;

  return {
    ok: true,
    serverUrl,
    apiBaseUrl,
  };
}

/**
 * Parses and validates a QR pairing URI of the form:
 * harukaizen://pair?v=1&server=<serverUrl>&code=<code>
 */
export function parsePairingUri(rawUri: string): PairingUriValidationResult {
  const trimmed = typeof rawUri === 'string' ? rawUri.trim() : '';
  if (!trimmed) {
    return { ok: false, error: 'Codice QR vuoto o illeggibile.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Formato URI di pairing non valido.' };
  }

  if (parsed.protocol.toLowerCase() !== 'harukaizen:') {
    return { ok: false, error: 'Schema non valido: atteso harukaizen://pair.' };
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.replace(/^\/+/, '').toLowerCase();
  if (host !== 'pair' && !(host === '' && path === 'pair')) {
    return { ok: false, error: 'URI di pairing non riconosciuto: atteso harukaizen://pair.' };
  }

  const version = parsed.searchParams.get('v');
  if (version !== '1') {
    return { ok: false, error: 'Versione QR non supportata (richiesto v=1).' };
  }

  const rawServer = parsed.searchParams.get('server') ?? '';
  const serverResult = validateServerUrl(rawServer);
  if (!serverResult.ok) {
    return serverResult;
  }

  const rawCode = (parsed.searchParams.get('code') ?? '').trim();
  if (!rawCode || rawCode.length < 4 || /\s/.test(rawCode)) {
    return { ok: false, error: 'Codice di pairing mancante o non valido.' };
  }

  return {
    ok: true,
    data: {
      version: '1',
      serverUrl: serverResult.serverUrl,
      apiBaseUrl: serverResult.apiBaseUrl,
      code: rawCode,
    },
  };
}
