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

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  refreshToken: null,
  isAuthenticated: false,
  isReady: false,

  initializeAuth: async () => {
    try {
      await initApiBaseUrl();
      await migrateLegacyTokensIfNeeded();
      const [accessToken, refreshToken] = await Promise.all([
        getStoredAccessToken(),
        getStoredRefreshToken(),
      ]);

      const isAuthed = Boolean(accessToken && accessToken.trim() !== '');
      set({
        token: accessToken,
        refreshToken,
        isAuthenticated: isAuthed,
        isReady: true,
      });
      return isAuthed;
    } catch (err) {
      console.warn('[AuthStore] Errore inizializzazione autenticazione:', err);
      set({
        token: null,
        refreshToken: null,
        isAuthenticated: false,
        isReady: true,
      });
      return false;
    }
  },

  setTokens: async (accessToken: string | null, refreshToken?: string | null) => {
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
    }
  },

  logout: async () => {
    try {
      await clearStoredAuthTokens();
      set({
        token: null,
        refreshToken: null,
        isAuthenticated: false,
        isReady: true,
      });
    } catch (err) {
      console.warn('[AuthStore] Errore rimozione token durante logout:', err);
    }
  },
}));
