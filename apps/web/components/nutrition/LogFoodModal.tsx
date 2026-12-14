'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Search,
  Plus,
  Loader2,
  Edit2,
  BookOpen,
  Apple,
  Star,
  Clock,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  MICRONUTRIENT_DEFINITIONS,
  normalizeMicronutrients,
} from '@harukaizen/shared';
import { apiClient, getApiErrorMessage, isCanceledError } from '../../lib/api';
import type {
  FavoriteFoodEntry,
  FoodSearchItem,
  MicronutrientMap,
  RecentFoodEntry,
  RecipeItem,
} from '../../lib/nutrition-types';
import { useExperienceMode } from '../../lib/experience-mode-context';

interface LogFoodModalProps {
  isOpen: boolean;
  onClose: () => void;
  mealSlots: Array<{ id: string; name: string }>;
  defaultMealSlotId?: string;
  targetDate?: string;
  onSuccess: () => void;
  onOpenAiCapture?: () => void;
}

type FastLogSectionFilter = 'ALL' | 'FAVORITES' | 'RECENTS';

function resolveLoggedAt(targetDate?: string): string {
  const today = new Date().toISOString().split('T')[0];
  if (!targetDate || targetDate === today) {
    return new Date().toISOString();
  }
  return `${targetDate}T12:00:00.000Z`;
}

function getFoodCalories100g(food: FoodSearchItem): number {
  return Math.round(food.calories100g ?? food.kcalPer100g ?? 0);
}

function getFoodMicronutrientPreview(micronutrients?: MicronutrientMap | null): {
  count: number;
  chips: Array<{ key: string; label: string; valueText: string }>;
} {
  const clean = normalizeMicronutrients(micronutrients);
  const count = Object.keys(clean).length;
  if (count === 0) {
    return { count: 0, chips: [] };
  }

  const entries: Array<{ key: string; label: string; valueText: string; ratio: number }> = [];
  for (const def of MICRONUTRIENT_DEFINITIONS) {
    const val = clean[def.key];
    if (val !== undefined && val > 0) {
      entries.push({
        key: def.key,
        label: def.labelIt.replace(/\s*\([^)]*\)/g, ''),
        valueText: `${val} ${def.unit}`,
        ratio: def.rdiMale > 0 ? val / def.rdiMale : 0,
      });
    }
  }
  entries.sort((a, b) => b.ratio - a.ratio);

  return {
    count,
    chips: entries.slice(0, 5).map(({ key, label, valueText }) => ({
      key,
      label,
      valueText,
    })),
  };
}

function LogFoodDialog({
  onClose,
  mealSlots,
  defaultMealSlotId,
  targetDate,
  onSuccess,
  onOpenAiCapture,
}: Omit<LogFoodModalProps, 'isOpen'>) {
  const { isAdvanced } = useExperienceMode();
  const [activeTab, setActiveTab] = useState<'FOOD' | 'RECIPES'>('FOOD');
  const [fastLogFilter, setFastLogFilter] = useState<FastLogSectionFilter>('ALL');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FoodSearchItem[]>([]);
  const [favorites, setFavorites] = useState<FavoriteFoodEntry[]>([]);
  const [recents, setRecents] = useState<RecentFoodEntry[]>([]);
  const [isLoadingFastLog, setIsLoadingFastLog] = useState(true);
  const [userRecipes, setUserRecipes] = useState<RecipeItem[]>([]);
  const [selectedFood, setSelectedFood] = useState<FoodSearchItem | null>(null);
  const [selectedRecipe, setSelectedRecipe] = useState<RecipeItem | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [manualSlotId, setManualSlotId] = useState<string | null>(null);
  const [togglingFavId, setTogglingFavId] = useState<string | null>(null);
  const [quickLoggingKey, setQuickLoggingKey] = useState<string | null>(null);

  // Form stati per alimento singolo
  const [quantityG, setQuantityG] = useState<number>(100);

  // Form stati per ricetta
  const [recipeMode, setRecipeMode] = useState<'SINGLE_ITEM' | 'EXPLODED'>('SINGLE_ITEM');
  const [portionType, setPortionType] = useState<'SERVING' | 'FRACTION' | 'GRAMS'>('SERVING');
  const [portionValue, setPortionValue] = useState<number>(1);

  // CoW edit mode
  const [isEditingCow, setIsEditingCow] = useState(false);
  const [editCalories, setEditCalories] = useState<number>(0);
  const [editProtein, setEditProtein] = useState<number>(0);
  const [editCarbs, setEditCarbs] = useState<number>(0);
  const [editFat, setEditFat] = useState<number>(0);
  const [editFiber, setEditFiber] = useState<number | ''>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);
  const isMountedRef = useRef(true);

  const selectedSlotId =
    manualSlotId && mealSlots.some((s) => s.id === manualSlotId)
      ? manualSlotId
      : defaultMealSlotId && mealSlots.some((s) => s.id === defaultMealSlotId)
      ? defaultMealSlotId
      : mealSlots[0]?.id ?? '';

  const favoriteFoodIds = useMemo(() => {
    const ids = new Set<string>();
    for (const fav of favorites) {
      if (fav.foodItemId) ids.add(fav.foodItemId);
      if (fav.foodItem?.id) ids.add(fav.foodItem.id);
    }
    return ids;
  }, [favorites]);

  useEffect(() => {
    isMountedRef.current = true;
    const controller = new AbortController();

    Promise.allSettled([
      apiClient.get('/nutrition/fast-log/favorites', { signal: controller.signal }),
      apiClient.get('/nutrition/fast-log/recents?limit=15', { signal: controller.signal }),
    ])
      .then(([favOutcome, recOutcome]) => {
        if (!isMountedRef.current || controller.signal.aborted) return;

        if (favOutcome.status === 'fulfilled') {
          const payload = favOutcome.value.data?.data ?? favOutcome.value.data ?? [];
          if (Array.isArray(payload)) {
            setFavorites(payload as FavoriteFoodEntry[]);
          }
        }
        if (recOutcome.status === 'fulfilled') {
          const payload = recOutcome.value.data?.data ?? recOutcome.value.data ?? [];
          if (Array.isArray(payload)) {
            setRecents(payload as RecentFoodEntry[]);
          }
        }
      })
      .finally(() => {
        if (isMountedRef.current && !controller.signal.aborted) {
          setIsLoadingFastLog(false);
        }
      });

    return () => {
      isMountedRef.current = false;
      controller.abort();
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current);
        searchTimerRef.current = null;
      }
      if (searchAbortRef.current) {
        searchAbortRef.current.abort();
        searchAbortRef.current = null;
      }
    };
  }, []);

  // Carica le ricette dell'utente quando si apre la tab Ricette
  useEffect(() => {
    if (activeTab !== 'RECIPES') return;
    const controller = new AbortController();
    apiClient
      .get('/nutrition/recipes', { signal: controller.signal })
      .then((res) => {
        if (!isMountedRef.current || controller.signal.aborted) return;
        const payload = res.data?.data ?? res.data ?? [];
        setUserRecipes(Array.isArray(payload) ? (payload as RecipeItem[]) : []);
      })
      .catch(() => {});
    return () => {
      controller.abort();
    };
  }, [activeTab]);

  const cancelPendingSearch = () => {
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
    searchSeqRef.current += 1;
  };

  // Debounced search per alimenti (350ms)
  const handleQueryChange = (nextQuery: string) => {
    setQuery(nextQuery);
    cancelPendingSearch();
    const seq = searchSeqRef.current;
    const trimmed = nextQuery.trim();

    if (!trimmed || trimmed.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    searchTimerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      searchAbortRef.current = controller;
      try {
        const res = await apiClient.get(`/food/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!isMountedRef.current || controller.signal.aborted || seq !== searchSeqRef.current) {
          return;
        }
        const payload = res.data?.data ?? res.data ?? [];
        setSearchResults(Array.isArray(payload) ? (payload as FoodSearchItem[]) : []);
      } catch (err: unknown) {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          seq !== searchSeqRef.current ||
          isCanceledError(err)
        ) {
          return;
        }
      } finally {
        if (isMountedRef.current && seq === searchSeqRef.current) {
          if (searchAbortRef.current === controller) {
            searchAbortRef.current = null;
          }
          setIsSearching(false);
        }
      }
    }, 350);
  };

  const handleSelectFood = (item: FoodSearchItem, initialQuantityG: number = 100) => {
    setSelectedFood(item);
    setSelectedRecipe(null);
    setQuantityG(initialQuantityG > 0 ? initialQuantityG : 100);
    setIsEditingCow(false);
    setEditCalories(item.calories100g ?? item.kcalPer100g ?? 0);
    setEditProtein(item.protein100g ?? item.proteinPer100g ?? 0);
    setEditCarbs(item.carbs100g ?? item.carbsPer100g ?? 0);
    setEditFat(item.fat100g ?? item.fatPer100g ?? 0);
    setEditFiber(item.fiber100g ?? item.fiberPer100g ?? '');
  };

  const handleSelectRecipe = (recipe: RecipeItem) => {
    setSelectedRecipe(recipe);
    setSelectedFood(null);
    setIsEditingCow(false);
  };

  const handleToggleFavorite = async (
    food: FoodSearchItem,
    defaultQty?: number,
    defaultMealType?: string | null,
  ) => {
    if (!food.id) return;
    const foodId = food.id;
    const currentlyFavorite = favoriteFoodIds.has(foodId) || Boolean(food.isFavorite);
    setTogglingFavId(foodId);
    setError(null);

    try {
      if (currentlyFavorite) {
        await apiClient.delete(`/nutrition/fast-log/favorites/${foodId}`);
        if (!isMountedRef.current) return;
        setFavorites((prev) => prev.filter((f) => f.foodItemId !== foodId && f.foodItem?.id !== foodId));
        setRecents((prev) =>
          prev.map((r) => (r.foodItemId === foodId ? { ...r, isFavorite: false } : r)),
        );
        setSearchResults((prev) =>
          prev.map((s) => (s.id === foodId ? { ...s, isFavorite: false } : s)),
        );
      } else {
        const res = await apiClient.post('/nutrition/fast-log/favorites', {
          foodItemId: foodId,
          defaultQuantityG: defaultQty && defaultQty > 0 ? defaultQty : 100,
          defaultMealType: defaultMealType || undefined,
        });
        if (!isMountedRef.current) return;
        const created = (res.data?.data ?? res.data) as FavoriteFoodEntry | undefined;
        setFavorites((prev) => {
          const filtered = prev.filter((f) => f.foodItemId !== foodId);
          if (created && created.id && created.foodItem) {
            return [created, ...filtered];
          }
          const synthetic: FavoriteFoodEntry = {
            id: `fav-${foodId}`,
            foodItemId: foodId,
            defaultQuantityG: defaultQty && defaultQty > 0 ? defaultQty : 100,
            defaultMealType: defaultMealType ?? null,
            pinnedOrder: 0,
            foodItem: { ...food, isFavorite: true },
          };
          return [synthetic, ...filtered];
        });
        setRecents((prev) =>
          prev.map((r) => (r.foodItemId === foodId ? { ...r, isFavorite: true } : r)),
        );
        setSearchResults((prev) =>
          prev.map((s) => (s.id === foodId ? { ...s, isFavorite: true } : s)),
        );
      }
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setError(getApiErrorMessage(err, 'Errore aggiornamento preferiti.'));
      }
    } finally {
      if (isMountedRef.current) {
        setTogglingFavId(null);
      }
    }
  };

  const handleQuickLogFood = async (food: FoodSearchItem, qty: number, key: string) => {
    if (!food.id) {
      handleSelectFood(food, qty);
      return;
    }
    setQuickLoggingKey(key);
    setError(null);
    try {
      await apiClient.post('/nutrition/logs', {
        entryType: 'FOOD_ITEM',
        foodItemId: food.id,
        mealSlotId: selectedSlotId || undefined,
        quantityG: qty > 0 ? qty : 100,
        loggedAt: resolveLoggedAt(targetDate),
      });
      if (!isMountedRef.current) return;
      onSuccess();
      onClose();
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setError(getApiErrorMessage(err, 'Errore durante la registrazione rapida.'));
      }
    } finally {
      if (isMountedRef.current) {
        setQuickLoggingKey(null);
      }
    }
  };

  const handleQuickLogRecent = async (recent: RecentFoodEntry, key: string) => {
    setQuickLoggingKey(key);
    setError(null);
    try {
      const loggedAt = resolveLoggedAt(targetDate);
      if (recent.entryType === 'FOOD_ITEM' && recent.foodItemId) {
        await apiClient.post('/nutrition/logs', {
          entryType: 'FOOD_ITEM',
          foodItemId: recent.foodItemId,
          mealSlotId: selectedSlotId || undefined,
          quantityG: recent.lastQuantityG > 0 ? recent.lastQuantityG : 100,
          loggedAt,
        });
      } else if (recent.entryType === 'RECIPE' && recent.recipeId) {
        await apiClient.post('/nutrition/logs', {
          entryType: 'RECIPE',
          recipeId: recent.recipeId,
          recipeNameSnapshot: recent.name,
          mealSlotId: selectedSlotId || undefined,
          quantityG: recent.lastQuantityG > 0 ? recent.lastQuantityG : 100,
          caloriesConsumed: recent.lastCaloriesConsumed,
          proteinConsumed: recent.lastProteinConsumed ?? 0,
          carbsConsumed: recent.lastCarbsConsumed ?? 0,
          fatConsumed: recent.lastFatConsumed ?? 0,
          loggedAt,
        });
      } else {
        await apiClient.post('/nutrition/logs', {
          entryType: 'QUICK_ADD',
          customFoodName: recent.name || 'Registrazione Rapida',
          mealSlotId: selectedSlotId || undefined,
          quantityG: recent.lastQuantityG > 0 ? recent.lastQuantityG : 1,
          caloriesConsumed: recent.lastCaloriesConsumed,
          proteinConsumed: recent.lastProteinConsumed ?? 0,
          carbsConsumed: recent.lastCarbsConsumed ?? 0,
          fatConsumed: recent.lastFatConsumed ?? 0,
          loggedAt,
        });
      }

      if (!isMountedRef.current) return;
      onSuccess();
      onClose();
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setError(getApiErrorMessage(err, 'Errore durante la registrazione rapida.'));
      }
    } finally {
      if (isMountedRef.current) {
        setQuickLoggingKey(null);
      }
    }
  };

  const handleApplyCow = async () => {
    if (!selectedFood?.id) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.put(`/food/${selectedFood.id}/cow`, {
        calories100g: Number(editCalories),
        protein100g: Number(editProtein),
        carbs100g: Number(editCarbs),
        fat100g: Number(editFat),
        fiber100g: editFiber !== '' ? Number(editFiber) : null,
      });
      const updated = (
        res.data?.data?.data ??
        res.data?.data?.winner ??
        res.data?.data ??
        res.data
      ) as FoodSearchItem;
      setSelectedFood(updated);
      setIsEditingCow(false);
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore salvataggio modifica alimento.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLog = async () => {
    if (activeTab === 'FOOD' && !selectedFood) return;
    if (activeTab === 'RECIPES' && !selectedRecipe) return;
    setIsSubmitting(true);
    setError(null);

    try {
      const loggedAt = resolveLoggedAt(targetDate);
      if (activeTab === 'FOOD' && selectedFood) {
        await apiClient.post('/nutrition/logs', {
          entryType: 'FOOD_ITEM',
          foodItemId: selectedFood.id,
          mealSlotId: selectedSlotId || undefined,
          quantityG: Number(quantityG),
          loggedAt,
        });
      } else if (selectedRecipe) {
        await apiClient.post('/nutrition/recipes/log', {
          recipeId: selectedRecipe.id,
          mealSlotId: selectedSlotId || undefined,
          portionType,
          portionValue: Number(portionValue),
          mode: isAdvanced ? recipeMode : 'SINGLE_ITEM',
          loggedAt,
        });
      }

      onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore durante la registrazione nel diario.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasSelectedItem =
    (activeTab === 'FOOD' && selectedFood !== null) ||
    (activeTab === 'RECIPES' && selectedRecipe !== null);

  const isQueryActive = query.trim().length >= 2;
  const showFavoritesSection = fastLogFilter === 'ALL' || fastLogFilter === 'FAVORITES';
  const showRecentsSection = fastLogFilter === 'ALL' || fastLogFilter === 'RECENTS';
  const selectedMicroPreview =
    isAdvanced && selectedFood
      ? getFoodMicronutrientPreview(selectedFood.micronutrients)
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-xl max-h-[90vh] bg-surface-container border border-outline-variant rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col gap-4 text-on-surface overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header con tabs + AI shortcut */}
        <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setActiveTab('FOOD');
                setSelectedFood(null);
                setSelectedRecipe(null);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'FOOD'
                  ? 'bg-primary/15 text-primary border border-primary/30'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <Apple size={15} />
              <span className="tabular-nums">Alimenti ({searchResults.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                cancelPendingSearch();
                setIsSearching(false);
                setActiveTab('RECIPES');
                setSelectedFood(null);
                setSelectedRecipe(null);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'RECIPES'
                  ? 'bg-primary/15 text-primary border border-primary/30'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <BookOpen size={15} />
              <span className="tabular-nums">Ricette ({userRecipes.length})</span>
            </button>
            {onOpenAiCapture && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAiCapture();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-tertiary-container hover:bg-tertiary/20 text-on-tertiary-container border border-tertiary/30 transition-colors cursor-pointer"
              >
                <Sparkles size={14} />
                <span>AI Testo / Foto</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="p-1.5 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs">
            {error}
          </div>
        )}

        {/* Ricerca per alimenti + Selettore slot rapido */}
        {activeTab === 'FOOD' && (
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3.5 top-3 text-outline" />
              <input
                type="text"
                placeholder="Cerca un alimento per nome o marca..."
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant rounded-xl pl-10 pr-10 py-2.5 text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              {isSearching && (
                <Loader2 size={16} className="absolute right-3.5 top-3 animate-spin text-primary" />
              )}
            </div>
            {mealSlots.length > 0 && !selectedFood && (
              <select
                value={selectedSlotId}
                onChange={(e) => setManualSlotId(e.target.value)}
                aria-label="Seleziona pasto di destinazione"
                className="bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-xs text-on-surface focus:outline-none focus:border-primary sm:w-40 shrink-0"
              >
                {mealSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* Fast-Logging Preferiti & Recenti (quando query è vuota / < 2 char) */}
        {activeTab === 'FOOD' && !selectedFood && !isQueryActive && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFastLogFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    fastLogFilter === 'ALL'
                      ? 'bg-primary/15 text-primary border border-primary/30'
                      : 'bg-surface-container-low text-on-surface-variant border border-outline-variant hover:text-on-surface'
                  }`}
                >
                  Tutti
                </button>
                <button
                  type="button"
                  onClick={() => setFastLogFilter('FAVORITES')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer tabular-nums ${
                    fastLogFilter === 'FAVORITES'
                      ? 'bg-primary/15 text-primary border border-primary/30'
                      : 'bg-surface-container-low text-on-surface-variant border border-outline-variant hover:text-on-surface'
                  }`}
                >
                  <Star size={12} />
                  <span>Preferiti ({favorites.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFastLogFilter('RECENTS')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer tabular-nums ${
                    fastLogFilter === 'RECENTS'
                      ? 'bg-primary/15 text-primary border border-primary/30'
                      : 'bg-surface-container-low text-on-surface-variant border border-outline-variant hover:text-on-surface'
                  }`}
                >
                  <Clock size={12} />
                  <span>Recenti ({recents.length})</span>
                </button>
              </div>
              <span className="text-[11px] text-on-surface-variant">
                Digita almeno 2 caratteri per cercare
              </span>
            </div>

            {isLoadingFastLog ? (
              <div className="border border-outline-variant bg-surface-container-low rounded-xl p-5 flex items-center justify-center gap-2 text-xs text-on-surface-variant">
                <Loader2 size={14} className="animate-spin text-primary" />
                <span>Caricamento preferiti e recenti...</span>
              </div>
            ) : (
              <div className="space-y-3 max-h-64 overflow-y-auto pr-0.5">
                {showFavoritesSection && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider px-1">
                      <Star size={12} className="text-tertiary" />
                      <span>Preferiti</span>
                    </div>
                    {favorites.length > 0 ? (
                      <div className="border border-outline-variant bg-surface-container-low rounded-xl divide-y divide-outline-variant/60">
                        {favorites.map((fav) => {
                          const food = fav.foodItem;
                          const quickQty =
                            fav.defaultQuantityG && fav.defaultQuantityG > 0
                              ? Math.round(fav.defaultQuantityG)
                              : 100;
                          const logKey = `fav-${fav.id}`;
                          const isBusy = quickLoggingKey === logKey;
                          const isFavBusy = togglingFavId === fav.foodItemId;
                          const microPreview = isAdvanced
                            ? getFoodMicronutrientPreview(food.micronutrients)
                            : null;
                          return (
                            <div
                              key={fav.id}
                              onClick={() => handleSelectFood(food, quickQty)}
                              className="p-2.5 text-xs flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-high/50 transition-colors"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-medium text-on-surface truncate">
                                    {food.name}
                                  </span>
                                  {food.source === 'CREA_INRAN' && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-primary/10 text-primary border border-primary/25 font-semibold shrink-0">
                                      CREA Italia
                                    </span>
                                  )}
                                  {isAdvanced && microPreview && microPreview.count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-surface-container text-on-surface-variant border border-outline-variant font-medium tabular-nums shrink-0">
                                      {microPreview.count} micro
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-on-surface-variant truncate tabular-nums">
                                  {getFoodCalories100g(food)} kcal/100g
                                  {food.brand ? ` • ${food.brand}` : ''}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleQuickLogFood(food, quickQty, logKey);
                                  }}
                                  disabled={quickLoggingKey !== null}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/15 hover:bg-primary hover:text-on-primary text-primary border border-primary/25 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer disabled:opacity-50"
                                  title={`Registra subito ${quickQty}g`}
                                >
                                  {isBusy ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    <Zap size={11} />
                                  )}
                                  <span>+ {quickQty}g</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleToggleFavorite(
                                      { ...food, id: food.id ?? fav.foodItemId },
                                      quickQty,
                                      fav.defaultMealType,
                                    );
                                  }}
                                  disabled={isFavBusy}
                                  aria-label={`Rimuovi ${food.name} dai preferiti`}
                                  title="Rimuovi dai preferiti"
                                  className="p-1.5 rounded-lg text-tertiary hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Star size={14} className="fill-current" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="border border-outline-variant/80 bg-surface-container-low rounded-xl p-3 text-center text-[11px] text-on-surface-variant">
                        Nessun alimento preferito salvato. Tocca la stella su un alimento per aggiungerlo.
                      </div>
                    )}
                  </div>
                )}

                {showRecentsSection && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider px-1">
                      <Clock size={12} className="text-primary" />
                      <span>Recenti</span>
                    </div>
                    {recents.length > 0 ? (
                      <div className="border border-outline-variant bg-surface-container-low rounded-xl divide-y divide-outline-variant/60">
                        {recents.map((rec, idx) => {
                          const quickQty = Math.max(1, Math.round(rec.lastQuantityG || 100));
                          const logKey = `rec-${rec.entryType}-${rec.foodItemId ?? rec.recipeId ?? rec.name}-${idx}`;
                          const isBusy = quickLoggingKey === logKey;
                          const favId = rec.foodItemId ?? rec.foodItem?.id ?? null;
                          const isFav = Boolean(
                            rec.isFavorite || (favId && favoriteFoodIds.has(favId)),
                          );
                          const isFavBusy = favId !== null && togglingFavId === favId;
                          const microPreview =
                            isAdvanced && rec.foodItem
                              ? getFoodMicronutrientPreview(rec.foodItem.micronutrients)
                              : null;

                          return (
                            <div
                              key={logKey}
                              onClick={() => {
                                if (rec.foodItem) {
                                  handleSelectFood(
                                    { ...rec.foodItem, id: rec.foodItem.id ?? rec.foodItemId ?? undefined },
                                    quickQty,
                                  );
                                } else if (rec.recipe) {
                                  setActiveTab('RECIPES');
                                  handleSelectRecipe(rec.recipe);
                                }
                              }}
                              className={`p-2.5 text-xs flex items-center justify-between gap-2 transition-colors ${
                                rec.foodItem || rec.recipe
                                  ? 'cursor-pointer hover:bg-surface-container-high/50'
                                  : ''
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-medium text-on-surface truncate">
                                    {rec.name}
                                  </span>
                                  {rec.foodItem?.source === 'CREA_INRAN' && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-primary/10 text-primary border border-primary/25 font-semibold shrink-0">
                                      CREA Italia
                                    </span>
                                  )}
                                  {isAdvanced && microPreview && microPreview.count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-surface-container text-on-surface-variant border border-outline-variant font-medium tabular-nums shrink-0">
                                      {microPreview.count} micro
                                    </span>
                                  )}
                                  {rec.logCount > 1 && (
                                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-surface-container text-on-surface-variant tabular-nums shrink-0">
                                      {rec.logCount}x
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-on-surface-variant truncate tabular-nums">
                                  {rec.entryType === 'QUICK_ADD'
                                    ? 'Rapido'
                                    : `${quickQty}g`}{' '}
                                  • {Math.round(rec.lastCaloriesConsumed)} kcal
                                  {rec.brand ? ` • ${rec.brand}` : ''}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleQuickLogRecent(rec, logKey);
                                  }}
                                  disabled={quickLoggingKey !== null}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/15 hover:bg-primary hover:text-on-primary text-primary border border-primary/25 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer disabled:opacity-50"
                                  title="Registra subito con le ultime quantità"
                                >
                                  {isBusy ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    <Zap size={11} />
                                  )}
                                  <span>
                                    {rec.entryType === 'QUICK_ADD' ? '+ Rapido' : `+ ${quickQty}g`}
                                  </span>
                                </button>
                                {favId && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const foodObj: FoodSearchItem = rec.foodItem
                                        ? { ...rec.foodItem, id: favId, isFavorite: isFav }
                                        : {
                                            id: favId,
                                            name: rec.name,
                                            brand: rec.brand,
                                            isFavorite: isFav,
                                          };
                                      void handleToggleFavorite(foodObj, quickQty, rec.lastMealType);
                                    }}
                                    disabled={isFavBusy}
                                    aria-label={
                                      isFav
                                        ? `Rimuovi ${rec.name} dai preferiti`
                                        : `Aggiungi ${rec.name} ai preferiti`
                                    }
                                    title={isFav ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}
                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                                      isFav
                                        ? 'text-tertiary hover:bg-surface-container'
                                        : 'text-outline hover:text-tertiary hover:bg-surface-container'
                                    }`}
                                  >
                                    <Star size={14} className={isFav ? 'fill-current' : ''} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="border border-outline-variant/80 bg-surface-container-low rounded-xl p-3 text-center text-[11px] text-on-surface-variant">
                        Nessun alimento recente ancora registrato.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Lista Risultati Ricerca Alimenti */}
        {activeTab === 'FOOD' && !selectedFood && isQueryActive && (
          <div className="border border-outline-variant bg-surface-container-low rounded-xl divide-y divide-outline-variant/60 max-h-60 overflow-y-auto">
            {searchResults.length > 0 ? (
              searchResults.map((food) => {
                const foodId = food.id;
                const isFav = Boolean(food.isFavorite || (foodId && favoriteFoodIds.has(foodId)));
                const isFavBusy = Boolean(foodId && togglingFavId === foodId);
                const logKey = `search-${foodId ?? food.barcode ?? food.name}`;
                const isBusy = quickLoggingKey === logKey;
                const microPreview = isAdvanced
                  ? getFoodMicronutrientPreview(food.micronutrients)
                  : null;
                const sourceLabel =
                  food.source === 'CREA_INRAN' ? 'CREA / INRAN (100g)' : food.source;

                return (
                  <div
                    key={food.id ?? food.barcode ?? food.name}
                    onClick={() => handleSelectFood(food)}
                    className="p-3 text-xs flex justify-between items-center gap-3 cursor-pointer hover:bg-surface-container-high/50 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-on-surface">{food.name}</span>
                        {food.source === 'CREA_INRAN' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-primary/10 text-primary border border-primary/25 font-semibold shrink-0">
                            CREA Italia
                          </span>
                        )}
                        {food.isUserEdited && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-tertiary-container text-on-tertiary-container font-medium">
                            Modificato
                          </span>
                        )}
                        {isAdvanced && microPreview && microPreview.count > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-surface-container text-on-surface-variant border border-outline-variant font-medium tabular-nums shrink-0">
                            {microPreview.count} micro
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-on-surface-variant mt-0.5 truncate">
                        {food.brand || sourceLabel || 'Catalogo'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right tabular-nums">
                        <span className="font-semibold text-primary">
                          {getFoodCalories100g(food)} kcal
                        </span>
                        <p className="text-[11px] text-on-surface-variant">per 100g</p>
                      </div>
                      {foodId && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleQuickLogFood(food, 100, logKey);
                            }}
                            disabled={quickLoggingKey !== null}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-primary/15 hover:bg-primary hover:text-on-primary text-primary border border-primary/25 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer disabled:opacity-50"
                            title="Registra subito 100g"
                          >
                            {isBusy ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Zap size={11} />
                            )}
                            <span>+ 100g</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleFavorite(food, 100);
                            }}
                            disabled={isFavBusy}
                            aria-label={
                              isFav
                                ? `Rimuovi ${food.name} dai preferiti`
                                : `Aggiungi ${food.name} ai preferiti`
                            }
                            title={isFav ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}
                            className={`p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                              isFav
                                ? 'text-tertiary hover:bg-surface-container'
                                : 'text-outline hover:text-tertiary hover:bg-surface-container'
                            }`}
                          >
                            <Star size={14} className={isFav ? 'fill-current' : ''} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-6 text-center text-xs text-on-surface-variant">
                {isSearching ? 'Ricerca in corso...' : 'Nessun alimento trovato.'}
              </div>
            )}
          </div>
        )}

        {/* Lista Ricette */}
        {activeTab === 'RECIPES' && !selectedRecipe && (
          <div className="border border-outline-variant bg-surface-container-low rounded-xl divide-y divide-outline-variant/60 max-h-56 overflow-y-auto">
            {userRecipes.length > 0 ? (
              userRecipes.map((rec) => {
                const perServing = rec.calculation?.perServing ?? rec.perServing;
                const per100g = rec.calculation?.per100g ?? rec.per100g;
                const ingredientCount =
                  rec.ingredientsCount ??
                  rec.ingredients?.length ??
                  rec.calculation?.ingredients?.length ??
                  rec._count?.ingredients ??
                  0;
                return (
                  <div
                    key={rec.id}
                    onClick={() => handleSelectRecipe(rec)}
                    className="p-3 text-xs flex justify-between items-center gap-3 cursor-pointer hover:bg-surface-container-high/50 transition-colors"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-on-surface block truncate">{rec.name}</span>
                      <p className="text-[11px] text-on-surface-variant mt-0.5 tabular-nums">
                        {rec.defaultServings} {rec.defaultServings === 1 ? 'porzione' : 'porzioni'} •{' '}
                        {ingredientCount} ingredienti
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-semibold text-primary">
                        {Math.round(perServing?.calories ?? per100g?.calories ?? 0)} kcal
                      </span>
                      <p className="text-[11px] text-on-surface-variant">/ porzione</p>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-6 text-center text-xs text-on-surface-variant">
                Nessuna ricetta creata. Usa il pulsante &quot;Ricetta&quot; per crearne una nuova.
              </div>
            )}
          </div>
        )}

        {/* Dettagli Alimento Selezionato e Configurazione Log */}
        {selectedFood && activeTab === 'FOOD' && (
          <div className="bg-surface-container-low border border-primary/30 p-4 rounded-xl flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-semibold text-primary">{selectedFood.name}</h4>
                  {selectedFood.source === 'CREA_INRAN' && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-primary/10 text-primary border border-primary/25 font-semibold shrink-0">
                      CREA Italia
                    </span>
                  )}
                </div>
                <p className="text-xs text-on-surface-variant mt-0.5 tabular-nums">
                  P: {selectedFood.protein100g ?? selectedFood.proteinPer100g ?? 0}g • C:{' '}
                  {selectedFood.carbs100g ?? selectedFood.carbsPer100g ?? 0}g • G:{' '}
                  {selectedFood.fat100g ?? selectedFood.fatPer100g ?? 0}g (per 100g)
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {selectedFood.id && (
                  <button
                    type="button"
                    onClick={() => void handleToggleFavorite(selectedFood, quantityG)}
                    disabled={togglingFavId === selectedFood.id}
                    aria-label={
                      favoriteFoodIds.has(selectedFood.id) || selectedFood.isFavorite
                        ? `Rimuovi ${selectedFood.name} dai preferiti`
                        : `Aggiungi ${selectedFood.name} ai preferiti`
                    }
                    className={`p-1.5 rounded-xl bg-surface-container border border-outline-variant transition-colors cursor-pointer ${
                      favoriteFoodIds.has(selectedFood.id) || selectedFood.isFavorite
                        ? 'text-tertiary'
                        : 'text-on-surface-variant hover:text-tertiary'
                    }`}
                  >
                    <Star
                      size={14}
                      className={
                        favoriteFoodIds.has(selectedFood.id) || selectedFood.isFavorite
                          ? 'fill-current'
                          : ''
                      }
                    />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsEditingCow(!isEditingCow)}
                  className="flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                >
                  <Edit2 size={12} /> Personalizza Valori
                </button>
              </div>
            </div>

            {isAdvanced && selectedMicroPreview && selectedMicroPreview.count > 0 && (
              <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-on-surface-variant">
                    Micronutrienti rilevati (per 100g)
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/10 text-primary border border-primary/25 tabular-nums">
                    {selectedMicroPreview.count} micro
                  </span>
                </div>
                {selectedMicroPreview.chips.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedMicroPreview.chips.map((chip) => (
                      <span
                        key={chip.key}
                        className="px-2 py-0.5 rounded-lg bg-surface-container-low border border-outline-variant text-[10px] text-on-surface tabular-nums"
                      >
                        {chip.label}: <b className="font-semibold">{chip.valueText}</b>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Inline Editor Copy-on-Write */}
            {isEditingCow && (
              <div className="p-3 bg-surface-container border border-outline-variant rounded-xl space-y-2.5">
                <span className="text-[11px] font-semibold text-on-tertiary-container block">
                  Modifica nutrienti (crea una copia personale dell&apos;alimento)
                </span>
                <div
                  className={`grid grid-cols-2 ${
                    isAdvanced ? 'sm:grid-cols-5' : 'sm:grid-cols-4'
                  } gap-2 text-[11px]`}
                >
                  <div>
                    <label className="text-on-surface-variant block mb-1">Kcal</label>
                    <input
                      type="number"
                      value={editCalories}
                      onChange={(e) => setEditCalories(Number(e.target.value))}
                      className="w-full bg-surface-container-low border border-outline-variant rounded-lg p-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="text-on-surface-variant block mb-1">Proteine</label>
                    <input
                      type="number"
                      value={editProtein}
                      onChange={(e) => setEditProtein(Number(e.target.value))}
                      className="w-full bg-surface-container-low border border-outline-variant rounded-lg p-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="text-on-surface-variant block mb-1">Carb</label>
                    <input
                      type="number"
                      value={editCarbs}
                      onChange={(e) => setEditCarbs(Number(e.target.value))}
                      className="w-full bg-surface-container-low border border-outline-variant rounded-lg p-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="text-on-surface-variant block mb-1">Grassi</label>
                    <input
                      type="number"
                      value={editFat}
                      onChange={(e) => setEditFat(Number(e.target.value))}
                      className="w-full bg-surface-container-low border border-outline-variant rounded-lg p-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  {isAdvanced && (
                    <div>
                      <label className="text-on-surface-variant block mb-1">Fibre</label>
                      <input
                        type="number"
                        value={editFiber}
                        onChange={(e) => setEditFiber(e.target.value === '' ? '' : Number(e.target.value))}
                        className="w-full bg-surface-container-low border border-outline-variant rounded-lg p-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                      />
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleApplyCow}
                  disabled={isSubmitting}
                  className="px-3 py-1.5 bg-tertiary hover:bg-tertiary/90 text-on-tertiary font-semibold rounded-xl text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  Salva Copia Personale
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-on-surface-variant text-xs mb-1 font-medium">Grammi consumati</label>
                <input
                  type="number"
                  min="1"
                  value={quantityG}
                  onChange={(e) => setQuantityG(Number(e.target.value))}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-xs text-on-surface tabular-nums focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-on-surface-variant text-xs mb-1 font-medium">Pasto</label>
                <select
                  value={selectedSlotId}
                  onChange={(e) => setManualSlotId(e.target.value)}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-xs text-on-surface focus:outline-none focus:border-primary"
                >
                  {mealSlots.map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {slot.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Dettagli Ricetta Selezionata e Configurazione Log */}
        {selectedRecipe && activeTab === 'RECIPES' && (() => {
          const selectedPerServing =
            selectedRecipe.calculation?.perServing ?? selectedRecipe.perServing;
          return (
          <div className="bg-surface-container-low border border-primary/30 p-4 rounded-xl flex flex-col gap-3 text-xs">
            <div>
              <h4 className="text-sm font-semibold text-primary">{selectedRecipe.name}</h4>
              <p className="text-on-surface-variant mt-0.5 tabular-nums">
                Valori per porzione:{' '}
                <b className="text-on-surface">{Math.round(selectedPerServing?.calories ?? 0)} kcal</b> (P:{' '}
                {selectedPerServing?.protein ?? 0}g • C: {selectedPerServing?.carbs ?? 0}g • G:{' '}
                {selectedPerServing?.fat ?? 0}g)
              </p>
            </div>

            <div
              className={`grid grid-cols-1 ${
                isAdvanced ? 'sm:grid-cols-2' : ''
              } gap-3`}
            >
              {isAdvanced && (
                <div>
                  <label className="block text-on-surface-variant mb-1 font-medium">Modalità di registrazione</label>
                  <select
                    value={recipeMode}
                    onChange={(e) => setRecipeMode(e.target.value as 'SINGLE_ITEM' | 'EXPLODED')}
                    className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="SINGLE_ITEM">Porzione singola</option>
                    <option value="EXPLODED">Esplosa (singoli ingredienti)</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-on-surface-variant mb-1 font-medium">Tipo Quantità</label>
                <select
                  value={portionType}
                  onChange={(e) => setPortionType(e.target.value as 'SERVING' | 'FRACTION' | 'GRAMS')}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="SERVING">Numero Porzioni</option>
                  <option value="FRACTION">Frazione Ricetta (es. 0.5)</option>
                  {selectedRecipe.finishedWeightG && <option value="GRAMS">Grammi peso cotto</option>}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-on-surface-variant mb-1 font-medium">Valore Quantità</label>
                <input
                  type="number"
                  step="any"
                  min="0.1"
                  value={portionValue}
                  onChange={(e) => setPortionValue(Number(e.target.value))}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface tabular-nums focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-on-surface-variant mb-1 font-medium">Pasto</label>
                <select
                  value={selectedSlotId}
                  onChange={(e) => setManualSlotId(e.target.value)}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface focus:outline-none focus:border-primary"
                >
                  {mealSlots.map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {slot.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          );
        })()}

        <div className="pt-3 border-t border-outline-variant flex flex-wrap justify-between items-center gap-2">
          {hasSelectedItem ? (
            <button
              type="button"
              onClick={() => {
                setSelectedFood(null);
                setSelectedRecipe(null);
              }}
              className="text-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
            >
              ← Torna alla lista
            </button>
          ) : (
            <div />
          )}

          <div className="flex gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-xl text-xs font-medium transition-colors cursor-pointer"
            >
              Annulla
            </button>
            {hasSelectedItem && (
              <button
                type="button"
                onClick={handleLog}
                disabled={isSubmitting}
                className="px-4 py-2 bg-primary hover:bg-primary-container text-on-primary font-semibold rounded-xl text-xs transition-colors flex items-center gap-1.5 disabled:opacity-50 shadow-sm cursor-pointer"
              >
                {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                Registra nel Diario
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function LogFoodModal({
  isOpen,
  onClose,
  mealSlots,
  defaultMealSlotId,
  targetDate,
  onSuccess,
  onOpenAiCapture,
}: LogFoodModalProps) {
  if (!isOpen) return null;
  return (
    <LogFoodDialog
      key={`${defaultMealSlotId ?? 'default'}-${targetDate ?? 'today'}`}
      onClose={onClose}
      mealSlots={mealSlots}
      defaultMealSlotId={defaultMealSlotId}
      targetDate={targetDate}
      onSuccess={onSuccess}
      onOpenAiCapture={onOpenAiCapture}
    />
  );
}


