import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  AnatomicalMuscleGroup,
  MuscleVolumeStatus,
  calculateMuscleVolumeHeatmap,
  getNextActiveSet,
  resolveUndoSetEffect,
  validateMuscleVolumeThresholds,
} from '@harukaizen/shared';
import {
  useOfflineSyncStore,
  AUTH_TOKEN_KEY,
  OFFLINE_OUTBOX_STORAGE_KEY,
  EMPTY_PULLED_SNAPSHOT,
} from './offlineSyncQueue.js';
import { apiClient } from './api.js';
import { NodeSqliteAdapter } from '../../test/nodeSqliteAdapter';
import { initializeDatabase, resetDatabaseForTests } from '../db/client';
import {
  getLocalMuscleVolumeHeatmap,
  upsertMuscleVolumeThreshold,
} from '../db/repositories/muscleVolumeRepository';

const mockStorage = vi.hoisted(() => ({}) as Record<string, string>);

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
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

describe('Sprint 9 — Offline Queue Stress (50+ ops), Superset & SQLite Heatmap Edge Cases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(mockStorage)) {
      delete mockStorage[key];
    }
    mockStorage[AUTH_TOKEN_KEY] = 'jwt-stress-token';
    resetDatabaseForTests();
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

  it('reconciles 60 mixed offline mutations across 2 chunks (50 + 10) with mid-flight chunk-2 drop and zero duplicates on retry', async () => {
    const store = useOfflineSyncStore.getState();
    const enqueuedIds: string[] = [];

    for (let i = 0; i < 60; i += 1) {
      let id: string;
      if (i % 5 === 0) {
        id = await store.enqueueMutation('UPSERT_MUSCLE_THRESHOLD', {
          muscleGroup: AnatomicalMuscleGroup.CHEST,
          mesocycleKey: '',
          mev: 6,
          mavMin: 10,
          mavMax: 16,
          mrv: 22,
        });
      } else if (i % 5 === 1) {
        id = await store.enqueueMutation('CREATE_WORKOUT_LOG', {
          dayNameSnapshot: `Superset Stress ${i}`,
          exercises: [
            {
              exerciseNameSnapshot: 'Panca Piana',
              blockId: `blk-${i}`,
              blockType: 'SUPERSET',
              blockPosition: 1,
              roundRestSeconds: 90,
              sets: [{ setNumber: 1, setType: 'WORKING', weightKg: 80, repsCompleted: 8 }],
            },
            {
              exerciseNameSnapshot: 'Rematore',
              blockId: `blk-${i}`,
              blockType: 'SUPERSET',
              blockPosition: 2,
              roundRestSeconds: 90,
              sets: [{ setNumber: 1, setType: 'WORKING', weightKg: 60, repsCompleted: 10 }],
            },
          ],
        });
      } else if (i % 5 === 2) {
        id = await store.enqueueMutation('CREATE_HYDRATION_LOG', {
          amountMl: 250,
          loggedAt: new Date().toISOString(),
        });
      } else if (i % 5 === 3) {
        id = await store.enqueueMutation('CREATE_NUTRITION_LOG', {
          foodName: `Riso ${i}`,
          calories: 300,
        });
      } else {
        id = await store.enqueueMutation('UPDATE_SETTINGS', {
          dailyWaterTargetMl: 2500 + i,
        });
      }
      enqueuedIds.push(id);
    }

    expect(useOfflineSyncStore.getState().queue).toHaveLength(60);

    const seenOnServer = new Set<string>();
    const duplicateIds: string[] = [];

    // First flush: chunk 1 (50 ops) succeeds, chunk 2 (10 ops) fails with network drop
    mockApiPost.mockImplementationOnce(async (_url: string, body: { mutations: { id: string }[] }) => {
      expect(body.mutations).toHaveLength(50);
      for (const m of body.mutations) {
        if (seenOnServer.has(m.id)) duplicateIds.push(m.id);
        seenOnServer.add(m.id);
      }
      return {
        data: {
          results: body.mutations.map((m) => ({
            id: m.id,
            status: 'SYNCED',
            serverId: `srv-${m.id}`,
          })),
        },
      };
    });
    mockApiPost.mockRejectedValueOnce(new Error('Network Error: airplane mode re-enabled'));

    const firstFlush = await useOfflineSyncStore.getState().flushQueue();
    expect(firstFlush.synced).toBe(50);
    expect(firstFlush.failed).toBe(10);

    // Chunk 1 must already be removed from BOTH memory store and persisted AsyncStorage
    expect(useOfflineSyncStore.getState().queue).toHaveLength(10);
    const persistedAfterDrop = JSON.parse(mockStorage[OFFLINE_OUTBOX_STORAGE_KEY] || '[]');
    expect(persistedAfterDrop).toHaveLength(10);
    expect(useOfflineSyncStore.getState().isSyncing).toBe(false);

    // Second flush (after reconnect): ONLY remaining 10 ops are sent, 0 duplicates
    mockApiPost.mockImplementationOnce(async (_url: string, body: { mutations: { id: string }[] }) => {
      expect(body.mutations).toHaveLength(10);
      for (const m of body.mutations) {
        if (seenOnServer.has(m.id)) duplicateIds.push(m.id);
        seenOnServer.add(m.id);
      }
      return {
        data: {
          results: body.mutations.map((m) => ({
            id: m.id,
            status: 'SYNCED',
            serverId: `srv-${m.id}`,
          })),
        },
      };
    });

    const secondFlush = await useOfflineSyncStore.getState().flushQueue();
    expect(secondFlush.synced).toBe(10);
    expect(secondFlush.failed).toBe(0);
    expect(useOfflineSyncStore.getState().queue).toHaveLength(0);
    expect(duplicateIds).toEqual([]);
    expect(seenOnServer.size).toBe(60);
    for (const id of enqueuedIds) {
      expect(seenOnServer.has(id)).toBe(true);
    }
  });

  it('does not double-increment retryCount on chunk-1 item failures when chunk-2 throws a network error', async () => {
    const store = useOfflineSyncStore.getState();
    const ids: string[] = [];
    for (let i = 0; i < 52; i += 1) {
      ids.push(await store.enqueueMutation('CREATE_HYDRATION_LOG', { amountMl: 200 }));
    }

    let erroredId = '';
    mockApiPost.mockImplementationOnce(async (_url: string, body: { mutations: { id: string }[] }) => ({
      data: {
        results: body.mutations.map((m, idx) => {
          if (idx === 0) {
            erroredId = m.id;
            return { id: m.id, status: 'ERROR', error: 'Validation failed' };
          }
          return { id: m.id, status: 'SYNCED', serverId: `srv-${m.id}` };
        }),
      },
    }));
    mockApiPost.mockRejectedValueOnce(new Error('Connection reset'));

    const res = await useOfflineSyncStore.getState().flushQueue();
    expect(res.synced).toBe(49);
    const remaining = useOfflineSyncStore.getState().queue;
    expect(remaining).toHaveLength(3); // 1 chunk-1 error + 2 chunk-2 unsent
    const failedItem = remaining.find((m) => m.id === erroredId);
    expect(failedItem?.retryCount).toBe(1);
    expect(failedItem?.lastError).toBe('Validation failed');
  });

  it('drains ALREADY_SYNCED idempotent replay responses without error loops', async () => {
    const store = useOfflineSyncStore.getState();
    const id1 = await store.enqueueMutation('CREATE_HYDRATION_LOG', { amountMl: 500 });
    const id2 = await store.enqueueMutation('CREATE_HYDRATION_LOG', { amountMl: 250 });

    mockApiPost.mockResolvedValueOnce({
      data: {
        results: [
          { id: id1, status: 'ALREADY_SYNCED', serverId: 'srv-1' },
          { id: id2, status: 'ALREADY_SYNCED', serverId: 'srv-2' },
        ],
      },
    });

    const result = await useOfflineSyncStore.getState().flushQueue();
    expect(result).toEqual({ synced: 2, failed: 0 });
    expect(useOfflineSyncStore.getState().queue).toHaveLength(0);
  });

  it('handles asymmetric superset (A1=4, A2=3), warmup exclusion, and mid-round undo deterministically', () => {
    const session = {
      exercises: [
        {
          id: 'ex-a1',
          orderIndex: 0,
          blockId: 'blk-a',
          blockType: 'SUPERSET',
          blockPosition: 1,
          roundRestSeconds: 120,
          intraBlockRestSeconds: 15,
          sets: [
            { id: 'a1-wu', setType: 'WARMUP', isWarmup: true, isCompleted: true, orderIndex: 1 },
            { id: 'a1-1', setType: 'WORKING', isCompleted: true, orderIndex: 2 },
            { id: 'a1-2', setType: 'WORKING', isCompleted: true, orderIndex: 3 },
            { id: 'a1-3', setType: 'WORKING', isCompleted: true, orderIndex: 4 },
            { id: 'a1-4', setType: 'WORKING', isCompleted: false, orderIndex: 5 },
          ],
        },
        {
          id: 'ex-a2',
          orderIndex: 1,
          blockId: 'blk-a',
          blockType: 'SUPERSET',
          blockPosition: 2,
          roundRestSeconds: 120,
          intraBlockRestSeconds: 15,
          sets: [
            { id: 'a2-1', setType: 'WORKING', isCompleted: true, orderIndex: 1 },
            { id: 'a2-2', setType: 'WORKING', isCompleted: true, orderIndex: 2 },
            { id: 'a2-3', setType: 'WORKING', isCompleted: true, orderIndex: 3 },
          ],
        },
      ],
    };

    // After completing a2-3 (round 3), A2 is done while A1 still has a1-4 left
    const decision = getNextActiveSet(session, 'a2-3');
    expect(decision.nextExerciseId).toBe('ex-a1');
    expect(decision.nextSetId).toBe('a1-4');
    expect(decision.timerAction).toBe('END_OF_ROUND');
    expect(decision.restSeconds).toBe(120);

    // Warmup completion never starts round rest
    const wuDecision = getNextActiveSet(session, 'a1-wu');
    expect(wuDecision.reason).toBe('WARMUP_EXCLUDED');
    expect(wuDecision.timerAction).toBe('NONE');

    // Undoing a2-3 cancels active END_OF_ROUND timer and focuses back on a2-3
    const undo = resolveUndoSetEffect(session, 'a2-3', {
      isActive: true,
      restKind: 'END_OF_ROUND',
      blockId: 'blk-a',
      exerciseId: 'ex-a2',
    });
    expect(undo.cancelRestTimer).toBe(true);
    expect(undo.focusSetId).toBe('a2-3');
  });

  it('validates SQLite Muscle Volume Heatmap edge cases (NO_DATA, invalid thresholds, fractional dedup)', () => {
    const adapter = new NodeSqliteAdapter();
    initializeDatabase(adapter);

    const emptyHeatmap = getLocalMuscleVolumeHeatmap({ weeks: 1 }, adapter);
    expect(emptyHeatmap.muscles).toHaveLength(13);
    expect(emptyHeatmap.muscles.every((m) => m.status === MuscleVolumeStatus.NO_DATA)).toBe(true);

    // Invalid ordering rejected
    const invalidCheck = validateMuscleVolumeThresholds({
      mev: 18,
      mavMin: 12,
      mavMax: 16,
      mrv: 10,
    });
    expect(invalidCheck.valid).toBe(false);

    // Valid user threshold persists cleanly in SQLite v6
    upsertMuscleVolumeThreshold(
      {
        muscleGroup: AnatomicalMuscleGroup.CHEST,
        mesocycleKey: '',
        mev: 6,
        mavMin: 10,
        mavMax: 16,
        mrv: 20,
      },
      adapter,
    );
    const updated = getLocalMuscleVolumeHeatmap({ weeks: 1 }, adapter);
    const chest = updated.muscles.find((m) => m.muscleGroup === AnatomicalMuscleGroup.CHEST);
    expect(chest?.thresholdSource).toBe('USER');
    expect(chest?.thresholds.mev).toBe(6);

    // Pure engine deduplicates primary from secondary and excludes warmup
    const calc = calculateMuscleVolumeHeatmap({
      sessions: [
        {
          logId: 's1',
          exercises: [
            {
              exerciseName: 'Bench Press',
              primaryMuscleGroup: AnatomicalMuscleGroup.CHEST,
              secondaryMuscleGroups: [
                AnatomicalMuscleGroup.CHEST,
                AnatomicalMuscleGroup.TRICEPS,
                AnatomicalMuscleGroup.TRICEPS,
              ],
              sets: [
                { setType: 'WORKING', isCompleted: true },
                { setType: 'WARMUP', isCompleted: true },
              ],
            },
          ],
        },
      ],
      secondaryWeight: 0.5,
    });
    const chestRes = calc.muscles.find((m) => m.muscleGroup === AnatomicalMuscleGroup.CHEST);
    const triRes = calc.muscles.find((m) => m.muscleGroup === AnatomicalMuscleGroup.TRICEPS);
    expect(chestRes?.effectiveSets).toBe(1);
    expect(chestRes?.secondarySets).toBe(0);
    expect(triRes?.effectiveSets).toBe(0.5);
  });
});
