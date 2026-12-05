import { create } from 'zustand';
import {
  DEFAULT_EXPERIENCE_MODE,
  EXPERIENCE_MODE_METADATA,
  ExperienceMode,
  isExperienceMode,
  normalizeExperienceMode,
} from '@harukaizen/shared';
import { initializeDatabase, isDatabaseInitialized } from '../db/client';
import {
  getExperienceMode as readExperienceModeFromDb,
  markSettingsSynced,
  setExperienceMode as writeExperienceModeToDb,
  upsertSettingsFromServer,
} from '../db/repositories/settingsRepository';
import { apiClient, getAccessToken } from '../services/api';
import { useOfflineSyncStore } from '../services/offlineSyncQueue';

export { DEFAULT_EXPERIENCE_MODE, EXPERIENCE_MODE_METADATA, ExperienceMode };

export interface ExperienceModeState {
  experienceMode: ExperienceMode;
  isSimple: boolean;
  isAdvanced: boolean;
  isLoaded: boolean;
  isUpdating: boolean;

  initExperienceMode: () => Promise<ExperienceMode>;
  setExperienceMode: (
    mode: ExperienceMode,
    options?: { skipRemoteSync?: boolean },
  ) => Promise<void>;
  toggleExperienceMode: () => Promise<void>;
  syncFromServerSettings: (settingsPayload: Record<string, any> | null | undefined) => Promise<void>;
}

let hasExplicitModeChange = false;

async function ensureDbReady(): Promise<void> {
  if (!isDatabaseInitialized()) {
    await initializeDatabase();
  }
}

export const useExperienceModeStore = create<ExperienceModeState>((set, get) => ({
  experienceMode: DEFAULT_EXPERIENCE_MODE,
  isSimple: true,
  isAdvanced: false,
  isLoaded: false,
  isUpdating: false,

  initExperienceMode: async () => {
    try {
      await ensureDbReady();
      if (hasExplicitModeChange) {
        set({ isLoaded: true });
        return get().experienceMode;
      }

      const persistedMode = readExperienceModeFromDb();
      set({
        experienceMode: persistedMode,
        isSimple: persistedMode === ExperienceMode.SIMPLE,
        isAdvanced: persistedMode === ExperienceMode.ADVANCED,
        isLoaded: true,
      });
      return persistedMode;
    } catch (err) {
      console.warn('[ExperienceModeStore] Errore lettura modalità da SQLite:', err);
      set({ isLoaded: true });
      return get().experienceMode;
    }
  },

  setExperienceMode: async (
    mode: ExperienceMode,
    options?: { skipRemoteSync?: boolean },
  ) => {
    const normalized = normalizeExperienceMode(mode);
    const nowIso = new Date().toISOString();
    hasExplicitModeChange = true;

    set({
      experienceMode: normalized,
      isSimple: normalized === ExperienceMode.SIMPLE,
      isAdvanced: normalized === ExperienceMode.ADVANCED,
      isLoaded: true,
    });

    try {
      await ensureDbReady();
      writeExperienceModeToDb(normalized, { clientUpdatedAt: nowIso });
    } catch (err) {
      console.warn('[ExperienceModeStore] Errore persistenza SQLite:', err);
    }

    if (options?.skipRemoteSync) {
      return;
    }

    const token = await getAccessToken().catch(() => null);
    if (!token) {
      return;
    }

    set({ isUpdating: true });
    try {
      await apiClient.patch('/settings', {
        experienceMode: normalized,
        clientUpdatedAt: nowIso,
      });
      if (isDatabaseInitialized()) {
        markSettingsSynced(nowIso);
      }
    } catch (err: any) {
      const status = err?.response?.status;
      if (!status || status >= 500 || status === 408 || status === 429) {
        await useOfflineSyncStore
          .getState()
          .enqueueMutation('UPDATE_SETTINGS', {
            experienceMode: normalized,
            clientUpdatedAt: nowIso,
          })
          .catch(() => null);
      } else {
        console.warn('[ExperienceModeStore] Sync remoto impostazioni rifiutato:', err?.message || err);
      }
    } finally {
      set({ isUpdating: false });
    }
  },

  toggleExperienceMode: async () => {
    const nextMode =
      get().experienceMode === ExperienceMode.ADVANCED
        ? ExperienceMode.SIMPLE
        : ExperienceMode.ADVANCED;
    await get().setExperienceMode(nextMode);
  },

  syncFromServerSettings: async (settingsPayload: Record<string, any> | null | undefined) => {
    if (!settingsPayload || typeof settingsPayload !== 'object') {
      return;
    }

    try {
      await ensureDbReady();
      const updated = upsertSettingsFromServer(settingsPayload);
      const resolvedMode = isExperienceMode(updated.experienceMode)
        ? updated.experienceMode
        : DEFAULT_EXPERIENCE_MODE;

      set({
        experienceMode: resolvedMode,
        isSimple: resolvedMode === ExperienceMode.SIMPLE,
        isAdvanced: resolvedMode === ExperienceMode.ADVANCED,
        isLoaded: true,
      });
    } catch (err) {
      console.warn('[ExperienceModeStore] Errore riconciliazione settings server:', err);
    }
  },
}));

export function resetExperienceModeStoreForTests(): void {
  hasExplicitModeChange = false;
  useExperienceModeStore.setState({
    experienceMode: DEFAULT_EXPERIENCE_MODE,
    isSimple: true,
    isAdvanced: false,
    isLoaded: false,
    isUpdating: false,
  });
}
