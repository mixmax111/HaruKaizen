'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AppLayout } from '../../components/layout/app-layout';
import { apiClient } from '../../lib/api';
import {
  Camera,
  Calendar,
  AlertCircle,
  Scale,
  Upload,
  CheckCircle2,
} from 'lucide-react';

interface ProgressMediaItem {
  id: string;
  createdAt: string;
}

interface ProgressMeasurementItem {
  id: string;
  weightKg: number;
  bodyFatPercentage?: number | null;
  recordedAt?: string;
  createdAt?: string;
}

function formatDecimalWeight(weight: number): string {
  return Number.isInteger(Math.round(weight * 100) / 10)
    ? weight.toFixed(1)
    : weight.toFixed(2);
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

function ProgressMediaImage({
  mediaId,
  alt,
  className,
}: {
  mediaId: string;
  alt: string;
  className?: string;
}) {
  const [mediaSrc, setMediaSrc] = useState<{ id: string; url: string } | null>(
    null
  );
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    const controller = new AbortController();

    apiClient
      .get(`/media/file/${mediaId}`, {
        responseType: 'blob',
        signal: controller.signal,
      })
      .then((res) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(res.data);
        setMediaSrc({ id: mediaId, url: createdUrl });
        setHasError(false);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        console.error(`Failed to load progress media ${mediaId}:`, err);
        setHasError(true);
      });

    return () => {
      active = false;
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [mediaId]);

  if (hasError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center text-on-surface-variant text-xs gap-1.5 p-3 text-center bg-surface-container">
        <AlertCircle size={18} className="text-error" />
        <span>Immagine non disponibile</span>
      </div>
    );
  }

  if (!mediaSrc || mediaSrc.id !== mediaId) {
    return <div className="w-full h-full bg-surface-container animate-pulse" />;
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img src={mediaSrc.url} alt={alt} className={className} />
  );
}

export default function ProgressPage() {
  const [mediaList, setMediaList] = useState<ProgressMediaItem[]>([]);
  const [measurements, setMeasurements] = useState<ProgressMeasurementItem[]>([]);
  const [weightKg, setWeightKg] = useState<string>('');
  const [bodyFat, setBodyFat] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchProgress = async () => {
    try {
      const [mediaRes, measRes] = await Promise.all([
        apiClient.get('/media/progress'),
        apiClient.get('/measurements'),
      ]);
      setErrorMessage(null);
      setMediaList(mediaRes.data?.data || mediaRes.data || []);
      setMeasurements(measRes.data?.data || measRes.data || []);
    } catch (err: unknown) {
      console.error('Failed to fetch progress:', err);
      setErrorMessage(
        extractApiError(
          err,
          'Errore durante il caricamento dei progressi fisici.'
        )
      );
    }
  };

  useEffect(() => {
    let active = true;

    Promise.all([
      apiClient.get('/media/progress'),
      apiClient.get('/measurements'),
    ])
      .then(([mediaRes, measRes]) => {
        if (!active) return;
        setErrorMessage(null);
        setMediaList(mediaRes.data?.data || mediaRes.data || []);
        setMeasurements(measRes.data?.data || measRes.data || []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        console.error('Failed to fetch progress:', err);
        setErrorMessage(
          extractApiError(
            err,
            'Errore durante il caricamento dei progressi fisici.'
          )
        );
      });

    return () => {
      active = false;
    };
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setUploading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    const formData = new FormData();
    formData.append('file', selectedFile);
    const normalizedWeight = weightKg.trim().replace(',', '.');
    if (normalizedWeight && !isNaN(Number(normalizedWeight))) {
      formData.append('weightKg', normalizedWeight);
    }
    const normalizedBodyFat = bodyFat.trim().replace(',', '.');
    if (normalizedBodyFat && !isNaN(Number(normalizedBodyFat))) {
      formData.append('bodyFatPercentage', normalizedBodyFat);
    }

    try {
      await apiClient.post('/media/progress/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setWeightKg('');
      setBodyFat('');
      setSuccessMessage('Foto progresso salvata con successo!');
      await fetchProgress();
    } catch (err: unknown) {
      console.error('Failed to upload progress photo:', err);
      setErrorMessage(
        extractApiError(
          err,
          'Errore durante il caricamento della foto progresso.'
        )
      );
    } finally {
      setUploading(false);
    }
  };

  const latestMeasurement = measurements.length > 0 ? measurements[0] : null;

  return (
    <AppLayout breadcrumbs={['HaruKaizen', 'Progressi']}>
      <div className="flex flex-col gap-6 pb-12 max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-on-surface flex items-center gap-3">
              <span>Progressi Fisici &amp; Foto</span>
              <span className="w-9 h-9 rounded-xl bg-secondary-container border border-secondary/25 flex items-center justify-center text-on-secondary-container shrink-0">
                <Camera className="w-4 h-4" />
              </span>
            </h1>
            <p className="font-sans text-sm text-on-surface-variant mt-1">
              Osserva la tua trasformazione nel tempo e associa ogni foto alle tue misurazioni.
            </p>
          </div>

          {latestMeasurement && (
            <div className="inline-flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-surface-container-low border border-outline-variant shadow-sm shrink-0">
              <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                <Scale className="w-4 h-4" />
              </div>
              <div>
                <div className="font-sans text-[11px] text-on-surface-variant">
                  Ultima rilevazione
                </div>
                <div className="font-label-data-md text-sm font-semibold text-on-surface">
                  {formatDecimalWeight(Number(latestMeasurement.weightKg))} kg
                  {latestMeasurement.bodyFatPercentage != null &&
                    ` • ${Number(latestMeasurement.bodyFatPercentage).toFixed(1)}%`}
                </div>
              </div>
            </div>
          )}
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs font-medium flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-3.5 rounded-xl bg-primary/10 border border-primary/25 text-primary text-xs font-medium flex items-center gap-2">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Form Caricamento Nuova Foto + Misurazione Sincronizzata */}
        <form
          onSubmit={handleUpload}
          className="bg-surface-container-low border border-outline-variant p-6 rounded-2xl shadow-sm flex flex-col gap-5"
        >
          <div>
            <h2 className="font-display text-lg font-semibold text-on-surface">
              Aggiungi una nuova foto progresso
            </h2>
            <p className="font-sans text-xs text-on-surface-variant mt-0.5">
              Carica un&apos;immagine e, se vuoi, registra peso e massa grassa insieme.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="font-sans text-xs font-medium text-on-surface-variant block mb-1.5">
                Immagine
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                required
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-on-surface-variant file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border file:border-outline-variant file:text-xs file:font-semibold file:bg-surface-container file:text-primary hover:file:bg-surface-container-high cursor-pointer"
              />
            </div>

            <div>
              <label className="font-sans text-xs font-medium text-on-surface-variant block mb-1.5">
                Peso corporeo (kg)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={weightKg}
                onChange={(e) =>
                  setWeightKg(e.target.value.replace(/[^0-9.,]/g, ''))
                }
                placeholder="es. 78.5"
                className="w-full bg-surface-container border border-outline-variant rounded-xl px-3.5 py-2 text-sm font-label-data-sm text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
              />
            </div>

            <div>
              <label className="font-sans text-xs font-medium text-on-surface-variant block mb-1.5">
                Massa grassa % (opzionale)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={bodyFat}
                onChange={(e) =>
                  setBodyFat(e.target.value.replace(/[^0-9.,]/g, ''))
                }
                placeholder="es. 14.5"
                className="w-full bg-surface-container border border-outline-variant rounded-xl px-3.5 py-2 text-sm font-label-data-sm text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 shadow-sm cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Caricamento in corso...' : 'Salva foto'}</span>
            </button>
          </div>
        </form>

        {/* Gallery Foto */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-on-surface">
              Galleria trasformazione
            </h2>
            <span className="font-label-data-sm text-xs text-on-surface-variant">
              {mediaList.length} {mediaList.length === 1 ? 'foto' : 'foto'}
            </span>
          </div>

          {mediaList.length === 0 ? (
            <div className="rounded-2xl bg-surface-container-low border border-dashed border-outline-variant p-12 text-center flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-2xl bg-secondary-container border border-secondary/25 flex items-center justify-center text-on-secondary-container mb-1">
                <Camera className="w-5 h-5" />
              </div>
              <p className="font-sans text-sm font-semibold text-on-surface">
                Nessuna foto salvata finora
              </p>
              <p className="font-sans text-xs text-on-surface-variant max-w-sm leading-relaxed">
                Carica la tua prima foto progresso per costruire nel tempo una galleria privata della tua evoluzione.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {mediaList.map((media) => (
                <div
                  key={media.id}
                  className="bg-surface-container-low border border-outline-variant rounded-2xl overflow-hidden shadow-sm group hover:border-primary/40 transition-colors"
                >
                  <div className="aspect-[3/4] bg-surface-container relative overflow-hidden">
                    <ProgressMediaImage
                      mediaId={media.id}
                      alt="Progresso fisico"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <div className="p-3 text-xs text-on-surface-variant flex items-center justify-between border-t border-outline-variant/60">
                    <span className="flex items-center gap-1.5 font-sans">
                      <Calendar size={13} className="text-primary" />
                      {new Date(media.createdAt).toLocaleDateString('it-IT', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}

