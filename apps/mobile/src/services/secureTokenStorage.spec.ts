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
  migrateLegacyTokensIfNeeded,
  resetSecureTokenCacheForTests,
  setStoredAuthTokens,
} from './secureTokenStorage';
import { useAuthStore } from '../stores/authStore';

describe('SecureTokenStorage & AuthStore Unified Persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetTestStorage();
    resetSecureTokenCacheForTests();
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
});
