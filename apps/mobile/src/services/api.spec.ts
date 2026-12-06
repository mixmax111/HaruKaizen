import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios, {
  AxiosAdapter,
  AxiosError,
  AxiosHeaders,
  InternalAxiosRequestConfig,
} from 'axios';
import * as SecureStore from 'expo-secure-store';
import { getTestSecureStoreMap, resetTestStorage } from '../../test/setup';
import {
  SECURE_AUTH_TOKEN_KEY,
  SECURE_REFRESH_TOKEN_KEY,
  resetSecureTokenCacheForTests,
} from './secureTokenStorage';
import { useAuthStore } from '../stores/authStore';
import {
  apiClient,
  clearAuthTokens,
  getAccessToken,
  getRefreshToken,
  resetApiAuthStateForTests,
  setAuthTokens,
} from './api';

interface RecordedRequest {
  url: string;
  authHeader: string | null;
}

function makeUnauthorizedError(config: InternalAxiosRequestConfig): AxiosError {
  return new AxiosError(
    'Request failed with status code 401',
    AxiosError.ERR_BAD_REQUEST,
    config,
    undefined,
    {
      data: { message: 'Unauthorized' },
      status: 401,
      statusText: 'Unauthorized',
      headers: new AxiosHeaders(),
      config,
    },
  );
}

function readAuthHeader(config: InternalAxiosRequestConfig): string | null {
  const headers = config.headers;
  if (!headers) return null;
  if (typeof (headers as AxiosHeaders).get === 'function') {
    const val = (headers as AxiosHeaders).get('Authorization');
    return typeof val === 'string' ? val : null;
  }
  const raw = (headers as Record<string, unknown>).Authorization;
  return typeof raw === 'string' ? raw : null;
}

describe('API Auth & 401 Refresh Lifecycle', () => {
  let originalAdapter: AxiosAdapter | typeof apiClient.defaults.adapter;
  let postSpy: ReturnType<typeof vi.spyOn>;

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
    });
    originalAdapter = apiClient.defaults.adapter;
    postSpy = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    postSpy.mockRestore();
  });

  it('ISSUE-01 (Attack 3A): reconciles Zustand without throwing on REFRESH-only partial failure, and reconciles + throws on ACCESS failure', async () => {
    const secureMap = getTestSecureStoreMap();

    // Subcase A: empty store -> ACCESS succeeds, REFRESH write fails
    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockRejectedValueOnce(new Error('Refresh Keychain write failed'));

    await expect(setAuthTokens('new-acc', 'new-ref')).resolves.toBeUndefined();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('new-acc');
    expect(secureMap.has(SECURE_REFRESH_TOKEN_KEY)).toBe(false);
    expect(await getAccessToken()).toBe('new-acc');
    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({
      token: 'new-acc',
      refreshToken: null,
      isAuthenticated: true,
      isReady: true,
    });

    // Subcase B: existing tokens -> ACCESS write rejects -> preserves prior tokens in Zustand and rethrows
    resetTestStorage();
    resetSecureTokenCacheForTests();
    await setAuthTokens('old-acc', 'old-ref');

    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Access Keychain locked'));
    await expect(setAuthTokens('bad-acc', 'bad-ref')).rejects.toThrow('Access Keychain locked');

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('old-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('old-ref');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'old-acc',
      refreshToken: 'old-ref',
      isAuthenticated: true,
      isReady: true,
    });

    // Subcase C: empty store -> ACCESS write rejects -> Zustand stays logged-out & isReady=true and rethrows
    resetTestStorage();
    resetSecureTokenCacheForTests();
    useAuthStore.setState({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: false,
    });

    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Keychain locked'));
    await expect(setAuthTokens('bad-acc-2', 'bad-ref-2')).rejects.toThrow('Keychain locked');

    expect(secureMap.has(SECURE_AUTH_TOKEN_KEY)).toBe(false);
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });
  });

  it('ISSUE-02 (Attack 3B): aborts zombie session resurrection on concurrent logout and isolates User B re-login', async () => {
    const secureMap = getTestSecureStoreMap();

    // Subcase A: concurrent clearAuthTokens() while /auth/refresh is in flight
    await setAuthTokens('expired-acc', 'valid-ref');
    const recordedRequests: RecordedRequest[] = [];

    apiClient.defaults.adapter = async (config) => {
      const authHeader = readAuthHeader(config);
      recordedRequests.push({ url: config.url || '', authHeader });
      throw makeUnauthorizedError(config);
    };

    let reachedRefresh!: () => void;
    const refreshReached = new Promise<void>((resolve) => {
      reachedRefresh = resolve;
    });
    let releaseRefresh!: (value: { data: { data: { accessToken: string; refreshToken: string } } }) => void;

    postSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseRefresh = resolve as typeof releaseRefresh;
          reachedRefresh();
        }),
    );

    const req1 = apiClient.get('/users/me');
    const req2 = apiClient.get('/settings');
    await refreshReached;

    expect(postSpy).toHaveBeenCalledTimes(1);
    await clearAuthTokens();

    releaseRefresh({
      data: {
        data: {
          accessToken: 'zombie-acc',
          refreshToken: 'zombie-ref',
        },
      },
    });

    await expect(req1).rejects.toBeDefined();
    await expect(req2).rejects.toBeDefined();

    expect(secureMap.has(SECURE_AUTH_TOKEN_KEY)).toBe(false);
    expect(secureMap.has(SECURE_REFRESH_TOKEN_KEY)).toBe(false);
    expect(await getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });
    expect(recordedRequests.filter((r) => r.authHeader === 'Bearer zombie-acc')).toHaveLength(0);

    // Subcase B: User A's refresh is suspended, User A logs out & User B logs in and refreshes independently
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    await setAuthTokens('userA-expired', 'userA-ref');

    apiClient.defaults.adapter = async (config) => {
      const authHeader = readAuthHeader(config);
      if (authHeader === 'Bearer userB-fresh') {
        return {
          data: { ok: true, user: 'B' },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      }
      throw makeUnauthorizedError(config);
    };

    let reachedUserARefresh!: () => void;
    const userARefreshReached = new Promise<void>((resolve) => {
      reachedUserARefresh = resolve;
    });
    let releaseUserARefresh!: (value: { data: { data: { accessToken: string; refreshToken: string } } }) => void;

    postSpy
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseUserARefresh = resolve as typeof releaseUserARefresh;
            reachedUserARefresh();
          }),
      )
      .mockResolvedValueOnce({
        data: {
          data: {
            accessToken: 'userB-fresh',
            refreshToken: 'userB-fresh-ref',
          },
        },
      });

    const userAReq = apiClient.get('/a-resource');
    await userARefreshReached;

    await clearAuthTokens();
    await setAuthTokens('userB-expired', 'userB-ref');

    const userBRes = await apiClient.get('/b-resource');
    expect(userBRes.status).toBe(200);
    expect(userBRes.data).toEqual({ ok: true, user: 'B' });

    releaseUserARefresh({
      data: {
        data: {
          accessToken: 'zombieA-acc',
          refreshToken: 'zombieA-ref',
        },
      },
    });
    await expect(userAReq).rejects.toBeDefined();

    expect(postSpy).toHaveBeenCalledTimes(2);
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('userB-fresh');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('userB-fresh-ref');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'userB-fresh',
      refreshToken: 'userB-fresh-ref',
      isAuthenticated: true,
      isReady: true,
    });
  });

  it('ISSUE-02 (Attack 3C): retains valid refreshed access token on REFRESH write failure with 0 deleteItemAsync calls and retries 200 OK', async () => {
    const secureMap = getTestSecureStoreMap();
    await setAuthTokens('expired-acc', 'old-ref');
    vi.clearAllMocks();

    const authHeadersSeen: (string | null)[] = [];
    apiClient.defaults.adapter = async (config) => {
      const authHeader = readAuthHeader(config);
      authHeadersSeen.push(authHeader);
      if (authHeader === 'Bearer fresh-acc') {
        return {
          data: { ok: true },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      }
      throw makeUnauthorizedError(config);
    };

    postSpy.mockResolvedValueOnce({
      data: {
        data: {
          accessToken: 'fresh-acc',
          refreshToken: 'fresh-ref',
        },
      },
    });

    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockRejectedValueOnce(new Error('Refresh Keychain write failed'));

    const res = await apiClient.get('/users/me');

    expect(res.status).toBe(200);
    expect(res.data).toEqual({ ok: true });
    expect(authHeadersSeen).toEqual(['Bearer expired-acc', 'Bearer fresh-acc']);
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('fresh-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('old-ref');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'fresh-acc',
      refreshToken: 'old-ref',
      isAuthenticated: true,
      isReady: true,
    });
  });

  it('performs single clear cycle across concurrent 401s on refresh/ACCESS failures and avoids clearing superseded sessions', async () => {
    const secureMap = getTestSecureStoreMap();

    // Subcase A: 3 concurrent 401s when /auth/refresh rejects HTTP 401 -> exactly 1 clear cycle (2 deletes)
    await setAuthTokens('expired-acc', 'revoked-ref');
    vi.clearAllMocks();

    apiClient.defaults.adapter = async (config) => {
      throw makeUnauthorizedError(config);
    };

    postSpy.mockRejectedValueOnce(new Error('Refresh rejected 401'));

    const resultsA = await Promise.allSettled([
      apiClient.get('/items/1'),
      apiClient.get('/items/2'),
      apiClient.get('/items/3'),
    ]);

    expect(resultsA.every((r) => r.status === 'rejected')).toBe(true);
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledTimes(2);
    expect(secureMap.has(SECURE_AUTH_TOKEN_KEY)).toBe(false);
    expect(secureMap.has(SECURE_REFRESH_TOKEN_KEY)).toBe(false);
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });

    // Subcase B: 2 concurrent 401s when ACCESS Keychain write rejects -> single clear cycle (2 deletes)
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    await setAuthTokens('expired-acc-2', 'valid-ref-2');
    vi.clearAllMocks();

    postSpy.mockResolvedValueOnce({
      data: {
        data: {
          accessToken: 'fresh-acc-2',
          refreshToken: 'fresh-ref-2',
        },
      },
    });
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Keychain locked'));

    const resultsB = await Promise.allSettled([
      apiClient.get('/items/4'),
      apiClient.get('/items/5'),
    ]);

    expect(resultsB.every((r) => r.status === 'rejected')).toBe(true);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledTimes(2);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);

    // Subcase C: logout + User B login happens while User A's /auth/refresh rejects -> User B preserved
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    await setAuthTokens('userA-acc', 'userA-ref');
    vi.clearAllMocks();

    let reachedRefreshC!: () => void;
    const refreshReachedC = new Promise<void>((resolve) => {
      reachedRefreshC = resolve;
    });
    let rejectRefreshC!: (err: Error) => void;

    postSpy.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRefreshC = reject;
          reachedRefreshC();
        }),
    );

    const userAReqC = apiClient.get('/items/6');
    await refreshReachedC;

    await useAuthStore.getState().logout();
    await setAuthTokens('userB-acc', 'userB-ref');
    vi.clearAllMocks();

    rejectRefreshC(new Error('Stale userA refresh failed'));
    await expect(userAReqC).rejects.toThrow('Stale userA refresh failed');

    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('userB-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('userB-ref');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'userB-acc',
      refreshToken: 'userB-ref',
      isAuthenticated: true,
      isReady: true,
    });
  });
});
