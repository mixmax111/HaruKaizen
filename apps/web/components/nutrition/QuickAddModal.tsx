'use client';

import React, { useState, useEffect } from 'react';
import { X, Zap, Loader2 } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../../lib/api';
import { useExperienceMode } from '../../lib/experience-mode-context';

interface QuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  mealSlots: Array<{ id: string; name: string }>;
  defaultMealSlotId?: string;
  onSuccess: () => void;
}

export function QuickAddModal({
  isOpen,
  onClose,
  mealSlots,
  defaultMealSlotId,
  onSuccess,
}: QuickAddModalProps) {
  const { isAdvanced } = useExperienceMode();
  const [name, setName] = useState('');
  const [calories, setCalories] = useState<string>('');
  const [protein, setProtein] = useState<string>('');
  const [carbs, setCarbs] = useState<string>('');
  const [fat, setFat] = useState<string>('');
  const [fiber, setFiber] = useState<string>('');
  const [selectedSlotId, setSelectedSlotId] = useState<string>(
    defaultMealSlotId || (mealSlots[0]?.id ?? '')
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calories || isNaN(Number(calories)) || Number(calories) <= 0) {
      setError('Inserisci un valore valido per le calorie.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await apiClient.post('/nutrition/logs', {
        entryType: 'QUICK_ADD',
        customFoodName: name.trim() || 'Registrazione Rapida',
        mealSlotId: selectedSlotId || undefined,
        quantityG: 1,
        caloriesConsumed: Number(calories),
        proteinConsumed: protein ? Number(protein) : 0,
        carbsConsumed: carbs ? Number(carbs) : 0,
        fatConsumed: fat ? Number(fat) : 0,
        fiberConsumed: fiber ? Number(fiber) : null,
        loggedAt: new Date().toISOString(),
      });

      setName('');
      setCalories('');
      setProtein('');
      setCarbs('');
      setFat('');
      setFiber('');
      onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore durante la registrazione rapida.'));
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
        className="relative w-full max-w-md bg-surface-container border border-outline-variant rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col gap-4 text-on-surface"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-outline-variant pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-tertiary-container text-on-tertiary-container rounded-xl">
              <Zap size={18} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-on-surface">Registrazione Rapida</h3>
              <p className="text-xs text-on-surface-variant">Inserisci calorie e macro al volo nel diario</p>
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

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="block text-on-surface-variant mb-1.5 font-medium">Descrizione o nome</label>
            <input
              type="text"
              placeholder="es. Pranzo di lavoro, Spuntino..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-on-surface-variant mb-1.5 font-medium">Calorie (kcal) *</label>
              <input
                type="number"
                required
                min="1"
                max="5000"
                placeholder="es. 450"
                value={calories}
                onChange={(e) => setCalories(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-semibold tabular-nums placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-on-surface-variant mb-1.5 font-medium">Pasto</label>
              <select
                value={selectedSlotId}
                onChange={(e) => setSelectedSlotId(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                {mealSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            className={`grid grid-cols-2 ${
              isAdvanced ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
            } gap-2.5 pt-1`}
          >
            <div>
              <label className="block text-on-surface-variant mb-1 text-[11px]">Proteine (g)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                placeholder="0"
                value={protein}
                onChange={(e) => setProtein(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5 text-center text-on-surface tabular-nums placeholder:text-outline focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-on-surface-variant mb-1 text-[11px]">Carboidrati (g)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                placeholder="0"
                value={carbs}
                onChange={(e) => setCarbs(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5 text-center text-on-surface tabular-nums placeholder:text-outline focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-on-surface-variant mb-1 text-[11px]">Grassi (g)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                placeholder="0"
                value={fat}
                onChange={(e) => setFat(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5 text-center text-on-surface tabular-nums placeholder:text-outline focus:outline-none focus:border-primary"
              />
            </div>
            {isAdvanced && (
              <div>
                <label className="block text-on-surface-variant mb-1 text-[11px]">Fibre (g)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  placeholder="0"
                  value={fiber}
                  onChange={(e) => setFiber(e.target.value)}
                  className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5 text-center text-on-surface tabular-nums placeholder:text-outline focus:outline-none focus:border-primary"
                />
              </div>
            )}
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
              {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}
              Registra
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

