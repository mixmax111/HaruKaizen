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
  clearStoredAuthTokens,
  resetSecureTokenCacheForTests,
  setStoredAuthTokens,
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

  it('ISSUE-02 (Attack 3C concurrent): coalesces a second 401 arriving mid-REFRESH write and retries both 200 OK', async () => {
    const secureMap = getTestSecureStoreMap();
    await setAuthTokens('expired-acc', 'old-ref');
    vi.clearAllMocks();

    const authHeadersSeen: (string | null)[] = [];
    apiClient.defaults.adapter = async (config) => {
      const authHeader = readAuthHeader(config);
      authHeadersSeen.push(authHeader);
      if (authHeader === 'Bearer fresh-acc') {
        return {
          data: { ok: true, url: config.url },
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

    let reachedRefreshWrite!: () => void;
    const refreshWriteReached = new Promise<void>((resolve) => {
      reachedRefreshWrite = resolve;
    });
    let releaseRefreshWrite!: () => void;

    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            releaseRefreshWrite = () => reject(new Error('Refresh Keychain write failed'));
            reachedRefreshWrite();
          }),
      );

    const req1 = apiClient.get('/first');
    await refreshWriteReached;

    const req2 = apiClient.get('/second');
    releaseRefreshWrite();

    const [res1, res2] = await Promise.all([req1, req2]);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(authHeadersSeen.filter((h) => h === 'Bearer fresh-acc')).toHaveLength(2);
    expect(useAuthStore.getState()).toMatchObject({
      token: 'fresh-acc',
      refreshToken: 'old-ref',
      isAuthenticated: true,
      isReady: true,
    });
  });

  it('ISSUE-01 (Attacks 4A & 4D): aborts 401 refresh without deadlock or resurrection when arriving mid-clearAuthTokens()', async () => {
    const secureMap = getTestSecureStoreMap();

    // Subcase A (Attack 4A): clearAuthTokens() suspended on 2nd deleteItemAsync (REFRESH)
    // A1: mid-clear 401 awaited BEFORE releasing deleteItemAsync (proves deadlock-freedom)
    await setAuthTokens('expired-acc', 'valid-ref');
    vi.clearAllMocks();

    apiClient.defaults.adapter = async (config) => {
      throw makeUnauthorizedError(config);
    };
    postSpy.mockResolvedValue({
      data: { data: { accessToken: 'zombie-acc', refreshToken: 'zombie-ref' } },
    });

    let reachedRefreshDelete!: () => void;
    const refreshDeleteReached = new Promise<void>((resolve) => {
      reachedRefreshDelete = resolve;
    });
    let releaseRefreshDelete!: () => void;

    vi.mocked(SecureStore.deleteItemAsync)
      .mockImplementationOnce(async (key: string) => {
        secureMap.delete(key);
      })
      .mockImplementationOnce(
        (key: string) =>
          new Promise<void>((resolve) => {
            releaseRefreshDelete = () => {
              secureMap.delete(key);
              resolve();
            };
            reachedRefreshDelete();
          }),
      );

    const logoutPromise = clearAuthTokens();
    await refreshDeleteReached;

    await expect(apiClient.get('/background-poll')).rejects.toBeDefined();
    expect(postSpy).not.toHaveBeenCalled();

    releaseRefreshDelete();
    await logoutPromise;

    expect(SecureStore.deleteItemAsync).toHaveBeenCalledTimes(2);
    expect(secureMap.size).toBe(0);
    expect(await getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });

    // A2: pre-dispatched request hits 401 while clearAuthTokens() is suspended on REFRESH delete
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    await setAuthTokens('expired-acc-a2', 'valid-ref-a2');
    vi.clearAllMocks();

    let reachedPreReq!: () => void;
    const preReqReached = new Promise<void>((resolve) => {
      reachedPreReq = resolve;
    });
    let releasePreReqUnauthorized!: () => void;

    apiClient.defaults.adapter = async (config) => {
      await new Promise<void>((resolve) => {
        releasePreReqUnauthorized = resolve;
        reachedPreReq();
      });
      throw makeUnauthorizedError(config);
    };
    postSpy.mockResolvedValue({
      data: { data: { accessToken: 'zombie-pre-acc', refreshToken: 'zombie-pre-ref' } },
    });

    let reachedRefreshDelete2!: () => void;
    const refreshDeleteReached2 = new Promise<void>((resolve) => {
      reachedRefreshDelete2 = resolve;
    });
    let releaseRefreshDelete2!: () => void;

    vi.mocked(SecureStore.deleteItemAsync)
      .mockImplementationOnce(async (key: string) => {
        secureMap.delete(key);
      })
      .mockImplementationOnce(
        (key: string) =>
          new Promise<void>((resolve) => {
            releaseRefreshDelete2 = () => {
              secureMap.delete(key);
              resolve();
            };
            reachedRefreshDelete2();
          }),
      );

    const preReq = apiClient.get('/pre-dispatched');
    await preReqReached;

    const logoutPromise2 = clearAuthTokens();
    await refreshDeleteReached2;

    releasePreReqUnauthorized();
    await expect(preReq).rejects.toBeDefined();

    releaseRefreshDelete2();
    await logoutPromise2;

    expect(postSpy).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledTimes(2);
    expect(secureMap.size).toBe(0);
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });

    // Subcase B (Attack 4D): clearAuthTokens() suspended on 1st deleteItemAsync (ACCESS) with instant refresh mock
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    await setAuthTokens('expired-acc-4d', 'valid-ref-4d');
    vi.clearAllMocks();

    apiClient.defaults.adapter = async (config) => {
      throw makeUnauthorizedError(config);
    };
    postSpy.mockResolvedValue({
      data: { data: { accessToken: 'zombie-fast-acc', refreshToken: 'zombie-fast-ref' } },
    });

    let reachedAccessDelete!: () => void;
    const accessDeleteReached = new Promise<void>((resolve) => {
      reachedAccessDelete = resolve;
    });
    let releaseAccessDelete!: () => void;

    vi.mocked(SecureStore.deleteItemAsync)
      .mockImplementationOnce(
        (key: string) =>
          new Promise<void>((resolve) => {
            releaseAccessDelete = () => {
              secureMap.delete(key);
              resolve();
            };
            reachedAccessDelete();
          }),
      )
      .mockImplementationOnce(async (key: string) => {
        secureMap.delete(key);
      });

    const logoutPromise4d = clearAuthTokens();
    await accessDeleteReached;

    await expect(apiClient.get('/fast-race')).rejects.toBeDefined();
    expect(postSpy).not.toHaveBeenCalled();

    releaseAccessDelete();
    await logoutPromise4d;

    expect(SecureStore.deleteItemAsync).toHaveBeenCalledTimes(2);
    expect(secureMap.size).toBe(0);
    expect(await getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });
  });

  it('ISSUE-01 (Attack 4F): prevents failed refresh clear double-bounce when second 401 arrives during deleteItemAsync', async () => {
    const secureMap = getTestSecureStoreMap();
    await setAuthTokens('expired-acc', 'valid-ref');
    vi.clearAllMocks();

    apiClient.defaults.adapter = async (config) => {
      throw makeUnauthorizedError(config);
    };

    postSpy
      .mockRejectedValueOnce(new Error('503 Service Unavailable'))
      .mockResolvedValueOnce({
        data: { data: { accessToken: 'zombie-req2-acc', refreshToken: 'zombie-req2-ref' } },
      });

    let reachedFirstDelete!: () => void;
    const firstDeleteReached = new Promise<void>((resolve) => {
      reachedFirstDelete = resolve;
    });
    let releaseFirstDelete!: () => void;

    vi.mocked(SecureStore.deleteItemAsync)
      .mockImplementationOnce(
        (key: string) =>
          new Promise<void>((resolve) => {
            releaseFirstDelete = () => {
              secureMap.delete(key);
              resolve();
            };
            reachedFirstDelete();
          }),
      )
      .mockImplementationOnce(async (key: string) => {
        secureMap.delete(key);
      });

    const req1 = apiClient.get('/items/1');
    await firstDeleteReached;

    const req2 = apiClient.get('/items/2');
    await expect(req2).rejects.toBeDefined();

    releaseFirstDelete();
    const [res1] = await Promise.allSettled([req1]);
    expect(res1.status).toBe('rejected');

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledTimes(2);
    expect(secureMap.size).toBe(0);
    expect(await getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });
  });

  it('ISSUE-02 (Attacks 4B-Success, 4B-Reject, 4B-ACCESS & Late Post-Transition 401): isolates User B from User A 401s across writes and completions', async () => {
    const secureMap = getTestSecureStoreMap();

    // Subcase A (4B-Success): REFRESH write suspended; pre-dispatched & mid-transition User A 401s
    await setAuthTokens('userA-acc', 'userA-ref');
    vi.clearAllMocks();

    let reachedPreReqA!: () => void;
    const preReqAReached = new Promise<void>((resolve) => {
      reachedPreReqA = resolve;
    });
    let releasePreReqA!: () => void;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/pre-userA') {
        await new Promise<void>((resolve) => {
          releasePreReqA = resolve;
          reachedPreReqA();
        });
      }
      throw makeUnauthorizedError(config);
    };
    postSpy.mockResolvedValue({
      data: { data: { accessToken: 'userA-zombie-acc', refreshToken: 'userA-zombie-ref' } },
    });

    const reqPreA = apiClient.get('/pre-userA');
    await preReqAReached;

    let reachedRefreshWriteB!: () => void;
    const refreshWriteBReached = new Promise<void>((resolve) => {
      reachedRefreshWriteB = resolve;
    });
    let releaseRefreshWriteB!: () => void;

    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockImplementationOnce(
        (key: string, value: string) =>
          new Promise<void>((resolve) => {
            releaseRefreshWriteB = () => {
              secureMap.set(key, value);
              resolve();
            };
            reachedRefreshWriteB();
          }),
      );

    const loginB = setAuthTokens('userB-acc', 'userB-ref');
    await refreshWriteBReached;

    releasePreReqA();
    const reqMid = apiClient.get('/mid-transition');
    await expect(reqPreA).rejects.toBeDefined();
    await expect(reqMid).rejects.toBeDefined();

    releaseRefreshWriteB();
    await loginB;

    expect(postSpy).not.toHaveBeenCalled();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('userB-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('userB-ref');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'userB-acc',
      refreshToken: 'userB-ref',
      isAuthenticated: true,
      isReady: true,
    });

    // Subcase B (4B-Reject): REFRESH write suspended & /auth/refresh mock rejects -> 0 deletes, User B intact
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    await setAuthTokens('userA-acc', 'userA-ref');
    vi.clearAllMocks();

    let reachedPreReqB!: () => void;
    const preReqBReached = new Promise<void>((resolve) => {
      reachedPreReqB = resolve;
    });
    let releasePreReqB!: () => void;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/pre-userA-reject') {
        await new Promise<void>((resolve) => {
          releasePreReqB = resolve;
          reachedPreReqB();
        });
      }
      throw makeUnauthorizedError(config);
    };
    postSpy.mockRejectedValue(new Error('Refresh rejected 401'));

    const reqPreB = apiClient.get('/pre-userA-reject');
    await preReqBReached;

    let reachedRefreshWriteB2!: () => void;
    const refreshWriteB2Reached = new Promise<void>((resolve) => {
      reachedRefreshWriteB2 = resolve;
    });
    let releaseRefreshWriteB2!: () => void;

    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockImplementationOnce(
        (key: string, value: string) =>
          new Promise<void>((resolve) => {
            releaseRefreshWriteB2 = () => {
              secureMap.set(key, value);
              resolve();
            };
            reachedRefreshWriteB2();
          }),
      );

    const loginB2 = setAuthTokens('userB-acc', 'userB-ref');
    await refreshWriteB2Reached;

    releasePreReqB();
    await expect(reqPreB).rejects.toBeDefined();

    releaseRefreshWriteB2();
    await loginB2;

    expect(postSpy).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('userB-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('userB-ref');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'userB-acc',
      refreshToken: 'userB-ref',
      isAuthenticated: true,
      isReady: true,
    });

    // Subcase C (4B-ACCESS): useAuthStore.getState().setTokens suspended on ACCESS write
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    await setAuthTokens('userA-acc', 'userA-ref');
    vi.clearAllMocks();

    apiClient.defaults.adapter = async (config) => {
      throw makeUnauthorizedError(config);
    };
    postSpy.mockRejectedValue(new Error('Should not run refresh'));

    let reachedAccessWriteB3!: () => void;
    const accessWriteB3Reached = new Promise<void>((resolve) => {
      reachedAccessWriteB3 = resolve;
    });
    let releaseAccessWriteB3!: () => void;

    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(
        (key: string, value: string) =>
          new Promise<void>((resolve) => {
            releaseAccessWriteB3 = () => {
              secureMap.set(key, value);
              resolve();
            };
            reachedAccessWriteB3();
          }),
      )
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      });

    const loginB3 = useAuthStore.getState().setTokens('userB-acc-2', 'userB-ref-2');
    await accessWriteB3Reached;

    await expect(apiClient.get('/mid-access-write')).rejects.toBeDefined();

    releaseAccessWriteB3();
    await loginB3;

    expect(postSpy).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('userB-acc-2');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('userB-ref-2');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'userB-acc-2',
      refreshToken: 'userB-ref-2',
      isAuthenticated: true,
      isReady: true,
    });

    // Subcase D: Late Post-Transition 401 (User A request dispatched at sessionEpoch=1 gets 401 AFTER User B or logout settles)
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    await setAuthTokens('userA-acc', 'userA-ref');
    vi.clearAllMocks();

    let reachedLateReq!: () => void;
    const lateReqReached = new Promise<void>((resolve) => {
      reachedLateReq = resolve;
    });
    let releaseLateReq!: () => void;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/late-userA') {
        await new Promise<void>((resolve) => {
          releaseLateReq = resolve;
          reachedLateReq();
        });
      }
      throw makeUnauthorizedError(config);
    };
    postSpy.mockResolvedValue({
      data: { data: { accessToken: 'hijack-acc', refreshToken: 'hijack-ref' } },
    });

    const lateReqA = apiClient.get('/late-userA');
    await lateReqReached;

    await setAuthTokens('userB-acc-final', 'userB-ref-final');
    releaseLateReq();
    await expect(lateReqA).rejects.toBeDefined();

    expect(postSpy).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('userB-acc-final');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('userB-ref-final');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'userB-acc-final',
      refreshToken: 'userB-ref-final',
      isAuthenticated: true,
      isReady: true,
    });

    // Late 401 after completed logout
    let reachedLateLogoutReq!: () => void;
    const lateLogoutReqReached = new Promise<void>((resolve) => {
      reachedLateLogoutReq = resolve;
    });
    let releaseLateLogoutReq!: () => void;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/late-after-logout') {
        await new Promise<void>((resolve) => {
          releaseLateLogoutReq = resolve;
          reachedLateLogoutReq();
        });
      }
      throw makeUnauthorizedError(config);
    };

    const lateReqBeforeLogout = apiClient.get('/late-after-logout');
    await lateLogoutReqReached;

    await clearAuthTokens();
    vi.clearAllMocks();

    releaseLateLogoutReq();
    await expect(lateReqBeforeLogout).rejects.toBeDefined();

    expect(postSpy).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(secureMap.size).toBe(0);
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });
  });

  it('guards against direct secureTokenStorage mutations and session transitions spanning getAccessToken()', async () => {
    const secureMap = getTestSecureStoreMap();

    // Subcase A: direct clearStoredAuthTokens() suspended -> 401 rejects with 0 postSpy calls
    await setAuthTokens('acc-1', 'ref-1');
    vi.clearAllMocks();

    apiClient.defaults.adapter = async (config) => {
      throw makeUnauthorizedError(config);
    };
    postSpy.mockResolvedValue({
      data: { data: { accessToken: 'zombie-direct', refreshToken: 'zombie-direct-ref' } },
    });

    let reachedDirectDelete!: () => void;
    const directDeleteReached = new Promise<void>((resolve) => {
      reachedDirectDelete = resolve;
    });
    let releaseDirectDelete!: () => void;

    vi.mocked(SecureStore.deleteItemAsync)
      .mockImplementationOnce(
        (key: string) =>
          new Promise<void>((resolve) => {
            releaseDirectDelete = () => {
              secureMap.delete(key);
              resolve();
            };
            reachedDirectDelete();
          }),
      )
      .mockImplementationOnce(async (key: string) => {
        secureMap.delete(key);
      });

    const directClear = clearStoredAuthTokens();
    await directDeleteReached;

    await expect(apiClient.get('/direct-clear-guard')).rejects.toBeDefined();
    expect(postSpy).not.toHaveBeenCalled();

    releaseDirectDelete();
    await directClear;
    expect(secureMap.size).toBe(0);

    // Subcase B: direct setStoredAuthTokens() called while /auth/refresh is in flight
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    await setAuthTokens('acc-2', 'ref-2');
    vi.clearAllMocks();

    let reachedInflightPost!: () => void;
    const inflightPostReached = new Promise<void>((resolve) => {
      reachedInflightPost = resolve;
    });
    let releaseInflightPost!: (value: {
      data: { data: { accessToken: string; refreshToken: string } };
    }) => void;

    postSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseInflightPost = resolve as typeof releaseInflightPost;
          reachedInflightPost();
        }),
    );

    const reqInflight = apiClient.get('/inflight-direct');
    await inflightPostReached;

    await setStoredAuthTokens('direct-acc', 'direct-ref');
    releaseInflightPost({
      data: { data: { accessToken: 'stale-acc', refreshToken: 'stale-ref' } },
    });

    await expect(reqInflight).rejects.toBeDefined();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('direct-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('direct-ref');

    // Subcase C: session transition occurs while request interceptor awaits getAccessToken()
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    postSpy.mockReset();

    secureMap.set(SECURE_AUTH_TOKEN_KEY, 'cold-userA-acc');
    secureMap.set(SECURE_REFRESH_TOKEN_KEY, 'cold-userA-ref');

    let reachedColdRead!: () => void;
    const coldReadReached = new Promise<void>((resolve) => {
      reachedColdRead = resolve;
    });
    let releaseColdRead!: (val: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseColdRead = resolve;
          reachedColdRead();
        }),
    );

    const headersSeen: (string | null)[] = [];
    apiClient.defaults.adapter = async (config) => {
      headersSeen.push(readAuthHeader(config));
      throw makeUnauthorizedError(config);
    };
    postSpy.mockResolvedValue({
      data: { data: { accessToken: 'bad-refresh', refreshToken: 'bad-refresh-2' } },
    });

    const reqSpanningRead = apiClient.get('/spanning-read');
    await coldReadReached;

    await setAuthTokens('userB-new-acc', 'userB-new-ref');
    releaseColdRead('cold-userA-acc');

    await expect(reqSpanningRead).rejects.toBeDefined();
    expect(headersSeen).toEqual([null]);
    expect(postSpy).not.toHaveBeenCalled();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('userB-new-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('userB-new-ref');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'userB-new-acc',
      refreshToken: 'userB-new-ref',
      isAuthenticated: true,
      isReady: true,
    });
  });
});
