'use client';

import React, { useState, useEffect, useRef } from 'react';
import { UploadCloud, CheckCircle2, AlertCircle, FileText, X } from 'lucide-react';
import { getApiErrorMessage } from '../../lib/api';

export interface SmartImportRow {
  id: number;
  day: string;
  exercise: string;
  sets: number;
  reps: string;
  weight: string;
}

interface SmartModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  onSave: (data: SmartImportRow[]) => Promise<void>;
}

function parseCsvRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        currentCell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c.length > 0)) {
    rows.push(currentRow);
  }
  return rows;
}

export function SmartImportModal({ isOpen, onClose, title, onSave }: SmartModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [parsedData, setParsedData] = useState<SmartImportRow[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setStep(1);
      setParsedData([]);
      setIsSaving(false);
      setError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = (event.target?.result as string) || '';
      const allRows = parseCsvRows(text);
      const dataRows = allRows.slice(1);

      if (dataRows.length === 0) {
        setParsedData([]);
        setError('Il file CSV non contiene alcuna riga di esercizi valida oltre all\'intestazione.');
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        return;
      }

      const rows: SmartImportRow[] = dataRows.map((parts, idx) => ({
        id: idx,
        day: parts[0] || 'Giorno A',
        exercise: parts[1] || 'Esercizio',
        sets: Math.max(1, Number(parts[2]) || 3),
        reps: parts[3] || '8-12',
        weight: parts[4] || '50kg',
      }));
      setError(null);
      setParsedData(rows);
      setStep(3); // Vai direttamente all'anteprima e modifica
    };
    reader.readAsText(file);
  };

  const handleSave = async () => {
    if (parsedData.length === 0) {
      setError('Nessuna riga valida da salvare.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await onSave(parsedData);
      onClose();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Errore durante il salvataggio della scheda.'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-surface-container border border-outline-variant text-on-surface rounded-2xl w-full max-w-2xl overflow-hidden shadow-xl flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between p-5 border-b border-outline-variant bg-surface-container-low">
          <div>
            <h3 className="text-base font-semibold text-on-surface">{title}</h3>
            <p className="text-xs text-on-surface-variant">Importazione Guidata CSV</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="text-on-surface-variant hover:text-on-surface p-1.5 rounded-xl hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1">
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0 text-error" />
              <span>{error}</span>
            </div>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-4">
              <div className="bg-primary/10 border border-primary/25 p-4 rounded-xl flex items-start gap-3">
                <FileText className="text-primary shrink-0 mt-0.5" size={20} />
                <div className="text-xs text-on-surface-variant leading-relaxed">
                  <p className="font-semibold text-primary mb-1">Struttura richiesta per il file:</p>
                  <p>
                    Il file CSV deve contenere le colonne:{' '}
                    <span className="font-medium text-on-surface">Giorno, Esercizio, Serie, Ripetizioni, Carico</span>.
                  </p>
                </div>
              </div>

              <div className="border-2 border-dashed border-outline-variant hover:border-primary/50 rounded-xl p-8 flex flex-col items-center justify-center gap-3 bg-surface-container-low transition-colors text-center cursor-pointer relative">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleFileUpload}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
                <UploadCloud size={36} className="text-primary" />
                <div>
                  <p className="text-sm font-semibold text-on-surface">Trascina qui il file o clicca per caricare</p>
                  <p className="text-xs text-on-surface-variant mt-0.5">Formati supportati: CSV, TXT</p>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2 text-primary text-xs font-semibold">
                <CheckCircle2 size={16} className="shrink-0" />
                <span>File letto con successo! Verifica i dati prima di salvare:</span>
              </div>

              <div className="overflow-x-auto border border-outline-variant rounded-xl bg-surface-container-low">
                <table className="w-full text-left text-xs text-on-surface">
                  <thead className="bg-surface-container-high text-on-surface-variant uppercase text-[10px] tracking-wider border-b border-outline-variant">
                    <tr>
                      <th className="p-3 whitespace-nowrap">Giorno</th>
                      <th className="p-3 whitespace-nowrap">Esercizio</th>
                      <th className="p-3 whitespace-nowrap">Serie</th>
                      <th className="p-3 whitespace-nowrap">Reps</th>
                      <th className="p-3 whitespace-nowrap">Carico</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/60">
                    {parsedData.map((row, i) => (
                      <tr key={i} className="hover:bg-surface-container/60">
                        <td className="p-3 font-medium text-on-surface whitespace-nowrap">{row.day}</td>
                        <td className="p-3">{row.exercise}</td>
                        <td className="p-3 tabular-nums whitespace-nowrap">{row.sets}</td>
                        <td className="p-3 tabular-nums whitespace-nowrap">{row.reps}</td>
                        <td className="p-3 tabular-nums whitespace-nowrap">{row.weight}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-outline-variant flex justify-end gap-2.5 bg-surface-container-low">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface bg-surface-container hover:bg-surface-container-high border border-outline-variant transition-colors cursor-pointer"
          >
            Annulla
          </button>
          {step === 3 && (
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || parsedData.length === 0}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-primary hover:bg-primary-container text-on-primary shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? 'Salvataggio...' : 'Conferma e Salva'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
