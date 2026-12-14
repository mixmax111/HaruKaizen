import { create } from 'zustand';
import { initApiBaseUrl } from '../config';
import { initializeDatabase } from '../db';
import { isDatabaseInitialized } from '../db/client';
import {
  type AppMode,
  getSettings,
  setAppMode as setDbAppMode,
} from '../db/repositories/settingsRepository';
import {
  SECURE_AUTH_TOKEN_KEY,
  SECURE_REFRESH_TOKEN_KEY,
  clearStoredAuthTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  getStoredWriteFailureStage,
  migrateLegacyTokensIfNeeded,
  normalizeAuthToken,
  setStoredAuthTokens,
} from '../services/secureTokenStorage';

export type { AppMode };

export const AUTH_TOKEN_KEY = SECURE_AUTH_TOKEN_KEY;
export const REFRESH_TOKEN_KEY = SECURE_REFRESH_TOKEN_KEY;

interface AuthState {
  token: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isReady: boolean;
  appMode: AppMode;
  pairedUserId: string | null;
  pairedEmail: string | null;

  // Actions
  initializeAuth: () => Promise<boolean>;
  setTokens: (accessToken: string | null, refreshToken?: string | null) => Promise<void>;
  logout: () => Promise<void>;
  enterStandaloneMode: () => Promise<void>;
  setAppMode: (mode: AppMode) => Promise<void>;
  setPairingIdentity: (userId: string | null, email: string | null) => Promise<void>;
  disconnectToStandalone: (options?: { clearPairingIdentity?: boolean }) => Promise<void>;
}

interface PersistedAuthSnapshot {
  token: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
}

let authStateMutationEpoch = 0;
let authSessionEpoch = 0;
let activeSessionTransitionCount = 0;
let authResetGeneration = 0;
let inFlightInitializePromise: Promise<boolean> | null = null;

export function getAuthStateMutationEpoch(): number {
  return authStateMutationEpoch;
}

/**
 * Restituisce l'epoca della sessione consolidata, oppure `null` mentre è in corso
 * una transizione di sessione (`initializeAuth`, `setTokens`, `setAuthTokens`, `logout`).
 */
export function getSettledAuthSessionEpoch(): number | null {
  return activeSessionTransitionCount > 0 ? null : authSessionEpoch;
}

export function resetAuthStoreForTests(): void {
  authStateMutationEpoch = 0;
  authSessionEpoch = 0;
  activeSessionTransitionCount = 0;
  authResetGeneration += 1;
  inFlightInitializePromise = null;
}

async function readPersistedAuthSnapshot(): Promise<PersistedAuthSnapshot> {
  const [token, refreshToken] = await Promise.all([
    getStoredAccessToken(),
    getStoredRefreshToken(),
  ]);
  const normalizedToken = normalizeAuthToken(token);
  const normalizedRefreshToken = normalizeAuthToken(refreshToken);
  return {
    token: normalizedToken,
    refreshToken: normalizedRefreshToken,
    isAuthenticated: Boolean(normalizedToken),
  };
}

interface PersistTokensOptions {
  isSessionTransition?: boolean;
}

async function ensureSqliteInitializedSafe(): Promise<{
  appMode: AppMode;
  pairedUserId: string | null;
  pairedEmail: string | null;
} | null> {
  try {
    if (!isDatabaseInitialized()) {
      await initializeDatabase();
    }
    const settings = getSettings();
    return {
      appMode: settings.appMode,
      pairedUserId: settings.pairedUserId,
      pairedEmail: settings.pairedEmail,
    };
  } catch {
    return null;
  }
}

function readDbPairingSnapshotSafe(): {
  appMode: AppMode;
  pairedUserId: string | null;
  pairedEmail: string | null;
} | null {
  if (!isDatabaseInitialized()) return null;
  try {
    const settings = getSettings();
    return {
      appMode: settings.appMode,
      pairedUserId: settings.pairedUserId,
      pairedEmail: settings.pairedEmail,
    };
  } catch {
    return null;
  }
}

function writeDbAppModeSafe(
  mode: AppMode,
  pairingMeta?: { pairedUserId?: string | null; pairedEmail?: string | null },
): void {
  if (!isDatabaseInitialized()) return;
  try {
    setDbAppMode(mode, pairingMeta);
  } catch {
    // Ignore DB update errors if DB closed
  }
}

async function persistAndCommitTokens(
  accessToken: string | null,
  refreshToken: string | null | undefined,
  set: (partial: Partial<AuthState>) => void,
  options: PersistTokensOptions = {},
): Promise<{ failureStage: 'access' | 'refresh' | null; error: unknown }> {
  const isSessionTransition = options.isSessionTransition ?? true;
  const myEpoch = ++authStateMutationEpoch;
  const resetGen = authResetGeneration;

  if (isSessionTransition) {
    authSessionEpoch += 1;
    activeSessionTransitionCount += 1;
    inFlightInitializePromise = null;
  }

  try {
    const saved = await setStoredAuthTokens(accessToken, refreshToken);
    const normalizedAccess = normalizeAuthToken(saved.accessToken);
    const normalizedRefresh = normalizeAuthToken(saved.refreshToken);
    const hasAccess = Boolean(normalizedAccess);
    const dbMeta = readDbPairingSnapshotSafe();
    const nextAppMode: AppMode = hasAccess
      ? 'CLOUD_PAIRED'
      : dbMeta?.appMode === 'STANDALONE'
        ? 'STANDALONE'
        : 'UNBOARDED';

    if (hasAccess && dbMeta && dbMeta.appMode !== 'CLOUD_PAIRED') {
      writeDbAppModeSafe('CLOUD_PAIRED');
    }

    if (myEpoch === authStateMutationEpoch) {
      set({
        token: normalizedAccess,
        refreshToken: normalizedRefresh,
        isAuthenticated: hasAccess,
        appMode: nextAppMode,
        isReady: true,
      });
    }
    return { failureStage: null, error: null };
  } catch (err) {
    console.warn('[AuthStore] Errore salvataggio token:', err);
    let snapshot: PersistedAuthSnapshot | null = null;
    try {
      snapshot = await readPersistedAuthSnapshot();
      const dbMeta = readDbPairingSnapshotSafe();
      const fallbackMode: AppMode = snapshot.isAuthenticated
        ? 'CLOUD_PAIRED'
        : dbMeta?.appMode === 'STANDALONE'
          ? 'STANDALONE'
          : 'UNBOARDED';
      if (myEpoch === authStateMutationEpoch) {
        set({
          ...snapshot,
          appMode: fallbackMode,
          isReady: true,
        });
      }
    } catch (reconcileErr) {
      console.warn('[AuthStore] Errore riconciliazione token:', reconcileErr);
    }

    const recordedStage = getStoredWriteFailureStage(err);
    const normalizedTargetAccess = normalizeAuthToken(accessToken);
    const failureStage: 'access' | 'refresh' =
      recordedStage ??
      (snapshot && snapshot.token === normalizedTargetAccess ? 'refresh' : 'access');

    return { failureStage, error: err };
  } finally {
    if (isSessionTransition && authResetGeneration === resetGen) {
      activeSessionTransitionCount = Math.max(0, activeSessionTransitionCount - 1);
    }
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  token: null,
  refreshToken: null,
  isAuthenticated: false,
  isReady: false,
  appMode: 'UNBOARDED',
  pairedUserId: null,
  pairedEmail: null,

  initializeAuth: async () => {
    if (inFlightInitializePromise) {
      return inFlightInitializePromise;
    }

    const myEpoch = ++authStateMutationEpoch;
    authSessionEpoch += 1;
    activeSessionTransitionCount += 1;
    const resetGen = authResetGeneration;

    let initPromise: Promise<boolean> | null = null;
    initPromise = (async (): Promise<boolean> => {
      try {
        const dbMeta = await ensureSqliteInitializedSafe();
        await initApiBaseUrl();
        await migrateLegacyTokensIfNeeded();
        const snapshot = await readPersistedAuthSnapshot();

        let resolvedAppMode: AppMode = 'UNBOARDED';
        if (snapshot.isAuthenticated) {
          resolvedAppMode = 'CLOUD_PAIRED';
          if (dbMeta && dbMeta.appMode !== 'CLOUD_PAIRED') {
            writeDbAppModeSafe('CLOUD_PAIRED');
          }
        } else if (dbMeta?.appMode === 'STANDALONE') {
          resolvedAppMode = 'STANDALONE';
        }

        if (myEpoch === authStateMutationEpoch) {
          set({
            ...snapshot,
            appMode: resolvedAppMode,
            pairedUserId: dbMeta?.pairedUserId ?? null,
            pairedEmail: dbMeta?.pairedEmail ?? null,
            isReady: true,
          });
          return snapshot.isAuthenticated;
        }
        return get().isAuthenticated;
      } catch (err) {
        console.warn('[AuthStore] Errore inizializzazione autenticazione:', err);
        if (myEpoch === authStateMutationEpoch) {
          set({
            token: null,
            refreshToken: null,
            isAuthenticated: false,
            appMode: 'UNBOARDED',
            isReady: true,
          });
          return false;
        }
        return get().isAuthenticated;
      } finally {
        if (authResetGeneration === resetGen) {
          if (inFlightInitializePromise === initPromise) {
            inFlightInitializePromise = null;
          }
          activeSessionTransitionCount = Math.max(0, activeSessionTransitionCount - 1);
        }
      }
    })();

    inFlightInitializePromise = initPromise;
    return initPromise;
  },

  setTokens: async (accessToken: string | null, refreshToken?: string | null) => {
    await persistAndCommitTokens(accessToken, refreshToken, set, {
      isSessionTransition: true,
    });
  },

  logout: async () => {
    const myEpoch = ++authStateMutationEpoch;
    authSessionEpoch += 1;
    activeSessionTransitionCount += 1;
    inFlightInitializePromise = null;
    const resetGen = authResetGeneration;

    try {
      await clearStoredAuthTokens();
      writeDbAppModeSafe('UNBOARDED');
      const snapshot = await readPersistedAuthSnapshot();
      if (myEpoch === authStateMutationEpoch) {
        set({
          ...snapshot,
          appMode: snapshot.isAuthenticated ? 'CLOUD_PAIRED' : 'UNBOARDED',
          isReady: true,
        });
      }
    } catch (err) {
      console.warn('[AuthStore] Errore rimozione token durante logout:', err);
      try {
        const snapshot = await readPersistedAuthSnapshot();
        if (myEpoch === authStateMutationEpoch) {
          set({
            ...snapshot,
            appMode: snapshot.isAuthenticated ? 'CLOUD_PAIRED' : 'UNBOARDED',
            isReady: true,
          });
        }
      } catch (reconcileErr) {
        console.warn('[AuthStore] Errore riconciliazione token durante logout:', reconcileErr);
      }
    } finally {
      if (authResetGeneration === resetGen) {
        activeSessionTransitionCount = Math.max(0, activeSessionTransitionCount - 1);
      }
    }
  },

  enterStandaloneMode: async () => {
    const myEpoch = ++authStateMutationEpoch;
    inFlightInitializePromise = null;
    await ensureSqliteInitializedSafe();
    writeDbAppModeSafe('STANDALONE');
    const dbMeta = readDbPairingSnapshotSafe();
    if (myEpoch === authStateMutationEpoch) {
      set({
        appMode: 'STANDALONE',
        pairedUserId: dbMeta?.pairedUserId ?? get().pairedUserId,
        pairedEmail: dbMeta?.pairedEmail ?? get().pairedEmail,
        isReady: true,
      });
    }
  },

  setAppMode: async (mode: AppMode) => {
    const myEpoch = ++authStateMutationEpoch;
    await ensureSqliteInitializedSafe();
    writeDbAppModeSafe(mode);
    if (myEpoch === authStateMutationEpoch) {
      set({ appMode: mode, isReady: true });
    }
  },

  setPairingIdentity: async (userId: string | null, email: string | null) => {
    await ensureSqliteInitializedSafe();
    const currentMode: AppMode = get().token ? 'CLOUD_PAIRED' : get().appMode;
    writeDbAppModeSafe(currentMode, {
      pairedUserId: userId,
      pairedEmail: email,
    });
    set({
      pairedUserId: userId,
      pairedEmail: email,
    });
  },

  disconnectToStandalone: async (options) => {
    const myEpoch = ++authStateMutationEpoch;
    authSessionEpoch += 1;
    activeSessionTransitionCount += 1;
    inFlightInitializePromise = null;
    const resetGen = authResetGeneration;

    try {
      await clearStoredAuthTokens();
      const pairingMeta = options?.clearPairingIdentity
        ? { pairedUserId: null, pairedEmail: null }
        : undefined;
      writeDbAppModeSafe('STANDALONE', pairingMeta);
      const snapshot = await readPersistedAuthSnapshot();
      const dbMeta = readDbPairingSnapshotSafe();
      if (myEpoch === authStateMutationEpoch) {
        set({
          ...snapshot,
          appMode: snapshot.isAuthenticated ? 'CLOUD_PAIRED' : 'STANDALONE',
          pairedUserId: options?.clearPairingIdentity
            ? null
            : (dbMeta?.pairedUserId ?? get().pairedUserId),
          pairedEmail: options?.clearPairingIdentity
            ? null
            : (dbMeta?.pairedEmail ?? get().pairedEmail),
          isReady: true,
        });
      }
    } catch (err) {
      console.warn('[AuthStore] Errore rimozione token durante disconnectToStandalone:', err);
      try {
        const snapshot = await readPersistedAuthSnapshot();
        const dbMeta = readDbPairingSnapshotSafe();
        if (myEpoch === authStateMutationEpoch) {
          set({
            ...snapshot,
            appMode: snapshot.isAuthenticated ? 'CLOUD_PAIRED' : 'STANDALONE',
            pairedUserId: options?.clearPairingIdentity
              ? null
              : (dbMeta?.pairedUserId ?? get().pairedUserId),
            pairedEmail: options?.clearPairingIdentity
              ? null
              : (dbMeta?.pairedEmail ?? get().pairedEmail),
            isReady: true,
          });
        }
      } catch (reconcileErr) {
        console.warn('[AuthStore] Errore riconciliazione token durante disconnectToStandalone:', reconcileErr);
      }
    } finally {
      if (authResetGeneration === resetGen) {
        activeSessionTransitionCount = Math.max(0, activeSessionTransitionCount - 1);
      }
    }
  },
}));

export async function setAuthTokensInStore(
  accessToken: string | null,
  refreshToken?: string | null,
): Promise<void> {
  const result = await persistAndCommitTokens(
    accessToken,
    refreshToken,
    useAuthStore.setState,
    { isSessionTransition: true },
  );
  if (result.failureStage === 'access') {
    throw result.error;
  }
}

export async function setRefreshedAuthTokensInStore(
  accessToken: string | null,
  refreshToken?: string | null,
): Promise<void> {
  const result = await persistAndCommitTokens(
    accessToken,
    refreshToken,
    useAuthStore.setState,
    { isSessionTransition: false },
  );
  if (result.failureStage === 'access') {
    throw result.error;
  }
}
