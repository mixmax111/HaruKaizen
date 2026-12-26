import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
  Linking,
  Platform,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Circle, Path } from 'react-native-svg';
import {
  CREA_CATALOG_ATTRIBUTION,
  DEFAULT_TARGET_MODE_SETTINGS,
  DailyMicronutrientItemSummary,
  DailyMicronutrientSummary,
  DayType,
  DayTypeSource,
  HYDRATION_QUICK_PRESETS_ML,
  TargetModeSettings,
  normalizeTargetModeSettings,
} from '@harukaizen/shared';
import { BarcodeScannerModal, ScannedFoodResult } from '../../src/components/BarcodeScannerModal';
import { QuickAddModal } from '../../src/components/nutrition/QuickAddModal';
import { RecipeEditorModal } from '../../src/components/nutrition/RecipeEditorModal';
import {
  AiMealEstimateResult,
  AiMealEstimatorModal,
  MealTypeOption,
} from '../../src/components/nutrition/AiMealEstimatorModal';
import { DayTypeSettingsModal } from '../../src/components/nutrition/DayTypeSettingsModal';
import { generateClientSideId, useOfflineSyncStore } from '../../src/services/offlineSyncQueue';
import { apiClient } from '../../src/services/api';
import { isDatabaseInitialized } from '../../src/db/client';
import { listFoods, searchFoods, upsertFoodItem } from '../../src/db/repositories/foodRepository';
import {
  LocalFavoriteFoodRecord,
  listFavoriteFoods,
  toggleFavoriteFood,
} from '../../src/db/repositories/favoriteFoodRepository';
import {
  LocalAdaptiveTdeeState,
  createAndRespondAdaptiveCheckIn,
  getLocalAdaptiveTdeeState,
} from '../../src/db/repositories/adaptiveCheckInRepository';
import {
  listMealSlots,
  upsertMealSlotsFromServer,
} from '../../src/db/repositories/mealSlotRepository';
import {
  RecentLoggedFoodRecord,
  copyDayLogs,
  copyMealSlotLogs,
  createNutritionLog,
  getDailyNutritionSummary,
  listRecentLoggedFoods,
  markNutritionLogSynced,
  softDeleteNutritionLog,
  upsertNutritionLogFromServer,
} from '../../src/db/repositories/nutritionLogRepository';
import {
  DailyHydrationSummaryResult,
  LocalHydrationLogRecord,
  createHydrationLog,
  softDeleteHydrationLog,
  upsertHydrationLogFromServer,
} from '../../src/db/repositories/hydrationRepository';
import {
  listRecipes,
  logRecipeServings,
  softDeleteRecipe,
  upsertRecipeFromServer,
} from '../../src/db/repositories/recipeRepository';
import {
  UpdateLocalSettingsInput,
  buildSettingsSyncPayload,
  getSettings,
  updateLocalSettings,
} from '../../src/db/repositories/settingsRepository';
import { useAuthStore } from '../../src/stores/authStore';
import { hapticFeedback } from '../../src/utils/haptics';
import { scheduleMealReminder } from '../../src/services/notificationService';
import { searchFoodsDirect, syncOffFoodDeltaToBackend } from '../../src/services/openFoodFactsDirect';
import { ThemeColors, useThemeColors } from '../../src/stores/themeStore';
import { useExperienceModeStore } from '../../src/stores/experienceModeStore';
import { CameraIcon, CopyIcon, FlameIcon, LeafIcon, StarIcon } from '../../src/components/ZenIcons';
import { MedicalDisclaimerBanner } from '../../src/components/common/MedicalDisclaimerBanner';

const RECENT_FOODS_KEY = '@harukaizen:recent_scanned_foods';
const MAX_RECENT_FOODS = 15;

interface DynamicNutritionTargets {
  calories: number;
  proteins: number;
  carbs: number;
  fats: number;
  fiber: number;
  profileIncomplete: boolean;
  fiberDisplay: string;
  baseTargetCalories?: number;
  dayType?: DayType;
  dayTypeSource?: DayTypeSource;
  isDayTypeModulated?: boolean;
  adaptiveTdeeActive?: boolean;
  calorieDeltaKcal?: number;
  carbDeltaG?: number;
}

const FALLBACK_TARGETS: DynamicNutritionTargets = {
  calories: 2000,
  proteins: 140,
  carbs: 220,
  fats: 65,
  fiber: 28,
  profileIncomplete: true,
  fiberDisplay: '0g',
};

interface LoggedFoodItem {
  id: string;
  serverId?: string | null;
  clientSideId?: string | null;
  foodItemId?: string | null;
  recipeId?: string | null;
  name: string;
  brand?: string;
  grams: number;
  calories: number;
  proteins: number;
  carbs: number;
  fats: number;
  mealType: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';
}

interface MealSlotOption {
  id: string;
  name: string;
  slotOrder: number;
}

const MEAL_TYPE_LABELS: Record<LoggedFoodItem['mealType'], string> = {
  BREAKFAST: 'Colazione',
  LUNCH: 'Pranzo',
  DINNER: 'Cena',
  SNACK: 'Spuntino',
};

function SearchIcon({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="6.8" stroke={color} strokeWidth={1.85} />
      <Path
        d="M16.2 16.2L20.5 20.5"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function BellIcon({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 15.5V10.2C18 6.9 15.3 4.2 12 4.2C8.7 4.2 6 6.9 6 10.2V15.5L4.3 17.5H19.7L18 15.5Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M9.8 19.5C10.3 20.4 11.1 21 12 21C12.9 21 13.7 20.4 14.2 19.5"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function WaterDropIcon({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3.2C12 3.2 6.2 10.2 6.2 14.5C6.2 17.7033 8.79675 20.3 12 20.3C15.2033 20.3 17.8 17.7033 17.8 14.5C17.8 10.2 12 3.2 12 3.2Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M9.6 14.8C9.6 16.2 10.6 17.3 12 17.5"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function matchMealSlotId(
  mealType: LoggedFoodItem['mealType'],
  slots: MealSlotOption[]
): string | undefined {
  if (!slots.length) return undefined;
  const hints: Record<LoggedFoodItem['mealType'], string[]> = {
    BREAKFAST: ['colazione', 'breakfast'],
    LUNCH: ['pranzo', 'lunch'],
    DINNER: ['cena', 'dinner'],
    SNACK: ['spuntin', 'snack'],
  };
  const candidates = hints[mealType];
  const matched = slots.find((s) =>
    candidates.some((h) => s.name.toLowerCase().includes(h))
  );
  return matched?.id;
}

export default function NutritionScreen() {
  const colors = useThemeColors();
  const experienceMode = useExperienceModeStore((state) => state.experienceMode);
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const appMode = useAuthStore((state) => state.appMode);
  const isStandalone = appMode === 'STANDALONE';
  const isCloudPaired = appMode === 'CLOUD_PAIRED';

  const [activeSegment, setActiveSegment] = useState<'DIARY' | 'RECIPES'>('DIARY');

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [aiInitialMode, setAiInitialMode] = useState<'TEXT' | 'PHOTO'>('TEXT');
  const [isDayTypeModalOpen, setIsDayTypeModalOpen] = useState(false);
  const [isCopyYesterdayModalOpen, setIsCopyYesterdayModalOpen] = useState(false);
  const [yesterdaySummaryItems, setYesterdaySummaryItems] = useState<LoggedFoodItem[]>([]);
  const [isServingModalOpen, setIsServingModalOpen] = useState(false);
  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchSeqRef = useRef(0);

  const [pendingFood, setPendingFood] = useState<ScannedFoodResult | null>(null);
  const [servingGrams, setServingGrams] = useState<string>('100');
  const [selectedMealType, setSelectedMealType] = useState<'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'>('LUNCH');

  const [recentFoods, setRecentFoods] = useState<ScannedFoodResult[]>([]);
  const [favoriteFoods, setFavoriteFoods] = useState<LocalFavoriteFoodRecord[]>([]);
  const [recentLoggedFoods, setRecentLoggedFoods] = useState<RecentLoggedFoodRecord[]>([]);
  const [adaptiveState, setAdaptiveState] = useState<LocalAdaptiveTdeeState | null>(null);
  const [targetModeSettings, setTargetModeSettings] = useState<TargetModeSettings>(
    DEFAULT_TARGET_MODE_SETTINGS,
  );
  const [dailyWaterTargetMl, setDailyWaterTargetMl] = useState<number | null>(null);
  const [hydrationSummary, setHydrationSummary] = useState<DailyHydrationSummaryResult | null>(null);
  const [micronutrientsSummary, setMicronutrientsSummary] =
    useState<DailyMicronutrientSummary | null>(null);
  const [microFilterTab, setMicroFilterTab] = useState<'ALL' | 'VITAMIN' | 'MINERAL'>('ALL');
  const [isHydrationMutating, setIsHydrationMutating] = useState(false);
  const [isRespondingAdaptive, setIsRespondingAdaptive] = useState(false);
  const [loggedItems, setLoggedItems] = useState<LoggedFoodItem[]>([]);
  const [mealSlots, setMealSlots] = useState<MealSlotOption[]>([]);
  const [nutritionTargets, setNutritionTargets] = useState<DynamicNutritionTargets>(FALLBACK_TARGETS);

  const favoriteFoodIds = useMemo(
    () => new Set(favoriteFoods.map((fav) => fav.foodItemId)),
    [favoriteFoods],
  );

  // Stato Ricette
  const [recipes, setRecipes] = useState<any[]>([]);
  const [isLoadingRecipes, setIsLoadingRecipes] = useState(false);
  const [isRecipeEditorOpen, setIsRecipeEditorOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<any | null>(null);

  // Stato Modale Registra Porzione Ricetta
  const [recipeToLog, setRecipeToLog] = useState<any | null>(null);
  const [recipeLogServings, setRecipeLogServings] = useState('1');
  const [recipeLogSlotId, setRecipeLogSlotId] = useState<string>('');
  const [isLoggingRecipe, setIsLoggingRecipe] = useState(false);

  const refreshLocalDiaryAndTargets = useCallback(() => {
    if (!isDatabaseInitialized()) return;
    try {
      const today = new Date().toISOString().split('T')[0];
      const summary = getDailyNutritionSummary(today);
      setNutritionTargets({
        calories: summary.targets.calories,
        proteins: summary.targets.proteinG,
        carbs: summary.targets.carbsG,
        fats: summary.targets.fatG,
        fiber: summary.targets.fiberG,
        profileIncomplete: summary.targets.profileIncomplete,
        fiberDisplay: summary.consumed.fiberDisplay,
        baseTargetCalories: summary.targets.baseTargetCalories ?? summary.targets.calories,
        dayType: summary.dayType ?? summary.targets.dayType ?? 'REST',
        dayTypeSource: summary.dayTypeSource ?? summary.targets.dayTypeSource ?? 'DEFAULT',
        isDayTypeModulated: Boolean(summary.isDayTypeModulated ?? summary.targets.isDayTypeModulated),
        adaptiveTdeeActive: Boolean(summary.adaptiveTdeeActive ?? summary.targets.adaptiveTdeeActive),
        calorieDeltaKcal: Number(summary.calorieDeltaKcal ?? summary.targets.calorieDeltaKcal ?? 0),
        carbDeltaG: Number(summary.carbDeltaG ?? summary.targets.carbDeltaG ?? 0),
      });
      setHydrationSummary(summary.hydration);
      setMicronutrientsSummary(summary.micronutrients);

      const allLocalLogs = [
        ...summary.mealSlots.flatMap((slot) => slot.logs),
        ...summary.unassignedLogs,
      ];
      allLocalLogs.sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));

      setLoggedItems(
        allLocalLogs.map((log) => ({
          id: log.id,
          serverId: log.serverId,
          clientSideId: log.clientSideId,
          foodItemId: log.foodItemId ?? null,
          recipeId: log.recipeId ?? null,
          name: log.foodName,
          brand: log.foodBrand || '',
          grams: Number(log.quantityG || 100),
          calories: Number(log.caloriesConsumed || 0),
          proteins: Number(log.proteinConsumed || 0),
          carbs: Number(log.carbsConsumed || 0),
          fats: Number(log.fatConsumed || 0),
          mealType: (['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'].includes(log.mealType)
            ? log.mealType
            : 'LUNCH') as LoggedFoodItem['mealType'],
        })),
      );

      setFavoriteFoods(listFavoriteFoods());
      setRecentLoggedFoods(listRecentLoggedFoods(20));

      const localSettings = getSettings();
      setTargetModeSettings(normalizeTargetModeSettings(localSettings.targetModeSettings));
      setDailyWaterTargetMl(localSettings.dailyWaterTargetMl ?? null);
      setAdaptiveState(getLocalAdaptiveTdeeState(14));
    } catch (err) {
      console.warn('[Nutrition] Errore caricamento SQLite summary:', err);
    }
  }, []);

  const loadTodayLogs = useCallback(async () => {
    refreshLocalDiaryAndTargets();
    if (isStandalone) return;

    try {
      const today = new Date().toISOString().split('T')[0];
      const [logsRes, summaryRes] = await Promise.all([
        apiClient.get(`/nutrition/logs?date=${today}`).catch(() => ({ data: null })),
        apiClient.get(`/nutrition/summary?date=${today}`).catch(() => ({ data: null })),
      ]);

      const logs = logsRes.data?.data || logsRes.data;
      if (Array.isArray(logs) && isDatabaseInitialized()) {
        for (const log of logs) {
          upsertNutritionLogFromServer(log);
        }
        refreshLocalDiaryAndTargets();
      } else if (Array.isArray(logs)) {
        const mapped: LoggedFoodItem[] = logs.map((log: any) => ({
          id: log.id,
          serverId: log.id,
          name: log.recipeNameSnapshot || log.customFoodName || log.foodItem?.name || 'Alimento',
          brand: log.foodItem?.brand || '',
          grams: Number(log.quantityG || 100),
          calories: Number(log.caloriesConsumed || 0),
          proteins: Number(log.proteinConsumed || 0),
          carbs: Number(log.carbsConsumed || 0),
          fats: Number(log.fatConsumed || 0),
          mealType: log.mealType || 'LUNCH',
        }));
        setLoggedItems(mapped);
      }

      const apiSummary = summaryRes.data?.data || summaryRes.data;
      if (Array.isArray(apiSummary?.hydration?.entries) && isDatabaseInitialized()) {
        for (const hEntry of apiSummary.hydration.entries) {
          upsertHydrationLogFromServer(hEntry);
        }
        refreshLocalDiaryAndTargets();
      } else if (apiSummary?.hydration && !isDatabaseInitialized()) {
        setHydrationSummary(apiSummary.hydration as DailyHydrationSummaryResult);
      }

      if (apiSummary?.micronutrients && !isDatabaseInitialized()) {
        setMicronutrientsSummary(apiSummary.micronutrients as DailyMicronutrientSummary);
      }

      if (apiSummary?.targets) {
        setNutritionTargets((prev) => ({
          ...prev,
          calories: Number(apiSummary.targets.calories ?? prev.calories),
          proteins: Number(apiSummary.targets.proteinG ?? prev.proteins),
          carbs: Number(apiSummary.targets.carbsG ?? prev.carbs),
          fats: Number(apiSummary.targets.fatG ?? prev.fats),
          fiber: Number(apiSummary.targets.fiberG ?? prev.fiber),
          fiberDisplay: apiSummary.consumed?.fiberDisplay ?? prev.fiberDisplay,
        }));
      }
    } catch {
      // Fallback silenzioso sui dati locali SQLite
    }
  }, [isStandalone, refreshLocalDiaryAndTargets]);

  const loadMealSlots = useCallback(async () => {
    if (isDatabaseInitialized()) {
      const localSlots = listMealSlots();
      if (localSlots.length > 0) {
        const mapped = localSlots.map((s) => ({
          id: s.id,
          name: s.name,
          slotOrder: s.slotOrder,
        }));
        setMealSlots(mapped);
        setRecipeLogSlotId((prev) =>
          prev && mapped.some((m) => m.id === prev) ? prev : mapped[0]?.id || '',
        );
      }
    }

    if (isStandalone) return;

    try {
      const res = await apiClient.get('/nutrition/meal-slots');
      const list = res.data?.data ?? res.data;
      if (Array.isArray(list)) {
        if (isDatabaseInitialized()) {
          upsertMealSlotsFromServer(list);
          const refreshed = listMealSlots().map((s) => ({
            id: s.id,
            name: s.name,
            slotOrder: s.slotOrder,
          }));
          setMealSlots(refreshed);
          setRecipeLogSlotId((prev) =>
            prev && refreshed.some((m) => m.id === prev) ? prev : refreshed[0]?.id || '',
          );
        } else {
          const mapped: MealSlotOption[] = list.map((s: any) => ({
            id: s.id,
            name: s.name,
            slotOrder: Number(s.slotOrder ?? 0),
          }));
          setMealSlots(mapped);
          setRecipeLogSlotId((prev) =>
            prev && mapped.some((m) => m.id === prev) ? prev : mapped[0]?.id || '',
          );
        }
      }
    } catch {
      const pulledSlots = useOfflineSyncStore.getState().pulledSnapshot?.mealSlots;
      if (Array.isArray(pulledSlots) && pulledSlots.length > 0) {
        const mapped = pulledSlots.map((s: any) => ({
          id: s.id,
          name: s.name,
          slotOrder: Number(s.slotOrder ?? 0),
        }));
        setMealSlots(mapped);
        setRecipeLogSlotId((prev) => prev || mapped[0]?.id || '');
      }
    }
  }, [isStandalone]);

  const loadRecipes = useCallback(async () => {
    if (isDatabaseInitialized()) {
      setRecipes(listRecipes());
    }
    if (isStandalone) {
      setIsLoadingRecipes(false);
      return;
    }

    setIsLoadingRecipes(true);
    try {
      const res = await apiClient.get('/nutrition/recipes');
      const list = res.data?.data ?? res.data;
      if (Array.isArray(list)) {
        if (isDatabaseInitialized()) {
          for (const rec of list) {
            upsertRecipeFromServer(rec);
          }
          setRecipes(listRecipes());
        } else {
          setRecipes(list);
        }
      }
    } catch {
      if (!isDatabaseInitialized()) {
        const pulledRecipes = useOfflineSyncStore.getState().pulledSnapshot?.recipes;
        if (Array.isArray(pulledRecipes) && pulledRecipes.length > 0) {
          setRecipes(pulledRecipes);
        }
      }
    } finally {
      setIsLoadingRecipes(false);
    }
  }, [isStandalone]);

  useFocusEffect(
    useCallback(() => {
      refreshLocalDiaryAndTargets();
      if (isDatabaseInitialized()) {
        setRecipes(listRecipes());
      }
    }, [refreshLocalDiaryAndTargets]),
  );

  // Carica i log reali di oggi, gli slot pasto e le ricette
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      void loadTodayLogs();
      void loadMealSlots();
      void loadRecipes();
    });
    return () => {
      active = false;
    };
  }, [loadTodayLogs, loadMealSlots, loadRecipes]);

  // Carica la cronologia degli alimenti recenti all'avvio
  useEffect(() => {
    async function loadRecentFoods() {
      try {
        const raw = await AsyncStorage.getItem(RECENT_FOODS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setRecentFoods(parsed);
          }
        }
      } catch (err) {
        console.warn('Errore lettura alimenti recenti:', err);
      }
    }
    loadRecentFoods();
  }, []);

  const saveToRecentFoods = async (food: ScannedFoodResult) => {
    try {
      const filtered = recentFoods.filter((f) =>
        f.code && f.code === food.code ? false : f.name.toLowerCase() !== food.name.toLowerCase()
      );
      const updated = [food, ...filtered].slice(0, MAX_RECENT_FOODS);
      setRecentFoods(updated);
      await AsyncStorage.setItem(RECENT_FOODS_KEY, JSON.stringify(updated));
    } catch (err) {
      console.warn('Errore salvataggio alimenti recenti:', err);
    }
  };

  const handleFoodScanned = (food: ScannedFoodResult) => {
    setIsScannerOpen(false);
    setPendingFood(food);
    setServingGrams('100');
    setIsServingModalOpen(true);
  };

  const handleSelectRecentFood = (food: ScannedFoodResult) => {
    void hapticFeedback.light();
    setPendingFood(food);
    setServingGrams('100');
    setIsServingModalOpen(true);
  };

  const handleSearchFoods = async (q: string) => {
    setSearchQuery(q);
    const trimmed = q.trim();
    const seq = ++searchSeqRef.current;

    if (!trimmed) {
      setSearchResults(isDatabaseInitialized() ? listFoods(15) : []);
      setIsSearching(false);
      setSearchError(null);
      return;
    }

    setIsSearching(true);
    setSearchError(null);
    try {
      // 0. Catalogo locale SQLite FTS5 istantaneo (include alimenti CREA/INRAN, seed e scansionati)
      const localItems = isDatabaseInitialized() ? searchFoods(trimmed, 20) : [];
      if (localItems.length > 0 && seq === searchSeqRef.current) {
        setSearchResults(localItems);
      }

      // 1. Query diretta a Open Food Facts dal dispositivo
      const directItems = await searchFoodsDirect(trimmed).catch(() => []);
      if (seq !== searchSeqRef.current) return;

      const combined = [...localItems, ...directItems];
      if (combined.length > 0) {
        setSearchResults(combined);
        return;
      }

      // 2. Fallback al backend solo se collegati al server Docker
      if (!isStandalone) {
        const res = await apiClient.get('/nutrition/food/search', { params: { q: trimmed } });
        if (seq !== searchSeqRef.current) return;
        const items = res.data?.data || res.data;
        setSearchResults(Array.isArray(items) ? items : []);
      } else {
        setSearchResults([]);
      }
    } catch (err: any) {
      if (seq !== searchSeqRef.current) return;
      setSearchError(
        err.response?.data?.error?.message ||
          err.response?.data?.message ||
          'Errore durante la ricerca alimenti'
      );
    } finally {
      if (seq === searchSeqRef.current) {
        setIsSearching(false);
      }
    }
  };

  const handleSelectSearchResult = (item: any) => {
    void hapticFeedback.light();
    setIsSearchModalOpen(false);
    const food: ScannedFoodResult = {
      id: typeof item.id === 'string' ? item.id : undefined,
      code: item.barcode || '',
      name: item.name,
      brand: item.brand || '',
      calories: Number(item.kcalPer100g ?? item.calories100g ?? item.calories ?? 0),
      proteins: Number(item.proteinPer100g ?? item.protein100g ?? item.proteins ?? 0),
      carbs: Number(item.carbsPer100g ?? item.carbs100g ?? item.carbs ?? 0),
      fats: Number(item.fatPer100g ?? item.fat100g ?? item.fats ?? 0),
      fiberPer100g:
        item.fiberPer100g !== undefined || item.fiber100g !== undefined
          ? Number(item.fiberPer100g ?? item.fiber100g)
          : undefined,
      source: item.source,
      externalId: item.externalId || item.barcode || undefined,
    };
    handleFoodScanned(food);
  };

  const handleConfirmAddFood = async () => {
    if (!pendingFood) return;

    const parsedGrams = parseFloat(servingGrams.replace(',', '.'));
    const grams = Number.isFinite(parsedGrams) && parsedGrams > 0 ? parsedGrams : 100;
    const factor = grams / 100;

    const calculatedCalories = Math.round(pendingFood.calories * factor);
    const calculatedProteins = +(pendingFood.proteins * factor).toFixed(1);
    const calculatedCarbs = +(pendingFood.carbs * factor).toFixed(1);
    const calculatedFats = +(pendingFood.fats * factor).toFixed(1);
    const calculatedFiber =
      pendingFood.fiberPer100g !== undefined
        ? +(pendingFood.fiberPer100g * factor).toFixed(1)
        : undefined;

    const clientSyncId = generateClientSideId();
    const nowIso = new Date().toISOString();

    let resolvedFoodItemId = pendingFood.id;
    let offlineFoodClientSideId: string | undefined;

    if ((!resolvedFoodItemId || isStandalone) && pendingFood.source === 'OPEN_FOOD_FACTS') {
      try {
        const deltaResult = await syncOffFoodDeltaToBackend({
          source: pendingFood.source,
          externalId: pendingFood.externalId || pendingFood.code,
          barcode: pendingFood.code,
          name: pendingFood.name,
          brand: pendingFood.brand,
          kcalPer100g: pendingFood.calories,
          proteinPer100g: pendingFood.proteins,
          carbsPer100g: pendingFood.carbs,
          fatPer100g: pendingFood.fats,
          fiberPer100g: pendingFood.fiberPer100g,
        });
        if (deltaResult.foodItemId) {
          resolvedFoodItemId = deltaResult.foodItemId;
        } else if (deltaResult.queuedOffline) {
          offlineFoodClientSideId = deltaResult.clientSideId;
        }
      } catch {
        // Continua con log custom se la sincronizzazione del riferimento OFF non è disponibile
      }
    }

    const matchedSlotId = matchMealSlotId(selectedMealType, mealSlots);
    let createdLocalLog: ReturnType<typeof createNutritionLog> | null = null;

    if (isDatabaseInitialized()) {
      try {
        createdLocalLog = createNutritionLog({
          id: clientSyncId,
          clientSideId: clientSyncId,
          foodItemId: resolvedFoodItemId ?? offlineFoodClientSideId ?? null,
          mealSlotId: matchedSlotId ?? null,
          loggedAt: nowIso,
          mealType: selectedMealType,
          entryType: resolvedFoodItemId ? 'FOOD_ITEM' : 'QUICK_ADD',
          customFoodName: pendingFood.name,
          quantityG: grams,
          caloriesConsumed: calculatedCalories,
          proteinConsumed: calculatedProteins,
          carbsConsumed: calculatedCarbs,
          fatConsumed: calculatedFats,
          fiberConsumed: calculatedFiber ?? null,
          syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        });
      } catch (dbErr) {
        console.warn('[Nutrition] Errore salvataggio SQLite log pasto:', dbErr);
      }
    }

    const serverPayload: Record<string, any> = {
      clientSideId: clientSyncId,
      clientUpdatedAt: nowIso,
      loggedAt: nowIso,
      mealType: selectedMealType,
      quantityG: grams,
      customFoodName: pendingFood.name,
      caloriesConsumed: calculatedCalories,
      proteinConsumed: calculatedProteins,
      carbsConsumed: calculatedCarbs,
      fatConsumed: calculatedFats,
    };

    if (calculatedFiber !== undefined) {
      serverPayload.fiberConsumed = calculatedFiber;
    }
    if (createdLocalLog?.micronutrientsConsumed) {
      serverPayload.micronutrientsConsumed = createdLocalLog.micronutrientsConsumed;
    }
    if (matchedSlotId) {
      serverPayload.mealSlotId = matchedSlotId;
    }
    if (resolvedFoodItemId) {
      serverPayload.foodItemId = resolvedFoodItemId;
      serverPayload.entryType = 'FOOD_ITEM';
    }

    if (!isStandalone) {
      try {
        const res = await apiClient.post('/nutrition/logs', serverPayload);
        const envelope = res?.data?.data ?? res?.data;
        const srvId = typeof envelope?.id === 'string' ? envelope.id : null;
        if (isDatabaseInitialized() && srvId) {
          markNutritionLogSynced(clientSyncId, srvId);
        }
      } catch (err: any) {
        const status = err?.response?.status;
        if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
          Alert.alert(
            'Errore salvataggio',
            err?.response?.data?.error?.message ||
              err?.response?.data?.message ||
              'Impossibile registrare il pasto.'
          );
          return;
        }
        const offlinePayload = offlineFoodClientSideId
          ? { ...serverPayload, foodItemClientSideId: offlineFoodClientSideId }
          : serverPayload;
        await useOfflineSyncStore
          .getState()
          .enqueueMutation('CREATE_NUTRITION_LOG', offlinePayload, clientSyncId);
      }
    }

    // Salva tra i recenti
    await saveToRecentFoods(
      resolvedFoodItemId ? { ...pendingFood, id: resolvedFoodItemId } : pendingFood
    );

    refreshLocalDiaryAndTargets();
    setIsServingModalOpen(false);
    setPendingFood(null);

    await hapticFeedback.success();
    Alert.alert('Alimento registrato', `${pendingFood.name} (${grams}g) salvato nel diario.`);
  };

  const handleDeleteRecipe = (recipe: any) => {
    Alert.alert(
      'Elimina ricetta',
      `Vuoi eliminare definitivamente "${recipe.name}"?`,
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: async () => {
            await hapticFeedback.medium();
            try {
              if (isDatabaseInitialized()) {
                softDeleteRecipe(recipe.id);
              }
              if (!isStandalone && !recipe.isOfflinePending) {
                const targetServerId = recipe.serverId || recipe.id;
                try {
                  await apiClient.delete(`/nutrition/recipes/${targetServerId}`);
                } catch {
                  if (recipe.serverId) {
                    await useOfflineSyncStore.getState().enqueueMutation(
                      'DELETE_RECORD',
                      {
                        entityType: 'RECIPE',
                        serverId: recipe.serverId,
                        clientSideId: recipe.clientSideId || recipe.id,
                      },
                      `del-recipe-${recipe.id}`,
                    );
                  }
                }
              }
              setRecipes((prev) => prev.filter((r) => r.id !== recipe.id));
              await hapticFeedback.success();
            } catch (err: any) {
              Alert.alert(
                'Errore eliminazione',
                err?.response?.data?.error?.message ||
                  err?.response?.data?.message ||
                  'Impossibile eliminare la ricetta.'
              );
            }
          },
        },
      ]
    );
  };

  const handleOpenLogRecipeModal = (recipe: any) => {
    void hapticFeedback.light();
    setRecipeToLog(recipe);
    setRecipeLogServings('1');
    if (mealSlots.length > 0 && !recipeLogSlotId) {
      setRecipeLogSlotId(mealSlots[0].id);
    }
  };

  const handleConfirmLogRecipe = async () => {
    if (!recipeToLog || isLoggingRecipe) return;

    const parsedServings = parseFloat(recipeLogServings.replace(',', '.'));
    if (!Number.isFinite(parsedServings) || parsedServings <= 0) {
      Alert.alert('Porzioni non valide', 'Inserisci un numero di porzioni maggiore di 0.');
      return;
    }

    setIsLoggingRecipe(true);
    await hapticFeedback.medium();

    const nowIso = new Date().toISOString();
    const clientSideId = generateClientSideId();
    const calc = recipeToLog.calculation ?? recipeToLog.nutrition;
    const perServing = calc?.perServing ?? {
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
    };
    const totalWeightG =
      recipeToLog.finishedWeightG ?? calc?.totalWeightG ?? 100;
    const defaultServings = Number(recipeToLog.defaultServings || 1);
    const ratio = parsedServings / Math.max(0.1, defaultServings);

    const consumedCalories = Math.round(Number(perServing.calories || 0) * parsedServings);
    const consumedProteins = +(Number(perServing.protein || 0) * parsedServings).toFixed(1);
    const consumedCarbs = +(Number(perServing.carbs || 0) * parsedServings).toFixed(1);
    const consumedFats = +(Number(perServing.fat || 0) * parsedServings).toFixed(1);
    const consumedGrams = Math.max(1, Math.round(totalWeightG * ratio));

    try {
      if (isDatabaseInitialized()) {
        try {
          logRecipeServings({
            recipeId: recipeToLog.id,
            servings: parsedServings,
            mealSlotId: recipeLogSlotId || null,
            mealType: 'LUNCH',
            loggedAt: nowIso,
            clientSideId,
            syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
          });
        } catch (dbErr) {
          console.warn('[Nutrition] Errore salvataggio SQLite log ricetta:', dbErr);
        }
      }

      if (!isStandalone) {
        let loggedOnline = false;
        const targetServerRecipeId = recipeToLog.serverId || (!recipeToLog.isOfflinePending ? recipeToLog.id : null);
        if (targetServerRecipeId) {
          try {
            const res = await apiClient.post('/nutrition/recipes/log', {
              recipeId: targetServerRecipeId,
              ...(recipeLogSlotId ? { mealSlotId: recipeLogSlotId } : {}),
              portionType: 'SERVING',
              portionValue: parsedServings,
              mode: 'SINGLE_ITEM',
              loggedAt: nowIso,
              clientSideId,
            });
            loggedOnline = true;
            const envelope = res?.data?.data ?? res?.data;
            const srvId = typeof envelope?.id === 'string' ? envelope.id : null;
            if (isDatabaseInitialized() && srvId) {
              markNutritionLogSynced(clientSideId, srvId);
            }
          } catch (postErr: any) {
            const status = postErr?.response?.status;
            if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
              throw postErr;
            }
          }
        }

        if (!loggedOnline) {
          await useOfflineSyncStore.getState().enqueueMutation(
            'CREATE_NUTRITION_LOG',
            {
              clientSideId,
              clientUpdatedAt: nowIso,
              loggedAt: nowIso,
              entryType: 'RECIPE',
              ...(targetServerRecipeId
                ? { recipeId: targetServerRecipeId }
                : { recipeClientSideId: recipeToLog.clientSideId || recipeToLog.id }),
              ...(recipeLogSlotId ? { mealSlotId: recipeLogSlotId } : {}),
              mealType: 'LUNCH',
              recipeNameSnapshot: recipeToLog.name,
              customFoodName: recipeToLog.name,
              quantityG: consumedGrams,
              caloriesConsumed: consumedCalories,
              proteinConsumed: consumedProteins,
              carbsConsumed: consumedCarbs,
              fatConsumed: consumedFats,
            },
            clientSideId
          );
        }
      }

      refreshLocalDiaryAndTargets();
      setRecipeToLog(null);
      await hapticFeedback.success();
      Alert.alert(
        'Porzione registrata',
        `${recipeToLog.name} (${parsedServings} porz.) aggiunta al diario.`
      );
    } catch (err: any) {
      Alert.alert(
        'Errore registrazione ricetta',
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          'Impossibile registrare la porzione.'
      );
    } finally {
      setIsLoggingRecipe(false);
    }
  };

  const handleDeleteLoggedItem = (item: LoggedFoodItem) => {
    Alert.alert(
      'Elimina voce diario',
      `Rimuovere "${item.name}" (${item.grams}g)?`,
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: async () => {
            if (isDatabaseInitialized()) {
              softDeleteNutritionLog(item.id);
              refreshLocalDiaryAndTargets();
            } else {
              setLoggedItems((prev) => prev.filter((x) => x.id !== item.id));
            }
            if (!isStandalone && item.serverId) {
              try {
                await apiClient.delete(`/nutrition/logs/${item.serverId}`);
              } catch {
                await useOfflineSyncStore.getState().enqueueMutation(
                  'DELETE_RECORD',
                  {
                    entityType: 'NUTRITION_LOG',
                    serverId: item.serverId,
                    clientSideId: item.clientSideId || item.id,
                  },
                  `del-nlog-${item.id}`,
                );
              }
            }
          },
        },
      ],
    );
  };

  const handleSetReminder = async (hours: number, label: string) => {
    void hapticFeedback.medium();
    setIsReminderModalOpen(false);
    const notifId = await scheduleMealReminder(label, hours * 60);
    if (notifId) {
      Alert.alert('Promemoria impostato', `Riceverai una notifica per "${label}" tra ${hours} ore.`);
    } else {
      Alert.alert('Promemoria', 'Abilita le notifiche nelle impostazioni del telefono per ricevere promemoria.');
    }
  };

  const [quickToast, setQuickToast] = useState<string | null>(null);

  useEffect(() => {
    if (!quickToast) return;
    const timer = setTimeout(() => {
      setQuickToast(null);
    }, 2600);
    return () => clearTimeout(timer);
  }, [quickToast]);

  const showQuickToast = useCallback((message: string) => {
    setQuickToast(message);
  }, []);

  const todayDateStr = new Date().toISOString().split('T')[0];
  const todayIsoWeekday = useMemo(() => {
    const parsed = new Date(`${todayDateStr}T12:00:00Z`);
    return parsed.getUTCDay() || 7;
  }, [todayDateStr]);

  const yesterdayDateStr = useMemo(() => {
    const parsed = new Date(`${todayDateStr}T12:00:00Z`);
    parsed.setUTCDate(parsed.getUTCDate() - 1);
    return parsed.toISOString().split('T')[0];
  }, [todayDateStr]);

  const quickPickItems = useMemo(() => {
    type QuickPickItem = {
      key: string;
      isFavorite: boolean;
      foodItemId: string | null;
      recipeId: string | null;
      entryType: 'FOOD_ITEM' | 'QUICK_ADD' | 'RECIPE';
      name: string;
      brand: string;
      quantityG: number;
      mealType: MealTypeOption;
      caloriesPer100g: number;
      proteinPer100g: number;
      carbsPer100g: number;
      fatPer100g: number;
      fiberPer100g: number | null;
      displayCalories: number;
      displayProteins: number;
      logCount: number;
    };

    const items: QuickPickItem[] = [];
    const seenFoodIds = new Set<string>();

    for (const fav of favoriteFoods) {
      const qty = fav.defaultQuantityG && fav.defaultQuantityG > 0 ? fav.defaultQuantityG : 100;
      const factor = qty / 100;
      seenFoodIds.add(fav.foodItemId);
      items.push({
        key: `fav-${fav.foodItemId}`,
        isFavorite: true,
        foodItemId: fav.foodItemId,
        recipeId: null,
        entryType: 'FOOD_ITEM',
        name: fav.foodName,
        brand: fav.foodBrand || '',
        quantityG: qty,
        mealType: (['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'].includes(fav.defaultMealType || '')
          ? fav.defaultMealType
          : selectedMealType) as MealTypeOption,
        caloriesPer100g: fav.calories100g,
        proteinPer100g: fav.protein100g,
        carbsPer100g: fav.carbs100g,
        fatPer100g: fav.fat100g,
        fiberPer100g: fav.fiber100g,
        displayCalories: Math.round(fav.calories100g * factor),
        displayProteins: Number((fav.protein100g * factor).toFixed(1)),
        logCount: 0,
      });
    }

    for (const rec of recentLoggedFoods) {
      if (rec.foodItemId && seenFoodIds.has(rec.foodItemId)) continue;
      if (rec.foodItemId) seenFoodIds.add(rec.foodItemId);
      items.push({
        key: rec.key,
        isFavorite: rec.isFavorite || (rec.foodItemId ? favoriteFoodIds.has(rec.foodItemId) : false),
        foodItemId: rec.foodItemId,
        recipeId: rec.recipeId,
        entryType: rec.entryType === 'RECIPE' ? 'RECIPE' : rec.foodItemId ? 'FOOD_ITEM' : 'QUICK_ADD',
        name: rec.name,
        brand: rec.brand || '',
        quantityG: rec.quantityG > 0 ? Math.round(rec.quantityG) : 100,
        mealType: (['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'].includes(rec.mealType)
          ? rec.mealType
          : selectedMealType) as MealTypeOption,
        caloriesPer100g: rec.calories100g ?? 0,
        proteinPer100g: rec.protein100g ?? 0,
        carbsPer100g: rec.carbs100g ?? 0,
        fatPer100g: rec.fat100g ?? 0,
        fiberPer100g: rec.fiber100g,
        displayCalories: Math.round(rec.caloriesConsumed),
        displayProteins: Number(rec.proteinConsumed.toFixed(1)),
        logCount: rec.logCount,
      });
    }

    return items;
  }, [favoriteFoods, favoriteFoodIds, recentLoggedFoods, selectedMealType]);

  const enqueueCreatedLogsToOutbox = useCallback(
    async (logs: ReturnType<typeof copyDayLogs>) => {
      if (isStandalone || logs.length === 0) return;
      const syncStore = useOfflineSyncStore.getState();
      for (const log of logs) {
        const csid = log.clientSideId || log.id;
        const payload: Record<string, any> = {
          clientSideId: csid,
          clientUpdatedAt: log.clientUpdatedAt || log.updatedAt,
          loggedAt: log.loggedAt,
          mealType: log.mealType,
          entryType: log.entryType,
          quantityG: log.quantityG,
          caloriesConsumed: log.caloriesConsumed,
          proteinConsumed: log.proteinConsumed,
          carbsConsumed: log.carbsConsumed,
          fatConsumed: log.fatConsumed,
        };
        if (log.fiberConsumed !== null && log.fiberConsumed !== undefined) {
          payload.fiberConsumed = log.fiberConsumed;
        }
        if (log.micronutrientsConsumed) {
          payload.micronutrientsConsumed = log.micronutrientsConsumed;
        }
        if (log.mealSlotId) payload.mealSlotId = log.mealSlotId;
        if (log.foodItemId) payload.foodItemId = log.foodItemId;
        if (log.recipeId) payload.recipeId = log.recipeId;
        if (log.customFoodName) payload.customFoodName = log.customFoodName;
        await syncStore.enqueueMutation('CREATE_NUTRITION_LOG', payload, csid);
      }
    },
    [isStandalone],
  );

  const handleToggleFavoriteById = useCallback(
    async (
      foodItemId: string,
      opts?: { defaultQuantityG?: number | null; defaultMealType?: string | null },
    ) => {
      if (!isDatabaseInitialized()) return;
      void hapticFeedback.light();
      try {
        const result = toggleFavoriteFood({
          foodItemId,
          defaultQuantityG: opts?.defaultQuantityG ?? null,
          defaultMealType: opts?.defaultMealType ?? selectedMealType,
          enqueueSync: false,
          syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        });
        if (!isStandalone) {
          await useOfflineSyncStore
            .getState()
            .enqueueMutation(
              'TOGGLE_FAVORITE_FOOD',
              result.syncPayload,
              result.record.clientSideId || generateClientSideId(),
            );
        }
        refreshLocalDiaryAndTargets();
        showQuickToast(
          result.isFavorite ? 'Aggiunto ai preferiti' : 'Rimosso dai preferiti',
        );
      } catch (err) {
        console.warn('[Nutrition] Errore toggle preferito:', err);
      }
    },
    [isStandalone, refreshLocalDiaryAndTargets, selectedMealType, showQuickToast],
  );

  const handleToggleFavoriteSearchItem = useCallback(
    async (item: any) => {
      if (!isDatabaseInitialized()) return;
      try {
        let targetFoodId = typeof item.id === 'string' && !item.source?.includes('OPEN_FOOD_FACTS')
          ? item.id
          : null;

        if (!targetFoodId) {
          const localFood = upsertFoodItem({
            name: item.name,
            brand: item.brand || null,
            barcode: item.barcode || item.code || null,
            source: item.source === 'OPEN_FOOD_FACTS' ? 'OPEN_FOOD_FACTS' : 'CUSTOM',
            externalId: item.externalId || item.barcode || item.code || null,
            calories100g: Number(item.kcalPer100g ?? item.calories100g ?? item.calories ?? 0),
            protein100g: Number(item.proteinPer100g ?? item.protein100g ?? item.proteins ?? 0),
            carbs100g: Number(item.carbsPer100g ?? item.carbs100g ?? item.carbs ?? 0),
            fat100g: Number(item.fatPer100g ?? item.fat100g ?? item.fats ?? 0),
            fiber100g:
              item.fiberPer100g !== undefined || item.fiber100g !== undefined
                ? Number(item.fiberPer100g ?? item.fiber100g)
                : null,
            syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
          });
          targetFoodId = localFood.id;
          item.id = localFood.id;
        }

        await handleToggleFavoriteById(targetFoodId, {
          defaultQuantityG: 100,
          defaultMealType: selectedMealType,
        });
      } catch (err) {
        console.warn('[Nutrition] Errore preferito ricerca:', err);
      }
    },
    [handleToggleFavoriteById, isStandalone, selectedMealType],
  );

  const handleOneTapQuickPick = useCallback(
    async (pick: (typeof quickPickItems)[number]) => {
      void hapticFeedback.medium();
      const nowIso = new Date().toISOString();
      const clientSyncId = generateClientSideId();
      const targetMeal = selectedMealType;
      const matchedSlotId = matchMealSlotId(targetMeal, mealSlots);

      if (pick.entryType === 'RECIPE' && pick.recipeId && isDatabaseInitialized()) {
        try {
          const created = logRecipeServings({
            recipeId: pick.recipeId,
            servings: 1,
            mealSlotId: matchedSlotId ?? null,
            mealType: targetMeal,
            loggedAt: nowIso,
            clientSideId: clientSyncId,
            syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
          });
          if (!isStandalone) {
            await enqueueCreatedLogsToOutbox([created]);
          }
          refreshLocalDiaryAndTargets();
          void hapticFeedback.success();
          showQuickToast(`+1 porz. ${pick.name} registrata`);
        } catch {
          Alert.alert('Errore', 'Impossibile registrare la ricetta rapida.');
        }
        return;
      }

      const grams = Math.max(1, Math.round(pick.quantityG || 100));
      const factor = grams / 100;
      const hasPer100 = pick.caloriesPer100g > 0 || Boolean(pick.foodItemId);
      const caloriesConsumed = hasPer100
        ? Math.round(pick.caloriesPer100g * factor)
        : Math.round(pick.displayCalories);
      const proteinConsumed = hasPer100
        ? Number((pick.proteinPer100g * factor).toFixed(1))
        : Number(pick.displayProteins.toFixed(1));
      const carbsConsumed = Number((pick.carbsPer100g * factor).toFixed(1));
      const fatConsumed = Number((pick.fatPer100g * factor).toFixed(1));
      const fiberConsumed =
        pick.fiberPer100g !== null && pick.fiberPer100g !== undefined
          ? Number((pick.fiberPer100g * factor).toFixed(1))
          : undefined;

      let createdLocalLog: ReturnType<typeof createNutritionLog> | null = null;
      if (isDatabaseInitialized()) {
        createdLocalLog = createNutritionLog({
          id: clientSyncId,
          clientSideId: clientSyncId,
          foodItemId: pick.foodItemId ?? null,
          mealSlotId: matchedSlotId ?? null,
          loggedAt: nowIso,
          mealType: targetMeal,
          entryType: pick.foodItemId ? 'FOOD_ITEM' : 'QUICK_ADD',
          customFoodName: pick.name,
          quantityG: grams,
          caloriesConsumed,
          proteinConsumed,
          carbsConsumed,
          fatConsumed,
          fiberConsumed: fiberConsumed ?? null,
          syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        });
      }

      if (!isStandalone) {
        const serverPayload: Record<string, any> = {
          clientSideId: clientSyncId,
          clientUpdatedAt: nowIso,
          loggedAt: nowIso,
          mealType: targetMeal,
          quantityG: grams,
          customFoodName: pick.name,
          caloriesConsumed,
          proteinConsumed,
          carbsConsumed,
          fatConsumed,
        };
        if (fiberConsumed !== undefined) serverPayload.fiberConsumed = fiberConsumed;
        if (createdLocalLog?.micronutrientsConsumed) {
          serverPayload.micronutrientsConsumed = createdLocalLog.micronutrientsConsumed;
        }
        if (matchedSlotId) serverPayload.mealSlotId = matchedSlotId;
        if (pick.foodItemId) {
          serverPayload.foodItemId = pick.foodItemId;
          serverPayload.entryType = 'FOOD_ITEM';
        }
        try {
          const res = await apiClient.post('/nutrition/logs', serverPayload);
          const envelope = res?.data?.data ?? res?.data;
          const srvId = typeof envelope?.id === 'string' ? envelope.id : null;
          if (isDatabaseInitialized() && srvId) {
            markNutritionLogSynced(clientSyncId, srvId);
          }
        } catch {
          await useOfflineSyncStore
            .getState()
            .enqueueMutation('CREATE_NUTRITION_LOG', serverPayload, clientSyncId);
        }
      }

      refreshLocalDiaryAndTargets();
      void hapticFeedback.success();
      showQuickToast(`+${pick.name} (${grams}g) aggiunto`);
    },
    [
      enqueueCreatedLogsToOutbox,
      isStandalone,
      mealSlots,
      refreshLocalDiaryAndTargets,
      selectedMealType,
      showQuickToast,
    ],
  );

  const handleOpenCopyYesterday = useCallback(() => {
    void hapticFeedback.light();
    if (!isDatabaseInitialized()) return;
    const summary = getDailyNutritionSummary(yesterdayDateStr);
    const logs = [
      ...summary.mealSlots.flatMap((slot) => slot.logs),
      ...summary.unassignedLogs,
    ];
    setYesterdaySummaryItems(
      logs.map((log) => ({
        id: log.id,
        serverId: log.serverId,
        clientSideId: log.clientSideId,
        foodItemId: log.foodItemId ?? null,
        recipeId: log.recipeId ?? null,
        name: log.foodName,
        brand: log.foodBrand || '',
        grams: Number(log.quantityG || 100),
        calories: Math.round(Number(log.caloriesConsumed || 0)),
        proteins: Number(log.proteinConsumed || 0),
        carbs: Number(log.carbsConsumed || 0),
        fats: Number(log.fatConsumed || 0),
        mealType: (['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'].includes(log.mealType)
          ? log.mealType
          : 'LUNCH') as MealTypeOption,
      })),
    );
    setIsCopyYesterdayModalOpen(true);
  }, [yesterdayDateStr]);

  const handleCopyYesterdayDay = useCallback(async () => {
    if (!isDatabaseInitialized()) return;
    const copied = copyDayLogs(yesterdayDateStr, todayDateStr, undefined, {
      syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
    });
    if (copied.length === 0) {
      Alert.alert('Nessun dato', 'Ieri non ci sono alimenti registrati da copiare.');
      return;
    }
    await enqueueCreatedLogsToOutbox(copied);
    refreshLocalDiaryAndTargets();
    setIsCopyYesterdayModalOpen(false);
    void hapticFeedback.success();
    showQuickToast(`Copiati ${copied.length} alimenti da ieri`);
  }, [
    enqueueCreatedLogsToOutbox,
    isStandalone,
    refreshLocalDiaryAndTargets,
    showQuickToast,
    todayDateStr,
    yesterdayDateStr,
  ]);

  const handleCopyYesterdayMeal = useCallback(
    async (mealType: MealTypeOption) => {
      if (!isDatabaseInitialized()) return;
      const targetSlotId = matchMealSlotId(mealType, mealSlots) ?? null;
      const copied = copyMealSlotLogs(
        {
          sourceDate: yesterdayDateStr,
          targetDate: todayDateStr,
          sourceMealType: mealType,
          targetMealSlotId: targetSlotId,
          targetMealType: mealType,
        },
        undefined,
        { syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING' },
      );
      if (copied.length === 0) {
        Alert.alert(
          'Pasto vuoto',
          `Nessun alimento trovato per ${MEAL_TYPE_LABELS[mealType]} di ieri.`,
        );
        return;
      }
      await enqueueCreatedLogsToOutbox(copied);
      refreshLocalDiaryAndTargets();
      setIsCopyYesterdayModalOpen(false);
      void hapticFeedback.success();
      showQuickToast(`${MEAL_TYPE_LABELS[mealType]} di ieri copiato (${copied.length})`);
    },
    [
      enqueueCreatedLogsToOutbox,
      isStandalone,
      mealSlots,
      refreshLocalDiaryAndTargets,
      showQuickToast,
      todayDateStr,
      yesterdayDateStr,
    ],
  );

  const handleAdaptiveDecision = useCallback(
    async (decision: 'ACCEPT' | 'DISMISS') => {
      if (!isDatabaseInitialized() || isRespondingAdaptive) return;
      setIsRespondingAdaptive(true);
      try {
        const result = createAndRespondAdaptiveCheckIn(decision, 14, undefined, {
          syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        });
        if (!isStandalone) {
          await useOfflineSyncStore
            .getState()
            .enqueueMutation(
              'CREATE_ADAPTIVE_CHECKIN',
              result.enqueuePayload.payload,
              result.enqueuePayload.clientSideId,
            );
          if (decision === 'ACCEPT') {
            const latestSettings = getSettings();
            const settingsPayload = buildSettingsSyncPayload(latestSettings);
            if (settingsPayload) {
              await useOfflineSyncStore
                .getState()
                .enqueueMutation(
                  'UPDATE_SETTINGS',
                  settingsPayload,
                  generateClientSideId(),
                );
            }
          }
        }
        refreshLocalDiaryAndTargets();
        void hapticFeedback.success();
        showQuickToast(
          decision === 'ACCEPT'
            ? `Nuovo target attivo: ${result.proposal.proposedTargetKcal} kcal`
            : 'Check-in settimanale ignorato',
        );
      } catch (err) {
        console.warn('[Nutrition] Errore check-in adattivo:', err);
        Alert.alert('Errore', 'Impossibile salvare la risposta al check-in settimanale.');
      } finally {
        setIsRespondingAdaptive(false);
      }
    },
    [isRespondingAdaptive, isStandalone, refreshLocalDiaryAndTargets, showQuickToast],
  );

  const handleSaveTargetModeSettings = useCallback(
    async (nextSettings: TargetModeSettings, nextDailyWaterTargetMl?: number | null) => {
      if (!isDatabaseInitialized()) return;
      const patch: UpdateLocalSettingsInput = { targetModeSettings: nextSettings };
      if (nextDailyWaterTargetMl !== undefined) {
        patch.dailyWaterTargetMl = nextDailyWaterTargetMl;
      }
      const updated = updateLocalSettings(patch, {
        syncStatus: isCloudPaired ? 'PENDING' : 'LOCAL_ONLY',
      });
      if (isCloudPaired) {
        const settingsPayload = buildSettingsSyncPayload(updated);
        if (settingsPayload) {
          await useOfflineSyncStore
            .getState()
            .enqueueMutation('UPDATE_SETTINGS', settingsPayload, generateClientSideId());
        }
      }
      refreshLocalDiaryAndTargets();
      showQuickToast(
        nextDailyWaterTargetMl !== undefined
          ? 'Impostazioni target e idratazione aggiornate'
          : 'Impostazioni giorni aggiornate',
      );
    },
    [isCloudPaired, refreshLocalDiaryAndTargets, showQuickToast],
  );

  const latestHydrationEntry = useMemo<LocalHydrationLogRecord | null>(() => {
    const entries = hydrationSummary?.logs ?? [];
    if (entries.length === 0) return null;
    let latest = entries[entries.length - 1];
    let latestTs = new Date(latest.createdAt || latest.loggedAt).getTime();
    for (let i = entries.length - 2; i >= 0; i -= 1) {
      const candidate = entries[i];
      const ts = new Date(candidate.createdAt || candidate.loggedAt).getTime();
      if (Number.isFinite(ts) && (!Number.isFinite(latestTs) || ts > latestTs)) {
        latest = candidate;
        latestTs = ts;
      }
    }
    return latest;
  }, [hydrationSummary?.logs]);

  const handleQuickAddWater = useCallback(
    async (amountMl: number) => {
      if (!isDatabaseInitialized() || isHydrationMutating) return;
      setIsHydrationMutating(true);
      void hapticFeedback.light();
      try {
        const nowIso = new Date().toISOString();
        const created = createHydrationLog(
          {
            amountMl,
            loggedAt: nowIso,
            syncStatus: isCloudPaired ? 'PENDING' : 'LOCAL_ONLY',
          },
          undefined,
          { enqueueSync: isCloudPaired },
        );
        if (isCloudPaired) {
          const cid = created.clientSideId || created.id;
          await useOfflineSyncStore.getState().enqueueMutation(
            'CREATE_HYDRATION_LOG',
            {
              clientSideId: cid,
              amountMl: created.amountMl,
              loggedAt: created.loggedAt,
              ...(created.notes ? { notes: created.notes } : {}),
              clientUpdatedAt: created.clientUpdatedAt || created.updatedAt,
            },
            cid,
          );
        }
        refreshLocalDiaryAndTargets();
        void hapticFeedback.success();
        showQuickToast(`+${amountMl} ml di acqua registrati`);
      } catch (err) {
        console.warn('[Nutrition] Errore registrazione idratazione:', err);
        Alert.alert('Errore', "Impossibile registrare l'idratazione.");
      } finally {
        setIsHydrationMutating(false);
      }
    },
    [isCloudPaired, isHydrationMutating, refreshLocalDiaryAndTargets, showQuickToast],
  );

  const handleDeleteHydrationEntry = useCallback(
    async (entry: LocalHydrationLogRecord) => {
      if (!isDatabaseInitialized() || isHydrationMutating) return;
      setIsHydrationMutating(true);
      void hapticFeedback.light();
      try {
        const deleted = softDeleteHydrationLog(entry.id, undefined, {
          enqueueSync: isCloudPaired,
        });
        if (deleted && isCloudPaired) {
          const cid = deleted.clientSideId || deleted.id;
          const mutationId = `delete-hydration-${cid}`;
          await useOfflineSyncStore.getState().enqueueMutation(
            'DELETE_RECORD',
            {
              entityType: 'HYDRATION_LOG',
              ...(deleted.serverId ? { serverId: deleted.serverId } : {}),
              clientSideId: cid,
              clientUpdatedAt: deleted.clientUpdatedAt || deleted.updatedAt,
            },
            mutationId,
          );
        }
        refreshLocalDiaryAndTargets();
        showQuickToast(`Rimossi ${entry.amountMl} ml di acqua`);
      } catch (err) {
        console.warn('[Nutrition] Errore rimozione idratazione:', err);
        Alert.alert('Errore', "Impossibile annullare l'ultima registrazione di idratazione.");
      } finally {
        setIsHydrationMutating(false);
      }
    },
    [isCloudPaired, isHydrationMutating, refreshLocalDiaryAndTargets, showQuickToast],
  );

  const { vitaminItems, mineralItems } = useMemo(() => {
    const all = micronutrientsSummary?.items ?? [];
    return {
      vitaminItems: all.filter((item) => item.group === 'VITAMIN'),
      mineralItems: all.filter((item) => item.group === 'MINERAL'),
    };
  }, [micronutrientsSummary?.items]);

  const handleQuickToggleTodayDayType = useCallback(() => {
    void hapticFeedback.light();
    if (
      nutritionTargets.dayTypeSource === 'WORKOUT_LOG' &&
      targetModeSettings.autoDetectFromWorkoutLogs
    ) {
      setIsDayTypeModalOpen(true);
      return;
    }

    const exists = targetModeSettings.scheduledWorkoutDays.includes(todayIsoWeekday);
    const nextDays = exists
      ? targetModeSettings.scheduledWorkoutDays.filter((d) => d !== todayIsoWeekday)
      : [...targetModeSettings.scheduledWorkoutDays, todayIsoWeekday].sort((a, b) => a - b);

    void handleSaveTargetModeSettings(
      normalizeTargetModeSettings({
        ...targetModeSettings,
        dayTypeCyclingEnabled: true,
        scheduledWorkoutDays: nextDays,
      }),
    );
  }, [
    handleSaveTargetModeSettings,
    nutritionTargets.dayTypeSource,
    targetModeSettings,
    todayIsoWeekday,
  ]);

  const handleSaveAiEstimatedMeal = useCallback(
    async (estimate: AiMealEstimateResult & { mealType: MealTypeOption }) => {
      const nowIso = new Date().toISOString();
      const clientSyncId = generateClientSideId();
      const matchedSlotId = matchMealSlotId(estimate.mealType, mealSlots);

      if (isDatabaseInitialized()) {
        createNutritionLog({
          id: clientSyncId,
          clientSideId: clientSyncId,
          mealSlotId: matchedSlotId ?? null,
          loggedAt: nowIso,
          mealType: estimate.mealType,
          entryType: 'QUICK_ADD',
          customFoodName: estimate.foodName,
          quantityG: estimate.estimatedWeightG,
          caloriesConsumed: estimate.calories,
          proteinConsumed: estimate.proteinG,
          carbsConsumed: estimate.carbsG,
          fatConsumed: estimate.fatG,
          fiberConsumed: estimate.fiberG,
          syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        });
      }

      if (!isStandalone) {
        const serverPayload: Record<string, any> = {
          clientSideId: clientSyncId,
          clientUpdatedAt: nowIso,
          loggedAt: nowIso,
          mealType: estimate.mealType,
          quantityG: estimate.estimatedWeightG,
          customFoodName: estimate.foodName,
          caloriesConsumed: estimate.calories,
          proteinConsumed: estimate.proteinG,
          carbsConsumed: estimate.carbsG,
          fatConsumed: estimate.fatG,
          fiberConsumed: estimate.fiberG,
        };
        if (matchedSlotId) serverPayload.mealSlotId = matchedSlotId;

        try {
          const res = await apiClient.post('/nutrition/logs', serverPayload);
          const envelope = res?.data?.data ?? res?.data;
          const srvId = typeof envelope?.id === 'string' ? envelope.id : null;
          if (isDatabaseInitialized() && srvId) {
            markNutritionLogSynced(clientSyncId, srvId);
          }
        } catch {
          await useOfflineSyncStore
            .getState()
            .enqueueMutation('CREATE_NUTRITION_LOG', serverPayload, clientSyncId);
        }
      }

      refreshLocalDiaryAndTargets();
      showQuickToast(`${estimate.foodName} salvato nel diario`);
    },
    [isStandalone, mealSlots, refreshLocalDiaryAndTargets, showQuickToast],
  );

  // Calcoli Somme e Percentuali vs Target TDEE reale calcolato da SQLite / @harukaizen/shared
  const totalCalories = loggedItems.reduce((acc, curr) => acc + curr.calories, 0);
  const totalProteins = loggedItems.reduce((acc, curr) => acc + curr.proteins, 0);
  const totalCarbs = loggedItems.reduce((acc, curr) => acc + curr.carbs, 0);
  const totalFats = loggedItems.reduce((acc, curr) => acc + curr.fats, 0);

  const caloriesRemaining = Math.max(0, nutritionTargets.calories - totalCalories);
  const calPercent =
    nutritionTargets.calories > 0
      ? Math.min(100, Math.round((totalCalories / nutritionTargets.calories) * 100))
      : 0;
  const protPercent =
    nutritionTargets.proteins > 0
      ? Math.min(100, Math.round((totalProteins / nutritionTargets.proteins) * 100))
      : 0;
  const carbPercent =
    nutritionTargets.carbs > 0
      ? Math.min(100, Math.round((totalCarbs / nutritionTargets.carbs) * 100))
      : 0;
  const fatPercent =
    nutritionTargets.fats > 0
      ? Math.min(100, Math.round((totalFats / nutritionTargets.fats) * 100))
      : 0;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <MedicalDisclaimerBanner style={{ marginBottom: 12 }} />
        {/* Controllo segmentato Diario | Ricette */}
        <View style={styles.segmentWrap}>
          <TouchableOpacity
            style={[
              styles.segmentPill,
              activeSegment === 'DIARY' && styles.segmentPillActive,
            ]}
            onPress={() => {
              hapticFeedback.light();
              setActiveSegment('DIARY');
            }}
            activeOpacity={0.85}
          >
            <Text
              style={[
                styles.segmentPillText,
                activeSegment === 'DIARY' && styles.segmentPillTextActive,
              ]}
            >
              Diario
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.segmentPill,
              activeSegment === 'RECIPES' && styles.segmentPillActive,
            ]}
            onPress={() => {
              hapticFeedback.light();
              setActiveSegment('RECIPES');
              void loadRecipes();
            }}
            activeOpacity={0.85}
          >
            <Text
              style={[
                styles.segmentPillText,
                activeSegment === 'RECIPES' && styles.segmentPillTextActive,
              ]}
            >
              Ricette ({recipes.length})
            </Text>
          </TouchableOpacity>
        </View>

        {activeSegment === 'DIARY' ? (
          <>
            {/* Header sereno con azioni rapide */}
            <View style={styles.topHeader}>
              <View style={styles.titleBlock}>
                <Text style={styles.title}>Diario nutrizionale</Text>
                <Text style={styles.subtitle}>Pasti quotidiani, AI, preferiti e TDEE adattivo</Text>
              </View>

              <View style={styles.headerActions}>
                <TouchableOpacity
                  style={styles.btnQuickAdd}
                  onPress={() => {
                    void hapticFeedback.light();
                    setIsQuickAddOpen(true);
                  }}
                  activeOpacity={0.8}
                >
                  <FlameIcon size={15} color={colors.secondary} />
                  <Text style={styles.btnQuickAddText}>Rapido</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.btnAiEntry}
                  onPress={() => {
                    void hapticFeedback.light();
                    setAiInitialMode('TEXT');
                    setIsAiModalOpen(true);
                  }}
                  activeOpacity={0.8}
                  accessibilityLabel="Stima pasto con AI"
                >
                  <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
                    <Path
                      d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"
                      stroke={colors.primary}
                      strokeWidth={1.9}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </Svg>
                  <Text style={styles.btnAiEntryText}>AI</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.btnIconCircle}
                  onPress={() => {
                    void hapticFeedback.light();
                    if (!searchQuery.trim() && isDatabaseInitialized()) {
                      setSearchResults(listFoods(15));
                    }
                    setIsSearchModalOpen(true);
                  }}
                  activeOpacity={0.8}
                  accessibilityLabel="Cerca alimento"
                >
                  <SearchIcon color={colors.text} size={18} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.btnIconCircle}
                  onPress={() => {
                    void hapticFeedback.light();
                    setIsReminderModalOpen(true);
                  }}
                  activeOpacity={0.8}
                  accessibilityLabel="Imposta promemoria pasto"
                >
                  <BellIcon color={colors.text} size={18} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.btnScan}
                  onPress={() => {
                    void hapticFeedback.light();
                    setIsScannerOpen(true);
                  }}
                  activeOpacity={0.85}
                >
                  <CameraIcon size={16} color={colors.onPrimary} />
                  <Text style={styles.btnScanText}>Scansiona</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Totali Giornalieri Card & Target TDEE V3 */}
            <View style={styles.summaryCard}>
              <View style={styles.dayTypeHeaderRow}>
                <View style={styles.dayTypeBadgesWrap}>
                  <TouchableOpacity
                    style={[
                      styles.dayTypeBadge,
                      nutritionTargets.dayType === 'WORKOUT'
                        ? styles.dayTypeBadgeWorkout
                        : styles.dayTypeBadgeRest,
                    ]}
                    onPress={handleQuickToggleTodayDayType}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.dayTypeBadgeText,
                        nutritionTargets.dayType === 'WORKOUT'
                          ? { color: colors.primary }
                          : { color: colors.secondary },
                      ]}
                    >
                      {nutritionTargets.dayType === 'WORKOUT'
                        ? `Giorno Allenamento${
                            targetModeSettings.dayTypeCyclingEnabled
                              ? ` (+${targetModeSettings.workoutDayCalorieDeltaPct}% kcal)`
                              : ''
                          }`
                        : `Giorno Riposo${
                            targetModeSettings.dayTypeCyclingEnabled
                              ? ` (${targetModeSettings.restDayCalorieDeltaPct}% kcal)`
                              : ''
                          }`}
                    </Text>
                  </TouchableOpacity>
                  {nutritionTargets.adaptiveTdeeActive && (
                    <View style={styles.adaptiveActivePill}>
                      <Text style={styles.adaptiveActivePillText}>TDEE Adattivo</Text>
                    </View>
                  )}
                </View>

                <TouchableOpacity
                  style={styles.dayTypeConfigBtn}
                  onPress={() => {
                    void hapticFeedback.light();
                    setIsDayTypeModalOpen(true);
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.dayTypeConfigText}>Cycling</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.calRow}>
                <View>
                  <Text style={styles.calLabel}>Calorie giornaliere</Text>
                  <Text style={styles.calValue}>
                    {totalCalories}{' '}
                    <Text style={styles.calUnit}>/ {nutritionTargets.calories} kcal</Text>
                  </Text>
                </View>
                <View style={styles.remainingPill}>
                  <Text style={styles.remainingText}>
                    {caloriesRemaining > 0 ? `${caloriesRemaining} rimaste` : 'Obiettivo raggiunto'}
                  </Text>
                </View>
              </View>

              {/* Barra progresso Calorie */}
              <View style={styles.calProgressBarBg}>
                <View style={[styles.calProgressBarFill, { width: `${calPercent}%` }]} />
              </View>

              {/* Macro Grid con barre dinamiche */}
              <View style={styles.macroGrid}>
                <View style={styles.macroBox}>
                  <Text style={styles.macroName}>Proteine</Text>
                  <Text style={[styles.macroVal, { color: colors.primary }]}>
                    {totalProteins.toFixed(0)}{' '}
                    <Text style={styles.macroTargetSmall}>/ {nutritionTargets.proteins}g</Text>
                  </Text>
                  <View style={styles.macroBarBg}>
                    <View
                      style={[
                        styles.macroBarFill,
                        { width: `${protPercent}%`, backgroundColor: colors.primary },
                      ]}
                    />
                  </View>
                </View>

                <View style={styles.macroBox}>
                  <Text style={styles.macroName}>Carboidrati</Text>
                  <Text style={[styles.macroVal, { color: colors.secondary }]}>
                    {totalCarbs.toFixed(0)}{' '}
                    <Text style={styles.macroTargetSmall}>/ {nutritionTargets.carbs}g</Text>
                  </Text>
                  <View style={styles.macroBarBg}>
                    <View
                      style={[
                        styles.macroBarFill,
                        { width: `${carbPercent}%`, backgroundColor: colors.secondary },
                      ]}
                    />
                  </View>
                </View>

                <View style={styles.macroBox}>
                  <Text style={styles.macroName}>Grassi</Text>
                  <Text style={[styles.macroVal, { color: colors.tertiary }]}>
                    {totalFats.toFixed(0)}{' '}
                    <Text style={styles.macroTargetSmall}>/ {nutritionTargets.fats}g</Text>
                  </Text>
                  <View style={styles.macroBarBg}>
                    <View
                      style={[
                        styles.macroBarFill,
                        { width: `${fatPercent}%`, backgroundColor: colors.tertiary },
                      ]}
                    />
                  </View>
                </View>
              </View>

              <Text style={[styles.foodBrand, { marginTop: 10 }]}>
                Fibre: {nutritionTargets.fiberDisplay} / {nutritionTargets.fiber}g
                {nutritionTargets.profileIncomplete
                  ? ' · Completa peso/altezza nel Profilo per TDEE su misura'
                  : ''}
              </Text>
              {nutritionTargets.isDayTypeModulated &&
                nutritionTargets.calorieDeltaKcal !== undefined &&
                nutritionTargets.calorieDeltaKcal !== 0 && (
                  <Text style={styles.modulationSummaryText}>
                    Base {nutritionTargets.baseTargetCalories ?? nutritionTargets.calories} kcal ·{' '}
                    {nutritionTargets.calorieDeltaKcal > 0 ? '+' : ''}
                    {nutritionTargets.calorieDeltaKcal} kcal (
                    {nutritionTargets.carbDeltaG
                      ? `${nutritionTargets.carbDeltaG > 0 ? '+' : ''}${nutritionTargets.carbDeltaG}g carbo`
                      : 'macro bilanciati'}
                    )
                  </Text>
                )}
            </View>

            {quickToast && (
              <View style={styles.quickToastBanner}>
                <Text style={styles.quickToastText}>{quickToast}</Text>
              </View>
            )}

            {/* Idratazione Soft & Zen Card */}
            <View style={styles.hydrationCard} testID="hydration-card">
              <View style={styles.hydrationHeaderRow}>
                <View style={styles.hydrationTitleGroup}>
                  <View style={styles.hydrationIconCircle}>
                    <WaterDropIcon color={colors.secondary} size={18} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.hydrationTitleLine}>
                      <Text style={styles.hydrationTitle}>Idratazione</Text>
                      <View style={styles.hydrationSourcePill}>
                        <Text style={styles.hydrationSourcePillText}>
                          {dailyWaterTargetMl !== null ? 'Personalizzato' : 'Auto · 35 ml/kg'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.hydrationSubtitle}>
                      {(hydrationSummary?.percentComplete ?? 0) >= 100
                        ? 'Obiettivo idrico quotidiano raggiunto'
                        : `Ancora ${Math.max(0, hydrationSummary?.remainingMl ?? (dailyWaterTargetMl ?? 2500))} ml al target`}
                    </Text>
                  </View>
                </View>

                <View style={styles.hydrationAmountRight}>
                  <Text style={styles.hydrationTotalValue}>
                    {hydrationSummary?.totalMl ?? 0}
                    <Text style={styles.hydrationTargetSuffix}>
                      {' '}
                      / {hydrationSummary?.targetMl ?? (dailyWaterTargetMl ?? 2500)} ml
                    </Text>
                  </Text>
                  <Text style={styles.hydrationPercentText}>
                    {Math.min(999, Math.round(hydrationSummary?.percentComplete ?? 0))}%
                  </Text>
                </View>
              </View>

              <View style={styles.hydrationProgressTrack}>
                <View
                  style={[
                    styles.hydrationProgressFill,
                    {
                      width: `${Math.min(100, Math.max(0, hydrationSummary?.percentComplete ?? 0))}%`,
                      backgroundColor:
                        (hydrationSummary?.percentComplete ?? 0) >= 100
                          ? colors.primary
                          : colors.secondary,
                    },
                  ]}
                />
              </View>

              <View style={styles.hydrationActionsRow}>
                {HYDRATION_QUICK_PRESETS_ML.map((presetMl) => (
                  <TouchableOpacity
                    key={presetMl}
                    testID={`hydration-quick-${presetMl}`}
                    style={[
                      styles.hydrationQuickBtn,
                      isHydrationMutating && styles.hydrationBtnDisabled,
                    ]}
                    onPress={() => void handleQuickAddWater(presetMl)}
                    disabled={isHydrationMutating}
                    activeOpacity={0.8}
                    accessibilityLabel={`Aggiungi ${presetMl} ml di acqua`}
                  >
                    <Text style={styles.hydrationQuickBtnText}>+{presetMl} ml</Text>
                  </TouchableOpacity>
                ))}

                {latestHydrationEntry ? (
                  <TouchableOpacity
                    testID="hydration-undo-btn"
                    style={[
                      styles.hydrationUndoBtn,
                      isHydrationMutating && styles.hydrationBtnDisabled,
                    ]}
                    onPress={() => void handleDeleteHydrationEntry(latestHydrationEntry)}
                    disabled={isHydrationMutating}
                    activeOpacity={0.8}
                    accessibilityLabel={`Annulla ultima registrazione di ${latestHydrationEntry.amountMl} ml`}
                  >
                    <Text style={styles.hydrationUndoBtnText}>
                      Annulla {latestHydrationEntry.amountMl} ml
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* TDEE Adattivo V2 Card */}
            {adaptiveState && (
              <View style={styles.adaptiveCard}>
                <View style={styles.adaptiveHeaderRow}>
                  <View>
                    <Text style={styles.adaptiveTitle}>TDEE Adattivo V2</Text>
                    <Text style={styles.adaptiveSubtitle}>
                      Media mobile EWMA su peso e diario alimentare
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.adaptiveStatusPill,
                      adaptiveState.proposal.status === 'READY'
                        ? styles.adaptiveStatusReady
                        : styles.adaptiveStatusNeutral,
                    ]}
                  >
                    <Text
                      style={[
                        styles.adaptiveStatusText,
                        adaptiveState.proposal.status === 'READY'
                          ? { color: colors.primary }
                          : { color: colors.textMuted },
                      ]}
                    >
                      {adaptiveState.proposal.status === 'READY'
                        ? `Pronto · ${
                            adaptiveState.proposal.confidence === 'HIGH'
                              ? 'Alta'
                              : adaptiveState.proposal.confidence === 'MEDIUM'
                                ? 'Media'
                                : 'Bassa'
                          }`
                        : adaptiveState.proposal.status === 'INSUFFICIENT_DATA'
                          ? 'Raccolta dati'
                          : 'Target protetto'}
                    </Text>
                  </View>
                </View>

                <View style={styles.adaptiveMetricsRow}>
                  <View style={styles.adaptiveMetricBox}>
                    <Text style={styles.adaptiveMetricLabel}>Trend peso</Text>
                    <Text style={styles.adaptiveMetricVal}>
                      {adaptiveState.weightTrend.currentTrendWeightKg !== null
                        ? `${adaptiveState.weightTrend.currentTrendWeightKg.toFixed(1)} kg`
                        : '—'}
                    </Text>
                  </View>
                  <View style={styles.adaptiveMetricBox}>
                    <Text style={styles.adaptiveMetricLabel}>Delta sett.</Text>
                    <Text style={styles.adaptiveMetricVal}>
                      {adaptiveState.weightTrend.weighInDaysCount >= 2
                        ? `${adaptiveState.weightTrend.weeklyDeltaKg >= 0 ? '+' : ''}${adaptiveState.weightTrend.weeklyDeltaKg.toFixed(2)} kg`
                        : '—'}
                    </Text>
                  </View>
                  <View style={styles.adaptiveMetricBox}>
                    <Text style={styles.adaptiveMetricLabel}>TDEE stimato</Text>
                    <Text style={[styles.adaptiveMetricVal, { color: colors.primary }]}>
                      {adaptiveState.proposal.estimatedTdeeKcal ??
                      adaptiveState.activeAdaptiveTdeeKcal
                        ? `${adaptiveState.proposal.estimatedTdeeKcal ?? adaptiveState.activeAdaptiveTdeeKcal} kcal`
                        : '—'}
                    </Text>
                  </View>
                </View>

                {adaptiveState.proposal.status === 'INSUFFICIENT_DATA' && (
                  <Text style={styles.adaptiveNoticeText}>
                    Pesate: {adaptiveState.proposal.weighInDaysCount}/4 · Giorni pasto:{' '}
                    {adaptiveState.proposal.nutritionDaysCount}/7.{' '}
                    {adaptiveState.proposal.rationale}
                  </Text>
                )}

                {(adaptiveState.proposal.status === 'BLOCKED_AGE_UNKNOWN' ||
                  adaptiveState.proposal.status === 'BLOCKED_SPECIAL_GROUP') && (
                  <Text style={styles.adaptiveWarningText}>
                    {adaptiveState.proposal.clinicalDisclaimer ||
                      adaptiveState.proposal.rationale}
                  </Text>
                )}

                {adaptiveState.proposal.canPropose &&
                  adaptiveState.proposal.status === 'READY' && (
                    <View style={styles.adaptiveProposalBox}>
                      <Text style={styles.adaptiveProposalText}>
                        Proposta check-in: {adaptiveState.proposal.previousTargetKcal} →{' '}
                        <Text style={{ fontWeight: '700', color: colors.primary }}>
                          {adaptiveState.proposal.proposedTargetKcal} kcal
                        </Text>{' '}
                        ({adaptiveState.proposal.calorieDeltaFromPrevious >= 0 ? '+' : ''}
                        {adaptiveState.proposal.calorieDeltaFromPrevious} kcal)
                      </Text>
                      <View style={styles.adaptiveActionsRow}>
                        <TouchableOpacity
                          style={[
                            styles.adaptiveAcceptBtn,
                            isRespondingAdaptive && styles.btnDisabled,
                          ]}
                          disabled={isRespondingAdaptive}
                          onPress={() => void handleAdaptiveDecision('ACCEPT')}
                        >
                          <Text style={styles.adaptiveAcceptText}>Accetta</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.adaptiveDismissBtn,
                            isRespondingAdaptive && styles.btnDisabled,
                          ]}
                          disabled={isRespondingAdaptive}
                          onPress={() => void handleAdaptiveDecision('DISMISS')}
                        >
                          <Text style={styles.adaptiveDismissText}>Ignora</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}

                {isAdvanced ? (
                  <View style={styles.adaptiveAdvancedBox}>
                    <Text style={styles.adaptiveAdvancedLine}>
                      Mifflin base: {adaptiveState.proposal.baselineMifflinTdeeKcal ?? '—'} kcal ·
                      Intake medio:{' '}
                      {adaptiveState.proposal.avgDailyIntakeKcal !== null
                        ? `${Math.round(adaptiveState.proposal.avgDailyIntakeKcal)} kcal`
                        : '—'}{' '}
                      · Storico: {adaptiveState.history.length}
                    </Text>
                    <Text style={styles.adaptiveAdvancedLine}>
                      Macro proposti: P {adaptiveState.proposal.proposedProteinG}g · C{' '}
                      {adaptiveState.proposal.proposedCarbsG}g · G{' '}
                      {adaptiveState.proposal.proposedFatG}g · F{' '}
                      {adaptiveState.proposal.proposedFiberG}g
                    </Text>
                    {adaptiveState.proposal.advisoryWarnings.length > 0 && (
                      <Text style={styles.adaptiveWarningText}>
                        {adaptiveState.proposal.advisoryWarnings.join(' · ')}
                      </Text>
                    )}
                    {adaptiveState.proposal.status === 'READY' && (
                      <Text style={styles.adaptiveAdvancedLine}>
                        {adaptiveState.proposal.rationale}
                      </Text>
                    )}
                  </View>
                ) : (
                  <Text style={styles.adaptiveSimpleHint}>
                    Modalità Semplice: attiva Vista Avanzata nel Profilo per dettagli EWMA e macro.
                  </Text>
                )}
              </View>
            )}

            {/* Sezione Preferiti & Recenti 1-tap Fast Logging */}
            {(quickPickItems.length > 0 || recentFoods.length > 0) && (
              <View style={styles.recentSection}>
                <View style={styles.sectionTitleRow}>
                  <Text style={styles.sectionHeader}>Preferiti e recenti</Text>
                  <Text style={styles.quickTapHint}>1-tap registra · Tieni premuto per g</Text>
                </View>

                <View style={styles.quickMealSelectorRow}>
                  {(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as MealTypeOption[]).map((mt) => (
                    <TouchableOpacity
                      key={mt}
                      style={[
                        styles.quickMealChip,
                        selectedMealType === mt && styles.quickMealChipActive,
                      ]}
                      onPress={() => {
                        void hapticFeedback.light();
                        setSelectedMealType(mt);
                      }}
                    >
                      <Text
                        style={[
                          styles.quickMealChipText,
                          selectedMealType === mt && styles.quickMealChipTextActive,
                        ]}
                      >
                        {MEAL_TYPE_LABELS[mt]}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.recentScroll}
                >
                  {quickPickItems.length > 0
                    ? quickPickItems.map((pick) => (
                        <TouchableOpacity
                          key={pick.key}
                          style={styles.recentCard}
                          onPress={() => void handleOneTapQuickPick(pick)}
                          onLongPress={() =>
                            handleSelectRecentFood({
                              id: pick.foodItemId || undefined,
                              code: '',
                              name: pick.name,
                              brand: pick.brand,
                              calories: pick.caloriesPer100g || pick.displayCalories,
                              proteins: pick.proteinPer100g || pick.displayProteins,
                              carbs: pick.carbsPer100g,
                              fats: pick.fatPer100g,
                              fiberPer100g: pick.fiberPer100g ?? undefined,
                            })
                          }
                          activeOpacity={0.8}
                        >
                          <View style={styles.recentHeaderRow}>
                            <Text style={styles.recentFoodName} numberOfLines={1}>
                              {pick.name}
                            </Text>
                            {pick.foodItemId ? (
                              <TouchableOpacity
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                onPress={() =>
                                  void handleToggleFavoriteById(pick.foodItemId as string, {
                                    defaultQuantityG: pick.quantityG,
                                    defaultMealType: pick.mealType,
                                  })
                                }
                              >
                                <StarIcon
                                  filled={pick.isFavorite}
                                  color={pick.isFavorite ? colors.tertiary : colors.textDim}
                                  size={16}
                                />
                              </TouchableOpacity>
                            ) : (
                              <View style={styles.quickAddBadge}>
                                <Text style={styles.quickAddPlus}>+</Text>
                              </View>
                            )}
                          </View>
                          <Text style={styles.recentFoodBrand} numberOfLines={1}>
                            {pick.entryType === 'RECIPE'
                              ? '1 porzione · Ricetta'
                              : `${pick.quantityG}g${pick.brand ? ` · ${pick.brand}` : ''}`}
                          </Text>
                          <View style={styles.recentFooterRow}>
                            <Text style={styles.recentFoodCals}>
                              {pick.displayCalories} kcal{' '}
                              <Text style={styles.recentMacrosText}>
                                · P {pick.displayProteins}g
                              </Text>
                            </Text>
                            <View style={styles.quickAddBadge}>
                              <Text style={styles.quickAddPlus}>+</Text>
                            </View>
                          </View>
                        </TouchableOpacity>
                      ))
                    : recentFoods.map((f, idx) => (
                        <TouchableOpacity
                          key={`${f.name}-${idx}`}
                          style={styles.recentCard}
                          onPress={() => handleSelectRecentFood(f)}
                          activeOpacity={0.8}
                        >
                          <View style={styles.recentHeaderRow}>
                            <Text style={styles.recentFoodName} numberOfLines={1}>
                              {f.name}
                            </Text>
                            <View style={styles.quickAddBadge}>
                              <Text style={styles.quickAddPlus}>+</Text>
                            </View>
                          </View>
                          <Text style={styles.recentFoodBrand} numberOfLines={1}>
                            {f.brand || '100g standard'}
                          </Text>
                          <Text style={styles.recentFoodCals}>
                            {f.calories} kcal{' '}
                            <Text style={styles.recentMacrosText}>· P {f.proteins}g</Text>
                          </Text>
                        </TouchableOpacity>
                      ))}
                </ScrollView>
              </View>
            )}

            {/* Lista Alimenti Odierni + Copia da ieri */}
            <View style={styles.todayMealsHeaderRow}>
              <Text style={[styles.sectionHeader, { marginBottom: 0 }]}>Pasti di oggi</Text>
              <TouchableOpacity
                style={styles.btnCopyYesterday}
                onPress={handleOpenCopyYesterday}
                activeOpacity={0.8}
              >
                <CopyIcon color={colors.primary} size={14} />
                <Text style={styles.btnCopyYesterdayText}>Copia da ieri</Text>
              </TouchableOpacity>
            </View>
            {loggedItems.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>
                  Nessun alimento registrato oggi. Usa Rapido, AI, Preferiti o Copia da ieri per
                  iniziare.
                </Text>
              </View>
            ) : (
              loggedItems.map((item) => {
                const isFav = item.foodItemId ? favoriteFoodIds.has(item.foodItemId) : false;
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.foodCard}
                    activeOpacity={0.85}
                    onLongPress={() => handleDeleteLoggedItem(item)}
                  >
                    <View style={styles.foodMainInfo}>
                      <Text style={styles.foodName}>{item.name}</Text>
                      {item.brand ? <Text style={styles.foodBrand}>{item.brand}</Text> : null}
                      <Text style={styles.foodPortion}>
                        {item.grams}g · {MEAL_TYPE_LABELS[item.mealType] || item.mealType}
                      </Text>
                    </View>
                    <View style={styles.foodRightCluster}>
                      <View style={styles.foodMacros}>
                        <Text style={styles.foodCal}>{item.calories} kcal</Text>
                        <Text style={styles.foodMacroBreakdown}>
                          P {item.proteins}g · C {item.carbs}g · G {item.fats}g
                        </Text>
                      </View>
                      {item.foodItemId ? (
                        <TouchableOpacity
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          onPress={() =>
                            void handleToggleFavoriteById(item.foodItemId as string, {
                              defaultQuantityG: item.grams,
                              defaultMealType: item.mealType,
                            })
                          }
                          accessibilityLabel="Aggiungi o rimuovi preferito"
                        >
                          <StarIcon
                            filled={isFav}
                            color={isFav ? colors.tertiary : colors.textDim}
                            size={17}
                          />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}

            {/* Micronutrienti (18 Chiave) — Strict Progressive Disclosure (ONLY ADVANCED) */}
            {experienceMode === 'ADVANCED' && isAdvanced && micronutrientsSummary ? (
              <View style={styles.microCard} testID="micronutrients-advanced-card">
                <View style={styles.microHeaderRow}>
                  <View style={styles.microTitleGroup}>
                    <View style={styles.microIconCircle}>
                      <LeafIcon color={colors.primary} size={18} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.microTitle}>Micronutrienti (18 Chiave)</Text>
                      <Text style={styles.microSubtitle}>
                        Vitamine ({vitaminItems.length}) · Minerali ({mineralItems.length})
                      </Text>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.microCompletenessPill,
                      micronutrientsSummary.isPartial
                        ? styles.microCompletenessPartial
                        : styles.microCompletenessFull,
                    ]}
                  >
                    <Text
                      style={[
                        styles.microCompletenessPillText,
                        {
                          color: micronutrientsSummary.isPartial
                            ? colors.secondary
                            : colors.primary,
                        },
                      ]}
                    >
                      {micronutrientsSummary.completenessPct}% dati
                    </Text>
                  </View>
                </View>

                {micronutrientsSummary.totalLogsCount > 0 && micronutrientsSummary.isPartial ? (
                  <View style={styles.microPartialBanner}>
                    <Text style={styles.microPartialBannerText}>
                      Copertura parziale: {micronutrientsSummary.trackedLogsCount}/
                      {micronutrientsSummary.totalLogsCount} alimenti odierni contengono valori
                      vitaminici/minerali completi.
                    </Text>
                  </View>
                ) : micronutrientsSummary.totalLogsCount === 0 ? (
                  <Text style={styles.microEmptyHint}>
                    Registra alimenti CREA Italia o certificati per monitorare vitamine e minerali.
                  </Text>
                ) : null}

                <View style={styles.microTabsRow}>
                  {(
                    [
                      { key: 'ALL', label: `Tutti (${micronutrientsSummary.items.length})` },
                      { key: 'VITAMIN', label: `Vitamine (${vitaminItems.length})` },
                      { key: 'MINERAL', label: `Minerali (${mineralItems.length})` },
                    ] as const
                  ).map((tab) => {
                    const active = microFilterTab === tab.key;
                    return (
                      <TouchableOpacity
                        key={tab.key}
                        style={[styles.microTabBtn, active && styles.microTabBtnActive]}
                        onPress={() => {
                          void hapticFeedback.light();
                          setMicroFilterTab(tab.key);
                        }}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[styles.microTabText, active && styles.microTabTextActive]}
                        >
                          {tab.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {[
                  ...(microFilterTab === 'ALL' || microFilterTab === 'VITAMIN'
                    ? [{ title: `Vitamine (${vitaminItems.length})`, items: vitaminItems }]
                    : []),
                  ...(microFilterTab === 'ALL' || microFilterTab === 'MINERAL'
                    ? [{ title: `Minerali (${mineralItems.length})`, items: mineralItems }]
                    : []),
                ].map((section) => (
                  <View key={section.title} style={styles.microSectionBlock}>
                    <Text style={styles.microSectionTitle}>{section.title}</Text>
                    <View style={styles.microRowsList}>
                      {section.items.map((item: DailyMicronutrientItemSummary) => {
                        const isSodiumExcess =
                          item.isUpperLimit &&
                          (item.status === 'LIMIT_EXCEEDED' || item.percentOfRdi > 100);
                        const isSodiumApproaching =
                          item.isUpperLimit && !isSodiumExcess && item.percentOfRdi >= 80;
                        const barFillColor = isSodiumExcess
                          ? colors.danger
                          : isSodiumApproaching
                            ? colors.warning
                            : item.status === 'OPTIMAL' || item.status === 'ON_TRACK'
                              ? colors.primary
                              : colors.tertiary;
                        const formattedTotal =
                          item.total >= 100
                            ? Math.round(item.total)
                            : Number(item.total.toFixed(1));

                        return (
                          <View
                            key={item.key}
                            style={[
                              styles.microRowCard,
                              isSodiumExcess && styles.microRowWarningCard,
                            ]}
                          >
                            <View style={styles.microRowTop}>
                              <View style={styles.microRowLabelWrap}>
                                <Text
                                  style={[
                                    styles.microRowLabel,
                                    isSodiumExcess && { color: colors.danger },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {item.labelIt}
                                </Text>
                                {isSodiumExcess ? (
                                  <View style={styles.microWarningBadge}>
                                    <Text style={styles.microWarningBadgeText}>
                                      Sodio oltre limite
                                    </Text>
                                  </View>
                                ) : item.isUpperLimit ? (
                                  <Text style={styles.microUpperLimitTag}>max</Text>
                                ) : null}
                              </View>
                              <Text
                                style={[
                                  styles.microRowValue,
                                  isSodiumExcess && { color: colors.danger },
                                ]}
                              >
                                {formattedTotal} / {item.target} {item.unit}{' '}
                                <Text style={styles.microRowPercent}>
                                  ({Math.min(999, Math.round(item.percentOfRdi))}%)
                                </Text>
                              </Text>
                            </View>
                            <View style={styles.microBarTrack}>
                              <View
                                style={[
                                  styles.microBarFill,
                                  {
                                    width: `${Math.min(100, Math.max(0, item.percentOfRdi))}%`,
                                    backgroundColor: barFillColor,
                                  },
                                ]}
                              />
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                ))}

                <View style={styles.microFooter}>
                  <Text style={styles.microAttributionText}>
                    {CREA_CATALOG_ATTRIBUTION.datasetTitle} ·{' '}
                    {CREA_CATALOG_ATTRIBUTION.organization} ({CREA_CATALOG_ATTRIBUTION.licenseSummary})
                  </Text>
                  <TouchableOpacity
                    onPress={() => void Linking.openURL(CREA_CATALOG_ATTRIBUTION.url)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.microAttributionLink}>Fonte CREA-AlimentiNUT</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}
          </>
        ) : (
          /* Vista Ricette */
          <View style={styles.recipesSection}>
            <View style={styles.recipesTopRow}>
              <View style={styles.titleBlock}>
                <Text style={styles.title}>Le tue ricette</Text>
                <Text style={styles.subtitle}>
                  Prepara piatti bilanciati e registra porzioni con un tocco
                </Text>
              </View>
              <TouchableOpacity
                style={styles.btnNewRecipe}
                onPress={() => {
                  void hapticFeedback.light();
                  setEditingRecipe(null);
                  setIsRecipeEditorOpen(true);
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.btnNewRecipeText}>+ Nuova ricetta</Text>
              </TouchableOpacity>
            </View>

            {isLoadingRecipes && recipes.length === 0 ? (
              <View style={styles.emptyCard}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.emptyText, { marginTop: 10 }]}>
                  Caricamento ricette…
                </Text>
              </View>
            ) : recipes.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>
                  Non hai ancora salvato ricette personalizzate. Tocca &quot;+ Nuova ricetta&quot; per creare la prima.
                </Text>
              </View>
            ) : (
              recipes.map((recipe) => {
                const calc = recipe.calculation ?? recipe.nutrition;
                const perServing = calc?.perServing ?? {
                  calories: 0,
                  protein: 0,
                  carbs: 0,
                  fat: 0,
                };
                const per100g = calc?.per100g;
                const ingCount =
                  recipe.ingredientsCount ??
                  recipe._count?.ingredients ??
                  recipe.ingredients?.length ??
                  calc?.ingredients?.length ??
                  0;
                const servingsCount = Number(recipe.defaultServings || 1);

                return (
                  <View key={recipe.id} style={styles.recipeCard}>
                    <View style={styles.recipeCardHeader}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <View style={styles.recipeNameRow}>
                          <Text style={styles.recipeTitle} numberOfLines={2}>
                            {recipe.name}
                          </Text>
                          {recipe.isOfflinePending ? (
                            <View style={styles.offlineBadge}>
                              <Text style={styles.offlineBadgeText}>In coda</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.recipeMeta}>
                          {servingsCount} {servingsCount === 1 ? 'porzione' : 'porzioni'} · {ingCount}{' '}
                          {ingCount === 1 ? 'ingrediente' : 'ingredienti'}
                          {recipe.finishedWeightG ? ` · ${recipe.finishedWeightG}g cotto` : ''}
                        </Text>
                      </View>
                      <View style={styles.recipeKcalBox}>
                        <Text style={styles.recipeKcalValue}>
                          {Math.round(Number(perServing.calories || 0))} kcal
                        </Text>
                        <Text style={styles.recipeKcalLabel}>/ porzione</Text>
                      </View>
                    </View>

                    <View style={styles.recipeMacroRow}>
                      <Text style={[styles.recipeMacroChip, { color: colors.primary }]}>
                        P {perServing.protein ?? 0}g
                      </Text>
                      <Text style={[styles.recipeMacroChip, { color: colors.secondary }]}>
                        C {perServing.carbs ?? 0}g
                      </Text>
                      <Text style={[styles.recipeMacroChip, { color: colors.tertiary }]}>
                        G {perServing.fat ?? 0}g
                      </Text>
                      {isAdvanced && per100g ? (
                        <Text style={styles.recipePer100Hint}>
                          ({per100g.calories} kcal/100g)
                        </Text>
                      ) : null}
                    </View>

                    <View style={styles.recipeActionsRow}>
                      <TouchableOpacity
                        style={styles.btnLogRecipe}
                        onPress={() => handleOpenLogRecipeModal(recipe)}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.btnLogRecipeText}>Registra porzione</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.btnEditRecipe}
                        onPress={() => {
                          hapticFeedback.light();
                          setEditingRecipe(recipe);
                          setIsRecipeEditorOpen(true);
                        }}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.btnEditRecipeText}>Modifica</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.btnDeleteRecipe}
                        onPress={() => handleDeleteRecipe(recipe)}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.btnDeleteRecipeText}>Elimina</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* Modal Fotocamera Barcode Scanner */}
      <Modal visible={isScannerOpen} animationType="slide">
        <BarcodeScannerModal
          onFoodFound={handleFoodScanned}
          onClose={() => setIsScannerOpen(false)}
        />
      </Modal>

      {/* Modal Quantità e Porzione post-scansione o da recenti */}
      <Modal visible={isServingModalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Aggiungi alimento</Text>
            <Text style={styles.scannedFoodTitle}>{pendingFood?.name}</Text>
            {pendingFood?.brand ? (
              <Text style={styles.scannedFoodBrand}>{pendingFood.brand}</Text>
            ) : null}

            <Text style={styles.inputLabel}>Grammi consumati</Text>
            <TextInput
              style={styles.gramsInput}
              keyboardType="numeric"
              value={servingGrams}
              onChangeText={setServingGrams}
              placeholder="100"
              placeholderTextColor={colors.textDim}
            />

            <Text style={styles.inputLabel}>Momento della giornata</Text>
            <View style={styles.mealTypeButtons}>
              {(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as const).map((type) => (
                <TouchableOpacity
                  key={type}
                  style={[
                    styles.mealTypeBtn,
                    selectedMealType === type && styles.mealTypeBtnActive,
                  ]}
                  onPress={() => {
                    hapticFeedback.light();
                    setSelectedMealType(type);
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.mealTypeBtnText,
                      selectedMealType === type && styles.mealTypeBtnTextActive,
                    ]}
                  >
                    {MEAL_TYPE_LABELS[type]}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalActionBtn, styles.modalBtnCancel]}
                onPress={() => {
                  setIsServingModalOpen(false);
                  setPendingFood(null);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.modalBtnCancelText}>Annulla</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalActionBtn, styles.modalBtnConfirm]}
                onPress={handleConfirmAddFood}
                activeOpacity={0.85}
              >
                <Text style={styles.modalBtnConfirmText}>Salva pasto</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Promemoria Pasto Schedulabile */}
      <Modal visible={isReminderModalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Promemoria pasto</Text>
            <Text style={styles.reminderDesc}>
              Ricevi una notifica sul dispositivo per ricordarti di registrare il tuo prossimo pasto:
            </Text>

            <TouchableOpacity
              style={styles.reminderOptionBtn}
              onPress={() => handleSetReminder(1, 'Spuntino pomeridiano')}
              activeOpacity={0.8}
            >
              <Text style={styles.reminderOptionTitle}>Tra 1 ora</Text>
              <Text style={styles.reminderOptionSub}>Spuntino o pre-allenamento</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.reminderOptionBtn}
              onPress={() => handleSetReminder(3, 'Pasto principale')}
              activeOpacity={0.8}
            >
              <Text style={styles.reminderOptionTitle}>Tra 3 ore</Text>
              <Text style={styles.reminderOptionSub}>Pranzo o cena</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.reminderOptionBtn}
              onPress={() => handleSetReminder(5, 'Controllo serale')}
              activeOpacity={0.8}
            >
              <Text style={styles.reminderOptionTitle}>Tra 5 ore</Text>
              <Text style={styles.reminderOptionSub}>Riepilogo serale macro</Text>
            </TouchableOpacity>

            <View style={[styles.modalActions, { marginTop: 14 }]}>
              <TouchableOpacity
                style={[styles.modalActionBtn, styles.modalBtnCancel]}
                onPress={() => setIsReminderModalOpen(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.modalBtnCancelText}>Chiudi</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Ricerca Alimenti */}
      <Modal visible={isSearchModalOpen} animationType="slide">
        <View style={styles.searchModalContainer}>
          <View style={styles.searchModalHeader}>
            <Text style={styles.searchModalTitle}>Cerca alimento</Text>
            <TouchableOpacity
              style={styles.searchCloseBtn}
              onPress={() => {
                hapticFeedback.light();
                setIsSearchModalOpen(false);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.searchCloseBtnText}>Chiudi</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.searchInputRow}>
            <SearchIcon color={colors.textDim} size={18} />
            <TextInput
              style={styles.searchTextInput}
              value={searchQuery}
              onChangeText={handleSearchFoods}
              placeholder="Cerca es. riso basmati, petto di pollo, avena..."
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              autoFocus
            />
            {isSearching && (
              <ActivityIndicator
                size="small"
                color={colors.primary}
                style={{ marginLeft: 8 }}
              />
            )}
          </View>

          {searchError && (
            <Text style={styles.searchErrorText}>{searchError}</Text>
          )}

          {!searchQuery.trim() && quickPickItems.length > 0 && (
            <View style={styles.searchQuickSection}>
              <Text style={styles.searchQuickTitle}>1-tap Preferiti e Recenti</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.searchQuickRow}
              >
                {quickPickItems.slice(0, 8).map((pick) => (
                  <TouchableOpacity
                    key={`modal-${pick.key}`}
                    style={styles.searchQuickChip}
                    onPress={() => {
                      setIsSearchModalOpen(false);
                      void handleOneTapQuickPick(pick);
                    }}
                  >
                    <StarIcon
                      filled={pick.isFavorite}
                      color={pick.isFavorite ? colors.tertiary : colors.textDim}
                      size={13}
                    />
                    <Text style={styles.searchQuickChipText} numberOfLines={1}>
                      {pick.name} ({pick.quantityG}g)
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          <ScrollView style={styles.searchResultsList}>
            {searchResults.map((item, idx) => {
              const isFav = typeof item.id === 'string' && favoriteFoodIds.has(item.id);
              return (
                <View key={`${item.name}-${idx}`} style={styles.searchResultItem}>
                  <TouchableOpacity
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
                    onPress={() => handleSelectSearchResult(item)}
                    activeOpacity={0.8}
                  >
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.searchResultName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      {item.brand ? (
                        <Text style={styles.searchResultBrand} numberOfLines={1}>
                          {item.brand}
                        </Text>
                      ) : null}
                      <View style={styles.sourceBadgeRow}>
                        <View
                          style={[
                            styles.sourceBadgePill,
                            item.source === 'CREA_INRAN' && styles.creaBadgePill,
                          ]}
                        >
                          <Text
                            style={[
                              styles.sourceBadgeText,
                              item.source === 'CREA_INRAN' && styles.creaBadgeText,
                            ]}
                          >
                            {item.source === 'CREA_INRAN'
                              ? 'CREA Italia'
                              : item.source === 'CERTIFIED_SEED'
                                ? 'Certificato'
                                : item.source || 'Catalogo'}
                          </Text>
                        </View>
                        {item.barcode ? (
                          <Text style={styles.barcodeSubText}>EAN {item.barcode}</Text>
                        ) : null}
                      </View>
                    </View>
                    <View style={styles.searchResultMacros}>
                      <Text style={styles.searchResultCal}>
                        {Math.round(item.kcalPer100g ?? item.calories100g ?? item.calories ?? 0)}{' '}
                        kcal
                      </Text>
                      <Text style={styles.searchResultMacroText}>
                        P{' '}
                        {Math.round(item.proteinPer100g ?? item.protein100g ?? item.proteins ?? 0)}g
                        · C {Math.round(item.carbsPer100g ?? item.carbs100g ?? item.carbs ?? 0)}g
                      </Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.searchStarBtn}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    onPress={() => void handleToggleFavoriteSearchItem(item)}
                    accessibilityLabel="Preferito"
                  >
                    <StarIcon
                      filled={isFav}
                      color={isFav ? colors.tertiary : colors.textDim}
                      size={18}
                    />
                  </TouchableOpacity>
                </View>
              );
            })}

            {!isSearching && searchResults.length === 0 && searchQuery.trim().length > 1 && (
              <Text style={styles.searchEmptyText}>
                Nessun alimento trovato per &quot;{searchQuery}&quot;
              </Text>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Modal Editor Ricette Nativo */}
      <RecipeEditorModal
        visible={isRecipeEditorOpen}
        editingRecipe={editingRecipe}
        onClose={() => {
          setIsRecipeEditorOpen(false);
          setEditingRecipe(null);
        }}
        onSaved={(savedRecipe, queuedOffline) => {
          if (queuedOffline && savedRecipe && !isDatabaseInitialized()) {
            setRecipes((prev) => [savedRecipe, ...prev]);
            Alert.alert(
              'Ricetta salvata offline',
              `"${savedRecipe.name}" è stata salvata in coda e verrà sincronizzata al ritorno della rete.`
            );
          } else {
            void loadRecipes();
          }
        }}
      />

      {/* Modal Registra Porzione Ricetta */}
      <Modal
        visible={Boolean(recipeToLog)}
        transparent
        animationType="fade"
        onRequestClose={() => setRecipeToLog(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Registra porzione</Text>
            <Text style={styles.scannedFoodTitle}>{recipeToLog?.name}</Text>

            {(() => {
              const parsedServ = parseFloat(recipeLogServings.replace(',', '.'));
              const mult = Number.isFinite(parsedServ) && parsedServ > 0 ? parsedServ : 1;
              const calc = recipeToLog?.calculation ?? recipeToLog?.nutrition;
              const basePerServing = calc?.perServing ?? {
                calories: 0,
                protein: 0,
                carbs: 0,
                fat: 0,
              };
              return (
                <Text style={styles.scannedFoodBrand}>
                  {Math.round(Number(basePerServing.calories || 0) * mult)} kcal · P{' '}
                  {(Number(basePerServing.protein || 0) * mult).toFixed(1)}g · C{' '}
                  {(Number(basePerServing.carbs || 0) * mult).toFixed(1)}g · G{' '}
                  {(Number(basePerServing.fat || 0) * mult).toFixed(1)}g
                </Text>
              );
            })()}

            <Text style={styles.inputLabel}>Numero porzioni</Text>
            <View style={styles.quickServingChipsRow}>
              {['0.5', '1', '1.5', '2'].map((preset) => (
                <TouchableOpacity
                  key={preset}
                  style={[
                    styles.quickServingChip,
                    recipeLogServings === preset && styles.quickServingChipActive,
                  ]}
                  onPress={() => {
                    void hapticFeedback.light();
                    setRecipeLogServings(preset);
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.quickServingChipText,
                      recipeLogServings === preset && styles.quickServingChipTextActive,
                    ]}
                  >
                    {preset}x
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={styles.gramsInput}
              keyboardType="decimal-pad"
              value={recipeLogServings}
              onChangeText={setRecipeLogServings}
              placeholder="1"
              placeholderTextColor={colors.textDim}
            />

            <Text style={styles.inputLabel}>Slot pasto</Text>
            <View style={styles.mealTypeButtons}>
              {mealSlots.length > 0 ? (
                mealSlots.map((slot) => (
                  <TouchableOpacity
                    key={slot.id}
                    style={[
                      styles.mealTypeBtn,
                      recipeLogSlotId === slot.id && styles.mealTypeBtnActive,
                    ]}
                    onPress={() => {
                      void hapticFeedback.light();
                      setRecipeLogSlotId(slot.id);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.mealTypeBtnText,
                        recipeLogSlotId === slot.id && styles.mealTypeBtnTextActive,
                      ]}
                    >
                      {slot.name}
                    </Text>
                  </TouchableOpacity>
                ))
              ) : (
                <Text style={styles.recipePer100Hint}>
                  Verrà registrato nel diario odierno.
                </Text>
              )}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalActionBtn, styles.modalBtnCancel]}
                onPress={() => setRecipeToLog(null)}
                disabled={isLoggingRecipe}
                activeOpacity={0.8}
              >
                <Text style={styles.modalBtnCancelText}>Annulla</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalActionBtn,
                  styles.modalBtnConfirm,
                  isLoggingRecipe && { opacity: 0.6 },
                ]}
                onPress={handleConfirmLogRecipe}
                disabled={isLoggingRecipe}
                activeOpacity={0.85}
              >
                {isLoggingRecipe ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <Text style={styles.modalBtnConfirmText}>Registra nel diario</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Quick Add Offline-First */}
      <QuickAddModal
        visible={isQuickAddOpen}
        onClose={() => setIsQuickAddOpen(false)}
        defaultMealType={selectedMealType}
        defaultMealSlotId={matchMealSlotId(selectedMealType, mealSlots) ?? null}
        onSuccess={(newItem) => {
          if (isDatabaseInitialized()) {
            refreshLocalDiaryAndTargets();
          } else {
            setLoggedItems((prev) => [newItem, ...prev]);
          }
        }}
      />

      {/* Modal AI Testo / Foto */}
      <AiMealEstimatorModal
        visible={isAiModalOpen}
        onClose={() => setIsAiModalOpen(false)}
        isStandalone={isStandalone}
        defaultMealType={selectedMealType}
        initialMode={aiInitialMode}
        onSaveEstimatedMeal={handleSaveAiEstimatedMeal}
        onSwitchToQuickAdd={() => setIsQuickAddOpen(true)}
      />

      {/* Modal Cycling Giorni Allenamento / Riposo V3 */}
      <DayTypeSettingsModal
        visible={isDayTypeModalOpen}
        onClose={() => setIsDayTypeModalOpen(false)}
        settings={targetModeSettings}
        dailyWaterTargetMl={dailyWaterTargetMl}
        todayIsoWeekday={todayIsoWeekday}
        hasWorkoutLogToday={
          nutritionTargets.dayTypeSource === 'WORKOUT_LOG' &&
          targetModeSettings.autoDetectFromWorkoutLogs
        }
        onSave={handleSaveTargetModeSettings}
      />

      {/* Modal Copia da ieri */}
      <Modal
        visible={isCopyYesterdayModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCopyYesterdayModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalBox}>
            <View style={styles.copyModalHeader}>
              <Text style={styles.modalTitle}>Copia da ieri ({yesterdayDateStr})</Text>
              <TouchableOpacity onPress={() => setIsCopyYesterdayModalOpen(false)}>
                <Text style={styles.copyModalClose}>Chiudi</Text>
              </TouchableOpacity>
            </View>

            {yesterdaySummaryItems.length === 0 ? (
              <Text style={styles.copyEmptyText}>
                Nessun pasto registrato ieri. Registra qualche alimento oggi per poterlo copiare
                rapidamente domani.
              </Text>
            ) : (
              <>
                <TouchableOpacity
                  style={styles.copyFullDayBtn}
                  onPress={() => void handleCopyYesterdayDay()}
                >
                  <CopyIcon color={colors.onPrimary} size={15} />
                  <Text style={styles.copyFullDayBtnText}>
                    Copia tutta la giornata ({yesterdaySummaryItems.length} alimenti)
                  </Text>
                </TouchableOpacity>

                <Text style={styles.inputLabel}>Oppure copia un singolo pasto</Text>
                <View style={styles.copyMealsList}>
                  {(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as MealTypeOption[]).map((mt) => {
                    const itemsForMeal = yesterdaySummaryItems.filter((x) => x.mealType === mt);
                    const mealCals = itemsForMeal.reduce((acc, item) => acc + item.calories, 0);
                    return (
                      <TouchableOpacity
                        key={mt}
                        style={[
                          styles.copyMealRow,
                          itemsForMeal.length === 0 && styles.copyMealRowEmpty,
                        ]}
                        disabled={itemsForMeal.length === 0}
                        onPress={() => void handleCopyYesterdayMeal(mt)}
                      >
                        <View>
                          <Text style={styles.copyMealLabel}>{MEAL_TYPE_LABELS[mt]}</Text>
                          <Text style={styles.copyMealMeta}>
                            {itemsForMeal.length > 0
                              ? `${itemsForMeal.length} alimenti · ${mealCals} kcal`
                              : 'Nessun alimento'}
                          </Text>
                        </View>
                        {itemsForMeal.length > 0 && (
                          <Text style={styles.copyMealAction}>Copia</Text>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      padding: 18,
      paddingBottom: 40,
    },
    topHeader: {
      marginBottom: 20,
      gap: 14,
    },
    titleBlock: {
      gap: 2,
    },
    title: {
      color: colors.text,
      fontSize: 24,
      fontWeight: '700',
      letterSpacing: -0.4,
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 13,
    },
    headerActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    btnQuickAdd: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.secondaryContainer,
      paddingHorizontal: 13,
      paddingVertical: 10,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    btnQuickAddText: {
      color: colors.secondary,
      fontWeight: '700',
      fontSize: 13,
    },
    btnIconCircle: {
      backgroundColor: colors.card,
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    btnScan: {
      marginLeft: 'auto',
      backgroundColor: colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 999,
    },
    btnScanText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 13,
    },
    summaryCard: {
      backgroundColor: colors.card,
      borderRadius: 22,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      marginBottom: 22,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: colors.isDark ? 0.25 : 0.85,
      shadowRadius: 10,
      elevation: 2,
    },
    calRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
      gap: 10,
    },
    calLabel: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
      marginBottom: 2,
    },
    calValue: {
      color: colors.text,
      fontSize: 25,
      fontWeight: '700',
      letterSpacing: -0.4,
      fontVariant: ['tabular-nums'],
    },
    calUnit: {
      fontSize: 14,
      color: colors.textDim,
      fontWeight: '500',
    },
    remainingPill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
    },
    remainingText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    calProgressBarBg: {
      height: 8,
      backgroundColor: colors.cardContainer,
      borderRadius: 999,
      overflow: 'hidden',
      marginBottom: 18,
    },
    calProgressBarFill: {
      height: '100%',
      backgroundColor: colors.primary,
      borderRadius: 999,
    },
    macroGrid: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 10,
    },
    macroBox: {
      flex: 1,
      backgroundColor: colors.surface,
      padding: 11,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    macroName: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
      marginBottom: 3,
    },
    macroVal: {
      fontSize: 15,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    macroTargetSmall: {
      fontSize: 11,
      color: colors.textDim,
      fontWeight: '500',
    },
    macroBarBg: {
      height: 5,
      backgroundColor: colors.cardContainer,
      borderRadius: 999,
      marginTop: 7,
      overflow: 'hidden',
    },
    macroBarFill: {
      height: '100%',
      borderRadius: 999,
    },
    recentSection: {
      marginBottom: 22,
    },
    recentScroll: {
      gap: 10,
      paddingVertical: 2,
    },
    recentCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 13,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      width: 156,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: colors.isDark ? 0.2 : 0.75,
      shadowRadius: 6,
      elevation: 1,
    },
    recentHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 3,
    },
    recentFoodName: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
      flex: 1,
      marginRight: 6,
    },
    quickAddBadge: {
      backgroundColor: colors.primary,
      width: 22,
      height: 22,
      borderRadius: 11,
      justifyContent: 'center',
      alignItems: 'center',
    },
    quickAddPlus: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 14,
      lineHeight: 16,
    },
    recentFoodBrand: {
      color: colors.textMuted,
      fontSize: 11,
      marginBottom: 6,
    },
    recentFoodCals: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    recentMacrosText: {
      color: colors.textDim,
      fontWeight: '500',
      fontSize: 11,
    },
    sectionHeader: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      marginBottom: 12,
    },
    emptyCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    emptyText: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
      textAlign: 'center',
    },
    foodCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 15,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: colors.isDark ? 0.2 : 0.7,
      shadowRadius: 6,
      elevation: 1,
    },
    foodMainInfo: {
      flex: 1,
      paddingRight: 10,
    },
    foodName: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    foodBrand: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    foodPortion: {
      color: colors.textDim,
      fontSize: 12,
      marginTop: 4,
      fontVariant: ['tabular-nums'],
    },
    foodMacros: {
      alignItems: 'flex-end',
    },
    foodCal: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    foodMacroBreakdown: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 4,
      fontVariant: ['tabular-nums'],
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 20, 18, 0.55)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
    },
    modalBox: {
      backgroundColor: colors.card,
      borderRadius: 24,
      padding: 22,
      width: '100%',
      borderWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: colors.isDark ? 0.35 : 0.9,
      shadowRadius: 16,
      elevation: 6,
    },
    modalTitle: {
      color: colors.primary,
      fontSize: 14,
      fontWeight: '700',
      marginBottom: 6,
    },
    reminderDesc: {
      color: colors.textMuted,
      fontSize: 13,
      marginBottom: 16,
      lineHeight: 19,
    },
    reminderOptionBtn: {
      backgroundColor: colors.surface,
      padding: 14,
      borderRadius: 16,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    reminderOptionTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    reminderOptionSub: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    scannedFoodTitle: {
      color: colors.text,
      fontSize: 19,
      fontWeight: '700',
    },
    scannedFoodBrand: {
      color: colors.textMuted,
      fontSize: 13,
      marginBottom: 14,
      marginTop: 2,
    },
    inputLabel: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
      marginBottom: 7,
      marginTop: 10,
    },
    gramsInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      marginBottom: 10,
      fontVariant: ['tabular-nums'],
    },
    mealTypeButtons: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 20,
    },
    mealTypeBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 13,
      paddingVertical: 9,
      borderRadius: 999,
    },
    mealTypeBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    mealTypeBtnText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    mealTypeBtnTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
    },
    modalActionBtn: {
      paddingHorizontal: 18,
      paddingVertical: 12,
      borderRadius: 14,
    },
    modalBtnCancel: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    modalBtnCancelText: {
      color: colors.textMuted,
      fontWeight: '600',
      fontSize: 13,
    },
    modalBtnConfirm: {
      backgroundColor: colors.primary,
    },
    modalBtnConfirmText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 13,
    },
    searchModalContainer: {
      flex: 1,
      backgroundColor: colors.background,
      padding: 18,
      paddingTop: Platform.OS === 'ios' ? 52 : 24,
    },
    searchModalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
    },
    searchModalTitle: {
      color: colors.text,
      fontSize: 20,
      fontWeight: '700',
    },
    searchCloseBtn: {
      backgroundColor: colors.card,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    searchCloseBtnText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    searchInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 11,
      marginBottom: 14,
    },
    searchTextInput: {
      flex: 1,
      color: colors.text,
      fontSize: 15,
    },
    searchErrorText: {
      color: colors.danger,
      fontSize: 13,
      marginBottom: 10,
    },
    searchResultsList: {
      flex: 1,
    },
    searchResultItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 15,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    searchResultName: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    searchResultBrand: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    sourceBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 6,
    },
    sourceBadgePill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 999,
    },
    sourceBadgeText: {
      color: colors.primary,
      fontSize: 10,
      fontWeight: '700',
    },
    barcodeSubText: {
      color: colors.textDim,
      fontSize: 11,
      fontVariant: ['tabular-nums'],
    },
    searchResultMacros: {
      alignItems: 'flex-end',
    },
    searchResultCal: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    searchResultMacroText: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    searchEmptyText: {
      color: colors.textDim,
      textAlign: 'center',
      marginTop: 32,
      fontSize: 14,
    },
    segmentWrap: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 4,
      marginBottom: 18,
      gap: 4,
    },
    segmentPill: {
      flex: 1,
      paddingVertical: 9,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segmentPillActive: {
      backgroundColor: colors.primary,
    },
    segmentPillText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    segmentPillTextActive: {
      color: colors.onPrimary,
      fontWeight: '700',
    },
    recipesSection: {
      gap: 12,
    },
    recipesTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      marginBottom: 6,
    },
    btnNewRecipe: {
      backgroundColor: colors.primary,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 999,
    },
    btnNewRecipeText: {
      color: colors.onPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    recipeCard: {
      backgroundColor: colors.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 16,
      gap: 12,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    recipeCardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    recipeNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    recipeTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    offlineBadge: {
      backgroundColor: colors.secondaryContainer,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 999,
    },
    offlineBadgeText: {
      color: colors.secondary,
      fontSize: 10,
      fontWeight: '700',
    },
    recipeMeta: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 4,
      fontVariant: ['tabular-nums'],
    },
    recipeKcalBox: {
      alignItems: 'flex-end',
    },
    recipeKcalValue: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    recipeKcalLabel: {
      color: colors.textDim,
      fontSize: 11,
    },
    recipeMacroRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    recipeMacroChip: {
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    recipePer100Hint: {
      color: colors.textDim,
      fontSize: 11,
      marginLeft: 'auto',
      fontVariant: ['tabular-nums'],
    },
    recipeActionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    btnLogRecipe: {
      flex: 1.5,
      backgroundColor: colors.primary,
      paddingVertical: 10,
      borderRadius: 12,
      alignItems: 'center',
    },
    btnLogRecipeText: {
      color: colors.onPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
    btnEditRecipe: {
      flex: 0.9,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingVertical: 10,
      borderRadius: 12,
      alignItems: 'center',
    },
    btnEditRecipeText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
    },
    btnDeleteRecipe: {
      flex: 0.8,
      backgroundColor: colors.dangerSoft,
      borderWidth: 1,
      borderColor: colors.danger,
      paddingVertical: 10,
      borderRadius: 12,
      alignItems: 'center',
    },
    btnDeleteRecipeText: {
      color: colors.danger,
      fontSize: 12,
      fontWeight: '600',
    },
    quickServingChipsRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 10,
    },
    quickServingChip: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingVertical: 8,
      alignItems: 'center',
    },
    quickServingChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    quickServingChipText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    quickServingChipTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    btnAiEntry: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    btnAiEntryText: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '700',
    },
    dayTypeHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 12,
    },
    dayTypeBadgesWrap: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
    },
    dayTypeBadge: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      borderWidth: 1,
    },
    dayTypeBadgeWorkout: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    dayTypeBadgeRest: {
      backgroundColor: colors.secondaryContainer,
      borderColor: colors.cardBorder,
    },
    dayTypeBadgeText: {
      fontSize: 11,
      fontWeight: '700',
    },
    adaptiveActivePill: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 999,
    },
    adaptiveActivePillText: {
      fontSize: 10,
      fontWeight: '700',
      color: colors.textMuted,
    },
    dayTypeConfigBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    dayTypeConfigText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.text,
    },
    modulationSummaryText: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 4,
      fontVariant: ['tabular-nums'],
    },
    quickToastBanner: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
      borderWidth: 1,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 8,
      marginBottom: 14,
      alignItems: 'center',
    },
    quickToastText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    adaptiveCard: {
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 16,
      marginBottom: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 10,
    },
    adaptiveHeaderRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 10,
    },
    adaptiveTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
    },
    adaptiveSubtitle: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
    },
    adaptiveStatusPill: {
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
    },
    adaptiveStatusReady: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    adaptiveStatusNeutral: {
      backgroundColor: colors.surface,
      borderColor: colors.cardBorder,
    },
    adaptiveStatusText: {
      fontSize: 11,
      fontWeight: '700',
    },
    adaptiveMetricsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    adaptiveMetricBox: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 12,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    adaptiveMetricLabel: {
      fontSize: 10,
      fontWeight: '600',
      color: colors.textMuted,
    },
    adaptiveMetricVal: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    adaptiveNoticeText: {
      fontSize: 12,
      lineHeight: 17,
      color: colors.textMuted,
    },
    adaptiveWarningText: {
      fontSize: 12,
      lineHeight: 17,
      color: colors.secondary,
      backgroundColor: colors.secondaryContainer,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    adaptiveProposalBox: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.primary,
      gap: 10,
    },
    adaptiveProposalText: {
      fontSize: 13,
      lineHeight: 18,
      color: colors.text,
    },
    adaptiveActionsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    adaptiveAcceptBtn: {
      flex: 1,
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingVertical: 9,
      alignItems: 'center',
    },
    adaptiveAcceptText: {
      color: colors.onPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    adaptiveDismissBtn: {
      flex: 1,
      backgroundColor: colors.card,
      borderRadius: 10,
      paddingVertical: 9,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    adaptiveDismissText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    btnDisabled: {
      opacity: 0.6,
    },
    adaptiveAdvancedBox: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 4,
    },
    adaptiveAdvancedLine: {
      fontSize: 11,
      lineHeight: 16,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    adaptiveSimpleHint: {
      fontSize: 11,
      color: colors.textDim,
    },
    sectionTitleRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 8,
    },
    quickTapHint: {
      fontSize: 11,
      color: colors.textDim,
    },
    quickMealSelectorRow: {
      flexDirection: 'row',
      gap: 6,
      marginBottom: 10,
    },
    quickMealChip: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingVertical: 6,
      alignItems: 'center',
    },
    quickMealChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    quickMealChipText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
    },
    quickMealChipTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    recentFooterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
      marginTop: 4,
    },
    todayMealsHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    btnCopyYesterday: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: 999,
      paddingHorizontal: 11,
      paddingVertical: 6,
    },
    btnCopyYesterdayText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.primary,
    },
    foodRightCluster: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    searchQuickSection: {
      marginBottom: 10,
    },
    searchQuickTitle: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,
      marginBottom: 6,
    },
    searchQuickRow: {
      gap: 8,
    },
    searchQuickChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 6,
      maxWidth: 190,
    },
    searchQuickChipText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.text,
    },
    searchStarBtn: {
      paddingLeft: 10,
      justifyContent: 'center',
      alignItems: 'center',
    },
    copyModalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    copyModalClose: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textMuted,
    },
    copyEmptyText: {
      fontSize: 13,
      lineHeight: 19,
      color: colors.textMuted,
      paddingVertical: 8,
    },
    copyFullDayBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 12,
      marginBottom: 12,
    },
    copyFullDayBtnText: {
      color: colors.onPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    copyMealsList: {
      gap: 8,
      marginTop: 4,
    },
    copyMealRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    copyMealRowEmpty: {
      opacity: 0.45,
    },
    copyMealLabel: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    copyMealMeta: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 1,
    },
    copyMealAction: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.primary,
    },
    creaBadgePill: {
      backgroundColor: colors.secondaryContainer,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    creaBadgeText: {
      color: colors.secondary,
    },
    hydrationCard: {
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 16,
      marginBottom: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 12,
    },
    hydrationHeaderRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12,
    },
    hydrationTitleGroup: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    hydrationIconCircle: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.secondaryContainer,
      alignItems: 'center',
      justifyContent: 'center',
    },
    hydrationTitleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexWrap: 'wrap',
    },
    hydrationTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
    },
    hydrationSourcePill: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    hydrationSourcePillText: {
      fontSize: 10,
      fontWeight: '600',
      color: colors.textMuted,
    },
    hydrationSubtitle: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 2,
    },
    hydrationAmountRight: {
      alignItems: 'flex-end',
    },
    hydrationTotalValue: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    hydrationTargetSuffix: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
    },
    hydrationPercentText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.secondary,
      marginTop: 1,
      fontVariant: ['tabular-nums'],
    },
    hydrationProgressTrack: {
      height: 8,
      borderRadius: 999,
      backgroundColor: colors.surface,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    hydrationProgressFill: {
      height: '100%',
      borderRadius: 999,
    },
    hydrationActionsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      alignItems: 'center',
    },
    hydrationQuickBtn: {
      backgroundColor: colors.secondaryContainer,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    hydrationQuickBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.secondary,
      fontVariant: ['tabular-nums'],
    },
    hydrationUndoBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 11,
      paddingVertical: 7,
      marginLeft: 'auto',
    },
    hydrationUndoBtnText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    hydrationBtnDisabled: {
      opacity: 0.55,
    },
    microCard: {
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 16,
      marginTop: 14,
      marginBottom: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 12,
    },
    microHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    microTitleGroup: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    microIconCircle: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    microTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
    },
    microSubtitle: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
    },
    microCompletenessPill: {
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
    },
    microCompletenessPartial: {
      backgroundColor: colors.secondaryContainer,
      borderColor: colors.cardBorder,
    },
    microCompletenessFull: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    microCompletenessPillText: {
      fontSize: 10,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    microPartialBanner: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    microPartialBannerText: {
      fontSize: 11,
      lineHeight: 16,
      color: colors.textMuted,
    },
    microEmptyHint: {
      fontSize: 12,
      color: colors.textMuted,
      lineHeight: 17,
    },
    microTabsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    microTabBtn: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingVertical: 7,
      alignItems: 'center',
    },
    microTabBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    microTabText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
    },
    microTabTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    microSectionBlock: {
      gap: 6,
    },
    microSectionTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    microRowsList: {
      gap: 8,
    },
    microRowCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 10,
      paddingVertical: 8,
      gap: 6,
    },
    microRowWarningCard: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    microRowTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    microRowLabelWrap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    microRowLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.text,
      flexShrink: 1,
    },
    microWarningBadge: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: 999,
      paddingHorizontal: 6,
      paddingVertical: 1,
    },
    microWarningBadgeText: {
      fontSize: 9,
      fontWeight: '700',
      color: colors.danger,
    },
    microUpperLimitTag: {
      fontSize: 10,
      fontWeight: '600',
      color: colors.textDim,
    },
    microRowValue: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    microRowPercent: {
      fontWeight: '600',
      color: colors.textMuted,
    },
    microBarTrack: {
      height: 5,
      borderRadius: 999,
      backgroundColor: colors.card,
      overflow: 'hidden',
    },
    microBarFill: {
      height: '100%',
      borderRadius: 999,
    },
    microFooter: {
      borderTopWidth: 1,
      borderTopColor: colors.cardBorder,
      paddingTop: 10,
      gap: 4,
    },
    microAttributionText: {
      fontSize: 10,
      lineHeight: 14,
      color: colors.textDim,
    },
    microAttributionLink: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.primary,
    },
  });


