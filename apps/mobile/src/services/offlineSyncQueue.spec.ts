import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mocks per moduli React Native ed Expo
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

vi.mock('expo-constants', () => ({
  default: {
    expoConfig: { hostUri: 'localhost:8081' },
  },
}));

const mockStorage: Record<string, string> = {};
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

vi.mock('./api', () => ({
  apiClient: {
    post: vi.fn(),
  },
  getAccessToken: vi.fn(async () => mockStorage['@harukaizen:auth_token'] || null),
}));

import {
  useOfflineSyncStore,
  OFFLINE_OUTBOX_STORAGE_KEY,
  AUTH_TOKEN_KEY,
  WINNER_RECORDS_STORAGE_KEY,
  subscribeToWinnerRecords,
} from './offlineSyncQueue.js';
import { apiClient } from './api.js';
import AsyncStorage from '@react-native-async-storage/async-storage';

const mockApiPost = apiClient.post as ReturnType<typeof vi.fn>;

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
});
