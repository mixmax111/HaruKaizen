'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { apiClient, setAccessToken } from '../../lib/api';
import { AuthCard } from './auth-card';
import { AltchaChallenge } from './altcha-challenge';
import { AuthSplashScreen } from './auth-splash-screen';
import { AlertCircle, Lock, Mail, ArrowRight, Loader2, Ruler, Calendar, Scale } from 'lucide-react';

function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.,]/g, '');
  let seenSep = false;
  let out = '';
  for (const ch of cleaned) {
    if (ch === '.' || ch === ',') {
      if (!seenSep) {
        seenSep = true;
        out += ch;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function getTodayLocalIso(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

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

export function RegisterForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Profilo fisico opzionale
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [sex, setSex] = useState<'M' | 'F'>('M');
  const [lifestyleMultiplier, setLifestyleMultiplier] = useState('1.55');

  const [isAltchaVerified, setIsAltchaVerified] = useState(false);
  const [altchaPayload, setAltchaPayload] = useState('');
  const [altchaResetKey, setAltchaResetKey] = useState(0);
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
      setError('Completa la verifica di sicurezza prima di creare il profilo.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Le due password inserite non coincidono.');
      return;
    }

    if (password.length < 8) {
      setError('La password deve contenere almeno 8 caratteri.');
      return;
    }

    const trimmedWeight = weightKg.trim();
    let parsedWeight: number | null = null;
    if (trimmedWeight.length > 0) {
      const normalizedWeight = trimmedWeight.replace(',', '.');
      const numericWeight = Number(normalizedWeight);
      if (
        !/^\d+(?:\.\d+)?$/.test(normalizedWeight) ||
        !Number.isFinite(numericWeight) ||
        numericWeight < 30 ||
        numericWeight > 300
      ) {
        setError('Inserisci un peso valido compreso tra 30 e 300 kg (es. 72,5).');
        return;
      }
      parsedWeight = Math.round(numericWeight * 100) / 100;
    }

    setError('');
    setSubmitting(true);

    try {
      // 1. Registrazione account base con verifica ALTCHA
      const res = await apiClient.post('/auth/register', {
        email,
        password,
        altchaPayload,
      });
      const token = res.data.data?.accessToken || res.data.accessToken;

      if (!token) {
        throw new Error('Nessun token restituito dal servizio di registrazione.');
      }

      // Imposta immediatamente il token in apiClient per le chiamate successive
      setAccessToken(token);

      // 2. Salvataggio dati profilo se forniti
      const patchData: Record<string, string | number> = {};
      if (heightCm) patchData.heightCm = Number(heightCm);
      if (birthDate) patchData.birthDate = birthDate;
      if (sex) patchData.sex = sex;
      if (lifestyleMultiplier) patchData.lifestyleMultiplier = Number(lifestyleMultiplier);

      if (Object.keys(patchData).length > 0) {
        try {
          await apiClient.patch('/users/me', patchData);
        } catch (err) {
          console.warn('Errore salvataggio profilo iniziale:', err);
        }
      }

      // 2b. Salvataggio peso iniziale opzionale (best-effort)
      if (parsedWeight !== null) {
        try {
          const todayIso = getTodayLocalIso();
          await apiClient.post(
            '/measurements',
            { weightKg: parsedWeight, recordedAt: todayIso },
            { headers: { Authorization: `Bearer ${token}` } }
          );
        } catch (err) {
          console.warn('Errore salvataggio peso iniziale:', err);
        }
      }

      // 3. Login nel context senza redirect immediato (delegato a AuthSplashScreen)
      setShowSplash(true);
      await login(token, false);
    } catch (err: unknown) {
      setShowSplash(false);
      const msg = extractErrorMessage(
        err,
        'Registrazione non riuscita. Verifica i dati e riprova.'
      );
      setError(msg);
      // Il token ALTCHA è monouso: rigenera subito una nuova sfida valida
      setAltchaPayload('');
      setIsAltchaVerified(false);
      setAltchaResetKey((k) => k + 1);
      setSubmitting(false);
    }
  };

  if (showSplash) {
    return <AuthSplashScreen targetUrl="/dashboard" />;
  }

  return (
    <AuthCard
      title="Crea il tuo account"
      subtitle="Inizia il tuo percorso di benessere con calma e chiarezza"
      footer={
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2">
            <span>Hai già un account?</span>
            <Link
              href="/login"
              className="text-primary hover:text-primary-container font-semibold hover:underline"
            >
              Accedi ora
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

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Account Credentials Section */}
        <div className="space-y-3.5 pb-4 border-b border-outline-variant/80">
          <span className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant block">
            Credenziali di accesso
          </span>

          <div>
            <label
              htmlFor="register-email"
              className="text-xs font-semibold text-on-surface block mb-1.5"
            >
              Email *
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
                <Mail className="w-4 h-4" />
              </div>
              <input
                id="register-email"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="register-password"
                className="text-xs font-semibold text-on-surface block mb-1.5"
              >
                Password *
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="register-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimo 8 caratteri"
                  disabled={submitting}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="register-confirm-password"
                className="text-xs font-semibold text-on-surface block mb-1.5"
              >
                Conferma password *
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="register-confirm-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ripeti la password"
                  disabled={submitting}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Optional Profile Parameters */}
        <div className="space-y-3.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant block">
            Profilo fisico (opzionale)
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="register-height"
                className="text-xs font-semibold text-on-surface block mb-1.5"
              >
                Altezza (cm)
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
                  <Ruler className="w-4 h-4" />
                </div>
                <input
                  id="register-height"
                  type="number"
                  min="50"
                  max="260"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  placeholder="es. 175"
                  disabled={submitting}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="register-weight"
                className="text-xs font-semibold text-on-surface block mb-1.5"
              >
                Peso attuale (kg)
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
                  <Scale className="w-4 h-4" />
                </div>
                <input
                  id="register-weight"
                  type="text"
                  inputMode="decimal"
                  value={weightKg}
                  onChange={(e) => setWeightKg(sanitizeDecimalInput(e.target.value))}
                  placeholder="es. 72,5"
                  disabled={submitting}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl pl-10 pr-3.5 py-2.5 text-sm font-label-data-sm text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="register-birthdate"
                className="text-xs font-semibold text-on-surface block mb-1.5"
              >
                Data di nascita
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
                  <Calendar className="w-4 h-4" />
                </div>
                <input
                  id="register-birthdate"
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  disabled={submitting}
                  className="w-full bg-surface-container border border-outline-variant rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
                />
              </div>
            </div>

            <div>
              <span className="text-xs font-semibold text-on-surface block mb-1.5">
                Sesso
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSex('M')}
                  disabled={submitting}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    sex === 'M'
                      ? 'bg-primary/15 border-primary text-primary'
                      : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Uomo
                </button>
                <button
                  type="button"
                  onClick={() => setSex('F')}
                  disabled={submitting}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    sex === 'F'
                      ? 'bg-primary/15 border-primary text-primary'
                      : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Donna
                </button>
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="register-activity"
              className="text-xs font-semibold text-on-surface block mb-1.5"
            >
              Livello di attività
            </label>
            <select
              id="register-activity"
              value={lifestyleMultiplier}
              onChange={(e) => setLifestyleMultiplier(e.target.value)}
              disabled={submitting}
              className="w-full bg-surface-container border border-outline-variant rounded-xl px-3 pr-8 py-2.5 text-sm text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition disabled:opacity-50"
            >
              <option value="1.2">Sedentario</option>
              <option value="1.375">Leggero (1–3 / sett.)</option>
              <option value="1.55">Moderato (3–5 / sett.)</option>
              <option value="1.725">Intenso (6–7 / sett.)</option>
            </select>
          </div>
        </div>

        {/* Altcha Verification */}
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
              <span>Creazione account...</span>
            </>
          ) : (
            <>
              <span>Crea account</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </form>
    </AuthCard>
  );
}
