import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExperienceMode } from '@harukaizen/shared';
import { NodeSqliteAdapter } from '../../test/nodeSqliteAdapter';
import { initializeDatabase, resetDatabaseForTests } from '../db/client';
import { getSettings } from '../db/repositories/settingsRepository';
import {
  resetExperienceModeStoreForTests,
  useExperienceModeStore,
} from './experienceModeStore';
import { apiClient, getAccessToken } from '../services/api';
import { useOfflineSyncStore } from '../services/offlineSyncQueue';

vi.mock('../services/api', () => ({
  AUTH_TOKEN_KEY: 'harukaizen.auth_token',
  REFRESH_TOKEN_KEY: 'harukaizen.refresh_token',
  apiClient: {
    patch: vi.fn(),
    post: vi.fn(),
    get: vi.fn(),
  },
  getAccessToken: vi.fn(async () => null),
}));

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    fetch: vi.fn(async () => ({ isConnected: false, isInternetReachable: false })),
  },
}));

describe('Mobile experienceModeStore (SQLite persistence & preservation)', () => {
  let adapter: NodeSqliteAdapter;

  beforeEach(async () => {
    vi.clearAllMocks();
    resetDatabaseForTests();
    resetExperienceModeStoreForTests();
    useOfflineSyncStore.setState({ queue: [] });
    adapter = new NodeSqliteAdapter(':memory:');
    await initializeDatabase(adapter, { skipLegacyMigration: true });
  });

  afterEach(() => {
    resetDatabaseForTests();
    resetExperienceModeStoreForTests();
  });

  it('defaults to SIMPLE mode and hydrates cleanly from SQLite local_settings', async () => {
    const resolved = await useExperienceModeStore.getState().initExperienceMode();
    expect(resolved).toBe(ExperienceMode.SIMPLE);
    expect(useExperienceModeStore.getState().experienceMode).toBe(ExperienceMode.SIMPLE);
    expect(useExperienceModeStore.getState().isSimple).toBe(true);
    expect(useExperienceModeStore.getState().isAdvanced).toBe(false);
    expect(getSettings(adapter).experienceMode).toBe(ExperienceMode.SIMPLE);
  });

  it('persists toggle changes to SQLite and preserves saved advanced fields when downgrading ADVANCED -> SIMPLE', async () => {
    adapter.runSync(
      `UPDATE local_settings
       SET preferred_llm_provider = 'local_custom',
           preferred_llm_model = 'llama3.3:70b',
           custom_llm_base_url = 'http://192.168.1.50:11434/v1',
           target_calories = 2650,
           target_fiber_g = 38`,
    );

    await useExperienceModeStore.getState().setExperienceMode(ExperienceMode.ADVANCED);
    expect(useExperienceModeStore.getState().isAdvanced).toBe(true);
    expect(getSettings(adapter).experienceMode).toBe(ExperienceMode.ADVANCED);

    await useExperienceModeStore.getState().toggleExperienceMode();
    expect(useExperienceModeStore.getState().experienceMode).toBe(ExperienceMode.SIMPLE);
    expect(useExperienceModeStore.getState().isSimple).toBe(true);

    // Reload store from SQLite to confirm persistence
    resetExperienceModeStoreForTests();
    const reloaded = await useExperienceModeStore.getState().initExperienceMode();
    expect(reloaded).toBe(ExperienceMode.SIMPLE);

    // Critical data preservation invariant: advanced settings remain intact in SQLite
    const persisted = getSettings(adapter);
    expect(persisted.experienceMode).toBe(ExperienceMode.SIMPLE);
    expect(persisted.preferredLlmProvider).toBe('local_custom');
    expect(persisted.preferredLlmModel).toBe('llama3.3:70b');
    expect(persisted.customLlmBaseUrl).toBe('http://192.168.1.50:11434/v1');
    expect(persisted.targetCalories).toBe(2650);
    expect(persisted.targetFiberG).toBe(38);
  });

  it('syncs PATCH /settings when authenticated and falls back to offlineSyncQueue UPDATE_SETTINGS on network error', async () => {
    vi.mocked(getAccessToken).mockResolvedValue('valid-jwt');
    vi.mocked(apiClient.patch).mockResolvedValueOnce({ data: { experienceMode: 'ADVANCED' } });

    await useExperienceModeStore.getState().setExperienceMode(ExperienceMode.ADVANCED);
    expect(apiClient.patch).toHaveBeenCalledWith('/settings', {
      experienceMode: ExperienceMode.ADVANCED,
      clientUpdatedAt: expect.any(String),
    });
    expect(getSettings(adapter).syncStatus).toBe('SYNCED');

    // Simulate offline/503 error -> enqueues UPDATE_SETTINGS
    vi.mocked(apiClient.patch).mockRejectedValueOnce(new Error('Network Error'));
    await useExperienceModeStore.getState().setExperienceMode(ExperienceMode.SIMPLE);

    const queue = useOfflineSyncStore.getState().queue;
    expect(queue).toHaveLength(1);
    expect(queue[0].type).toBe('UPDATE_SETTINGS');
    expect(queue[0].payload.experienceMode).toBe(ExperienceMode.SIMPLE);
  });

  it('reconciles server settings via LWW without overwriting newer local pending changes', async () => {
    await useExperienceModeStore.getState().setExperienceMode(ExperienceMode.ADVANCED, {
      skipRemoteSync: true,
    });

    const olderServerTime = new Date(Date.now() - 60_000).toISOString();
    await useExperienceModeStore.getState().syncFromServerSettings({
      experienceMode: ExperienceMode.SIMPLE,
      clientUpdatedAt: olderServerTime,
    });
    expect(useExperienceModeStore.getState().experienceMode).toBe(ExperienceMode.ADVANCED);

    const newerServerTime = new Date(Date.now() + 60_000).toISOString();
    await useExperienceModeStore.getState().syncFromServerSettings({
      experienceMode: ExperienceMode.SIMPLE,
      clientUpdatedAt: newerServerTime,
    });
    expect(useExperienceModeStore.getState().experienceMode).toBe(ExperienceMode.SIMPLE);
    expect(getSettings(adapter).syncStatus).toBe('SYNCED');
  });
});
