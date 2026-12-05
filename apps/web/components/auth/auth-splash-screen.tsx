'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';

interface AuthSplashScreenProps {
  onComplete?: () => void;
  targetUrl?: string;
}

const LOG_SEQUENCE = [
  'Verifica di sicurezza completata',
  'Apertura della sessione personale',
  'Caricamento di allenamenti e diario',
  'Tutto pronto, accesso in corso...',
];

export function AuthSplashScreen({
  onComplete,
  targetUrl = '/dashboard',
}: AuthSplashScreenProps) {
  const router = useRouter();
  const [steps, setSteps] = useState<string[]>([]);

  useEffect(() => {
    let currentIdx = 0;
    let redirectTimeout: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      if (currentIdx < LOG_SEQUENCE.length) {
        const entry = LOG_SEQUENCE[currentIdx];
        currentIdx++;
        setSteps((prev) => [...prev, entry]);
      } else {
        clearInterval(interval);
        redirectTimeout = setTimeout(() => {
          if (onComplete) {
            onComplete();
          } else {
            router.push(targetUrl);
          }
        }, 500);
      }
    }, 450);

    return () => {
      clearInterval(interval);
      if (redirectTimeout) {
        clearTimeout(redirectTimeout);
      }
    };
  }, [router, targetUrl, onComplete]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background p-4 font-sans text-on-surface">
      {/* Subtle Ambient Wash */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[560px] h-[360px] bg-primary/10 blur-[130px] rounded-full" />
      </div>

      <div className="relative z-10 w-full max-w-md bg-surface-container-low border border-outline-variant rounded-2xl p-6 sm:p-8 shadow-sm flex flex-col items-center text-center">
        {/* Serene Botanical Loader */}
        <div className="relative w-16 h-16 flex items-center justify-center mb-5">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-2xl">
            <span aria-hidden="true">🌸</span>
          </div>
          <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-surface-container-low border border-outline-variant flex items-center justify-center shadow-sm">
            <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
          </span>
        </div>

        <h2 className="font-display text-xl font-semibold text-on-surface mb-1">
          Preparazione del tuo spazio
        </h2>
        <p className="text-xs text-on-surface-variant mb-6">
          HaruKaizen • Un momento di calma prima di iniziare
        </p>

        {/* Progress Steps */}
        <div className="w-full bg-surface-container border border-outline-variant/80 rounded-xl p-4 text-left space-y-2.5 min-h-[128px]">
          {steps.map((step, idx) => {
            const isCurrent = idx === steps.length - 1;
            return (
              <div
                key={step}
                className={`flex items-center gap-2.5 text-xs ${
                  isCurrent ? 'text-primary font-semibold' : 'text-on-surface-variant'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                <span>{step}</span>
              </div>
            );
          })}
          {steps.length < LOG_SEQUENCE.length && (
            <div className="flex items-center gap-2.5 text-xs text-outline">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>Sincronizzazione in corso...</span>
            </div>
          )}
        </div>

        <div className="w-full mt-5 pt-4 border-t border-outline-variant/70 flex items-center justify-between text-[11px] text-on-surface-variant">
          <span className="flex items-center gap-1.5 text-primary font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Sessione protetta</span>
          </span>
          <span>Destinazione: Panoramica</span>
        </div>
      </div>
    </div>
  );
}
