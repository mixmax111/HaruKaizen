import axios, {
  AxiosError,
  AxiosHeaders,
  InternalAxiosRequestConfig,
  create as createAxios,
} from 'axios';
import { API_BASE_URL } from '../config';
import {
  AUTH_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  getAuthStateMutationEpoch,
  setAuthTokensInStore,
  useAuthStore,
} from '../stores/authStore';
import {
  getStoredAccessToken,
  getStoredRefreshToken,
  normalizeAuthToken,
} from './secureTokenStorage';

export { AUTH_TOKEN_KEY, REFRESH_TOKEN_KEY };

interface ActiveRefreshState {
  epoch: number;
  promise: Promise<string | null>;
}

// Mutex condiviso per evitare collisioni nei refresh concorrenti, legato all'epoca auth corrente
let activeRefreshState: ActiveRefreshState | null = null;

export function resetApiAuthStateForTests(): void {
  activeRefreshState = null;
}

export const setAuthTokens = async (
  accessToken: string | null,
  refreshToken?: string | null,
): Promise<void> => {
  await setAuthTokensInStore(accessToken, refreshToken);
};

export const getAccessToken = async (): Promise<string | null> => {
  return getStoredAccessToken();
};

export const getRefreshToken = async (): Promise<string | null> => {
  return getStoredRefreshToken();
};

export const clearAuthTokens = async (): Promise<void> => {
  activeRefreshState = null;
  try {
    await useAuthStore.getState().logout();
  } catch (err) {
    console.warn('[API] Errore rimozione token di autenticazione:', err);
  }
};

export const apiClient = createAxios({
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

    const currentEpoch = getAuthStateMutationEpoch();
    if (!activeRefreshState || activeRefreshState.epoch !== currentEpoch) {
      const refreshStartEpoch = currentEpoch;
      let expectedMutationEpoch = refreshStartEpoch;
      const state: ActiveRefreshState = {
        epoch: refreshStartEpoch,
        promise: Promise.resolve(null),
      };
      activeRefreshState = state;

      state.promise = (async () => {
        try {
          const refreshToken = await getRefreshToken();
          if (getAuthStateMutationEpoch() !== refreshStartEpoch) {
            return null;
          }
          if (!refreshToken) {
            if (getAuthStateMutationEpoch() === refreshStartEpoch) {
              await clearAuthTokens();
            }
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

          // Se nel frattempo l'utente ha effettuato logout/nuovo login, interrompi senza resuscitare la sessione
          if (getAuthStateMutationEpoch() !== refreshStartEpoch) {
            return null;
          }

          const rawNewToken =
            refreshRes.data?.data?.accessToken ||
            refreshRes.data?.accessToken;
          const rawNewRefreshToken =
            refreshRes.data?.data?.refreshToken ||
            refreshRes.data?.refreshToken;

          const newToken = normalizeAuthToken(
            typeof rawNewToken === 'string' ? rawNewToken : null,
          );
          const newRefreshToken =
            normalizeAuthToken(
              typeof rawNewRefreshToken === 'string' ? rawNewRefreshToken : null,
            ) ?? undefined;

          if (newToken) {
            // Sincronizza subito l'epoca attesa con l'avvio di setAuthTokens così eventuali 401 concorrenti convergono qui
            const persistPromise = setAuthTokens(newToken, newRefreshToken);
            expectedMutationEpoch = getAuthStateMutationEpoch();
            state.epoch = expectedMutationEpoch;
            await persistPromise;

            if (getAuthStateMutationEpoch() !== expectedMutationEpoch) {
              return null;
            }
            return newToken;
          }

          if (getAuthStateMutationEpoch() === refreshStartEpoch) {
            await clearAuthTokens();
          }
          return null;
        } catch (err) {
          if (getAuthStateMutationEpoch() === expectedMutationEpoch) {
            await clearAuthTokens();
          }
          throw err;
        } finally {
          if (activeRefreshState === state) {
            activeRefreshState = null;
          }
        }
      })();
    }

    const refreshStateToAwait = activeRefreshState;
    try {
      const refreshedToken = await refreshStateToAwait.promise;
      if (refreshedToken && getAuthStateMutationEpoch() === refreshStateToAwait.epoch) {
        if (originalRequest.headers) {
          if (typeof originalRequest.headers.set === 'function') {
            originalRequest.headers.set('Authorization', `Bearer ${refreshedToken}`);
          } else {
            originalRequest.headers.Authorization = `Bearer ${refreshedToken}`;
          }
        } else {
          originalRequest.headers = AxiosHeaders.from({
            Authorization: `Bearer ${refreshedToken}`,
          }) as InternalAxiosRequestConfig['headers'];
        }
        return apiClient(originalRequest);
      }

      return Promise.reject(error);
    } catch (refreshErr) {
      return Promise.reject(refreshErr);
    }
  },
);

export default apiClient;
