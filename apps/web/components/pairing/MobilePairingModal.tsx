'use client';

import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Smartphone,
  QrCode,
  Copy,
  Check,
  RefreshCw,
  ShieldOff,
  Clock,
  AlertCircle,
  AlertTriangle,
  Globe,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { apiClient } from '../../lib/api';
import { generateQrSvgData, type QrSvgData } from '../../lib/qr-svg';

export interface MobilePairingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface PairingSession {
  pairingId: string;
  code: string;
  expiresAt: string;
  ttlSeconds: number;
  deadlineMs: number;
}

interface PairingCreatePayload {
  pairingId: string;
  code: string;
  expiresAt: string;
  ttlSeconds: number;
}

type ModalStatus = 'loading' | 'ready' | 'revoked' | 'error';
type ActionKind = 'regenerate' | 'revoke' | null;
type CopiedKind = 'code' | 'link' | null;

const emptySubscribe = () => () => {};

function normalizeServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function getDefaultServerUrl(): string {
  if (typeof window === 'undefined') return '';
  return normalizeServerUrl(window.location.origin);
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower === '0.0.0.0'
  );
}

function parseHttpUrl(value: string): URL | null {
  const normalized = normalizeServerUrl(value);
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function parsePairingResponse(rawData: unknown): PairingCreatePayload {
  if (typeof rawData !== 'object' || rawData === null) {
    throw new Error('Risposta del server non valida.');
  }

  const envelope = rawData as Record<string, unknown>;
  const candidate =
    typeof envelope.data === 'object' && envelope.data !== null
      ? (envelope.data as Record<string, unknown>)
      : envelope;

  const pairingId = candidate.pairingId;
  const code = candidate.code;
  const expiresAt = candidate.expiresAt;
  const ttlSeconds = candidate.ttlSeconds;

  if (
    typeof pairingId !== 'string' ||
    !pairingId.trim() ||
    typeof code !== 'string' ||
    !code.trim() ||
    typeof expiresAt !== 'string' ||
    typeof ttlSeconds !== 'number' ||
    !Number.isFinite(ttlSeconds)
  ) {
    throw new Error('Formato dei dati di collegamento non valido.');
  }

  return {
    pairingId,
    code,
    expiresAt,
    ttlSeconds,
  };
}

function toPairingSession(
  payload: PairingCreatePayload,
  nowMs: number
): PairingSession {
  const parsedExpiresMs = Date.parse(payload.expiresAt);
  const ttlDeadlineMs = nowMs + Math.max(1, payload.ttlSeconds) * 1000;
  const deadlineMs =
    Number.isFinite(parsedExpiresMs) &&
    Math.abs(parsedExpiresMs - ttlDeadlineMs) <= 10_000
      ? parsedExpiresMs
      : ttlDeadlineMs;

  return {
    ...payload,
    deadlineMs,
  };
}

function isCanceledRequestError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const maybeErr = err as { code?: string; name?: string };
  return (
    maybeErr.code === 'ERR_CANCELED' ||
    maybeErr.name === 'CanceledError' ||
    maybeErr.name === 'AbortError'
  );
}

function extractApiError(err: unknown, fallback: string): string {
  if (typeof err === 'object' && err !== null) {
    const maybeErr = err as {
      response?: { data?: { message?: string | string[]; error?: { message?: string } } };
      message?: string;
    };
    const apiMessage = maybeErr.response?.data?.message;
    if (Array.isArray(apiMessage) && apiMessage.length > 0) {
      return apiMessage.join(', ');
    }
    if (typeof apiMessage === 'string' && apiMessage.trim()) {
      return apiMessage;
    }
    const nestedErrorMsg = maybeErr.response?.data?.error?.message;
    if (typeof nestedErrorMsg === 'string' && nestedErrorMsg.trim()) {
      return nestedErrorMsg;
    }
    if (typeof maybeErr.message === 'string' && maybeErr.message.trim()) {
      return maybeErr.message;
    }
  }
  return fallback;
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback for non-HTTPS LAN origins where Clipboard API may reject
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

function MobilePairingDialog({ onClose }: { onClose: () => void }) {
  const defaultServerUrl = useMemo(() => getDefaultServerUrl(), []);
  const isBrowserLocalhost = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return isLocalHostname(window.location.hostname);
  }, []);

  const [status, setStatus] = useState<ModalStatus>('loading');
  const [pairing, setPairing] = useState<PairingSession | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [serverUrl, setServerUrl] = useState<string>(defaultServerUrl);
  const [actionLoading, setActionLoading] = useState<ActionKind>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<CopiedKind>(null);

  const isMountedRef = useRef(true);
  const requestEpochRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Close cleanly on Escape without propagating to underlying modals
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (actionLoading === null) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [actionLoading, onClose]);

  // Auto-generate pairing code on modal open
  useEffect(() => {
    const controller = new AbortController();
    const epoch = ++requestEpochRef.current;

    apiClient
      .post('/auth/pairing/create', {}, { signal: controller.signal })
      .then((res) => {
        if (!isMountedRef.current || requestEpochRef.current !== epoch) return;
        const parsed = parsePairingResponse(res.data);
        const now = Date.now();
        setPairing(toPairingSession(parsed, now));
        setNowMs(now);
        setStatus('ready');
        setErrorMessage(null);
      })
      .catch((err: unknown) => {
        if (
          !isMountedRef.current ||
          requestEpochRef.current !== epoch ||
          isCanceledRequestError(err)
        ) {
          return;
        }
        setErrorMessage(
          extractApiError(
            err,
            'Impossibile generare il codice di collegamento. Riprova.'
          )
        );
        setStatus('error');
      });

    return () => {
      controller.abort();
    };
  }, []);

  const remainingSeconds = useMemo(() => {
    if (!pairing || status !== 'ready') return 0;
    return Math.max(0, Math.ceil((pairing.deadlineMs - nowMs) / 1000));
  }, [nowMs, pairing, status]);

  const isExpired = status === 'ready' && pairing !== null && remainingSeconds <= 0;
  const isCodeActive = status === 'ready' && pairing !== null && !isExpired;

  // Live 1-second countdown ticker while code is active
  useEffect(() => {
    if (!isCodeActive) return;
    const intervalId = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(intervalId);
  }, [isCodeActive]);

  const normalizedServerUrl = useMemo(
    () => normalizeServerUrl(serverUrl),
    [serverUrl]
  );

  const parsedServerUrl = useMemo(
    () => parseHttpUrl(normalizedServerUrl),
    [normalizedServerUrl]
  );

  const isServerUrlValid = parsedServerUrl !== null;
  const isCurrentServerLocalhost = parsedServerUrl
    ? isLocalHostname(parsedServerUrl.hostname)
    : isBrowserLocalhost;

  const pairingUri = useMemo(() => {
    if (!pairing || !isServerUrlValid) return null;
    return `harukaizen://pair?v=1&server=${encodeURIComponent(
      normalizedServerUrl
    )}&code=${encodeURIComponent(pairing.code)}`;
  }, [isServerUrlValid, normalizedServerUrl, pairing]);

  const qrData = useMemo<{ svg: QrSvgData | null; qrError: string | null }>(() => {
    if (!pairingUri) {
      return { svg: null, qrError: null };
    }
    try {
      return {
        svg: generateQrSvgData(pairingUri, {
          ecLevel: 'M',
          allowFallbackToL: true,
          quietZone: 4,
        }),
        qrError: null,
      };
    } catch (err: unknown) {
      return {
        svg: null,
        qrError:
          err instanceof Error
            ? err.message
            : 'Indirizzo troppo lungo per generare il QR Code.',
      };
    }
  }, [pairingUri]);

  const triggerCopyFeedback = useCallback((kind: Exclude<CopiedKind, null>) => {
    setCopiedField(kind);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedField(null);
    }, 2000);
  }, []);

  const handleCopyCode = async () => {
    if (!pairing) return;
    const ok = await copyTextWithFallback(pairing.code);
    if (ok) {
      triggerCopyFeedback('code');
    } else {
      setErrorMessage('Copia negli appunti non riuscita. Seleziona il codice manualmente.');
    }
  };

  const handleCopyLink = async () => {
    if (!pairingUri) return;
    const ok = await copyTextWithFallback(pairingUri);
    if (ok) {
      triggerCopyFeedback('link');
    } else {
      setErrorMessage('Impossibile copiare il link negli appunti.');
    }
  };

  const handleRegenerate = async () => {
    const epoch = ++requestEpochRef.current;
    const previousActiveId = isCodeActive && pairing ? pairing.pairingId : null;

    setActionLoading('regenerate');
    setErrorMessage(null);
    setCopiedField(null);

    if (previousActiveId) {
      try {
        await apiClient.delete(
          `/auth/pairing/${encodeURIComponent(previousActiveId)}`
        );
      } catch {
        // Best-effort revocation of superseded code
      }
    }

    try {
      const res = await apiClient.post('/auth/pairing/create', {});
      if (!isMountedRef.current || requestEpochRef.current !== epoch) return;
      const parsed = parsePairingResponse(res.data);
      const now = Date.now();
      setPairing(toPairingSession(parsed, now));
      setNowMs(now);
      setStatus('ready');
    } catch (err: unknown) {
      if (!isMountedRef.current || requestEpochRef.current !== epoch) return;
      setErrorMessage(
        extractApiError(err, 'Impossibile rigenerare il codice di collegamento.')
      );
      if (!pairing) {
        setStatus('error');
      }
    } finally {
      if (isMountedRef.current && requestEpochRef.current === epoch) {
        setActionLoading(null);
      }
    }
  };

  const handleRevoke = async () => {
    if (!pairing) return;
    const epoch = ++requestEpochRef.current;
    setActionLoading('revoke');
    setErrorMessage(null);

    try {
      await apiClient.delete(
        `/auth/pairing/${encodeURIComponent(pairing.pairingId)}`
      );
      if (!isMountedRef.current || requestEpochRef.current !== epoch) return;
      setPairing(null);
      setStatus('revoked');
      setCopiedField(null);
    } catch (err: unknown) {
      if (!isMountedRef.current || requestEpochRef.current !== epoch) return;
      setErrorMessage(
        extractApiError(err, 'Impossibile revocare il codice di collegamento.')
      );
    } finally {
      if (isMountedRef.current && requestEpochRef.current === epoch) {
        setActionLoading(null);
      }
    }
  };

  const progressPercent = useMemo(() => {
    if (!pairing || pairing.ttlSeconds <= 0 || status !== 'ready') return 0;
    return Math.min(100, Math.max(0, (remainingSeconds / pairing.ttlSeconds) * 100));
  }, [pairing, remainingSeconds, status]);

  const isBusy = actionLoading !== null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/45 dark:bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        e.stopPropagation();
        if (!isBusy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-pairing-title"
        className="relative w-full max-w-md max-h-[90vh] overflow-y-auto bg-surface-container-low border border-outline-variant rounded-2xl shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-outline-variant bg-surface-container/60 sticky top-0 z-10 backdrop-blur-sm">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="mobile-pairing-title"
                className="font-display text-lg font-semibold text-on-surface truncate"
              >
                Collega Smartphone
              </h2>
              <p className="font-sans text-xs text-on-surface-variant truncate">
                Scansiona il QR Code dall&apos;app mobile HaruKaizen
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Chiudi finestra collegamento smartphone"
            className="p-2 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-error-container border border-error/30 text-on-error-container flex items-start gap-2.5 text-xs font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* QR Code & Manual Code Card */}
          <div className="p-4 sm:p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-4">
            {/* Status & Live Countdown Row */}
            <div className="flex items-center justify-between gap-2">
              {status === 'loading' ? (
                <span className="inline-flex items-center gap-2 text-xs font-medium text-on-surface-variant">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  <span>Generazione codice...</span>
                </span>
              ) : isCodeActive ? (
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-primary">
                  <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                  <span>Codice attivo</span>
                </span>
              ) : isExpired ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-tertiary">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Codice scaduto</span>
                </span>
              ) : status === 'revoked' ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-error">
                  <ShieldOff className="w-3.5 h-3.5" />
                  <span>Codice revocato</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-error">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Connessione non riuscita</span>
                </span>
              )}

              {status === 'ready' && pairing && (
                <div
                  aria-live="polite"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-label-data-sm tabular-nums ${
                    isExpired
                      ? 'bg-tertiary-container border-tertiary/30 text-on-tertiary-container'
                      : remainingSeconds <= 30
                      ? 'bg-tertiary-container/80 border-tertiary/30 text-on-tertiary-container'
                      : 'bg-surface-container-low border-outline-variant text-on-surface'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-semibold">
                    {formatCountdown(remainingSeconds)}
                  </span>
                  <span className="text-[11px] opacity-75">
                    ({remainingSeconds}s)
                  </span>
                </div>
              )}
            </div>

            {/* Countdown Progress Bar */}
            {status === 'ready' && pairing && (
              <div className="w-full h-1.5 rounded-full bg-surface-container-high overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isExpired
                      ? 'bg-outline/40'
                      : remainingSeconds <= 30
                      ? 'bg-tertiary'
                      : 'bg-primary'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}

            {/* Scannable SVG QR Container with High-Contrast #FFFFFF Quiet Zone */}
            <div className="flex flex-col items-center justify-center">
              {status === 'loading' ? (
                <div className="w-56 h-56 rounded-2xl bg-surface-container-low border border-outline-variant flex flex-col items-center justify-center gap-3 text-on-surface-variant">
                  <Loader2 className="w-7 h-7 animate-spin text-primary" />
                  <span className="text-xs font-medium">
                    Preparazione QR Code...
                  </span>
                </div>
              ) : status === 'revoked' || status === 'error' ? (
                <div className="w-56 h-56 rounded-2xl bg-surface-container-low border border-dashed border-outline-variant flex flex-col items-center justify-center gap-3 p-5 text-center">
                  <div className="w-11 h-11 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant border border-outline-variant">
                    {status === 'revoked' ? (
                      <ShieldOff className="w-5 h-5" />
                    ) : (
                      <QrCode className="w-5 h-5" />
                    )}
                  </div>
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    {status === 'revoked'
                      ? 'Il codice precedente è stato revocato per sicurezza.'
                      : 'Genera un nuovo codice per collegare il dispositivo.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleRegenerate()}
                    disabled={isBusy}
                    className="px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {actionLoading === 'regenerate' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>Genera codice</span>
                  </button>
                </div>
              ) : (
                <div className="relative">
                  {/* Always white quiet-zone container for reliable scanning in Light & Dark modes */}
                  <div className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-outline-variant shadow-sm">
                    {qrData.svg ? (
                      <svg
                        viewBox={qrData.svg.viewBox}
                        className="w-48 h-48 sm:w-52 sm:h-52 block"
                        role="img"
                        aria-label="Codice QR per collegare lo smartphone a HaruKaizen"
                        shapeRendering="crispEdges"
                      >
                        <rect
                          width={qrData.svg.viewBoxSize}
                          height={qrData.svg.viewBoxSize}
                          fill="#FFFFFF"
                        />
                        <path d={qrData.svg.pathD} fill="#1F2924" />
                      </svg>
                    ) : (
                      <div className="w-48 h-48 sm:w-52 sm:h-52 rounded-xl bg-[#F7F5F0] text-[#1F2924] flex flex-col items-center justify-center gap-2 p-4 text-center">
                        <AlertCircle className="w-6 h-6 text-[#C98A63]" />
                        <span className="text-xs font-medium leading-relaxed">
                          {qrData.qrError ||
                            'Inserisci un URL server valido qui sotto per generare il QR Code.'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Expired Overlay */}
                  {isExpired && (
                    <div className="absolute inset-0 rounded-2xl bg-surface-container-low/95 backdrop-blur-sm border border-outline-variant flex flex-col items-center justify-center gap-3 p-5 text-center">
                      <Clock className="w-7 h-7 text-tertiary" />
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-on-surface">
                          Codice temporaneo scaduto
                        </p>
                        <p className="text-[11px] text-on-surface-variant">
                          Rigenera un nuovo codice per continuare.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRegenerate()}
                        disabled={isBusy}
                        className="px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {actionLoading === 'regenerate' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>Rigenera codice</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Manual Code & Quick Copy Actions */}
            {status === 'ready' && pairing && (
              <div className="space-y-3 pt-1">
                <div className="px-4 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant flex items-center justify-between gap-3">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-outline shrink-0">
                    Codice manuale
                  </span>
                  <span
                    className={`font-mono text-base sm:text-lg font-bold tracking-[0.18em] select-all truncate ${
                      isExpired
                        ? 'text-on-surface-variant line-through opacity-60'
                        : 'text-on-surface'
                    }`}
                  >
                    {pairing.code}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    disabled={!isCodeActive || isBusy}
                    className="py-2 px-3 rounded-xl bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {copiedField === 'code' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="text-primary">Codice copiato</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
                        <span>Copia codice manuale</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    disabled={!isCodeActive || !pairingUri || isBusy}
                    className="py-2 px-3 rounded-xl bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {copiedField === 'link' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="text-primary">Link copiato</span>
                      </>
                    ) : (
                      <>
                        <QrCode className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
                        <span>Copia link</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Server URL Editor (Live QR Update without re-calling API) */}
          <div className="p-4 rounded-2xl bg-surface-container border border-outline-variant space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="pairing-server-url"
                className="font-sans text-xs font-semibold text-on-surface flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-primary shrink-0" />
                <span>Indirizzo del server</span>
              </label>

              {normalizedServerUrl !== defaultServerUrl && defaultServerUrl && (
                <button
                  type="button"
                  onClick={() => setServerUrl(defaultServerUrl)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Ripristina</span>
                </button>
              )}
            </div>

            <input
              id="pairing-server-url"
              type="url"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="es. http://192.168.1.X:8002"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              className="w-full px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-on-surface text-xs font-mono transition-colors"
            />

            {!isServerUrlValid ? (
              <p className="text-[11px] text-error leading-relaxed">
                Inserisci un URL valido che inizi con <code className="font-mono">http://</code> o{' '}
                <code className="font-mono">https://</code> (es.{' '}
                <code className="font-mono">http://192.168.1.X:8002</code>).
              </p>
            ) : isCurrentServerLocalhost ? (
              <div className="p-2.5 rounded-xl bg-tertiary-container/80 border border-tertiary/30 text-on-tertiary-container flex items-start gap-2 text-[11px] leading-relaxed">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Stai usando un indirizzo locale (<code className="font-mono">localhost</code> /{' '}
                  <code className="font-mono">127.0.0.1</code>): il telefono su Wi-Fi non potrà
                  raggiungerlo. Inserisci l&apos;IP LAN del tuo computer (es.{' '}
                  <code className="font-mono">http://192.168.1.X:8002</code>) o il tuo dominio
                  HTTPS; il QR Code si aggiorna subito senza rigenerare il codice.
                </span>
              </div>
            ) : isBrowserLocalhost ? (
              <p className="text-[11px] text-primary leading-relaxed">
                Indirizzo aggiornato nel QR Code senza rigenerare il codice attivo. Assicurati che
                lo smartphone su Wi-Fi possa raggiungere questo indirizzo.
              </p>
            ) : (
              <p className="text-[11px] text-on-surface-variant leading-relaxed">
                Puoi modificare questo indirizzo in qualsiasi momento: il QR Code si aggiornerà
                automaticamente mantenendo valido il codice attivo.
              </p>
            )}
          </div>

          {/* Footer Actions */}
          <div className="pt-2 border-t border-outline-variant flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRegenerate()}
                disabled={isBusy || status === 'loading'}
                className="px-3.5 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {actionLoading === 'regenerate' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-primary" />
                )}
                <span>Rigenera codice</span>
              </button>

              {status === 'ready' && pairing && (
                <button
                  type="button"
                  onClick={() => void handleRevoke()}
                  disabled={isBusy}
                  className="px-3.5 py-2 rounded-xl bg-error-container/60 hover:bg-error-container border border-error/25 text-on-error-container text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {actionLoading === 'revoke' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldOff className="w-3.5 h-3.5" />
                  )}
                  <span>Revoca</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="px-4 py-2 rounded-xl font-sans text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-50"
            >
              Chiudi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MobilePairingModal({ isOpen, onClose }: MobilePairingModalProps) {
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  if (!isOpen || !isHydrated) {
    return null;
  }

  return createPortal(<MobilePairingDialog onClose={onClose} />, document.body);
}
