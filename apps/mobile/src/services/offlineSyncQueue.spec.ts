import { describe, it, expect, vi, beforeEach } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AnatomicalMuscleGroup } from '@harukaizen/shared';
import {
  useOfflineSyncStore,
  OFFLINE_OUTBOX_STORAGE_KEY,
  AUTH_TOKEN_KEY,
  WINNER_RECORDS_STORAGE_KEY,
  SYNC_PULL_CURSOR_KEY,
  PULLED_SNAPSHOT_STORAGE_KEY,
  EMPTY_PULLED_SNAPSHOT,
  getMutationOrderWeight,
  subscribeToWinnerRecords,
} from './offlineSyncQueue.js';
import { apiClient } from './api.js';
import { NodeSqliteAdapter } from '../../test/nodeSqliteAdapter';
import { initializeDatabase, resetDatabaseForTests } from '../db/client';
import {
  listMuscleVolumeThresholds,
  upsertMuscleVolumeThreshold,
} from '../db/repositories/muscleVolumeRepository';

const mockStorage = vi.hoisted(() => ({}) as Record<string, string>);

// Mocks per moduli React Native ed Expo
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

vi.mock('expo-constants', () => ({
  default: {
    expoConfig: { hostUri: 'localhost:8081' },
  },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => mockStorage[key] || null),
    setItem: vi.fn(async (key: string, val: string) => {
      mockStorage[key] = val;
    }),
    removeItem: vi.fn(async (key: string) => {
      delete mockStorage[key];
    }),
    multiRemove: vi.fn(async (keys: string[]) => {
      for (const k of keys) delete mockStorage[k];
    }),
  },
}));

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    fetch: vi.fn(async () => ({ isConnected: false, isInternetReachable: false })),
  },
}));

vi.mock('expo-crypto', () => ({
  randomUUID: () => globalThis.crypto.randomUUID(),
}));

vi.mock('expo-sqlite', () => ({
  openDatabaseSync: vi.fn(),
}));

vi.mock('./api', () => ({
  AUTH_TOKEN_KEY: 'harukaizen.auth_token',
  REFRESH_TOKEN_KEY: 'harukaizen.refresh_token',
  apiClient: {
    post: vi.fn(),
    get: vi.fn(),
  },
  getAccessToken: vi.fn(
    async () => mockStorage['harukaizen.auth_token'] || mockStorage['@harukaizen:auth_token'] || null,
  ),
}));

const mockApiPost = apiClient.post as ReturnType<typeof vi.fn>;
const mockApiGet = apiClient.get as ReturnType<typeof vi.fn>;

describe('Mobile OfflineSyncQueue Spec', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    for (const key of Object.keys(mockStorage)) {
      delete mockStorage[key];
    }
    useOfflineSyncStore.setState({
      queue: [],
      isSyncing: false,
      lastSyncAt: null,
      lastSyncError: null,
      lastPulledAt: null,
      isPulling: false,
      pulledSnapshot: {
        ...EMPTY_PULLED_SNAPSHOT,
        measurements: [],
        workoutPlans: [],
        workoutLogs: [],
        mealSlots: [],
        foodItems: [],
        recipes: [],
        nutritionLogs: [],
        settings: null,
      },
    });
  });

  it('accoda mutazioni in SQLite/AsyncStorage quando l\'app è offline', async () => {
    const store = useOfflineSyncStore.getState();

    const id1 = await store.enqueueMutation('CREATE_MEAL_SLOT', { name: 'Colazione' });
    const id2 = await store.enqueueMutation('CREATE_NUTRITION_LOG', { calories: 350, foodName: 'Mela' });

    const currentQueue = useOfflineSyncStore.getState().queue;
    expect(currentQueue).toHaveLength(2);
    expect(currentQueue[0].id).toBe(id1);
    expect(currentQueue[0].type).toBe('CREATE_MEAL_SLOT');
    expect(currentQueue[1].id).toBe(id2);
    expect(currentQueue[1].type).toBe('CREATE_NUTRITION_LOG');

    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      OFFLINE_OUTBOX_STORAGE_KEY,
      expect.stringContaining(id1)
    );
  });

  it('preserva il clientSideId esplicito fornito dal chiamante invece di generare un UUID diverso', async () => {
    const store = useOfflineSyncStore.getState();
    const callerId = 'nutri_1700000000000_custom1';

    const returnedId = await store.enqueueMutation(
      'CREATE_NUTRITION_LOG',
      {
        clientSideId: callerId,
        customFoodName: 'Avena',
        caloriesConsumed: 300,
      },
      callerId
    );

    expect(returnedId).toBe(callerId);
    const currentQueue = useOfflineSyncStore.getState().queue;
    expect(currentQueue).toHaveLength(1);
    expect(currentQueue[0].id).toBe(callerId);
  });

  it('rimuove dalla coda le mutazioni contrassegnate come SYNCED o REJECTED_STALE (LWW)', async () => {
    // Imposta token di autenticazione
    mockStorage[AUTH_TOKEN_KEY] = 'mock-bearer-token';

    const store = useOfflineSyncStore.getState();
    const idSynced = await store.enqueueMutation('CREATE_MEAL_SLOT', { name: 'Pranzo' });
    const idStale = await store.enqueueMutation('CREATE_FOOD_ITEM', { name: 'Pane Vecchio' });
    const idFailed = await store.enqueueMutation('CREATE_RECIPE', { name: 'Ricetta Errata' });

    // Mock della chiamata apiClient.post verso /sync/batch
    const mockBatchResponse = {
      results: [
        { id: idSynced, status: 'SYNCED', serverId: 'server-uuid-1' },
        { id: idStale, status: 'REJECTED_STALE', winner: { name: 'Pane Server' } },
        { id: idFailed, status: 'FAILED', error: 'Database constraint violation' },
      ],
      syncedAt: new Date().toISOString(),
    };

    mockApiPost.mockResolvedValueOnce({
      data: mockBatchResponse,
    });

    const result = await store.flushQueue();

    expect(mockApiPost).toHaveBeenCalledWith(
      '/sync/batch',
      expect.objectContaining({
        mutations: expect.arrayContaining([
          expect.objectContaining({ id: idSynced }),
          expect.objectContaining({ id: idStale }),
          expect.objectContaining({ id: idFailed }),
        ]),
      })
    );

    // idSynced e idStale sono stati rimossi dalla coda attiva; idFailed rimane per retry
    expect(result.synced).toBe(2);
    expect(result.failed).toBe(1);

    const remainingQueue = useOfflineSyncStore.getState().queue;
    expect(remainingQueue).toHaveLength(1);
    expect(remainingQueue[0].id).toBe(idFailed);
    expect(remainingQueue[0].retryCount).toBe(1);
    expect(remainingQueue[0].lastError).toContain('Database constraint violation');
  });

  it('su risposta REJECTED_STALE sovrascrive lo stato locale con il record winner e notifica i subscriber', async () => {
    mockStorage[AUTH_TOKEN_KEY] = 'mock-bearer-token';

    const winnerData = {
      id: 'server-food-999',
      name: 'Pane Integrale Ufficiale',
      calories100g: 240,
    };

    let notifiedWinner: any = null;
    let notifiedType: any = null;
    let notifiedId: any = null;

    const unsubscribe = subscribeToWinnerRecords((type, id, winner) => {
      notifiedType = type;
      notifiedId = id;
      notifiedWinner = winner;
    });

    const store = useOfflineSyncStore.getState();
    const idStale = await store.enqueueMutation('CREATE_FOOD_ITEM', {
      name: 'Mio Pane Locale',
      clientUpdatedAt: '2026-11-17T10:00:00.000Z',
    });

    mockApiPost.mockResolvedValueOnce({
      data: {
        results: [{ id: idStale, status: 'REJECTED_STALE', winner: winnerData }],
        syncedAt: new Date().toISOString(),
      },
    });

    await store.flushQueue();

    // Verifica che il winner sia stato salvato nello storage locale dei winner
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      WINNER_RECORDS_STORAGE_KEY,
      expect.stringContaining('Pane Integrale Ufficiale')
    );

    // Verifica notifica subscriber
    expect(notifiedType).toBe('CREATE_FOOD_ITEM');
    expect(notifiedId).toBe(idStale);
    expect(notifiedWinner).toEqual(winnerData);

    unsubscribe();
  });

  it('invia rigorosamente clientUpdatedAt (tempo modifica locale) e non l\'ora di sincronizzazione nel batch payload', async () => {
    mockStorage[AUTH_TOKEN_KEY] = 'mock-bearer-token';

    const localModificationTime = '2026-11-17T08:30:00.000Z';
    const store = useOfflineSyncStore.getState();

    const mutationId = await store.enqueueMutation('CREATE_MEAL_SLOT', {
      name: 'Spuntino Pomeridiano',
      clientUpdatedAt: localModificationTime,
    });

    let capturedRequestBody: any = null;

    mockApiPost.mockImplementationOnce(async (_url: string, body: any) => {
      capturedRequestBody = body;
      return {
        data: {
          results: [{ id: mutationId, status: 'SYNCED', serverId: 'slot-srv-1' }],
          syncedAt: new Date().toISOString(),
        },
      };
    });

    await store.flushQueue();

    expect(capturedRequestBody).not.toBeNull();
    expect(capturedRequestBody.mutations).toHaveLength(1);
    expect(capturedRequestBody.mutations[0].id).toBe(mutationId);
    // Verifica che il timestamp inviato al server sia esattamente quello della modifica locale
    expect(capturedRequestBody.mutations[0].timestamp).toBe(localModificationTime);
  });

  it('preserva le mutazioni accodate concorrentemente durante flushQueue senza sovrascriverle', async () => {
    mockStorage[AUTH_TOKEN_KEY] = 'mock-bearer-token';

    const store = useOfflineSyncStore.getState();
    const idInitialSynced = await store.enqueueMutation('CREATE_MEAL_SLOT', { name: 'Colazione' });
    const idInitialFailed = await store.enqueueMutation('CREATE_NUTRITION_LOG', {
      customFoodName: 'Yogurt',
      caloriesConsumed: 150,
    });

    let concurrentId = '';

    mockApiPost.mockImplementationOnce(async () => {
      // Simula una nuova mutazione aggiunta dalla UI mentre la richiesta HTTP /sync/batch è in volo
      concurrentId = await useOfflineSyncStore.getState().enqueueMutation(
        'CREATE_NUTRITION_LOG',
        {
          clientSideId: 'nutri_concurrent_1',
          customFoodName: 'Banana Post-Workout',
          caloriesConsumed: 110,
        },
        'nutri_concurrent_1'
      );

      return {
        data: {
          results: [
            { id: idInitialSynced, status: 'SYNCED', serverId: 'srv-1' },
            { id: idInitialFailed, status: 'FAILED', error: 'Timeout temporaneo' },
          ],
          syncedAt: new Date().toISOString(),
        },
      };
    });

    const result = await store.flushQueue();
    expect(result).toEqual({ synced: 1, failed: 1 });

    const remainingQueue = useOfflineSyncStore.getState().queue;
    expect(remainingQueue).toHaveLength(2);
    expect(remainingQueue.map((m) => m.id)).toEqual([idInitialFailed, concurrentId]);
    expect(remainingQueue[0].retryCount).toBe(1);
    expect(remainingQueue[1].id).toBe('nutri_concurrent_1');
    expect(remainingQueue[1].retryCount).toBe(0);
  });

  it('pullSyncChanges iniziale scarica lo snapshot completo, salva il cursore e persiste in AsyncStorage', async () => {
    mockStorage[AUTH_TOKEN_KEY] = 'mock-bearer-token';

    const t0 = '2026-12-05T10:00:00.000Z';
    mockApiGet.mockResolvedValueOnce({
      data: {
        data: {
          serverTimestamp: t0,
          changes: {
            measurements: [{ id: 'm1', weightKg: 76.5, deletedAt: null }],
            workoutPlans: [{ id: 'wp1', name: 'Push Pull Legs', deletedAt: null }],
            workoutLogs: [],
            mealSlots: [{ id: 'ms1', name: 'Colazione', slotOrder: 0, deletedAt: null }],
            foodItems: [{ id: 'fi1', name: 'Avena', calories100g: 370, deletedAt: null }],
            recipes: [{ id: 'r1', name: 'Porridge', defaultServings: 1, deletedAt: null }],
            nutritionLogs: [{ id: 'nl1', customFoodName: 'Mela', caloriesConsumed: 80, deletedAt: null }],
            settings: { id: 'set1', goalType: 'MAINTENANCE', targetCalories: 2300 },
          },
        },
      },
    });

    const pullRes = await useOfflineSyncStore.getState().pullSyncChanges();

    expect(mockApiGet).toHaveBeenCalledWith('/sync/pull');
    expect(pullRes).toEqual({
      updated: 7,
      deleted: 0,
      serverTimestamp: t0,
    });

    const state = useOfflineSyncStore.getState();
    expect(state.lastPulledAt).toBe(t0);
    expect(state.isPulling).toBe(false);
    expect(state.pulledSnapshot.measurements).toHaveLength(1);
    expect(state.pulledSnapshot.recipes).toHaveLength(1);
    expect(state.pulledSnapshot.nutritionLogs[0].customFoodName).toBe('Mela');
    expect(state.pulledSnapshot.settings?.targetCalories).toBe(2300);

    expect(AsyncStorage.setItem).toHaveBeenCalledWith(SYNC_PULL_CURSOR_KEY, t0);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      PULLED_SNAPSHOT_STORAGE_KEY,
      expect.stringContaining('Porridge')
    );

    // Verifica ripristino da AsyncStorage tramite initializeQueue()
    useOfflineSyncStore.setState({
      lastPulledAt: null,
      pulledSnapshot: { ...EMPTY_PULLED_SNAPSHOT },
    });
    await useOfflineSyncStore.getState().initializeQueue();
    expect(useOfflineSyncStore.getState().lastPulledAt).toBe(t0);
    expect(useOfflineSyncStore.getState().pulledSnapshot.foodItems[0].name).toBe('Avena');
  });

  it('pullSyncChanges incrementale invia since, unisce gli upsert e avanza il cursore senza perdere i record invariati', async () => {
    mockStorage[AUTH_TOKEN_KEY] = 'mock-bearer-token';

    const t1 = '2026-12-05T10:00:00.000Z';
    const t2 = '2026-12-05T11:30:00.000Z';

    useOfflineSyncStore.setState({
      lastPulledAt: t1,
      pulledSnapshot: {
        ...EMPTY_PULLED_SNAPSHOT,
        measurements: [{ id: 'm1', weightKg: 76.5, deletedAt: null }],
        nutritionLogs: [
          { id: 'nl1', customFoodName: 'Mela', caloriesConsumed: 80, deletedAt: null },
          { id: 'nl2', customFoodName: 'Caffè', caloriesConsumed: 5, deletedAt: null },
        ],
        settings: { id: 'set1', goalType: 'CUT', targetCalories: 2000 },
      },
    });

    mockApiGet.mockResolvedValueOnce({
      data: {
        serverTimestamp: t2,
        changes: {
          measurements: [
            { id: 'm1', weightKg: 76.1, deletedAt: null }, // update esistente
            { id: 'm2', weightKg: 76.0, deletedAt: null }, // nuovo record
          ],
          workoutPlans: [],
          workoutLogs: [],
          mealSlots: [],
          foodItems: [],
          recipes: [],
          nutritionLogs: [
            { id: 'nl3', customFoodName: 'Riso Basmati', caloriesConsumed: 350, deletedAt: null },
          ],
          settings: null, // nessuna modifica alle impostazioni -> deve preservare le precedenti
        },
      },
    });

    const pullRes = await useOfflineSyncStore.getState().pullSyncChanges();

    expect(mockApiGet).toHaveBeenCalledWith('/sync/pull', { params: { since: t1 } });
    expect(pullRes).toEqual({
      updated: 3,
      deleted: 0,
      serverTimestamp: t2,
    });

    const state = useOfflineSyncStore.getState();
    expect(state.lastPulledAt).toBe(t2);
    expect(state.pulledSnapshot.measurements).toHaveLength(2);
    expect(state.pulledSnapshot.measurements.find((m) => m.id === 'm1')?.weightKg).toBe(76.1);
    expect(state.pulledSnapshot.nutritionLogs).toHaveLength(3);
    expect(state.pulledSnapshot.settings?.targetCalories).toBe(2000);
  });

  it('pullSyncChanges rimuove i record con tombstone deletedAt valorizzato e syncAll esegue flush -> pull', async () => {
    mockStorage[AUTH_TOKEN_KEY] = 'mock-bearer-token';

    const t1 = '2026-12-05T10:00:00.000Z';
    const t2 = '2026-12-05T12:00:00.000Z';

    useOfflineSyncStore.setState({
      lastPulledAt: t1,
      pulledSnapshot: {
        ...EMPTY_PULLED_SNAPSHOT,
        recipes: [
          { id: 'r1', name: 'Ricetta Da Eliminare', deletedAt: null },
          { id: 'r2', name: 'Ricetta Attiva', deletedAt: null },
        ],
        nutritionLogs: [
          { id: 'nl1', customFoodName: 'Log Cancellato', caloriesConsumed: 200, deletedAt: null },
        ],
      },
    });

    const callOrder: string[] = [];

    const queuedId = await useOfflineSyncStore
      .getState()
      .enqueueMutation('CREATE_MEAL_SLOT', { name: 'Pre-Workout' }, 'slot_offline_1');

    mockApiPost.mockImplementationOnce(async () => {
      callOrder.push('POST:/sync/batch');
      return {
        data: {
          results: [{ id: queuedId, status: 'SYNCED', serverId: 'srv-slot-1' }],
          syncedAt: t2,
        },
      };
    });

    mockApiGet.mockImplementationOnce(async () => {
      callOrder.push('GET:/sync/pull');
      return {
        data: {
          serverTimestamp: t2,
          changes: {
            recipes: [{ id: 'r1', name: 'Ricetta Da Eliminare', deletedAt: t2 }],
            nutritionLogs: [{ id: 'nl1', customFoodName: 'Log Cancellato', deletedAt: t2 }],
            mealSlots: [{ id: 'srv-slot-1', clientSideId: queuedId, name: 'Pre-Workout', deletedAt: null }],
            settings: null,
          },
        },
      };
    });

    const syncResult = await useOfflineSyncStore.getState().syncAll();

    expect(callOrder).toEqual(['POST:/sync/batch', 'GET:/sync/pull']);
    expect(syncResult.push).toEqual({ synced: 1, failed: 0 });
    expect(syncResult.pull).toEqual({ updated: 1, deleted: 2, serverTimestamp: t2 });

    const state = useOfflineSyncStore.getState();
    expect(state.queue).toHaveLength(0);
    expect(state.lastPulledAt).toBe(t2);
    expect(state.pulledSnapshot.recipes.map((r) => r.id)).toEqual(['r2']);
    expect(state.pulledSnapshot.nutritionLogs).toHaveLength(0);
    expect(state.pulledSnapshot.mealSlots).toHaveLength(1);
  });

  it('supporta UPSERT_MUSCLE_THRESHOLD (weight 1), markSynced su SQLite e pull/tombstone di muscleVolumeThresholds', async () => {
    expect(getMutationOrderWeight('UPSERT_MUSCLE_THRESHOLD')).toBe(1);
    mockStorage[AUTH_TOKEN_KEY] = 'mock-bearer-token';

    resetDatabaseForTests();
    const db = new NodeSqliteAdapter();
    await initializeDatabase(db, { skipLegacyMigration: true });

    try {
      const localThresh = upsertMuscleVolumeThreshold(
        {
          muscleGroup: AnatomicalMuscleGroup.CHEST,
          mesocycleKey: '',
          mev: 10,
          mavMin: 14,
          mavMax: 20,
          mrv: 24,
          clientSideId: 'thresh-cid-chest-1',
          syncStatus: 'PENDING_SYNC',
        },
        db,
      );

      const store = useOfflineSyncStore.getState();
      const mutId = await store.enqueueMutation(
        'UPSERT_MUSCLE_THRESHOLD',
        {
          clientSideId: localThresh.clientSideId,
          mesocycleKey: localThresh.mesocycleKey,
          muscleGroup: localThresh.muscleGroup,
          mev: localThresh.mev,
          mavMin: localThresh.mavMin,
          mavMax: localThresh.mavMax,
          mrv: localThresh.mrv,
        },
        localThresh.clientSideId!,
      );

      mockApiPost.mockResolvedValueOnce({
        data: {
          results: [{ id: mutId, status: 'SYNCED', serverId: 'srv-thresh-chest-1' }],
          syncedAt: '2026-12-22T10:00:00.000Z',
        },
      });

      const flushRes = await store.flushQueue(db);
      expect(flushRes).toEqual({ synced: 1, failed: 0 });

      const afterFlush = listMuscleVolumeThresholds('', db).find(
        (t) => t.muscleGroup === AnatomicalMuscleGroup.CHEST,
      );
      expect(afterFlush?.syncStatus).toBe('SYNCED');
      expect(afterFlush?.serverId).toBe('srv-thresh-chest-1');

      // Initial pull hydrates muscleVolumeThresholds into both snapshot and SQLite
      mockApiGet.mockResolvedValueOnce({
        data: {
          data: {
            serverTimestamp: '2026-12-22T11:00:00.000Z',
            changes: {
              muscleVolumeThresholds: [
                {
                  id: 'srv-thresh-lats-1',
                  clientSideId: 'thresh-cid-lats-1',
                  mesocycleKey: 'meso-hypertrophy',
                  muscleGroup: 'LATS',
                  mev: 12,
                  mavMin: 16,
                  mavMax: 22,
                  mrv: 26,
                  clientUpdatedAt: '2026-12-22T10:55:00.000Z',
                },
              ],
            },
          },
        },
      });

      const pullRes1 = await useOfflineSyncStore.getState().pullSyncChanges(db);
      expect(pullRes1.updated).toBe(1);
      expect(useOfflineSyncStore.getState().pulledSnapshot.muscleVolumeThresholds).toHaveLength(1);
      const latsRow = listMuscleVolumeThresholds('meso-hypertrophy', db).find(
        (t) => t.muscleGroup === AnatomicalMuscleGroup.LATS,
      );
      expect(latsRow?.serverId).toBe('srv-thresh-lats-1');
      expect(latsRow?.mev).toBe(12);
      expect(latsRow?.mrv).toBe(26);

      // Incremental pull tombstone soft-deletes from SQLite and removes from pulledSnapshot
      mockApiGet.mockResolvedValueOnce({
        data: {
          data: {
            serverTimestamp: '2026-12-22T12:00:00.000Z',
            changes: {
              muscleVolumeThresholds: [
                {
                  id: 'srv-thresh-lats-1',
                  clientSideId: 'thresh-cid-lats-1',
                  mesocycleKey: 'meso-hypertrophy',
                  muscleGroup: 'LATS',
                  deletedAt: '2026-12-22T11:55:00.000Z',
                },
              ],
            },
          },
        },
      });

      const pullRes2 = await useOfflineSyncStore.getState().pullSyncChanges(db);
      expect(pullRes2.deleted).toBe(1);
      expect(useOfflineSyncStore.getState().pulledSnapshot.muscleVolumeThresholds ?? []).toHaveLength(0);
      expect(
        listMuscleVolumeThresholds('meso-hypertrophy', db).some(
          (t) => t.muscleGroup === AnatomicalMuscleGroup.LATS,
        ),
      ).toBe(false);
    } finally {
      resetDatabaseForTests();
    }
  });
});

