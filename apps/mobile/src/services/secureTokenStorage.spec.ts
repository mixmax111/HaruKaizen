import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getTestAsyncStorageMap, getTestSecureStoreMap, resetTestStorage } from '../../test/setup';
import {
  LEGACY_AUTH_TOKEN_KEY,
  LEGACY_REFRESH_TOKEN_KEY,
  SECURE_AUTH_TOKEN_KEY,
  SECURE_REFRESH_TOKEN_KEY,
  clearStoredAuthTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  getTokenStorageMutationEpoch,
  hasPendingTokenStorageMutation,
  migrateLegacyTokensIfNeeded,
  normalizeAuthToken,
  resetSecureTokenCacheForTests,
  setStoredAuthTokens,
} from './secureTokenStorage';
import { resetApiAuthStateForTests, setAuthTokens } from './api';
import { setAuthTokensInStore, useAuthStore } from '../stores/authStore';
import * as configModule from '../config';

describe('SecureTokenStorage & AuthStore Unified Persistence', () => {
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
  });

  it('uses valid SecureStore keys matching [A-Za-z0-9._-]+ without @ or :', () => {
    expect(SECURE_AUTH_TOKEN_KEY).toBe('harukaizen.auth_token');
    expect(SECURE_REFRESH_TOKEN_KEY).toBe('harukaizen.refresh_token');
    expect(SECURE_AUTH_TOKEN_KEY).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(SECURE_REFRESH_TOKEN_KEY).toMatch(/^[A-Za-z0-9._-]+$/);
  });

  it('performs one-time migration from legacy AsyncStorage keys to SecureStore and removes legacy keys', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-jwt-access');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'legacy-jwt-refresh');

    const authed = await useAuthStore.getState().initializeAuth();

    expect(authed).toBe(true);
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('legacy-jwt-access');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('legacy-jwt-refresh');
    expect(asyncMap.has(LEGACY_AUTH_TOKEN_KEY)).toBe(false);
    expect(asyncMap.has(LEGACY_REFRESH_TOKEN_KEY)).toBe(false);
    expect(AsyncStorage.multiRemove).toHaveBeenCalledWith([
      LEGACY_AUTH_TOKEN_KEY,
      LEGACY_REFRESH_TOKEN_KEY,
    ]);
    expect(useAuthStore.getState().token).toBe('legacy-jwt-access');
    expect(useAuthStore.getState().refreshToken).toBe('legacy-jwt-refresh');
  });

  it('preserves legacy AsyncStorage keys if SecureStore write fails during migration', async () => {
    const asyncMap = getTestAsyncStorageMap();
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-jwt-access');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'legacy-jwt-refresh');

    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Keychain locked'));

    await migrateLegacyTokensIfNeeded();

    expect(asyncMap.get(LEGACY_AUTH_TOKEN_KEY)).toBe('legacy-jwt-access');
    expect(AsyncStorage.multiRemove).not.toHaveBeenCalled();
  });

  it('maintains cache consistency across setStoredAuthTokens, getStored*, and clearStoredAuthTokens', async () => {
    await setStoredAuthTokens('access-1', 'refresh-1');
    expect(await getStoredAccessToken()).toBe('access-1');
    expect(await getStoredRefreshToken()).toBe('refresh-1');

    // Update access token only -> keeps cached/stored refresh token
    await setStoredAuthTokens('access-2');
    expect(await getStoredAccessToken()).toBe('access-2');
    expect(await getStoredRefreshToken()).toBe('refresh-1');

    await clearStoredAuthTokens();
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(SECURE_AUTH_TOKEN_KEY);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(SECURE_REFRESH_TOKEN_KEY);
  });

  it('never overwrites fresh setStoredAuthTokens values when an in-flight legacy migration resumes', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'stale-legacy-access');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'stale-legacy-refresh');

    let reachedGetItem!: () => void;
    const getItemReached = new Promise<void>((resolve) => {
      reachedGetItem = resolve;
    });
    let releaseGetItem!: (value: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGetItem = resolve;
          reachedGetItem();
        }),
    );

    const inflightMigration = migrateLegacyTokensIfNeeded();
    await getItemReached;

    const concurrentLogin = setStoredAuthTokens('fresh-login-access', 'fresh-login-refresh');
    releaseGetItem(null);

    await Promise.all([inflightMigration, concurrentLogin]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('fresh-login-access');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('fresh-login-refresh');
    expect(await getStoredAccessToken()).toBe('fresh-login-access');
    expect(await getStoredRefreshToken()).toBe('fresh-login-refresh');
    expect(asyncMap.has(LEGACY_AUTH_TOKEN_KEY)).toBe(false);
    expect(asyncMap.has(LEGACY_REFRESH_TOKEN_KEY)).toBe(false);
  });

  it('awaits in-flight migration SecureStore writes and guarantees concurrent clearStoredAuthTokens wins', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'stale-legacy-access');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'stale-legacy-refresh');

    let reachedSetItem!: () => void;
    const setItemReached = new Promise<void>((resolve) => {
      reachedSetItem = resolve;
    });
    let releaseSetItem!: () => void;

    vi.mocked(SecureStore.setItemAsync).mockImplementationOnce(
      (key: string, value: string) =>
        new Promise<void>((resolve) => {
          releaseSetItem = () => {
            secureMap.set(key, value);
            resolve();
          };
          reachedSetItem();
        }),
    );

    const inflightMigration = migrateLegacyTokensIfNeeded();
    await setItemReached;

    const concurrentLogout = clearStoredAuthTokens();
    releaseSetItem();

    await Promise.all([inflightMigration, concurrentLogout]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBeUndefined();
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBeUndefined();
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();
    expect(asyncMap.has(LEGACY_AUTH_TOKEN_KEY)).toBe(false);
    expect(asyncMap.has(LEGACY_REFRESH_TOKEN_KEY)).toBe(false);
  });

  it('preserves refresh token when suspended migration races with setStoredAuthTokens(login, refresh) followed by access-only update', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-acc');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'legacy-ref');

    let reachedGetItem!: () => void;
    const getItemReached = new Promise<void>((resolve) => {
      reachedGetItem = resolve;
    });
    let releaseGetItem!: (value: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGetItem = resolve;
          reachedGetItem();
        }),
    );

    const inflightMigration = migrateLegacyTokensIfNeeded();
    await getItemReached;

    const call1 = setStoredAuthTokens('login-access', 'login-refresh');
    const call2 = setStoredAuthTokens('refreshed-access');

    releaseGetItem(null);
    await Promise.all([inflightMigration, call1, call2]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('refreshed-access');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('login-refresh');
    expect(asyncMap.has(LEGACY_AUTH_TOKEN_KEY)).toBe(false);
    expect(asyncMap.has(LEGACY_REFRESH_TOKEN_KEY)).toBe(false);

    // Cold restart simulation
    resetSecureTokenCacheForTests();
    expect(await getStoredAccessToken()).toBe('refreshed-access');
    expect(await getStoredRefreshToken()).toBe('login-refresh');
  });

  it('persists queued refresh token when suspended setStoredAuthTokens(acc0, ref0) chains into (acc1, ref1) and access-only (acc2)', async () => {
    const secureMap = getTestSecureStoreMap();

    let reachedFirstSet!: () => void;
    const firstSetReached = new Promise<void>((resolve) => {
      reachedFirstSet = resolve;
    });
    let releaseFirstSet!: () => void;

    vi.mocked(SecureStore.setItemAsync).mockImplementationOnce(
      (key: string, value: string) =>
        new Promise<void>((resolve) => {
          releaseFirstSet = () => {
            secureMap.set(key, value);
            resolve();
          };
          reachedFirstSet();
        }),
    );

    const call0 = setStoredAuthTokens('acc-0', 'ref-0');
    await firstSetReached;

    const call1 = setStoredAuthTokens('acc-1', 'ref-1');
    const call2 = setStoredAuthTokens('acc-2');

    releaseFirstSet();
    await Promise.all([call0, call1, call2]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('acc-2');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('ref-1');

    // Cold restart simulation
    resetSecureTokenCacheForTests();
    expect(await getStoredAccessToken()).toBe('acc-2');
    expect(await getStoredRefreshToken()).toBe('ref-1');
  });

  it('deletes refresh token from SecureStore when suspended setStoredAuthTokens(acc0, ref0) chains into (acc1, null) and access-only (acc2)', async () => {
    const secureMap = getTestSecureStoreMap();

    let reachedFirstSet!: () => void;
    const firstSetReached = new Promise<void>((resolve) => {
      reachedFirstSet = resolve;
    });
    let releaseFirstSet!: () => void;

    vi.mocked(SecureStore.setItemAsync).mockImplementationOnce(
      (key: string, value: string) =>
        new Promise<void>((resolve) => {
          releaseFirstSet = () => {
            secureMap.set(key, value);
            resolve();
          };
          reachedFirstSet();
        }),
    );

    const call0 = setStoredAuthTokens('acc-0', 'ref-0');
    await firstSetReached;

    const call1 = setStoredAuthTokens('acc-1', null);
    const call2 = setStoredAuthTokens('acc-2');

    releaseFirstSet();
    await Promise.all([call0, call1, call2]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('acc-2');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBeUndefined();

    // Cold restart simulation
    resetSecureTokenCacheForTests();
    expect(await getStoredAccessToken()).toBe('acc-2');
    expect(await getStoredRefreshToken()).toBeNull();
  });

  it('still migrates legacy refresh token when suspended migration races with access-only setStoredAuthTokens', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-acc');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'legacy-ref');

    let reachedGetItem!: () => void;
    const getItemReached = new Promise<void>((resolve) => {
      reachedGetItem = resolve;
    });
    let releaseGetItem!: (value: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGetItem = resolve;
          reachedGetItem();
        }),
    );

    const inflightMigration = migrateLegacyTokensIfNeeded();
    await getItemReached;

    const accessOnlyWrite = setStoredAuthTokens('fresh-access-only');

    releaseGetItem(null);
    await Promise.all([inflightMigration, accessOnlyWrite]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('fresh-access-only');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('legacy-ref');
    expect(asyncMap.has(LEGACY_AUTH_TOKEN_KEY)).toBe(false);
    expect(asyncMap.has(LEGACY_REFRESH_TOKEN_KEY)).toBe(false);

    resetSecureTokenCacheForTests();
    expect(await getStoredAccessToken()).toBe('fresh-access-only');
    expect(await getStoredRefreshToken()).toBe('legacy-ref');
  });

  it('does not poison RAM cache or AuthStore when SecureStore.setItemAsync rejects on empty storage', async () => {
    const secureMap = getTestSecureStoreMap();

    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Keychain locked'));

    await useAuthStore.getState().setTokens('ghost-acc', 'ghost-ref');

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBeUndefined();
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBeUndefined();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().refreshToken).toBeNull();

    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();

    const authed = await useAuthStore.getState().initializeAuth();
    expect(authed).toBe(false);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().refreshToken).toBeNull();
  });

  it('preserves persisted tokens and invalidates cache when SecureStore.setItemAsync rejects over existing values', async () => {
    const secureMap = getTestSecureStoreMap();

    await setStoredAuthTokens('persisted-acc', 'persisted-ref');
    expect(await getStoredAccessToken()).toBe('persisted-acc');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');

    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Keychain locked'));

    await expect(setStoredAuthTokens('unpersisted-acc', 'unpersisted-ref')).rejects.toThrow(
      'Keychain locked',
    );

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('persisted-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('persisted-ref');
    expect(await getStoredAccessToken()).toBe('persisted-acc');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');

    const authed = await useAuthStore.getState().initializeAuth();
    expect(authed).toBe(true);
    expect(useAuthStore.getState().token).toBe('persisted-acc');
    expect(useAuthStore.getState().refreshToken).toBe('persisted-ref');

    vi.mocked(SecureStore.deleteItemAsync).mockRejectedValueOnce(
      new Error('Keychain delete locked'),
    );
    await expect(setStoredAuthTokens(null, null)).rejects.toThrow('Keychain delete locked');
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('persisted-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('persisted-ref');
    expect(await getStoredAccessToken()).toBe('persisted-acc');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');
  });

  it('handles partial write/delete failure (access succeeds, refresh fails) without poisoning refresh cache', async () => {
    const secureMap = getTestSecureStoreMap();

    // Case A: empty store -> access succeeds, refresh write rejects
    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockRejectedValueOnce(new Error('Refresh write failed'));

    await expect(setStoredAuthTokens('new-acc', 'unpersisted-ref')).rejects.toThrow(
      'Refresh write failed',
    );
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('new-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBeUndefined();
    expect(await getStoredAccessToken()).toBe('new-acc');
    expect(await getStoredRefreshToken()).toBeNull();

    // Case B: existing persisted refresh -> access succeeds, refresh write rejects
    await setStoredAuthTokens('persisted-acc', 'persisted-ref');
    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockRejectedValueOnce(new Error('Refresh write failed over existing'));

    await expect(setStoredAuthTokens('rotated-acc', 'unpersisted-ref-2')).rejects.toThrow(
      'Refresh write failed over existing',
    );
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('rotated-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('persisted-ref');
    expect(await getStoredAccessToken()).toBe('rotated-acc');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');

    // Case C: existing persisted refresh -> access succeeds, refresh delete (null) rejects
    vi.mocked(SecureStore.deleteItemAsync).mockRejectedValueOnce(new Error('Refresh delete failed'));

    await expect(setStoredAuthTokens('rotated-acc-2', null)).rejects.toThrow(
      'Refresh delete failed',
    );
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('rotated-acc-2');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('persisted-ref');
    expect(await getStoredAccessToken()).toBe('rotated-acc-2');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');
  });

  it('keeps concurrent getStoredAccessToken/getStoredRefreshToken consistent with suspended setStoredAuthTokens commit and failure', async () => {
    const secureMap = getTestSecureStoreMap();

    // Subcase 1: setStoredAuthTokens commits while concurrent getStoredAccessToken is suspended in getItemAsync
    let reachedSet!: () => void;
    const setReached = new Promise<void>((resolve) => {
      reachedSet = resolve;
    });
    let releaseSet!: () => void;

    vi.mocked(SecureStore.setItemAsync).mockImplementationOnce(
      (key: string, value: string) =>
        new Promise<void>((resolve) => {
          releaseSet = () => {
            secureMap.set(key, value);
            resolve();
          };
          reachedSet();
        }),
    );

    let reachedGet!: () => void;
    const getReached = new Promise<void>((resolve) => {
      reachedGet = resolve;
    });
    let releaseGet!: (val: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGet = resolve;
          reachedGet();
        }),
    );

    const writePromise = setStoredAuthTokens('acc-live', 'ref-live');
    await setReached;

    const readPromise = getStoredAccessToken();
    await getReached;

    releaseSet();
    await writePromise;

    // Stale null snapshot arrives after commit; must not clobber 'acc-live'
    releaseGet(null);
    expect(await readPromise).toBe('acc-live');
    expect(await getStoredAccessToken()).toBe('acc-live');

    // Subcase 2: cold read suspended while concurrent setStoredAuthTokens starts and rejects
    resetSecureTokenCacheForTests();
    let reachedGet2!: () => void;
    const getReached2 = new Promise<void>((resolve) => {
      reachedGet2 = resolve;
    });
    let releaseGet2!: (val: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGet2 = resolve;
          reachedGet2();
        }),
    );
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Keychain locked'));

    const readPromise2 = getStoredAccessToken();
    await getReached2;

    const failingWrite = setStoredAuthTokens('ghost-acc-2', 'ghost-ref-2');
    await expect(failingWrite).rejects.toThrow('Keychain locked');

    releaseGet2('acc-live');
    expect(await readPromise2).toBe('acc-live');
    expect(await getStoredAccessToken()).toBe('acc-live');

    // Subcase 3: setStoredAuthTokens commits refresh while concurrent getStoredRefreshToken is suspended in getItemAsync
    resetSecureTokenCacheForTests();
    let reachedSetRefresh!: () => void;
    const setRefreshReached = new Promise<void>((resolve) => {
      reachedSetRefresh = resolve;
    });
    let releaseSetRefresh!: () => void;

    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockImplementationOnce(
        (key: string, value: string) =>
          new Promise<void>((resolve) => {
            releaseSetRefresh = () => {
              secureMap.set(key, value);
              resolve();
            };
            reachedSetRefresh();
          }),
      );

    let reachedGetRefresh!: () => void;
    const getRefreshReached = new Promise<void>((resolve) => {
      reachedGetRefresh = resolve;
    });
    let releaseGetRefresh!: (val: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGetRefresh = resolve;
          reachedGetRefresh();
        }),
    );

    const writePromise3 = setStoredAuthTokens('acc-live-2', 'ref-live-2');
    await setRefreshReached;

    const readRefreshPromise = getStoredRefreshToken();
    await getRefreshReached;

    releaseSetRefresh();
    await writePromise3;

    releaseGetRefresh('stale-ref');
    expect(await readRefreshPromise).toBe('ref-live-2');
    expect(await getStoredRefreshToken()).toBe('ref-live-2');
  });

  it('Probe C: avoids RAM access/refresh split-brain when clearStoredAuthTokens queues behind suspended migration or write and concurrent setStoredAuthTokens fails on access', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();

    // Variant 1: suspended migrateLegacyTokensIfNeeded -> clearStoredAuthTokens -> failing setStoredAuthTokens
    secureMap.set(SECURE_AUTH_TOKEN_KEY, 'persisted-acc');
    secureMap.set(SECURE_REFRESH_TOKEN_KEY, 'persisted-ref');
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-acc');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'legacy-ref');

    let reachedGetItem!: () => void;
    const getItemReached = new Promise<void>((resolve) => {
      reachedGetItem = resolve;
    });
    let releaseGetItem!: (value: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGetItem = resolve;
          reachedGetItem();
        }),
    );
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Keychain locked'));

    const inflightMigration = migrateLegacyTokensIfNeeded();
    await getItemReached;

    const clearPromise = clearStoredAuthTokens();
    const failWrite = setStoredAuthTokens('new-acc', 'new-ref');

    releaseGetItem('persisted-acc');
    await Promise.all([
      inflightMigration,
      clearPromise,
      expect(failWrite).rejects.toThrow('Keychain locked'),
    ]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('persisted-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('persisted-ref');
    expect(await getStoredAccessToken()).toBe('persisted-acc');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');

    // Variant 2: suspended setStoredAuthTokens('acc-0', 'ref-0') on REFRESH -> clear -> failing write
    resetTestStorage();
    resetSecureTokenCacheForTests();
    let reachedRefreshSet!: () => void;
    const refreshSetReached = new Promise<void>((resolve) => {
      reachedRefreshSet = resolve;
    });
    let releaseRefreshSet!: () => void;

    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockImplementationOnce(
        (key: string, value: string) =>
          new Promise<void>((resolve) => {
            releaseRefreshSet = () => {
              secureMap.set(key, value);
              resolve();
            };
            reachedRefreshSet();
          }),
      )
      .mockRejectedValueOnce(new Error('Keychain locked on second write'));

    const write0 = setStoredAuthTokens('acc-0', 'ref-0');
    await refreshSetReached;

    const queuedClear = clearStoredAuthTokens();
    const queuedFailWrite = setStoredAuthTokens('new-acc-2', 'new-ref-2');

    releaseRefreshSet();
    await Promise.all([
      write0,
      queuedClear,
      expect(queuedFailWrite).rejects.toThrow('Keychain locked on second write'),
    ]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('acc-0');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('ref-0');
    expect(await getStoredAccessToken()).toBe('acc-0');
    expect(await getStoredRefreshToken()).toBe('ref-0');

    // Variant 3: warm RAM cache ('acc-warm', 'ref-warm') + suspended access-only update -> clear -> failing write
    resetTestStorage();
    resetSecureTokenCacheForTests();
    await setStoredAuthTokens('acc-warm', 'ref-warm');

    let reachedAccessSet!: () => void;
    const accessSetReached = new Promise<void>((resolve) => {
      reachedAccessSet = resolve;
    });
    let releaseAccessSet!: () => void;

    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(
        (key: string, value: string) =>
          new Promise<void>((resolve) => {
            releaseAccessSet = () => {
              secureMap.set(key, value);
              resolve();
            };
            reachedAccessSet();
          }),
      )
      .mockRejectedValueOnce(new Error('Keychain locked on third write'));

    const write1 = setStoredAuthTokens('acc-1');
    await accessSetReached;

    const queuedClear3 = clearStoredAuthTokens();
    const queuedFailWrite3 = setStoredAuthTokens('new-acc-3', 'new-ref-3');

    releaseAccessSet();
    await Promise.all([
      write1,
      queuedClear3,
      expect(queuedFailWrite3).rejects.toThrow('Keychain locked on third write'),
    ]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('acc-1');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('ref-warm');
    expect(await getStoredAccessToken()).toBe('acc-1');
    expect(await getStoredRefreshToken()).toBe('ref-warm');
  });

  it('rejects standalone clearStoredAuthTokens on SecureStore delete failure without poisoning RAM cache or removing un-deleted legacy keys', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();

    // Subcase A: ACCESS delete fails -> rejects, preserves both tokens & legacy keys, invalidates cache cleanly
    secureMap.set(SECURE_AUTH_TOKEN_KEY, 'persisted-acc');
    secureMap.set(SECURE_REFRESH_TOKEN_KEY, 'persisted-ref');
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-acc');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'legacy-ref');

    vi.mocked(SecureStore.deleteItemAsync).mockRejectedValueOnce(new Error('Access delete locked'));

    await expect(clearStoredAuthTokens()).rejects.toThrow('Access delete locked');
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledTimes(1);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(SECURE_AUTH_TOKEN_KEY);
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('persisted-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('persisted-ref');
    expect(asyncMap.get(LEGACY_AUTH_TOKEN_KEY)).toBe('legacy-acc');
    expect(asyncMap.get(LEGACY_REFRESH_TOKEN_KEY)).toBe('legacy-ref');
    expect(await getStoredAccessToken()).toBe('persisted-acc');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');

    // Subcase B: ACCESS delete succeeds, REFRESH delete fails -> cleans only LEGACY_AUTH_TOKEN_KEY and keeps persisted refresh
    vi.clearAllMocks();
    resetSecureTokenCacheForTests();
    secureMap.set(SECURE_AUTH_TOKEN_KEY, 'persisted-acc');
    secureMap.set(SECURE_REFRESH_TOKEN_KEY, 'persisted-ref');
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-acc');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'legacy-ref');

    vi.mocked(SecureStore.deleteItemAsync)
      .mockImplementationOnce(async (key: string) => {
        secureMap.delete(key);
      })
      .mockRejectedValueOnce(new Error('Refresh delete locked'));

    await expect(clearStoredAuthTokens()).rejects.toThrow('Refresh delete locked');
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBeUndefined();
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('persisted-ref');
    expect(asyncMap.has(LEGACY_AUTH_TOKEN_KEY)).toBe(false);
    expect(asyncMap.get(LEGACY_REFRESH_TOKEN_KEY)).toBe('legacy-ref');
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBe('persisted-ref');
  });

  it('Probe D: reconciles useAuthStore with persisted SecureStore tokens on setTokens partial failure and logout delete failure', async () => {
    const secureMap = getTestSecureStoreMap();

    // Case 1: setTokens(null, null) partial failure (ACCESS delete succeeds, REFRESH delete fails)
    await useAuthStore.getState().setTokens('persisted-acc', 'persisted-ref');
    vi.mocked(SecureStore.deleteItemAsync)
      .mockImplementationOnce(async (key: string) => {
        secureMap.delete(key);
      })
      .mockRejectedValueOnce(new Error('Refresh delete locked'));

    await useAuthStore.getState().setTokens(null, null);

    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBe('persisted-ref');
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().refreshToken).toBe('persisted-ref');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().isReady).toBe(true);

    // Case 2: logged-out setTokens('new-acc', 'new-ref') partial failure (ACCESS succeeds, REFRESH fails)
    resetTestStorage();
    resetSecureTokenCacheForTests();
    useAuthStore.setState({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });
    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      })
      .mockRejectedValueOnce(new Error('Refresh write locked'));

    await useAuthStore.getState().setTokens('new-acc', 'new-ref');

    expect(await getStoredAccessToken()).toBe('new-acc');
    expect(await getStoredRefreshToken()).toBeNull();
    expect(useAuthStore.getState().token).toBe('new-acc');
    expect(useAuthStore.getState().refreshToken).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().isReady).toBe(true);

    // Case 3: logout() ACCESS delete failure and partial REFRESH delete failure
    resetTestStorage();
    resetSecureTokenCacheForTests();
    await useAuthStore.getState().setTokens('persisted-acc', 'persisted-ref');

    vi.mocked(SecureStore.deleteItemAsync).mockRejectedValueOnce(new Error('Access delete locked'));
    await useAuthStore.getState().logout();

    expect(await getStoredAccessToken()).toBe('persisted-acc');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');
    expect(useAuthStore.getState().token).toBe('persisted-acc');
    expect(useAuthStore.getState().refreshToken).toBe('persisted-ref');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().isReady).toBe(true);

    vi.mocked(SecureStore.deleteItemAsync)
      .mockImplementationOnce(async (key: string) => {
        secureMap.delete(key);
      })
      .mockRejectedValueOnce(new Error('Refresh delete locked'));
    await useAuthStore.getState().logout();

    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBe('persisted-ref');
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().refreshToken).toBe('persisted-ref');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().isReady).toBe(true);
  });

  it('Probe E: superseded setStoredAuthTokens returns real persisted tokens over cold disk cache and preserves AuthStore state on concurrent write failure', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();

    // Direct setStoredAuthTokens verification
    secureMap.set(SECURE_AUTH_TOKEN_KEY, 'persisted-acc');
    secureMap.set(SECURE_REFRESH_TOKEN_KEY, 'persisted-ref');
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-acc');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'legacy-ref');

    let reachedGetItem!: () => void;
    const getItemReached = new Promise<void>((resolve) => {
      reachedGetItem = resolve;
    });
    let releaseGetItem!: (value: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGetItem = resolve;
          reachedGetItem();
        }),
    );
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Keychain locked'));

    const inflightMigration = migrateLegacyTokensIfNeeded();
    await getItemReached;

    const supersededWrite = setStoredAuthTokens('acc-1', 'ref-1');
    const failingWrite = setStoredAuthTokens('acc-2', 'ref-2');

    releaseGetItem('persisted-acc');
    const [supersededResult] = await Promise.all([
      supersededWrite,
      expect(failingWrite).rejects.toThrow('Keychain locked'),
      inflightMigration,
    ]);

    expect(supersededResult).toEqual({
      accessToken: 'persisted-acc',
      refreshToken: 'persisted-ref',
    });
    expect(await getStoredAccessToken()).toBe('persisted-acc');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');

    // useAuthStore.setTokens concurrency Probe E
    resetTestStorage();
    resetSecureTokenCacheForTests();
    useAuthStore.setState({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: false,
    });
    secureMap.set(SECURE_AUTH_TOKEN_KEY, 'persisted-acc');
    secureMap.set(SECURE_REFRESH_TOKEN_KEY, 'persisted-ref');
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-acc');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'legacy-ref');

    let reachedGetItem2!: () => void;
    const getItemReached2 = new Promise<void>((resolve) => {
      reachedGetItem2 = resolve;
    });
    let releaseGetItem2!: (value: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGetItem2 = resolve;
          reachedGetItem2();
        }),
    );
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Keychain locked'));

    const inflightMigration2 = migrateLegacyTokensIfNeeded();
    await getItemReached2;

    const t1 = useAuthStore.getState().setTokens('acc-1', 'ref-1');
    const t2 = useAuthStore.getState().setTokens('acc-2', 'ref-2');

    releaseGetItem2('persisted-acc');
    await Promise.all([inflightMigration2, t1, t2]);

    expect(await getStoredAccessToken()).toBe('persisted-acc');
    expect(await getStoredRefreshToken()).toBe('persisted-ref');
    expect(useAuthStore.getState().token).toBe('persisted-acc');
    expect(useAuthStore.getState().refreshToken).toBe('persisted-ref');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().isReady).toBe(true);
  });

  it('ISSUE-04: normalizes empty and whitespace-only tokens to null across writes, cold reads, and legacy migration', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();

    expect(normalizeAuthToken('')).toBeNull();
    expect(normalizeAuthToken('   \t\n ')).toBeNull();
    expect(normalizeAuthToken('valid-tok')).toBe('valid-tok');

    // Empty strings delete existing keys and cache null (not '') in RAM
    await setStoredAuthTokens('old-acc', 'old-ref');
    const emptyResult = await setStoredAuthTokens('', '');
    expect(emptyResult).toEqual({ accessToken: null, refreshToken: null });
    expect(secureMap.has(SECURE_AUTH_TOKEN_KEY)).toBe(false);
    expect(secureMap.has(SECURE_REFRESH_TOKEN_KEY)).toBe(false);
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();

    resetSecureTokenCacheForTests();
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();

    // Whitespace-only strings also delete keys, cache null, and leave AuthStore unauthenticated
    await setStoredAuthTokens('old-acc-2', 'old-ref-2');
    await useAuthStore.getState().setTokens('   ', '\t\n ');
    expect(secureMap.has(SECURE_AUTH_TOKEN_KEY)).toBe(false);
    expect(secureMap.has(SECURE_REFRESH_TOKEN_KEY)).toBe(false);
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().refreshToken).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().isReady).toBe(true);

    // Cold read normalizes stale empty/whitespace values residing in SecureStore
    resetSecureTokenCacheForTests();
    secureMap.set(SECURE_AUTH_TOKEN_KEY, '');
    secureMap.set(SECURE_REFRESH_TOKEN_KEY, '   ');
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();
    const getItemCallsAfterColdRead = vi.mocked(SecureStore.getItemAsync).mock.calls.length;
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();
    expect(vi.mocked(SecureStore.getItemAsync).mock.calls.length).toBe(getItemCallsAfterColdRead);

    // Legacy migration ignores whitespace-only legacy tokens while removing dead legacy keys,
    // and repairs whitespace residue in SecureStore when valid legacy tokens exist
    resetTestStorage();
    resetSecureTokenCacheForTests();
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, '   ');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, '');
    await migrateLegacyTokensIfNeeded();
    expect(secureMap.has(SECURE_AUTH_TOKEN_KEY)).toBe(false);
    expect(secureMap.has(SECURE_REFRESH_TOKEN_KEY)).toBe(false);
    expect(asyncMap.has(LEGACY_AUTH_TOKEN_KEY)).toBe(false);
    expect(asyncMap.has(LEGACY_REFRESH_TOKEN_KEY)).toBe(false);

    resetTestStorage();
    resetSecureTokenCacheForTests();
    secureMap.set(SECURE_AUTH_TOKEN_KEY, '   ');
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'repaired-legacy-acc');
    await migrateLegacyTokensIfNeeded();
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('repaired-legacy-acc');
    expect(asyncMap.has(LEGACY_AUTH_TOKEN_KEY)).toBe(false);
  });

  it('ISSUE-03 (Attack 1A): useAuthStore.setTokens guards try-branch state commit against concurrent logout emissions', async () => {
    const secureMap = getTestSecureStoreMap();
    const emissions: {
      phase: string;
      token: string | null;
      refreshToken: string | null;
      isAuthenticated: boolean;
    }[] = [];
    let logoutInvoked = false;

    const unsubscribe = useAuthStore.subscribe((state) => {
      emissions.push({
        phase: logoutInvoked ? 'after-logout' : 'before-logout',
        token: state.token,
        refreshToken: state.refreshToken,
        isAuthenticated: state.isAuthenticated,
      });
    });

    let reachedSet!: () => void;
    const setReached = new Promise<void>((resolve) => {
      reachedSet = resolve;
    });
    let releaseSet!: () => void;

    vi.mocked(SecureStore.setItemAsync).mockImplementationOnce(
      (key: string, value: string) =>
        new Promise<void>((resolve) => {
          releaseSet = () => {
            secureMap.set(key, value);
            resolve();
          };
          reachedSet();
        }),
    );

    const pendingSetTokens = useAuthStore.getState().setTokens('acc-1', 'ref-1');
    await setReached;

    logoutInvoked = true;
    const pendingLogout = useAuthStore.getState().logout();
    releaseSet();

    await Promise.all([pendingSetTokens, pendingLogout]);
    unsubscribe();

    const postLogoutAuthedEmissions = emissions.filter(
      (e) => e.phase === 'after-logout' && e.isAuthenticated,
    );
    expect(postLogoutAuthedEmissions).toEqual([]);
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();
  });

  it('ISSUE-01 (Attack 2): api.setAuthTokens racing with useAuthStore.logout converges Zustand and SecureStore via shared epoch', async () => {
    const secureMap = getTestSecureStoreMap();
    await setAuthTokens('old-acc', 'old-ref');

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

    const pendingLogout = useAuthStore.getState().logout();
    await refreshDeleteReached;

    const pendingLogin = setAuthTokens('new-acc', 'new-ref');
    releaseRefreshDelete();

    await Promise.all([pendingLogout, pendingLogin]);

    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('new-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('new-ref');
    expect(await getStoredAccessToken()).toBe('new-acc');
    expect(await getStoredRefreshToken()).toBe('new-ref');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'new-acc',
      refreshToken: 'new-ref',
      isAuthenticated: true,
      isReady: true,
    });
  });

  it('returns settled authentication state when initializeAuth is superseded mid-boot by setAuthTokensInStore', async () => {
    const asyncMap = getTestAsyncStorageMap();
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'legacy-acc');

    let reachedGetItem!: () => void;
    const getItemReached = new Promise<void>((resolve) => {
      reachedGetItem = resolve;
    });
    let releaseGetItem!: (val: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGetItem = resolve;
          reachedGetItem();
        }),
    );

    const initPromise = useAuthStore.getState().initializeAuth();
    await getItemReached;

    const loginPromise = setAuthTokensInStore('fresh-acc', 'fresh-ref');
    releaseGetItem(null);

    const [authed] = await Promise.all([initPromise, loginPromise]);
    expect(authed).toBe(true);
    expect(useAuthStore.getState()).toMatchObject({
      token: 'fresh-acc',
      refreshToken: 'fresh-ref',
      isAuthenticated: true,
      isReady: true,
    });
  });

  it('Attack 4C: coalesces concurrent initializeAuth() calls consistently across success, unauthenticated, and error paths', async () => {
    const asyncMap = getTestAsyncStorageMap();
    const secureMap = getTestSecureStoreMap();

    // Case 1: legacy tokens present -> both concurrent callers resolve true & migrate once
    asyncMap.set(LEGACY_AUTH_TOKEN_KEY, 'leg-init-acc');
    asyncMap.set(LEGACY_REFRESH_TOKEN_KEY, 'leg-init-ref');

    let reachedGetItem!: () => void;
    const getItemReached = new Promise<void>((resolve) => {
      reachedGetItem = resolve;
    });
    let releaseGetItem!: (val: string | null) => void;

    vi.mocked(SecureStore.getItemAsync).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseGetItem = resolve;
          reachedGetItem();
        }),
    );

    const p1 = useAuthStore.getState().initializeAuth();
    const p2 = useAuthStore.getState().initializeAuth();
    await getItemReached;
    releaseGetItem(null);

    const [res1, res2] = await Promise.all([p1, p2]);
    expect(res1).toBe(true);
    expect(res2).toBe(true);
    const getItemKeys = vi.mocked(AsyncStorage.getItem).mock.calls.map(([k]) => k);
    expect(getItemKeys.filter((k) => k === LEGACY_AUTH_TOKEN_KEY || k === LEGACY_REFRESH_TOKEN_KEY)).toHaveLength(2);
    expect(AsyncStorage.getItem).toHaveBeenCalledTimes(3);
    expect(secureMap.get(SECURE_AUTH_TOKEN_KEY)).toBe('leg-init-acc');
    expect(secureMap.get(SECURE_REFRESH_TOKEN_KEY)).toBe('leg-init-ref');
    expect(useAuthStore.getState()).toMatchObject({
      token: 'leg-init-acc',
      refreshToken: 'leg-init-ref',
      isAuthenticated: true,
      isReady: true,
    });

    // Case 2: unauthenticated cold start -> both return false
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    vi.clearAllMocks();
    useAuthStore.setState({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: false,
    });

    const [unauth1, unauth2] = await Promise.all([
      useAuthStore.getState().initializeAuth(),
      useAuthStore.getState().initializeAuth(),
    ]);
    expect(unauth1).toBe(false);
    expect(unauth2).toBe(false);
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });

    // Case 3: error inside initializeAuth() returns false to both concurrent callers and cleans up for retry
    resetTestStorage();
    resetSecureTokenCacheForTests();
    resetApiAuthStateForTests();
    vi.clearAllMocks();
    useAuthStore.setState({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: false,
    });
    secureMap.set(SECURE_AUTH_TOKEN_KEY, 'recovered-acc');
    secureMap.set(SECURE_REFRESH_TOKEN_KEY, 'recovered-ref');

    let reachedInitCfg!: () => void;
    const initCfgReached = new Promise<void>((resolve) => {
      reachedInitCfg = resolve;
    });
    let rejectInitCfg!: (err: Error) => void;

    const initCfgSpy = vi.spyOn(configModule, 'initApiBaseUrl').mockImplementationOnce(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejectInitCfg = reject;
          reachedInitCfg();
        }),
    );

    const errP1 = useAuthStore.getState().initializeAuth();
    const errP2 = useAuthStore.getState().initializeAuth();
    await initCfgReached;
    rejectInitCfg(new Error('Config init failure'));

    const [errRes1, errRes2] = await Promise.all([errP1, errP2]);
    expect(errRes1).toBe(false);
    expect(errRes2).toBe(false);
    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isReady: true,
    });

    initCfgSpy.mockRestore();

    const retryRes = await useAuthStore.getState().initializeAuth();
    expect(retryRes).toBe(true);
    expect(useAuthStore.getState()).toMatchObject({
      token: 'recovered-acc',
      refreshToken: 'recovered-ref',
      isAuthenticated: true,
      isReady: true,
    });
  });

  it('tracks hasPendingTokenStorageMutation() and monotonic getTokenStorageMutationEpoch() across writes, deletes, failures, and resets', async () => {
    const secureMap = getTestSecureStoreMap();

    expect(hasPendingTokenStorageMutation()).toBe(false);
    expect(getTokenStorageMutationEpoch()).toBe(0);

    // Reads & legacy migration do not bump storageMutationEpoch
    await migrateLegacyTokensIfNeeded();
    expect(await getStoredAccessToken()).toBeNull();
    expect(await getStoredRefreshToken()).toBeNull();
    expect(hasPendingTokenStorageMutation()).toBe(false);
    expect(getTokenStorageMutationEpoch()).toBe(0);

    // Suspended setStoredAuthTokens -> pending true, epoch 1, then false on resolve
    let reachedSet!: () => void;
    const setReached = new Promise<void>((resolve) => {
      reachedSet = resolve;
    });
    let releaseSet!: () => void;

    vi.mocked(SecureStore.setItemAsync)
      .mockImplementationOnce(
        (key: string, value: string) =>
          new Promise<void>((resolve) => {
            releaseSet = () => {
              secureMap.set(key, value);
              resolve();
            };
            reachedSet();
          }),
      )
      .mockImplementationOnce(async (key: string, value: string) => {
        secureMap.set(key, value);
      });

    const writePromise = setStoredAuthTokens('acc-vis', 'ref-vis');
    await setReached;
    expect(hasPendingTokenStorageMutation()).toBe(true);
    expect(getTokenStorageMutationEpoch()).toBe(1);

    releaseSet();
    await writePromise;
    expect(hasPendingTokenStorageMutation()).toBe(false);
    expect(getTokenStorageMutationEpoch()).toBe(1);

    // Failing write still clears pending flag in finally and bumps epoch to 2
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('Write failed'));
    await expect(setStoredAuthTokens('bad-acc', 'bad-ref')).rejects.toThrow('Write failed');
    expect(hasPendingTokenStorageMutation()).toBe(false);
    expect(getTokenStorageMutationEpoch()).toBe(2);

    // Suspended clearStoredAuthTokens -> pending true, epoch 3, then false on reject
    let reachedDelete!: () => void;
    const deleteReached = new Promise<void>((resolve) => {
      reachedDelete = resolve;
    });
    let rejectDelete!: (err: Error) => void;

    vi.mocked(SecureStore.deleteItemAsync).mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectDelete = reject;
          reachedDelete();
        }),
    );

    const clearPromise = clearStoredAuthTokens();
    await deleteReached;
    expect(hasPendingTokenStorageMutation()).toBe(true);
    expect(getTokenStorageMutationEpoch()).toBe(3);

    rejectDelete(new Error('Delete failed'));
    await expect(clearPromise).rejects.toThrow('Delete failed');
    expect(hasPendingTokenStorageMutation()).toBe(false);
    expect(getTokenStorageMutationEpoch()).toBe(3);

    // Test reset clears epoch back to 0
    resetSecureTokenCacheForTests();
    expect(hasPendingTokenStorageMutation()).toBe(false);
    expect(getTokenStorageMutationEpoch()).toBe(0);
  });
});
