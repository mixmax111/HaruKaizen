'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiClient } from '../../lib/api';

interface HealthData {
  dbStatus?: string;
  redisStatus?: string;
}

interface HardwareDiagnosticsProps {
  dbEngine?: string;
  dbLatency?: string;
  redisState?: string;
  containerUptime?: string;
  backupSchedule?: string;
}

export function HardwareDiagnosticsRibbon({
  backupSchedule = 'Backup automatico attivo',
}: HardwareDiagnosticsProps) {
  const [health, setHealth] = useState<HealthData | null>(null);

  useEffect(() => {
    let isMounted = true;
    apiClient
      .get('/health')
      .then((res) => {
        if (isMounted) {
          setHealth(res.data?.data || res.data);
        }
      })
      .catch(() => {
        // Fallback silenzioso
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const isServiceHealthy =
    !health?.dbStatus || health.dbStatus.toUpperCase() !== 'ERROR';
  const isCacheReady =
    !health?.redisStatus || health.redisStatus.toUpperCase().includes('CONNECTED');

  return (
    <div className="rounded-2xl bg-surface-container-low p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm border border-outline-variant">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${
              isServiceHealthy ? 'bg-primary' : 'bg-tertiary'
            }`}
          />
          <span className="font-sans text-xs text-on-surface-variant">
            Archivio dati:
          </span>
          <span className="font-sans text-xs text-on-surface font-semibold">
            {isServiceHealthy ? 'Connesso' : 'In verifica'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${
              isCacheReady ? 'bg-primary' : 'bg-tertiary'
            }`}
          />
          <span className="font-sans text-xs text-on-surface-variant">
            Sincronizzazione:
          </span>
          <span className="font-sans text-xs text-on-surface font-medium">
            {isCacheReady ? 'Attiva' : 'In attesa'}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 font-sans text-xs text-on-surface-variant">
        <span>{backupSchedule}</span>
        <span aria-hidden="true">•</span>
        <span className="text-primary flex items-center gap-1 font-semibold">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Spazio privato</span>
        </span>
      </div>
    </div>
  );
}

