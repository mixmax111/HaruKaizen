'use client';

import React, { useState } from 'react';
import { X, LayoutGrid, Plus, Trash2, Edit2 } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../../lib/api';

interface MealSlotSummaryItem {
  id: string;
  name: string;
  slotOrder: number;
}

interface MealSlotsManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  mealSlots: MealSlotSummaryItem[];
  onSuccess: () => void;
}

export function MealSlotsManagerModal({
  isOpen,
  onClose,
  mealSlots,
  onSuccess,
}: MealSlotsManagerModalProps) {
  const [newSlotName, setNewSlotName] = useState('');
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [deleteCandidate, setDeleteCandidate] = useState<MealSlotSummaryItem | null>(null);
  const [reassignSlotId, setReassignSlotId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSlotName.trim()) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await apiClient.post('/nutrition/meal-slots', {
        name: newSlotName.trim(),
        slotOrder: mealSlots.length + 1,
      });
      setNewSlotName('');
      onSuccess();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore creazione slot.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdate = async (id: string) => {
    if (!editName.trim()) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await apiClient.put(`/nutrition/meal-slots/${id}`, {
        name: editName.trim(),
      });
      setEditingSlotId(null);
      onSuccess();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore aggiornamento slot.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteCandidate) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await apiClient.delete(`/nutrition/meal-slots/${deleteCandidate.id}`, {
        data: {
          fallbackMealSlotId: reassignSlotId || undefined,
        },
      });
      setDeleteCandidate(null);
      onSuccess();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore eliminazione slot.'));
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
            <div className="p-2 bg-primary/10 text-primary rounded-xl">
              <LayoutGrid size={18} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-on-surface">Gestione Pasti</h3>
              <p className="text-xs text-on-surface-variant">Personalizza i pasti della tua giornata</p>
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

        {/* Lista degli slot correnti */}
        <div className="divide-y divide-outline-variant/60 border border-outline-variant bg-surface-container-low rounded-xl overflow-hidden max-h-56 overflow-y-auto">
          {mealSlots.map((slot) => (
            <div key={slot.id} className="p-3 flex items-center justify-between gap-2 text-xs">
              {editingSlotId === slot.id ? (
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="flex-1 bg-surface-container border border-outline-variant rounded-xl px-2.5 py-1.5 text-on-surface text-xs focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={() => handleUpdate(slot.id)}
                    className="px-2.5 py-1.5 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Salva
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingSlotId(null)}
                    className="px-2.5 py-1.5 bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-xl text-xs transition-colors cursor-pointer"
                  >
                    Annulla
                  </button>
                </div>
              ) : (
                <>
                  <span className="font-medium text-on-surface">{slot.name}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSlotId(slot.id);
                        setEditName(slot.name);
                      }}
                      aria-label={`Modifica ${slot.name}`}
                      className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
                    >
                      <Edit2 size={13} />
                    </button>
                    {mealSlots.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteCandidate(slot);
                          const other = mealSlots.find((s) => s.id !== slot.id);
                          setReassignSlotId(other?.id || '');
                        }}
                        aria-label={`Elimina ${slot.name}`}
                        className="p-1.5 rounded-lg text-outline hover:text-error hover:bg-error-container/60 transition-colors cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>

        {/* Modale conferma eliminazione con riassegnazione */}
        {deleteCandidate && (
          <div className="p-3.5 rounded-xl bg-error-container/60 border border-error/30 space-y-2.5 text-xs">
            <span className="font-semibold text-on-error-container block">
              Eliminare il pasto &quot;{deleteCandidate.name}&quot;?
            </span>
            <p className="text-[11px] text-on-error-container/90">
              Scegli dove spostare gli alimenti già registrati per non perderli:
            </p>
            <select
              value={reassignSlotId}
              onChange={(e) => setReassignSlotId(e.target.value)}
              className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-xs text-on-surface focus:outline-none focus:border-primary"
            >
              {mealSlots
                .filter((s) => s.id !== deleteCandidate.id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    Sposta in: {s.name}
                  </option>
                ))}
            </select>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteCandidate(null)}
                className="px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-on-surface text-xs transition-colors cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isSubmitting}
                className="px-3 py-1.5 rounded-xl bg-error hover:bg-error/90 text-on-error font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                Conferma Eliminazione
              </button>
            </div>
          </div>
        )}

        {/* Creazione nuovo slot */}
        <form onSubmit={handleCreate} className="flex gap-2">
          <input
            type="text"
            placeholder="Nuovo pasto (es. Spuntino serale)..."
            value={newSlotName}
            onChange={(e) => setNewSlotName(e.target.value)}
            className="flex-1 bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-xs text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="submit"
            disabled={isSubmitting || !newSlotName.trim()}
            className="px-3.5 py-2 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold transition-colors flex items-center gap-1 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Plus size={14} /> Aggiungi
          </button>
        </form>

        <div className="pt-2 border-t border-outline-variant flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-xl text-xs font-medium transition-colors cursor-pointer"
          >
            Chiudi
          </button>
        </div>
      </div>
    </div>
  );
}

