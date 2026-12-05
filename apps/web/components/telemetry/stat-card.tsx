'use client';

import React from 'react';
import { LucideIcon } from 'lucide-react';

export interface StatCardProps {
  title: string;
  icon: LucideIcon;
  iconColorClass?: string;
  iconBgClass?: string;
  value: string | number;
  valueUnit?: string;
  trendText?: string;
  trendIcon?: LucideIcon;
  trendColorClass?: string;
  subtitle?: string;
  circularGauge?: {
    percentage: number;
    strokeDasharray?: string;
  };
  progress?: {
    percentage: number;
    colorClass?: string;
  };
  statusBadge?: {
    text: string;
    icon?: LucideIcon;
    colorClass?: string;
    bgClass?: string;
  };
  footerLeft?: string | React.ReactNode;
  footerRight?: string | React.ReactNode;
}

export function StatCard({
  title,
  icon: Icon,
  iconColorClass = 'text-primary',
  iconBgClass = 'bg-surface-container border-outline-variant/70',
  value,
  valueUnit,
  trendText,
  trendIcon: TrendIcon,
  trendColorClass = 'text-primary',
  subtitle,
  circularGauge,
  progress,
  statusBadge,
  footerLeft,
  footerRight,
}: StatCardProps) {
  const gaugePct = circularGauge
    ? Math.min(100, Math.max(0, circularGauge.percentage))
    : 0;
  const progressPct = progress
    ? Math.min(100, Math.max(0, progress.percentage))
    : 0;

  return (
    <div className="relative overflow-hidden rounded-2xl bg-surface-container-low border border-outline-variant p-5 flex flex-col justify-between shadow-sm transition-colors hover:border-primary/35">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-3">
        <span className="font-sans text-xs font-semibold text-on-surface-variant">
          {title}
        </span>
        <div
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${iconBgClass}`}
        >
          <Icon className={`w-4 h-4 ${iconColorClass}`} />
        </div>
      </div>

      {/* Main Metric Value & Optional Gauge */}
      <div className="flex items-center justify-between gap-3 pt-4 pb-2">
        <div className="min-w-0">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="font-label-data-lg text-2xl sm:text-3xl font-semibold tracking-tight text-on-surface">
              {value}
            </span>
            {valueUnit && (
              <span className="font-label-data-sm text-xs sm:text-sm font-normal text-on-surface-variant">
                {valueUnit}
              </span>
            )}
            {subtitle && !valueUnit && (
              <span className="font-sans text-xs text-on-surface-variant">
                {subtitle}
              </span>
            )}
          </div>

          {trendText && (
            <span
              className={`font-sans text-xs ${trendColorClass} flex items-center gap-1 mt-1.5 font-medium`}
            >
              {TrendIcon && <TrendIcon className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{trendText}</span>
            </span>
          )}

          {subtitle && valueUnit && (
            <p className="font-sans text-xs text-on-surface-variant truncate mt-1">
              {subtitle}
            </p>
          )}
        </div>

        {/* Circular Gauge if provided */}
        {circularGauge && (
          <div className="relative w-12 h-12 shrink-0">
            <svg className="w-12 h-12 -rotate-90" viewBox="0 0 36 36">
              <path
                className="text-surface-container-highest"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.2"
              />
              <path
                className="text-primary transition-all duration-500"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                fill="none"
                stroke="currentColor"
                strokeDasharray={`${gaugePct}, 100`}
                strokeLinecap="round"
                strokeWidth="3.2"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center font-label-data-sm text-[11px] font-semibold text-on-surface">
              {circularGauge.percentage}%
            </span>
          </div>
        )}
      </div>

      {/* Progress Bar */}
      {progress && (
        <div className="pt-2">
          <div className="w-full bg-surface-container-highest h-1.5 rounded-full overflow-hidden">
            <div
              className={`${progress.colorClass || 'bg-primary'} h-full rounded-full transition-all duration-500`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Footer Info Row */}
      {(statusBadge || footerLeft || footerRight) && (
        <div className="flex justify-between items-center gap-2 mt-3 pt-2.5 border-t border-outline-variant/60 font-sans text-xs text-on-surface-variant">
          <div className="min-w-0 truncate">
            {statusBadge ? (
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-sans text-[11px] font-medium ${
                  statusBadge.bgClass || 'bg-surface-container'
                } ${statusBadge.colorClass || 'text-primary'}`}
              >
                {statusBadge.icon && (
                  <statusBadge.icon className="w-3 h-3 shrink-0" />
                )}
                <span>{statusBadge.text}</span>
              </div>
            ) : (
              footerLeft
            )}
          </div>
          <div className="shrink-0">{footerRight}</div>
        </div>
      )}
    </div>
  );
}

