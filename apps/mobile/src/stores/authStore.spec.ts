import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosHeaders, type AxiosAdapter } from 'axios';
import { getTestSecureStoreMap, resetTestStorage } from '../../test/setup';
import {
  SECURE_AUTH_TOKEN_KEY,
  SECURE_REFRESH_TOKEN_KEY,
  resetSecureTokenCacheForTests,
} from '../services/secureTokenStorage';
import {
  LOGOUT_REVOCATION_TIMEOUT_MS,
  apiClient,
  disconnectSessionToStandalone,
  getAccessToken,
  getRefreshToken,
  logoutSession,
  resetApiAuthStateForTests,
  setAuthTokens,
} from '../services/api';
import { useAuthStore } from './authStore';

describe('AuthStore & NEW-02 Logout Refresh Token Revocation', () => {
  let originalAdapter: AxiosAdapter | typeof apiClient.defaults.adapter;

  beforeEach(() => {
    vi.clearAllMocks();
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    useAuthStore.setState({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: false,
      appMode: 'UNBOARDED',
      pairedUserId: null,
      pairedEmail: null,
    });
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('NEW-02: reads stored refreshToken and posts POST /auth/logout with { refreshToken } and short timeout BEFORE clearing local tokens', async () => {
    const secureMap = getTestSecureStoreMap();
    await setAuthTokens('paired-access-jwt', 'paired-refresh-jwt');
    expect(useAuthStore.getState().appMode).toBe('CLOUD_PAIRED');

    // Simulate cold/out-of-sync Zustand refreshToken while SecureStore holds the persisted refreshToken
    resetSecureTokenCacheForTests();
    useAuthStore.setState({ refreshToken: null });

    const events: string[] = [];
    let observedTokenInStorageDuringPost: string | undefined;
    let observedRefreshInStorageDuringPost: string | undefined;
    let observedBody: unknown;
    let observedTimeout: number | undefined;

    apiClient.defaults.adapter = async (config) => {
      events.push(`post:${config.url}`);
      observedTokenInStorageDuringPost = secureMap.get(SECURE_AUTH_TOKEN_KEY);
      observedRefreshInStorageDuringPost = secureMap.get(SECURE_REFRESH_TOKEN_KEY);
      observedBody = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
      observedTimeout = config.timeout;

      return {
        data: { message: 'Logout eseguito con successo.' },
        status: 200,
        statusText: 'OK',
        headers: new AxiosHeaders(),
        config,
      };
    };

    const originalLogout = useAuthStore.getState().logout;
    const logoutSpy = vi.fn(async () => {
      events.push('clearAuthTokens->logout');
      await originalLogout();
    });
    useAuthStore.setState({ logout: logoutSpy });

    await logoutSession();

    expect(events).toEqual(['post:/auth/logout', 'clearAuthTokens->logout']);
    expect(observedBody).toEqual({ refreshToken: 'paired-refresh-jwt' });
    expect(observedTimeout).toBe(LOGOUT_REVOCATION_TIMEOUT_MS);
    expect(observedTimeout).toBeLessThanOrEqual(5000);
    expect(observedTokenInStorageDuringPost).toBe('paired-access-jwt');
    expect(observedRefreshInStorageDuringPost).toBe('paired-refresh-jwt');

    expect(logoutSpy).toHaveBeenCalledTimes(1);
    expect(secureMap.has(SECURE_AUTH_TOKEN_KEY)).toBe(false);
    expect(secureMap.has(SECURE_REFRESH_TOKEN_KEY)).toBe(false);
    expect(await getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      appMode: 'UNBOARDED',
      isReady: true,
    });
  });

  it('NEW-02: clears local tokens cleanly without throwing when POST /auth/logout fails or device is offline', async () => {
    const secureMap = getTestSecureStoreMap();
    await setAuthTokens('offline-access-jwt', 'offline-refresh-jwt');

    const postCalls: { url: string | undefined; data: unknown }[] = [];
    apiClient.defaults.adapter = async (config) => {
      postCalls.push({
        url: config.url,
        data: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
      });
      throw new Error('Network Error: ECONNREFUSED');
    };

    await expect(logoutSession()).resolves.toBeUndefined();

    expect(postCalls).toEqual([
      { url: '/auth/logout', data: { refreshToken: 'offline-refresh-jwt' } },
    ]);
    expect(secureMap.has(SECURE_AUTH_TOKEN_KEY)).toBe(false);
    expect(secureMap.has(SECURE_REFRESH_TOKEN_KEY)).toBe(false);
    expect(await getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      appMode: 'UNBOARDED',
      isReady: true,
    });
  });

  it('NEW-02: revokes refresh token before switching CLOUD_PAIRED -> STANDALONE and skips network call in STANDALONE mode', async () => {
    const secureMap = getTestSecureStoreMap();
    await setAuthTokens('cloud-acc', 'cloud-ref');
    await useAuthStore.getState().setPairingIdentity('user-1', 'user@example.com');

    const seenUrls: string[] = [];
    let seenPayload: unknown;
    apiClient.defaults.adapter = async (config) => {
      seenUrls.push(config.url || '');
      seenPayload = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
      return {
        data: { message: 'OK' },
        status: 200,
        statusText: 'OK',
        headers: new AxiosHeaders(),
        config,
      };
    };

    await disconnectSessionToStandalone();

    expect(seenUrls).toEqual(['/auth/logout']);
    expect(seenPayload).toEqual({ refreshToken: 'cloud-ref' });
    expect(secureMap.size).toBe(0);
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      appMode: 'STANDALONE',
      pairedUserId: 'user-1',
      pairedEmail: 'user@example.com',
      isReady: true,
    });

    // Subsequent logout in STANDALONE mode should not hit /auth/logout
    seenUrls.length = 0;
    await logoutSession();
    expect(seenUrls).toEqual([]);
    expect(useAuthStore.getState().appMode).toBe('UNBOARDED');
  });
});
