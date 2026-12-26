'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { apiClient, getApiErrorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import {
  FileText,
  Trash2,
  ToggleLeft,
  ToggleRight,
  Eye,
  AlertCircle,
  CheckCircle2,
  Loader2,
  FileUp,
  X,
} from 'lucide-react';

interface DocumentItem {
  id: string;
  title: string;
  category: 'BLOODWORK' | 'MEDICAL_REPORT' | 'COACH_PLAN' | 'BIOMETRICS' | 'OTHER';
  originalFilename: string;
  mimeType: string;
  tokenEstimate: number;
  isActiveInRag: boolean;
  createdAt: string;
  extractedMarkdown?: string;
}

const CATEGORY_LABELS: Record<string, { label: string; color: string }> = {
  BLOODWORK: { label: 'Esami Ematici', color: 'bg-error-container text-on-error-container border-error/25' },
  MEDICAL_REPORT: { label: 'Referto Medico', color: 'bg-tertiary-container text-on-tertiary-container border-tertiary/25' },
  COACH_PLAN: { label: 'Scheda Coach', color: 'bg-primary/10 text-primary border-primary/25' },
  BIOMETRICS: { label: 'Biometria / Misure', color: 'bg-secondary-container text-on-secondary-container border-secondary/25' },
  OTHER: { label: 'Altro Documento', color: 'bg-surface-container text-on-surface-variant border-outline-variant' },
};

export function DocumentManager() {
  const { user, isLoading: authLoading } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [uploading, setUploading] = useState<boolean>(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [category, setCategory] = useState<string>('BLOODWORK');
  const [customTitle, setCustomTitle] = useState<string>('');
  const [activeModalDoc, setActiveModalDoc] = useState<DocumentItem | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/documents');
      const raw = res.data?.data ?? res.data ?? [];
      setDocuments(Array.isArray(raw) ? (raw as DocumentItem[]) : []);
    } catch (err: unknown) {
      console.warn('Errore recupero documenti:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    apiClient
      .get('/documents')
      .then((res) => {
        if (!active) return;
        const raw = res.data?.data ?? res.data ?? [];
        setDocuments(Array.isArray(raw) ? (raw as DocumentItem[]) : []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        console.warn('Errore recupero documenti:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      if (!customTitle) {
        setCustomTitle(file.name.replace(/\.[^/.]+$/, ''));
      }
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setUploading(true);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('category', category);
      if (customTitle.trim()) {
        formData.append('title', customTitle.trim());
      }

      await apiClient.post('/documents/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setFeedback({ type: 'success', message: 'Documento caricato e aggiunto al contesto del Coach AI!' });
      setSelectedFile(null);
      setCustomTitle('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await fetchDocuments();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: getApiErrorMessage(err, 'Errore durante il caricamento o la lettura del documento.'),
      });
    } finally {
      setUploading(false);
    }
  };

  const handleToggleRag = async (id: string) => {
    try {
      await apiClient.patch(`/documents/${id}/toggle`);
      setDocuments((prev) =>
        prev.map((d) => (d.id === id ? { ...d, isActiveInRag: !d.isActiveInRag } : d))
      );
    } catch (err: unknown) {
      console.error('Errore toggle contesto:', err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Sei sicuro di voler rimuovere questo documento dalla memoria del Coach AI?')) return;
    try {
      await apiClient.delete(`/documents/${id}`);
      setDocuments((prev) => prev.filter((d) => d.id !== id));
    } catch (err: unknown) {
      console.error('Errore eliminazione documento:', err);
    }
  };

  const handleViewDetails = async (id: string) => {
    try {
      const res = await apiClient.get(`/documents/${id}`);
      setActiveModalDoc((res.data?.data ?? res.data) as DocumentItem);
    } catch (err: unknown) {
      console.error('Errore caricamento dettaglio documento:', err);
    }
  };

  const totalTokens = documents
    .filter((d) => d.isActiveInRag)
    .reduce((sum, d) => sum + (d.tokenEstimate || 0), 0);

  return (
    <div className="bg-surface-container-low border border-outline-variant p-5 sm:p-6 rounded-2xl flex flex-col gap-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-secondary-container border border-secondary/25 text-on-secondary-container rounded-xl shrink-0">
            <FileText size={20} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-on-surface">
              Documenti Clinici e Schede
            </h3>
            <p className="text-xs text-on-surface-variant">
              Carica analisi del sangue, referti o schede precedenti (PDF, Markdown, TXT) per personalizzare i consigli del Coach
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <span className="text-[11px] px-3 py-1 bg-surface-container text-on-surface-variant border border-outline-variant rounded-full tabular-nums">
            ~{totalTokens.toLocaleString()} token attivi
          </span>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-primary/10 border-primary/30 text-primary'
              : 'bg-error-container border-error/30 text-on-error-container'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Upload Box */}
      <form onSubmit={handleUpload} className="bg-surface-container border border-outline-variant p-4 rounded-xl flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-[11px] font-semibold text-on-surface-variant mb-1 block">Titolo Documento</label>
            <input
              type="text"
              placeholder="es. Esami del Sangue Ottobre 2026"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              className="w-full bg-surface-container-low border border-outline-variant text-on-surface placeholder:text-outline text-xs rounded-xl p-2.5 focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="text-[11px] font-semibold text-on-surface-variant mb-1 block">Categoria Documento</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full bg-surface-container-low border border-outline-variant text-on-surface text-xs rounded-xl p-2.5 focus:outline-none focus:border-primary"
            >
              <option value="BLOODWORK">Esami Ematici / Analisi del Sangue</option>
              <option value="MEDICAL_REPORT">Referto Medico / Visita Specialistica</option>
              <option value="COACH_PLAN">Scheda di Allenamento Precedente</option>
              <option value="BIOMETRICS">DEXA / Plicometria / Misure Corporee</option>
              <option value="OTHER">Altro Documento Testuale</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-on-surface-variant mb-1 block">Seleziona File (.pdf, .md, .txt)</label>
            <input
              type="file"
              ref={fileInputRef}
              accept=".pdf,.md,.txt,text/plain,text/markdown,application/pdf"
              onChange={handleFileSelect}
              className="w-full text-xs text-on-surface-variant file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-primary/15 file:text-primary hover:file:bg-primary/25 cursor-pointer"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 pt-2">
          <p className="text-[11px] text-on-surface-variant">
            Viene estratto solo il testo utile per guidare i suggerimenti clinici.
          </p>
          <button
            type="submit"
            disabled={!selectedFile || uploading}
            className="flex items-center justify-center gap-2 px-5 py-2 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold shadow-sm transition-colors disabled:opacity-40 cursor-pointer shrink-0"
          >
            {uploading ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Elaborazione in corso...
              </>
            ) : (
              <>
                <FileUp size={14} /> Carica Documento
              </>
            )}
          </button>
        </div>
      </form>

      {/* Lista Documenti */}
      <div className="flex flex-col gap-2.5">
        <h4 className="text-xs font-semibold text-on-surface uppercase tracking-wider tabular-nums">
          Documenti Salvati ({documents.length})
        </h4>

        {loading ? (
          <div className="py-8 text-center text-xs text-on-surface-variant flex items-center justify-center gap-2">
            <Loader2 size={16} className="animate-spin text-primary" /> Caricamento documenti in corso...
          </div>
        ) : documents.length === 0 ? (
          <div className="py-8 text-center text-xs text-on-surface-variant bg-surface-container border border-dashed border-outline-variant rounded-xl px-4">
            Nessun documento caricato finora. Aggiungi un referto o una scheda per arricchire i consigli del Coach.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5">
            {documents.map((doc) => {
              const catConfig = CATEGORY_LABELS[doc.category] || CATEGORY_LABELS.OTHER;
              return (
                <div
                  key={doc.id}
                  className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    doc.isActiveInRag
                      ? 'bg-surface-container border-outline-variant'
                      : 'bg-surface-container/50 border-outline-variant/60 opacity-65'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2 bg-surface-container-low border border-outline-variant text-on-surface-variant rounded-lg shrink-0 mt-0.5">
                      <FileText size={16} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-on-surface">{doc.title}</span>
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${catConfig.color}`}
                        >
                          {catConfig.label}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface-container-low border border-outline-variant text-on-surface-variant tabular-nums">
                          ~{doc.tokenEstimate} token
                        </span>
                      </div>
                      <p className="text-[11px] text-on-surface-variant mt-0.5 truncate tabular-nums">
                        File: {doc.originalFilename} • {new Date(doc.createdAt).toLocaleDateString('it-IT')}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleRag(doc.id)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
                        doc.isActiveInRag
                          ? 'bg-primary/10 text-primary border-primary/25 hover:bg-primary/15'
                          : 'bg-surface-container-low text-on-surface-variant border-outline-variant hover:text-on-surface'
                      }`}
                      title="Attiva o disattiva l'uso di questo documento nei consigli AI"
                    >
                      {doc.isActiveInRag ? (
                        <>
                          <ToggleRight size={16} className="text-primary" />
                          <span>Attivo</span>
                        </>
                      ) : (
                        <>
                          <ToggleLeft size={16} className="text-outline" />
                          <span>Escluso</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleViewDetails(doc.id)}
                      className="p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded-lg transition-colors cursor-pointer"
                      title="Visualizza testo estratto"
                      aria-label="Visualizza testo estratto"
                    >
                      <Eye size={16} />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(doc.id)}
                      className="p-1.5 text-outline hover:text-error hover:bg-error-container/60 rounded-lg transition-colors cursor-pointer"
                      title="Elimina documento"
                      aria-label="Elimina documento"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Visualizzazione Testo Estratto */}
      {activeModalDoc && (
        <div
          className="fixed inset-0 z-50 bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveModalDoc(null)}
        >
          <div
            className="bg-surface-container border border-outline-variant text-on-surface rounded-2xl max-w-2xl w-full max-h-[80vh] flex flex-col shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 border-b border-outline-variant flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-on-surface truncate">{activeModalDoc.title}</h4>
                <p className="text-xs text-on-surface-variant tabular-nums truncate">
                  {activeModalDoc.originalFilename} • ~{activeModalDoc.tokenEstimate} token stimati
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModalDoc(null)}
                aria-label="Chiudi"
                className="p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded-xl transition-colors cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 sm:p-5 overflow-y-auto font-sans text-xs text-on-surface whitespace-pre-wrap leading-relaxed bg-surface-container-low">
              {activeModalDoc.extractedMarkdown || 'Nessun contenuto testuale disponibile.'}
            </div>
            <div className="p-3.5 border-t border-outline-variant flex justify-end">
              <button
                type="button"
                onClick={() => setActiveModalDoc(null)}
                className="px-4 py-2 bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface text-xs font-medium rounded-xl transition-colors cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

