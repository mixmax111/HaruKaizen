import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

// expo-secure-store keys MUST strictly match [A-Za-z0-9._-]+ (never '@' or ':')
export const SECURE_AUTH_TOKEN_KEY = 'harukaizen.auth_token';
export const SECURE_REFRESH_TOKEN_KEY = 'harukaizen.refresh_token';

export const LEGACY_AUTH_TOKEN_KEY = '@harukaizen:auth_token';
export const LEGACY_REFRESH_TOKEN_KEY = '@harukaizen:refresh_token';

let cachedAccessToken: string | null = null;
let cachedRefreshToken: string | null = null;
let hasLoadedAccess = false;
let hasLoadedRefresh = false;
let migrationPromise: Promise<void> | null = null;
let migrationDone = false;
let mutationEpoch = 0;
let pendingWritePromise: Promise<void> | null = null;

async function removeLegacyKeys(): Promise<void> {
  try {
    await AsyncStorage.multiRemove([LEGACY_AUTH_TOKEN_KEY, LEGACY_REFRESH_TOKEN_KEY]);
  } catch (err) {
    console.warn('[SecureTokenStorage] Impossibile rimuovere chiavi legacy AsyncStorage:', err);
  }
}

export async function migrateLegacyTokensIfNeeded(): Promise<void> {
  if (migrationDone) return;
  if (migrationPromise) return migrationPromise;

  const startEpoch = mutationEpoch;

  migrationPromise = (async () => {
    try {
      const [legacyAccess, legacyRefresh] = await Promise.all([
        AsyncStorage.getItem(LEGACY_AUTH_TOKEN_KEY),
        AsyncStorage.getItem(LEGACY_REFRESH_TOKEN_KEY),
      ]);

      if (mutationEpoch !== startEpoch) {
        return;
      }

      if (!legacyAccess && !legacyRefresh) {
        migrationDone = true;
        return;
      }

      let migrationSucceeded = true;

      if (legacyAccess) {
        try {
          const existingSecureAccess = await SecureStore.getItemAsync(SECURE_AUTH_TOKEN_KEY);
          if (mutationEpoch !== startEpoch) {
            return;
          }
          if (!existingSecureAccess) {
            await SecureStore.setItemAsync(SECURE_AUTH_TOKEN_KEY, legacyAccess);
          }
        } catch (err) {
          migrationSucceeded = false;
          console.warn('[SecureTokenStorage] Migrazione access token fallita:', err);
        }
      }

      if (mutationEpoch !== startEpoch) {
        return;
      }

      if (legacyRefresh) {
        try {
          const existingSecureRefresh = await SecureStore.getItemAsync(SECURE_REFRESH_TOKEN_KEY);
          if (mutationEpoch !== startEpoch) {
            return;
          }
          if (!existingSecureRefresh) {
            await SecureStore.setItemAsync(SECURE_REFRESH_TOKEN_KEY, legacyRefresh);
          }
        } catch (err) {
          migrationSucceeded = false;
          console.warn('[SecureTokenStorage] Migrazione refresh token fallita:', err);
        }
      }

      if (mutationEpoch !== startEpoch) {
        return;
      }

      if (migrationSucceeded) {
        await removeLegacyKeys();
        if (mutationEpoch === startEpoch) {
          migrationDone = true;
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

  const readEpoch = mutationEpoch;
  try {
    const token = await SecureStore.getItemAsync(SECURE_AUTH_TOKEN_KEY);
    if (mutationEpoch !== readEpoch) {
      return cachedAccessToken;
    }
    cachedAccessToken = token ?? null;
    hasLoadedAccess = true;
    return cachedAccessToken;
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

  const readEpoch = mutationEpoch;
  try {
    const token = await SecureStore.getItemAsync(SECURE_REFRESH_TOKEN_KEY);
    if (mutationEpoch !== readEpoch) {
      return cachedRefreshToken;
    }
    cachedRefreshToken = token ?? null;
    hasLoadedRefresh = true;
    return cachedRefreshToken;
  } catch (err) {
    console.warn('[SecureTokenStorage] Errore lettura refresh token:', err);
    return null;
  }
}

export async function setStoredAuthTokens(
  accessToken: string | null,
  refreshToken?: string | null,
): Promise<{ accessToken: string | null; refreshToken: string | null }> {
  mutationEpoch += 1;
  const myEpoch = mutationEpoch;

  cachedAccessToken = accessToken;
  hasLoadedAccess = true;
  if (refreshToken !== undefined) {
    cachedRefreshToken = refreshToken;
    hasLoadedRefresh = true;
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

    if (mutationEpoch !== myEpoch) {
      return {
        accessToken: cachedAccessToken,
        refreshToken: cachedRefreshToken,
      };
    }

    if (accessToken) {
      await SecureStore.setItemAsync(SECURE_AUTH_TOKEN_KEY, accessToken);
    } else {
      await SecureStore.deleteItemAsync(SECURE_AUTH_TOKEN_KEY);
    }

    if (refreshToken !== undefined) {
      if (refreshToken) {
        await SecureStore.setItemAsync(SECURE_REFRESH_TOKEN_KEY, refreshToken);
      } else {
        await SecureStore.deleteItemAsync(SECURE_REFRESH_TOKEN_KEY);
      }
    } else if (!hasLoadedRefresh) {
      cachedRefreshToken = await getStoredRefreshToken();
    }

    if (mutationEpoch === myEpoch) {
      await removeLegacyKeys();
      migrationDone = true;
    }

    return {
      accessToken: cachedAccessToken,
      refreshToken: cachedRefreshToken,
    };
  } finally {
    if (pendingWritePromise === currentWrite) {
      pendingWritePromise = null;
    }
    releaseWrite();
  }
}

export async function clearStoredAuthTokens(): Promise<void> {
  mutationEpoch += 1;
  const myEpoch = mutationEpoch;

  cachedAccessToken = null;
  cachedRefreshToken = null;
  hasLoadedAccess = true;
  hasLoadedRefresh = true;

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

    if (mutationEpoch !== myEpoch) {
      return;
    }

    migrationDone = true;

    await Promise.all([
      SecureStore.deleteItemAsync(SECURE_AUTH_TOKEN_KEY).catch((err) => {
        console.warn('[SecureTokenStorage] Errore rimozione access token:', err);
      }),
      SecureStore.deleteItemAsync(SECURE_REFRESH_TOKEN_KEY).catch((err) => {
        console.warn('[SecureTokenStorage] Errore rimozione refresh token:', err);
      }),
      removeLegacyKeys(),
    ]);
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
  migrationDone = false;
  mutationEpoch = 0;
  pendingWritePromise = null;
}
