import { create } from 'zustand';
import { initApiBaseUrl } from '../config';
import {
  SECURE_AUTH_TOKEN_KEY,
  SECURE_REFRESH_TOKEN_KEY,
  clearStoredAuthTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  migrateLegacyTokensIfNeeded,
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

let authStateMutationEpoch = 0;

async function readPersistedAuthSnapshot(): Promise<{
  token: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
}> {
  const [token, refreshToken] = await Promise.all([
    getStoredAccessToken(),
    getStoredRefreshToken(),
  ]);
  return {
    token,
    refreshToken,
    isAuthenticated: Boolean(token && token.trim() !== ''),
  };
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  refreshToken: null,
  isAuthenticated: false,
  isReady: false,

  initializeAuth: async () => {
    const myEpoch = ++authStateMutationEpoch;
    try {
      await initApiBaseUrl();
      await migrateLegacyTokensIfNeeded();
      const snapshot = await readPersistedAuthSnapshot();

      if (myEpoch === authStateMutationEpoch) {
        set({
          ...snapshot,
          isReady: true,
        });
      }
      return snapshot.isAuthenticated;
    } catch (err) {
      console.warn('[AuthStore] Errore inizializzazione autenticazione:', err);
      if (myEpoch === authStateMutationEpoch) {
        set({
          token: null,
          refreshToken: null,
          isAuthenticated: false,
          isReady: true,
        });
      }
      return false;
    }
  },

  setTokens: async (accessToken: string | null, refreshToken?: string | null) => {
    const myEpoch = ++authStateMutationEpoch;
    try {
      const saved = await setStoredAuthTokens(accessToken, refreshToken);
      const isAuthed = Boolean(saved.accessToken && saved.accessToken.trim() !== '');
      set({
        token: saved.accessToken,
        refreshToken: saved.refreshToken,
        isAuthenticated: isAuthed,
        isReady: true,
      });
    } catch (err) {
      console.warn('[AuthStore] Errore salvataggio token:', err);
      try {
        const snapshot = await readPersistedAuthSnapshot();
        if (myEpoch === authStateMutationEpoch) {
          set({
            ...snapshot,
            isReady: true,
          });
        }
      } catch (reconcileErr) {
        console.warn('[AuthStore] Errore riconciliazione token:', reconcileErr);
      }
    }
  },

  logout: async () => {
    const myEpoch = ++authStateMutationEpoch;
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
    }
  },
}));
