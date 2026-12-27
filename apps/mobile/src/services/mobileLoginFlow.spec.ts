import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getTestAsyncStorageMap,
  getTestSecureStoreMap,
  resetTestStorage,
} from '../../test/setup';
import {
  IdentityVerificationError,
  LEGACY_ME_FALLBACK_TIMEOUT_MS,
  LOGIN_LOGOUT_REVOCATION_TIMEOUT_MS,
  classifyTwoFactorError,
  extractApiErrorDetails,
  isAccountMismatch,
  normalizeApiBaseUrl,
  normalizeTwoFactorCode,
  parseLoginResponse,
  resolveAuthenticatedLoginUser,
  revokeUnpersistedRefreshToken,
  validateTwoFactorCode,
  type MobileLoginHttpClient,
} from './mobileLoginFlow';

function createMockHttpClient(): {
  client: MobileLoginHttpClient;
  getMock: ReturnType<typeof vi.fn<MobileLoginHttpClient['get']>>;
  postMock: ReturnType<typeof vi.fn<MobileLoginHttpClient['post']>>;
} {
  const getMock = vi.fn<MobileLoginHttpClient['get']>();
  const postMock = vi.fn<MobileLoginHttpClient['post']>();
  return {
    client: { get: getMock, post: postMock },
    getMock,
    postMock,
  };
}

describe('mobileLoginFlow', () => {
  beforeEach(() => {
    resetTestStorage();
    vi.clearAllMocks();
  });

  describe('normalizeApiBaseUrl', () => {
    it('trims whitespace and trailing slashes', () => {
      expect(normalizeApiBaseUrl('  https://example.test/api/v1///  ')).toBe(
        'https://example.test/api/v1',
      );
    });
  });

  describe('parseLoginResponse', () => {
    it('parses wrapped direct login response with sanitized user', () => {
      const result = parseLoginResponse({
        data: {
          accessToken: ' access-123 ',
          refreshToken: ' refresh-456 ',
          user: {
            id: 'user-1',
            email: 'alice@example.test',
            role: 'USER',
            passwordHash: 'should-not-leak',
          },
        },
      });

      expect(result).toEqual({
        kind: 'authenticated',
        accessToken: 'access-123',
        refreshToken: 'refresh-456',
        user: {
          id: 'user-1',
          email: 'alice@example.test',
          role: 'USER',
        },
      });
      expect(getTestSecureStoreMap().size).toBe(0);
    });

    it('parses unwrapped legacy login response without user field', () => {
      const result = parseLoginResponse({
        accessToken: 'legacy-access',
        refreshToken: 'legacy-refresh',
      });

      expect(result).toEqual({
        kind: 'authenticated',
        accessToken: 'legacy-access',
        refreshToken: 'legacy-refresh',
        user: null,
      });
    });

    it('parses 2FA challenge response', () => {
      const result = parseLoginResponse({
        data: {
          requiresTwoFactor: true,
          twoFactorToken: ' jwt-challenge-token ',
        },
      });

      expect(result).toEqual({
        kind: 'two_factor_required',
        twoFactorToken: 'jwt-challenge-token',
      });
    });

    it('throws when both accessToken and twoFactorToken are missing or empty', () => {
      expect(() => parseLoginResponse({ data: {} })).toThrow(
        'Nessun token di accesso ricevuto dal server.',
      );
      expect(() =>
        parseLoginResponse({
          data: { requiresTwoFactor: true, twoFactorToken: '   ' },
        }),
      ).toThrow('Nessun token di accesso ricevuto dal server.');
      expect(() => parseLoginResponse(null)).toThrow(
        'Nessun token di accesso ricevuto dal server.',
      );
    });
  });

  describe('normalizeTwoFactorCode & validateTwoFactorCode', () => {
    it('normalizes and validates 6-digit TOTP codes', () => {
      expect(normalizeTwoFactorCode(' 123 456 ', 'totp')).toBe('123456');
      expect(validateTwoFactorCode(' 123456 ', 'totp')).toEqual({
        valid: true,
        normalizedCode: '123456',
      });
      expect(validateTwoFactorCode('12345', 'totp')).toEqual({
        valid: false,
        message: 'Inserisci il codice numerico a 6 cifre.',
      });
      expect(validateTwoFactorCode('12a456', 'totp')).toEqual({
        valid: false,
        message: 'Inserisci il codice numerico a 6 cifre.',
      });
    });

    it('normalizes and validates recovery codes', () => {
      expect(normalizeTwoFactorCode('  ab12-cd34  ', 'recovery')).toBe(
        'AB12-CD34',
      );
      expect(validateTwoFactorCode('  ab12-cd34  ', 'recovery')).toEqual({
        valid: true,
        normalizedCode: 'AB12-CD34',
      });
      expect(validateTwoFactorCode('   ', 'recovery')).toEqual({
        valid: false,
        message: 'Inserisci un codice di recupero valido (es. XXXX-XXXX).',
      });
    });
  });

  describe('extractApiErrorDetails & classifyTwoFactorError', () => {
    it('stays on 2FA and clears code for nested error.errorCode INVALID_2FA_CODE', () => {
      const classified = classifyTwoFactorError({
        response: {
          status: 401,
          data: {
            error: {
              errorCode: 'INVALID_2FA_CODE',
              message: 'Codice non valido',
            },
          },
        },
      });

      expect(classified).toEqual({
        action: 'stay_on_2fa',
        errorCode: 'INVALID_2FA_CODE',
        status: 401,
        message: 'Codice non valido',
        clearCode: true,
        resetAltcha: false,
      });
    });

    it('stays on 2FA and clears code for top-level data.errorCode INVALID_2FA_CODE', () => {
      const classified = classifyTwoFactorError({
        response: {
          status: 401,
          data: {
            errorCode: 'INVALID_2FA_CODE',
            message: 'Codice errato',
          },
        },
      });

      expect(classified.action).toBe('stay_on_2fa');
      expect(classified.errorCode).toBe('INVALID_2FA_CODE');
      expect(classified.clearCode).toBe(true);
      expect(classified.resetAltcha).toBe(false);
    });

    it('resets to step 1 and resets ALTCHA for EXPIRED_2FA_TOKEN', () => {
      const classified = classifyTwoFactorError({
        response: {
          status: 401,
          data: {
            error: {
              errorCode: 'EXPIRED_2FA_TOKEN',
              message: 'Sfida 2FA scaduta',
            },
          },
        },
      });

      expect(classified.action).toBe('reset_to_step1');
      expect(classified.errorCode).toBe('EXPIRED_2FA_TOKEN');
      expect(classified.clearCode).toBe(true);
      expect(classified.resetAltcha).toBe(true);
      expect(classified.message).toContain(
        "Sessione 2FA scaduta o bloccata, ripeti l'accesso.",
      );
      expect(classified.message).toContain('Sfida 2FA scaduta');
    });

    it('resets to step 1 on HTTP 403 even if errorCode is INVALID_2FA_CODE', () => {
      const classified = classifyTwoFactorError({
        response: {
          status: 403,
          data: {
            error: {
              errorCode: 'INVALID_2FA_CODE',
              message: 'Accesso bloccato',
            },
          },
        },
      });

      expect(classified.action).toBe('reset_to_step1');
      expect(classified.status).toBe(403);
      expect(classified.clearCode).toBe(true);
      expect(classified.resetAltcha).toBe(true);
    });

    it('resets to step 1 on HTTP 429 throttler error', () => {
      const classified = classifyTwoFactorError({
        response: {
          status: 429,
          data: {
            message: 'Too Many Requests',
          },
        },
      });

      expect(classified.action).toBe('reset_to_step1');
      expect(classified.status).toBe(429);
      expect(classified.clearCode).toBe(true);
      expect(classified.resetAltcha).toBe(true);
    });

    it('resets to step 1 on legacy HTTP 401 without errorCode', () => {
      const classified = classifyTwoFactorError({
        response: {
          status: 401,
          data: {
            message: 'Unauthorized',
          },
        },
      });

      expect(classified.action).toBe('reset_to_step1');
      expect(classified.errorCode).toBeNull();
      expect(classified.clearCode).toBe(true);
      expect(classified.resetAltcha).toBe(true);
    });

    it('stays on 2FA and keeps typed code on transient network error or 500', () => {
      const networkError = classifyTwoFactorError(new Error('Network Error'));
      expect(networkError).toEqual({
        action: 'stay_on_2fa',
        errorCode: null,
        status: null,
        message: 'Network Error',
        clearCode: false,
        resetAltcha: false,
      });

      const serverError = classifyTwoFactorError({
        response: {
          status: 500,
          data: {},
        },
      });
      expect(serverError).toEqual({
        action: 'stay_on_2fa',
        errorCode: null,
        status: 500,
        message: 'Errore di connessione durante la verifica 2FA. Riprova.',
        clearCode: false,
        resetAltcha: false,
      });
    });

    it('normalizes array error.message values into a single string', () => {
      const details = extractApiErrorDetails({
        response: {
          status: 400,
          data: {
            error: {
              message: [' msg1 ', '', 'msg2'],
            },
          },
        },
      });

      expect(details.message).toBe('msg1 msg2');
      expect(
        classifyTwoFactorError({
          response: {
            status: 400,
            data: {
              error: {
                message: ['msg1', 'msg2'],
              },
            },
          },
        }).message,
      ).toBe('msg1 msg2');
    });
  });

  describe('isAccountMismatch', () => {
    it('returns true only when both IDs exist and differ', () => {
      expect(isAccountMismatch('u1', 'u2')).toBe(true);
      expect(isAccountMismatch('u1', 'u1')).toBe(false);
      expect(isAccountMismatch(null, 'u2')).toBe(false);
      expect(isAccountMismatch('u1', null)).toBe(false);
    });
  });

  describe('resolveAuthenticatedLoginUser', () => {
    it('returns direct match without calling /users/me', async () => {
      const { client, getMock, postMock } = createMockHttpClient();

      const resolved = await resolveAuthenticatedLoginUser({
        apiBaseUrl: 'https://server.test/api/v1/',
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        responseUser: { id: 'u1', email: 'u1@test.local', role: 'USER' },
        existingPairedUserId: 'u1',
        httpClient: client,
      });

      expect(resolved).toEqual({
        user: { id: 'u1', email: 'u1@test.local', role: 'USER' },
        requiresAccountSwitchPrompt: false,
        usedLegacyFallback: false,
      });
      expect(getMock).not.toHaveBeenCalled();
      expect(postMock).not.toHaveBeenCalled();
      expect(getTestSecureStoreMap().size).toBe(0);
    });

    it('detects direct mismatch without calling /users/me or /auth/logout', async () => {
      const { client, getMock, postMock } = createMockHttpClient();

      const resolved = await resolveAuthenticatedLoginUser({
        apiBaseUrl: 'https://server.test/api/v1',
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        responseUser: { id: 'u2', email: 'u2@test.local', role: 'USER' },
        existingPairedUserId: 'u1',
        httpClient: client,
      });

      expect(resolved).toEqual({
        user: { id: 'u2', email: 'u2@test.local', role: 'USER' },
        requiresAccountSwitchPrompt: true,
        usedLegacyFallback: false,
      });
      expect(getMock).not.toHaveBeenCalled();
      expect(postMock).not.toHaveBeenCalled();
      expect(getTestSecureStoreMap().size).toBe(0);
    });

    it('falls back to raw GET /users/me with explicit Bearer token and trimmed base URL', async () => {
      const { client, getMock, postMock } = createMockHttpClient();
      getMock.mockResolvedValue({
        data: {
          data: {
            id: 'legacy-u2',
            email: 'legacy@test.local',
            role: 'USER',
          },
        },
      });

      const resolved = await resolveAuthenticatedLoginUser({
        apiBaseUrl: 'https://server.test/api/v1///',
        accessToken: 'brand-new-access-token',
        refreshToken: 'brand-new-refresh-token',
        responseUser: null,
        existingPairedUserId: 'u1',
        httpClient: client,
      });

      expect(getMock).toHaveBeenCalledTimes(1);
      expect(getMock).toHaveBeenCalledWith(
        'https://server.test/api/v1/users/me',
        {
          headers: {
            Accept: 'application/json',
            Authorization: 'Bearer brand-new-access-token',
          },
          timeout: LEGACY_ME_FALLBACK_TIMEOUT_MS,
        },
      );
      expect(postMock).not.toHaveBeenCalled();
      expect(resolved).toEqual({
        user: {
          id: 'legacy-u2',
          email: 'legacy@test.local',
          role: 'USER',
        },
        requiresAccountSwitchPrompt: true,
        usedLegacyFallback: true,
      });
      expect(getTestSecureStoreMap().size).toBe(0);
    });

    it('blocks login, revokes unpersisted refresh token, and leaves SecureStore untouched when legacy /users/me fails with existingPairedUserId', async () => {
      const { client, getMock, postMock } = createMockHttpClient();
      getMock.mockRejectedValue(new Error('503 Service Unavailable'));
      postMock.mockResolvedValue({ data: { ok: true } });

      await expect(
        resolveAuthenticatedLoginUser({
          apiBaseUrl: 'https://server.test/api/v1/',
          accessToken: 'new-access',
          refreshToken: 'new-refresh-token',
          responseUser: null,
          existingPairedUserId: 'existing-user-1',
          httpClient: client,
        }),
      ).rejects.toBeInstanceOf(IdentityVerificationError);

      expect(postMock).toHaveBeenCalledTimes(1);
      expect(postMock).toHaveBeenCalledWith(
        'https://server.test/api/v1/auth/logout',
        { refreshToken: 'new-refresh-token' },
        {
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'x-refresh-token': 'new-refresh-token',
          },
          timeout: LOGIN_LOGOUT_REVOCATION_TIMEOUT_MS,
        },
      );
      expect(getTestSecureStoreMap().size).toBe(0);
      expect(getTestAsyncStorageMap().size).toBe(0);
    });

    it('blocks login and revokes token when legacy /users/me returns object without id while existingPairedUserId is set', async () => {
      const { client, getMock, postMock } = createMockHttpClient();
      getMock.mockResolvedValue({ data: { data: { email: 'noid@test.local' } } });
      postMock.mockResolvedValue({ data: { ok: true } });

      await expect(
        resolveAuthenticatedLoginUser({
          apiBaseUrl: 'https://server.test/api/v1',
          accessToken: 'new-access',
          refreshToken: 'refresh-no-id',
          responseUser: null,
          existingPairedUserId: 'existing-user-1',
          httpClient: client,
        }),
      ).rejects.toBeInstanceOf(IdentityVerificationError);

      expect(postMock).toHaveBeenCalledTimes(1);
      expect(getTestSecureStoreMap().size).toBe(0);
    });

    it('succeeds gracefully with user null when legacy /users/me fails and existingPairedUserId is null', async () => {
      const { client, getMock, postMock } = createMockHttpClient();
      getMock.mockRejectedValue(new Error('timeout'));

      const resolved = await resolveAuthenticatedLoginUser({
        apiBaseUrl: 'https://server.test/api/v1',
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        responseUser: null,
        existingPairedUserId: null,
        httpClient: client,
      });

      expect(resolved).toEqual({
        user: null,
        requiresAccountSwitchPrompt: false,
        usedLegacyFallback: true,
      });
      expect(postMock).not.toHaveBeenCalled();
      expect(getTestSecureStoreMap().size).toBe(0);
    });
  });

  describe('revokeUnpersistedRefreshToken', () => {
    it('sends POST /auth/logout with body, x-refresh-token header, and 3000ms timeout', async () => {
      const { client, postMock } = createMockHttpClient();
      postMock.mockResolvedValue({ data: { ok: true } });

      await revokeUnpersistedRefreshToken({
        apiBaseUrl: 'https://server.test/api/v1/',
        refreshToken: '  rt-cancel-123  ',
        httpClient: client,
      });

      expect(postMock).toHaveBeenCalledTimes(1);
      expect(postMock).toHaveBeenCalledWith(
        'https://server.test/api/v1/auth/logout',
        { refreshToken: 'rt-cancel-123' },
        {
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'x-refresh-token': 'rt-cancel-123',
          },
          timeout: 3000,
        },
      );
      expect(getTestSecureStoreMap().size).toBe(0);
      expect(getTestAsyncStorageMap().size).toBe(0);
    });

    it('swallows network and timeout errors without touching storage', async () => {
      const { client, postMock } = createMockHttpClient();
      postMock.mockRejectedValue(new Error('ECONNABORTED'));

      await expect(
        revokeUnpersistedRefreshToken({
          apiBaseUrl: 'https://server.test/api/v1',
          refreshToken: 'rt-timeout',
          httpClient: client,
        }),
      ).resolves.toBeUndefined();

      expect(getTestSecureStoreMap().size).toBe(0);
      expect(getTestAsyncStorageMap().size).toBe(0);
    });

    it('no-ops when refreshToken is null or whitespace', async () => {
      const { client, postMock } = createMockHttpClient();

      await revokeUnpersistedRefreshToken({
        apiBaseUrl: 'https://server.test/api/v1',
        refreshToken: null,
        httpClient: client,
      });
      await revokeUnpersistedRefreshToken({
        apiBaseUrl: 'https://server.test/api/v1',
        refreshToken: '   ',
        httpClient: client,
      });

      expect(postMock).not.toHaveBeenCalled();
    });
  });
});
