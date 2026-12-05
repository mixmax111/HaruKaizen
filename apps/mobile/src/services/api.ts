import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { API_BASE_URL } from '../config';
import { AUTH_TOKEN_KEY, REFRESH_TOKEN_KEY, useAuthStore } from '../stores/authStore';
import {
  getStoredAccessToken,
  getStoredRefreshToken,
  setStoredAuthTokens,
} from './secureTokenStorage';

export { AUTH_TOKEN_KEY, REFRESH_TOKEN_KEY };

export const setAuthTokens = async (
  accessToken: string | null,
  refreshToken?: string | null,
): Promise<void> => {
  const saved = await setStoredAuthTokens(accessToken, refreshToken);

  // Notifica reattiva di Zustand per aggiornare la navigazione in RootLayout senza ritardi
  useAuthStore.setState({
    token: saved.accessToken,
    refreshToken: saved.refreshToken,
    isAuthenticated: Boolean(saved.accessToken && saved.accessToken.trim() !== ''),
    isReady: true,
  });
};

export const getAccessToken = async (): Promise<string | null> => {
  return getStoredAccessToken();
};

export const getRefreshToken = async (): Promise<string | null> => {
  return getStoredRefreshToken();
};

export const clearAuthTokens = async (): Promise<void> => {
  try {
    await useAuthStore.getState().logout();
  } catch (err) {
    console.warn('[API] Errore rimozione token di autenticazione:', err);
  }
};

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// Interceptor Richiesta: inietta Bearer Token e allinea baseURL dinamico
apiClient.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    config.baseURL = API_BASE_URL;

    const token = await getAccessToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

// Mutex condiviso per evitare collisioni nei refresh concorrenti
let refreshPromise: Promise<string | null> | null = null;

// Interceptor Risposta: Refresh Mutex & Anti-Loop Protection
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;

    // Se non è un errore 401 o non c'è config, inoltra l'errore senza intercettare
    if (!originalRequest || error.response?.status !== 401) {
      return Promise.reject(error);
    }

    const url = originalRequest.url || '';
    const isAuthRoute =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/altcha-challenge') ||
      url.includes('/auth/logout');

    // Anti-Loop: non effettuare il refresh per rotte di autenticazione o tentativi già ripetuti
    if (isAuthRoute || originalRequest._retry) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      if (!refreshPromise) {
        refreshPromise = (async () => {
          try {
            const refreshToken = await getRefreshToken();
            if (!refreshToken) {
              await clearAuthTokens();
              return null;
            }

            const refreshRes = await axios.post(
              `${API_BASE_URL}/auth/refresh`,
              { refreshToken },
              {
                headers: {
                  'Content-Type': 'application/json',
                  'x-refresh-token': refreshToken,
                  Authorization: `Bearer ${refreshToken}`,
                },
                timeout: 8000,
              },
            );

            const newToken =
              refreshRes.data?.data?.accessToken ||
              refreshRes.data?.accessToken;
            const newRefreshToken =
              refreshRes.data?.data?.refreshToken ||
              refreshRes.data?.refreshToken;

            if (newToken) {
              await setAuthTokens(newToken, newRefreshToken || undefined);
              return newToken;
            }

            await clearAuthTokens();
            return null;
          } catch (err) {
            await clearAuthTokens();
            throw err;
          } finally {
            refreshPromise = null;
          }
        })();
      }

      const refreshedToken = await refreshPromise;
      if (refreshedToken && originalRequest.headers) {
        originalRequest.headers.Authorization = `Bearer ${refreshedToken}`;
        return apiClient(originalRequest);
      }

      return Promise.reject(error);
    } catch (refreshErr) {
      await clearAuthTokens();
      return Promise.reject(refreshErr);
    }
  },
);

export default apiClient;
