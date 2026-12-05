'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Search,
  Plus,
  Loader2,
  Edit2,
  BookOpen,
  Apple,
} from 'lucide-react';
import { apiClient } from '../../lib/api';
import { useExperienceMode } from '../../lib/experience-mode-context';

interface LogFoodModalProps {
  isOpen: boolean;
  onClose: () => void;
  mealSlots: Array<{ id: string; name: string }>;
  defaultMealSlotId?: string;
  onSuccess: () => void;
}

export function LogFoodModal({
  isOpen,
  onClose,
  mealSlots,
  defaultMealSlotId,
  onSuccess,
}: LogFoodModalProps) {
  const { isAdvanced } = useExperienceMode();
  const [activeTab, setActiveTab] = useState<'FOOD' | 'RECIPES'>('FOOD');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [userRecipes, setUserRecipes] = useState<any[]>([]);
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedSlotId, setSelectedSlotId] = useState<string>(
    defaultMealSlotId || (mealSlots[0]?.id ?? '')
  );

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

  // Sincronizza selectedSlotId quando il modale si apre o cambiano gli slot/default
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setError(null);
      if (defaultMealSlotId && mealSlots.some((s) => s.id === defaultMealSlotId)) {
        setSelectedSlotId(defaultMealSlotId);
      } else {
        setSelectedSlotId((prev) =>
          prev && mealSlots.some((s) => s.id === prev)
            ? prev
            : mealSlots[0]?.id ?? ''
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, defaultMealSlotId, mealSlots]);

  // Carica le ricette dell'utente quando si apre la tab Ricette
  useEffect(() => {
    if (activeTab === 'RECIPES' && isOpen) {
      apiClient.get('/nutrition/recipes')
        .then((res) => {
          const payload = res.data?.data ?? res.data ?? [];
          setUserRecipes(Array.isArray(payload) ? payload : []);
        })
        .catch(() => {});
    }
  }, [activeTab, isOpen]);

  // Debounced search per alimenti (350ms)
  useEffect(() => {
    if (activeTab !== 'FOOD') return;
    if (!query.trim() || query.length < 2) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await apiClient.get(`/food/search?q=${encodeURIComponent(query)}`);
        setSearchResults(res.data.data || res.data || []);
      } catch (err) {
        // Ignore search errors
      } finally {
        setIsSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [query, activeTab]);

  if (!isOpen) return null;

  const handleSelectItem = (item: any) => {
    setSelectedItem(item);
    setIsEditingCow(false);
    if (activeTab === 'FOOD') {
      setEditCalories(item.calories100g ?? item.kcalPer100g ?? 0);
      setEditProtein(item.protein100g ?? item.proteinPer100g ?? 0);
      setEditCarbs(item.carbs100g ?? item.carbsPer100g ?? 0);
      setEditFat(item.fat100g ?? item.fatPer100g ?? 0);
      setEditFiber(item.fiber100g ?? item.fiberPer100g ?? '');
    }
  };

  const handleApplyCow = async () => {
    if (!selectedItem) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.put(`/food/${selectedItem.id}/cow`, {
        calories100g: Number(editCalories),
        protein100g: Number(editProtein),
        carbs100g: Number(editCarbs),
        fat100g: Number(editFat),
        fiber100g: editFiber !== '' ? Number(editFiber) : null,
      });
      const updated =
        res.data?.data?.data ??
        res.data?.data?.winner ??
        res.data?.data ??
        res.data;
      setSelectedItem(updated);
      setIsEditingCow(false);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Errore salvataggio modifica alimento.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLog = async () => {
    if (!selectedItem) return;
    setIsSubmitting(true);
    setError(null);

    try {
      if (activeTab === 'FOOD') {
        await apiClient.post('/nutrition/logs', {
          entryType: 'FOOD_ITEM',
          foodItemId: selectedItem.id,
          mealSlotId: selectedSlotId || undefined,
          quantityG: Number(quantityG),
          loggedAt: new Date().toISOString(),
        });
      } else {
        await apiClient.post('/nutrition/recipes/log', {
          recipeId: selectedItem.id,
          mealSlotId: selectedSlotId || undefined,
          portionType,
          portionValue: Number(portionValue),
          mode: isAdvanced ? recipeMode : 'SINGLE_ITEM',
          loggedAt: new Date().toISOString(),
        });
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Errore durante la registrazione nel diario.');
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
        {/* Header con tabs */}
        <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('FOOD');
                setSelectedItem(null);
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
                setActiveTab('RECIPES');
                setSelectedItem(null);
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

        {/* Ricerca per alimenti */}
        {activeTab === 'FOOD' && (
          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-3 text-outline" />
            <input
              type="text"
              placeholder="Cerca un alimento per nome o marca..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full bg-surface-container-low border border-outline-variant rounded-xl pl-10 pr-10 py-2.5 text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            {isSearching && (
              <Loader2 size={16} className="absolute right-3.5 top-3 animate-spin text-primary" />
            )}
          </div>
        )}

        {/* Lista Risultati Alimenti */}
        {activeTab === 'FOOD' && !selectedItem && (
          <div className="border border-outline-variant bg-surface-container-low rounded-xl divide-y divide-outline-variant/60 max-h-56 overflow-y-auto">
            {searchResults.length > 0 ? (
              searchResults.map((food) => (
                <div
                  key={food.id}
                  onClick={() => handleSelectItem(food)}
                  className="p-3 text-xs flex justify-between items-center gap-3 cursor-pointer hover:bg-surface-container-high/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-on-surface">{food.name}</span>
                      {food.isUserEdited && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-tertiary-container text-on-tertiary-container font-medium">
                          Modificato
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-on-surface-variant mt-0.5 truncate">
                      {food.brand || food.source || 'Catalogo'}
                    </p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <span className="font-semibold text-primary">
                      {food.calories100g ?? food.kcalPer100g} kcal
                    </span>
                    <p className="text-[11px] text-on-surface-variant">per 100g</p>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-6 text-center text-xs text-on-surface-variant">
                {query.length > 1 ? 'Nessun alimento trovato.' : 'Digita almeno 2 caratteri per cercare.'}
              </div>
            )}
          </div>
        )}

        {/* Lista Ricette */}
        {activeTab === 'RECIPES' && !selectedItem && (
          <div className="border border-outline-variant bg-surface-container-low rounded-xl divide-y divide-outline-variant/60 max-h-56 overflow-y-auto">
            {userRecipes.length > 0 ? (
              userRecipes.map((rec) => {
                const perServing = rec.calculation?.perServing ?? rec.perServing;
                const per100g = rec.calculation?.per100g ?? rec.per100g;
                const ingredientCount =
                  rec.ingredients?.length ??
                  rec.calculation?.ingredients?.length ??
                  rec._count?.ingredients ??
                  0;
                return (
                  <div
                    key={rec.id}
                    onClick={() => handleSelectItem(rec)}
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
        {selectedItem && activeTab === 'FOOD' && (
          <div className="bg-surface-container-low border border-primary/30 p-4 rounded-xl flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-primary">{selectedItem.name}</h4>
                <p className="text-xs text-on-surface-variant mt-0.5 tabular-nums">
                  P: {selectedItem.protein100g ?? selectedItem.proteinPer100g}g • C:{' '}
                  {selectedItem.carbs100g ?? selectedItem.carbsPer100g}g • G:{' '}
                  {selectedItem.fat100g ?? selectedItem.fatPer100g}g (per 100g)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingCow(!isEditingCow)}
                className="flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
              >
                <Edit2 size={12} /> Personalizza Valori
              </button>
            </div>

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
                  onChange={(e) => setSelectedSlotId(e.target.value)}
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
        {selectedItem && activeTab === 'RECIPES' && (() => {
          const selectedPerServing =
            selectedItem.calculation?.perServing ?? selectedItem.perServing;
          return (
          <div className="bg-surface-container-low border border-primary/30 p-4 rounded-xl flex flex-col gap-3 text-xs">
            <div>
              <h4 className="text-sm font-semibold text-primary">{selectedItem.name}</h4>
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
                  onChange={(e) => setPortionType(e.target.value as any)}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="SERVING">Numero Porzioni</option>
                  <option value="FRACTION">Frazione Ricetta (es. 0.5)</option>
                  {selectedItem.finishedWeightG && <option value="GRAMS">Grammi peso cotto</option>}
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
                  onChange={(e) => setSelectedSlotId(e.target.value)}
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
          {selectedItem ? (
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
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
            {selectedItem && (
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

