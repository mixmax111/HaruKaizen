import axios from 'axios';

/**
 * Risoluzione intelligente del baseURL per il client web:
 * 1. Nel browser (client-side): usa sempre la route relativa '/api/v1'.
 *    Questo fa transitare tutte le chiamate attraverso il Route Handler proxy di Next.js
 *    (app/api/v1/[...path]/route.ts).
 *    Vantaggi:
 *    - Funziona su qualsiasi porta (3000, 3001, ecc.)
 *    - Funziona su qualsiasi host (localhost, 127.0.0.1, IP LAN 192.168.x.x)
 *    - Elimina completamente problemi di CORS
 *    - Garantisce il salvataggio dei cookie httpOnly (refresh token) senza restrizioni cross-site
 * 2. In SSR (Node.js runtime di Next.js):
 *    Usa INTERNAL_API_URL (per comunicazione tra container Docker) o NEXT_PUBLIC_API_URL,
 *    con fallback su 'http://127.0.0.1:8002/api/v1'.
 */
export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    return '/api/v1';
  }
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://127.0.0.1:8002/api/v1'
  ).replace(/\/+$/, '');
}

export const API_BASE_URL = getApiBaseUrl();

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // Invia sempre il refresh cookie httpOnly
});

let accessToken: string | null = null;
let tokenEpoch = 0;

export const setAccessToken = (token: string | null) => {
  tokenEpoch += 1;
  accessToken = token;
};

export const getAccessToken = () => accessToken;

// Request interceptor per inserire il Bearer token
apiClient.interceptors.request.use((config) => {
  if (accessToken && config.headers) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

// Mutex condiviso per evitare race-condition di refresh concorrenti
let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    const startEpoch = tokenEpoch;
    refreshPromise = axios
      .post(`${API_BASE_URL}/auth/refresh`, {}, { withCredentials: true })
      .then((res) => {
        const newToken = res.data?.data?.accessToken || res.data?.accessToken;
        if (newToken) {
          if (tokenEpoch === startEpoch) {
            accessToken = newToken;
          }
          return accessToken;
        }
        throw new Error('Nessun token restituito');
      })
      .catch((refreshErr) => {
        if (tokenEpoch === startEpoch) {
          accessToken = null;
        }
        throw refreshErr;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
}

// Response interceptor per refresh trasparente in caso di 401
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Se non è un errore HTTP 401 o non c'è config, inoltra l'errore
    if (!originalRequest || error.response?.status !== 401) {
      return Promise.reject(error);
    }

    const url = originalRequest.url || '';
    const isAuthRoute =
      url.includes('/auth/refresh') ||
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/altcha-challenge') ||
      url.includes('/auth/logout');

    // NON intercettare gli endpoint di autenticazione: devono restituire il 401 direttamente
    // al componente UI chiamante senza tentare il refresh e senza forzare reload o redirect
    if (isAuthRoute || originalRequest._retry) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    let newToken: string | null = null;
    try {
      newToken = await refreshAccessToken();
    } catch (refreshError) {
      // Reindirizza al login SOLO se l'utente si trova su una pagina riservata (non pubblica)
      // e NON effettuare reload se l'utente si trova già su /login, /register o /
      if (typeof window !== 'undefined') {
        const currentPath = window.location.pathname;
        const isPublicPath =
          currentPath === '/' ||
          currentPath === '/login' ||
          currentPath === '/register';

        if (!isPublicPath) {
          window.location.replace('/login');
        }
      }

      return Promise.reject(refreshError);
    }

    if (newToken) {
      originalRequest.headers = originalRequest.headers || {};
      if (typeof originalRequest.headers.set === 'function') {
        originalRequest.headers.set('Authorization', `Bearer ${newToken}`);
      } else {
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
      }
      return apiClient(originalRequest);
    }

    return Promise.reject(error);
  }
);

export function isCanceledError(err: unknown): boolean {
  if (axios.isCancel(err)) return true;
  if (typeof err === 'object' && err !== null) {
    const maybeErr = err as { code?: string; name?: string };
    return (
      maybeErr.code === 'ERR_CANCELED' ||
      maybeErr.name === 'CanceledError' ||
      maybeErr.name === 'AbortError'
    );
  }
  return false;
}

export function getApiErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'object' && err !== null) {
    const maybeErr = err as {
      response?: {
        data?: {
          message?: string | string[];
          error?: { message?: string };
        };
      };
      message?: string;
    };
    const nestedError = maybeErr.response?.data?.error?.message;
    if (typeof nestedError === 'string' && nestedError.trim()) {
      return nestedError;
    }
    const apiMessage = maybeErr.response?.data?.message;
    if (Array.isArray(apiMessage) && apiMessage.length > 0) {
      return apiMessage.join(', ');
    }
    if (typeof apiMessage === 'string' && apiMessage.trim()) {
      return apiMessage;
    }
    if (typeof maybeErr.message === 'string' && maybeErr.message.trim()) {
      return maybeErr.message;
    }
  }
  return fallback;
}

