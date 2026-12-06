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
  Platform,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Circle, Path } from 'react-native-svg';
import { BarcodeScannerModal, ScannedFoodResult } from '../../src/components/BarcodeScannerModal';
import { QuickAddModal } from '../../src/components/nutrition/QuickAddModal';
import { RecipeEditorModal } from '../../src/components/nutrition/RecipeEditorModal';
import { generateClientSideId, useOfflineSyncStore } from '../../src/services/offlineSyncQueue';
import { apiClient } from '../../src/services/api';
import { isDatabaseInitialized } from '../../src/db/client';
import { listFoods, searchFoods } from '../../src/db/repositories/foodRepository';
import {
  listMealSlots,
  upsertMealSlotsFromServer,
} from '../../src/db/repositories/mealSlotRepository';
import {
  createNutritionLog,
  getDailyNutritionSummary,
  markNutritionLogSynced,
  softDeleteNutritionLog,
  upsertNutritionLogFromServer,
} from '../../src/db/repositories/nutritionLogRepository';
import {
  listRecipes,
  logRecipeServings,
  softDeleteRecipe,
  upsertRecipeFromServer,
} from '../../src/db/repositories/recipeRepository';
import { useAuthStore } from '../../src/stores/authStore';
import { hapticFeedback } from '../../src/utils/haptics';
import { scheduleMealReminder } from '../../src/services/notificationService';
import { searchFoodsDirect, syncOffFoodDeltaToBackend } from '../../src/services/openFoodFactsDirect';
import { ThemeColors, useThemeColors } from '../../src/stores/themeStore';
import { useExperienceModeStore } from '../../src/stores/experienceModeStore';
import { CameraIcon, FlameIcon } from '../../src/components/ZenIcons';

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
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const appMode = useAuthStore((state) => state.appMode);
  const isStandalone = appMode === 'STANDALONE';

  const [activeSegment, setActiveSegment] = useState<'DIARY' | 'RECIPES'>('DIARY');

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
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
  const [loggedItems, setLoggedItems] = useState<LoggedFoodItem[]>([]);
  const [mealSlots, setMealSlots] = useState<MealSlotOption[]>([]);
  const [nutritionTargets, setNutritionTargets] = useState<DynamicNutritionTargets>(FALLBACK_TARGETS);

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
      });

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
      // 0. Catalogo locale SQLite FTS5 istantaneo (include alimenti seed e scansionati)
      const localItems = isDatabaseInitialized() ? searchFoods(trimmed, 20) : [];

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

    if (isDatabaseInitialized()) {
      try {
        createNutritionLog({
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
                <Text style={styles.subtitle}>Pasti quotidiani, ricerca e scansione barcode</Text>
              </View>

              <View style={styles.headerActions}>
                <TouchableOpacity
                  style={styles.btnQuickAdd}
                  onPress={() => {
                    hapticFeedback.light();
                    setIsQuickAddOpen(true);
                  }}
                  activeOpacity={0.8}
                >
                  <FlameIcon size={15} color={colors.secondary} />
                  <Text style={styles.btnQuickAddText}>Rapido</Text>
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

            {/* Totali Giornalieri Card & Target TDEE */}
            <View style={styles.summaryCard}>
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
            </View>

            {/* Sezione Alimenti Recenti / Preferiti Rapidi */}
            {recentFoods.length > 0 && (
              <View style={styles.recentSection}>
                <Text style={styles.sectionHeader}>Recenti e preferiti</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.recentScroll}
                >
                  {recentFoods.map((f, idx) => (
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
                        {f.calories} kcal <Text style={styles.recentMacrosText}>· P {f.proteins}g</Text>
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Lista Alimenti Odierni */}
            <Text style={styles.sectionHeader}>Pasti di oggi</Text>
            {loggedItems.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>
                  Nessun alimento registrato oggi. Usa Aggiunta rapida, Cerca o Scansiona per iniziare.
                </Text>
              </View>
            ) : (
              loggedItems.map((item) => (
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
                  <View style={styles.foodMacros}>
                    <Text style={styles.foodCal}>{item.calories} kcal</Text>
                    <Text style={styles.foodMacroBreakdown}>
                      P {item.proteins}g · C {item.carbs}g · G {item.fats}g
                    </Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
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

          <ScrollView style={styles.searchResultsList}>
            {searchResults.map((item, idx) => (
              <TouchableOpacity
                key={`${item.name}-${idx}`}
                style={styles.searchResultItem}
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
                    <View style={styles.sourceBadgePill}>
                      <Text style={styles.sourceBadgeText}>
                        {item.source || 'Catalogo'}
                      </Text>
                    </View>
                    {item.barcode ? (
                      <Text style={styles.barcodeSubText}>EAN {item.barcode}</Text>
                    ) : null}
                  </View>
                </View>
                <View style={styles.searchResultMacros}>
                  <Text style={styles.searchResultCal}>
                    {Math.round(item.kcalPer100g ?? item.calories100g ?? item.calories ?? 0)} kcal
                  </Text>
                  <Text style={styles.searchResultMacroText}>
                    P {Math.round(item.proteinPer100g ?? item.protein100g ?? item.proteins ?? 0)}g · C {Math.round(item.carbsPer100g ?? item.carbs100g ?? item.carbs ?? 0)}g
                  </Text>
                </View>
              </TouchableOpacity>
            ))}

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
  });


