'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppLayout } from '../../components/layout/app-layout';
import { apiClient, getApiErrorMessage, isCanceledError } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useExperienceMode } from '../../lib/experience-mode-context';
import type { NutritionSummaryData } from '../../lib/nutrition-types';
import {
  Apple,
  Plus,
  Utensils,
  UploadCloud,
  Sliders,
  LayoutGrid,
  ChefHat,
  Zap,
  Trash2,
  RotateCcw,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Copy,
  CheckCircle2,
  AlertCircle,
  X,
  Loader2,
} from 'lucide-react';
import { CalorieBalanceBanner } from '../../components/nutrition/CalorieBalanceBanner';
import { HydrationCard } from '../../components/nutrition/HydrationCard';
import { MicronutrientsCard } from '../../components/nutrition/MicronutrientsCard';
import { AdaptiveTdeeCard } from '../../components/nutrition/AdaptiveTdeeCard';
import { QuickAddModal } from '../../components/nutrition/QuickAddModal';
import { CreateRecipeModal } from '../../components/nutrition/CreateRecipeModal';
import { LogFoodModal } from '../../components/nutrition/LogFoodModal';
import { MealSlotsManagerModal } from '../../components/nutrition/MealSlotsManagerModal';
import { NutritionSettingsModal } from '../../components/nutrition/NutritionSettingsModal';
import { AdvancedFastCaptureModal } from '../../components/nutrition/AdvancedFastCaptureModal';
import { CsvPortabilityModal } from '../../components/portability/CsvPortabilityModal';
import { MedicalDisclaimerBanner } from '../../components/common/MedicalDisclaimerBanner';

interface ActionFeedback {
  type: 'success' | 'error';
  text: string;
}

interface CopyLogsResponse {
  copiedCount?: number;
  skippedCount?: number;
}

function getPreviousIsoDate(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().split('T')[0];
}

export default function NutritionPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { isAdvanced } = useExperienceMode();
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split('T')[0],
  );
  const [summary, setSummary] = useState<NutritionSummaryData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [adaptiveRefreshKey, setAdaptiveRefreshKey] = useState<number>(0);
  const [copyingTarget, setCopyingTarget] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<ActionFeedback | null>(null);

  const fetchAbortRef = useRef<AbortController | null>(null);
  const fetchSeqRef = useRef(0);

  // Modals state
  const [activeSlotForLog, setActiveSlotForLog] = useState<string | undefined>(undefined);
  const [isLogFoodOpen, setIsLogFoodOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isAiCaptureOpen, setIsAiCaptureOpen] = useState(false);
  const [isCreateRecipeOpen, setIsCreateRecipeOpen] = useState(false);
  const [isSlotsManagerOpen, setIsSlotsManagerOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isPortabilityModalOpen, setIsPortabilityModalOpen] = useState(false);

  const fetchNutrition = useCallback(
    async (dateOverride?: string) => {
      const targetDate = typeof dateOverride === 'string' ? dateOverride : selectedDate;
      if (fetchAbortRef.current) {
        fetchAbortRef.current.abort();
      }
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      const seq = ++fetchSeqRef.current;

      setIsLoading(true);
      try {
        const res = await apiClient.get(`/nutrition/summary?date=${targetDate}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== fetchSeqRef.current) return;
        const payload = (res.data?.data ?? res.data) as
          | (NutritionSummaryData & { error?: unknown })
          | null;
        if (payload && !payload.error && payload.consumed && payload.balance && payload.targets) {
          setSummary(payload);
        } else {
          setSummary(null);
        }
      } catch (err: unknown) {
        if (
          controller.signal.aborted ||
          seq !== fetchSeqRef.current ||
          isCanceledError(err)
        ) {
          return;
        }
        setSummary(null);
      } finally {
        if (!controller.signal.aborted && seq === fetchSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [selectedDate],
  );

  useEffect(() => {
    if (authLoading || !user) return;
    const timer = setTimeout(() => {
      void fetchNutrition(selectedDate);
    }, 0);
    return () => {
      clearTimeout(timer);
      if (fetchAbortRef.current) {
        fetchAbortRef.current.abort();
      }
    };
  }, [authLoading, user, selectedDate, fetchNutrition]);

  const handleNutritionChanged = useCallback(() => {
    void fetchNutrition();
    setAdaptiveRefreshKey((prev) => prev + 1);
  }, [fetchNutrition]);

  const changeDate = (days: number) => {
    const d = new Date(`${selectedDate}T00:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() + days);
    setSelectedDate(d.toISOString().split('T')[0]);
  };

  const handleDeleteLog = async (logId: string) => {
    if (!confirm('Rimuovere questa voce dal diario?')) return;
    try {
      await apiClient.delete(`/nutrition/logs/${logId}`);
      handleNutritionChanged();
    } catch (err: unknown) {
      setActionFeedback({
        type: 'error',
        text: getApiErrorMessage(err, "Errore durante l'eliminazione della voce."),
      });
    }
  };

  const handleRestoreOriginal = async (foodItemId: string) => {
    if (!confirm('Ripristinare i valori nutrizionali originali del provider?')) return;
    try {
      await apiClient.post(`/food/${foodItemId}/restore`);
      setActionFeedback({
        type: 'success',
        text: 'Valori originali ripristinati correttamente.',
      });
      handleNutritionChanged();
    } catch (err: unknown) {
      setActionFeedback({
        type: 'error',
        text: getApiErrorMessage(err, "Errore durante il ripristino dell'alimento originale."),
      });
    }
  };

  const handleCopyDayFromYesterday = async () => {
    const sourceDate = getPreviousIsoDate(selectedDate);
    setCopyingTarget('DAY');
    setActionFeedback(null);
    try {
      const res = await apiClient.post('/nutrition/logs/copy-day', {
        sourceDate,
        targetDate: selectedDate,
      });
      const payload = (res.data?.data ?? res.data) as CopyLogsResponse | undefined;
      const copiedCount = payload?.copiedCount;
      setActionFeedback({
        type: 'success',
        text:
          copiedCount === 0
            ? `Nessun alimento trovato per ieri (${sourceDate}) da copiare.`
            : typeof copiedCount === 'number'
            ? `Copiati ${copiedCount} ${copiedCount === 1 ? 'alimento' : 'alimenti'} da ieri (${sourceDate}).`
            : `Pasti copiati da ieri (${sourceDate}).`,
      });
      handleNutritionChanged();
    } catch (err: unknown) {
      setActionFeedback({
        type: 'error',
        text: getApiErrorMessage(err, 'Impossibile copiare i pasti del giorno precedente.'),
      });
    } finally {
      setCopyingTarget(null);
    }
  };

  const handleCopyMealFromYesterday = async (slotId: string, slotName: string) => {
    const sourceDate = getPreviousIsoDate(selectedDate);
    setCopyingTarget(slotId);
    setActionFeedback(null);
    try {
      const res = await apiClient.post('/nutrition/logs/copy-meal', {
        sourceDate,
        targetDate: selectedDate,
        sourceMealSlotId: slotId,
        targetMealSlotId: slotId,
      });
      const payload = (res.data?.data ?? res.data) as CopyLogsResponse | undefined;
      const copiedCount = payload?.copiedCount;
      setActionFeedback({
        type: 'success',
        text:
          copiedCount === 0
            ? `Nessun alimento in "${slotName}" nella giornata di ieri (${sourceDate}).`
            : typeof copiedCount === 'number'
            ? `Copiati ${copiedCount} ${copiedCount === 1 ? 'alimento' : 'alimenti'} in "${slotName}" da ieri.`
            : `"${slotName}" copiato da ieri.`,
      });
      handleNutritionChanged();
    } catch (err: unknown) {
      setActionFeedback({
        type: 'error',
        text: getApiErrorMessage(err, `Impossibile copiare "${slotName}" da ieri.`),
      });
    } finally {
      setCopyingTarget(null);
    }
  };

  const openLogForSlot = (slotId?: string) => {
    setActiveSlotForLog(slotId);
    setIsLogFoodOpen(true);
  };

  const openQuickAddForSlot = (slotId?: string) => {
    setActiveSlotForLog(slotId);
    setIsQuickAddOpen(true);
  };

  const openAiCaptureForSlot = (slotId?: string) => {
    setActiveSlotForLog(slotId);
    setIsAiCaptureOpen(true);
  };

  const mealSlotsList = (summary?.mealSlots || []).map((s) => ({
    id: s.id,
    name: s.name,
    slotOrder: s.slotOrder,
  }));

  return (
    <AppLayout breadcrumbs={['HaruKaizen', 'Nutrizione']}>
      <div className="flex flex-col gap-6 max-w-6xl mx-auto pb-12">
        <MedicalDisclaimerBanner />
        {/* Header con Navigazione Data e Azioni */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-on-surface flex items-center gap-2.5">
              <span>Nutrizione e Diario Pasti</span>
              <Apple size={22} className="text-primary shrink-0" />
            </h1>
            <p className="text-sm text-on-surface-variant mt-1">
              Monitora pasti, macronutrienti ed equilibrio energetico quotidiano con serenità
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Selettore Data */}
            <div className="flex items-center bg-surface-container-low border border-outline-variant rounded-xl px-2 py-1 text-xs text-on-surface shadow-sm">
              <button
                type="button"
                onClick={() => changeDate(-1)}
                className="p-1.5 rounded-lg text-on-surface-variant hover:text-primary hover:bg-surface-container transition-colors cursor-pointer"
                title="Giorno precedente"
                aria-label="Giorno precedente"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="font-semibold tabular-nums px-2 flex items-center gap-1.5">
                <Calendar size={13} className="text-on-surface-variant" />
                {selectedDate}
              </span>
              <button
                type="button"
                onClick={() => changeDate(1)}
                className="p-1.5 rounded-lg text-on-surface-variant hover:text-primary hover:bg-surface-container transition-colors cursor-pointer"
                title="Giorno successivo"
                aria-label="Giorno successivo"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* Pulsanti Azioni Principali */}
            <button
              type="button"
              onClick={() => openAiCaptureForSlot()}
              className="flex items-center gap-1.5 px-3 py-2 bg-tertiary-container hover:bg-tertiary/20 text-on-tertiary-container border border-tertiary/30 rounded-xl text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              title="Stima pasto con AI da testo o foto"
            >
              <Sparkles size={14} /> AI Testo / Foto
            </button>

            <button
              type="button"
              onClick={() => void handleCopyDayFromYesterday()}
              disabled={copyingTarget !== null}
              className="flex items-center gap-1.5 px-3 py-2 bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant rounded-xl text-xs font-semibold transition-colors shadow-sm cursor-pointer disabled:opacity-50"
              title="Copia tutti i pasti di ieri in questa giornata"
            >
              {copyingTarget === 'DAY' ? (
                <Loader2 size={14} className="animate-spin text-primary" />
              ) : (
                <Copy size={14} className="text-primary" />
              )}
              <span>Copia giorno da ieri</span>
            </button>

            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant rounded-xl text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              title="Target e Formula Calorie"
            >
              <Sliders size={14} className="text-primary" /> Target
            </button>

            <button
              type="button"
              onClick={() => setIsSlotsManagerOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant rounded-xl text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              title="Personalizza Pasti e Slot"
            >
              <LayoutGrid size={14} className="text-primary" /> Pasti
            </button>

            <button
              type="button"
              onClick={() => setIsCreateRecipeOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant rounded-xl text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              title="Crea Nuova Ricetta"
            >
              <ChefHat size={14} className="text-tertiary" /> Ricetta
            </button>

            {isAdvanced && (
              <button
                type="button"
                onClick={() => setIsPortabilityModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant rounded-xl text-xs font-semibold transition-colors shadow-sm cursor-pointer"
                title="Importa o Esporta CSV"
              >
                <UploadCloud size={14} className="text-primary" /> Importa / Esporta
              </button>
            )}
          </div>
        </div>

        {/* Feedback non bloccante */}
        {actionFeedback && (
          <div
            role="status"
            className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              actionFeedback.type === 'success'
                ? 'bg-primary/10 border-primary/25 text-primary'
                : 'bg-error-container border-error/30 text-on-error-container'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              {actionFeedback.type === 'success' ? (
                <CheckCircle2 size={15} className="shrink-0" />
              ) : (
                <AlertCircle size={15} className="shrink-0" />
              )}
              <span>{actionFeedback.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              aria-label="Chiudi avviso"
              className="p-1 rounded-lg hover:bg-surface-container/60 transition-colors cursor-pointer shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Banner Bilancio Energetico */}
        <CalorieBalanceBanner summary={summary} />

        {/* Idratazione Quotidiana (leggera in SIMPLE, estesa in ADVANCED) */}
        <HydrationCard
          hydration={summary?.hydration}
          selectedDate={selectedDate}
          onChanged={() => {
            void fetchNutrition();
          }}
        />

        {/* Adaptive TDEE V2 & EWMA Weight Trend */}
        <AdaptiveTdeeCard
          refreshKey={adaptiveRefreshKey}
          onTargetsUpdated={() => {
            void fetchNutrition();
          }}
        />

        {/* Sezione Pasti e Registrazioni Raggruppati per MealSlot */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider flex items-center gap-2">
              <Utensils size={15} className="text-primary" />
              Diario dei Pasti
            </h2>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openQuickAddForSlot()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-tertiary-container hover:bg-tertiary/20 text-on-tertiary-container border border-tertiary/30 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Zap size={14} /> Aggiunta Rapida
              </button>
              <button
                type="button"
                onClick={() => openLogForSlot()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              >
                <Plus size={15} /> Aggiungi Alimento
              </button>
            </div>
          </div>

          {/* Render degli Slot */}
          {summary?.mealSlots && summary.mealSlots.length > 0 ? (
            summary.mealSlots.map((slot) => (
              <div
                key={slot.id}
                className="bg-surface-container-low border border-outline-variant rounded-2xl p-4 sm:p-5 flex flex-col gap-3 shadow-sm"
              >
                {/* Header dello Slot */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/70 pb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" />
                    <h3 className="text-sm font-semibold text-on-surface truncate">{slot.name}</h3>
                    <span className="text-xs text-on-surface-variant tabular-nums shrink-0">
                      ({slot.logs?.length || 0} {slot.logs?.length === 1 ? 'alimento' : 'alimenti'})
                    </span>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {/* Subtotali macro slot */}
                    <div className="text-right text-xs tabular-nums">
                      <span className="font-semibold text-primary mr-2">
                        {Math.round(slot.totals.calories)} kcal
                      </span>
                      <span className="text-[11px] text-on-surface-variant hidden sm:inline">
                        P: {Math.round(slot.totals.protein * 10) / 10}g • C:{' '}
                        {Math.round(slot.totals.carbs * 10) / 10}g • G:{' '}
                        {Math.round(slot.totals.fat * 10) / 10}g
                      </span>
                    </div>

                    {/* Azioni rapide per questo slot */}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleCopyMealFromYesterday(slot.id, slot.name)}
                        disabled={copyingTarget !== null}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-on-surface-variant hover:text-primary hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-50"
                        title={`Copia ${slot.name} da ieri`}
                        aria-label={`Copia ${slot.name} da ieri`}
                      >
                        {copyingTarget === slot.id ? (
                          <Loader2 size={13} className="animate-spin text-primary" />
                        ) : (
                          <Copy size={13} />
                        )}
                        <span className="hidden md:inline">Copia da ieri</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openQuickAddForSlot(slot.id)}
                        className="p-1.5 rounded-lg text-on-tertiary-container hover:bg-tertiary-container transition-colors cursor-pointer"
                        title={`Aggiunta rapida in ${slot.name}`}
                        aria-label={`Aggiunta rapida in ${slot.name}`}
                      >
                        <Zap size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => openLogForSlot(slot.id)}
                        className="p-1.5 rounded-lg text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                        title={`Aggiungi alimento in ${slot.name}`}
                        aria-label={`Aggiungi alimento in ${slot.name}`}
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Voci registrate in questo slot */}
                {slot.logs && slot.logs.length > 0 ? (
                  <div className="divide-y divide-outline-variant/60">
                    {slot.logs.map((log) => {
                      const isEdited = log.foodItem?.isUserEdited;
                      const hasOriginal = Boolean(log.foodItem?.basedOnId);
                      const restoreFoodId = log.foodItemId ?? log.foodItem?.id;
                      const displayName =
                        log.entryType === 'RECIPE'
                          ? log.recipeNameSnapshot || log.recipe?.name || 'Ricetta'
                          : log.entryType === 'QUICK_ADD'
                          ? log.customFoodName || 'Registrazione Rapida'
                          : log.foodItem?.name || log.customFoodName || 'Alimento';

                      return (
                        <div
                          key={log.id}
                          className="py-2.5 flex items-start sm:items-center justify-between gap-3 text-xs group"
                        >
                          <div className="flex-1 min-w-0 pr-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-on-surface">{displayName}</span>
                              {log.entryType === 'RECIPE' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] bg-secondary-container text-on-secondary-container font-semibold">
                                  Ricetta
                                </span>
                              )}
                              {log.entryType === 'QUICK_ADD' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] bg-tertiary-container text-on-tertiary-container font-semibold">
                                  Rapido
                                </span>
                              )}
                              {isEdited && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] bg-primary/10 text-primary font-medium">
                                  Modificato
                                </span>
                              )}
                              {hasOriginal && restoreFoodId && (
                                <button
                                  type="button"
                                  onClick={() => void handleRestoreOriginal(restoreFoodId)}
                                  className="text-[11px] text-on-surface-variant hover:text-on-surface flex items-center gap-1 underline cursor-pointer"
                                  title="Ripristina i valori originali dell'alimento"
                                >
                                  <RotateCcw size={10} /> Ripristina originale
                                </button>
                              )}
                            </div>
                            <span className="text-[11px] text-on-surface-variant tabular-nums">
                              {log.entryType === 'QUICK_ADD' ? '1 porzione' : `${log.quantityG}g`}
                              {log.foodItem?.brand ? ` • ${log.foodItem.brand}` : ''}
                            </span>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <div className="text-right tabular-nums">
                              <span className="font-semibold text-primary">
                                {log.caloriesConsumed} kcal
                              </span>
                              <p className="text-[11px] text-on-surface-variant">
                                P: {log.proteinConsumed}g • C: {log.carbsConsumed}g • G: {log.fatConsumed}g
                                {isAdvanced &&
                                  (log.fiberConsumed !== null && log.fiberConsumed !== undefined
                                    ? ` • Fib: ${log.fiberConsumed}g`
                                    : ' • Fib: n.d.')}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => void handleDeleteLog(log.id)}
                              className="p-1.5 rounded-lg text-outline hover:text-error hover:bg-error-container/60 transition-colors cursor-pointer"
                              title="Elimina voce"
                              aria-label="Elimina voce"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-on-surface-variant py-3 text-center italic">
                    Nessun alimento registrato in questo pasto.
                  </p>
                )}
              </div>
            ))
          ) : isLoading ? (
            <div className="p-8 text-center bg-surface-container-low border border-outline-variant rounded-2xl text-on-surface-variant text-xs animate-pulse shadow-sm">
              Caricamento diario nutrizionale...
            </div>
          ) : (
            <div className="p-8 text-center bg-surface-container-low border border-outline-variant rounded-2xl text-on-surface-variant text-xs shadow-sm">
              Nessun pasto configurato. Clicca su &quot;Pasti&quot; in alto a destra per organizzare gli orari della giornata.
            </div>
          )}

          {/* Voci non assegnate a uno slot specifico (se presenti) */}
          {summary?.unassignedLogs && summary.unassignedLogs.length > 0 && (
            <div className="bg-surface-container-low border border-tertiary/40 rounded-2xl p-5 flex flex-col gap-3 shadow-sm">
              <h3 className="text-xs font-semibold text-on-tertiary-container uppercase tracking-wider">
                Voci non assegnate a un pasto
              </h3>
              <div className="divide-y divide-outline-variant/60">
                {summary.unassignedLogs.map((log) => (
                  <div key={log.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <span className="text-on-surface">
                      {log.foodItem?.name || log.customFoodName}{' '}
                      <span className="text-on-surface-variant tabular-nums">({log.quantityG}g)</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-primary font-semibold tabular-nums">{log.caloriesConsumed} kcal</span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLog(log.id)}
                        className="p-1 rounded-lg text-outline hover:text-error hover:bg-error-container/60 transition-colors cursor-pointer"
                        aria-label="Elimina voce"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Micronutrienti Giornalieri (Strict Progressive Disclosure: ADVANCED only) */}
        <MicronutrientsCard micronutrients={summary?.micronutrients} />

        {/* Modali Gestione */}
        <LogFoodModal
          isOpen={isLogFoodOpen}
          onClose={() => setIsLogFoodOpen(false)}
          mealSlots={mealSlotsList}
          defaultMealSlotId={activeSlotForLog}
          targetDate={selectedDate}
          onSuccess={handleNutritionChanged}
          onOpenAiCapture={() => {
            setIsLogFoodOpen(false);
            setIsAiCaptureOpen(true);
          }}
        />

        <AdvancedFastCaptureModal
          isOpen={isAiCaptureOpen}
          onClose={() => setIsAiCaptureOpen(false)}
          initialTab="ai"
          mealSlots={mealSlotsList}
          defaultMealSlotId={activeSlotForLog}
          targetDate={selectedDate}
          onSuccess={(msg) => {
            setActionFeedback({ type: 'success', text: msg });
            handleNutritionChanged();
          }}
        />

        <QuickAddModal
          isOpen={isQuickAddOpen}
          onClose={() => setIsQuickAddOpen(false)}
          mealSlots={mealSlotsList}
          defaultMealSlotId={activeSlotForLog}
          onSuccess={handleNutritionChanged}
        />

        <CreateRecipeModal
          isOpen={isCreateRecipeOpen}
          onClose={() => setIsCreateRecipeOpen(false)}
          onSuccess={handleNutritionChanged}
        />

        <MealSlotsManagerModal
          isOpen={isSlotsManagerOpen}
          onClose={() => setIsSlotsManagerOpen(false)}
          mealSlots={mealSlotsList}
          onSuccess={handleNutritionChanged}
        />

        <NutritionSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          onSuccess={handleNutritionChanged}
        />

        {isAdvanced && (
          <CsvPortabilityModal
            isOpen={isPortabilityModalOpen}
            onClose={() => setIsPortabilityModalOpen(false)}
            initialTarget="NUTRITION_LOGS"
            onSuccess={handleNutritionChanged}
          />
        )}
      </div>
    </AppLayout>
  );
}

