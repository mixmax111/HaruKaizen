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
  getSettledAuthSessionEpoch,
  resetAuthStoreForTests,
  setAuthTokensInStore,
  setRefreshedAuthTokensInStore,
  useAuthStore,
} from '../stores/authStore';
import {
  getStoredAccessToken,
  getStoredRefreshToken,
  getTokenStorageMutationEpoch,
  hasPendingTokenStorageMutation,
  normalizeAuthToken,
} from './secureTokenStorage';

export { AUTH_TOKEN_KEY, REFRESH_TOKEN_KEY };

interface ActiveRefreshState {
  epoch: number;
  sessionEpoch: number;
  promise: Promise<string | null>;
}

type AuthStampedRequestConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
  _authSessionEpoch?: number | null;
};

// Mutex condiviso per evitare collisioni nei refresh concorrenti, legato all'epoca auth e sessione corrente
let activeRefreshState: ActiveRefreshState | null = null;

export function resetApiAuthStateForTests(): void {
  activeRefreshState = null;
  resetAuthStoreForTests();
}

function setAuthorizationHeader(
  config: InternalAxiosRequestConfig,
  token: string,
): void {
  const bearer = `Bearer ${token}`;
  if (config.headers) {
    if (typeof config.headers.set === 'function') {
      config.headers.set('Authorization', bearer);
    } else {
      config.headers.Authorization = bearer;
    }
  } else {
    config.headers = AxiosHeaders.from({
      Authorization: bearer,
    }) as InternalAxiosRequestConfig['headers'];
  }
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

export const LOGOUT_REVOCATION_TIMEOUT_MS = 3000;

export const clearAuthTokens = async (): Promise<void> => {
  activeRefreshState = null;
  try {
    await useAuthStore.getState().logout();
  } catch (err) {
    console.warn('[API] Errore rimozione token di autenticazione:', err);
  }
};

/**
 * Revoca il refresh token salvato sul server in modalità CLOUD_PAIRED prima di pulire le credenziali locali.
 * Usa un timeout breve ed è sempre protetta da try/catch così il logout offline non fallisce mai.
 */
export const revokeServerSession = async (
  refreshTokenOverride?: string | null,
): Promise<void> => {
  if (useAuthStore.getState().appMode !== 'CLOUD_PAIRED') {
    return;
  }

  try {
    const storedRefreshToken = await getRefreshToken();
    const refreshToken =
      normalizeAuthToken(storedRefreshToken) ??
      normalizeAuthToken(refreshTokenOverride) ??
      normalizeAuthToken(useAuthStore.getState().refreshToken);

    await apiClient.post(
      '/auth/logout',
      refreshToken ? { refreshToken } : {},
      { timeout: LOGOUT_REVOCATION_TIMEOUT_MS },
    );
  } catch (err) {
    console.warn('[API] Revoca sessione server ignorata (offline o timeout):', err);
  }
};

/**
 * Logout completo (NEW-02): in CLOUD_PAIRED legge sempre il refreshToken salvato, invia
 * POST /auth/logout con { refreshToken } e timeout breve prima di chiamare clearAuthTokens().
 */
export const logoutSession = async (
  refreshTokenOverride?: string | null,
): Promise<void> => {
  try {
    await revokeServerSession(refreshTokenOverride);
  } finally {
    await clearAuthTokens();
  }
};

/**
 * Passaggio sicuro da CLOUD_PAIRED a STANDALONE: revoca il refresh token sul server prima
 * di eliminare i token locali e passare in modalità locale.
 */
export const disconnectSessionToStandalone = async (options?: {
  clearPairingIdentity?: boolean;
}): Promise<void> => {
  try {
    await revokeServerSession();
  } finally {
    activeRefreshState = null;
    await useAuthStore.getState().disconnectToStandalone(options);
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

// Interceptor Richiesta: inietta Bearer Token, timbra la sessione consolidata e allinea baseURL dinamico
apiClient.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    config.baseURL = API_BASE_URL;

    const stampedConfig = config as AuthStampedRequestConfig;
    const isRetry = Boolean(stampedConfig._retry);
    if (isRetry) {
      return config;
    }

    const dispatchSessionEpoch = getSettledAuthSessionEpoch();
    const token = await getAccessToken();
    const settledAfterRead = getSettledAuthSessionEpoch();

    stampedConfig._authSessionEpoch =
      dispatchSessionEpoch !== null && dispatchSessionEpoch === settledAfterRead
        ? dispatchSessionEpoch
        : null;

    if (token && stampedConfig._authSessionEpoch !== null) {
      setAuthorizationHeader(config, token);
    }
    return config;
  },
  (error) => Promise.reject(error),
);

// Interceptor Risposta: Refresh Mutex & Anti-Loop Protection
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as AuthStampedRequestConfig | undefined;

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

    const currentSessionEpoch = getSettledAuthSessionEpoch();
    const requestSessionEpoch = originalRequest._authSessionEpoch;

    // Interrompi subito se è in corso una transizione di sessione o se la richiesta appartiene
    // a una sessione precedente o non consolidata
    if (
      currentSessionEpoch === null ||
      (requestSessionEpoch !== undefined && requestSessionEpoch !== currentSessionEpoch)
    ) {
      return Promise.reject(error);
    }

    const currentEpoch = getAuthStateMutationEpoch();
    let refreshStateToAwait: ActiveRefreshState;

    if (
      activeRefreshState !== null &&
      activeRefreshState.epoch === currentEpoch &&
      activeRefreshState.sessionEpoch === currentSessionEpoch
    ) {
      refreshStateToAwait = activeRefreshState;
    } else {
      if (hasPendingTokenStorageMutation()) {
        return Promise.reject(error);
      }

      const refreshStartEpoch = currentEpoch;
      const refreshStartSessionEpoch = currentSessionEpoch;
      const refreshStartStorageEpoch = getTokenStorageMutationEpoch();
      let expectedMutationEpoch = refreshStartEpoch;
      let expectedStorageEpoch = refreshStartStorageEpoch;

      const state: ActiveRefreshState = {
        epoch: refreshStartEpoch,
        sessionEpoch: refreshStartSessionEpoch,
        promise: Promise.resolve(null),
      };
      activeRefreshState = state;
      refreshStateToAwait = state;

      state.promise = (async () => {
        try {
          const refreshToken = await getRefreshToken();
          if (
            getAuthStateMutationEpoch() !== refreshStartEpoch ||
            getSettledAuthSessionEpoch() !== refreshStartSessionEpoch ||
            getTokenStorageMutationEpoch() !== refreshStartStorageEpoch ||
            hasPendingTokenStorageMutation()
          ) {
            return null;
          }
          if (!refreshToken) {
            if (
              getAuthStateMutationEpoch() === refreshStartEpoch &&
              getSettledAuthSessionEpoch() === refreshStartSessionEpoch &&
              getTokenStorageMutationEpoch() === refreshStartStorageEpoch &&
              !hasPendingTokenStorageMutation()
            ) {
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

          // Se nel frattempo l'utente ha avviato logout/nuovo login o una mutazione storage diretta,
          // interrompi senza resuscitare o sovrascrivere la sessione
          if (
            getAuthStateMutationEpoch() !== refreshStartEpoch ||
            getSettledAuthSessionEpoch() !== refreshStartSessionEpoch ||
            getTokenStorageMutationEpoch() !== refreshStartStorageEpoch ||
            hasPendingTokenStorageMutation()
          ) {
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
            // Sincronizza l'epoca attesa senza incrementare authSessionEpoch così eventuali 401
            // concorrenti della stessa sessione convergono qui (Attack 3C)
            const persistPromise = setRefreshedAuthTokensInStore(newToken, newRefreshToken);
            expectedMutationEpoch = getAuthStateMutationEpoch();
            expectedStorageEpoch = getTokenStorageMutationEpoch();
            state.epoch = expectedMutationEpoch;
            await persistPromise;

            if (
              getAuthStateMutationEpoch() !== expectedMutationEpoch ||
              getSettledAuthSessionEpoch() !== refreshStartSessionEpoch ||
              getTokenStorageMutationEpoch() !== expectedStorageEpoch ||
              hasPendingTokenStorageMutation()
            ) {
              return null;
            }
            return newToken;
          }

          if (
            getAuthStateMutationEpoch() === refreshStartEpoch &&
            getSettledAuthSessionEpoch() === refreshStartSessionEpoch &&
            getTokenStorageMutationEpoch() === refreshStartStorageEpoch &&
            !hasPendingTokenStorageMutation()
          ) {
            await clearAuthTokens();
          }
          return null;
        } catch (err) {
          if (
            getAuthStateMutationEpoch() === expectedMutationEpoch &&
            getSettledAuthSessionEpoch() === refreshStartSessionEpoch &&
            getTokenStorageMutationEpoch() === expectedStorageEpoch &&
            !hasPendingTokenStorageMutation()
          ) {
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

    try {
      const refreshedToken = await refreshStateToAwait.promise;
      if (
        refreshedToken &&
        getAuthStateMutationEpoch() === refreshStateToAwait.epoch &&
        getSettledAuthSessionEpoch() === refreshStateToAwait.sessionEpoch &&
        !hasPendingTokenStorageMutation()
      ) {
        setAuthorizationHeader(originalRequest, refreshedToken);
        return apiClient(originalRequest);
      }

      return Promise.reject(error);
    } catch (refreshErr) {
      return Promise.reject(refreshErr);
    }
  },
);

export default apiClient;
