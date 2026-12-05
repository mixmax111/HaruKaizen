'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ShieldCheck, CheckCircle2, RefreshCw, AlertTriangle, Loader2 } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { solveAltcha, AltchaChallenge as IAltchaChallenge } from '../../lib/altcha-solver';

interface AltchaChallengeProps {
  onVerified: (base64Payload: string) => void;
  onReset?: () => void;
  isVerified?: boolean;
  resetKey?: number;
  autoCompute?: boolean;
}

export function AltchaChallenge({
  onVerified,
  onReset,
  isVerified = false,
  resetKey = 0,
  autoCompute = false,
}: AltchaChallengeProps) {
  const [status, setStatus] = useState<'idle' | 'computing' | 'verified' | 'expired' | 'error'>(
    isVerified ? 'verified' : 'idle'
  );
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const expiryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isComputingRef = useRef(false);
  const isMountedRef = useRef(true);
  const runIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const statusRef = useRef(status);
  const onResetRef = useRef(onReset);
  const onVerifiedRef = useRef(onVerified);
  const lastResetKeyRef = useRef(resetKey);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    onResetRef.current = onReset;
  }, [onReset]);

  useEffect(() => {
    onVerifiedRef.current = onVerified;
  }, [onVerified]);

  const clearExpiryTimer = useCallback(() => {
    if (expiryTimerRef.current) {
      clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      runIdRef.current += 1;
      isComputingRef.current = false;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      clearExpiryTimer();
    };
  }, [clearExpiryTimer]);

  const startComputation = useCallback(async (force = false) => {
    if (!isMountedRef.current) return;
    if (!force && isComputingRef.current) return;
    if (!force && statusRef.current === 'verified') return;

    clearExpiryTimer();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const runId = ++runIdRef.current;
    const isStale = () =>
      !isMountedRef.current || runIdRef.current !== runId || controller.signal.aborted;

    isComputingRef.current = true;
    if (force && onResetRef.current) {
      onResetRef.current();
    }

    setStatus('computing');
    setProgress(5);
    setErrorMessage('');

    try {
      // 1. Fetch live challenge from API
      const res = await apiClient.get('/auth/altcha-challenge', { signal: controller.signal });
      if (isStale()) return;

      const challengeData: IAltchaChallenge = res.data?.data || res.data;

      if (!challengeData || !challengeData.challenge) {
        throw new Error('Verifica di sicurezza non ricevuta dal server.');
      }

      // 2. Solve PoW in browser
      const { base64Payload } = await solveAltcha(
        challengeData,
        (pct) => {
          if (isStale()) {
            throw new Error('ALTCHA_ABORTED');
          }
          setProgress(Math.max(5, pct));
        }
      );

      if (isStale()) return;

      // 3. Schedule client-side expiry slightly before backend 5-min TTL
      const expiresMatch = challengeData.salt?.match(/\?expires=(\d+)/);
      if (expiresMatch) {
        const expiresAt = parseInt(expiresMatch[1], 10);
        const msLeft = Math.max(5000, expiresAt - Date.now() - 15000);
        expiryTimerRef.current = setTimeout(() => {
          if (!isMountedRef.current || runIdRef.current !== runId) return;
          setStatus('expired');
          if (onResetRef.current) onResetRef.current();
        }, msLeft);
      }

      // 4. Mark verified & transmit payload
      setStatus('verified');
      onVerifiedRef.current(base64Payload);
    } catch (err: unknown) {
      if (isStale() || (err instanceof Error && err.message === 'ALTCHA_ABORTED')) {
        return;
      }
      console.error('Errore durante risoluzione ALTCHA PoW:', err);
      const errObj = err as { response?: { data?: { message?: string } }; message?: string };
      setStatus('error');
      setErrorMessage(
        errObj?.response?.data?.message || errObj?.message || 'Errore nella verifica di sicurezza.'
      );
      if (onResetRef.current) onResetRef.current();
    } finally {
      if (runIdRef.current === runId) {
        isComputingRef.current = false;
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    }
  }, [clearExpiryTimer]);

  useEffect(() => {
    if (autoCompute && status === 'idle' && !isVerified) {
      const timer = setTimeout(() => {
        void startComputation(false);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [autoCompute, isVerified, startComputation, status]);

  useEffect(() => {
    if (resetKey > 0 && resetKey !== lastResetKeyRef.current) {
      lastResetKeyRef.current = resetKey;
      const timer = setTimeout(() => {
        void startComputation(true);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [resetKey, startComputation]);

  return (
    <div className="rounded-xl border border-outline-variant bg-surface-container p-3.5 flex flex-col gap-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck
            className={`w-4 h-4 shrink-0 ${
              status === 'verified'
                ? 'text-primary'
                : status === 'error' || status === 'expired'
                ? 'text-error'
                : 'text-on-surface-variant'
            }`}
          />
          <span className="font-semibold text-on-surface text-xs">
            Verifica di sicurezza
          </span>
        </div>
        <span className="text-[11px] font-medium text-on-surface-variant">
          {status === 'verified'
            ? 'Completata'
            : status === 'computing'
            ? 'In corso'
            : status === 'expired'
            ? 'Scaduta'
            : status === 'error'
            ? 'Non riuscita'
            : 'Richiesta'}
        </span>
      </div>

      {status === 'idle' && (
        <div className="flex items-center justify-between gap-3 pt-0.5">
          <span className="text-on-surface-variant text-xs">
            Conferma di non essere un robot per continuare.
          </span>
          <button
            type="button"
            onClick={() => startComputation(true)}
            className="px-3 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-primary border border-outline-variant text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            Verifica ora
          </button>
        </div>
      )}

      {status === 'computing' && (
        <div className="space-y-2 pt-0.5">
          <div className="flex items-center justify-between text-xs text-on-surface-variant">
            <span className="flex items-center gap-1.5 text-primary font-medium">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Controllo automatico in corso...</span>
            </span>
            <span className="font-label-data-sm tabular-nums text-on-surface-variant">
              {progress}%
            </span>
          </div>
          <div className="w-full bg-surface-container-highest h-1.5 rounded-full overflow-hidden">
            <div
              className="bg-primary h-full rounded-full transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {status === 'verified' && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-primary/10 border border-primary/25 px-3 py-2 text-primary">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
            <span className="text-xs font-semibold truncate">
              Verifica completata
            </span>
          </div>
          <button
            type="button"
            onClick={() => startComputation(true)}
            title="Rigenera verifica"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container text-primary border border-primary/25 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Ricarica</span>
          </button>
        </div>
      )}

      {status === 'expired' && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-tertiary-container border border-tertiary/30 px-3 py-2 text-on-tertiary-container">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="text-xs truncate">Verifica scaduta: genera un nuovo controllo.</span>
          </div>
          <button
            type="button"
            onClick={() => startComputation(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-tertiary-container border border-tertiary/30 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Ricarica sfida</span>
          </button>
        </div>
      )}

      {status === 'error' && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-error-container border border-error/30 px-3 py-2 text-on-error-container">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="text-xs truncate">{errorMessage || 'Errore di verifica'}</span>
          </div>
          <button
            type="button"
            onClick={() => startComputation(true)}
            className="px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-error-container border border-error/30 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
          >
            Riprova
          </button>
        </div>
      )}
    </div>
  );
}
