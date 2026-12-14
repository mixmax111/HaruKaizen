'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  DEFAULT_EXPERIENCE_MODE,
  ExperienceMode,
  isExperienceMode,
  normalizeExperienceMode,
} from '@harukaizen/shared';
import { apiClient } from './api';
import { useAuth } from './auth-context';

const SIMPLE_MODE = (ExperienceMode?.SIMPLE ?? 'SIMPLE') as ExperienceMode;
const ADVANCED_MODE = (ExperienceMode?.ADVANCED ?? 'ADVANCED') as ExperienceMode;
const SAFE_DEFAULT_MODE = (DEFAULT_EXPERIENCE_MODE ?? SIMPLE_MODE) as ExperienceMode;

const EXPERIENCE_MODE_STORAGE_KEY = 'harukaizen-experience-mode';
const EXPERIENCE_MODE_EVENT_NAME = 'harukaizen-experience-mode-change';

interface ExperienceModeContextType {
  experienceMode: ExperienceMode;
  isSimple: boolean;
  isAdvanced: boolean;
  isUpdating: boolean;
  setExperienceMode: (mode: ExperienceMode) => Promise<void>;
  toggleExperienceMode: () => Promise<void>;
}

const ExperienceModeContext = createContext<ExperienceModeContextType>({
  experienceMode: SAFE_DEFAULT_MODE,
  isSimple: true,
  isAdvanced: false,
  isUpdating: false,
  setExperienceMode: async () => {},
  toggleExperienceMode: async () => {},
});

function readStoredExperienceMode(): ExperienceMode {
  if (typeof window === 'undefined') return SAFE_DEFAULT_MODE;
  try {
    return normalizeExperienceMode(
      window.localStorage.getItem(EXPERIENCE_MODE_STORAGE_KEY)
    );
  } catch {
    return SAFE_DEFAULT_MODE;
  }
}

function writeStoredExperienceMode(mode: ExperienceMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXPERIENCE_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignora errori di storage in contesti ristretti
  }
  window.dispatchEvent(new Event(EXPERIENCE_MODE_EVENT_NAME));
}

function subscribeExperienceMode(callback: () => void) {
  if (typeof window === 'undefined') return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (!event.key || event.key === EXPERIENCE_MODE_STORAGE_KEY) {
      callback();
    }
  };
  const handleCustom = () => callback();
  window.addEventListener('storage', handleStorage);
  window.addEventListener(EXPERIENCE_MODE_EVENT_NAME, handleCustom);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(EXPERIENCE_MODE_EVENT_NAME, handleCustom);
  };
}

export function ExperienceModeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, refreshProfile } = useAuth();
  const [isUpdating, setIsUpdating] = useState(false);
  const lastHydratedSignatureRef = useRef<string | null>(null);
  const isPersistingRef = useRef(false);

  const experienceMode = useSyncExternalStore<ExperienceMode>(
    subscribeExperienceMode,
    readStoredExperienceMode,
    () => SAFE_DEFAULT_MODE
  );

  // Sincronizza in modo sicuro la preferenza dal profilo backend senza setState in useEffect
  useEffect(() => {
    if (!user?.id) {
      lastHydratedSignatureRef.current = null;
      return;
    }
    if (isPersistingRef.current) return;

    const serverMode = user.userSettings?.experienceMode;
    if (!isExperienceMode(serverMode)) return;

    const signature = `${user.id}:${serverMode}`;
    if (lastHydratedSignatureRef.current === signature) return;
    lastHydratedSignatureRef.current = signature;

    if (readStoredExperienceMode() !== serverMode) {
      writeStoredExperienceMode(serverMode);
    }
  }, [user?.id, user?.userSettings?.experienceMode]);

  const setExperienceMode = useCallback(
    async (next: ExperienceMode) => {
      const normalizedNext = normalizeExperienceMode(next);
      const current = readStoredExperienceMode();
      if (current === normalizedNext && (!user?.id || user.userSettings?.experienceMode === normalizedNext)) {
        return;
      }

      writeStoredExperienceMode(normalizedNext);
      if (user?.id) {
        lastHydratedSignatureRef.current = `${user.id}:${normalizedNext}`;
        isPersistingRef.current = true;
        setIsUpdating(true);
        try {
          await apiClient.patch('/settings', { experienceMode: normalizedNext });
          await refreshProfile().catch(() => undefined);
        } catch (err: unknown) {
          console.warn('Impossibile sincronizzare la modalità esperienza:', err);
        } finally {
          isPersistingRef.current = false;
          setIsUpdating(false);
        }
      }
    },
    [user, refreshProfile]
  );

  const toggleExperienceMode = useCallback(async () => {
    const next =
      readStoredExperienceMode() === ADVANCED_MODE
        ? SIMPLE_MODE
        : ADVANCED_MODE;
    await setExperienceMode(next);
  }, [setExperienceMode]);

  return (
    <ExperienceModeContext.Provider
      value={{
        experienceMode,
        isSimple: experienceMode === SIMPLE_MODE,
        isAdvanced: experienceMode === ADVANCED_MODE,
        isUpdating,
        setExperienceMode,
        toggleExperienceMode,
      }}
    >
      {children}
    </ExperienceModeContext.Provider>
  );
}

export const useExperienceMode = () => useContext(ExperienceModeContext);
