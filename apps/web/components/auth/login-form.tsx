'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { apiClient } from '../../lib/api';
import { AuthCard } from './auth-card';
import { AltchaChallenge } from './altcha-challenge';
import { AuthSplashScreen } from './auth-splash-screen';
import { AlertCircle, Lock, Mail, ArrowRight, Loader2, Eye, EyeOff, ShieldCheck, ArrowLeft } from 'lucide-react';

function extractErrorMessage(err: unknown, fallback: string): string {
  const errObj = err as {
    response?: { data?: { error?: { message?: string }; message?: string } };
    message?: string;
  };
  return (
    errObj?.response?.data?.error?.message ||
    errObj?.response?.data?.message ||
    fallback
  );
}

export function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isAltchaVerified, setIsAltchaVerified] = useState(false);
  const [altchaPayload, setAltchaPayload] = useState('');
  const [altchaResetKey, setAltchaResetKey] = useState(0);
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showSplash, setShowSplash] = useState(false);
  const { user, isLoading, login } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && user && !showSplash && !submitting) {
      router.replace('/dashboard');
    }
  }, [isLoading, user, showSplash, submitting, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAltchaVerified || !altchaPayload) {
      setError('Completa la verifica di sicurezza prima di accedere.');
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      const res = await apiClient.post('/auth/login', {
        email,
        password,
        altchaPayload,
      });
      const payload = res.data.data ?? res.data;
      if (payload?.requiresTwoFactor && payload?.twoFactorToken) {
        setTwoFactorToken(payload.twoFactorToken);
        setTwoFactorCode('');
        setSubmitting(false);
        return;
      }
      const token = payload?.accessToken;
      if (!token) {
        throw new Error('Nessun token restituito dal servizio di accesso.');
      }
      setShowSplash(true);
      await login(token, false);
    } catch (err: unknown) {
      setShowSplash(false);
      const msg = extractErrorMessage(
        err,
        'Accesso non riuscito: controlla email e password.'
      );
      setError(msg);
      // Il token ALTCHA è monouso: rigenera subito una nuova sfida valida
      setAltchaPayload('');
      setIsAltchaVerified(false);
      setAltchaResetKey((k) => k + 1);
      setSubmitting(false);
    }
  };

  const handleTwoFactorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorToken || !twoFactorCode.trim()) {
      setError('Inserisci il codice a 6 cifre o un codice di recupero.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const res = await apiClient.post('/auth/login/2fa', {
        twoFactorToken,
        code: twoFactorCode.trim(),
      });
      const payload = res.data.data ?? res.data;
      const token = payload?.accessToken;
      if (!token) {
        throw new Error('Nessun token restituito dopo la verifica 2FA.');
      }
      setShowSplash(true);
      await login(token, false);
    } catch (err: unknown) {
      setShowSplash(false);
      setError(extractErrorMessage(err, 'Codice 2FA o di recupero non valido.'));
      setSubmitting(false);
    }
  };

  const handleResetToPassword = () => {
    setTwoFactorToken(null);
    setTwoFactorCode('');
    setError('');
    setAltchaPayload('');
    setIsAltchaVerified(false);
    setAltchaResetKey((k) => k + 1);
  };

  if (showSplash) {
    return <AuthSplashScreen targetUrl="/dashboard" />;
  }

  if (twoFactorToken) {
    return (
      <AuthCard
        title="Verifica in 2 passaggi"
        subtitle="Inserisci il codice TOTP della tua app di autenticazione o un codice di recupero"
        footer={
          <div className="text-center">
            <Link
              href="/privacy"
              className="text-on-surface-variant hover:text-primary underline underline-offset-4 transition-colors"
            >
              Privacy Policy
            </Link>
          </div>
        }
      >
        {error && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2.5 p-3 bg-error-container border border-error/30 rounded-xl text-on-error-container text-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-2fa-code"
              className="text-xs font-semibold text-on-surface block mb-1.5"
            >
              Codice 2FA o di recupero
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <input
                id="login-2fa-code"
                type="text"
                required
                autoFocus
                autoComplete="one-time-code"
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
                placeholder="123456 oppure XXXX-XXXX"
                disabled={submitting}
                className="w-full bg-surface-container border border-outline-variant rounded-xl pl-10 pr-3.5 py-2.5 text-sm font-mono tracking-wider text-on-surface placeholder:text-outline placeholder:font-sans placeholder:tracking-normal focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={!twoFactorCode.trim() || submitting}
            className="w-full mt-2 py-3 px-4 rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 bg-primary hover:bg-primary-container text-on-primary shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifica in corso...</span>
              </>
            ) : (
              <>
                <span>Conferma accesso</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleResetToPassword}
            disabled={submitting}
            className="w-full py-2 px-3 rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Torna a email e password</span>
          </button>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Bentornato"
      subtitle="Accedi al tuo diario di allenamento e nutrizione"
      footer={
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2">
            <span>Non hai ancora un account?</span>
            <Link
              href="/register"
              className="text-primary hover:text-primary-container font-semibold hover:underline"
            >
              Crea un account
            </Link>
          </div>
          <div className="text-center">
            <Link
              href="/privacy"
              className="text-on-surface-variant hover:text-primary underline underline-offset-4 transition-colors"
            >
              Privacy Policy
            </Link>
          </div>
        </div>
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 p-3 bg-error-container border border-error/30 rounded-xl text-on-error-container text-xs"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Email Field */}
        <div>
          <label
            htmlFor="login-email"
            className="text-xs font-semibold text-on-surface block mb-1.5"
          >
            Email
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
              <Mail className="w-4 h-4" />
            </div>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nome@esempio.it"
              disabled={submitting}
              className="w-full bg-surface-container border border-outline-variant rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
            />
          </div>
        </div>

        {/* Password Field */}
        <div>
          <label
            htmlFor="login-password"
            className="text-xs font-semibold text-on-surface block mb-1.5"
          >
            Password
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
              <Lock className="w-4 h-4" />
            </div>
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Inserisci la tua password"
              disabled={submitting}
              className="w-full bg-surface-container border border-outline-variant rounded-xl pl-10 pr-10 py-2.5 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Nascondi password' : 'Mostra password'}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-outline hover:text-on-surface transition-colors cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Altcha Verification */}
        <div className="pt-1">
          <AltchaChallenge
            isVerified={isAltchaVerified}
            resetKey={altchaResetKey}
            onReset={() => {
              setAltchaPayload('');
              setIsAltchaVerified(false);
            }}
            onVerified={(payload) => {
              setAltchaPayload(payload);
              setIsAltchaVerified(true);
            }}
          />
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={!isAltchaVerified || submitting}
          className={`w-full mt-2 py-3 px-4 rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 ${
            isAltchaVerified && !submitting
              ? 'bg-primary hover:bg-primary-container text-on-primary shadow-sm cursor-pointer active:scale-[0.99]'
              : 'bg-surface-container-high text-outline border border-outline-variant cursor-not-allowed opacity-70'
          }`}
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Accesso in corso...</span>
            </>
          ) : (
            <>
              <span>Accedi</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </form>
    </AuthCard>
  );
}
