'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Cpu, CheckCircle2, RefreshCw, AlertTriangle } from 'lucide-react';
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
  const [nonce, setNonce] = useState('0x00000000');
  const [cpuLoad, setCpuLoad] = useState(14);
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
    setNonce('0x00000000');
    setErrorMessage('');

    try {
      // 1. Fetch live challenge from API
      const res = await apiClient.get('/auth/altcha-challenge', { signal: controller.signal });
      if (isStale()) return;

      const challengeData: IAltchaChallenge = res.data?.data || res.data;

      if (!challengeData || !challengeData.challenge) {
        throw new Error('Sfida crittografica non ricevuta dal gateway.');
      }

      // 2. Solve PoW in browser
      const { solution, base64Payload } = await solveAltcha(
        challengeData,
        (pct, curNum) => {
          if (isStale()) {
            throw new Error('ALTCHA_ABORTED');
          }
          setProgress(Math.max(5, pct));
          setNonce('0x' + curNum.toString(16).padStart(8, '0'));
          setCpuLoad(Math.floor(18 + Math.random() * 14));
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
          setNonce('0x00000000');
          if (onResetRef.current) onResetRef.current();
        }, msLeft);
      }

      // 4. Mark verified & transmit payload
      setNonce('0x' + solution.number.toString(16).padStart(8, '0'));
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
        errObj?.response?.data?.message || errObj?.message || 'Errore risoluzione Proof-of-Work.'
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
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3.5 flex flex-col gap-2.5 font-mono text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Cpu
            className={`w-4 h-4 ${
              status === 'verified'
                ? 'text-emerald-400'
                : status === 'error' || status === 'expired'
                ? 'text-red-400'
                : 'text-zinc-500'
            }`}
          />
          <span className="font-semibold text-zinc-300 tracking-wide text-[11px]">
            ALTCHA PROOF-OF-WORK
          </span>
        </div>
        <span className="text-[10px] text-zinc-400 uppercase tracking-widest">
          {status === 'verified'
            ? 'SHA-256 RESOLVED'
            : status === 'expired'
            ? 'CHALLENGE EXPIRED'
            : status === 'error'
            ? 'CHALLENGE ERROR'
            : 'CRYPTO CHALLENGE'}
        </span>
      </div>

      {status === 'idle' && (
        <div className="flex items-center justify-between pt-1">
          <span className="text-zinc-400 text-[11px]">
            &gt; Awaiting calculation...
          </span>
          <button
            type="button"
            onClick={() => startComputation(true)}
            className="px-3 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-emerald-400 border border-zinc-700 text-[11px] font-semibold transition active:scale-95 cursor-pointer"
          >
            Compute PoW
          </button>
        </div>
      )}

      {status === 'computing' && (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span className="flex items-center gap-1.5 text-emerald-400">
              <RefreshCw className="w-3 h-3 animate-spin" />
              Solving PoW ({progress}%)...
            </span>
            <span>
              CPU Load {cpuLoad}% • Nonce {nonce}
            </span>
          </div>
          <div className="w-full bg-zinc-800 h-1.5 rounded-full overflow-hidden">
            <div
              className="bg-emerald-400 h-full rounded-full transition-all duration-100"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {status === 'verified' && (
        <div className="flex items-center justify-between gap-2 pt-1 bg-emerald-500/10 border border-emerald-500/20 rounded p-2 text-emerald-300">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-[11px] font-semibold">
              Cryptographic Proof Verified
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-emerald-400/80 font-mono hidden sm:inline">
              {nonce}...OK
            </span>
            <button
              type="button"
              onClick={() => startComputation(true)}
              title="Rigenera sfida ALTCHA"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold transition cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Ricarica</span>
            </button>
          </div>
        </div>
      )}

      {status === 'expired' && (
        <div className="flex items-center justify-between pt-1 bg-amber-500/10 border border-amber-500/20 rounded p-2 text-amber-300">
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-[11px]">Sfida scaduta: genera un nuovo token.</span>
          </div>
          <button
            type="button"
            onClick={() => startComputation(true)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-900/40 text-amber-200 border border-amber-700/50 text-[10px] hover:bg-amber-900/60 transition cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Ricarica sfida</span>
          </button>
        </div>
      )}

      {status === 'error' && (
        <div className="flex items-center justify-between pt-1 bg-red-500/10 border border-red-500/20 rounded p-2 text-red-300">
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span className="text-[11px] truncate">{errorMessage || 'Errore'}</span>
          </div>
          <button
            type="button"
            onClick={() => startComputation(true)}
            className="px-2 py-0.5 rounded bg-red-900/40 text-red-200 border border-red-700/50 text-[10px] hover:bg-red-900/60 transition cursor-pointer"
          >
            Riprova
          </button>
        </div>
      )}
    </div>
  );
}
