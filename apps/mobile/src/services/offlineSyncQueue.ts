import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { AUTH_TOKEN_KEY, apiClient, getAccessToken } from './api';
import { generateUuid } from '../utils/uuid';
import { type SQLiteExecutor, getDatabase, isDatabaseInitialized } from '../db/client';
import {
  clearOutbox,
  enqueueOutboxMutation,
  markOutboxFailed,
  markOutboxSynced,
} from '../db/repositories/outboxRepository';
import { setSyncState } from '../db/repositories/syncStateRepository';
import {
  buildSettingsSyncPayload,
  getSettings,
  markSettingsSynced,
  upsertSettingsFromServer,
} from '../db/repositories/settingsRepository';
import {
  buildProfileSyncPayload,
  getProfile,
  markProfileSynced,
  upsertProfileFromServer,
} from '../db/repositories/profileRepository';
import {
  listUnsyncedMealSlots,
  markMealSlotSynced,
  upsertMealSlotsFromServer,
} from '../db/repositories/mealSlotRepository';
import {
  listUnsyncedFoods,
  markFoodSynced,
  upsertFoodItemFromServer,
} from '../db/repositories/foodRepository';
import {
  buildFavoriteFoodSyncPayload,
  listUnsyncedFavoriteFoods,
  markFavoriteFoodSynced,
  resolveFavoriteFoodSyncPayload,
  upsertFavoriteFoodFromServer,
} from '../db/repositories/favoriteFoodRepository';
import {
  buildAdaptiveCheckInSyncPayload,
  listUnsyncedAdaptiveCheckIns,
  markAdaptiveCheckInSynced,
  upsertAdaptiveCheckInFromServer,
} from '../db/repositories/adaptiveCheckInRepository';
import {
  listUnsyncedRecipes,
  markRecipeSynced,
  upsertRecipeFromServer,
} from '../db/repositories/recipeRepository';
import {
  listUnsyncedNutritionLogs,
  markNutritionLogSynced,
  upsertNutritionLogFromServer,
} from '../db/repositories/nutritionLogRepository';
import {
  listUnsyncedHydrationLogs,
  markHydrationLogSynced,
  upsertHydrationLogFromServer,
} from '../db/repositories/hydrationRepository';
import {
  listUnsyncedWorkoutLogs,
  listUnsyncedWorkoutPlans,
  markWorkoutLogSynced,
  markWorkoutPlanSynced,
  upsertWorkoutLogFromServer,
  upsertWorkoutPlanFromServer,
} from '../db/repositories/workoutRepository';
import {
  listUnsyncedMuscleThresholds,
  markMuscleThresholdSynced,
  upsertMuscleThresholdFromServer,
} from '../db/repositories/muscleVolumeRepository';
import {
  listUnsyncedMeasurements,
  markMeasurementSynced,
  upsertMeasurementFromServer,
} from '../db/repositories/measurementRepository';
import {
  listPendingProgressMedia,
  markProgressMediaSynced,
  upsertProgressMediaFromServer,
} from '../db/repositories/progressMediaRepository';

export const OFFLINE_OUTBOX_STORAGE_KEY = '@harukaizen:offline_outbox_v1';
export { AUTH_TOKEN_KEY };
export const WINNER_RECORDS_STORAGE_KEY = '@harukaizen:synced_winner_records_v1';
export const SYNC_PULL_CURSOR_KEY = '@harukaizen:sync_pull_cursor';
export const PULLED_SNAPSHOT_STORAGE_KEY = '@harukaizen:pulled_snapshot';

const BATCH_CHUNK_SIZE = 50;

export type WinnerRecordSubscriber = (
  type: OfflineMutationType,
  clientSideId: string,
  winner: any,
) => void;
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
  winner: any,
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
        applySingleWinnerToSqlite(type, winner, getDatabase());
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

function applySingleWinnerToSqlite(
  type: OfflineMutationType,
  winner: any,
  db: SQLiteExecutor,
): void {
  if (!winner || typeof winner !== 'object') return;
  switch (type) {
    case 'UPDATE_SETTINGS':
      upsertSettingsFromServer(winner, db);
      break;
    case 'UPDATE_PROFILE':
      upsertProfileFromServer(winner, db);
      break;
    case 'CREATE_MEAL_SLOT':
      upsertMealSlotsFromServer([winner], db);
      break;
    case 'CREATE_FOOD_ITEM':
      upsertFoodItemFromServer(winner, db);
      break;
    case 'TOGGLE_FAVORITE_FOOD':
      upsertFavoriteFoodFromServer(winner, db);
      break;
    case 'CREATE_RECIPE':
      upsertRecipeFromServer(winner, db);
      break;
    case 'CREATE_NUTRITION_LOG':
      upsertNutritionLogFromServer(winner, db);
      break;
    case 'CREATE_HYDRATION_LOG':
      upsertHydrationLogFromServer(winner, db);
      break;
    case 'CREATE_WORKOUT_PLAN':
    case 'UPDATE_WORKOUT_PLAN':
      upsertWorkoutPlanFromServer(winner, db);
      break;
    case 'CREATE_WORKOUT_LOG':
      upsertWorkoutLogFromServer(winner, db);
      break;
    case 'CREATE_MEASUREMENT':
      upsertMeasurementFromServer(winner, db);
      break;
    case 'CREATE_ADAPTIVE_CHECKIN':
      upsertAdaptiveCheckInFromServer(winner, db);
      break;
    case 'UPSERT_MUSCLE_THRESHOLD':
      upsertMuscleThresholdFromServer(winner, db);
      break;
    default:
      break;
  }
}

export type OfflineMutationType =
  | 'UPDATE_SETTINGS'
  | 'UPDATE_PROFILE'
  | 'CREATE_MEASUREMENT'
  | 'CREATE_NUTRITION_LOG'
  | 'CREATE_HYDRATION_LOG'
  | 'CREATE_WORKOUT_LOG'
  | 'CREATE_WORKOUT_PLAN'
  | 'UPDATE_WORKOUT_PLAN'
  | 'CREATE_DOCUMENT_TEXT'
  | 'CREATE_MEAL_SLOT'
  | 'CREATE_FOOD_ITEM'
  | 'CREATE_RECIPE'
  | 'TOGGLE_FAVORITE_FOOD'
  | 'CREATE_ADAPTIVE_CHECKIN'
  | 'UPSERT_MUSCLE_THRESHOLD'
  | 'DELETE_RECORD';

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
  hydrationLogs?: any[];
  settings: Record<string, any> | null;
  userProfile?: Record<string, any> | null;
  progressMedia?: any[];
  favoriteFoods?: any[];
  adaptiveCheckIns?: any[];
  muscleVolumeThresholds?: unknown[];
}

export interface PullSyncChangesPayload {
  measurements?: any[];
  workoutPlans?: any[];
  workoutLogs?: any[];
  mealSlots?: any[];
  foodItems?: any[];
  recipes?: any[];
  nutritionLogs?: any[];
  hydrationLogs?: any[];
  settings?: Record<string, any> | null;
  userProfile?: Record<string, any> | null;
  progressMedia?: any[];
  favoriteFoods?: any[];
  adaptiveCheckIns?: any[];
  muscleVolumeThresholds?: unknown[];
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

export interface MergeStandaloneResult {
  enqueued: number;
  pushed: number;
  failed: number;
  mediaUploaded: number;
  mediaFailed: number;
  pulled: PullSyncResult;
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

export function getMutationOrderWeight(type: OfflineMutationType): number {
  switch (type) {
    case 'UPDATE_SETTINGS':
    case 'UPDATE_PROFILE':
      return 0;
    case 'CREATE_MEAL_SLOT':
    case 'CREATE_FOOD_ITEM':
    case 'UPSERT_MUSCLE_THRESHOLD':
      return 1;
    case 'CREATE_RECIPE':
    case 'TOGGLE_FAVORITE_FOOD':
      return 2;
    case 'CREATE_NUTRITION_LOG':
    case 'CREATE_HYDRATION_LOG':
      return 3;
    case 'CREATE_WORKOUT_PLAN':
    case 'UPDATE_WORKOUT_PLAN':
      return 4;
    case 'CREATE_WORKOUT_LOG':
      return 5;
    case 'CREATE_MEASUREMENT':
    case 'CREATE_DOCUMENT_TEXT':
      return 6;
    case 'CREATE_ADAPTIVE_CHECKIN':
      return 7;
    case 'DELETE_RECORD':
      return 8;
    default:
      return 9;
  }
}

export function sortMutationsByDependency(mutations: OfflineMutation[]): OfflineMutation[] {
  return [...mutations].sort((a, b) => {
    const wa = getMutationOrderWeight(a.type);
    const wb = getMutationOrderWeight(b.type);
    if (wa !== wb) return wa - wb;
    const ta = new Date(a.payload?.clientUpdatedAt || a.timestamp).getTime();
    const tb = new Date(b.payload?.clientUpdatedAt || b.timestamp).getTime();
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });
}

function markLocalEntitySyncedByMutation(
  mutation: OfflineMutation,
  serverId: string | undefined,
  db: SQLiteExecutor,
): void {
  const cid =
    typeof mutation.payload?.clientSideId === 'string' && mutation.payload.clientSideId.trim()
      ? mutation.payload.clientSideId.trim()
      : mutation.id;
  switch (mutation.type) {
    case 'UPDATE_SETTINGS':
      markSettingsSynced(mutation.payload?.clientUpdatedAt, db);
      break;
    case 'UPDATE_PROFILE':
      markProfileSynced(serverId ?? null, mutation.payload?.clientUpdatedAt, db);
      break;
    case 'CREATE_MEAL_SLOT':
      markMealSlotSynced(cid, serverId ?? null, db);
      break;
    case 'CREATE_FOOD_ITEM':
      markFoodSynced(cid, serverId ?? null, db);
      break;
    case 'TOGGLE_FAVORITE_FOOD':
      markFavoriteFoodSynced(cid, serverId ?? null, db);
      break;
    case 'CREATE_RECIPE':
      markRecipeSynced(cid, serverId ?? null, db);
      break;
    case 'CREATE_NUTRITION_LOG':
      markNutritionLogSynced(cid, serverId ?? null, db);
      break;
    case 'CREATE_HYDRATION_LOG':
      markHydrationLogSynced(cid, serverId ?? null, db);
      break;
    case 'CREATE_WORKOUT_PLAN':
    case 'UPDATE_WORKOUT_PLAN':
      markWorkoutPlanSynced(cid, serverId ?? null, db);
      break;
    case 'CREATE_WORKOUT_LOG':
      markWorkoutLogSynced(cid, serverId ?? null, db);
      break;
    case 'CREATE_MEASUREMENT':
      markMeasurementSynced(cid, serverId ?? null, db);
      break;
    case 'CREATE_ADAPTIVE_CHECKIN':
      markAdaptiveCheckInSynced(cid, serverId ?? null, db);
      break;
    case 'UPSERT_MUSCLE_THRESHOLD':
      markMuscleThresholdSynced(cid, serverId ?? null, db);
      break;
    case 'DELETE_RECORD': {
      const entityType =
        typeof mutation.payload?.entityType === 'string'
          ? mutation.payload.entityType.trim().toUpperCase()
          : '';
      if (entityType === 'HYDRATION_LOG') {
        const targetId =
          (typeof mutation.payload?.clientSideId === 'string' &&
            mutation.payload.clientSideId.trim()) ||
          (typeof mutation.payload?.serverId === 'string' && mutation.payload.serverId.trim()) ||
          cid;
        markHydrationLogSynced(
          targetId,
          serverId ?? (typeof mutation.payload?.serverId === 'string' ? mutation.payload.serverId : null),
          db,
        );
      } else if (entityType === 'MUSCLE_VOLUME_THRESHOLD') {
        const targetId =
          (typeof mutation.payload?.clientSideId === 'string' &&
            mutation.payload.clientSideId.trim()) ||
          (typeof mutation.payload?.serverId === 'string' && mutation.payload.serverId.trim()) ||
          cid;
        markMuscleThresholdSynced(
          targetId,
          serverId ?? (typeof mutation.payload?.serverId === 'string' ? mutation.payload.serverId : null),
          db,
        );
      }
      break;
    }
    default:
      break;
  }
}

function hydratePulledChangesToSqlite(
  changes: PullSyncChangesPayload,
  db: SQLiteExecutor,
): { extraDeleted: number; extraUpdated: number } {
  let extraDeleted = 0;
  let extraUpdated = 0;

  db.withTransactionSync(() => {
    if (changes.userProfile && typeof changes.userProfile === 'object') {
      if ((changes.userProfile as any).deletedAt) {
        extraDeleted++;
      } else {
        upsertProfileFromServer(changes.userProfile, db);
        extraUpdated++;
      }
    }

    if (changes.settings && typeof changes.settings === 'object' && !(changes.settings as any).deletedAt) {
      upsertSettingsFromServer(changes.settings, db);
    }

    if (Array.isArray(changes.mealSlots) && changes.mealSlots.length > 0) {
      upsertMealSlotsFromServer(changes.mealSlots, db);
    }

    if (Array.isArray(changes.foodItems)) {
      for (const food of changes.foodItems) {
        upsertFoodItemFromServer(food, db);
      }
    }

    if (Array.isArray(changes.favoriteFoods)) {
      for (const fav of changes.favoriteFoods) {
        const res = upsertFavoriteFoodFromServer(fav, db);
        if (fav && typeof fav === 'object') {
          if (fav.deletedAt !== null && fav.deletedAt !== undefined) {
            extraDeleted++;
          } else if (res) {
            extraUpdated++;
          }
        }
      }
    }

    if (Array.isArray(changes.recipes)) {
      for (const recipe of changes.recipes) {
        upsertRecipeFromServer(recipe, db);
      }
    }

    if (Array.isArray(changes.workoutPlans)) {
      for (const plan of changes.workoutPlans) {
        upsertWorkoutPlanFromServer(plan, db);
      }
    }

    if (Array.isArray(changes.workoutLogs)) {
      for (const log of changes.workoutLogs) {
        upsertWorkoutLogFromServer(log, db);
      }
    }

    if (Array.isArray(changes.nutritionLogs)) {
      for (const nLog of changes.nutritionLogs) {
        upsertNutritionLogFromServer(nLog, db);
      }
    }

    if (Array.isArray(changes.hydrationLogs)) {
      for (const hLog of changes.hydrationLogs) {
        const res = upsertHydrationLogFromServer(hLog, db);
        if (hLog && typeof hLog === 'object') {
          if (hLog.deletedAt !== null && hLog.deletedAt !== undefined) {
            extraDeleted++;
          } else if (res) {
            extraUpdated++;
          }
        }
      }
    }

    if (Array.isArray(changes.measurements)) {
      for (const measurement of changes.measurements) {
        upsertMeasurementFromServer(measurement, db);
      }
    }

    if (Array.isArray(changes.adaptiveCheckIns)) {
      for (const checkIn of changes.adaptiveCheckIns) {
        const res = upsertAdaptiveCheckInFromServer(checkIn, db);
        if (checkIn && typeof checkIn === 'object') {
          if (checkIn.deletedAt !== null && checkIn.deletedAt !== undefined) {
            extraDeleted++;
          } else if (res) {
            extraUpdated++;
          }
        }
      }
    }

    if (Array.isArray(changes.muscleVolumeThresholds)) {
      for (const threshold of changes.muscleVolumeThresholds) {
        if (threshold && typeof threshold === 'object') {
          const thresholdRow = threshold as Record<string, unknown>;
          const res = upsertMuscleThresholdFromServer(thresholdRow, db);
          if (thresholdRow.deletedAt !== null && thresholdRow.deletedAt !== undefined) {
            extraDeleted++;
          } else if (res) {
            extraUpdated++;
          }
        }
      }
    }

    if (Array.isArray(changes.progressMedia)) {
      for (const media of changes.progressMedia) {
        const res = upsertProgressMediaFromServer(media, db);
        if (media && typeof media === 'object') {
          if (media.deletedAt !== null && media.deletedAt !== undefined) {
            extraDeleted++;
          } else if (res) {
            extraUpdated++;
          }
        }
      }
    }
  });

  return { extraDeleted, extraUpdated };
}

function getRecordKey(item: any): string | null {
  if (!item || typeof item !== 'object') return null;
  if (item.id !== undefined && item.id !== null && String(item.id).trim() !== '') {
    return `id:${String(item.id)}`;
  }
  if (
    item.clientSideId !== undefined &&
    item.clientSideId !== null &&
    String(item.clientSideId).trim() !== ''
  ) {
    return `cid:${String(item.clientSideId)}`;
  }
  return null;
}

function mergeSnapshotCollection(
  existing: any[],
  incoming: any[],
  isInitialPull: boolean,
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

      const matchedKey = key;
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
    id?: string,
    options?: { skipAutoFlush?: boolean },
  ) => Promise<string>;
  flushQueue: (dbOverride?: SQLiteExecutor) => Promise<{ synced: number; failed: number }>;
  pullSyncChanges: (dbOverride?: SQLiteExecutor) => Promise<PullSyncResult>;
  syncAll: (dbOverride?: SQLiteExecutor) => Promise<SyncAllResult>;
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
    id?: string,
    options?: { skipAutoFlush?: boolean },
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
      const filtered = currentState.queue.filter(
        (existing) => !(existing.id === mutationId && existing.type === type),
      );
      nextQueue = [...filtered, newMutation];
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
      console.error(
        '[OfflineSyncQueue] Impossibile salvare la mutazione su AsyncStorage:',
        err.message,
      );
    }

    if (!options?.skipAutoFlush) {
      // Tenta un flush immediato se connessi alla rete
      const netState = await NetInfo.fetch();
      if (netState.isConnected && netState.isInternetReachable !== false) {
        get()
          .flushQueue()
          .catch((e) => console.warn('[OfflineSyncQueue] Auto-flush non riuscito:', e.message));
      }
    }

    return mutationId;
  },

  flushQueue: async (dbOverride?: SQLiteExecutor): Promise<{ synced: number; failed: number }> => {
    const snapshotState = get();
    if (snapshotState.isSyncing || snapshotState.queue.length === 0) {
      return { synced: 0, failed: 0 };
    }

    const sortedQueue = sortMutationsByDependency(snapshotState.queue);
    set({ isSyncing: true, lastSyncError: null });

    try {
      const token = await getAccessToken();
      if (!token) {
        set({ isSyncing: false, lastSyncError: 'Autenticazione richiesta per sincronizzare' });
        return { synced: 0, failed: sortedQueue.length };
      }

      let synced = 0;
      let failed = 0;
      const syncedOrDroppedIds = new Set<string>();
      const failedErrors = new Map<string, string>();
      const persistedSyncedIds = new Set<string>();

      const db = dbOverride ?? (isDatabaseInitialized() ? getDatabase() : null);

      const persistReconciliation = async (
        chunkSyncedIds: Set<string>,
        chunkFailedErrors: Map<string, string>,
        markIsSyncing: boolean,
        lastSyncErrorValue: string | null,
      ) => {
        const now = new Date().toISOString();
        let reconciledQueue: OfflineMutation[] = [];

        // Riconcilia contro l'ultima get().queue dentro set funzionale per preservare mutazioni aggiunte durante il flush
        set((currentState) => {
          reconciledQueue = currentState.queue
            .filter((item) => !chunkSyncedIds.has(item.id))
            .map((item) => {
              if (chunkFailedErrors.has(item.id)) {
                return {
                  ...item,
                  retryCount: (item.retryCount || 0) + 1,
                  lastError: chunkFailedErrors.get(item.id),
                };
              }
              return item;
            });

          return {
            queue: reconciledQueue,
            isSyncing: markIsSyncing,
            ...(chunkSyncedIds.size > 0 ? { lastSyncAt: now } : {}),
            ...(lastSyncErrorValue !== null ? { lastSyncError: lastSyncErrorValue } : {}),
          };
        });

        await AsyncStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, JSON.stringify(reconciledQueue));
        if (isDatabaseInitialized()) {
          try {
            for (const syncedId of chunkSyncedIds) {
              if (!persistedSyncedIds.has(syncedId)) {
                markOutboxSynced(syncedId);
                persistedSyncedIds.add(syncedId);
              }
            }
            for (const [failedId, errorText] of chunkFailedErrors.entries()) {
              markOutboxFailed(failedId, errorText);
            }
          } catch {
            // ignore SQLite mirror failure
          }
        }
      };

      for (let i = 0; i < sortedQueue.length; i += BATCH_CHUNK_SIZE) {
        const chunk = sortedQueue.slice(i, i + BATCH_CHUNK_SIZE);
        const chunkSyncedIds = new Set<string>();
        const chunkFailedErrors = new Map<string, string>();
        const payloadMutations = chunk.map((m) => ({
          id: m.id,
          type: m.type,
          timestamp: m.payload?.clientUpdatedAt || m.timestamp,
          payload:
            m.type === 'TOGGLE_FAVORITE_FOOD' && db
              ? resolveFavoriteFoodSyncPayload(m.payload, db)
              : m.payload,
        }));

        try {
          const res = await apiClient.post('/sync/batch', { mutations: payloadMutations });
          const responseJson = res.data;
          const data: BatchSyncResponse = responseJson?.data || responseJson;

          const resultMap = new Map<string, MutationResult>();
          if (data && Array.isArray(data.results)) {
            for (const r of data.results) {
              resultMap.set(r.id, r);
            }
          }

          for (const item of chunk) {
            const result = resultMap.get(item.id);
            if (result) {
              if (result.status === 'SYNCED' || result.status === 'ALREADY_SYNCED') {
                synced++;
                syncedOrDroppedIds.add(item.id);
                chunkSyncedIds.add(item.id);
                if (db) {
                  try {
                    markLocalEntitySyncedByMutation(item, result.serverId, db);
                  } catch {
                    // ignore individual mark-synced error
                  }
                }
              } else if (result.status === 'REJECTED_STALE') {
                synced++;
                syncedOrDroppedIds.add(item.id);
                chunkSyncedIds.add(item.id);
                if (result.winner) {
                  await applyWinnerRecordToLocalState(item.type, item.id, result.winner);
                  if (db && !isDatabaseInitialized()) {
                    try {
                      applySingleWinnerToSqlite(item.type, result.winner, db);
                    } catch {
                      // ignore
                    }
                  }
                }
              } else {
                failed++;
                const errText = result.error || 'Fallimento sincronizzazione server';
                failedErrors.set(item.id, errText);
                chunkFailedErrors.set(item.id, errText);
              }
            } else {
              failed++;
            }
          }

          // Persisti subito il chunk completato prima di inviare il successivo
          const isLastChunk = i + BATCH_CHUNK_SIZE >= sortedQueue.length;
          await persistReconciliation(chunkSyncedIds, chunkFailedErrors, !isLastChunk, null);
        } catch (chunkErr: any) {
          const errorMsg =
            chunkErr?.response?.data?.message ||
            chunkErr?.response?.data?.error?.message ||
            chunkErr?.message ||
            'Errore di rete durante la sincronizzazione';
          console.warn('[OfflineSyncQueue] Errore durante il flush della coda offline:', errorMsg);
          await persistReconciliation(syncedOrDroppedIds, new Map(), false, errorMsg);
          return { synced, failed: Math.max(failed, sortedQueue.length - synced) };
        }
      }

      if (syncedOrDroppedIds.size === 0 && failedErrors.size === 0) {
        set({ isSyncing: false });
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
      return { synced: 0, failed: sortedQueue.length };
    }
  },

  pullSyncChanges: async (dbOverride?: SQLiteExecutor): Promise<PullSyncResult> => {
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
          isInitialPull,
        );
        const workoutPlansRes = mergeSnapshotCollection(
          prev.workoutPlans,
          changes.workoutPlans || [],
          isInitialPull,
        );
        const workoutLogsRes = mergeSnapshotCollection(
          prev.workoutLogs,
          changes.workoutLogs || [],
          isInitialPull,
        );
        const mealSlotsRes = mergeSnapshotCollection(
          prev.mealSlots,
          changes.mealSlots || [],
          isInitialPull,
        );
        const foodItemsRes = mergeSnapshotCollection(
          prev.foodItems,
          changes.foodItems || [],
          isInitialPull,
        );
        const recipesRes = mergeSnapshotCollection(
          prev.recipes,
          changes.recipes || [],
          isInitialPull,
        );
        const nutritionLogsRes = mergeSnapshotCollection(
          prev.nutritionLogs,
          changes.nutritionLogs || [],
          isInitialPull,
        );
        const hydrationLogsRes = mergeSnapshotCollection(
          prev.hydrationLogs || [],
          changes.hydrationLogs || [],
          isInitialPull,
        );
        const progressMediaRes = mergeSnapshotCollection(
          prev.progressMedia || [],
          changes.progressMedia || [],
          isInitialPull,
        );
        const favoriteFoodsRes = mergeSnapshotCollection(
          prev.favoriteFoods || [],
          changes.favoriteFoods || [],
          isInitialPull,
        );
        const adaptiveCheckInsRes = mergeSnapshotCollection(
          prev.adaptiveCheckIns || [],
          changes.adaptiveCheckIns || [],
          isInitialPull,
        );
        const muscleVolumeThresholdsRes = mergeSnapshotCollection(
          prev.muscleVolumeThresholds || [],
          changes.muscleVolumeThresholds || [],
          isInitialPull,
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

        let nextProfile = isInitialPull ? null : (prev.userProfile ?? null);
        if (changes.userProfile !== undefined) {
          if (changes.userProfile && typeof changes.userProfile === 'object') {
            if ((changes.userProfile as any).deletedAt) {
              nextProfile = null;
              totalDeleted++;
            } else {
              nextProfile = changes.userProfile;
              totalUpdated++;
            }
          } else if (isInitialPull && changes.userProfile === null) {
            nextProfile = null;
          }
        }

        totalUpdated +=
          measurementsRes.updated +
          workoutPlansRes.updated +
          workoutLogsRes.updated +
          mealSlotsRes.updated +
          foodItemsRes.updated +
          recipesRes.updated +
          nutritionLogsRes.updated +
          hydrationLogsRes.updated +
          progressMediaRes.updated +
          favoriteFoodsRes.updated +
          adaptiveCheckInsRes.updated +
          muscleVolumeThresholdsRes.updated;

        totalDeleted +=
          measurementsRes.deleted +
          workoutPlansRes.deleted +
          workoutLogsRes.deleted +
          mealSlotsRes.deleted +
          foodItemsRes.deleted +
          recipesRes.deleted +
          nutritionLogsRes.deleted +
          hydrationLogsRes.deleted +
          progressMediaRes.deleted +
          favoriteFoodsRes.deleted +
          adaptiveCheckInsRes.deleted +
          muscleVolumeThresholdsRes.deleted;

        nextSnapshot = {
          measurements: measurementsRes.items,
          workoutPlans: workoutPlansRes.items,
          workoutLogs: workoutLogsRes.items,
          mealSlots: mealSlotsRes.items,
          foodItems: foodItemsRes.items,
          recipes: recipesRes.items,
          nutritionLogs: nutritionLogsRes.items,
          settings: nextSettings,
          ...(nextProfile !== null && nextProfile !== undefined ? { userProfile: nextProfile } : {}),
          ...(hydrationLogsRes.items.length > 0 ? { hydrationLogs: hydrationLogsRes.items } : {}),
          ...(progressMediaRes.items.length > 0 ? { progressMedia: progressMediaRes.items } : {}),
          ...(favoriteFoodsRes.items.length > 0 ? { favoriteFoods: favoriteFoodsRes.items } : {}),
          ...(adaptiveCheckInsRes.items.length > 0
            ? { adaptiveCheckIns: adaptiveCheckInsRes.items }
            : {}),
          ...(muscleVolumeThresholdsRes.items.length > 0
            ? { muscleVolumeThresholds: muscleVolumeThresholdsRes.items }
            : {}),
        };

        return {
          pulledSnapshot: nextSnapshot,
          lastPulledAt: nextCursor,
          isPulling: false,
          lastSyncAt: new Date().toISOString(),
        };
      });

      const targetDb = dbOverride ?? (isDatabaseInitialized() ? getDatabase() : null);
      if (targetDb) {
        hydratePulledChangesToSqlite(changes, targetDb);
      }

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

  syncAll: async (dbOverride?: SQLiteExecutor): Promise<SyncAllResult> => {
    const push = await get().flushQueue(dbOverride);
    await uploadPendingProgressMedia(dbOverride);
    const pull = await get().pullSyncChanges(dbOverride);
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

/**
 * Carica le foto progresso locali con sync PENDING/LOCAL_ONLY verso POST /api/v1/media/progress
 * preservando sempre local_file_uri per la visualizzazione immediata offline.
 */
export async function uploadPendingProgressMedia(
  dbOverride?: SQLiteExecutor,
): Promise<{ uploaded: number; failed: number }> {
  const db = dbOverride ?? (isDatabaseInitialized() ? getDatabase() : null);
  if (!db) return { uploaded: 0, failed: 0 };

  const token = await getAccessToken();
  if (!token) return { uploaded: 0, failed: 0 };

  const pending = listPendingProgressMedia(db);
  if (pending.length === 0) return { uploaded: 0, failed: 0 };

  let uploaded = 0;
  let failed = 0;

  let fsGetInfo: ((uri: string) => Promise<{ exists: boolean }>) | null = null;
  try {
    const fsMod = await import('expo-file-system/legacy');
    fsGetInfo = fsMod.getInfoAsync;
  } catch {
    fsGetInfo = null;
  }

  for (const media of pending) {
    if (!media.localFileUri) {
      failed++;
      continue;
    }

    if (fsGetInfo) {
      try {
        const info = await fsGetInfo(media.localFileUri);
        if (!info.exists) {
          failed++;
          continue;
        }
      } catch {
        // Proceed with upload attempt if file check isn't supported for content:// URIs
      }
    }

    try {
      const formData = new FormData();
      const fileName = `${media.clientSideId || media.id}.jpg`;
      formData.append('file', {
        uri: media.localFileUri,
        name: fileName,
        type: 'image/jpeg',
      } as any);
      formData.append('recordedAt', media.capturedAt);
      formData.append('category', media.category || 'FRONT');
      const cid = media.clientSideId || media.id;
      formData.append('clientSideId', cid);
      formData.append('clientSyncId', cid);
      if (media.weightKg !== null && media.weightKg !== undefined) {
        formData.append('weightKg', String(media.weightKg));
      }
      if (media.notes) {
        formData.append('notes', media.notes);
      }

      const res = await apiClient.post('/media/progress', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });

      const payload = res?.data?.data ?? res?.data ?? {};
      const serverMediaId =
        typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim() : null;
      const remoteUrl =
        typeof payload.url === 'string' && payload.url.trim()
          ? payload.url.trim()
          : serverMediaId
            ? `/media/file/${serverMediaId}`
            : null;

      markProgressMediaSynced(media.id, serverMediaId, remoteUrl, db);
      uploaded++;
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 409) {
        markProgressMediaSynced(media.id, media.serverId, media.remoteMediaUrl, db);
        uploaded++;
      } else {
        failed++;
      }
    }
  }

  return { uploaded, failed };
}

/**
 * Esegue la fusione bidirezionale completa da modalità standalone SQLite a Cloud Docker:
 * 1. Accoda tutti i record locali non ancora sincronizzati nell'ordine delle dipendenze
 * 2. Esegue il push batch (chunk <= 50)
 * 3. Carica le foto progresso PENDING su /media/progress mantenendo localUri
 * 4. Scarica tutte le modifiche autorevoli dal server (pullSyncChanges) e le idrata in SQLite
 */
export async function mergeStandaloneToCloud(
  options?: { db?: SQLiteExecutor; forceFullPull?: boolean },
): Promise<MergeStandaloneResult> {
  const db = options?.db ?? (isDatabaseInitialized() ? getDatabase() : null);
  const store = useOfflineSyncStore.getState();

  let enqueued = 0;

  if (db) {
    const enqueueIfPresent = async (
      type: OfflineMutationType,
      payload: Record<string, any>,
      id: string,
    ) => {
      await store.enqueueMutation(type, payload, id, { skipAutoFlush: true });
      enqueued++;
    };

    const settingsPayload = buildSettingsSyncPayload(getSettings(db));
    if (settingsPayload) {
      await enqueueIfPresent('UPDATE_SETTINGS', settingsPayload, 'sync-settings-local');
    }

    const profilePayload = buildProfileSyncPayload(getProfile(db));
    if (profilePayload) {
      await enqueueIfPresent('UPDATE_PROFILE', profilePayload, 'sync-profile-local');
    }

    for (const slot of listUnsyncedMealSlots(db)) {
      const cid = slot.clientSideId || slot.id;
      await enqueueIfPresent(
        'CREATE_MEAL_SLOT',
        {
          clientSideId: cid,
          name: slot.name,
          slotOrder: slot.slotOrder,
          isActive: slot.isActive,
          clientUpdatedAt: slot.clientUpdatedAt || slot.updatedAt,
        },
        cid,
      );
    }

    for (const food of listUnsyncedFoods(db)) {
      const cid = food.clientSideId || food.id;
      await enqueueIfPresent(
        'CREATE_FOOD_ITEM',
        {
          clientSideId: cid,
          name: food.name,
          brand: food.brand,
          barcode: food.barcode,
          calories100g: food.calories100g,
          protein100g: food.protein100g,
          carbs100g: food.carbs100g,
          fat100g: food.fat100g,
          fiber100g: food.fiber100g,
          sodium100g: food.sodium100g,
          ...(food.micronutrients ? { micronutrients: food.micronutrients } : {}),
          servingSizeG: food.servingSizeG,
          source: food.source,
          clientUpdatedAt: food.clientUpdatedAt || food.updatedAt,
        },
        cid,
      );
    }

    for (const recipe of listUnsyncedRecipes(db)) {
      const cid = recipe.clientSideId || recipe.id;
      await enqueueIfPresent(
        'CREATE_RECIPE',
        {
          clientSideId: cid,
          name: recipe.name,
          defaultServings: recipe.defaultServings,
          finishedWeightG: recipe.finishedWeightG,
          notes: recipe.notes,
          ingredients: recipe.ingredients.map((ing) => ({
            foodItemId: ing.foodItemId ?? undefined,
            foodItemClientSideId: ing.foodItemClientSideId ?? undefined,
            foodNameSnapshot: ing.foodName,
            quantity: ing.quantity,
            unit: ing.unit,
          })),
          clientUpdatedAt: recipe.clientUpdatedAt || recipe.updatedAt,
        },
        cid,
      );
    }

    for (const nLog of listUnsyncedNutritionLogs(db)) {
      const cid = nLog.clientSideId || nLog.id;
      await enqueueIfPresent(
        'CREATE_NUTRITION_LOG',
        {
          clientSideId: cid,
          foodItemId: nLog.foodItemId ?? undefined,
          mealSlotId: nLog.mealSlotId ?? undefined,
          recipeId: nLog.recipeId ?? undefined,
          loggedAt: nLog.loggedAt,
          mealType: nLog.mealType,
          entryType: nLog.entryType,
          customFoodName: nLog.customFoodName ?? undefined,
          recipeNameSnapshot: nLog.recipeNameSnapshot ?? undefined,
          quantityG: nLog.quantityG,
          caloriesConsumed: nLog.caloriesConsumed,
          proteinConsumed: nLog.proteinConsumed,
          carbsConsumed: nLog.carbsConsumed,
          fatConsumed: nLog.fatConsumed,
          fiberConsumed: nLog.fiberConsumed,
          ...(nLog.micronutrientsConsumed
            ? { micronutrientsConsumed: nLog.micronutrientsConsumed }
            : {}),
          clientUpdatedAt: nLog.clientUpdatedAt || nLog.updatedAt,
        },
        cid,
      );
    }

    for (const hLog of listUnsyncedHydrationLogs(db)) {
      const cid = hLog.clientSideId || hLog.id;
      if (hLog.deletedAt) {
        if (hLog.serverId || hLog.syncStatus === 'PENDING') {
          await enqueueIfPresent(
            'DELETE_RECORD',
            {
              entityType: 'HYDRATION_LOG',
              ...(hLog.serverId ? { serverId: hLog.serverId } : {}),
              clientSideId: cid,
              clientUpdatedAt: hLog.clientUpdatedAt || hLog.updatedAt,
            },
            `delete-hydration-${cid}`,
          );
        }
      } else {
        await enqueueIfPresent(
          'CREATE_HYDRATION_LOG',
          {
            clientSideId: cid,
            amountMl: hLog.amountMl,
            loggedAt: hLog.loggedAt,
            ...(hLog.notes ? { notes: hLog.notes } : {}),
            clientUpdatedAt: hLog.clientUpdatedAt || hLog.updatedAt,
          },
          cid,
        );
      }
    }

    for (const plan of listUnsyncedWorkoutPlans(db)) {
      const cid = plan.clientSideId || plan.id;
      await enqueueIfPresent(
        'CREATE_WORKOUT_PLAN',
        {
          clientSideId: cid,
          name: plan.name,
          origin: plan.origin,
          isAiIsolated: plan.isAiIsolated,
          aiReasoning: plan.aiReasoning,
          clinicalWarning: plan.clinicalWarning,
          isActive: plan.isActive,
          isPublic: plan.isPublic,
          days: plan.days.map((day) => ({
            name: day.name,
            orderIndex: day.orderIndex,
            exercises: day.exercises.map((ex) => ({
              exerciseId: ex.exerciseId,
              exerciseName: ex.exercise?.name,
              exerciseNameSnapshot: ex.exercise?.name,
              category: ex.exercise?.category,
              orderIndex: ex.orderIndex,
              sets: ex.sets,
              repsTarget: ex.repsTarget,
              weightTarget: ex.weightTarget,
              weightTargetKg: ex.weightTargetKg,
              rpeTarget: ex.rpeTarget,
              restSeconds: ex.restSeconds,
              notes: ex.notes,
              blockId: ex.blockId,
              blockType: ex.blockType,
              blockPosition: ex.blockPosition,
              roundRestSeconds: ex.roundRestSeconds,
              intraBlockRestSeconds: ex.intraBlockRestSeconds,
            })),
          })),
          clientUpdatedAt: plan.clientUpdatedAt || plan.updatedAt,
        },
        cid,
      );
    }

    for (const wLog of listUnsyncedWorkoutLogs(db)) {
      const cid = wLog.clientSideId || wLog.id;
      await enqueueIfPresent(
        'CREATE_WORKOUT_LOG',
        {
          clientSideId: cid,
          planId: wLog.planId ?? undefined,
          date: wLog.date,
          dayNameSnapshot: wLog.dayNameSnapshot,
          startedAt: wLog.startedAt,
          finishedAt: wLog.finishedAt,
          durationMinutes: wLog.durationMinutes,
          caloriesBurned: wLog.caloriesBurned,
          manualCaloriesBurned: wLog.manualCaloriesBurned,
          grossCaloriesBurned: wLog.grossCaloriesBurned,
          notes: wLog.notes,
          exercises: wLog.exercises.map((ex) => ({
            exerciseId: ex.exerciseId ?? undefined,
            exerciseNameSnapshot: ex.exerciseNameSnapshot,
            orderIndex: ex.orderIndex,
            notes: ex.notes,
            isExtraExercise: ex.isExtraExercise,
            isSkipped: ex.isSkipped,
            blockId: ex.blockId,
            blockType: ex.blockType,
            blockPosition: ex.blockPosition,
            roundRestSeconds: ex.roundRestSeconds,
            intraBlockRestSeconds: ex.intraBlockRestSeconds,
            sets: ex.sets.map((s) => ({
              clientSideId: s.clientSideId || s.id,
              orderIndex: s.orderIndex,
              setOrder: s.setOrder,
              setType: s.setType,
              repsCompleted: s.repsCompleted,
              weightKg: s.weightKg,
              rpe: s.rpe,
              notes: s.notes,
            })),
          })),
          clientUpdatedAt: wLog.clientUpdatedAt || wLog.updatedAt,
        },
        cid,
      );
    }

    for (const threshold of listUnsyncedMuscleThresholds(db)) {
      const cid = threshold.clientSideId || threshold.id;
      if (threshold.deletedAt) {
        if (threshold.serverId) {
          await enqueueIfPresent(
            'DELETE_RECORD',
            {
              entityType: 'MUSCLE_VOLUME_THRESHOLD',
              serverId: threshold.serverId,
              clientSideId: cid,
              clientUpdatedAt: threshold.clientUpdatedAt || threshold.updatedAt,
            },
            `delete-muscle-threshold-${cid}`,
          );
        }
      } else {
        await enqueueIfPresent(
          'UPSERT_MUSCLE_THRESHOLD',
          {
            clientSideId: cid,
            mesocycleKey: threshold.mesocycleKey,
            muscleGroup: threshold.muscleGroup,
            mev: threshold.mev,
            mavMin: threshold.mavMin,
            mavMax: threshold.mavMax,
            mrv: threshold.mrv,
            clientUpdatedAt: threshold.clientUpdatedAt || threshold.updatedAt,
          },
          cid,
        );
      }
    }

    for (const fav of listUnsyncedFavoriteFoods(db)) {
      const cid = fav.clientSideId || fav.id;
      await enqueueIfPresent(
        'TOGGLE_FAVORITE_FOOD',
        buildFavoriteFoodSyncPayload(fav, db),
        cid,
      );
    }

    for (const checkIn of listUnsyncedAdaptiveCheckIns(db)) {
      const cid = checkIn.clientSideId || checkIn.id;
      await enqueueIfPresent(
        'CREATE_ADAPTIVE_CHECKIN',
        buildAdaptiveCheckInSyncPayload(checkIn),
        cid,
      );
    }

    for (const measurement of listUnsyncedMeasurements(db)) {
      const cid = measurement.clientSideId || measurement.id;
      if (measurement.deletedAt && measurement.serverId) {
        await enqueueIfPresent(
          'DELETE_RECORD',
          {
            entityType: 'MEASUREMENT',
            serverId: measurement.serverId,
            clientSideId: cid,
            clientUpdatedAt: measurement.clientUpdatedAt || measurement.updatedAt,
          },
          `delete-measurement-${cid}`,
        );
      } else if (!measurement.deletedAt) {
        await enqueueIfPresent(
          'CREATE_MEASUREMENT',
          {
            clientSideId: cid,
            weightKg: measurement.weightKg,
            bodyFatPercentage: measurement.bodyFatPercentage,
            chestCm: measurement.chestCm,
            armsCm: measurement.armsCm,
            waistCm: measurement.waistCm,
            legsCm: measurement.legsCm,
            recordedAt: measurement.recordedAt,
            clientUpdatedAt: measurement.clientUpdatedAt || measurement.updatedAt,
          },
          cid,
        );
      }
    }
  }

  if (options?.forceFullPull) {
    useOfflineSyncStore.setState({ lastPulledAt: null });
    await AsyncStorage.removeItem(SYNC_PULL_CURSOR_KEY).catch(() => undefined);
  }

  const pushRes = await useOfflineSyncStore.getState().flushQueue(db ?? undefined);
  const mediaRes = await uploadPendingProgressMedia(db ?? undefined);
  const pulled = await useOfflineSyncStore.getState().pullSyncChanges(db ?? undefined);

  return {
    enqueued,
    pushed: pushRes.synced,
    failed: pushRes.failed,
    mediaUploaded: mediaRes.uploaded,
    mediaFailed: mediaRes.failed,
    pulled,
  };
}

/**
 * Cancella i dati personali utente dal DB locale quando si sceglie di sostituirli durante un cambio account.
 * Preserva gli alimenti ed esercizi seed di sistema per garantire il funzionamento offline immediato.
 */
export async function clearUserOwnedLocalData(dbOverride?: SQLiteExecutor): Promise<void> {
  const db = dbOverride ?? (isDatabaseInitialized() ? getDatabase() : null);

  if (db) {
    db.withTransactionSync(() => {
      db.runSync(`DELETE FROM local_progress_media`);
      db.runSync(`DELETE FROM local_adaptive_check_ins`);
      db.runSync(`DELETE FROM local_favorite_foods`);
      db.runSync(`DELETE FROM local_muscle_volume_thresholds`);
      db.runSync(`DELETE FROM local_biometric_samples`);
      db.runSync(`DELETE FROM local_daily_biometrics`);
      db.runSync(`DELETE FROM local_health_sync_state`);
      db.runSync(`DELETE FROM local_workout_log_sets`);
      db.runSync(`DELETE FROM local_workout_log_exercises`);
      db.runSync(`DELETE FROM local_workout_logs`);
      db.runSync(`DELETE FROM local_workout_day_exercises`);
      db.runSync(`DELETE FROM local_workout_days`);
      db.runSync(`DELETE FROM local_workout_plans`);
      db.runSync(`DELETE FROM local_hydration_logs`);
      db.runSync(`DELETE FROM local_nutrition_logs`);
      db.runSync(`DELETE FROM local_recipe_ingredients`);
      db.runSync(`DELETE FROM local_recipes`);
      db.runSync(`DELETE FROM local_measurements`);
      db.runSync(`DELETE FROM local_profile`);
      db.runSync(`DELETE FROM local_meal_slots WHERE id NOT LIKE 'seed-slot-%'`);
      db.runSync(
        `DELETE FROM local_food_items WHERE id NOT LIKE 'seed-food-%' AND id NOT LIKE 'crea-%'`,
      );
      db.runSync(`DELETE FROM outbox_mutations`);
      db.runSync(`DELETE FROM sync_state`);
      db.runSync(
        `UPDATE local_settings
         SET paired_user_id = NULL,
             paired_email = NULL,
             user_id = NULL,
             target_mode_settings_json = NULL,
             daily_water_target_ml = NULL,
             sync_status = 'LOCAL_ONLY',
             client_updated_at = NULL`,
      );
    });
  }

  useOfflineSyncStore.setState({
    queue: [],
    lastPulledAt: null,
    lastSyncError: null,
    pulledSnapshot: createEmptySnapshot(),
  });

  await Promise.all([
    AsyncStorage.removeItem(OFFLINE_OUTBOX_STORAGE_KEY),
    AsyncStorage.removeItem(SYNC_PULL_CURSOR_KEY),
    AsyncStorage.removeItem(PULLED_SNAPSHOT_STORAGE_KEY),
    AsyncStorage.removeItem(WINNER_RECORDS_STORAGE_KEY),
  ]).catch(() => undefined);
}

export const offlineSyncService = {
  enqueue: (
    type: OfflineMutationType,
    payload: Record<string, any>,
    id?: string,
    options?: { skipAutoFlush?: boolean },
  ) => useOfflineSyncStore.getState().enqueueMutation(type, payload, id, options),
  flush: (dbOverride?: SQLiteExecutor) => useOfflineSyncStore.getState().flushQueue(dbOverride),
  pull: (dbOverride?: SQLiteExecutor) =>
    useOfflineSyncStore.getState().pullSyncChanges(dbOverride),
  syncAll: (dbOverride?: SQLiteExecutor) => useOfflineSyncStore.getState().syncAll(dbOverride),
  uploadMedia: (dbOverride?: SQLiteExecutor) => uploadPendingProgressMedia(dbOverride),
  mergeStandaloneToCloud,
  clearUserOwnedLocalData,
  getSnapshot: () => useOfflineSyncStore.getState().pulledSnapshot,
  getQueue: () => useOfflineSyncStore.getState().queue,
  clear: () => useOfflineSyncStore.getState().clearQueue(),
};
