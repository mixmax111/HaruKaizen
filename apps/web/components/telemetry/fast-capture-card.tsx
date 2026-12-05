'use client';

import React, { useState } from 'react';
import { UtensilsCrossed, Plus } from 'lucide-react';

interface FastCaptureCardProps {
  onCommit?: (value: string) => void;
  onOpenModal?: () => void;
}

export function FastCaptureCard({ onCommit, onOpenModal }: FastCaptureCardProps) {
  const [inputVal, setInputVal] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputVal.trim();
    if (!trimmed) {
      if (onOpenModal) {
        onOpenModal();
      } else {
        onCommit?.('');
      }
      return;
    }
    onCommit?.(trimmed);
    setInputVal('');
  };

  return (
    <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 flex flex-col gap-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-tertiary-container border border-tertiary/25 flex items-center justify-center text-on-tertiary-container shrink-0">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-on-surface leading-tight">
              Annotazione rapida
            </h3>
            <p className="font-sans text-xs text-on-surface-variant">
              Registra subito un pasto o una ricetta
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          placeholder="Es. 150g yogurt greco, avena..."
          className="w-full h-9 px-3 rounded-xl bg-surface-container border border-outline-variant text-on-surface font-sans text-xs placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
        />
        <button
          type="submit"
          className="h-9 px-3.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-sans text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Aggiungi</span>
        </button>
      </form>
    </div>
  );
}
