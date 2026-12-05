'use client';

import React, { useId, useState } from 'react';
import { Scale, Plus } from 'lucide-react';
import type { BodyMeasurement } from '../../lib/queries/telemetry';
import { useTheme } from '../../lib/theme-context';

interface MetricStripItem {
  label: string;
  value: string;
  subtext: string;
  isPositive?: boolean;
}

interface ChartWidgetProps {
  title?: string;
  subtitle?: string;
  activeMetric?: string;
  activeRange?: string;
  measurements?: BodyMeasurement[];
  onLogWeight?: () => void;
  summaryMetrics?: MetricStripItem[];
}

function formatDecimalWeight(weight: number): string {
  return Number.isInteger(Math.round(weight * 100) / 10)
    ? weight.toFixed(1)
    : weight.toFixed(2);
}

export function ChartWidget({
  title = 'Andamento Peso & Composizione',
  subtitle = 'Traiettoria nel tempo',
  activeMetric = 'Weight (kg)',
  activeRange = '30D',
  measurements = [],
  onLogWeight,
  summaryMetrics,
}: ChartWidgetProps) {
  const { theme } = useTheme();
  const gradientId = useId();
  const [selectedMetric, setSelectedMetric] = useState(activeMetric);
  const [selectedRange, setSelectedRange] = useState(activeRange);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const metrics = [
    { key: 'Weight (kg)', label: 'Peso (kg)' },
    { key: 'Body Fat %', label: 'Massa grassa %' },
  ];
  const ranges = [
    { key: '7D', label: '7G' },
    { key: '30D', label: '30G' },
    { key: '90D', label: '90G' },
    { key: '1Y', label: '1A' },
  ];
  const isWeightMetric = selectedMetric === 'Weight (kg)';

  const rangeDaysMap: Record<string, number> = {
    '7D': 7,
    '30D': 30,
    '90D': 90,
    '1Y': 365,
  };
  const rangeDays = rangeDaysMap[selectedRange] ?? 30;
  const cutoffDate = new Date();
  cutoffDate.setUTCHours(0, 0, 0, 0);
  cutoffDate.setUTCDate(cutoffDate.getUTCDate() - rangeDays);
  const cutoffMs = cutoffDate.getTime();

  // Ordina e filtra i dati cronologicamente (dal più vecchio al più recente per l'asse X)
  const rangeSortedData = [...measurements]
    .filter((m) => {
      if (!m) return false;
      const ts = new Date(m.recordedAt || m.date || 0).getTime();
      return Number.isFinite(ts) && ts >= cutoffMs;
    })
    .sort((a, b) => {
      const dateA = new Date(a.recordedAt || a.date || 0).getTime();
      const dateB = new Date(b.recordedAt || b.date || 0).getTime();
      if (dateA !== dateB) return dateA - dateB;
      const createdA = new Date(a.createdAt || 0).getTime();
      const createdB = new Date(b.createdAt || 0).getTime();
      return createdA - createdB;
    });

  const sortedData = rangeSortedData.filter((m) =>
    isWeightMetric
      ? Number(m.weightKg) > 0
      : m.bodyFatPercentage != null && Number.isFinite(Number(m.bodyFatPercentage))
  );

  const weightRangeData = rangeSortedData.filter((m) => Number(m.weightKg) > 0);
  const hasEnoughData = sortedData.length >= 2;
  const singleMeasurement = sortedData.length === 1 ? sortedData[0] : null;

  // Calcola metriche di riepilogo dinamiche se ci sono dati reali
  let computedSummary: MetricStripItem[] = summaryMetrics || [];
  if (weightRangeData.length >= 2 && (!summaryMetrics || summaryMetrics.length === 0)) {
    const starting = weightRangeData[0];
    const latest = weightRangeData[weightRangeData.length - 1];
    const weights = weightRangeData.map((d) => Number(d.weightKg));
    const minWeight = Math.min(...weights);
    const delta = Number(latest.weightKg) - Number(starting.weightKg);
    const netDeltaFormatted = delta.toFixed(2);
    const startDate = new Date(starting.recordedAt || starting.date || '').toLocaleDateString('it-IT', {
      day: 'numeric',
      month: 'short',
    });
    const latestDate = new Date(latest.recordedAt || latest.date || '').toLocaleDateString('it-IT', {
      day: 'numeric',
      month: 'short',
    });

    computedSummary = [
      {
        label: 'Peso iniziale',
        value: `${formatDecimalWeight(Number(starting.weightKg))} kg`,
        subtext: startDate,
      },
      {
        label: 'Minimo periodo',
        value: `${formatDecimalWeight(minWeight)} kg`,
        subtext: 'Valore più basso',
      },
      {
        label: 'Variazione',
        value: `${delta > 0 ? '+' : ''}${netDeltaFormatted} kg`,
        subtext: 'Nel periodo',
      },
      {
        label: 'Peso attuale',
        value: `${formatDecimalWeight(Number(latest.weightKg))} kg`,
        subtext: latestDate,
      },
    ];
  }

  // Dimensioni SVG per il canvas reattivo
  const svgWidth = 700;
  const svgHeight = 200;
  const paddingX = 36;
  const paddingY = 24;

  // Calcolo scala Y e coordinate SVG dei punti
  const values = hasEnoughData
    ? sortedData.map((d) =>
        isWeightMetric ? Number(d.weightKg) : Number(d.bodyFatPercentage)
      )
    : [];

  const rawMin = values.length > 0 ? Math.min(...values) : 0;
  const rawMax = values.length > 0 ? Math.max(...values) : 100;
  const buffer = rawMax === rawMin ? 2 : (rawMax - rawMin) * 0.15;
  const minY = Math.floor(rawMin - buffer);
  const maxY = Math.ceil(rawMax + buffer);
  const rangeY = maxY - minY || 1;

  const points = hasEnoughData
    ? sortedData.map((d, idx) => {
        const val = isWeightMetric ? Number(d.weightKg) : Number(d.bodyFatPercentage);
        const x = paddingX + (idx / (sortedData.length - 1)) * (svgWidth - paddingX * 2);
        const y = svgHeight - paddingY - ((val - minY) / rangeY) * (svgHeight - paddingY * 2);
        return { x, y, data: d, val };
      })
    : [];

  const polylinePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const baselineY = svgHeight - paddingY;
  const polygonPoints =
    points.length >= 2
      ? `${points[0].x.toFixed(1)},${baselineY} ${polylinePoints} ${points[points.length - 1].x.toFixed(1)},${baselineY}`
      : '';

  const activePoint =
    hoverIndex !== null && points[hoverIndex]
      ? points[hoverIndex]
      : points[points.length - 1];

  const strokeColor = isWeightMetric
    ? 'rgb(var(--hk-primary))'
    : 'rgb(var(--hk-sakura))';
  const gridColor = 'rgb(var(--hk-border))';
  const isDark = theme === 'dark';

  return (
    <div className="rounded-2xl bg-surface-container-low p-5 sm:p-6 flex flex-col gap-4 shadow-sm border border-outline-variant">
      {/* Header with Metric & Range Pills */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="font-sans text-xs font-medium text-on-surface-variant">
            {subtitle}
          </span>
          <h2 className="font-display text-lg sm:text-xl font-semibold text-on-surface tracking-tight">
            {title}
          </h2>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Metric Dimension Pills */}
          <div className="flex bg-surface-container border border-outline-variant/80 p-1 rounded-xl">
            {metrics.map((metric) => (
              <button
                key={metric.key}
                type="button"
                onClick={() => {
                  setSelectedMetric(metric.key);
                  setHoverIndex(null);
                }}
                className={`px-3 py-1 rounded-lg font-sans text-xs font-medium transition-colors cursor-pointer ${
                  selectedMetric === metric.key
                    ? 'bg-surface-container-low text-on-surface shadow-sm font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {metric.label}
              </button>
            ))}
          </div>

          {/* Temporal Range Switcher */}
          <div className="flex bg-surface-container border border-outline-variant/80 p-1 rounded-xl">
            {ranges.map((range) => (
              <button
                key={range.key}
                type="button"
                onClick={() => {
                  setSelectedRange(range.key);
                  setHoverIndex(null);
                }}
                className={`px-2.5 py-1 rounded-lg font-label-data-sm text-xs transition-colors cursor-pointer ${
                  selectedRange === range.key
                    ? 'bg-surface-container-low text-primary shadow-sm font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {range.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Empty / Single Point State */}
      {!hasEnoughData ? (
        <div className="flex flex-col items-center justify-center py-14 px-4 text-center rounded-xl bg-surface-container border border-dashed border-outline-variant">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mb-3">
            <Scale className="w-6 h-6" />
          </div>
          {singleMeasurement ? (
            <>
              <div className="font-label-data-lg text-2xl font-semibold text-on-surface mb-1">
                {isWeightMetric
                  ? `${formatDecimalWeight(Number(singleMeasurement.weightKg))} kg`
                  : `${Number(singleMeasurement.bodyFatPercentage).toFixed(1)}%`}
              </div>
              <h4 className="font-sans text-sm font-semibold text-on-surface mb-1">
                Prima rilevazione salvata
              </h4>
              <p className="font-sans text-xs text-on-surface-variant max-w-sm mb-4 leading-relaxed">
                Aggiungi un&apos;altra misurazione per visualizzare la curva del tuo andamento nel periodo selezionato.
              </p>
            </>
          ) : (
            <>
              <h4 className="font-sans text-sm font-semibold text-on-surface mb-1">
                {isWeightMetric
                  ? 'Nessuna misurazione in questo periodo'
                  : 'Nessun dato di massa grassa'}
              </h4>
              <p className="font-sans text-xs text-on-surface-variant max-w-sm mb-4 leading-relaxed">
                {isWeightMetric
                  ? 'Registra almeno due pesate per osservare con calma la tua evoluzione nel tempo.'
                  : 'Aggiungi la percentuale di massa grassa dalle impostazioni o dalla sezione Progressi per visualizzarne il trend.'}
              </p>
            </>
          )}
          {onLogWeight && (
            <button
              type="button"
              onClick={onLogWeight}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-sans font-semibold text-xs transition-colors shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Registra peso ora</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Calm Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 font-sans text-xs text-on-surface-variant">
            <span className="flex items-center gap-2">
              <span
                className={`w-3 h-1 rounded-full ${
                  isWeightMetric ? 'bg-primary' : 'bg-secondary'
                }`}
              />
              <span>
                {isWeightMetric ? 'Peso corporeo (kg)' : 'Massa grassa (%)'}
              </span>
            </span>
            <span className="font-label-data-sm text-xs text-outline">
              {sortedData.length} rilevazioni
            </span>
          </div>

          {/* Chart Canvas */}
          <div className="relative w-full rounded-xl bg-surface-container border border-outline-variant/70 p-4 flex flex-col gap-2">
            {/* Active Point Inspection Pill */}
            {activePoint && (
              <div className="flex items-center justify-between gap-3 pb-2 border-b border-outline-variant/60">
                <span className="font-sans text-xs text-on-surface-variant">
                  {new Date(
                    activePoint.data.recordedAt || activePoint.data.date || ''
                  ).toLocaleDateString('it-IT', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </span>
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-surface-container-low border border-outline-variant">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isWeightMetric ? 'bg-primary' : 'bg-secondary'
                    }`}
                  />
                  <span className="font-label-data-md text-xs font-semibold text-on-surface">
                    {isWeightMetric
                      ? formatDecimalWeight(activePoint.val)
                      : activePoint.val.toFixed(1)}{' '}
                    {isWeightMetric ? 'kg' : '%'}
                  </span>
                </div>
              </div>
            )}

            {/* SVG + Interactive Dots Layer */}
            <div className="relative w-full h-56 flex items-stretch">
              {/* Y-Axis Labels */}
              <div className="flex flex-col justify-between py-4 pr-3 text-right shrink-0 pointer-events-none select-none">
                <span className="font-label-data-sm text-[11px] text-outline">
                  {maxY.toFixed(1)} {isWeightMetric ? 'kg' : '%'}
                </span>
                <span className="font-label-data-sm text-[11px] text-outline">
                  {((maxY + minY) / 2).toFixed(1)} {isWeightMetric ? 'kg' : '%'}
                </span>
                <span className="font-label-data-sm text-[11px] text-outline">
                  {minY.toFixed(1)} {isWeightMetric ? 'kg' : '%'}
                </span>
              </div>

              {/* SVG Spline Container */}
              <div className="relative flex-1 min-w-0 h-full">
                <svg
                  className="w-full h-full overflow-visible"
                  preserveAspectRatio="none"
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                  aria-label={title}
                >
                  <defs>
                    <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={strokeColor}
                        stopOpacity={isDark ? 0.28 : 0.2}
                      />
                      <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Grid Lines */}
                  {[paddingY, svgHeight / 2, svgHeight - paddingY].map((yPos, idx) => (
                    <line
                      key={idx}
                      x1={paddingX}
                      x2={svgWidth - paddingX}
                      y1={yPos}
                      y2={yPos}
                      stroke={gridColor}
                      strokeDasharray="4,4"
                      strokeWidth="1"
                      vectorEffect="non-scaling-stroke"
                      opacity={0.75}
                    />
                  ))}

                  {/* Shaded Area */}
                  {polygonPoints && (
                    <polygon fill={`url(#${gradientId})`} points={polygonPoints} />
                  )}

                  {/* Active Crosshair */}
                  {activePoint && (
                    <line
                      opacity="0.45"
                      stroke={strokeColor}
                      strokeDasharray="3,3"
                      strokeWidth="1.2"
                      vectorEffect="non-scaling-stroke"
                      x1={activePoint.x}
                      x2={activePoint.x}
                      y1={paddingY}
                      y2={svgHeight - paddingY}
                    />
                  )}

                  {/* Continuous Line */}
                  <polyline
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    points={polylinePoints}
                  />
                </svg>

                {/* True-Circle Interactive Data Points */}
                <div className="absolute inset-0">
                  {points.map((p, idx) => {
                    const isActive =
                      hoverIndex === idx ||
                      (hoverIndex === null && idx === points.length - 1);
                    const leftPct = (p.x / svgWidth) * 100;
                    const topPct = (p.y / svgHeight) * 100;
                    const dateText = new Date(
                      p.data.recordedAt || p.data.date || ''
                    ).toLocaleDateString('it-IT', {
                      day: 'numeric',
                      month: 'short',
                    });

                    return (
                      <button
                        key={p.data.id || idx}
                        type="button"
                        aria-label={`${dateText}: ${
                          isWeightMetric
                            ? `${formatDecimalWeight(p.val)} kg`
                            : `${p.val.toFixed(1)}%`
                        }`}
                        onMouseEnter={() => setHoverIndex(idx)}
                        onMouseLeave={() => setHoverIndex(null)}
                        onFocus={() => setHoverIndex(idx)}
                        onBlur={() => setHoverIndex(null)}
                        onClick={() => setHoverIndex(idx)}
                        style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-150 cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                          isActive
                            ? `w-3.5 h-3.5 border-2 ${
                                isWeightMetric
                                  ? 'bg-primary border-surface-container-low'
                                  : 'bg-secondary border-surface-container-low'
                              } shadow-sm z-20`
                            : `w-2.5 h-2.5 border-2 bg-surface-container-low ${
                                isWeightMetric
                                  ? 'border-primary hover:scale-125'
                                  : 'border-secondary hover:scale-125'
                              } z-10`
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            {/* X-Axis Timeline Markers */}
            <div className="flex justify-between items-center pl-14 pr-4 pt-1 font-sans text-[11px] text-on-surface-variant">
              <span>
                {new Date(
                  sortedData[0].recordedAt || sortedData[0].date || ''
                ).toLocaleDateString('it-IT', {
                  day: 'numeric',
                  month: 'short',
                })}
              </span>
              {sortedData.length > 2 && (
                <span>
                  {new Date(
                    sortedData[Math.floor(sortedData.length / 2)].recordedAt ||
                      sortedData[Math.floor(sortedData.length / 2)].date ||
                      ''
                  ).toLocaleDateString('it-IT', {
                    day: 'numeric',
                    month: 'short',
                  })}
                </span>
              )}
              <span className="text-primary font-semibold">
                {new Date(
                  sortedData[sortedData.length - 1].recordedAt ||
                    sortedData[sortedData.length - 1].date ||
                    ''
                ).toLocaleDateString('it-IT', {
                  day: 'numeric',
                  month: 'short',
                })}
              </span>
            </div>
          </div>

          {/* Summary Metric Strip */}
          {computedSummary.length > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1">
              {computedSummary.map((m, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-surface-container border border-outline-variant/70 flex flex-col gap-0.5"
                >
                  <span className="font-sans text-[11px] font-medium text-on-surface-variant">
                    {m.label}
                  </span>
                  <span className="font-label-data-md text-sm font-semibold text-on-surface">
                    {m.value}
                  </span>
                  <span className="font-sans text-[11px] text-outline">
                    {m.subtext}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

