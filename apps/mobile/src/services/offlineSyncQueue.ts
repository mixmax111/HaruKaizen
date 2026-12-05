import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { AUTH_TOKEN_KEY, apiClient, getAccessToken } from './api';
import { generateUuid } from '../utils/uuid';
import { isDatabaseInitialized } from '../db/client';
import {
  clearOutbox,
  enqueueOutboxMutation,
  markOutboxFailed,
  markOutboxSynced,
} from '../db/repositories/outboxRepository';
import { setSyncState } from '../db/repositories/syncStateRepository';

export const OFFLINE_OUTBOX_STORAGE_KEY = '@harukaizen:offline_outbox_v1';
export { AUTH_TOKEN_KEY };
export const WINNER_RECORDS_STORAGE_KEY = '@harukaizen:synced_winner_records_v1';
export const SYNC_PULL_CURSOR_KEY = '@harukaizen:sync_pull_cursor';
export const PULLED_SNAPSHOT_STORAGE_KEY = '@harukaizen:pulled_snapshot';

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
    if (isDatabaseInitialized()) {
      try {
        setSyncState('synced_winner_records_v1', JSON.stringify(records));
      } catch {
        // ignore SQLite mirror errors in non-initialized contexts
      }
    }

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
  | 'UPDATE_SETTINGS'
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

export interface PulledSnapshot {
  measurements: any[];
  workoutPlans: any[];
  workoutLogs: any[];
  mealSlots: any[];
  foodItems: any[];
  recipes: any[];
  nutritionLogs: any[];
  settings: Record<string, any> | null;
}

export interface PullSyncChangesPayload {
  measurements?: any[];
  workoutPlans?: any[];
  workoutLogs?: any[];
  mealSlots?: any[];
  foodItems?: any[];
  recipes?: any[];
  nutritionLogs?: any[];
  settings?: Record<string, any> | null;
}

export interface PullSyncResponse {
  serverTimestamp: string;
  changes: PullSyncChangesPayload;
}

export interface PullSyncResult {
  updated: number;
  deleted: number;
  serverTimestamp: string | null;
}

export interface SyncAllResult {
  push: { synced: number; failed: number };
  pull: PullSyncResult;
}

export const EMPTY_PULLED_SNAPSHOT: PulledSnapshot = {
  measurements: [],
  workoutPlans: [],
  workoutLogs: [],
  mealSlots: [],
  foodItems: [],
  recipes: [],
  nutritionLogs: [],
  settings: null,
};

function createEmptySnapshot(): PulledSnapshot {
  return {
    measurements: [],
    workoutPlans: [],
    workoutLogs: [],
    mealSlots: [],
    foodItems: [],
    recipes: [],
    nutritionLogs: [],
    settings: null,
  };
}

function getRecordKey(item: any): string | null {
  if (!item || typeof item !== 'object') return null;
  if (item.id !== undefined && item.id !== null && String(item.id).trim() !== '') {
    return `id:${String(item.id)}`;
  }
  if (item.clientSideId !== undefined && item.clientSideId !== null && String(item.clientSideId).trim() !== '') {
    return `cid:${String(item.clientSideId)}`;
  }
  return null;
}

function mergeSnapshotCollection(
  existing: any[],
  incoming: any[],
  isInitialPull: boolean
): { items: any[]; updated: number; deleted: number } {
  const map = new Map<string, any>();

  if (!isInitialPull && Array.isArray(existing)) {
    for (const item of existing) {
      const key = getRecordKey(item);
      if (key) {
        map.set(key, item);
      }
    }
  }

  let updated = 0;
  let deleted = 0;

  if (Array.isArray(incoming)) {
    for (const item of incoming) {
      const key = getRecordKey(item);
      if (!key) continue;

      // Controlla anche eventuale corrispondenza per clientSideId se arriva un id server nuovo
      let matchedKey = key;
      if (!map.has(matchedKey) && item.clientSideId) {
        const cidKey = `cid:${String(item.clientSideId)}`;
        if (map.has(cidKey)) {
          map.delete(cidKey);
        }
      }

      if (item.deletedAt !== null && item.deletedAt !== undefined) {
        if (map.has(matchedKey)) {
          map.delete(matchedKey);
        }
        deleted++;
      } else {
        map.set(matchedKey, item);
        updated++;
      }
    }
  }

  return {
    items: Array.from(map.values()),
    updated,
    deleted,
  };
}

export interface OfflineSyncState {
  queue: OfflineMutation[];
  isSyncing: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  lastPulledAt: string | null;
  isPulling: boolean;
  pulledSnapshot: PulledSnapshot;

  // Actions
  initializeQueue: () => Promise<void>;
  enqueueMutation: (
    type: OfflineMutationType,
    payload: Record<string, any>,
    id?: string
  ) => Promise<string>;
  flushQueue: () => Promise<{ synced: number; failed: number }>;
  pullSyncChanges: () => Promise<PullSyncResult>;
  syncAll: () => Promise<SyncAllResult>;
  removeMutation: (id: string) => Promise<void>;
  clearQueue: () => Promise<void>;
}

/**
 * Genera un identificativo UUID v4 crittograficamente conforme RFC-4122
 */
export function generateClientSideId(): string {
  return generateUuid();
}

export const useOfflineSyncStore = create<OfflineSyncState>((set, get) => ({
  queue: [],
  isSyncing: false,
  lastSyncAt: null,
  lastSyncError: null,
  lastPulledAt: null,
  isPulling: false,
  pulledSnapshot: createEmptySnapshot(),

  initializeQueue: async () => {
    try {
      const [storedQueue, storedCursor, storedSnapshot] = await Promise.all([
        AsyncStorage.getItem(OFFLINE_OUTBOX_STORAGE_KEY),
        AsyncStorage.getItem(SYNC_PULL_CURSOR_KEY),
        AsyncStorage.getItem(PULLED_SNAPSHOT_STORAGE_KEY),
      ]);

      const nextState: Partial<OfflineSyncState> = {};

      if (storedQueue) {
        const parsed: OfflineMutation[] = JSON.parse(storedQueue);
        if (Array.isArray(parsed)) {
          nextState.queue = parsed;
        }
      }

      if (storedCursor && storedCursor.trim() !== '') {
        nextState.lastPulledAt = storedCursor;
      }

      if (storedSnapshot) {
        const parsedSnapshot = JSON.parse(storedSnapshot);
        if (parsedSnapshot && typeof parsedSnapshot === 'object') {
          nextState.pulledSnapshot = {
            ...createEmptySnapshot(),
            ...parsedSnapshot,
          };
        }
      }

      if (Object.keys(nextState).length > 0) {
        set(nextState);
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
      if (isDatabaseInitialized()) {
        enqueueOutboxMutation({
          id: mutationId,
          clientSideId: mutationId,
          mutationType: type,
          payload: newMutation.payload,
          clientUpdatedAt,
        });
      }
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
      if (isDatabaseInitialized()) {
        try {
          for (const syncedId of syncedOrDroppedIds) {
            markOutboxSynced(syncedId);
          }
          for (const [failedId, errorText] of failedErrors.entries()) {
            markOutboxFailed(failedId, errorText);
          }
        } catch {
          // ignore SQLite mirror failure
        }
      }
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

  pullSyncChanges: async (): Promise<PullSyncResult> => {
    const state = get();
    if (state.isPulling) {
      return { updated: 0, deleted: 0, serverTimestamp: state.lastPulledAt };
    }

    set({ isPulling: true, lastSyncError: null });

    try {
      const token = await getAccessToken();
      if (!token) {
        set({
          isPulling: false,
          lastSyncError: 'Autenticazione richiesta per scaricare gli aggiornamenti',
        });
        return { updated: 0, deleted: 0, serverTimestamp: get().lastPulledAt };
      }

      const cursor = get().lastPulledAt;
      const isInitialPull = !cursor;

      const res = cursor
        ? await apiClient.get('/sync/pull', { params: { since: cursor } })
        : await apiClient.get('/sync/pull');

      const raw = res?.data;
      const data: PullSyncResponse =
        raw && typeof raw === 'object' && raw.data && (raw.data.serverTimestamp || raw.data.changes)
          ? raw.data
          : raw;

      const changes: PullSyncChangesPayload = data?.changes || {};
      const nextCursor = data?.serverTimestamp || new Date().toISOString();

      let totalUpdated = 0;
      let totalDeleted = 0;
      let nextSnapshot = createEmptySnapshot();

      set((currentState) => {
        const prev = currentState.pulledSnapshot || createEmptySnapshot();

        const measurementsRes = mergeSnapshotCollection(
          prev.measurements,
          changes.measurements || [],
          isInitialPull
        );
        const workoutPlansRes = mergeSnapshotCollection(
          prev.workoutPlans,
          changes.workoutPlans || [],
          isInitialPull
        );
        const workoutLogsRes = mergeSnapshotCollection(
          prev.workoutLogs,
          changes.workoutLogs || [],
          isInitialPull
        );
        const mealSlotsRes = mergeSnapshotCollection(
          prev.mealSlots,
          changes.mealSlots || [],
          isInitialPull
        );
        const foodItemsRes = mergeSnapshotCollection(
          prev.foodItems,
          changes.foodItems || [],
          isInitialPull
        );
        const recipesRes = mergeSnapshotCollection(
          prev.recipes,
          changes.recipes || [],
          isInitialPull
        );
        const nutritionLogsRes = mergeSnapshotCollection(
          prev.nutritionLogs,
          changes.nutritionLogs || [],
          isInitialPull
        );

        let nextSettings = isInitialPull ? null : prev.settings;
        if (changes.settings !== undefined) {
          if (changes.settings && typeof changes.settings === 'object') {
            if ((changes.settings as any).deletedAt) {
              nextSettings = null;
              totalDeleted++;
            } else {
              nextSettings = changes.settings;
              totalUpdated++;
            }
          } else if (isInitialPull && changes.settings === null) {
            nextSettings = null;
          }
        }

        totalUpdated +=
          measurementsRes.updated +
          workoutPlansRes.updated +
          workoutLogsRes.updated +
          mealSlotsRes.updated +
          foodItemsRes.updated +
          recipesRes.updated +
          nutritionLogsRes.updated;

        totalDeleted +=
          measurementsRes.deleted +
          workoutPlansRes.deleted +
          workoutLogsRes.deleted +
          mealSlotsRes.deleted +
          foodItemsRes.deleted +
          recipesRes.deleted +
          nutritionLogsRes.deleted;

        nextSnapshot = {
          measurements: measurementsRes.items,
          workoutPlans: workoutPlansRes.items,
          workoutLogs: workoutLogsRes.items,
          mealSlots: mealSlotsRes.items,
          foodItems: foodItemsRes.items,
          recipes: recipesRes.items,
          nutritionLogs: nutritionLogsRes.items,
          settings: nextSettings,
        };

        return {
          pulledSnapshot: nextSnapshot,
          lastPulledAt: nextCursor,
          isPulling: false,
          lastSyncAt: new Date().toISOString(),
        };
      });

      await Promise.all([
        AsyncStorage.setItem(SYNC_PULL_CURSOR_KEY, nextCursor),
        AsyncStorage.setItem(PULLED_SNAPSHOT_STORAGE_KEY, JSON.stringify(nextSnapshot)),
      ]);
      if (isDatabaseInitialized()) {
        try {
          setSyncState('last_pulled_at', nextCursor);
          setSyncState('pulled_snapshot_v1', JSON.stringify(nextSnapshot));
        } catch {
          // ignore SQLite mirror failure
        }
      }

      return {
        updated: totalUpdated,
        deleted: totalDeleted,
        serverTimestamp: nextCursor,
      };
    } catch (err: any) {
      const errorMsg =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'Errore di rete durante il download degli aggiornamenti';
      console.warn('[OfflineSyncQueue] Errore durante pullSyncChanges:', errorMsg);
      set({
        isPulling: false,
        lastSyncError: errorMsg,
      });
      return { updated: 0, deleted: 0, serverTimestamp: get().lastPulledAt };
    }
  },

  syncAll: async (): Promise<SyncAllResult> => {
    const push = await get().flushQueue();
    const pull = await get().pullSyncChanges();
    return { push, pull };
  },

  removeMutation: async (id: string) => {
    let updated: OfflineMutation[] = [];
    set((currentState) => {
      updated = currentState.queue.filter((m) => m.id !== id);
      return { queue: updated };
    });
    await AsyncStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, JSON.stringify(updated));
    if (isDatabaseInitialized()) {
      try {
        markOutboxSynced(id);
      } catch {
        // ignore SQLite mirror failure
      }
    }
  },

  clearQueue: async () => {
    set({ queue: [], lastSyncError: null });
    await AsyncStorage.removeItem(OFFLINE_OUTBOX_STORAGE_KEY);
    if (isDatabaseInitialized()) {
      try {
        clearOutbox();
      } catch {
        // ignore SQLite mirror failure
      }
    }
  },
}));

export const offlineSyncService = {
  enqueue: (type: OfflineMutationType, payload: Record<string, any>, id?: string) =>
    useOfflineSyncStore.getState().enqueueMutation(type, payload, id),
  flush: () => useOfflineSyncStore.getState().flushQueue(),
  pull: () => useOfflineSyncStore.getState().pullSyncChanges(),
  syncAll: () => useOfflineSyncStore.getState().syncAll(),
  getSnapshot: () => useOfflineSyncStore.getState().pulledSnapshot,
  getQueue: () => useOfflineSyncStore.getState().queue,
  clear: () => useOfflineSyncStore.getState().clearQueue(),
};

