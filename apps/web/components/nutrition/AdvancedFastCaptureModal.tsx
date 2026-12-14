'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Search,
  Utensils,
  BookOpen,
  Plus,
  CheckCircle2,
  Flame,
  Loader2,
} from 'lucide-react';
import { apiClient, getApiErrorMessage, isCanceledError } from '../../lib/api';
import type { FoodSearchItem } from '../../lib/nutrition-types';
import { useQueryClient } from '@tanstack/react-query';

interface AdvancedFastCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

type FastCaptureMealType = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';

interface FastCaptureLogPayload {
  loggedAt: string;
  mealType: FastCaptureMealType;
  foodItemId?: string;
  customFoodName?: string;
  quantityG?: number;
  caloriesConsumed?: number;
  proteinConsumed?: number;
  carbsConsumed?: number;
  fatConsumed?: number;
}

interface PreloadedRecipe {
  id: string;
  name: string;
  servingName: string;
  defaultGrams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  category: string;
}

const MEAL_TYPE_OPTIONS: ReadonlyArray<{ id: FastCaptureMealType; label: string }> = [
  { id: 'BREAKFAST', label: 'Colazione' },
  { id: 'LUNCH', label: 'Pranzo' },
  { id: 'DINNER', label: 'Cena' },
  { id: 'SNACK', label: 'Spuntino' },
];

const PRELOADED_RECIPES: PreloadedRecipe[] = [
  {
    id: 'rec-1',
    name: 'Crepes Proteiche (Albumi & Farina d\'Avena)',
    servingName: 'porzione (3 crepes)',
    defaultGrams: 200,
    calories: 280,
    protein: 32,
    carbs: 30,
    fat: 4,
    category: 'Colazione / Snack',
  },
  {
    id: 'rec-2',
    name: 'Porridge Proteico Avena & Whey',
    servingName: 'ciotola (80g avena + 30g whey)',
    defaultGrams: 250,
    calories: 360,
    protein: 30,
    carbs: 45,
    fat: 6,
    category: 'Colazione',
  },
  {
    id: 'rec-3',
    name: 'Riso Basmati, Petto di Pollo & Olio EVO',
    servingName: 'piatto bilanciato (100g riso + 150g pollo)',
    defaultGrams: 350,
    calories: 490,
    protein: 45,
    carbs: 60,
    fat: 8,
    category: 'Pranzo / Cena',
  },
  {
    id: 'rec-4',
    name: 'Pancake di Albumi, Banana & Avena',
    servingName: 'stack (4 pancake medi)',
    defaultGrams: 220,
    calories: 320,
    protein: 26,
    carbs: 48,
    fat: 3,
    category: 'Colazione / Snack',
  },
  {
    id: 'rec-5',
    name: 'Shaker Post-Workout (Whey Isolate & Carbo)',
    servingName: 'shaker (30g whey + 30g maltodestrine)',
    defaultGrams: 300,
    calories: 240,
    protein: 30,
    carbs: 28,
    fat: 1,
    category: 'Post-Workout',
  },
  {
    id: 'rec-6',
    name: 'Omelette 3 Uova & Spinaci Freschi',
    servingName: 'omelette (3 uova intere + 100g spinaci)',
    defaultGrams: 250,
    calories: 260,
    protein: 22,
    carbs: 3,
    fat: 18,
    category: 'Pranzo / Cena',
  },
];

function AdvancedFastCaptureDialog({
  onClose,
  onSuccess,
}: Omit<AdvancedFastCaptureModalProps, 'isOpen'>) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'search' | 'recipes'>('search');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FoodSearchItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedFood, setSelectedFood] = useState<FoodSearchItem | null>(null);

  // Servings and calculations
  const [mealType, setMealType] = useState<FastCaptureMealType>('LUNCH');
  const [quantityG, setQuantityG] = useState<number>(100);
  const [servingsCount, setServingsCount] = useState<number>(1);
  const [selectedRecipe, setSelectedRecipe] = useState<PreloadedRecipe | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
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

  const handleSearchQueryChange = (nextQuery: string) => {
    setSearchQuery(nextQuery);
    cancelPendingSearch();
    const seq = searchSeqRef.current;
    const trimmed = nextQuery.trim();

    if (!trimmed) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    searchTimerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      searchAbortRef.current = controller;
      try {
        const res = await apiClient.get(`/nutrition/food/search?q=${encodeURIComponent(trimmed)}`, {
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
        console.warn('Errore ricerca alimenti:', err);
      } finally {
        if (isMountedRef.current && seq === searchSeqRef.current) {
          if (searchAbortRef.current === controller) {
            searchAbortRef.current = null;
          }
          setIsSearching(false);
        }
      }
    }, 280);
  };

  // Calcolo dinamico macro
  let currentCalories = 0;
  let currentProtein = 0;
  let currentCarbs = 0;
  let currentFat = 0;

  if (activeTab === 'search' && selectedFood) {
    const ratio = quantityG / 100;
    currentCalories = Math.round((selectedFood.calories100g ?? selectedFood.kcalPer100g ?? 0) * ratio);
    currentProtein = Number(((selectedFood.protein100g ?? selectedFood.proteinPer100g ?? 0) * ratio).toFixed(1));
    currentCarbs = Number(((selectedFood.carbs100g ?? selectedFood.carbsPer100g ?? 0) * ratio).toFixed(1));
    currentFat = Number(((selectedFood.fat100g ?? selectedFood.fatPer100g ?? 0) * ratio).toFixed(1));
  } else if (activeTab === 'recipes' && selectedRecipe) {
    currentCalories = Math.round(selectedRecipe.calories * servingsCount);
    currentProtein = Number((selectedRecipe.protein * servingsCount).toFixed(1));
    currentCarbs = Number((selectedRecipe.carbs * servingsCount).toFixed(1));
    currentFat = Number((selectedRecipe.fat * servingsCount).toFixed(1));
  }

  const handleCommit = async () => {
    if (activeTab === 'search' && !selectedFood) {
      setErrorMsg('Seleziona un alimento dal database prima di salvare.');
      return;
    }
    if (activeTab === 'recipes' && !selectedRecipe) {
      setErrorMsg('Seleziona una ricetta o pasto prima di salvare.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const payload: FastCaptureLogPayload = {
        loggedAt: new Date().toISOString(),
        mealType,
      };

      if (activeTab === 'search' && selectedFood) {
        payload.foodItemId = selectedFood.id;
        payload.customFoodName = selectedFood.name;
        payload.quantityG = Number(quantityG);
        payload.caloriesConsumed = currentCalories;
        payload.proteinConsumed = currentProtein;
        payload.carbsConsumed = currentCarbs;
        payload.fatConsumed = currentFat;
      } else if (activeTab === 'recipes' && selectedRecipe) {
        payload.customFoodName = `${selectedRecipe.name} (${servingsCount} ${selectedRecipe.servingName})`;
        payload.quantityG = Math.round(selectedRecipe.defaultGrams * servingsCount);
        payload.caloriesConsumed = currentCalories;
        payload.proteinConsumed = currentProtein;
        payload.carbsConsumed = currentCarbs;
        payload.fatConsumed = currentFat;
      }

      await apiClient.post('/nutrition/logs', payload);

      // Invalida query TanStack per aggiornare istantaneamente la dashboard
      queryClient.invalidateQueries({ queryKey: ['telemetry', 'nutrition'] });

      const name = payload.customFoodName || 'Pasto';
      if (onSuccess) {
        onSuccess(`${name} registrato (+${currentCalories} kcal)`);
      }
      onClose();
    } catch (err: unknown) {
      setErrorMsg(getApiErrorMessage(err, 'Errore durante la registrazione del pasto.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl bg-surface-container border border-outline-variant text-on-surface rounded-2xl shadow-xl flex flex-col max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-outline-variant">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
              <Utensils className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-on-surface">Registrazione Rapida Pasto</h2>
              <p className="text-xs text-on-surface-variant">
                Cerca un alimento o scegli una preparazione bilanciata
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="p-2 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex border-b border-outline-variant bg-surface-container-low">
          <button
            type="button"
            onClick={() => {
              setActiveTab('search');
              setErrorMsg(null);
            }}
            className={`flex-1 py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'search'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Search className="w-4 h-4" />
            <span>Ricerca Alimenti</span>
          </button>
          <button
            type="button"
            onClick={() => {
              cancelPendingSearch();
              setIsSearching(false);
              setSearchResults([]);
              setActiveTab('recipes');
              setErrorMsg(null);
            }}
            className={`flex-1 py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'recipes'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Ricette Pronte ({PRELOADED_RECIPES.length})</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs">
              {errorMsg}
            </div>
          )}

          {/* Pasto di destinazione */}
          <div>
            <label className="block text-xs font-semibold text-on-surface-variant uppercase tracking-wider mb-2">
              Pasto di destinazione
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MEAL_TYPE_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMealType(m.id)}
                  className={`py-2 px-3 rounded-xl text-xs font-medium border text-center transition-colors cursor-pointer ${
                    mealType === m.id
                      ? 'border-primary bg-primary/10 text-primary font-semibold'
                      : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {activeTab === 'search' ? (
            /* TAB 1: SEARCH */
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-on-surface-variant uppercase tracking-wider mb-2">
                  Cerca alimento
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => handleSearchQueryChange(e.target.value)}
                    placeholder="Es. Fiocchi di avena, petto di pollo, riso..."
                    className="w-full bg-surface-container-low rounded-xl pl-9 pr-9 py-2.5 text-xs text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                  <Search className="w-4 h-4 text-outline absolute left-3 top-2.5" />
                  {isSearching && (
                    <Loader2 className="w-4 h-4 text-primary absolute right-3 top-2.5 animate-spin" />
                  )}
                </div>
              </div>

              {/* Risultati di ricerca */}
              {searchResults.length > 0 && (
                <div className="border border-outline-variant rounded-xl max-h-48 overflow-y-auto divide-y divide-outline-variant/60 bg-surface-container-low">
                  {searchResults.map((food) => (
                    <div
                      key={food.id ?? food.barcode ?? food.name}
                      onClick={() => setSelectedFood(food)}
                      className={`p-3 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        selectedFood?.id === food.id
                          ? 'bg-primary/10 border-l-4 border-primary'
                          : 'hover:bg-surface-container-high/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-on-surface truncate">{food.name}</div>
                        <div className="text-[11px] text-on-surface-variant tabular-nums">
                          {food.calories100g ?? food.kcalPer100g ?? 0} kcal/100g • P: {food.protein100g ?? food.proteinPer100g ?? 0}g • C: {food.carbs100g ?? food.carbsPer100g ?? 0}g • G: {food.fat100g ?? food.fatPer100g ?? 0}g
                        </div>
                      </div>
                      {selectedFood?.id === food.id && (
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Quantità in Grammi */}
              {selectedFood && (
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-on-surface">
                      Quantità ({selectedFood.name})
                    </span>
                    <div className="flex items-center gap-1.5">
                      {[50, 100, 150, 200].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setQuantityG(preset)}
                          className="px-2.5 py-1 rounded-lg bg-surface-container border border-outline-variant text-[11px] tabular-nums text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                        >
                          {preset}g
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={1}
                      max={2000}
                      value={quantityG}
                      onChange={(e) => setQuantityG(Math.max(1, Number(e.target.value)))}
                      className="w-32 bg-surface-container rounded-xl px-3 py-2 text-sm font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-primary tabular-nums text-center"
                    />
                    <span className="text-xs text-on-surface-variant">grammi</span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* TAB 2: RECIPES */
            <div className="space-y-4">
              <label className="block text-xs font-semibold text-on-surface-variant uppercase tracking-wider mb-2">
                Scegli una ricetta pronta
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-56 overflow-y-auto pr-1">
                {PRELOADED_RECIPES.map((recipe) => (
                  <div
                    key={recipe.id}
                    onClick={() => setSelectedRecipe(recipe)}
                    className={`p-3.5 rounded-xl border cursor-pointer transition-colors flex flex-col justify-between ${
                      selectedRecipe?.id === recipe.id
                        ? 'border-primary bg-primary/10'
                        : 'border-outline-variant bg-surface-container-low hover:bg-surface-container-high/50'
                    }`}
                  >
                    <div>
                      <div className="text-[11px] font-semibold text-primary mb-1">
                        {recipe.category}
                      </div>
                      <div className="text-xs font-semibold text-on-surface mb-1">
                        {recipe.name}
                      </div>
                      <div className="text-[11px] text-on-surface-variant">
                        1 {recipe.servingName}
                      </div>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-outline-variant/60 text-[11px] tabular-nums text-on-surface-variant">
                      {recipe.calories} kcal • P: {recipe.protein}g • C: {recipe.carbs}g • G: {recipe.fat}g
                    </div>
                  </div>
                ))}
              </div>

              {/* Numero Porzioni */}
              {selectedRecipe && (
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-on-surface">
                      Porzioni ({selectedRecipe.name})
                    </span>
                    <div className="flex items-center gap-1.5">
                      {[0.5, 1, 1.5, 2].map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setServingsCount(p)}
                          className="px-2.5 py-1 rounded-lg bg-surface-container border border-outline-variant text-[11px] tabular-nums text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                        >
                          {p}x
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      step={0.1}
                      min={0.1}
                      max={10}
                      value={servingsCount}
                      onChange={(e) => setServingsCount(Math.max(0.1, Number(e.target.value)))}
                      className="w-32 bg-surface-container rounded-xl px-3 py-2 text-sm font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-primary tabular-nums text-center"
                    />
                    <span className="text-xs text-on-surface-variant tabular-nums">
                      porzioni (~{Math.round(selectedRecipe.defaultGrams * servingsCount)}g)
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Calcolatore Dinamico Macro Live Preview */}
          {(selectedFood || selectedRecipe) && (
            <div className="rounded-xl bg-surface-container-low p-4 border border-primary/30 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-on-surface-variant">
                <span className="flex items-center gap-1.5 text-primary font-semibold">
                  <Flame className="w-4 h-4" />
                  Riepilogo nutrizionale
                </span>
                <span className="text-sm font-bold text-on-surface tabular-nums">
                  {currentCalories} kcal
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-outline-variant/60 text-center tabular-nums">
                <div className="bg-surface-container p-2 rounded-xl">
                  <div className="text-[11px] text-on-surface-variant">Proteine</div>
                  <div className="text-xs font-semibold text-primary">{currentProtein} g</div>
                </div>
                <div className="bg-surface-container p-2 rounded-xl">
                  <div className="text-[11px] text-on-surface-variant">Carboidrati</div>
                  <div className="text-xs font-semibold text-on-secondary-container">{currentCarbs} g</div>
                </div>
                <div className="bg-surface-container p-2 rounded-xl">
                  <div className="text-[11px] text-on-surface-variant">Grassi</div>
                  <div className="text-xs font-semibold text-on-tertiary-container">{currentFat} g</div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 border-t border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-on-surface-variant">
            Salvataggio immediato nel diario
          </span>
          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant transition-colors cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="button"
              onClick={handleCommit}
              disabled={submitting || (!selectedFood && !selectedRecipe)}
              className={`px-5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm ${
                (selectedFood || selectedRecipe) && !submitting
                  ? 'bg-primary hover:bg-primary-container text-on-primary cursor-pointer'
                  : 'bg-surface-container-high text-outline cursor-not-allowed opacity-60'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Salvataggio...</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>Registra nel diario</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdvancedFastCaptureModal({
  isOpen,
  onClose,
  onSuccess,
}: AdvancedFastCaptureModalProps) {
  if (!isOpen) return null;
  return <AdvancedFastCaptureDialog onClose={onClose} onSuccess={onSuccess} />;
}

