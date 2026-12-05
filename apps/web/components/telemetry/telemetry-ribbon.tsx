'use client';

import React from 'react';
import { Database, RefreshCw, PlusCircle } from 'lucide-react';

interface TelemetryRibbonProps {
  daemonStatus?: string;
  version?: string;
  nodeAddress?: string;
  onExport?: () => void;
  onSync?: () => void;
  onLogActivity?: () => void;
}

export function TelemetryRibbon({
  daemonStatus = 'Sincronizzato',
  version = 'Diario personale',
  onExport,
  onSync,
  onLogActivity,
}: TelemetryRibbonProps) {
  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-1">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-on-surface-variant">
          <span className="w-2 h-2 rounded-full bg-primary" />
          <span>{daemonStatus}</span>
          <span aria-hidden="true">•</span>
          <span>{version}</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-on-surface">
          Panoramica quotidiana
        </h1>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5">
        {onExport && (
          <button
            type="button"
            onClick={onExport}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container-low hover:bg-surface-container border border-outline-variant text-on-surface font-sans text-xs font-medium transition-colors cursor-pointer"
          >
            <Database className="text-on-surface-variant w-4 h-4" />
            <span>Esporta / Importa</span>
          </button>
        )}
        {onSync && (
          <button
            type="button"
            onClick={onSync}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container-low hover:bg-surface-container border border-outline-variant text-on-surface font-sans text-xs font-medium transition-colors cursor-pointer"
          >
            <RefreshCw className="text-on-surface-variant w-4 h-4" />
            <span>Sincronizza dati</span>
          </button>
        )}
        {onLogActivity && (
          <button
            type="button"
            onClick={onLogActivity}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-sans text-xs font-semibold shadow-sm transition-colors cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Registra attività</span>
          </button>
        )}
      </div>
    </div>
  );
}
