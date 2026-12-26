'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import { AppLayout } from '../../components/layout/app-layout';
import { apiClient } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';

interface SystemDiagnosticsPayload {
  version: string;
  environment: string;
  checkedAt: string;
  status: 'ok' | 'degraded';
  database: {
    status: 'ok' | 'error';
    latencyMs: number | null;
    counts: {
      users: number;
      workoutLogs: number;
      nutritionLogs: number;
      dailyBiometrics: number;
      aiInsightReports: number;
      personalApiTokens: number;
    } | null;
  };
  redis: {
    status: 'ok' | 'degraded';
    usedMemoryHuman: string | null;
    maxMemoryHuman: string | null;
    memFragmentationRatio: string | null;
  };
  runtime: {
    nodeVersion: string;
    uptimeSeconds: number;
    memoryMb: {
      rss: number;
      heapUsed: number;
      heapTotal: number;
    };
  };
  backupDir: string;
  backupDirStatus: 'AVAILABLE' | 'NOT_FOUND' | 'UNREADABLE';
  backups: Array<{
    filename: string;
    sizeBytes: number;
    modifiedAt: string;
  }>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days}g ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${totalSeconds % 60}s`;
}

export default function AdminSystemPage() {
  const { user, isLoading: authLoading } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [diagnostics, setDiagnostics] = useState<SystemDiagnosticsPayload | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const isLoading = !authLoading && isAdmin && !loaded;

  const fetchDiagnostics = useCallback(async () => {
    setIsRefreshing(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.get('/admin/system');
      setDiagnostics((res.data?.data ?? res.data) as SystemDiagnosticsPayload);
    } catch {
      setErrorBanner('Impossibile recuperare la diagnostica di sistema.');
    } finally {
      setLoaded(true);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !user || !isAdmin) return;
    let active = true;
    apiClient
      .get('/admin/system')
      .then((res) => {
        if (!active) return;
        setDiagnostics((res.data?.data ?? res.data) as SystemDiagnosticsPayload);
      })
      .catch(() => {
        if (active) setErrorBanner('Impossibile recuperare la diagnostica di sistema.');
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user, isAdmin]);

  return (
    <AppLayout breadcrumbs={['Sistema']}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-on-surface tracking-tight">
                Diagnostica di Sistema
              </h1>
              <p className="text-sm text-on-surface-variant mt-1">
                Stato live di PostgreSQL 17, Redis 7, runtime Node.js, backup e disaster-recovery.
              </p>
            </div>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={fetchDiagnostics}
              disabled={isRefreshing || isLoading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-sm font-semibold text-on-surface transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Aggiorna</span>
            </button>
          )}
        </div>

        {/* Access Denied Guard for non-ADMIN */}
        {!authLoading && user && !isAdmin && (
          <div
            role="alert"
            className="rounded-2xl bg-error-container/70 border border-error/30 p-6 flex items-start gap-3 text-on-error-container"
          >
            <ShieldAlert className="w-6 h-6 text-error shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold">Accesso riservato agli amministratori</h2>
              <p className="text-sm">
                Il tuo account attuale (<span className="font-mono text-xs">{user.email}</span>) ha ruolo{' '}
                <span className="font-semibold">{user.role}</span> e non dispone dei permessi ADMIN per consultare la diagnostica del server.
              </p>
            </div>
          </div>
        )}

        {errorBanner && isAdmin && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-error-container border border-error/30 text-on-error-container text-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error" />
            <span>{errorBanner}</span>
          </div>
        )}

        {isAdmin && isLoading && (
          <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-8 text-center text-sm text-on-surface-variant">
            Caricamento stato infrastruttura...
          </div>
        )}

        {isAdmin && diagnostics && (
          <>
            {/* Status Overview Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-outline">
                    Stato globale
                  </span>
                  {diagnostics.status === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 text-primary" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-error" />
                  )}
                </div>
                <p className="text-xl font-semibold text-on-surface">
                  {diagnostics.status === 'ok' ? 'Operativo' : 'Degradato'}
                </p>
                <p className="text-xs text-on-surface-variant">
                  v{diagnostics.version} • {diagnostics.environment}
                </p>
              </div>

              <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-outline">
                    PostgreSQL 17
                  </span>
                  <Database className="w-4 h-4 text-primary" />
                </div>
                <p className="text-xl font-semibold text-on-surface">
                  {diagnostics.database.status === 'ok' ? 'Connesso' : 'Errore'}
                </p>
                <p className="text-xs text-on-surface-variant">
                  Latenza:{' '}
                  {diagnostics.database.latencyMs !== null
                    ? `${diagnostics.database.latencyMs} ms`
                    : 'n/d'}
                </p>
              </div>

              <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-outline">
                    Redis 7
                  </span>
                  <Activity className="w-4 h-4 text-primary" />
                </div>
                <p className="text-xl font-semibold text-on-surface">
                  {diagnostics.redis.status === 'ok' ? 'Attivo' : 'Fallback in-memory'}
                </p>
                <p className="text-xs text-on-surface-variant">
                  Memoria: {diagnostics.redis.usedMemoryHuman ?? 'n/d'}
                </p>
              </div>
            </div>

            {/* Table Counts & Runtime */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 space-y-4">
                <h2 className="text-base font-semibold text-on-surface">Conteggio record principali</h2>
                {diagnostics.database.counts ? (
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    {[
                      { label: 'Utenti', value: diagnostics.database.counts.users },
                      { label: 'Allenamenti', value: diagnostics.database.counts.workoutLogs },
                      { label: 'Log nutrizione', value: diagnostics.database.counts.nutritionLogs },
                      { label: 'Biometria wearable', value: diagnostics.database.counts.dailyBiometrics },
                      { label: 'Report Coach AI', value: diagnostics.database.counts.aiInsightReports },
                      { label: 'Token API attivi', value: diagnostics.database.counts.personalApiTokens },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="rounded-xl bg-surface-container border border-outline-variant/70 px-3.5 py-2.5"
                      >
                        <div className="text-xs text-on-surface-variant">{item.label}</div>
                        <div className="text-lg font-semibold font-mono text-on-surface mt-0.5">
                          {item.value}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-on-surface-variant">Conteggi non disponibili.</p>
                )}
              </div>

              <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 space-y-4">
                <h2 className="text-base font-semibold text-on-surface">Runtime API</h2>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl bg-surface-container border border-outline-variant/70 px-3.5 py-2.5">
                    <dt className="text-xs text-on-surface-variant">Node.js</dt>
                    <dd className="font-mono font-semibold text-on-surface mt-0.5">
                      {diagnostics.runtime.nodeVersion}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-surface-container border border-outline-variant/70 px-3.5 py-2.5">
                    <dt className="text-xs text-on-surface-variant">Uptime</dt>
                    <dd className="font-mono font-semibold text-on-surface mt-0.5">
                      {formatUptime(diagnostics.runtime.uptimeSeconds)}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-surface-container border border-outline-variant/70 px-3.5 py-2.5">
                    <dt className="text-xs text-on-surface-variant">Memoria RSS</dt>
                    <dd className="font-mono font-semibold text-on-surface mt-0.5">
                      {diagnostics.runtime.memoryMb.rss} MB
                    </dd>
                  </div>
                  <div className="rounded-xl bg-surface-container border border-outline-variant/70 px-3.5 py-2.5">
                    <dt className="text-xs text-on-surface-variant">Heap usato / totale</dt>
                    <dd className="font-mono font-semibold text-on-surface mt-0.5">
                      {diagnostics.runtime.memoryMb.heapUsed} / {diagnostics.runtime.memoryMb.heapTotal} MB
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            {/* Backups */}
            <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-primary" />
                  <h2 className="text-base font-semibold text-on-surface">Archivi Backup PostgreSQL</h2>
                </div>
                <span className="text-xs font-mono text-on-surface-variant">
                  {diagnostics.backupDir} ({diagnostics.backupDirStatus})
                </span>
              </div>

              {diagnostics.backups.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-outline-variant text-xs uppercase text-outline">
                        <th className="py-2 pr-4 font-semibold">File</th>
                        <th className="py-2 pr-4 font-semibold">Dimensione</th>
                        <th className="py-2 font-semibold">Ultima modifica</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diagnostics.backups.map((b) => (
                        <tr key={b.filename} className="border-b border-outline-variant/50 last:border-b-0">
                          <td className="py-2.5 pr-4 font-mono text-xs text-on-surface">{b.filename}</td>
                          <td className="py-2.5 pr-4 text-on-surface-variant">{formatBytes(b.sizeBytes)}</td>
                          <td className="py-2.5 text-on-surface-variant">
                            {new Date(b.modifiedAt).toLocaleString('it-IT')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-on-surface-variant">
                  Nessun file di backup trovato in <span className="font-mono text-xs">{diagnostics.backupDir}</span>. In produzione con{' '}
                  <span className="font-mono text-xs">docker-compose.prod.yml</span> il volume{' '}
                  <span className="font-mono text-xs">postgres_backups_data</span> viene montato automaticamente in sola lettura.
                </p>
              )}
            </div>

            {/* Restore Guide */}
            <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-primary" />
                <h2 className="text-base font-semibold text-on-surface">Procedura Disaster-Recovery</h2>
              </div>
              <p className="text-sm text-on-surface-variant">
                Lo script verifica l’integrità dell’archivio gzip, crea automaticamente uno snapshot di sicurezza pre-restore e controlla il conteggio utenti al termine.
              </p>
              <pre className="rounded-xl bg-surface-container border border-outline-variant p-3.5 text-xs font-mono text-on-surface overflow-x-auto">
{`# Elenca i backup disponibili
./scripts/restore-db.sh --list --backup-dir /backups

# Verifica senza modificare il DB
./scripts/restore-db.sh --latest --backup-dir /backups --dry-run

# Ripristino sul container di produzione
./scripts/restore-db.sh --latest --container harukaizen-postgres-prod --db harukaizen_db`}
              </pre>
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}
