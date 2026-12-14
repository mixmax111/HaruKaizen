'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Droplets,
  Info,
  Loader2,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../../lib/api';
import { useExperienceMode } from '../../lib/experience-mode-context';
import {
  HYDRATION_LIMITS,
  HYDRATION_QUICK_PRESETS_ML,
  type HydrationLogEntry,
  type NutritionSummaryHydration,
} from '../../lib/nutrition-types';

interface HydrationCardProps {
  hydration?: NutritionSummaryHydration | null;
  selectedDate: string;
  onChanged: () => void;
}

function formatEntryTime(entry: HydrationLogEntry): string | null {
  const raw = entry.createdAt || entry.loggedAt;
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleTimeString('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function resolveHydrationLoggedAt(selectedDate: string): string {
  const candidate = new Date(`${selectedDate}T12:00:00Z`);
  if (Number.isNaN(candidate.getTime())) {
    return new Date().toISOString();
  }
  return candidate.toISOString();
}

export function HydrationCard({
  hydration,
  selectedDate,
  onChanged,
}: HydrationCardProps) {
  const { isAdvanced } = useExperienceMode();
  const [submittingPresetMl, setSubmittingPresetMl] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isMutatingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const entries = useMemo(() => hydration?.entries ?? [], [hydration?.entries]);

  const latestEntry = useMemo<HydrationLogEntry | null>(() => {
    if (entries.length === 0) return null;
    let latest = entries[entries.length - 1];
    let latestTs = new Date(latest.createdAt ?? latest.loggedAt).getTime();

    for (let i = entries.length - 2; i >= 0; i -= 1) {
      const candidate = entries[i];
      const ts = new Date(candidate.createdAt ?? candidate.loggedAt).getTime();
      if (Number.isFinite(ts) && (!Number.isFinite(latestTs) || ts > latestTs)) {
        latest = candidate;
        latestTs = ts;
      }
    }

    return latest;
  }, [entries]);

  const totalMl = Math.max(0, Math.round(hydration?.totalMl ?? 0));
  const targetMl = Math.max(
    HYDRATION_LIMITS.MIN_TARGET_ML,
    Math.round(hydration?.targetMl ?? HYDRATION_LIMITS.DEFAULT_TARGET_ML),
  );
  const remainingMl = Math.max(
    0,
    Math.round(hydration?.remainingMl ?? Math.max(0, targetMl - totalMl)),
  );
  const percentComplete = Math.min(
    100,
    Math.max(
      0,
      Math.round(hydration?.percentComplete ?? (totalMl / Math.max(1, targetMl)) * 100),
    ),
  );
  const isGoalReached = hydration?.isGoalReached ?? totalMl >= targetMl;
  const isMutating = submittingPresetMl !== null || deletingId !== null;

  const handleQuickAdd = async (amountMl: number) => {
    if (isMutatingRef.current) return;
    isMutatingRef.current = true;
    setSubmittingPresetMl(amountMl);
    setErrorMessage(null);

    try {
      await apiClient.post('/nutrition/hydration', {
        amountMl,
        loggedAt: resolveHydrationLoggedAt(selectedDate),
      });
      if (!isMountedRef.current) return;
      onChanged();
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setErrorMessage(
          getApiErrorMessage(err, "Errore durante la registrazione dell'idratazione."),
        );
      }
    } finally {
      isMutatingRef.current = false;
      if (isMountedRef.current) {
        setSubmittingPresetMl(null);
      }
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (isMutatingRef.current) return;
    isMutatingRef.current = true;
    setDeletingId(entryId);
    setErrorMessage(null);

    try {
      await apiClient.delete(`/nutrition/hydration/${entryId}`);
      if (!isMountedRef.current) return;
      onChanged();
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setErrorMessage(
          getApiErrorMessage(err, 'Impossibile rimuovere la registrazione di idratazione.'),
        );
      }
    } finally {
      isMutatingRef.current = false;
      if (isMountedRef.current) {
        setDeletingId(null);
      }
    }
  };

  return (
    <section
      aria-label="Idratazione quotidiana"
      className="bg-surface-container-low border border-outline-variant rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col gap-3.5"
    >
      {/* Header con icona acqua, stato obiettivo e totale */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
            <Droplets size={17} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-on-surface">Idratazione</h3>
              {isGoalReached ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary/15 text-primary border border-primary/25">
                  <CheckCircle2 size={12} />
                  <span>Obiettivo idratazione raggiunto</span>
                </span>
              ) : (
                <span className="text-[11px] text-on-surface-variant tabular-nums">
                  Mancano {remainingMl} ml
                </span>
              )}
            </div>
            <p className="text-[11px] text-on-surface-variant mt-0.5 tabular-nums">
              {percentComplete}% dell&apos;obiettivo giornaliero
              {hydration?.entriesCount
                ? ` • ${hydration.entriesCount} ${
                    hydration.entriesCount === 1 ? 'registrazione' : 'registrazioni'
                  }`
                : ''}
            </p>
          </div>
        </div>

        <div className="text-right tabular-nums shrink-0">
          <span className="text-lg sm:text-xl font-bold text-primary">{totalMl}</span>
          <span className="text-xs text-on-surface-variant ml-1">/ {targetMl} ml</span>
        </div>
      </div>

      {/* Barra di avanzamento */}
      <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
        <div
          className="bg-primary h-full rounded-full transition-all duration-300"
          style={{ width: `${percentComplete}%` }}
        />
      </div>

      {errorMessage && (
        <div className="p-2.5 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs">
          {errorMessage}
        </div>
      )}

      {/* Pulsanti rapidi + Undo ultima registrazione */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {HYDRATION_QUICK_PRESETS_ML.map((presetMl) => {
            const isThisSubmitting = submittingPresetMl === presetMl;
            return (
              <button
                key={presetMl}
                type="button"
                onClick={() => void handleQuickAdd(presetMl)}
                disabled={isMutating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-container hover:bg-primary hover:text-on-primary text-on-surface border border-outline-variant hover:border-primary text-xs font-semibold tabular-nums transition-colors cursor-pointer disabled:opacity-50"
              >
                {isThisSubmitting ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Plus size={13} />
                )}
                <span>+{presetMl} ml</span>
              </button>
            );
          })}
        </div>

        {latestEntry && (
          <button
            type="button"
            onClick={() => void handleDeleteEntry(latestEntry.id)}
            disabled={isMutating}
            aria-label={`Annulla ultima registrazione da ${latestEntry.amountMl} ml`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-[11px] font-medium text-on-surface-variant hover:text-on-surface tabular-nums transition-colors cursor-pointer disabled:opacity-50"
          >
            {deletingId === latestEntry.id ? (
              <Loader2 size={12} className="animate-spin text-primary" />
            ) : (
              <RotateCcw size={12} />
            )}
            <span>Annulla (+{latestEntry.amountMl} ml)</span>
          </button>
        )}
      </div>

      {/* Progressive Disclosure: dettagli giornalieri e spiegazione target solo in ADVANCED */}
      {isAdvanced && (
        <div className="pt-3 border-t border-outline-variant/60 space-y-2.5">
          <div className="flex items-start gap-2 text-[11px] text-on-surface-variant leading-relaxed">
            <Info size={13} className="text-primary shrink-0 mt-0.5" />
            <span>
              {hydration?.customTargetMl != null ? (
                <>
                  Obiettivo personalizzato attivo:{' '}
                  <b className="text-on-surface tabular-nums">{hydration.customTargetMl} ml</b>{' '}
                  (modificabile da &quot;Target&quot;).
                </>
              ) : (
                <>
                  Obiettivo automatico stimato su{' '}
                  <span className="tabular-nums">~35 ml/kg</span> di peso corporeo più
                  l&apos;eventuale bonus per gli allenamenti del giorno.
                </>
              )}
            </span>
          </div>

          {entries.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {entries.map((entry) => {
                const timeLabel = formatEntryTime(entry);
                const isDeletingThis = deletingId === entry.id;
                return (
                  <span
                    key={entry.id}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-surface-container border border-outline-variant text-[11px] text-on-surface tabular-nums"
                  >
                    <span className="font-semibold text-primary">+{entry.amountMl} ml</span>
                    {timeLabel && (
                      <span className="text-on-surface-variant">{timeLabel}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteEntry(entry.id)}
                      disabled={isMutating}
                      aria-label={`Rimuovi registrazione acqua da ${entry.amountMl} ml`}
                      title="Rimuovi registrazione"
                      className="p-0.5 rounded-full text-outline hover:text-error hover:bg-error-container/60 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isDeletingThis ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <X size={11} />
                      )}
                    </button>
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-on-surface-variant italic">
              Nessuna registrazione di acqua in questa giornata.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
