import { create } from 'zustand';
import { initApiBaseUrl } from '../config';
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

export const AUTH_TOKEN_KEY = SECURE_AUTH_TOKEN_KEY;
export const REFRESH_TOKEN_KEY = SECURE_REFRESH_TOKEN_KEY;

interface AuthState {
  token: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isReady: boolean;

  // Actions
  initializeAuth: () => Promise<boolean>;
  setTokens: (accessToken: string | null, refreshToken?: string | null) => Promise<void>;
  logout: () => Promise<void>;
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
    if (myEpoch === authStateMutationEpoch) {
      set({
        token: normalizedAccess,
        refreshToken: normalizedRefresh,
        isAuthenticated: Boolean(normalizedAccess),
        isReady: true,
      });
    }
    return { failureStage: null, error: null };
  } catch (err) {
    console.warn('[AuthStore] Errore salvataggio token:', err);
    let snapshot: PersistedAuthSnapshot | null = null;
    try {
      snapshot = await readPersistedAuthSnapshot();
      if (myEpoch === authStateMutationEpoch) {
        set({
          ...snapshot,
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
        await initApiBaseUrl();
        await migrateLegacyTokensIfNeeded();
        const snapshot = await readPersistedAuthSnapshot();

        if (myEpoch === authStateMutationEpoch) {
          set({
            ...snapshot,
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
      const snapshot = await readPersistedAuthSnapshot();
      if (myEpoch === authStateMutationEpoch) {
        set({
          ...snapshot,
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
