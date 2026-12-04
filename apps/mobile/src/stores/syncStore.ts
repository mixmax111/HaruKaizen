import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueuedWorkoutLog, QueuedPhotoUpload, QueuedNutritionLog } from '../types/sync';
import * as FileSystem from 'expo-file-system/legacy';
import { API_BASE_URL } from '../config';
import { apiClient, getAccessToken } from '../services/api';
import { syncTracer, SyncLogEntry } from '../utils/syncTracer';

const STORAGE_KEY = 'harukaizen_offline_sync_store_v1';

interface SyncStoreState {
  workoutQueue: QueuedWorkoutLog[];
  photoQueue: QueuedPhotoUpload[];
  nutritionQueue: QueuedNutritionLog[];
  isSyncing: boolean;
  lastSyncAt: string | null;
  syncLogs: SyncLogEntry[];

  // Actions
  initializeStore: () => Promise<void>;
  enqueueWorkout: (workout: Omit<QueuedWorkoutLog, 'retryCount'>) => Promise<void>;
  addPendingWorkoutLog: (workout: Omit<QueuedWorkoutLog, 'retryCount'>) => Promise<void>;
  enqueuePhoto: (photo: Omit<QueuedPhotoUpload, 'retryCount'>) => Promise<void>;
  addPendingMediaUpload: (photo: Omit<QueuedPhotoUpload, 'retryCount'>) => Promise<void>;
  enqueueNutrition: (nutrition: Omit<QueuedNutritionLog, 'retryCount'>) => Promise<void>;
  processSyncQueue: (authToken?: string) => Promise<{ success: number; failed: number }>;
  clearAllQueues: () => Promise<void>;
  refreshLogs: () => Promise<void>;
}

export const useSyncStore = create<SyncStoreState>((set, get) => ({
  workoutQueue: [],
  photoQueue: [],
  nutritionQueue: [],
  isSyncing: false,
  lastSyncAt: null,
  syncLogs: [],

  initializeStore: async () => {
    try {
      const serialized = await AsyncStorage.getItem(STORAGE_KEY);
      if (serialized) {
        const parsed = JSON.parse(serialized);
        set({
          workoutQueue: parsed.workoutQueue || [],
          photoQueue: parsed.photoQueue || [],
          nutritionQueue: parsed.nutritionQueue || [],
          lastSyncAt: parsed.lastSyncAt || null,
        });
      }
      const logs = await syncTracer.getLogs();
      set({ syncLogs: logs });
    } catch (err) {
      console.warn('Errore nel caricamento della coda offline di sync:', err);
    }
  },

  enqueueWorkout: async (workout) => {
    set((state) => ({
      workoutQueue: [...state.workoutQueue, { ...workout, retryCount: 0 }],
    }));
    await saveStateToStorage(get());
  },

  addPendingWorkoutLog: async (workout) => {
    set((state) => ({
      workoutQueue: [...state.workoutQueue, { ...workout, retryCount: 0 }],
    }));
    await saveStateToStorage(get());

    await syncTracer.recordEvent({
      type: 'WORKOUT',
      status: 'RETRY',
      clientSyncId: workout.clientSyncId,
      errorMessage: 'Salvato in locale nella coda offline (in attesa di invio)',
    });
    const logs = await syncTracer.getLogs();
    set({ syncLogs: logs });
  },

  enqueuePhoto: async (photo) => {
    set((state) => ({
      photoQueue: [...state.photoQueue, { ...photo, retryCount: 0 }],
    }));
    await saveStateToStorage(get());
  },

  // Action ufficiale per Ghosting Camera: registra solo l'URI del file su disco (MAI Base64)
  addPendingMediaUpload: async (photo) => {
    set((state) => ({
      photoQueue: [...state.photoQueue, { ...photo, retryCount: 0 }],
    }));
    await saveStateToStorage(get());

    await syncTracer.recordEvent({
      type: 'PHOTO',
      status: 'RETRY',
      clientSyncId: photo.clientSyncId,
      errorMessage: `Foto salvata in locale (${photo.category}, ${photo.weightKg ? `${photo.weightKg}kg` : 'peso non spec.'}). In attesa di sync multipart.`,
    });
    const logs = await syncTracer.getLogs();
    set({ syncLogs: logs });
  },

  enqueueNutrition: async (nutrition) => {
    set((state) => ({
      nutritionQueue: [...state.nutritionQueue, { ...nutrition, retryCount: 0 }],
    }));
    await saveStateToStorage(get());
  },

  refreshLogs: async () => {
    const logs = await syncTracer.getLogs();
    set({ syncLogs: logs });
  },

  processSyncQueue: async (authToken?: string) => {
    if (get().isSyncing) return { success: 0, failed: 0 };
    set({ isSyncing: true });

    let successCount = 0;
    let failedCount = 0;

    const workoutSnapshot = get().workoutQueue;
    const nutritionSnapshot = get().nutritionQueue;
    const photoSnapshot = get().photoQueue;

    const succeededWorkoutIds = new Set<string>();
    const failedWorkoutIds = new Set<string>();
    const succeededNutritionIds = new Set<string>();
    const failedNutritionIds = new Set<string>();
    const succeededPhotoIds = new Set<string>();
    const failedPhotoIds = new Set<string>();

    try {
      const explicitAuthHeader = authToken ? { Authorization: `Bearer ${authToken}` } : undefined;

      // 1. Sincronizzazione Workouts
      for (const workout of workoutSnapshot) {
        const startT = Date.now();
        try {
          const res = await apiClient.post(
            '/workouts/logs',
            {
              clientSyncId: workout.clientSyncId,
              workoutPlanId: workout.workoutPlanId,
              name: workout.name,
              notes: workout.notes,
              clientCapturedAt: workout.clientCapturedAt,
              exercises: workout.exercises,
            },
            explicitAuthHeader ? { headers: explicitAuthHeader } : undefined
          );

          const durationMs = Date.now() - startT;
          successCount++;
          succeededWorkoutIds.add(workout.clientSyncId);
          await syncTracer.recordEvent({
            type: 'WORKOUT',
            status: 'SUCCESS',
            httpStatus: res.status,
            clientSyncId: workout.clientSyncId,
            durationMs,
          });
        } catch (err: any) {
          const durationMs = Date.now() - startT;
          const status = err?.response?.status;
          if (status === 409) {
            successCount++;
            succeededWorkoutIds.add(workout.clientSyncId);
            await syncTracer.recordEvent({
              type: 'WORKOUT',
              status: 'SUCCESS',
              httpStatus: 409,
              clientSyncId: workout.clientSyncId,
              durationMs,
            });
          } else {
            failedCount++;
            failedWorkoutIds.add(workout.clientSyncId);
            await syncTracer.recordEvent({
              type: 'WORKOUT',
              status: 'FAILED',
              httpStatus: status,
              clientSyncId: workout.clientSyncId,
              errorMessage: status
                ? `HTTP ${status}: ${err?.response?.data?.message || err?.message}`
                : err?.message || 'Network request failed (offline / unreachable)',
              durationMs,
            });
          }
        }
      }

      // 2. Sincronizzazione Nutrizione (chiavi allineate a CreateNutritionLogDto)
      for (const item of nutritionSnapshot) {
        const startT = Date.now();
        try {
          const nutritionPayload: Record<string, any> = {
            clientSideId: item.clientSyncId,
            clientUpdatedAt: item.clientUpdatedAt || item.clientCapturedAt,
            loggedAt: item.clientCapturedAt,
            customFoodName: item.customFoodName || item.foodName || 'Alimento',
            caloriesConsumed: item.calories,
            proteinConsumed: item.proteins,
            carbsConsumed: item.carbs,
            fatConsumed: item.fats,
            quantityG: item.grams,
            mealType: item.mealType,
          };
          if (item.fiberConsumed !== undefined) {
            nutritionPayload.fiberConsumed = item.fiberConsumed;
          }
          if (item.foodItemId) nutritionPayload.foodItemId = item.foodItemId;
          if (item.mealSlotId) nutritionPayload.mealSlotId = item.mealSlotId;
          if (item.recipeId) nutritionPayload.recipeId = item.recipeId;
          if (item.entryType) nutritionPayload.entryType = item.entryType;
          if (item.recipeNameSnapshot) nutritionPayload.recipeNameSnapshot = item.recipeNameSnapshot;

          const res = await apiClient.post(
            '/nutrition/logs',
            nutritionPayload,
            explicitAuthHeader ? { headers: explicitAuthHeader } : undefined
          );

          const durationMs = Date.now() - startT;
          successCount++;
          succeededNutritionIds.add(item.clientSyncId);
          await syncTracer.recordEvent({
            type: 'NUTRITION',
            status: 'SUCCESS',
            httpStatus: res.status,
            clientSyncId: item.clientSyncId,
            durationMs,
          });
        } catch (err: any) {
          const durationMs = Date.now() - startT;
          const status = err?.response?.status;
          if (status === 409) {
            successCount++;
            succeededNutritionIds.add(item.clientSyncId);
            await syncTracer.recordEvent({
              type: 'NUTRITION',
              status: 'SUCCESS',
              httpStatus: 409,
              clientSyncId: item.clientSyncId,
              durationMs,
            });
          } else {
            failedCount++;
            failedNutritionIds.add(item.clientSyncId);
            await syncTracer.recordEvent({
              type: 'NUTRITION',
              status: 'FAILED',
              httpStatus: status,
              clientSyncId: item.clientSyncId,
              errorMessage: status
                ? `HTTP ${status}: ${err?.response?.data?.message || err?.message}`
                : err?.message || 'Network request failed',
              durationMs,
            });
          }
        }
      }

      // 3. Sincronizzazione Foto Progressi (Multipart upload con expo-file-system)
      for (const photo of photoSnapshot) {
        const startT = Date.now();
        try {
          const fileInfo = await FileSystem.getInfoAsync(photo.localFileUri);
          if (!fileInfo.exists) {
            // File non trovato su disco, rimuovi per non bloccare la coda
            succeededPhotoIds.add(photo.clientSyncId);
            continue;
          }

          const uploadParameters: Record<string, string> = {
            clientSyncId: photo.clientSyncId,
            clientCapturedAt: photo.clientCapturedAt,
            category: photo.category,
            notes: photo.notes || '',
          };

          if (photo.weightKg !== undefined && photo.weightKg !== null) {
            uploadParameters.weightKg = String(photo.weightKg);
          }

          let activeToken = authToken || (await getAccessToken());
          let uploadResponse = await FileSystem.uploadAsync(
            `${API_BASE_URL}/media/progress/upload`,
            photo.localFileUri,
            {
              httpMethod: 'POST',
              uploadType: FileSystem.FileSystemUploadType.MULTIPART,
              fieldName: 'file',
              parameters: uploadParameters,
              headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
            }
          );

          // Se 401 su upload multipart e non è stato passato token fisso, forza il refresh tramite apiClient e riprova una volta
          if (uploadResponse.status === 401 && !authToken) {
            await apiClient.get('/users/me').catch(() => null);
            const refreshedToken = await getAccessToken();
            if (refreshedToken && refreshedToken !== activeToken) {
              activeToken = refreshedToken;
              uploadResponse = await FileSystem.uploadAsync(
                `${API_BASE_URL}/media/progress/upload`,
                photo.localFileUri,
                {
                  httpMethod: 'POST',
                  uploadType: FileSystem.FileSystemUploadType.MULTIPART,
                  fieldName: 'file',
                  parameters: uploadParameters,
                  headers: { Authorization: `Bearer ${activeToken}` },
                }
              );
            }
          }

          const durationMs = Date.now() - startT;

          if (uploadResponse.status >= 200 && uploadResponse.status < 300) {
            // REGOLA DI BUSINESS: Garbage Collection manuale - elimina fisicamente il file solo dopo il 200 OK
            try {
              await FileSystem.deleteAsync(photo.localFileUri, { idempotent: true });
            } catch (delErr) {
              console.warn('Errore eliminazione file temporaneo post-upload:', delErr);
            }
            successCount++;
            succeededPhotoIds.add(photo.clientSyncId);
            await syncTracer.recordEvent({
              type: 'PHOTO',
              status: 'SUCCESS',
              httpStatus: uploadResponse.status,
              clientSyncId: photo.clientSyncId,
              durationMs,
            });
          } else {
            failedCount++;
            failedPhotoIds.add(photo.clientSyncId);
            await syncTracer.recordEvent({
              type: 'PHOTO',
              status: 'FAILED',
              httpStatus: uploadResponse.status,
              clientSyncId: photo.clientSyncId,
              errorMessage: `Upload status ${uploadResponse.status}`,
              durationMs,
            });
          }
        } catch (err: any) {
          failedCount++;
          failedPhotoIds.add(photo.clientSyncId);
          await syncTracer.recordEvent({
            type: 'PHOTO',
            status: 'FAILED',
            clientSyncId: photo.clientSyncId,
            errorMessage: err?.message || 'Upload failed',
            durationMs: Date.now() - startT,
          });
        }
      }
    } finally {
      const updatedLogs = await syncTracer.getLogs();

      // Filtra contro le code più recenti in get() per preservare eventuali mutazioni aggiunte durante le richieste async
      set((state) => ({
        workoutQueue: state.workoutQueue
          .filter((w) => !succeededWorkoutIds.has(w.clientSyncId))
          .map((w) => (failedWorkoutIds.has(w.clientSyncId) ? { ...w, retryCount: w.retryCount + 1 } : w)),
        nutritionQueue: state.nutritionQueue
          .filter((n) => !succeededNutritionIds.has(n.clientSyncId))
          .map((n) => (failedNutritionIds.has(n.clientSyncId) ? { ...n, retryCount: n.retryCount + 1 } : n)),
        photoQueue: state.photoQueue
          .filter((p) => !succeededPhotoIds.has(p.clientSyncId))
          .map((p) => (failedPhotoIds.has(p.clientSyncId) ? { ...p, retryCount: p.retryCount + 1 } : p)),
        isSyncing: false,
        lastSyncAt: new Date().toISOString(),
        syncLogs: updatedLogs,
      }));

      await saveStateToStorage(get());
    }

    return { success: successCount, failed: failedCount };
  },

  clearAllQueues: async () => {
    set({
      workoutQueue: [],
      photoQueue: [],
      nutritionQueue: [],
    });
    await AsyncStorage.removeItem(STORAGE_KEY);
  },
}));

async function saveStateToStorage(state: SyncStoreState) {
  try {
    const dataToSave = {
      workoutQueue: state.workoutQueue,
      photoQueue: state.photoQueue,
      nutritionQueue: state.nutritionQueue,
      lastSyncAt: state.lastSyncAt,
    };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(dataToSave));
  } catch (err) {
    console.error('Errore nel salvataggio offline sync store:', err);
  }
}
