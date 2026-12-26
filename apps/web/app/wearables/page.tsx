'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  KeyRound,
  RefreshCw,
  Upload,
  Watch,
} from 'lucide-react';
import { AppLayout } from '../../components/layout/app-layout';
import { DailyBiometricsSummaryCard } from '../../components/wearables/DailyBiometricsSummaryCard';
import { apiClient } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useDailyBiometrics } from '../../lib/queries/telemetry';

interface WearableConnectionState {
  id: string;
  userToken: string;
  webhookUrl: string;
  enabled: boolean;
  hasSecret: boolean;
  webhookSecret: string | null;
  lastWebhookAt: string | null;
  lastImportAt: string | null;
  secretRotatedAt: string;
  disclaimer: string;
}

interface WearableImportReport {
  format: string;
  imported: number;
  skipped_duplicates: number;
  failed: number;
  errors: string[];
}

const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXT_REGEX = /\.(csv|json|tcx)$/i;

export default function WearablesPage() {
  const { user, isLoading: authLoading } = useAuth();
  const {
    data: biometricsData,
    isLoading: biometricsLoading,
    refetch: refetchBiometrics,
  } = useDailyBiometrics();

  const [connection, setConnection] = useState<WearableConnectionState | null>(null);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [connLoaded, setConnLoaded] = useState(false);
  const isConnLoading = !authLoading && Boolean(user) && !connLoaded;
  const [isRotating, setIsRotating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'url' | 'secret' | 'snippet' | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importReport, setImportReport] = useState<WearableImportReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    apiClient
      .get('/wearables/connection')
      .then((res) => {
        if (!active) return;
        const payload = (res.data?.data ?? res.data) as WearableConnectionState;
        setConnection(payload);
        if (payload.webhookSecret) {
          setOneTimeSecret(payload.webhookSecret);
        }
      })
      .catch(() => {
        if (active) setErrorBanner('Impossibile caricare la configurazione Wearables.');
      })
      .finally(() => {
        if (active) setConnLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  const handleCopy = useCallback(async (text: string, key: 'url' | 'secret' | 'snippet') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2500);
    } catch {
      setErrorBanner('Copia negli appunti non riuscita.');
    }
  }, []);

  const handleRotateSecret = async () => {
    setIsRotating(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.post('/wearables/connection/rotate');
      const payload = (res.data?.data ?? res.data) as WearableConnectionState;
      setConnection(payload);
      setOneTimeSecret(payload.webhookSecret);
    } catch {
      setErrorBanner('Rotazione del segreto HMAC non riuscita.');
    } finally {
      setIsRotating(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    setErrorBanner(null);
    setImportReport(null);

    if (!ALLOWED_EXT_REGEX.test(file.name)) {
      setErrorBanner('Formato non supportato. Usa file .csv, .json o .tcx.');
      return;
    }
    if (file.size === 0) {
      setErrorBanner('Il file selezionato è vuoto.');
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      setErrorBanner('Il file supera il limite massimo di 10 MB.');
      return;
    }

    setIsImporting(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiClient.post('/wearables/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const report = (res.data?.data ?? res.data) as WearableImportReport;
      setImportReport(report);
      await refetchBiometrics();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Importazione file non riuscita.';
      setErrorBanner(Array.isArray(msg) ? msg.join(' ') : msg);
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const sampleUrl = connection?.webhookUrl ?? '/api/v1/wearables/webhook/<USER_TOKEN>';
  const hmacSnippet = `TS=$(date +%s)
PAYLOAD='{"date":"${new Date().toISOString().slice(0, 10)}","steps":9500,"hrvMs":62,"hrvType":"RMSSD"}'
SIG=$(printf '%s.%s' "$TS" "$PAYLOAD" | openssl dgst -sha256 -hmac "${oneTimeSecret ?? '<HMAC_SECRET>'}" | awk '{print $2}')
curl -X POST "${sampleUrl}" \\
  -H "Content-Type: application/json" \\
  -H "X-Timestamp: $TS" \\
  -H "X-Signature-256: sha256=$SIG" \\
  --data-raw "$PAYLOAD"`;

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <Watch className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-on-surface tracking-tight">
                Wearables Bridge
              </h1>
              <p className="text-sm text-on-surface-variant">
                Webhook HMAC-SHA256 e importazione file Garmin / Open Wearables senza container extra.
              </p>
            </div>
          </div>
        </header>

        {errorBanner && (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-2xl border border-error/40 bg-error/10 px-4 py-3 text-sm text-error"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        )}

        <DailyBiometricsSummaryCard
          data={biometricsData}
          isLoading={biometricsLoading}
          showConfigureLink={false}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Channel A: HMAC Webhook */}
          <section className="rounded-3xl bg-surface-container-low border border-outline-variant p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-primary" />
                <div>
                  <h2 className="text-base font-semibold text-on-surface">
                    Canale A · Webhook HMAC-SHA256
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    Verifica crittografica su rawBody con finestra anti-replay ±5 min
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="wearables-rotate-secret-btn"
                disabled={isRotating || isConnLoading}
                onClick={handleRotateSecret}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-primary text-on-primary hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRotating ? 'animate-spin' : ''}`} />
                <span>Ruota segreto</span>
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-on-surface-variant">
                Endpoint personale
              </label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={isConnLoading ? 'Caricamento…' : sampleUrl}
                  className="flex-1 rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs font-mono text-on-surface"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(sampleUrl, 'url')}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:bg-surface-container cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedKey === 'url' ? 'Copiato' : 'Copia'}</span>
                </button>
              </div>
            </div>

            {oneTimeSecret ? (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  Segreto HMAC mostrato una sola volta — salvalo subito in un luogo sicuro.
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 break-all rounded-lg bg-surface/80 px-2.5 py-1.5 text-[11px] font-mono text-on-surface">
                    {oneTimeSecret}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(oneTimeSecret, 'secret')}
                    className="px-2.5 py-1.5 rounded-lg border border-outline-variant bg-surface text-xs font-medium text-on-surface cursor-pointer"
                  >
                    {copiedKey === 'secret' ? 'OK' : 'Copia'}
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-on-surface-variant">
                Il segreto è cifrato lato server (AES-256-GCM). Usa «Ruota segreto» per generarne uno nuovo.
              </p>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-on-surface-variant">
                  Esempio firma (`X-Signature-256` & `X-Timestamp`)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(hmacSnippet, 'snippet')}
                  className="text-xs font-medium text-primary hover:underline cursor-pointer"
                >
                  {copiedKey === 'snippet' ? 'Copiato' : 'Copia curl'}
                </button>
              </div>
              <pre className="rounded-2xl bg-surface border border-outline-variant p-3 text-[11px] font-mono text-on-surface overflow-x-auto leading-relaxed">
                {hmacSnippet}
              </pre>
            </div>
          </section>

          {/* Channel B: File Import */}
          <section className="rounded-3xl bg-surface-container-low border border-outline-variant p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Upload className="w-5 h-5 text-secondary" />
              <div>
                <h2 className="text-base font-semibold text-on-surface">
                  Canale B · Importazione file
                </h2>
                <p className="text-xs text-on-surface-variant">
                  Garmin CSV, Garmin/Open Wearables JSON, TCX XML anti-XXE (max 10 MB)
                </p>
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleFileUpload(dropped);
              }}
              className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                isDragging
                  ? 'border-primary bg-primary/10'
                  : 'border-outline-variant bg-surface hover:border-primary/60'
              }`}
            >
              <Upload className="w-8 h-8 mx-auto text-on-surface-variant mb-3" />
              <p className="text-sm font-medium text-on-surface mb-1">
                Trascina qui il file `.csv`, `.json` o `.tcx`
              </p>
              <p className="text-xs text-on-surface-variant mb-4">
                Deduplica automatica su (user, source, external_id) e priorità al peso manuale.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json,.tcx,text/csv,application/json,application/xml,text/xml"
                className="hidden"
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  if (chosen) void handleFileUpload(chosen);
                }}
              />
              <button
                type="button"
                disabled={isImporting}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-secondary text-on-secondary text-xs font-semibold hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
              >
                <span>{isImporting ? 'Importazione in corso…' : 'Scegli file'}</span>
              </button>
            </div>

            {importReport && (
              <div
                data-testid="wearables-import-report"
                className="rounded-2xl border border-outline-variant bg-surface p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-on-surface">
                  <CheckCircle2 className="w-4 h-4 text-primary" />
                  <span>Report importazione ({importReport.format.toUpperCase()})</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-primary/10 p-2.5">
                    <p className="text-lg font-bold text-primary">{importReport.imported}</p>
                    <p className="text-[11px] text-on-surface-variant">Importati</p>
                  </div>
                  <div className="rounded-xl bg-surface-container p-2.5">
                    <p className="text-lg font-bold text-on-surface">
                      {importReport.skipped_duplicates}
                    </p>
                    <p className="text-[11px] text-on-surface-variant">Duplicati</p>
                  </div>
                  <div className="rounded-xl bg-error/10 p-2.5">
                    <p className="text-lg font-bold text-error">{importReport.failed}</p>
                    <p className="text-[11px] text-on-surface-variant">Scartati</p>
                  </div>
                </div>
                {importReport.errors.length > 0 && (
                  <ul className="space-y-1 text-xs text-error max-h-28 overflow-y-auto">
                    {importReport.errors.slice(0, 10).map((err, i) => (
                      <li key={i}>• {err}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppLayout>
  );
}
