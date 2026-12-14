'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X, ChefHat, Plus, Trash2, Loader2, AlertCircle, Search } from 'lucide-react';
import { apiClient, getApiErrorMessage, isCanceledError } from '../../lib/api';
import type { FoodSearchItem } from '../../lib/nutrition-types';

interface CreateRecipeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface IngredientRow {
  foodItemId: string;
  name: string;
  quantity: number;
  unit: 'g' | 'ml' | 'serving' | 'piece';
  source?: string;
}

function CreateRecipeDialog({
  onClose,
  onSuccess,
}: Omit<CreateRecipeModalProps, 'isOpen'>) {
  const [name, setName] = useState('');
  const [defaultServings, setDefaultServings] = useState<number>(1);
  const [finishedWeightG, setFinishedWeightG] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FoodSearchItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const handleSearch = (query: string) => {
    setSearchQuery(query);

    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }

    const seq = ++searchSeqRef.current;
    const trimmed = query.trim();

    if (trimmed.length < 2) {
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
        setSearchResults([]);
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

  const addIngredientFromFood = (food: FoodSearchItem) => {
    if (!food.id) {
      setError('Questo alimento non ha un identificativo valido nel catalogo.');
      return;
    }

    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
    searchSeqRef.current += 1;

    setIngredients((prev) => [
      ...prev,
      {
        foodItemId: food.id as string,
        name: food.name,
        quantity: 100,
        unit: 'g',
        source: food.source,
      },
    ]);
    setIsSearching(false);
    setSearchQuery('');
    setSearchResults([]);
    setError(null);
  };

  const removeIngredient = (index: number) => {
    setIngredients((prev) => prev.filter((_, i) => i !== index));
  };

  const updateIngredient = <K extends keyof IngredientRow>(
    index: number,
    field: K,
    value: IngredientRow[K]
  ) => {
    setIngredients((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Inserisci il nome della ricetta.');
      return;
    }
    if (ingredients.length === 0) {
      setError('Aggiungi almeno un ingrediente alla ricetta.');
      return;
    }
    if (ingredients.some((ing) => !ing.foodItemId.trim() || !Number.isFinite(Number(ing.quantity)) || Number(ing.quantity) <= 0)) {
      setError('Ogni ingrediente deve essere selezionato dal catalogo con una quantità positiva.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await apiClient.post('/nutrition/recipes', {
        name: name.trim(),
        defaultServings: Number(defaultServings) || 1,
        finishedWeightG: finishedWeightG ? Number(finishedWeightG) : null,
        notes: notes.trim() || undefined,
        ingredients: ingredients.map((ing) => ({
          foodItemId: ing.foodItemId,
          quantity: Number(ing.quantity),
          unit: ing.unit,
        })),
      });

      onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore durante la creazione della ricetta.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-xl max-h-[90vh] bg-surface-container border border-outline-variant rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col gap-4 text-on-surface overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-outline-variant pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-secondary-container text-on-secondary-container rounded-xl">
              <ChefHat size={18} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-on-surface">Nuova Ricetta Personalizzata</h3>
              <p className="text-xs text-on-surface-variant">Calcola i macro per porzione o per 100g</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="p-1.5 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-on-surface-variant mb-1.5 font-medium">Nome della Ricetta *</label>
            <input
              type="text"
              required
              placeholder="es. Torta Proteica Avena e Cioccolato"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-on-surface-variant mb-1.5 font-medium">Porzioni Totali</label>
              <input
                type="number"
                min="1"
                value={defaultServings}
                onChange={(e) => setDefaultServings(Number(e.target.value))}
                className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-on-surface tabular-nums focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-on-surface-variant mb-1.5 font-medium">Peso Finale Cotto (g opzionale)</label>
              <input
                type="number"
                min="1"
                placeholder="es. 450"
                value={finishedWeightG}
                onChange={(e) => setFinishedWeightG(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-on-surface tabular-nums placeholder:text-outline focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Avviso peso cotto vs crudo */}
          <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant text-[11px] text-on-surface-variant flex items-start gap-2">
            <AlertCircle size={14} className="text-primary shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              {finishedWeightG
                ? `I valori per 100g saranno calcolati sul peso finale specificato (${finishedWeightG}g).`
                : 'Senza peso finale, i valori per 100g saranno stimati sulla somma degli ingredienti a crudo.'}
            </span>
          </div>

          {/* Sezione Ingredienti */}
          <div className="space-y-2">
            <label className="block text-on-surface font-semibold text-xs tabular-nums">
              Ingredienti ({ingredients.length})
            </label>

            {/* Ricerca per aggiungere ingredienti */}
            <div className="space-y-1.5">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-2.5 text-outline" />
                <input
                  type="text"
                  placeholder="Cerca ingrediente da aggiungere..."
                  value={searchQuery}
                  onChange={(e) => handleSearch(e.target.value)}
                  className="w-full bg-surface-container-low border border-outline-variant rounded-xl pl-9 pr-9 py-2 text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                {isSearching && (
                  <Loader2 size={14} className="absolute right-3 top-2.5 animate-spin text-primary" />
                )}
              </div>

              {searchResults.length > 0 && (
                <div className="bg-surface-container-low border border-outline-variant rounded-xl max-h-40 overflow-y-auto shadow-sm divide-y divide-outline-variant/60">
                  {searchResults.map((food) => (
                    <div
                      key={food.id ?? food.barcode ?? food.name}
                      onClick={() => addIngredientFromFood(food)}
                      className="p-2.5 hover:bg-surface-container-high/60 cursor-pointer flex justify-between items-center gap-2 text-xs transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-on-surface truncate">{food.name}</span>
                        {food.source === 'CREA_INRAN' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-primary/10 text-primary border border-primary/25 font-semibold shrink-0">
                            CREA Italia
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-on-surface-variant tabular-nums shrink-0">
                        {food.calories100g ?? food.kcalPer100g ?? 0} kcal/100g
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Tabella ingredienti selezionati */}
            <div className="space-y-2 mt-2">
              {ingredients.map((ing, idx) => (
                <div
                  key={`${ing.foodItemId}-${idx}`}
                  className="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2.5 rounded-xl bg-surface-container-low border border-outline-variant"
                >
                  <div className="w-full sm:w-auto sm:flex-1 flex items-center gap-1.5 min-w-0">
                    <span className="font-medium text-on-surface truncate">
                      {ing.name}
                    </span>
                    {ing.source === 'CREA_INRAN' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-primary/10 text-primary border border-primary/25 font-semibold shrink-0">
                        CREA Italia
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      value={ing.quantity}
                      onChange={(e) => updateIngredient(idx, 'quantity', Number(e.target.value))}
                      className="w-20 bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-center text-on-surface tabular-nums focus:outline-none focus:border-primary"
                    />
                    <select
                      value={ing.unit}
                      onChange={(e) => updateIngredient(idx, 'unit', e.target.value as IngredientRow['unit'])}
                      className="w-28 bg-surface-container border border-outline-variant rounded-xl px-2 py-1.5 text-on-surface focus:outline-none focus:border-primary"
                    >
                      <option value="g">grammi (g)</option>
                      <option value="ml">millilitri (ml)</option>
                      <option value="piece">pezzi</option>
                      <option value="serving">porzione</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => removeIngredient(idx)}
                      aria-label="Rimuovi ingrediente"
                      className="p-1.5 rounded-lg text-outline hover:text-error hover:bg-error-container/60 transition-colors cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-on-surface-variant mb-1.5 font-medium">Note o procedimento (opzionale)</label>
            <textarea
              rows={2}
              placeholder="es. Cuocere in forno a 180° per 25 minuti..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="pt-3 border-t border-outline-variant flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-xl font-medium transition-colors cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 bg-primary hover:bg-primary-container text-on-primary font-semibold rounded-xl transition-colors flex items-center gap-1.5 disabled:opacity-50 shadow-sm cursor-pointer"
            >
              {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
              Salva Ricetta
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CreateRecipeModal({ isOpen, onClose, onSuccess }: CreateRecipeModalProps) {
  if (!isOpen) return null;
  return <CreateRecipeDialog onClose={onClose} onSuccess={onSuccess} />;
}

