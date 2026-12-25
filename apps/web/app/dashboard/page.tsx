'use client';

import React, { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { AppLayout } from '../../components/layout/app-layout';
import { useAuth } from '../../lib/auth-context';
import { useExperienceMode } from '../../lib/experience-mode-context';
import {
  useTelemetryNutrition,
  useTelemetryMeasurements,
  useTelemetryWorkouts,
  useTelemetryAiInsights,
  useDailyBiometrics,
} from '../../lib/queries/telemetry';
import { StatCard } from '../../components/telemetry/stat-card';
import { ChartWidget } from '../../components/telemetry/chart-widget';
import { MacroPartition } from '../../components/telemetry/macro-partition';
import { KaizenInsightCard } from '../../components/telemetry/kaizen-insight-card';
import {
  WorkoutHistoryList,
  WorkoutSessionItem,
} from '../../components/telemetry/workout-history-list';
import { FastCaptureCard } from '../../components/telemetry/fast-capture-card';
import { CsvPortabilityModal } from '../../components/portability/CsvPortabilityModal';
import { ProfileSettingsModal } from '../../components/profile/ProfileSettingsModal';
import { AdvancedFastCaptureModal } from '../../components/nutrition/AdvancedFastCaptureModal';
import { DailyBiometricsSummaryCard } from '../../components/wearables/DailyBiometricsSummaryCard';
import {
  Flame,
  TrendingUp,
  TrendingDown,
  Dumbbell,
  Scale,
  Leaf,
  Plus,
  UtensilsCrossed,
  CheckCircle2,
  Database,
} from 'lucide-react';

const emptySubscribe = () => () => {};

function formatDecimalWeight(weight: number): string {
  return Number.isInteger(Math.round(weight * 100) / 10)
    ? weight.toFixed(1)
    : weight.toFixed(2);
}

function getItalianGreeting(hour: number): string {
  if (hour < 12) return 'Buongiorno';
  if (hour < 18) return 'Buon pomeriggio';
  return 'Buonasera';
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { isAdvanced } = useExperienceMode();
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isPortabilityModalOpen, setIsPortabilityModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isFastCaptureModalOpen, setIsFastCaptureModalOpen] = useState(false);

  // TanStack React Query Hooks connecting to live NestJS REST API
  const { data: nutritionData } = useTelemetryNutrition();
  const { data: measurementsData } = useTelemetryMeasurements();
  const { data: workoutsData } = useTelemetryWorkouts();
  const { data: insightsData } = useTelemetryAiInsights();
  const { data: biometricsData, isLoading: biometricsLoading } = useDailyBiometrics();

  const showTransientBanner = (message: string) => {
    setStatusMessage(message);
    setTimeout(() => setStatusMessage(null), 3500);
  };

  const handleCommitFastCapture = (value: string) => {
    showTransientBanner(`Registrato con successo: ${value}`);
  };

  // Greeting & localized date (hydration-safe)
  const displayName = user?.email ? user.email.split('@')[0] : '';
  const greeting = isHydrated ? getItalianGreeting(new Date().getHours()) : 'Bentornato';
  const todayLabel = isHydrated
    ? new Date().toLocaleDateString('it-IT', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })
    : 'Equilibrio quotidiano';

  // 1. Calorie oggi (Milestone 3 /nutrition/summary mapping preserved)
  const caloriesConsumed =
    nutritionData?.consumed?.calories ?? nutritionData?.totalCalories ?? 0;
  const caloriesTarget =
    nutritionData?.targets?.calories ?? nutritionData?.calorieTarget ?? 2200;
  const caloriePercent =
    caloriesTarget > 0
      ? Math.min(100, Math.round((caloriesConsumed / caloriesTarget) * 100))
      : 0;
  const caloriesDiff = Math.round(caloriesConsumed - caloriesTarget);

  // 2. Peso attuale (Decimal formatting preserved)
  const hasMeasurements = Boolean(measurementsData && measurementsData.length > 0);
  const latestWeight = hasMeasurements
    ? Number(measurementsData![0].weightKg)
    : null;

  const startingWeight =
    measurementsData && measurementsData.length > 1
      ? Number(measurementsData[measurementsData.length - 1].weightKg)
      : latestWeight;

  const weightDelta =
    latestWeight !== null && startingWeight !== null
      ? latestWeight - startingWeight
      : 0;
  const netMassLoss =
    latestWeight !== null && startingWeight !== null
      ? weightDelta.toFixed(2)
      : '0.00';

  // 3. Allenamenti della settimana & cronologia (Milestone 3 /workout/logs mapping preserved)
  const weeklyWorkoutsCount = (() => {
    if (!workoutsData || workoutsData.length === 0) return 0;
    const weekStart = new Date();
    weekStart.setHours(0, 0, 0, 0);
    const dayOfWeek = weekStart.getDay();
    const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    weekStart.setDate(weekStart.getDate() - diffToMonday);
    const cutoff = weekStart.getTime();
    return workoutsData.filter((w) => {
      const rawDate = w.completedAt || w.finishedAt || w.startedAt || w.createdAt;
      if (!rawDate) return true;
      const ts = new Date(rawDate).getTime();
      return Number.isFinite(ts) && ts >= cutoff;
    }).length;
  })();

  const formattedWorkouts: WorkoutSessionItem[] =
    workoutsData && workoutsData.length > 0
      ? workoutsData.slice(0, 5).map((w, idx) => {
          const totalSets =
            w.logExercises?.reduce(
              (acc, ex) => acc + (ex.logSets?.length ?? 0),
              0
            ) ??
            w.totalSets ??
            0;
          const firstExerciseNote = w.logExercises?.find((ex) => ex.notes)?.notes;
          const exerciseCount = w.logExercises?.length ?? 0;
          const completionText =
            w.topSetDescription ||
            firstExerciseNote ||
            w.notes ||
            (exerciseCount > 0
              ? `${exerciseCount} esercizi completati`
              : 'Sessione completata');

          return {
            id: w.id || `w-${idx}`,
            name: w.dayNameSnapshot || w.name || `Sessione #${idx + 1}`,
            badge: {
              text: w.isPR ? 'Record' : 'Log',
              isPR: Boolean(w.isPR),
              className: w.isPR
                ? 'bg-primary/15 text-primary border border-primary/25'
                : 'bg-secondary-container text-on-secondary-container',
            },
            metrics: [
              `${w.durationMinutes ?? 0} min`,
              `${w.caloriesBurned ?? 0} kcal`,
              `${totalSets} serie totali`,
            ],
            topAchievement: {
              icon: 'check',
              text: completionText,
            },
          };
        })
      : [];

  // 4. Ripartizione Macronutrienti (Milestone 3 /nutrition/summary mapping preserved)
  const proteinCurrent =
    nutritionData?.consumed?.protein ?? nutritionData?.totalProtein ?? 0;
  const proteinGoal =
    nutritionData?.targets?.proteinG ?? nutritionData?.proteinTarget ?? 160;
  const carbsCurrent =
    nutritionData?.consumed?.carbs ?? nutritionData?.totalCarbs ?? 0;
  const carbsGoal =
    nutritionData?.targets?.carbsG ?? nutritionData?.carbsTarget ?? 220;
  const fatCurrent =
    nutritionData?.consumed?.fat ?? nutritionData?.totalFat ?? 0;
  const fatGoal =
    nutritionData?.targets?.fatG ?? nutritionData?.fatTarget ?? 60;

  // 5. Insight Coach AI (Milestone 3 /ai/insights mapping preserved)
  const latestInsight =
    insightsData && insightsData.length > 0 ? insightsData[0] : null;
  const insightTitle = latestInsight
    ? latestInsight.title ||
      (latestInsight.reportType
        ? `Report ${latestInsight.reportType}${
            latestInsight.timeframeCode ? ` • ${latestInsight.timeframeCode}` : ''
          }`
        : latestInsight.timeframeCode || 'Consiglio Coach Kaizen')
    : 'Equilibrio e continuità';
  const insightSummary =
    latestInsight?.coachMessage ||
    latestInsight?.summary ||
    'Mantieni un ritmo costante tra allenamento, alimentazione e riposo. I tuoi progressi quotidiani guidano i suggerimenti personalizzati.';
  const insightPrescription =
    latestInsight?.actionItems?.[0] ||
    latestInsight?.prescription ||
    'Registra il peso di oggi e annota i tuoi pasti per mantenere il quadro sempre aggiornato senza stress.';

  return (
    <AppLayout breadcrumbs={['HaruKaizen', 'Panoramica']}>
      <div className="flex flex-col w-full gap-6 pb-12 max-w-7xl mx-auto">
        {/* Inline Confirmation Banner */}
        {statusMessage && (
          <div className="bg-primary/10 border border-primary/25 text-primary text-xs px-4 py-3 rounded-xl font-sans flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </span>
            <span className="text-[11px] text-primary/80 font-medium shrink-0">
              Aggiornato
            </span>
          </div>
        )}

        {/* 1. Warm Italian Greeting Header + Quick Actions */}
        <section className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-7 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-primary">
              <Leaf className="w-3.5 h-3.5 shrink-0" />
              <span className="capitalize">{todayLabel}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-on-surface">
              {greeting}
              {displayName ? `, ${displayName}` : ''}
            </h1>
            <p className="font-sans text-sm text-on-surface-variant max-w-xl leading-relaxed">
              Un passo sereno alla volta: osserva energia, peso corporeo e allenamenti nel tuo spazio personale.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface font-sans text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-primary" />
              <span>Registra peso</span>
            </button>

            <Link
              href="/workouts/live"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-sans text-xs font-semibold shadow-sm transition-colors"
            >
              <Dumbbell className="w-3.5 h-3.5" />
              <span>Nuovo allenamento</span>
            </Link>

            <Link
              href="/nutrition"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface font-sans text-xs font-semibold transition-colors"
            >
              <UtensilsCrossed className="w-3.5 h-3.5 text-tertiary" />
              <span>Diario pasti</span>
            </Link>
          </div>
        </section>

        {/* 2. Three Serene KPI Cards */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Card 1: Calorie oggi */}
          <StatCard
            title="Calorie oggi"
            icon={Flame}
            iconColorClass="text-on-tertiary-container"
            iconBgClass="bg-tertiary-container border-tertiary/25"
            value={Math.round(caloriesConsumed).toLocaleString('it-IT')}
            valueUnit={`/ ${Math.round(caloriesTarget).toLocaleString('it-IT')} kcal`}
            trendText={
              caloriesConsumed > 0
                ? `${caloriesDiff >= 0 ? '+' : ''}${caloriesDiff.toLocaleString('it-IT')} kcal rispetto al target`
                : 'Nessun pasto registrato oggi'
            }
            trendIcon={TrendingUp}
            trendColorClass={
              caloriesConsumed > 0 ? 'text-primary' : 'text-on-surface-variant'
            }
            circularGauge={{
              percentage: caloriePercent,
            }}
            progress={{
              percentage: caloriePercent,
              colorClass: 'bg-primary',
            }}
            footerLeft={`Obiettivo: ${Math.round(caloriesTarget).toLocaleString('it-IT')} kcal`}
            footerRight={
              <span className="font-label-data-sm text-primary font-semibold">
                {caloriePercent}%
              </span>
            }
          />

          {/* Card 2: Peso attuale con modifica rapida */}
          <StatCard
            title="Peso attuale"
            icon={Scale}
            iconColorClass="text-primary"
            iconBgClass="bg-primary/10 border-primary/20"
            value={latestWeight !== null ? formatDecimalWeight(latestWeight) : '--'}
            valueUnit={latestWeight !== null ? 'kg' : ''}
            trendText={
              latestWeight !== null
                ? `${weightDelta > 0 ? '+' : ''}${netMassLoss} kg nel periodo`
                : 'Registra la prima pesata'
            }
            trendIcon={weightDelta > 0 ? TrendingUp : TrendingDown}
            trendColorClass={
              latestWeight !== null ? 'text-primary' : 'text-on-surface-variant'
            }
            subtitle={
              latestWeight !== null
                ? `Ultimo rilevamento: ${formatDecimalWeight(latestWeight)} kg`
                : 'Nessuna misurazione ancora'
            }
            footerLeft="Bilancio corporeo"
            footerRight={
              <button
                type="button"
                onClick={() => setIsProfileModalOpen(true)}
                className="text-xs text-primary hover:text-primary-container font-sans font-semibold cursor-pointer transition-colors"
              >
                Modifica peso
              </button>
            }
          />

          {/* Card 3: Allenamenti della settimana */}
          <StatCard
            title="Allenamenti della settimana"
            icon={Dumbbell}
            iconColorClass="text-on-secondary-container"
            iconBgClass="bg-secondary-container border-secondary/25"
            value={String(weeklyWorkoutsCount)}
            valueUnit="/ 5 sessioni"
            subtitle={
              workoutsData && workoutsData.length > 0
                ? `${workoutsData.length} sessioni totali registrate`
                : 'Pronto per la prima sessione'
            }
            trendText={
              weeklyWorkoutsCount > 0
                ? 'Costanza settimanale attiva'
                : 'Nessun allenamento questa settimana'
            }
            trendColorClass={
              weeklyWorkoutsCount > 0 ? 'text-primary' : 'text-on-surface-variant'
            }
            statusBadge={{
              text: weeklyWorkoutsCount > 0 ? 'In ritmo' : 'In attesa',
              bgClass:
                weeklyWorkoutsCount > 0
                  ? 'bg-primary/10'
                  : 'bg-surface-container',
              colorClass:
                weeklyWorkoutsCount > 0
                  ? 'text-primary'
                  : 'text-on-surface-variant',
            }}
            footerRight={
              <Link
                href="/workouts"
                className="text-xs text-primary hover:text-primary-container font-sans font-semibold transition-colors"
              >
                Vedi schede
              </Link>
            }
          />
        </section>

        {/* 3. Balanced 2-Column Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: ChartWidget + MacroPartition */}
          <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-6">
            <ChartWidget
              measurements={measurementsData || []}
              onLogWeight={() => setIsProfileModalOpen(true)}
            />

            <MacroPartition
              macros={[
                {
                  label: 'Proteine',
                  calPerG: '4 kcal/g',
                  currentG: proteinCurrent,
                  targetG: proteinGoal,
                  percentage: proteinGoal > 0 ? (proteinCurrent / proteinGoal) * 100 : 0,
                  totalKcal: proteinCurrent * 4,
                  remainingG: Math.max(0, proteinGoal - proteinCurrent),
                  colorClass: 'text-primary',
                  barBgClass: 'bg-primary',
                },
                {
                  label: 'Carboidrati',
                  calPerG: '4 kcal/g',
                  currentG: carbsCurrent,
                  targetG: carbsGoal,
                  percentage: carbsGoal > 0 ? (carbsCurrent / carbsGoal) * 100 : 0,
                  totalKcal: carbsCurrent * 4,
                  remainingG: Math.max(0, carbsGoal - carbsCurrent),
                  colorClass: 'text-secondary',
                  barBgClass: 'bg-secondary',
                },
                {
                  label: 'Grassi',
                  calPerG: '9 kcal/g',
                  currentG: fatCurrent,
                  targetG: fatGoal,
                  percentage: fatGoal > 0 ? (fatCurrent / fatGoal) * 100 : 0,
                  totalKcal: fatCurrent * 9,
                  remainingG: Math.max(0, fatGoal - fatCurrent),
                  colorClass: 'text-tertiary',
                  barBgClass: 'bg-tertiary',
                },
              ]}
              footerNote={
                isAdvanced && nutritionData?.consumed?.fiberDisplay
                  ? `Fibre oggi: ${nutritionData.consumed.fiberDisplay}`
                  : 'Calcolato sui pasti registrati oggi'
              }
              onLogMeal={() => setIsFastCaptureModalOpen(true)}
            />
          </div>

          {/* Right Column: KaizenInsightCard + WorkoutHistoryList + FastCaptureCard */}
          <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-6">
            <KaizenInsightCard
              title={insightTitle}
              summary={insightSummary}
              prescription={insightPrescription}
              generatedAgo={
                latestInsight?.timeframeCode ||
                (latestInsight?.createdAt
                  ? new Date(latestInsight.createdAt).toLocaleDateString('it-IT')
                  : 'Oggi')
              }
              onApply={() =>
                showTransientBanner('Suggerimento salvato nei tuoi obiettivi.')
              }
              onDismiss={() =>
                showTransientBanner('Consiglio contrassegnato come letto.')
              }
            />

            <WorkoutHistoryList workouts={formattedWorkouts} />

            <FastCaptureCard
              onCommit={() => setIsFastCaptureModalOpen(true)}
              onOpenModal={() => setIsFastCaptureModalOpen(true)}
            />
          </div>
        </div>

        {/* Daily Biometrics Summary (Wearables Bridge — display-only) */}
        <DailyBiometricsSummaryCard
          data={biometricsData}
          isLoading={biometricsLoading}
          showConfigureLink
        />

        {/* Quiet Data Portability Access (Avanzata) */}
        {isAdvanced && (
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => setIsPortabilityModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low border border-transparent hover:border-outline-variant transition-colors cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Importa o esporta dati (CSV / JSON)</span>
            </button>
          </div>
        )}

        {/* Modals */}
        {isAdvanced && (
          <CsvPortabilityModal
            isOpen={isPortabilityModalOpen}
            onClose={() => setIsPortabilityModalOpen(false)}
          />
        )}

        <ProfileSettingsModal
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
          initialWeight={latestWeight ?? undefined}
        />

        <AdvancedFastCaptureModal
          isOpen={isFastCaptureModalOpen}
          onClose={() => setIsFastCaptureModalOpen(false)}
          onSuccess={handleCommitFastCapture}
        />
      </div>
    </AppLayout>
  );
}

