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
  Sparkles,
  Camera,
  FileText,
  Upload,
} from 'lucide-react';
import { apiClient, getApiErrorMessage, isCanceledError } from '../../lib/api';
import type { AiMealEstimate, FoodSearchItem } from '../../lib/nutrition-types';
import { useQueryClient } from '@tanstack/react-query';

interface AdvancedFastCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (message: string) => void;
  initialTab?: 'search' | 'recipes' | 'ai';
  mealSlots?: Array<{ id: string; name: string }>;
  defaultMealSlotId?: string;
  targetDate?: string;
}

type FastCaptureMealType = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';

interface FastCaptureLogPayload {
  loggedAt: string;
  mealType: FastCaptureMealType;
  mealSlotId?: string;
  entryType?: 'FOOD_ITEM' | 'RECIPE' | 'QUICK_ADD';
  foodItemId?: string;
  customFoodName?: string;
  quantityG?: number;
  caloriesConsumed?: number;
  proteinConsumed?: number;
  carbsConsumed?: number;
  fatConsumed?: number;
  fiberConsumed?: number | null;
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
    name: "Crepes Proteiche (Albumi & Farina d'Avena)",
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

function resolveLoggedAt(targetDate?: string): string {
  const today = new Date().toISOString().split('T')[0];
  if (!targetDate || targetDate === today) {
    return new Date().toISOString();
  }
  return `${targetDate}T12:00:00.000Z`;
}

function inferMealTypeFromSlotName(slotName?: string): FastCaptureMealType {
  const lower = (slotName || '').toLowerCase();
  if (lower.includes('colaz')) return 'BREAKFAST';
  if (lower.includes('pranz')) return 'LUNCH';
  if (lower.includes('cen')) return 'DINNER';
  if (lower.includes('spunt') || lower.includes('merend') || lower.includes('snack')) {
    return 'SNACK';
  }
  return 'LUNCH';
}

function AdvancedFastCaptureDialog({
  onClose,
  onSuccess,
  initialTab = 'search',
  mealSlots,
  defaultMealSlotId,
  targetDate,
}: Omit<AdvancedFastCaptureModalProps, 'isOpen'>) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'search' | 'recipes' | 'ai'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FoodSearchItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedFood, setSelectedFood] = useState<FoodSearchItem | null>(null);

  // Servings and calculations
  const [mealType, setMealType] = useState<FastCaptureMealType>('LUNCH');
  const [manualSlotId, setManualSlotId] = useState<string | null>(null);
  const [quantityG, setQuantityG] = useState<number>(100);
  const [servingsCount, setServingsCount] = useState<number>(1);
  const [selectedRecipe, setSelectedRecipe] = useState<PreloadedRecipe | null>(null);

  // AI Testo / Foto state
  const [aiMode, setAiMode] = useState<'text' | 'image'>('text');
  const [aiText, setAiText] = useState('');
  const [aiPhotoPrompt, setAiPhotoPrompt] = useState('');
  const [aiImageFile, setAiImageFile] = useState<File | null>(null);
  const [aiImagePreviewUrl, setAiImagePreviewUrl] = useState<string | null>(null);
  const [isEstimatingAi, setIsEstimatingAi] = useState(false);
  const [aiDraft, setAiDraft] = useState<AiMealEstimate | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);
  const isMountedRef = useRef(true);
  const previewUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hasMealSlots = Boolean(mealSlots && mealSlots.length > 0);
  const selectedSlotId =
    mealSlots && mealSlots.length > 0
      ? manualSlotId && mealSlots.some((s) => s.id === manualSlotId)
        ? manualSlotId
        : defaultMealSlotId && mealSlots.some((s) => s.id === defaultMealSlotId)
        ? defaultMealSlotId
        : mealSlots[0].id
      : undefined;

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
      if (aiAbortRef.current) {
        aiAbortRef.current.abort();
        aiAbortRef.current = null;
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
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
        setErrorMsg(getApiErrorMessage(err, 'Errore durante la ricerca alimenti.'));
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

  const handleImageFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    if (!file) {
      setAiImageFile(null);
      setAiImagePreviewUrl(null);
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    previewUrlRef.current = nextUrl;
    setAiImageFile(file);
    setAiImagePreviewUrl(nextUrl);
    setErrorMsg(null);
  };

  const handleRunAiEstimate = async () => {
    setErrorMsg(null);
    if (aiMode === 'text' && !aiText.trim()) {
      setErrorMsg('Descrivi il pasto da stimare (es. "150g salmone e 200g patate").');
      return;
    }
    if (aiMode === 'image' && !aiImageFile) {
      setErrorMsg('Seleziona una foto del piatto da analizzare.');
      return;
    }

    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
    }
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setIsEstimatingAi(true);
    try {
      let estimate: AiMealEstimate;
      if (aiMode === 'text') {
        const res = await apiClient.post(
          '/nutrition/ai/estimate-text',
          { description: aiText.trim() },
          { signal: controller.signal },
        );
        estimate = (res.data?.data ?? res.data) as AiMealEstimate;
      } else {
        const formData = new FormData();
        formData.append('image', aiImageFile as File);
        if (aiPhotoPrompt.trim()) {
          formData.append('prompt', aiPhotoPrompt.trim());
        }
        const res = await apiClient.post('/nutrition/ai/estimate-image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
          signal: controller.signal,
        });
        estimate = (res.data?.data ?? res.data) as AiMealEstimate;
      }

      if (!isMountedRef.current || controller.signal.aborted) return;
      setAiDraft({
        foodName: estimate.foodName || 'Pasto stimato',
        estimatedWeightG: Math.round(estimate.estimatedWeightG || 100),
        calories: Math.round(estimate.calories || 0),
        proteinG: Math.round((estimate.proteinG || 0) * 10) / 10,
        carbsG: Math.round((estimate.carbsG || 0) * 10) / 10,
        fatG: Math.round((estimate.fatG || 0) * 10) / 10,
        fiberG:
          estimate.fiberG !== null && estimate.fiberG !== undefined
            ? Math.round(estimate.fiberG * 10) / 10
            : null,
        confidenceScore: Number(estimate.confidenceScore ?? 0.8),
        estimatedByAi: true,
        notes: estimate.notes,
      });
    } catch (err: unknown) {
      if (!isMountedRef.current || controller.signal.aborted || isCanceledError(err)) {
        return;
      }
      setErrorMsg(
        getApiErrorMessage(
          err,
          'Stima AI non disponibile. Verifica la chiave API nelle impostazioni del Coach AI.',
        ),
      );
    } finally {
      if (isMountedRef.current) {
        if (aiAbortRef.current === controller) {
          aiAbortRef.current = null;
        }
        setIsEstimatingAi(false);
      }
    }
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
  } else if (activeTab === 'ai' && aiDraft) {
    currentCalories = Math.round(aiDraft.calories);
    currentProtein = Number(aiDraft.proteinG.toFixed(1));
    currentCarbs = Number(aiDraft.carbsG.toFixed(1));
    currentFat = Number(aiDraft.fatG.toFixed(1));
  }

  const canSubmit =
    (activeTab === 'search' && selectedFood !== null) ||
    (activeTab === 'recipes' && selectedRecipe !== null) ||
    (activeTab === 'ai' && aiDraft !== null);

  const handleCommit = async () => {
    if (activeTab === 'search' && !selectedFood) {
      setErrorMsg('Seleziona un alimento dal database prima di salvare.');
      return;
    }
    if (activeTab === 'recipes' && !selectedRecipe) {
      setErrorMsg('Seleziona una ricetta o pasto prima di salvare.');
      return;
    }
    if (activeTab === 'ai' && !aiDraft) {
      setErrorMsg('Esegui prima una stima AI da testo o foto.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const selectedSlotName = mealSlots?.find((s) => s.id === selectedSlotId)?.name;
      const effectiveMealType = hasMealSlots
        ? inferMealTypeFromSlotName(selectedSlotName)
        : mealType;

      const payload: FastCaptureLogPayload = {
        loggedAt: resolveLoggedAt(targetDate),
        mealType: effectiveMealType,
        mealSlotId: selectedSlotId,
      };

      if (activeTab === 'search' && selectedFood) {
        payload.entryType = selectedFood.id ? 'FOOD_ITEM' : 'QUICK_ADD';
        payload.foodItemId = selectedFood.id;
        payload.customFoodName = selectedFood.name;
        payload.quantityG = Number(quantityG);
        payload.caloriesConsumed = currentCalories;
        payload.proteinConsumed = currentProtein;
        payload.carbsConsumed = currentCarbs;
        payload.fatConsumed = currentFat;
      } else if (activeTab === 'recipes' && selectedRecipe) {
        payload.entryType = 'QUICK_ADD';
        payload.customFoodName = `${selectedRecipe.name} (${servingsCount} ${selectedRecipe.servingName})`;
        payload.quantityG = Math.round(selectedRecipe.defaultGrams * servingsCount);
        payload.caloriesConsumed = currentCalories;
        payload.proteinConsumed = currentProtein;
        payload.carbsConsumed = currentCarbs;
        payload.fatConsumed = currentFat;
      } else if (activeTab === 'ai' && aiDraft) {
        payload.entryType = 'QUICK_ADD';
        payload.customFoodName = aiDraft.foodName.trim() || 'Pasto stimato AI';
        payload.quantityG = Math.max(1, Number(aiDraft.estimatedWeightG) || 100);
        payload.caloriesConsumed = Math.max(0, Number(aiDraft.calories) || 0);
        payload.proteinConsumed = Math.max(0, Number(aiDraft.proteinG) || 0);
        payload.carbsConsumed = Math.max(0, Number(aiDraft.carbsG) || 0);
        payload.fatConsumed = Math.max(0, Number(aiDraft.fatG) || 0);
        payload.fiberConsumed =
          aiDraft.fiberG !== null && aiDraft.fiberG !== undefined
            ? Math.max(0, Number(aiDraft.fiberG))
            : null;
      }

      await apiClient.post('/nutrition/logs', payload);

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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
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
                Cerca un alimento, usa una preparazione o stima con l&apos;AI da testo o foto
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
            className={`flex-1 py-3 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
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
            className={`flex-1 py-3 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'recipes'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Ricette Pronte ({PRELOADED_RECIPES.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              cancelPendingSearch();
              setIsSearching(false);
              setActiveTab('ai');
              setErrorMsg(null);
            }}
            className={`flex-1 py-3 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'ai'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>AI Testo / Foto</span>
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
            {hasMealSlots && mealSlots ? (
              <select
                value={selectedSlotId}
                onChange={(e) => setManualSlotId(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-xs text-on-surface focus:outline-none focus:border-primary"
              >
                {mealSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.name}
                  </option>
                ))}
              </select>
            ) : (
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
            )}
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
                          {food.calories100g ?? food.kcalPer100g ?? 0} kcal/100g • P:{' '}
                          {food.protein100g ?? food.proteinPer100g ?? 0}g • C:{' '}
                          {food.carbs100g ?? food.carbsPer100g ?? 0}g • G:{' '}
                          {food.fat100g ?? food.fatPer100g ?? 0}g
                        </div>
                      </div>
                      {selectedFood?.id === food.id && (
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                      )}
                    </div>
                  ))}
                </div>
              )}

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
          ) : activeTab === 'recipes' ? (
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
          ) : (
            /* TAB 3: AI TESTO / FOTO */
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAiMode('text');
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    aiMode === 'text'
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>Da Descrizione</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAiMode('image');
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    aiMode === 'image'
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <Camera className="w-4 h-4" />
                  <span>Da Foto Piatto</span>
                </button>
              </div>

              {aiMode === 'text' ? (
                <div className="space-y-2.5">
                  <label className="block text-xs font-medium text-on-surface-variant">
                    Descrivi cosa hai mangiato e le porzioni approssimative
                  </label>
                  <textarea
                    rows={3}
                    value={aiText}
                    onChange={(e) => setAiText(e.target.value)}
                    placeholder="Es. 180g petto di pollo alla piastra, 100g riso basmati, 1 cucchiaio di olio EVO e zucchine"
                    className="w-full bg-surface-container-low rounded-xl px-3.5 py-2.5 text-xs text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageFileChange}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3.5 py-2 rounded-xl bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-xs font-semibold text-on-surface flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-primary" />
                      <span>{aiImageFile ? 'Cambia foto piatto' : 'Carica foto piatto'}</span>
                    </button>
                    {aiImageFile && (
                      <span className="text-[11px] text-on-surface-variant truncate max-w-xs">
                        {aiImageFile.name}
                      </span>
                    )}
                  </div>
                  {aiImagePreviewUrl && (
                    <div className="rounded-xl overflow-hidden border border-outline-variant bg-surface-container-low max-h-44 flex justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={aiImagePreviewUrl}
                        alt="Anteprima piatto selezionato"
                        className="max-h-44 object-contain"
                      />
                    </div>
                  )}
                  <input
                    type="text"
                    value={aiPhotoPrompt}
                    onChange={(e) => setAiPhotoPrompt(e.target.value)}
                    placeholder="Dettagli opzionali (es. piatto fondo, condito con olio...)"
                    className="w-full bg-surface-container-low rounded-xl px-3 py-2 text-xs text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:border-primary"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-on-surface-variant leading-relaxed">
                  Richiede una chiave API LLM personale attiva in Coach AI.
                </span>
                <button
                  type="button"
                  onClick={handleRunAiEstimate}
                  disabled={isEstimatingAi}
                  className="px-4 py-2 rounded-xl bg-tertiary-container hover:bg-tertiary/25 text-on-tertiary-container border border-tertiary/30 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isEstimatingAi ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Analisi AI...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{aiMode === 'text' ? 'Stima da testo' : 'Analizza foto'}</span>
                    </>
                  )}
                </button>
              </div>

              {aiDraft && (
                <div className="p-4 rounded-xl bg-surface-container-low border border-primary/30 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-primary flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      Stima AI modificabile
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-primary/10 text-primary font-medium tabular-nums">
                      Affidabilità {Math.round(aiDraft.confidenceScore * 100)}%
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-on-surface-variant mb-1">Nome pasto</label>
                      <input
                        type="text"
                        value={aiDraft.foodName}
                        onChange={(e) => setAiDraft({ ...aiDraft, foodName: e.target.value })}
                        className="w-full bg-surface-container border border-outline-variant rounded-xl px-2.5 py-1.5 text-on-surface focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-on-surface-variant mb-1">Peso stimato (g)</label>
                      <input
                        type="number"
                        min={1}
                        value={aiDraft.estimatedWeightG}
                        onChange={(e) =>
                          setAiDraft({ ...aiDraft, estimatedWeightG: Number(e.target.value) })
                        }
                        className="w-full bg-surface-container border border-outline-variant rounded-xl px-2.5 py-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[11px] text-on-surface-variant mb-1">Kcal</label>
                      <input
                        type="number"
                        min={0}
                        value={aiDraft.calories}
                        onChange={(e) => setAiDraft({ ...aiDraft, calories: Number(e.target.value) })}
                        className="w-full bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-center text-on-surface font-semibold tabular-nums focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-on-surface-variant mb-1">Proteine (g)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={aiDraft.proteinG}
                        onChange={(e) => setAiDraft({ ...aiDraft, proteinG: Number(e.target.value) })}
                        className="w-full bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-on-surface-variant mb-1">Carboidrati (g)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={aiDraft.carbsG}
                        onChange={(e) => setAiDraft({ ...aiDraft, carbsG: Number(e.target.value) })}
                        className="w-full bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-on-surface-variant mb-1">Grassi (g)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={aiDraft.fatG}
                        onChange={(e) => setAiDraft({ ...aiDraft, fatG: Number(e.target.value) })}
                        className="w-full bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>

                  {aiDraft.notes && (
                    <p className="text-[11px] text-on-surface-variant leading-relaxed">
                      {aiDraft.notes}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Calcolatore Dinamico Macro Live Preview */}
          {canSubmit && (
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
              disabled={submitting || !canSubmit}
              className={`px-5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm ${
                canSubmit && !submitting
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
  initialTab = 'search',
  mealSlots,
  defaultMealSlotId,
  targetDate,
}: AdvancedFastCaptureModalProps) {
  if (!isOpen) return null;
  return (
    <AdvancedFastCaptureDialog
      key={`${initialTab}-${defaultMealSlotId ?? 'default'}-${targetDate ?? 'today'}`}
      onClose={onClose}
      onSuccess={onSuccess}
      initialTab={initialTab}
      mealSlots={mealSlots}
      defaultMealSlotId={defaultMealSlotId}
      targetDate={targetDate}
    />
  );
}


