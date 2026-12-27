import axios from 'axios';

export const LOGIN_LOGOUT_REVOCATION_TIMEOUT_MS = 3000;
export const LEGACY_ME_FALLBACK_TIMEOUT_MS = 8000;

export type TwoFactorInputMode = 'totp' | 'recovery';

export interface AuthenticatedLoginUser {
  id: string | null;
  email: string | null;
  role: string | null;
}

export interface LoginSessionResult {
  kind: 'authenticated';
  accessToken: string;
  refreshToken: string | null;
  user: AuthenticatedLoginUser | null;
}

export interface LoginTwoFactorChallengeResult {
  kind: 'two_factor_required';
  twoFactorToken: string;
}

export type ParsedLoginResponse =
  | LoginSessionResult
  | LoginTwoFactorChallengeResult;

export type TwoFactorErrorAction = 'stay_on_2fa' | 'reset_to_step1';

export interface ClassifiedTwoFactorError {
  action: TwoFactorErrorAction;
  errorCode: string | null;
  status: number | null;
  message: string;
  clearCode: boolean;
  resetAltcha: boolean;
}

export type TwoFactorValidationResult =
  | { valid: true; normalizedCode: string }
  | { valid: false; message: string };

export interface ApiErrorDetails {
  status: number | null;
  errorCode: string | null;
  message: string | null;
}

export interface MobileLoginHttpClient {
  get: (
    url: string,
    config?: { headers?: Record<string, string>; timeout?: number },
  ) => Promise<{ data?: unknown }>;
  post: (
    url: string,
    data?: Record<string, unknown>,
    config?: { headers?: Record<string, string>; timeout?: number },
  ) => Promise<{ data?: unknown }>;
}

export interface ResolveAuthenticatedUserParams {
  apiBaseUrl: string;
  accessToken: string;
  refreshToken: string | null;
  responseUser: AuthenticatedLoginUser | null;
  existingPairedUserId: string | null;
  httpClient?: MobileLoginHttpClient;
}

export interface ResolvedAuthenticatedUser {
  user: AuthenticatedLoginUser | null;
  requiresAccountSwitchPrompt: boolean;
  usedLegacyFallback: boolean;
}

/**
 * Thrown when identity verification via legacy GET /users/me fails while local data
 * is already paired to an account. Callers on step 2 must reset back to step 1
 * because the single-use 2FA challenge token has already been consumed server-side.
 */
export class IdentityVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IdentityVerificationError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const defaultHttpClient: MobileLoginHttpClient = {
  get: (url, config) => axios.get<unknown>(url, config),
  post: (url, data, config) => axios.post<unknown>(url, data, config),
};

const DEFAULT_EXPIRED_2FA_MESSAGE =
  "Sessione 2FA scaduta o bloccata, ripeti l'accesso.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyStringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeMessageValue(value: unknown): string | null {
  if (typeof value === 'string') {
    return nonEmptyStringOrNull(value);
  }
  if (Array.isArray(value)) {
    const parts = value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    return parts.length > 0 ? parts.join(' ') : null;
  }
  return null;
}

export function normalizeApiBaseUrl(apiBaseUrl: string): string {
  return apiBaseUrl.trim().replace(/\/+$/, '');
}

export function unwrapApiPayload(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (isRecord(raw.data)) {
    return raw.data;
  }
  return raw;
}

export function normalizeOptionalUser(
  raw: unknown,
): AuthenticatedLoginUser | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = nonEmptyStringOrNull(raw.id);
  const email = nonEmptyStringOrNull(raw.email);
  const role = nonEmptyStringOrNull(raw.role);
  if (id === null && email === null && role === null) {
    return null;
  }
  return { id, email, role };
}

export function isAccountMismatch(
  existingPairedUserId: string | null,
  incomingUserId: string | null,
): boolean {
  const existing = nonEmptyStringOrNull(existingPairedUserId);
  const incoming = nonEmptyStringOrNull(incomingUserId);
  return Boolean(existing && incoming && existing !== incoming);
}

export function parseLoginResponse(raw: unknown): ParsedLoginResponse {
  const payload = unwrapApiPayload(raw);

  if (payload?.requiresTwoFactor === true) {
    const twoFactorToken = nonEmptyStringOrNull(payload.twoFactorToken);
    if (twoFactorToken) {
      return {
        kind: 'two_factor_required',
        twoFactorToken,
      };
    }
  }

  const accessToken = nonEmptyStringOrNull(payload?.accessToken);
  if (accessToken) {
    return {
      kind: 'authenticated',
      accessToken,
      refreshToken: nonEmptyStringOrNull(payload?.refreshToken),
      user: normalizeOptionalUser(payload?.user),
    };
  }

  throw new Error('Nessun token di accesso ricevuto dal server.');
}

export function normalizeTwoFactorCode(
  raw: string,
  mode: TwoFactorInputMode,
): string {
  if (mode === 'totp') {
    return raw.trim().replace(/\s+/g, '');
  }
  return raw.trim().toUpperCase();
}

export function validateTwoFactorCode(
  raw: string,
  mode: TwoFactorInputMode,
): TwoFactorValidationResult {
  const normalizedCode = normalizeTwoFactorCode(raw, mode);

  if (mode === 'totp') {
    if (/^\d{6}$/.test(normalizedCode)) {
      return { valid: true, normalizedCode };
    }
    return {
      valid: false,
      message: 'Inserisci il codice numerico a 6 cifre.',
    };
  }

  if (normalizedCode.length > 0) {
    return { valid: true, normalizedCode };
  }

  return {
    valid: false,
    message: 'Inserisci un codice di recupero valido (es. XXXX-XXXX).',
  };
}

export function extractApiErrorDetails(err: unknown): ApiErrorDetails {
  const response =
    isRecord(err) && isRecord(err.response) ? err.response : null;
  const status =
    response && typeof response.status === 'number' ? response.status : null;
  const data = response && isRecord(response.data) ? response.data : null;
  const nestedError = data && isRecord(data.error) ? data.error : null;

  const errorCode =
    nonEmptyStringOrNull(nestedError?.errorCode) ??
    nonEmptyStringOrNull(data?.errorCode);

  const fallbackErrorMessage =
    err instanceof Error
      ? nonEmptyStringOrNull(err.message)
      : isRecord(err)
        ? nonEmptyStringOrNull(err.message)
        : null;

  const message =
    normalizeMessageValue(nestedError?.message) ??
    normalizeMessageValue(data?.message) ??
    fallbackErrorMessage;

  return { status, errorCode, message };
}

export function classifyTwoFactorError(err: unknown): ClassifiedTwoFactorError {
  const { status, errorCode, message } = extractApiErrorDetails(err);

  // Rule A: expired challenge token, forbidden, throttled, or uncoded 401 -> restart login.
  if (
    errorCode === 'EXPIRED_2FA_TOKEN' ||
    status === 403 ||
    status === 429 ||
    (status === 401 && errorCode !== 'INVALID_2FA_CODE')
  ) {
    return {
      action: 'reset_to_step1',
      errorCode,
      status,
      message: message
        ? `${DEFAULT_EXPIRED_2FA_MESSAGE} (${message})`
        : DEFAULT_EXPIRED_2FA_MESSAGE,
      clearCode: true,
      resetAltcha: true,
    };
  }

  // Rule B: invalid/replayed TOTP or recovery code -> stay on 2FA and let user retry.
  if (errorCode === 'INVALID_2FA_CODE') {
    return {
      action: 'stay_on_2fa',
      errorCode,
      status,
      message: message || 'Codice 2FA o di recupero non valido. Riprova.',
      clearCode: true,
      resetAltcha: false,
    };
  }

  // Rule C: transient network/5xx/400 -> keep challenge and typed code intact.
  return {
    action: 'stay_on_2fa',
    errorCode,
    status,
    message:
      message || 'Errore di connessione durante la verifica 2FA. Riprova.',
    clearCode: false,
    resetAltcha: false,
  };
}

/**
 * Best-effort revocation for a freshly issued refresh token that has NOT been persisted
 * to SecureStore yet. Uses raw axios (never apiClient/revokeServerSession) so existing
 * SecureStore credentials and appMode never interfere.
 */
export async function revokeUnpersistedRefreshToken(params: {
  apiBaseUrl: string;
  refreshToken: string | null | undefined;
  httpClient?: MobileLoginHttpClient;
}): Promise<void> {
  const trimmedRefreshToken = nonEmptyStringOrNull(params.refreshToken);
  if (!trimmedRefreshToken) {
    return;
  }

  const client = params.httpClient ?? defaultHttpClient;
  const baseUrl = normalizeApiBaseUrl(params.apiBaseUrl);

  try {
    await client.post(
      `${baseUrl}/auth/logout`,
      { refreshToken: trimmedRefreshToken },
      {
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-refresh-token': trimmedRefreshToken,
        },
        timeout: LOGIN_LOGOUT_REVOCATION_TIMEOUT_MS,
      },
    );
  } catch {
    // Best-effort revocation must never fail the caller or mutate local storage.
  }
}

/**
 * Resolves the authenticated user BEFORE persisting tokens to SecureStore or mutating SQLite.
 * Uses raw axios for the legacy GET /users/me fallback so apiClient's interceptors cannot
 * overwrite Authorization with stale SecureStore tokens or trigger a 401 refresh loop.
 */
export async function resolveAuthenticatedLoginUser(
  params: ResolveAuthenticatedUserParams,
): Promise<ResolvedAuthenticatedUser> {
  const responseUserId = nonEmptyStringOrNull(params.responseUser?.id);
  if (responseUserId && params.responseUser) {
    const normalizedResponseUser: AuthenticatedLoginUser = {
      id: responseUserId,
      email: params.responseUser.email,
      role: params.responseUser.role,
    };
    return {
      user: normalizedResponseUser,
      requiresAccountSwitchPrompt: isAccountMismatch(
        params.existingPairedUserId,
        responseUserId,
      ),
      usedLegacyFallback: false,
    };
  }

  const client = params.httpClient ?? defaultHttpClient;
  const baseUrl = normalizeApiBaseUrl(params.apiBaseUrl);
  let fetchedUser: AuthenticatedLoginUser | null = null;

  try {
    const res = await client.get(`${baseUrl}/users/me`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      timeout: LEGACY_ME_FALLBACK_TIMEOUT_MS,
    });
    fetchedUser = normalizeOptionalUser(unwrapApiPayload(res.data));
  } catch {
    fetchedUser = null;
  }

  if (fetchedUser?.id) {
    const mergedUser: AuthenticatedLoginUser = {
      id: fetchedUser.id,
      email: fetchedUser.email ?? params.responseUser?.email ?? null,
      role: fetchedUser.role ?? params.responseUser?.role ?? null,
    };
    return {
      user: mergedUser,
      requiresAccountSwitchPrompt: isAccountMismatch(
        params.existingPairedUserId,
        mergedUser.id,
      ),
      usedLegacyFallback: true,
    };
  }

  if (nonEmptyStringOrNull(params.existingPairedUserId)) {
    await revokeUnpersistedRefreshToken({
      apiBaseUrl: params.apiBaseUrl,
      refreshToken: params.refreshToken,
      httpClient: client,
    });
    throw new IdentityVerificationError(
      "Impossibile verificare l'identità dell'account sul server. Accesso annullato per proteggere i dati locali esistenti.",
    );
  }

  return {
    user: params.responseUser,
    requiresAccountSwitchPrompt: false,
    usedLegacyFallback: true,
  };
}
