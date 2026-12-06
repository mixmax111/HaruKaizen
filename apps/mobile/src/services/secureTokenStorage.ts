import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

// expo-secure-store keys MUST strictly match [A-Za-z0-9._-]+ (never '@' or ':')
export const SECURE_AUTH_TOKEN_KEY = 'harukaizen.auth_token';
export const SECURE_REFRESH_TOKEN_KEY = 'harukaizen.refresh_token';
export const SECURE_LOCAL_LLM_API_KEY = 'harukaizen.local_llm_api_key';

export const LEGACY_AUTH_TOKEN_KEY = '@harukaizen:auth_token';
export const LEGACY_REFRESH_TOKEN_KEY = '@harukaizen:refresh_token';

let cachedAccessToken: string | null = null;
let cachedRefreshToken: string | null = null;
let hasLoadedAccess = false;
let hasLoadedRefresh = false;
let migrationPromise: Promise<void> | null = null;
let legacyAccessDone = false;
let legacyRefreshDone = false;
let accessMutationEpoch = 0;
let refreshMutationEpoch = 0;
let storageMutationEpoch = 0;
let pendingWritePromise: Promise<void> | null = null;
const writeFailureStageByError = new WeakMap<object, 'access' | 'refresh'>();

export function hasPendingTokenStorageMutation(): boolean {
  return pendingWritePromise !== null;
}

export function getTokenStorageMutationEpoch(): number {
  return storageMutationEpoch;
}

export function normalizeAuthToken(token: string | null | undefined): string | null {
  if (typeof token !== 'string') return null;
  return token.trim() === '' ? null : token;
}

export function getStoredWriteFailureStage(err: unknown): 'access' | 'refresh' | null {
  if (typeof err === 'object' && err !== null) {
    return writeFailureStageByError.get(err) ?? null;
  }
  return null;
}

function recordWriteFailureStage(err: unknown, stage: 'access' | 'refresh'): void {
  if (typeof err === 'object' && err !== null) {
    writeFailureStageByError.set(err, stage);
  }
}

async function removeLegacyKeys(
  keys: readonly string[] = [LEGACY_AUTH_TOKEN_KEY, LEGACY_REFRESH_TOKEN_KEY],
): Promise<void> {
  if (keys.length === 0) return;
  try {
    await AsyncStorage.multiRemove([...keys]);
  } catch (err) {
    console.warn('[SecureTokenStorage] Impossibile rimuovere chiavi legacy AsyncStorage:', err);
  }
}

export async function migrateLegacyTokensIfNeeded(): Promise<void> {
  if (legacyAccessDone && legacyRefreshDone) return;
  if (migrationPromise) return migrationPromise;

  const startAccessEpoch = accessMutationEpoch;
  const startRefreshEpoch = refreshMutationEpoch;

  migrationPromise = (async () => {
    try {
      const [legacyAccess, legacyRefresh] = await Promise.all([
        legacyAccessDone ? Promise.resolve(null) : AsyncStorage.getItem(LEGACY_AUTH_TOKEN_KEY),
        legacyRefreshDone ? Promise.resolve(null) : AsyncStorage.getItem(LEGACY_REFRESH_TOKEN_KEY),
      ]);
      const normalizedLegacyAccess = normalizeAuthToken(legacyAccess);
      const normalizedLegacyRefresh = normalizeAuthToken(legacyRefresh);

      let allMigratedCleanly = true;
      let markAccessDone = false;
      let markRefreshDone = false;
      const keysToRemove: string[] = [];

      if (!legacyAccessDone && accessMutationEpoch === startAccessEpoch) {
        if (!normalizedLegacyAccess) {
          markAccessDone = true;
          if (legacyAccess !== null) {
            keysToRemove.push(LEGACY_AUTH_TOKEN_KEY);
          }
        } else {
          try {
            const existingSecureAccess = normalizeAuthToken(
              await SecureStore.getItemAsync(SECURE_AUTH_TOKEN_KEY),
            );
            if (accessMutationEpoch === startAccessEpoch) {
              if (!existingSecureAccess) {
                await SecureStore.setItemAsync(SECURE_AUTH_TOKEN_KEY, normalizedLegacyAccess);
              }
              if (accessMutationEpoch === startAccessEpoch) {
                markAccessDone = true;
                keysToRemove.push(LEGACY_AUTH_TOKEN_KEY);
              }
            }
          } catch (err) {
            allMigratedCleanly = false;
            console.warn('[SecureTokenStorage] Migrazione access token fallita:', err);
          }
        }
      }

      if (!legacyRefreshDone && refreshMutationEpoch === startRefreshEpoch) {
        if (!normalizedLegacyRefresh) {
          markRefreshDone = true;
          if (legacyRefresh !== null) {
            keysToRemove.push(LEGACY_REFRESH_TOKEN_KEY);
          }
        } else {
          try {
            const existingSecureRefresh = normalizeAuthToken(
              await SecureStore.getItemAsync(SECURE_REFRESH_TOKEN_KEY),
            );
            if (refreshMutationEpoch === startRefreshEpoch) {
              if (!existingSecureRefresh) {
                await SecureStore.setItemAsync(SECURE_REFRESH_TOKEN_KEY, normalizedLegacyRefresh);
              }
              if (refreshMutationEpoch === startRefreshEpoch) {
                markRefreshDone = true;
                keysToRemove.push(LEGACY_REFRESH_TOKEN_KEY);
              }
            }
          } catch (err) {
            allMigratedCleanly = false;
            console.warn('[SecureTokenStorage] Migrazione refresh token fallita:', err);
          }
        }
      }

      if (allMigratedCleanly) {
        if (keysToRemove.length > 0) {
          await removeLegacyKeys(keysToRemove);
        }
        if (markAccessDone && accessMutationEpoch === startAccessEpoch) {
          legacyAccessDone = true;
        }
        if (markRefreshDone && refreshMutationEpoch === startRefreshEpoch) {
          legacyRefreshDone = true;
        }
      }
    } catch (err) {
      console.warn('[SecureTokenStorage] Errore lettura legacy AsyncStorage:', err);
    } finally {
      migrationPromise = null;
    }
  })();

  return migrationPromise;
}

export async function getStoredAccessToken(): Promise<string | null> {
  await migrateLegacyTokensIfNeeded();
  if (hasLoadedAccess) {
    return cachedAccessToken;
  }

  const readEpoch = accessMutationEpoch;
  try {
    const token = normalizeAuthToken(await SecureStore.getItemAsync(SECURE_AUTH_TOKEN_KEY));
    if (!hasLoadedAccess && accessMutationEpoch === readEpoch) {
      cachedAccessToken = token;
      hasLoadedAccess = true;
      return cachedAccessToken;
    }
    return hasLoadedAccess ? cachedAccessToken : token;
  } catch (err) {
    console.warn('[SecureTokenStorage] Errore lettura access token:', err);
    return null;
  }
}

export async function getStoredRefreshToken(): Promise<string | null> {
  await migrateLegacyTokensIfNeeded();
  if (hasLoadedRefresh) {
    return cachedRefreshToken;
  }

  const readEpoch = refreshMutationEpoch;
  try {
    const token = normalizeAuthToken(await SecureStore.getItemAsync(SECURE_REFRESH_TOKEN_KEY));
    if (!hasLoadedRefresh && refreshMutationEpoch === readEpoch) {
      cachedRefreshToken = token;
      hasLoadedRefresh = true;
      return cachedRefreshToken;
    }
    return hasLoadedRefresh ? cachedRefreshToken : token;
  } catch (err) {
    console.warn('[SecureTokenStorage] Errore lettura refresh token:', err);
    return null;
  }
}

export async function setStoredAuthTokens(
  accessToken: string | null,
  refreshToken?: string | null,
): Promise<{ accessToken: string | null; refreshToken: string | null }> {
  const normalizedAccessToken = normalizeAuthToken(accessToken);
  const hasRefreshArg = refreshToken !== undefined;
  const normalizedRefreshToken = hasRefreshArg
    ? normalizeAuthToken(refreshToken)
    : undefined;

  storageMutationEpoch += 1;
  accessMutationEpoch += 1;
  const myAccessEpoch = accessMutationEpoch;

  let myRefreshEpoch: number | null = null;
  if (hasRefreshArg) {
    refreshMutationEpoch += 1;
    myRefreshEpoch = refreshMutationEpoch;
  }

  const previousWrite = pendingWritePromise;
  let releaseWrite!: () => void;
  const currentWrite = new Promise<void>((resolve) => {
    releaseWrite = resolve;
  });
  pendingWritePromise = currentWrite;

  try {
    if (migrationPromise) {
      await migrationPromise.catch(() => undefined);
    }
    if (previousWrite) {
      await previousWrite;
    }

    const keysToRemove: string[] = [];

    if (accessMutationEpoch === myAccessEpoch) {
      try {
        if (normalizedAccessToken) {
          await SecureStore.setItemAsync(SECURE_AUTH_TOKEN_KEY, normalizedAccessToken);
        } else {
          await SecureStore.deleteItemAsync(SECURE_AUTH_TOKEN_KEY);
        }
      } catch (err) {
        if (accessMutationEpoch === myAccessEpoch) {
          cachedAccessToken = null;
          hasLoadedAccess = false;
        }
        recordWriteFailureStage(err, 'access');
        throw err;
      }

      if (accessMutationEpoch === myAccessEpoch) {
        cachedAccessToken = normalizedAccessToken;
        hasLoadedAccess = true;
      } else {
        cachedAccessToken = null;
        hasLoadedAccess = false;
      }
      legacyAccessDone = true;
      keysToRemove.push(LEGACY_AUTH_TOKEN_KEY);
    }

    try {
      if (hasRefreshArg && myRefreshEpoch !== null && refreshMutationEpoch === myRefreshEpoch) {
        try {
          if (normalizedRefreshToken) {
            await SecureStore.setItemAsync(SECURE_REFRESH_TOKEN_KEY, normalizedRefreshToken);
          } else {
            await SecureStore.deleteItemAsync(SECURE_REFRESH_TOKEN_KEY);
          }
        } catch (err) {
          if (refreshMutationEpoch === myRefreshEpoch) {
            cachedRefreshToken = null;
            hasLoadedRefresh = false;
          }
          recordWriteFailureStage(err, 'refresh');
          throw err;
        }

        if (refreshMutationEpoch === myRefreshEpoch) {
          cachedRefreshToken = normalizedRefreshToken ?? null;
          hasLoadedRefresh = true;
        } else {
          cachedRefreshToken = null;
          hasLoadedRefresh = false;
        }
        legacyRefreshDone = true;
        keysToRemove.push(LEGACY_REFRESH_TOKEN_KEY);
      }
    } finally {
      if (keysToRemove.length > 0) {
        await removeLegacyKeys(keysToRemove);
      }
    }

    const resolvedAccessToken = hasLoadedAccess
      ? cachedAccessToken
      : await getStoredAccessToken();
    const resolvedRefreshToken = hasLoadedRefresh
      ? cachedRefreshToken
      : await getStoredRefreshToken();

    return {
      accessToken: resolvedAccessToken,
      refreshToken: resolvedRefreshToken,
    };
  } finally {
    if (pendingWritePromise === currentWrite) {
      pendingWritePromise = null;
    }
    releaseWrite();
  }
}

export async function clearStoredAuthTokens(): Promise<void> {
  storageMutationEpoch += 1;
  accessMutationEpoch += 1;
  const myAccessEpoch = accessMutationEpoch;
  refreshMutationEpoch += 1;
  const myRefreshEpoch = refreshMutationEpoch;

  const previousWrite = pendingWritePromise;
  let releaseWrite!: () => void;
  const currentWrite = new Promise<void>((resolve) => {
    releaseWrite = resolve;
  });
  pendingWritePromise = currentWrite;

  try {
    if (migrationPromise) {
      await migrationPromise.catch(() => undefined);
    }
    if (previousWrite) {
      await previousWrite;
    }

    const keysToRemove: string[] = [];

    try {
      if (accessMutationEpoch === myAccessEpoch) {
        try {
          await SecureStore.deleteItemAsync(SECURE_AUTH_TOKEN_KEY);
        } catch (err) {
          if (accessMutationEpoch === myAccessEpoch) {
            cachedAccessToken = null;
            hasLoadedAccess = false;
          }
          throw err;
        }

        if (accessMutationEpoch === myAccessEpoch) {
          cachedAccessToken = null;
          hasLoadedAccess = true;
        } else {
          cachedAccessToken = null;
          hasLoadedAccess = false;
        }
        legacyAccessDone = true;
        keysToRemove.push(LEGACY_AUTH_TOKEN_KEY);
      }

      if (refreshMutationEpoch === myRefreshEpoch) {
        try {
          await SecureStore.deleteItemAsync(SECURE_REFRESH_TOKEN_KEY);
        } catch (err) {
          if (refreshMutationEpoch === myRefreshEpoch) {
            cachedRefreshToken = null;
            hasLoadedRefresh = false;
          }
          throw err;
        }

        if (refreshMutationEpoch === myRefreshEpoch) {
          cachedRefreshToken = null;
          hasLoadedRefresh = true;
        } else {
          cachedRefreshToken = null;
          hasLoadedRefresh = false;
        }
        legacyRefreshDone = true;
        keysToRemove.push(LEGACY_REFRESH_TOKEN_KEY);
      }
    } finally {
      if (keysToRemove.length > 0) {
        await removeLegacyKeys(keysToRemove);
      }
    }
  } finally {
    if (pendingWritePromise === currentWrite) {
      pendingWritePromise = null;
    }
    releaseWrite();
  }
}

export function resetSecureTokenCacheForTests(): void {
  cachedAccessToken = null;
  cachedRefreshToken = null;
  hasLoadedAccess = false;
  hasLoadedRefresh = false;
  migrationPromise = null;
  legacyAccessDone = false;
  legacyRefreshDone = false;
  accessMutationEpoch = 0;
  refreshMutationEpoch = 0;
  storageMutationEpoch = 0;
  pendingWritePromise = null;
}

export async function getLocalLlmApiKey(): Promise<string | null> {
  try {
    const raw = await SecureStore.getItemAsync(SECURE_LOCAL_LLM_API_KEY);
    return normalizeAuthToken(raw);
  } catch {
    return null;
  }
}

export async function setLocalLlmApiKey(apiKey: string | null): Promise<void> {
  const normalized = normalizeAuthToken(apiKey);
  if (normalized) {
    await SecureStore.setItemAsync(SECURE_LOCAL_LLM_API_KEY, normalized.trim());
  } else {
    await SecureStore.deleteItemAsync(SECURE_LOCAL_LLM_API_KEY);
  }
}
