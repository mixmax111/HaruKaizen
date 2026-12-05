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

  migrationPromise = (async () => {
    try {
      const [legacyAccess, legacyRefresh] = await Promise.all([
        AsyncStorage.getItem(LEGACY_AUTH_TOKEN_KEY),
        AsyncStorage.getItem(LEGACY_REFRESH_TOKEN_KEY),
      ]);

      if (!legacyAccess && !legacyRefresh) {
        migrationDone = true;
        return;
      }

      let migrationSucceeded = true;

      if (legacyAccess) {
        try {
          const existingSecureAccess = await SecureStore.getItemAsync(SECURE_AUTH_TOKEN_KEY);
          if (!existingSecureAccess) {
            await SecureStore.setItemAsync(SECURE_AUTH_TOKEN_KEY, legacyAccess);
          }
        } catch (err) {
          migrationSucceeded = false;
          console.warn('[SecureTokenStorage] Migrazione access token fallita:', err);
        }
      }

      if (legacyRefresh) {
        try {
          const existingSecureRefresh = await SecureStore.getItemAsync(SECURE_REFRESH_TOKEN_KEY);
          if (!existingSecureRefresh) {
            await SecureStore.setItemAsync(SECURE_REFRESH_TOKEN_KEY, legacyRefresh);
          }
        } catch (err) {
          migrationSucceeded = false;
          console.warn('[SecureTokenStorage] Migrazione refresh token fallita:', err);
        }
      }

      if (migrationSucceeded) {
        await removeLegacyKeys();
        migrationDone = true;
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

  try {
    const token = await SecureStore.getItemAsync(SECURE_AUTH_TOKEN_KEY);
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

  try {
    const token = await SecureStore.getItemAsync(SECURE_REFRESH_TOKEN_KEY);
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
  cachedAccessToken = accessToken;
  hasLoadedAccess = true;

  if (accessToken) {
    await SecureStore.setItemAsync(SECURE_AUTH_TOKEN_KEY, accessToken);
  } else {
    await SecureStore.deleteItemAsync(SECURE_AUTH_TOKEN_KEY);
  }

  if (refreshToken !== undefined) {
    cachedRefreshToken = refreshToken;
    hasLoadedRefresh = true;
    if (refreshToken) {
      await SecureStore.setItemAsync(SECURE_REFRESH_TOKEN_KEY, refreshToken);
    } else {
      await SecureStore.deleteItemAsync(SECURE_REFRESH_TOKEN_KEY);
    }
  } else if (!hasLoadedRefresh) {
    cachedRefreshToken = await getStoredRefreshToken();
  }

  await removeLegacyKeys();
  migrationDone = true;

  return {
    accessToken: cachedAccessToken,
    refreshToken: cachedRefreshToken,
  };
}

export async function clearStoredAuthTokens(): Promise<void> {
  cachedAccessToken = null;
  cachedRefreshToken = null;
  hasLoadedAccess = true;
  hasLoadedRefresh = true;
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
}

export function resetSecureTokenCacheForTests(): void {
  cachedAccessToken = null;
  cachedRefreshToken = null;
  hasLoadedAccess = false;
  hasLoadedRefresh = false;
  migrationPromise = null;
  migrationDone = false;
}
