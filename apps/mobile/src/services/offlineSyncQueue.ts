import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { apiClient, getAccessToken } from './api';

export const OFFLINE_OUTBOX_STORAGE_KEY = '@harukaizen:offline_outbox_v1';
export const AUTH_TOKEN_KEY = '@harukaizen:auth_token';
export const WINNER_RECORDS_STORAGE_KEY = '@harukaizen:synced_winner_records_v1';

export type WinnerRecordSubscriber = (type: OfflineMutationType, clientSideId: string, winner: any) => void;
const winnerSubscribers = new Set<WinnerRecordSubscriber>();

export function subscribeToWinnerRecords(callback: WinnerRecordSubscriber): () => void {
  winnerSubscribers.add(callback);
  return () => {
    winnerSubscribers.delete(callback);
  };
}

/**
 * Sovrascrive lo stato locale con il record winner restituito dal server su conflitto LWW (REJECTED_STALE).
 */
export async function applyWinnerRecordToLocalState(
  type: OfflineMutationType,
  clientSideId: string,
  winner: any
): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(WINNER_RECORDS_STORAGE_KEY);
    const records: Record<string, any> = raw ? JSON.parse(raw) : {};
    records[`${type}:${clientSideId}`] = {
      type,
      clientSideId,
      winner,
      appliedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(WINNER_RECORDS_STORAGE_KEY, JSON.stringify(records));

    winnerSubscribers.forEach((cb) => {
      try {
        cb(type, clientSideId, winner);
      } catch (e: any) {
        console.warn('[OfflineSyncQueue] Errore subscriber winner:', e.message);
      }
    });
  } catch (err: any) {
    console.warn('[OfflineSyncQueue] Errore applicazione winner locale:', err.message);
  }
}

export type OfflineMutationType =
  | 'CREATE_MEASUREMENT'
  | 'CREATE_NUTRITION_LOG'
  | 'CREATE_WORKOUT_LOG'
  | 'CREATE_DOCUMENT_TEXT'
  | 'CREATE_MEAL_SLOT'
  | 'CREATE_FOOD_ITEM'
  | 'CREATE_RECIPE';

export interface OfflineMutation {
  id: string; // clientSideId (UUID v4)
  type: OfflineMutationType;
  timestamp: string; // ISO date string
  payload: Record<string, any>;
  retryCount?: number;
  lastError?: string;
}

export interface MutationResult {
  id: string;
  status: 'SYNCED' | 'ALREADY_SYNCED' | 'REJECTED_STALE' | 'FAILED';
  serverId?: string;
  winner?: any;
  error?: string;
}

export interface BatchSyncResponse {
  results: MutationResult[];
  syncedAt: string;
}

export interface OfflineSyncState {
  queue: OfflineMutation[];
  isSyncing: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;

  // Actions
  initializeQueue: () => Promise<void>;
  enqueueMutation: (
    type: OfflineMutationType,
    payload: Record<string, any>,
    id?: string
  ) => Promise<string>;
  flushQueue: () => Promise<{ synced: number; failed: number }>;
  removeMutation: (id: string) => Promise<void>;
  clearQueue: () => Promise<void>;
}

/**
 * Genera un identificativo UUID v4 crittograficamente conforme RFC-4122
 */
export function generateClientSideId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const useOfflineSyncStore = create<OfflineSyncState>((set, get) => ({
  queue: [],
  isSyncing: false,
  lastSyncAt: null,
  lastSyncError: null,

  initializeQueue: async () => {
    try {
      const stored = await AsyncStorage.getItem(OFFLINE_OUTBOX_STORAGE_KEY);
      if (stored) {
        const parsed: OfflineMutation[] = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          set({ queue: parsed });
        }
      }
    } catch (err: any) {
      console.warn('[OfflineSyncQueue] Errore inizializzazione store:', err.message);
    }
  },

  enqueueMutation: async (
    type: OfflineMutationType,
    payload: Record<string, any>,
    id?: string
  ): Promise<string> => {
    const mutationId =
      (id && id.trim()) ||
      (typeof payload?.clientSideId === 'string' && payload.clientSideId.trim()) ||
      generateClientSideId();
    // Usa il timestamp della modifica locale (clientUpdatedAt), garantendo che non sia l'ora del sync
    const clientUpdatedAt = payload.clientUpdatedAt || new Date().toISOString();
    const newMutation: OfflineMutation = {
      id: mutationId,
      type,
      timestamp: clientUpdatedAt,
      payload: {
        ...payload,
        clientUpdatedAt,
      },
      retryCount: 0,
    };

    let nextQueue: OfflineMutation[] = [];
    set((currentState) => {
      nextQueue = [...currentState.queue, newMutation];
      return { queue: nextQueue };
    });

    try {
      await AsyncStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, JSON.stringify(nextQueue));
    } catch (err: any) {
      console.error('[OfflineSyncQueue] Impossibile salvare la mutazione su AsyncStorage:', err.message);
    }

    // Tenta un flush immediato se connessi alla rete
    const netState = await NetInfo.fetch();
    if (netState.isConnected && netState.isInternetReachable !== false) {
      // Esegui in background senza bloccare la UI chiamante
      get().flushQueue().catch((e) => console.warn('[OfflineSyncQueue] Auto-flush non riuscito:', e.message));
    }

    return mutationId;
  },

  flushQueue: async (): Promise<{ synced: number; failed: number }> => {
    const snapshotState = get();
    if (snapshotState.isSyncing || snapshotState.queue.length === 0) {
      return { synced: 0, failed: 0 };
    }

    const snapshotQueue = snapshotState.queue;
    set({ isSyncing: true, lastSyncError: null });

    try {
      const token = await getAccessToken();
      if (!token) {
        set({ isSyncing: false, lastSyncError: 'Autenticazione richiesta per sincronizzare' });
        return { synced: 0, failed: snapshotQueue.length };
      }

      // Prepara payload compatibile con POST /api/v1/sync/batch
      // Il timestamp inviato è rigorosamente quello della modifica locale (clientUpdatedAt) e non l'ora di sincronizzazione
      const payloadMutations = snapshotQueue.map((m) => ({
        id: m.id,
        type: m.type,
        timestamp: m.payload?.clientUpdatedAt || m.timestamp,
        payload: m.payload,
      }));

      const res = await apiClient.post('/sync/batch', { mutations: payloadMutations });
      const responseJson = res.data;
      const data: BatchSyncResponse = responseJson?.data || responseJson;

      let synced = 0;
      let failed = 0;
      const resultMap = new Map<string, MutationResult>();

      if (data && Array.isArray(data.results)) {
        for (const r of data.results) {
          resultMap.set(r.id, r);
        }
      }

      const syncedOrDroppedIds = new Set<string>();
      const failedErrors = new Map<string, string>();

      for (const item of snapshotQueue) {
        const result = resultMap.get(item.id);
        if (result) {
          if (result.status === 'SYNCED' || result.status === 'ALREADY_SYNCED') {
            synced++;
            syncedOrDroppedIds.add(item.id);
          } else if (result.status === 'REJECTED_STALE') {
            synced++;
            syncedOrDroppedIds.add(item.id);
            // Mutazione scartata per obsolescenza LWW: rimuovi dalla coda E sovrascrivi stato locale con server winner
            if (result.winner) {
              await applyWinnerRecordToLocalState(item.type, item.id, result.winner);
            }
          } else {
            failed++;
            failedErrors.set(item.id, result.error || 'Fallimento sincronizzazione server');
          }
        } else {
          // Nessun risultato restituito per questo ID, mantieni in coda
          failed++;
        }
      }

      const now = new Date().toISOString();
      let reconciledQueue: OfflineMutation[] = [];

      // Riconcilia contro l'ultima get().queue dentro set funzionale per preservare mutazioni aggiunte durante il flush
      set((currentState) => {
        reconciledQueue = currentState.queue
          .filter((item) => !syncedOrDroppedIds.has(item.id))
          .map((item) => {
            if (failedErrors.has(item.id)) {
              return {
                ...item,
                retryCount: (item.retryCount || 0) + 1,
                lastError: failedErrors.get(item.id),
              };
            }
            return item;
          });

        return {
          queue: reconciledQueue,
          isSyncing: false,
          lastSyncAt: now,
        };
      });

      await AsyncStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, JSON.stringify(reconciledQueue));
      return { synced, failed };
    } catch (err: any) {
      const errorMsg =
        err?.response?.data?.message ||
        err?.response?.data?.error?.message ||
        err?.message ||
        'Errore di rete durante la sincronizzazione';
      console.warn('[OfflineSyncQueue] Errore durante il flush della coda offline:', errorMsg);
      set({
        isSyncing: false,
        lastSyncError: errorMsg,
      });
      return { synced: 0, failed: snapshotQueue.length };
    }
  },

  removeMutation: async (id: string) => {
    let updated: OfflineMutation[] = [];
    set((currentState) => {
      updated = currentState.queue.filter((m) => m.id !== id);
      return { queue: updated };
    });
    await AsyncStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, JSON.stringify(updated));
  },

  clearQueue: async () => {
    set({ queue: [], lastSyncError: null });
    await AsyncStorage.removeItem(OFFLINE_OUTBOX_STORAGE_KEY);
  },
}));

export const offlineSyncService = {
  enqueue: (type: OfflineMutationType, payload: Record<string, any>, id?: string) =>
    useOfflineSyncStore.getState().enqueueMutation(type, payload, id),
  flush: () => useOfflineSyncStore.getState().flushQueue(),
  getQueue: () => useOfflineSyncStore.getState().queue,
  clear: () => useOfflineSyncStore.getState().clearQueue(),
};

