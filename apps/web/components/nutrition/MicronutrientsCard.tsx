'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Info,
  Leaf,
} from 'lucide-react';
import { useExperienceMode } from '../../lib/experience-mode-context';
import {
  CREA_CATALOG_ATTRIBUTION,
  type DailyMicronutrientItemSummary,
  type DailyMicronutrientSummary,
} from '../../lib/nutrition-types';

interface MicronutrientsCardProps {
  micronutrients?: DailyMicronutrientSummary | null;
}

type MicronutrientFilterTab = 'ALL' | 'VITAMIN' | 'MINERAL';

function formatMicroAmount(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Math.round(safe * 100) / 100;
  return String(rounded);
}

function getStatusPresentation(item: DailyMicronutrientItemSummary): {
  label: string;
  badgeClass: string;
  barClass: string;
  rowClass: string;
} {
  if (item.status === 'LIMIT_EXCEEDED') {
    return {
      label: 'Limite superato',
      badgeClass:
        'bg-tertiary-container text-on-tertiary-container border border-tertiary/40',
      barClass: 'bg-tertiary',
      rowClass: 'bg-tertiary-container/30 border-tertiary/40',
    };
  }

  if (item.isUpperLimit && item.status === 'ON_TRACK') {
    return {
      label: 'Vicino al limite',
      badgeClass:
        'bg-tertiary-container/60 text-on-tertiary-container border border-tertiary/30',
      barClass: 'bg-tertiary/75',
      rowClass: 'bg-surface-container border-outline-variant/80',
    };
  }

  if (item.status === 'OPTIMAL') {
    return {
      label: item.isUpperLimit ? 'Nei limiti' : 'Ottimale',
      badgeClass: 'bg-primary/15 text-primary border border-primary/25',
      barClass: 'bg-primary',
      rowClass: 'bg-surface-container border-outline-variant/80',
    };
  }

  if (item.status === 'ON_TRACK') {
    return {
      label: 'In linea',
      badgeClass:
        'bg-surface-container-high text-on-surface border border-outline-variant',
      barClass: 'bg-primary/65',
      rowClass: 'bg-surface-container border-outline-variant/80',
    };
  }

  return {
    label: 'Basso',
    badgeClass:
      'bg-surface-container-low text-on-surface-variant border border-outline-variant',
    barClass: 'bg-outline/45',
    rowClass: 'bg-surface-container border-outline-variant/80',
  };
}

function MicronutrientGroupSection({
  title,
  items,
}: {
  title: string;
  items: DailyMicronutrientItemSummary[];
}) {
  return (
    <div className="space-y-2.5">
      <h4 className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider px-0.5 tabular-nums">
        {title}
      </h4>
      <div className="space-y-2">
        {items.map((item) => {
          const presentation = getStatusPresentation(item);
          const barWidth = Math.min(100, Math.max(0, Math.round(item.percentOfRdi)));

          return (
            <div
              key={item.key}
              className={`rounded-xl border p-3 space-y-1.5 ${presentation.rowClass}`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  {item.status === 'LIMIT_EXCEEDED' && (
                    <AlertTriangle
                      size={13}
                      className="text-tertiary shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span className="font-medium text-on-surface truncate">
                    {item.labelIt}
                  </span>
                  {item.isUpperLimit && (
                    <span className="text-[10px] text-on-surface-variant shrink-0">
                      (max)
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="text-[11px] text-on-surface-variant">
                    <b className="text-on-surface">{formatMicroAmount(item.total)}</b> /{' '}
                    {formatMicroAmount(item.target)} {item.unit}
                  </span>
                  <span className="text-[11px] font-semibold text-on-surface w-9 text-right">
                    {item.percentOfRdi}%
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="flex-1 bg-surface-container-high rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${presentation.barClass}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${presentation.badgeClass}`}
                >
                  {presentation.label}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MicronutrientsCard({ micronutrients }: MicronutrientsCardProps) {
  const { isAdvanced } = useExperienceMode();
  const [activeTab, setActiveTab] = useState<MicronutrientFilterTab>('ALL');

  const { vitamins, minerals } = useMemo(() => {
    const list = micronutrients?.items ?? [];
    return {
      vitamins: list.filter((item) => item.group === 'VITAMIN'),
      minerals: list.filter((item) => item.group === 'MINERAL'),
    };
  }, [micronutrients?.items]);

  // STRICT PROGRESSIVE DISCLOSURE: non renderizzare mai nulla in modalità SIMPLE
  if (!isAdvanced) return null;
  if (!micronutrients || !Array.isArray(micronutrients.items)) return null;

  const showVitamins = activeTab === 'ALL' || activeTab === 'VITAMIN';
  const showMinerals = activeTab === 'ALL' || activeTab === 'MINERAL';

  return (
    <section
      aria-label="Dettaglio Micronutrienti"
      className="bg-surface-container-low border border-outline-variant rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col gap-4"
    >
      {/* Header + Completeness Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
            <Leaf size={17} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-on-surface">
              Micronutrienti Giornalieri
            </h3>
            <p className="text-[11px] text-on-surface-variant">
              Monitoraggio di vitamine e minerali essenziali rispetto ai fabbisogni di riferimento
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums self-start sm:self-auto shrink-0 ${
            micronutrients.isPartial
              ? 'bg-tertiary-container text-on-tertiary-container border border-tertiary/30'
              : 'bg-primary/10 text-primary border border-primary/25'
          }`}
        >
          <span>
            {micronutrients.trackedLogsCount} / {micronutrients.totalLogsCount} pasti con
            micronutrienti
          </span>
        </span>
      </div>

      {/* Nota calma per dati parziali */}
      {micronutrients.isPartial && (
        <div className="rounded-xl bg-tertiary-container/50 border border-tertiary/30 px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-on-tertiary-container">
          <Info size={14} className="text-tertiary shrink-0 mt-0.5" />
          <span className="leading-relaxed">
            Dati parziali ({micronutrients.completenessPct}% di copertura): alcuni alimenti o
            registrazioni rapide di oggi non includono il profilo completo dei micronutrienti.
          </span>
        </div>
      )}

      {/* Filtri rapidi per gruppo */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('ALL')}
          className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
            activeTab === 'ALL'
              ? 'bg-primary/15 text-primary border border-primary/30'
              : 'bg-surface-container text-on-surface-variant border border-outline-variant hover:text-on-surface'
          }`}
        >
          Tutti ({vitamins.length + minerals.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('VITAMIN')}
          className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
            activeTab === 'VITAMIN'
              ? 'bg-primary/15 text-primary border border-primary/30'
              : 'bg-surface-container text-on-surface-variant border border-outline-variant hover:text-on-surface'
          }`}
        >
          Vitamine ({vitamins.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('MINERAL')}
          className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
            activeTab === 'MINERAL'
              ? 'bg-primary/15 text-primary border border-primary/30'
              : 'bg-surface-container text-on-surface-variant border border-outline-variant hover:text-on-surface'
          }`}
        >
          Minerali ({minerals.length})
        </button>
      </div>

      {/* Layout a due colonne pulite (o singola colonna filtrata) */}
      <div
        className={`grid gap-4 ${
          activeTab === 'ALL' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {showVitamins && (
          <MicronutrientGroupSection
            title={`Vitamine (${vitamins.length})`}
            items={vitamins}
          />
        )}
        {showMinerals && (
          <MicronutrientGroupSection
            title={`Minerali (${minerals.length})`}
            items={minerals}
          />
        )}
      </div>

      {/* Attribution Footer CREA/INRAN */}
      <footer className="pt-3 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-variant">
        <span className="leading-relaxed">
          {CREA_CATALOG_ATTRIBUTION.organization} — {CREA_CATALOG_ATTRIBUTION.datasetTitle}
        </span>
        <a
          href={CREA_CATALOG_ATTRIBUTION.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-primary hover:underline font-medium shrink-0"
        >
          <span>Fonte CREA</span>
          <ExternalLink size={11} />
        </a>
      </footer>
    </section>
  );
}
