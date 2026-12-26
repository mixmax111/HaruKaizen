'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  User,
  Scale,
  Ruler,
  Calendar,
  Activity,
  Check,
  Loader2,
  AlertCircle,
  Smartphone,
  QrCode,
} from 'lucide-react';
import {
  EXPERIENCE_MODE_METADATA,
  ExperienceMode,
} from '@harukaizen/shared';
import { useAuth } from '../../lib/auth-context';
import { useExperienceMode } from '../../lib/experience-mode-context';
import { apiClient } from '../../lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { MobilePairingModal } from '../pairing/MobilePairingModal';
import { MedicalDisclaimerBanner } from '../common/MedicalDisclaimerBanner';

interface ProfileSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialWeight?: number;
}

interface ProfileUpdatePayload {
  weightKg?: number;
  heightCm?: number;
  birthDate?: string;
  sex?: string;
  lifestyleMultiplier?: number;
}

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

function extractApiError(err: unknown, fallback: string): string {
  if (typeof err === 'object' && err !== null) {
    const maybeErr = err as {
      response?: { data?: { message?: string | string[] } };
      message?: string;
    };
    const apiMessage = maybeErr.response?.data?.message;
    if (Array.isArray(apiMessage) && apiMessage.length > 0) {
      return apiMessage.join(', ');
    }
    if (typeof apiMessage === 'string' && apiMessage.trim()) {
      return apiMessage;
    }
    if (typeof maybeErr.message === 'string' && maybeErr.message.trim()) {
      return maybeErr.message;
    }
  }
  return fallback;
}

function ProfileSettingsDialog({
  onClose,
  initialWeight,
  isPairingModalOpen,
  onOpenPairing,
}: {
  onClose: () => void;
  initialWeight?: number;
  isPairingModalOpen: boolean;
  onOpenPairing: () => void;
}) {
  const { user, refreshProfile } = useAuth();
  const { experienceMode, setExperienceMode, isUpdating: isUpdatingMode } =
    useExperienceMode();
  const queryClient = useQueryClient();

  const [weightKg, setWeightKg] = useState<string>(
    initialWeight !== undefined && initialWeight !== null
      ? String(initialWeight)
      : ''
  );
  const [heightCm, setHeightCm] = useState<string>(
    user?.heightCm ? String(user.heightCm) : ''
  );
  const [birthDate, setBirthDate] = useState<string>(
    user?.birthDate ? user.birthDate.split('T')[0] : ''
  );
  const [sex, setSex] = useState<string>(user?.sex || 'M');
  const [lifestyleMultiplier, setLifestyleMultiplier] = useState<number>(
    user?.lifestyleMultiplier || 1.55
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting && !isPairingModalOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPairingModalOpen, isSubmitting, onClose]);

  // Calcolo dinamico dell'età
  const calculatedAge = useMemo(() => {
    if (!birthDate) return null;
    const birth = new Date(birthDate);
    if (isNaN(birth.getTime())) return null;
    const now = new Date();
    let age = now.getFullYear() - birth.getFullYear();
    const m = now.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) {
      age--;
    }
    return age >= 0 && age < 130 ? age : null;
  }, [birthDate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const payload: ProfileUpdatePayload = {};

      const normalizedWeight = weightKg.trim().replace(',', '.');
      if (normalizedWeight) {
        const parsedWeight = parseFloat(normalizedWeight);
        if (isNaN(parsedWeight) || parsedWeight < 30 || parsedWeight > 300) {
          setErrorMessage(
            'Inserisci un peso valido compreso tra 30 e 300 kg (es. 80.5).'
          );
          setIsSubmitting(false);
          return;
        }
        payload.weightKg = Math.round(parsedWeight * 100) / 100;
      }

      const normalizedHeight = heightCm.trim().replace(',', '.');
      if (normalizedHeight && !isNaN(Number(normalizedHeight))) {
        payload.heightCm = parseFloat(normalizedHeight);
      }
      if (birthDate) {
        payload.birthDate = birthDate;
      }
      if (sex) {
        payload.sex = sex;
      }
      if (lifestyleMultiplier) {
        payload.lifestyleMultiplier = lifestyleMultiplier;
      }

      await apiClient.patch('/users/me', payload);

      await Promise.all([
        refreshProfile(),
        queryClient.invalidateQueries({ queryKey: ['telemetry'] }),
        queryClient.invalidateQueries({ queryKey: ['measurements'] }),
      ]);

      setSuccessMessage('Profilo e biometria aggiornati con successo!');
      setTimeout(() => {
        setSuccessMessage(null);
        onClose();
      }, 1200);
    } catch (err: unknown) {
      setErrorMessage(
        extractApiError(
          err,
          'Errore durante l’aggiornamento del profilo utente.'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 dark:bg-black/70 backdrop-blur-sm"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-settings-title"
        className="relative w-full max-w-lg max-h-[90vh] bg-surface-container-low border border-outline-variant rounded-2xl shadow-xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-outline-variant bg-surface-container/60 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary border border-primary/20">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="profile-settings-title"
                className="font-display text-lg font-semibold text-on-surface"
              >
                Profilo &amp; Biometria
              </h2>
              <p className="font-sans text-xs text-on-surface-variant">
                {user?.email || 'Account HaruKaizen'} •{' '}
                {user?.role === 'ADMIN' ? 'Amministratore' : 'Account Personale'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra profilo"
            className="p-2 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {errorMessage && (
            <div className="p-3 rounded-xl bg-error-container border border-error/30 text-on-error-container flex items-center gap-2 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="p-3 rounded-xl bg-primary/10 border border-primary/25 text-primary flex items-center gap-2 text-xs font-medium">
              <Check className="w-4 h-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Grid Peso e Altezza */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-sans text-xs font-medium text-on-surface-variant mb-1.5 flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5 text-primary" />
                <span>Peso corporeo attuale (kg)</span>
              </label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="es. 76.5 o 80,5"
                value={weightKg}
                onChange={(e) => setWeightKg(sanitizeDecimalInput(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container border border-outline-variant focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-on-surface text-sm font-label-data-sm transition-colors"
              />
              <p className="font-sans text-[11px] text-outline mt-1">
                Aggiunge automaticamente una nuova pesata nel grafico.
              </p>
            </div>

            <div>
              <label className="font-sans text-xs font-medium text-on-surface-variant mb-1.5 flex items-center gap-1.5">
                <Ruler className="w-3.5 h-3.5 text-secondary" />
                <span>Altezza (cm)</span>
              </label>
              <input
                type="number"
                step="1"
                min="100"
                max="250"
                placeholder="es. 178"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container border border-outline-variant focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-on-surface text-sm font-label-data-sm transition-colors"
              />
              <p className="font-sans text-[11px] text-outline mt-1">
                Usata per stimare il tuo fabbisogno energetico.
              </p>
            </div>
          </div>

          {/* Grid Data di Nascita e Sesso */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-sans text-xs font-medium text-on-surface-variant mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-tertiary" />
                  <span>Data di nascita</span>
                </span>
                {calculatedAge !== null && (
                  <span className="text-[11px] font-semibold text-primary font-label-data-sm">
                    {calculatedAge} anni
                  </span>
                )}
              </label>
              <input
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container border border-outline-variant focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-on-surface text-sm font-label-data-sm transition-colors"
              />
            </div>

            <div>
              <label className="font-sans block text-xs font-medium text-on-surface-variant mb-1.5">
                Sesso biologico
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSex('M')}
                  className={`py-2.5 px-3 rounded-xl font-sans text-xs font-medium border text-center transition-colors cursor-pointer ${
                    sex === 'M'
                      ? 'bg-primary/15 border-primary text-primary font-semibold'
                      : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  Maschio (M)
                </button>
                <button
                  type="button"
                  onClick={() => setSex('F')}
                  className={`py-2.5 px-3 rounded-xl font-sans text-xs font-medium border text-center transition-colors cursor-pointer ${
                    sex === 'F'
                      ? 'bg-primary/15 border-primary text-primary font-semibold'
                      : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  Femmina (F)
                </button>
              </div>
            </div>
          </div>

          {/* Moltiplicatore Stile di Vita */}
          <div>
            <label className="font-sans text-xs font-medium text-on-surface-variant mb-1.5 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-primary" />
              <span>Livello di attività quotidiana</span>
            </label>
            <select
              value={lifestyleMultiplier}
              onChange={(e) => setLifestyleMultiplier(parseFloat(e.target.value))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container border border-outline-variant focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-on-surface text-xs font-sans transition-colors"
            >
              <option value={1.2}>
                1.20 - Sedentario (Lavoro d&apos;ufficio, nessun esercizio sistematico)
              </option>
              <option value={1.375}>
                1.375 - Leggermente attivo (1-3 allenamenti/settimana o camminate)
              </option>
              <option value={1.55}>
                1.55 - Moderatamente attivo (3-5 allenamenti/settimana)
              </option>
              <option value={1.725}>
                1.725 - Molto attivo (6-7 allenamenti intensi/settimana)
              </option>
              <option value={1.9}>
                1.90 - Estremamente attivo (Atleta agonista / lavoro manuale pesante)
              </option>
            </select>
          </div>

          {/* Modalità Esperienza UI (100% gratuita, cambio istantaneo) */}
          <div className="p-3.5 rounded-xl bg-surface-container border border-outline-variant space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans text-xs font-semibold text-on-surface">
                Modalità interfaccia
              </span>
              <span className="text-[11px] font-medium text-primary">
                Sempre gratuita
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isUpdatingMode}
                onClick={() => void setExperienceMode(ExperienceMode.SIMPLE)}
                className={`py-2 px-3 rounded-xl font-sans text-xs font-semibold border transition-colors cursor-pointer ${
                  experienceMode === ExperienceMode.SIMPLE
                    ? 'bg-primary/15 border-primary text-primary'
                    : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {EXPERIENCE_MODE_METADATA[ExperienceMode.SIMPLE].label}
              </button>
              <button
                type="button"
                disabled={isUpdatingMode}
                onClick={() => void setExperienceMode(ExperienceMode.ADVANCED)}
                className={`py-2 px-3 rounded-xl font-sans text-xs font-semibold border transition-colors cursor-pointer ${
                  experienceMode === ExperienceMode.ADVANCED
                    ? 'bg-primary/15 border-primary text-primary'
                    : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {EXPERIENCE_MODE_METADATA[ExperienceMode.ADVANCED].label}
              </button>
            </div>
            <p className="font-sans text-[11px] text-on-surface-variant leading-relaxed">
              {EXPERIENCE_MODE_METADATA[experienceMode].description}
            </p>
          </div>

          {/* Collegamento Smartphone (QR) */}
          <div className="p-3.5 rounded-xl bg-surface-container border border-outline-variant flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="font-sans text-xs font-semibold text-on-surface">
                  App Mobile HaruKaizen
                </p>
                <p className="font-sans text-[11px] text-on-surface-variant leading-relaxed">
                  Associa il tuo smartphone inquadrando un QR Code temporaneo.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenPairing}
              className="px-3.5 py-2 rounded-xl bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>Collega Smartphone (QR)</span>
            </button>
          </div>

          <MedicalDisclaimerBanner />

          {/* Footer Actions */}
          <div className="pt-4 border-t border-outline-variant flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl font-sans text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 rounded-xl font-sans text-xs font-semibold bg-primary hover:bg-primary-container text-on-primary transition-colors flex items-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Salvataggio...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Salva modifiche</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ProfileSettingsContainer({
  onClose,
  initialWeight,
}: {
  onClose: () => void;
  initialWeight?: number;
}) {
  const [isPairingModalOpen, setIsPairingModalOpen] = useState(false);

  return (
    <>
      <ProfileSettingsDialog
        onClose={onClose}
        initialWeight={initialWeight}
        isPairingModalOpen={isPairingModalOpen}
        onOpenPairing={() => setIsPairingModalOpen(true)}
      />
      <MobilePairingModal
        isOpen={isPairingModalOpen}
        onClose={() => setIsPairingModalOpen(false)}
      />
    </>
  );
}

export function ProfileSettingsModal({
  isOpen,
  onClose,
  initialWeight,
}: ProfileSettingsModalProps) {
  if (!isOpen) return null;

  return (
    <ProfileSettingsContainer onClose={onClose} initialWeight={initialWeight} />
  );
}
