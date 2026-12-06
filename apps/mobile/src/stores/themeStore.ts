import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isDatabaseInitialized } from '../db/client';
import { getSettings, updateLocalSettings } from '../db/repositories/settingsRepository';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = '@harukaizen:theme';

export interface ThemeColors {
  isDark: boolean;
  background: string;
  surface: string;
  card: string;
  cardContainer: string;
  cardBorder: string;
  cardBorderGlow: string;
  primary: string;
  primaryContainer: string;
  primaryDark: string;
  primarySoft: string;
  onPrimary: string;
  secondary: string;
  secondaryContainer: string;
  accent: string;
  tertiary: string;
  tertiaryContainer: string;
  sakuraSoft: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  text: string;
  textMuted: string;
  textDim: string;
  outline: string;
  outlineVariant: string;
  onSurfaceVariant: string;
  shadow: string;
}

/**
 * Palette "Washi & Matcha" — Light-first default
 */
export const LIGHT_COLORS: ThemeColors = {
  isDark: false,
  background: '#F7F5F0',
  surface: '#F0EDE6',
  card: '#FFFFFF',
  cardContainer: '#EAE6DC',
  cardBorder: '#E4E0D6',
  cardBorderGlow: '#C8D8CE',
  primary: '#4F7A65',
  primaryContainer: '#3E6351',
  primaryDark: '#2E4C3E',
  primarySoft: 'rgba(79, 122, 101, 0.12)',
  onPrimary: '#FFFFFF',
  secondary: '#C98A63',
  secondaryContainer: '#F5E7DD',
  accent: '#C98A63',
  tertiary: '#D98B9A',
  tertiaryContainer: '#F8E7EB',
  sakuraSoft: 'rgba(217, 139, 154, 0.14)',
  danger: '#C75D5D',
  dangerSoft: 'rgba(199, 93, 93, 0.11)',
  warning: '#C48341',
  text: '#1F2924',
  textMuted: '#5B6860',
  textDim: '#849188',
  outline: '#849188',
  outlineVariant: '#D8D3C7',
  onSurfaceVariant: '#5B6860',
  shadow: 'rgba(31, 41, 36, 0.08)',
};

/**
 * Palette "Zen Charcoal" — Soft dark mode toggle
 */
export const DARK_COLORS: ThemeColors = {
  isDark: true,
  background: '#151817',
  surface: '#1B1F1D',
  card: '#202523',
  cardContainer: '#282F2C',
  cardBorder: '#2F3834',
  cardBorderGlow: '#3D564A',
  primary: '#73A88E',
  primaryContainer: '#568971',
  primaryDark: '#3A5E4D',
  primarySoft: 'rgba(115, 168, 142, 0.15)',
  onPrimary: '#0F1F18',
  secondary: '#D99F7B',
  secondaryContainer: '#3B2D24',
  accent: '#D99F7B',
  tertiary: '#E39EAB',
  tertiaryContainer: '#3E292F',
  sakuraSoft: 'rgba(227, 158, 171, 0.15)',
  danger: '#E07A7A',
  dangerSoft: 'rgba(224, 122, 122, 0.15)',
  warning: '#DFA366',
  text: '#EEF2EF',
  textMuted: '#A3B0A8',
  textDim: '#748279',
  outline: '#748279',
  outlineVariant: '#2F3834',
  onSurfaceVariant: '#A3B0A8',
  shadow: 'rgba(0, 0, 0, 0.35)',
};

interface ThemeState {
  mode: ThemeMode;
  isLoaded: boolean;
  initTheme: () => Promise<ThemeMode>;
  setTheme: (mode: ThemeMode) => Promise<void>;
  toggleTheme: () => Promise<void>;
}

let hasExplicitThemeChange = false;

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: 'light',
  isLoaded: false,

  initTheme: async () => {
    try {
      const saved = await AsyncStorage.getItem(THEME_STORAGE_KEY);
      if (hasExplicitThemeChange) {
        set({ isLoaded: true });
        return get().mode;
      }
      let resolved: ThemeMode = saved === 'dark' || saved === 'light' ? saved : 'light';
      if (!saved && isDatabaseInitialized()) {
        try {
          const settings = getSettings();
          resolved = settings.isDarkMode ? 'dark' : 'light';
        } catch {
          // Ignore SQLite read errors during boot
        }
      }
      set({ mode: resolved, isLoaded: true });
      return resolved;
    } catch (err) {
      console.warn('[ThemeStore] Errore lettura tema da AsyncStorage:', err);
      set({ isLoaded: true });
      return get().mode;
    }
  },

  setTheme: async (mode: ThemeMode) => {
    hasExplicitThemeChange = true;
    set({ mode, isLoaded: true });
    try {
      await AsyncStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch (err) {
      console.warn('[ThemeStore] Errore salvataggio tema:', err);
    }
    if (isDatabaseInitialized()) {
      try {
        const current = getSettings();
        updateLocalSettings(
          { isDarkMode: mode === 'dark' },
          { syncStatus: current.appMode === 'CLOUD_PAIRED' ? 'PENDING' : 'LOCAL_ONLY' },
        );
      } catch (err) {
        console.warn('[ThemeStore] Errore aggiornamento tema in SQLite:', err);
      }
    }
  },

  toggleTheme: async () => {
    const nextMode: ThemeMode = get().mode === 'light' ? 'dark' : 'light';
    await get().setTheme(nextMode);
  },
}));

export function useThemeColors(): ThemeColors {
  const mode = useThemeStore((state) => state.mode);
  return mode === 'dark' ? DARK_COLORS : LIGHT_COLORS;
}
