'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AppLayout } from '../../components/layout/app-layout';
import { apiClient } from '../../lib/api';
import { Camera, Calendar, AlertCircle } from 'lucide-react';

function ProgressMediaImage({
  mediaId,
  alt,
  className,
}: {
  mediaId: string;
  alt: string;
  className?: string;
}) {
  const [mediaSrc, setMediaSrc] = useState<{ id: string; url: string } | null>(null);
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
      <div className="w-full h-full flex flex-col items-center justify-center text-slate-500 text-[11px] gap-1 p-2 text-center">
        <AlertCircle size={18} className="text-red-400/80" />
        <span>Immagine non disponibile</span>
      </div>
    );
  }

  if (!mediaSrc || mediaSrc.id !== mediaId) {
    return <div className="w-full h-full bg-slate-800/60 animate-pulse" />;
  }

  return <img src={mediaSrc.url} alt={alt} className={className} />;
}

export default function ProgressPage() {
  const [mediaList, setMediaList] = useState<any[]>([]);
  const [measurements, setMeasurements] = useState<any[]>([]);
  const [weightKg, setWeightKg] = useState<string>('');
  const [bodyFat, setBodyFat] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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
    } catch (err: any) {
      console.error('Failed to fetch progress:', err);
      setErrorMessage(
        err?.response?.data?.message ||
          err?.message ||
          'Errore durante il caricamento dei progressi fisici.'
      );
    }
  };

  useEffect(() => {
    void fetchProgress();
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setUploading(true);
    setErrorMessage(null);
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
      await fetchProgress();
    } catch (err: any) {
      console.error('Failed to upload progress photo:', err);
      setErrorMessage(
        err?.response?.data?.message ||
          err?.message ||
          'Errore durante il caricamento della foto progresso.'
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <AppLayout>
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
            Progressi Fisici & Foto <Camera size={22} className="text-pink-400" />
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Visualizza la trasformazione corporea e aggiorna le tue misurazioni
          </p>
        </div>

        {errorMessage && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Form Caricamento Nuova Foto + Misurazione Sincronizzata */}
        <form onSubmit={handleUpload} className="bg-[#131b26] border border-[#1f2b3d] p-6 rounded-2xl flex flex-col gap-4">
          <h3 className="text-sm font-bold text-slate-200">Carica Foto Progresso con Misurazione</h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Seleziona Immagine</label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                required
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-400 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-pink-500/10 file:text-pink-400 hover:file:bg-pink-500/20 cursor-pointer"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Peso Corporeo (kg)</label>
              <input
                type="text"
                inputMode="decimal"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value.replace(/[^0-9.,]/g, ''))}
                placeholder="es. 78.5"
                className="w-full bg-[#0b0f17] border border-[#1f2b3d] rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-pink-500"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Massa Grassa % (Opzionale)</label>
              <input
                type="text"
                inputMode="decimal"
                value={bodyFat}
                onChange={(e) => setBodyFat(e.target.value.replace(/[^0-9.,]/g, ''))}
                placeholder="es. 14.5"
                className="w-full bg-[#0b0f17] border border-[#1f2b3d] rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-pink-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={uploading || !selectedFile}
            className="self-end px-5 py-2 bg-pink-500 hover:bg-pink-600 text-white rounded-xl text-xs font-semibold transition disabled:opacity-50 shadow-lg shadow-pink-500/20"
          >
            {uploading ? 'Caricamento in corso...' : 'Carica e Sincronizza'}
          </button>
        </form>

        {/* Gallery Foto */}
        <div>
          <h3 className="text-sm font-bold text-slate-200 mb-3">Galleria Trasformazione</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {mediaList.map((media) => (
              <div key={media.id} className="bg-[#131b26] border border-[#1f2b3d] rounded-2xl overflow-hidden group">
                <div className="aspect-[3/4] bg-slate-900 relative">
                  <ProgressMediaImage
                    mediaId={media.id}
                    alt="Progresso"
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                  />
                </div>
                <div className="p-3 text-[11px] text-slate-400 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Calendar size={13} /> {new Date(media.createdAt).toLocaleDateString('it-IT')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
