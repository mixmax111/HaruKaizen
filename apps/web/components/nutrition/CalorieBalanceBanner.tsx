'use client';

import React from 'react';
import {
  AlertTriangle,
  Info,
  Flame,
  ShieldAlert,
  Sparkles,
  Activity,
  Dumbbell,
  Leaf,
} from 'lucide-react';
import { useExperienceMode } from '../../lib/experience-mode-context';
import type { NutritionSummaryData } from '../../lib/nutrition-types';

interface CalorieBalanceBannerProps {
  summary: NutritionSummaryData | null;
}

export function CalorieBalanceBanner({ summary }: CalorieBalanceBannerProps) {
  const { isAdvanced } = useExperienceMode();
  if (!summary || !summary.consumed || !summary.targets || !summary.balance) return null;

  const { consumed, burnedCalories = 0, targets, balance } = summary;

  const netBalance =
    balance.netEstimatedBalance !== undefined
      ? balance.netEstimatedBalance
      : balance.estimatedNetBalance ?? null;
  const isHidden =
    balance.isBalanceHidden !== undefined
      ? balance.isBalanceHidden
      : Boolean(balance.isNetBalanceHidden);
  const recoveredBurned =
    balance.recoveredBurnedCalories !== undefined
      ? balance.recoveredBurnedCalories
      : balance.burnedCaloriesRecovered ?? 0;

  // Calcolo percentuali macro rispetto ai target
  const pPct =
    (targets.proteinG ?? 0) > 0
      ? Math.min(100, Math.round(((consumed.protein ?? 0) / targets.proteinG) * 100))
      : 0;
  const cPct =
    (targets.carbsG ?? 0) > 0
      ? Math.min(100, Math.round(((consumed.carbs ?? 0) / targets.carbsG) * 100))
      : 0;
  const fPct =
    (targets.fatG ?? 0) > 0
      ? Math.min(100, Math.round(((consumed.fat ?? 0) / targets.fatG) * 100))
      : 0;
  const fibPct =
    (targets.fiberG ?? 0) > 0
      ? Math.min(100, Math.round(((consumed.fiber ?? 0) / targets.fiberG) * 100))
      : 0;

  const modeLabel = targets.targetMode === 'AUTO' ? 'Automatico' : 'Manuale';
  const goalLabel =
    targets.goalType === 'CUT'
      ? 'Deficit'
      : targets.goalType === 'BULK'
      ? 'Surplus'
      : 'Mantenimento';

  const dayTypeDelta = Math.round(
    targets.calorieDeltaKcal ?? targets.dayTypeCalorieDeltaKcal ?? 0,
  );
  const dayTypeDeltaText = `${dayTypeDelta >= 0 ? '+' : ''}${dayTypeDelta} kcal`;
  const isWorkoutDay = targets.dayType === 'WORKOUT';
  const baselineKcal = targets.baselineCalories ?? targets.baseTargetCalories;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Disclaimer informativo + Badge Stato V2/V3 */}
      <div className="bg-surface-container border border-outline-variant rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-on-surface-variant">
        <span className="flex items-start sm:items-center gap-2">
          <Info size={14} className="text-outline shrink-0 mt-0.5 sm:mt-0" />
          <span>
            {targets.clinicalDisclaimer ||
              'HaruKaizen non fornisce pareri medici e non sostituisce un medico, un dietista o un nutrizionista qualificato.'}
          </span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-start sm:self-auto">
          {targets.adaptiveTdeeActive && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container border border-tertiary/30">
              <Activity size={11} />
              <span>TDEE Adattivo attivo</span>
            </span>
          )}
          {targets.isDayTypeModulated && (
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full tabular-nums ${
                isWorkoutDay
                  ? 'bg-primary/15 text-primary border border-primary/25'
                  : 'bg-secondary-container text-on-secondary-container border border-secondary/30'
              }`}
            >
              {isWorkoutDay ? <Dumbbell size={11} /> : <Leaf size={11} />}
              <span>
                {isWorkoutDay
                  ? `Giorno Allenamento (${dayTypeDeltaText})`
                  : `Giorno Riposo (${dayTypeDeltaText})`}
              </span>
            </span>
          )}
          {targets.targetMode === 'MANUAL' &&
            (targets.calories ?? 0) > 0 &&
            (targets.calories ?? 0) < 1200 && (
              <span
                data-testid="manual-under-floor-badge"
                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container border border-tertiary/35"
              >
                <AlertTriangle size={11} />
                <span>Sotto soglia consigliata</span>
              </span>
            )}
          {targets.targetMode === 'MANUAL' &&
            (targets.calories ?? 0) >= 1200 &&
            (targets.advisoryWarnings || []).some((w) => w.includes('minimo di sicurezza')) && (
              <span
                data-testid="manual-under-floor-badge"
                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container border border-tertiary/35"
              >
                <AlertTriangle size={11} />
                <span>Sotto soglia consigliata</span>
              </span>
            )}
          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant text-on-surface-variant">
            {isAdvanced ? `${modeLabel} • ${goalLabel}` : goalLabel}
          </span>
        </div>
      </div>

      {/* Avviso Pavimento Calorico */}
      {targets.floorAdjustmentApplied && (
        <div className="bg-tertiary-container border border-tertiary/40 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-on-tertiary-container">
          <AlertTriangle size={16} className="text-tertiary shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Soglia calorica minima applicata</p>
            <p className="opacity-90 text-[11px] mt-0.5 leading-relaxed">
              Il target calorico giornaliero è stato regolato per rispettare il fabbisogno minimo di sicurezza
              (<span className="tabular-nums">1200 kcal</span> F / <span className="tabular-nums">1500 kcal</span> M) e tutelare il metabolismo.
            </p>
          </div>
        </div>
      )}

      {/* Avvisi del motore target */}
      {targets.advisoryWarnings && targets.advisoryWarnings.length > 0 && (
        <div className="bg-secondary-container border border-secondary/40 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-on-secondary-container">
          <ShieldAlert size={16} className="text-secondary shrink-0 mt-0.5" />
          <div className="space-y-1">
            {targets.advisoryWarnings.map((warn, i) => (
              <p key={i} className="text-[11px] leading-relaxed">
                {warn}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Griglia KPI Bilancio Energetico */}
      <div
        className={`grid gap-3 ${
          isAdvanced ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'
        }`}
      >
        {/* Card 1: Target Effettivo */}
        <div className="bg-surface-container-low border border-outline-variant p-4 rounded-2xl flex flex-col justify-between shadow-sm">
          <span className="text-on-surface-variant text-xs font-medium flex items-center justify-between gap-2">
            <span>Target Effettivo</span>
            <Sparkles size={14} className="text-primary shrink-0" />
          </span>
          <div className="mt-2 tabular-nums">
            <span className="text-xl sm:text-2xl font-bold text-on-surface">
              {balance.effectiveTargetCalories ?? targets.calories ?? 0}
            </span>
            <span className="text-on-surface-variant text-xs ml-1">kcal</span>
          </div>
          <span className="text-[11px] text-on-surface-variant mt-1 tabular-nums">
            {isAdvanced
              ? balance.calorieBalanceMode === 'ACTIVE'
                ? `Base ${targets.calories} + ${recoveredBurned} rec`
                : targets.isDayTypeModulated && baselineKcal
                ? `Base ${baselineKcal} kcal • ${isWorkoutDay ? 'Allenamento' : 'Riposo'}`
                : 'Modalità semplice'
              : `Obiettivo: ${goalLabel}`}
          </span>
        </div>

        {/* Card 2: Calorie Consumate */}
        <div className="bg-surface-container-low border border-outline-variant p-4 rounded-2xl flex flex-col justify-between shadow-sm">
          <span className="text-on-surface-variant text-xs font-medium flex items-center justify-between gap-2">
            <span>Consumate</span>
            <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
          </span>
          <div className="mt-2 tabular-nums">
            <span className="text-xl sm:text-2xl font-bold text-primary">{consumed.calories ?? 0}</span>
            <span className="text-on-surface-variant text-xs ml-1">kcal</span>
          </div>
          <div className="w-full bg-surface-container-high rounded-full h-1.5 mt-2 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                (consumed.calories ?? 0) > (balance.effectiveTargetCalories ?? targets.calories ?? 0)
                  ? 'bg-tertiary'
                  : 'bg-primary'
              }`}
              style={{
                width: `${Math.min(100, Math.round(((consumed.calories ?? 0) / Math.max(1, balance.effectiveTargetCalories ?? targets.calories ?? 1)) * 100))}%`,
              }}
            />
          </div>
        </div>

        {/* Card 3: Calorie Bruciate */}
        <div className="bg-surface-container-low border border-outline-variant p-4 rounded-2xl flex flex-col justify-between shadow-sm">
          <span className="text-on-surface-variant text-xs font-medium flex items-center justify-between gap-2">
            <span>Attività</span>
            <Flame size={14} className="text-tertiary shrink-0" />
          </span>
          <div className="mt-2 tabular-nums">
            <span className="text-xl sm:text-2xl font-bold text-on-tertiary-container">{burnedCalories ?? 0}</span>
            <span className="text-on-surface-variant text-xs ml-1">kcal</span>
          </div>
          <span className="text-[11px] text-on-surface-variant mt-1 tabular-nums">
            {isAdvanced
              ? balance.calorieBalanceMode === 'SIMPLE'
                ? 'Già incluse nel fabbisogno'
                : `Recupero: +${recoveredBurned} kcal`
              : 'Energia da allenamento'}
          </span>
        </div>

        {/* Card 4: Bilancio Netto Stimato (Avanzata) */}
        {isAdvanced && (
          <div className="bg-surface-container-low border border-outline-variant p-4 rounded-2xl flex flex-col justify-between shadow-sm">
            <span className="text-on-surface-variant text-xs font-medium flex items-center justify-between gap-2">
              <span>Bilancio Stimato</span>
              <Activity size={14} className="text-primary shrink-0" />
            </span>
            <div className="mt-2">
              {isHidden ? (
                <div>
                  <span className="text-sm font-medium text-on-surface-variant italic">Non applicabile</span>
                  <p className="text-[11px] text-on-surface-variant mt-0.5 leading-tight">
                    {balance.hiddenReason || 'Nascosto per tutela fisiologica'}
                  </p>
                </div>
              ) : (
                <div className="tabular-nums">
                  <span
                    className={`text-xl sm:text-2xl font-bold ${
                      (netBalance ?? 0) <= 0 ? 'text-primary' : 'text-on-tertiary-container'
                    }`}
                  >
                    {(netBalance ?? 0) > 0 ? `+${netBalance}` : netBalance}
                  </span>
                  <span className="text-on-surface-variant text-xs ml-1">kcal</span>
                </div>
              )}
            </div>
            {!isHidden && (
              <span className="text-[11px] text-on-surface-variant mt-1">
                {(netBalance ?? 0) < 0 ? 'In deficit energetico' : 'In surplus o pareggio'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Ripartizione Macronutrienti & Fibre */}
      <div className="bg-surface-container-low border border-outline-variant p-4 sm:p-5 rounded-2xl shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
          <h4 className="text-xs font-semibold text-on-surface uppercase tracking-wider">
            {isAdvanced ? 'Macronutrienti e Fibre' : 'Macronutrienti'}
          </h4>
          {isAdvanced && consumed.isFiberIncomplete && (
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-tertiary-container text-on-tertiary-container border border-tertiary/30 tabular-nums">
              Fibre parziali: {consumed.fiberDisplay}
            </span>
          )}
        </div>

        <div
          className={`grid gap-4 text-xs ${
            isAdvanced ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'
          }`}
        >
          {/* Proteine */}
          <div>
            <div className="flex justify-between text-on-surface-variant mb-1.5">
              <span className="font-medium text-on-surface">Proteine</span>
              <span className="tabular-nums">
                <b className="text-on-surface">{consumed.protein}g</b> / {targets.proteinG}g
              </span>
            </div>
            <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
              <div className="bg-primary h-full rounded-full transition-all" style={{ width: `${pPct}%` }} />
            </div>
          </div>

          {/* Carboidrati */}
          <div>
            <div className="flex justify-between text-on-surface-variant mb-1.5">
              <span className="font-medium text-on-surface">Carboidrati</span>
              <span className="tabular-nums">
                <b className="text-on-surface">{consumed.carbs}g</b> / {targets.carbsG}g
              </span>
            </div>
            <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
              <div className="bg-secondary h-full rounded-full transition-all" style={{ width: `${cPct}%` }} />
            </div>
          </div>

          {/* Grassi */}
          <div>
            <div className="flex justify-between text-on-surface-variant mb-1.5">
              <span className="font-medium text-on-surface">Grassi</span>
              <span className="tabular-nums">
                <b className="text-on-surface">{consumed.fat}g</b> / {targets.fatG}g
              </span>
            </div>
            <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
              <div className="bg-tertiary h-full rounded-full transition-all" style={{ width: `${fPct}%` }} />
            </div>
          </div>

          {/* Fibre (Avanzata) */}
          {isAdvanced && (
            <div>
              <div className="flex justify-between text-on-surface-variant mb-1.5">
                <span className="font-medium text-on-surface">Fibre</span>
                <span className="tabular-nums">
                  <b className="text-on-surface">{consumed.fiberDisplay}</b> / {targets.fiberG}g
                </span>
              </div>
              <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
                <div className="bg-primary-container h-full rounded-full transition-all" style={{ width: `${fibPct}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

