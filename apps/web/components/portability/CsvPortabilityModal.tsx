'use client';

import React, { useState, useRef } from 'react';
import { apiClient, getApiErrorMessage } from '../../lib/api';
import {
  downloadWorkoutTemplateCsv,
  downloadNutritionTemplateCsv,
  downloadMeasurementsTemplateCsv,
  WORKOUT_TEMPLATE,
  NUTRITION_TEMPLATE,
  MEASUREMENTS_TEMPLATE,
} from '../../lib/template-generator';
import {
  X,
  UploadCloud,
  DownloadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Database,
  ArrowRight,
  ShieldCheck,
  FileCode,
  Info,
  Copy,
  Check,
  Dumbbell,
} from 'lucide-react';

interface CsvPortabilityModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  initialTarget?: PortabilityTarget;
}

type TabMode = 'import' | 'export';
export type PortabilityTarget = 'MEASUREMENTS' | 'NUTRITION_LOGS' | 'WORKOUT_LOGS';
type DuplicateStrategy = 'SKIP' | 'OVERWRITE';

interface ImportSummary {
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  errors: Array<{ row: number; message: string }>;
  createdPlanId?: string;
  createdPlanName?: string;
}

function CsvPortabilityDialog({
  onClose,
  onSuccess,
  initialTarget,
}: Omit<CsvPortabilityModalProps, 'isOpen'>) {
  const [tab, setTab] = useState<TabMode>('import');
  const [target, setTarget] = useState<PortabilityTarget>(initialTarget || 'MEASUREMENTS');
  const [strategy, setStrategy] = useState<DuplicateStrategy>('SKIP');

  // Import State
  const [csvContent, setCsvContent] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewHeaders, setPreviewHeaders] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<string[][]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  // Export State
  const [exportLoadingTarget, setExportLoadingTarget] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const clearFileSelection = () => {
    setSelectedFile(null);
    setFileName(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Client-side quick preview of CSV
  const handleCsvTextChange = (text: string, name?: string, keepFile: boolean = false) => {
    if (!keepFile) {
      clearFileSelection();
    } else if (name) {
      setFileName(name);
    }
    setCsvContent(text);
    setImportSummary(null);
    setImportError(null);

    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length > 0) {
      const headers = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
      setPreviewHeaders(headers);
      const rows = lines.slice(1, 6).map((l) =>
        l.split(',').map((c) => c.replace(/^"|"$/g, '').trim()),
      );
      setPreviewRows(rows);
    } else {
      setPreviewHeaders([]);
      setPreviewRows([]);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);
    setFileName(file.name);
    setImportSummary(null);
    setImportError(null);

    const isExcel = file.name.endsWith('.xlsx') || file.name.endsWith('.xls');
    if (isExcel) {
      setPreviewHeaders(['File Excel (.xlsx)', 'Colonne e righe elaborate automaticamente dal server']);
      setPreviewRows([['Formato binario Excel supportato', 'Auto-split Serie x Ripetizioni attivo']]);
      setCsvContent('');
    } else {
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result as string;
        handleCsvTextChange(text, file.name, true);
      };
      reader.readAsText(file);
    }
  };

  const handleCopyErrorLog = () => {
    if (!importSummary || importSummary.errors.length === 0) return;
    const textToCopy = importSummary.errors
      .map((e) => `Riga ${e.row}: ${e.message}`)
      .join('\n');
    navigator.clipboard.writeText(textToCopy);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const handleExecuteImport = async () => {
    if (!selectedFile && !csvContent.trim()) {
      setImportError('Inserisci o carica un file CSV/XLSX prima di avviare l\'importazione.');
      return;
    }

    setIsImporting(true);
    setImportError(null);
    setImportSummary(null);

    try {
      let response;
      if (selectedFile) {
        const formData = new FormData();
        formData.append('target', target);
        formData.append('duplicateStrategy', strategy);
        formData.append('file', selectedFile);
        response = await apiClient.post('/portability/import-csv', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      } else {
        response = await apiClient.post('/portability/import-csv', {
          target,
          csvContent,
          duplicateStrategy: strategy,
        });
      }

      // API interceptor wraps or returns data
      const summary: ImportSummary = response.data?.data || response.data;
      setImportSummary(summary);
      if (onSuccess) onSuccess();
    } catch (err: unknown) {
      setImportError(getApiErrorMessage(err, "Errore durante l'importazione"));
    } finally {
      setIsImporting(false);
    }
  };

  const handleTriggerExport = async (targetType: string, filenameFallback: string) => {
    setExportLoadingTarget(targetType);
    setExportMessage(null);

    try {
      const response = await apiClient.get(`/portability/export?target=${targetType}`, {
        responseType: 'blob',
      });

      const disposition = response.headers['content-disposition'];
      let filename = filenameFallback;
      if (disposition && disposition.indexOf('filename=') !== -1) {
        const matches = /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/.exec(disposition);
        if (matches != null && matches[1]) {
          filename = matches[1].replace(/['"]/g, '');
        }
      }

      // Trigger automatic browser download
      const contentType = typeof response.headers['content-type'] === 'string'
        ? response.headers['content-type']
        : 'application/octet-stream';
      const blob = new Blob([response.data], {
        type: contentType,
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);

      setExportMessage(`Download avviato con successo: ${filename}`);
      setTimeout(() => setExportMessage(null), 4000);
    } catch (err: unknown) {
      alert(`Errore esportazione: ${getApiErrorMessage(err, 'Impossibile completare il download')}`);
    } finally {
      setExportLoadingTarget(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 dark:bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-surface-container border border-outline-variant text-on-surface rounded-2xl w-full max-w-3xl overflow-hidden shadow-xl flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 p-5 border-b border-outline-variant bg-surface-container-low">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-on-surface flex flex-wrap items-center gap-2">
                <span>Importa ed Esporta Dati</span>
                <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant">
                  CSV / Excel / JSON
                </span>
              </h2>
              <p className="text-xs text-on-surface-variant">
                Gestisci e porta con te i tuoi dati in ogni momento, senza vincoli.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="p-1.5 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Selector Tabs */}
        <div className="flex border-b border-outline-variant bg-surface-container-low">
          <button
            type="button"
            onClick={() => setTab('import')}
            className={`flex-1 py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              tab === 'import'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <UploadCloud className="w-4 h-4 shrink-0" />
            <span>Importa CSV / Excel</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('export')}
            className={`flex-1 py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              tab === 'export'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <DownloadCloud className="w-4 h-4 shrink-0" />
            <span>Esporta Dati</span>
          </button>
        </div>

        {/* Body Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {tab === 'import' ? (
            <div className="space-y-5">
              {/* Target Selector */}
              <div>
                <label className="block text-xs font-semibold text-on-surface uppercase tracking-wider mb-2">
                  1. Seleziona tipologia di dati
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'MEASUREMENTS', label: 'Biometrie e Peso' },
                    { id: 'NUTRITION_LOGS', label: 'Diario Nutrizionale' },
                    { id: 'WORKOUT_LOGS', label: 'Allenamenti' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTarget(t.id as PortabilityTarget)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-medium border text-center transition-colors cursor-pointer ${
                        target === t.id
                          ? 'border-primary bg-primary/10 text-primary font-semibold'
                          : 'border-outline-variant bg-surface-container-low hover:bg-surface-container-high text-on-surface-variant'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Duplicate Strategy */}
              <div>
                <label className="block text-xs font-semibold text-on-surface uppercase tracking-wider mb-2">
                  2. Gestione duplicati
                </label>
                <div className="flex flex-col sm:flex-row gap-3 sm:gap-5">
                  <label className="flex items-center gap-2 text-xs text-on-surface cursor-pointer">
                    <input
                      type="radio"
                      name="strategy"
                      checked={strategy === 'SKIP'}
                      onChange={() => setStrategy('SKIP')}
                      className="accent-primary"
                    />
                    <span>Ignora duplicati (mantieni i dati attuali)</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-on-surface cursor-pointer">
                    <input
                      type="radio"
                      name="strategy"
                      checked={strategy === 'OVERWRITE'}
                      onChange={() => setStrategy('OVERWRITE')}
                      className="accent-primary"
                    />
                    <span>Sovrascrivi con i nuovi dati</span>
                  </label>
                </div>
              </div>

              {/* Template Download Ribbon */}
              <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
                      <FileSpreadsheet className="w-4 h-4 text-primary shrink-0" />
                      <span>Modelli pronti (.CSV per Excel e Fogli)</span>
                    </span>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      Scarica il formato pronto per Microsoft Excel, Google Fogli o Apple Numbers.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={downloadWorkoutTemplateCsv}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border cursor-pointer ${
                        target === 'WORKOUT_LOGS'
                          ? 'bg-primary/15 border-primary text-primary hover:bg-primary/20'
                          : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                      }`}
                    >
                      <DownloadCloud className="w-3.5 h-3.5" />
                      Template Allenamento (.CSV)
                    </button>
                    <button
                      type="button"
                      onClick={downloadNutritionTemplateCsv}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border cursor-pointer ${
                        target === 'NUTRITION_LOGS'
                          ? 'bg-primary/15 border-primary text-primary hover:bg-primary/20'
                          : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                      }`}
                    >
                      <DownloadCloud className="w-3.5 h-3.5" />
                      Template Nutrizione (.CSV)
                    </button>
                    {target === 'MEASUREMENTS' && (
                      <button
                        type="button"
                        onClick={downloadMeasurementsTemplateCsv}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border bg-primary/15 border-primary text-primary hover:bg-primary/20 cursor-pointer"
                      >
                        <DownloadCloud className="w-3.5 h-3.5" />
                        Template Biometrie (.CSV)
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Dynamic Column Schema Helper Box */}
              <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-on-surface">
                    <Info className="w-4 h-4 text-primary shrink-0" />
                    <span>
                      {target === 'WORKOUT_LOGS' && 'Colonne richieste — Scheda e Allenamento'}
                      {target === 'NUTRITION_LOGS' && 'Colonne richieste — Diario Nutrizionale'}
                      {target === 'MEASUREMENTS' && 'Colonne richieste — Biometrie e Misure'}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant">
                    Riconoscimento automatico
                  </span>
                </div>

                {target === 'WORKOUT_LOGS' && (
                  <>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {WORKOUT_TEMPLATE.headers.map((h) => (
                        <span
                          key={h}
                          className="px-2.5 py-0.5 rounded-lg bg-surface-container text-on-surface text-[11px] font-medium border border-outline-variant"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                    <p className="text-[11px] text-on-surface-variant pt-1">
                      Compatibile con export Strong e Hevy. Supporta anche formati compatti per serie e ripetizioni (es. &quot;4x10&quot; o &quot;3x8-12&quot;).
                    </p>
                  </>
                )}

                {target === 'NUTRITION_LOGS' && (
                  <>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {NUTRITION_TEMPLATE.headers.map((h) => (
                        <span
                          key={h}
                          className="px-2.5 py-0.5 rounded-lg bg-surface-container text-on-surface text-[11px] font-medium border border-outline-variant"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                    <p className="text-[11px] text-on-surface-variant pt-1">
                      Valori pasto ammessi: <span className="font-medium text-on-surface">COLAZIONE, PRANZO, CENA, SPUNTINO</span>. Compatibile con export MyFitnessPal.
                    </p>
                  </>
                )}

                {target === 'MEASUREMENTS' && (
                  <>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {MEASUREMENTS_TEMPLATE.headers.map((h) => (
                        <span
                          key={h}
                          className="px-2.5 py-0.5 rounded-lg bg-surface-container text-on-surface text-[11px] font-medium border border-outline-variant"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                    <p className="text-[11px] text-on-surface-variant pt-1">
                      Campi obbligatori: <span className="font-medium text-on-surface">Data, Peso</span>. Circonferenze corporee e % massa grassa sono opzionali.
                    </p>
                  </>
                )}
              </div>

              {/* File Upload / Paste */}
              <div>
                <label className="block text-xs font-semibold text-on-surface uppercase tracking-wider mb-2">
                  3. Carica o incolla il file CSV o Excel (.xlsx)
                </label>

                <div className="border-2 border-dashed border-outline-variant rounded-xl p-4 text-center hover:border-primary/50 transition-colors bg-surface-container-low">
                  <input
                    ref={fileInputRef}
                    type="file"
                    id="csv-file-input"
                    accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                  <label
                    htmlFor="csv-file-input"
                    className="cursor-pointer flex flex-col items-center justify-center gap-2"
                  >
                    <FileSpreadsheet className="w-8 h-8 text-primary" />
                    <span className="text-xs font-medium text-on-surface">
                      {fileName ? `File selezionato: ${fileName}` : 'Clicca per selezionare un file .csv o .xlsx'}
                    </span>
                    <span className="text-[11px] text-on-surface-variant">
                      Compatibile con export Excel, Strong, Hevy, MyFitnessPal e HaruKaizen
                    </span>
                  </label>
                </div>

                <div className="mt-3">
                  <div className="flex justify-between items-center mb-1.5">
                    <span className="text-[11px] text-on-surface-variant">Oppure incolla il testo CSV qui:</span>
                    {(csvContent || selectedFile || fileName) && (
                      <button
                        type="button"
                        onClick={() => handleCsvTextChange('')}
                        className="text-[11px] text-error font-medium hover:underline cursor-pointer"
                      >
                        Pulisci
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={4}
                    value={csvContent}
                    onChange={(e) => handleCsvTextChange(e.target.value)}
                    placeholder="Date,Weight,BodyFat&#10;2026-10-20,75.5,14.2"
                    className="w-full bg-surface-container-low rounded-xl p-3 text-xs text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:border-primary resize-none"
                  />
                </div>
              </div>

              {/* Preview Table */}
              {previewHeaders.length > 0 && (
                <div>
                  <label className="text-xs font-semibold text-on-surface uppercase tracking-wider mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="tabular-nums">Anteprima Colonne ({previewHeaders.length} colonne)</span>
                    <span className="text-[11px] text-primary font-normal normal-case">Riconoscimento automatico attivo</span>
                  </label>
                  <div className="overflow-x-auto border border-outline-variant rounded-xl max-h-40 bg-surface-container-low">
                    <table className="w-full text-[11px] text-left">
                      <thead className="bg-surface-container-high text-on-surface-variant uppercase text-[10px]">
                        <tr>
                          {previewHeaders.map((h, i) => (
                            <th key={i} className="px-3 py-2 border-b border-outline-variant whitespace-nowrap font-semibold">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant/60">
                        {previewRows.map((r, ri) => (
                          <tr key={ri} className="hover:bg-surface-container/60">
                            {r.map((cell, ci) => (
                              <td key={ci} className="px-3 py-1.5 whitespace-nowrap text-on-surface tabular-nums">
                                {cell || '-'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Error feedback */}
              {importError && (
                <div className="p-3 rounded-xl bg-error-container border border-error/30 text-on-error-container text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-error" />
                  <span>{importError}</span>
                </div>
              )}

              {/* Success / Summary feedback */}
              {importSummary && (
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant space-y-3">
                  <div className="flex items-center gap-2 text-primary font-semibold text-xs">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Importazione completata con successo</span>
                  </div>

                  {importSummary.createdPlanName && (
                    <div className="p-2.5 rounded-xl bg-primary/10 border border-primary/25 text-on-surface text-xs flex items-center gap-2 animate-in fade-in">
                      <Dumbbell className="w-4 h-4 text-primary shrink-0" />
                      <span>
                        Nuova scheda creata:{' '}
                        <strong className="text-primary font-semibold">
                          &quot;{importSummary.createdPlanName}&quot;
                        </strong>{' '}
                        (Visibile e attivabile nella pagina Allenamenti)
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 text-xs pt-1 tabular-nums">
                    <div className="p-2.5 rounded-xl bg-surface-container border border-outline-variant/70">
                      <span className="text-on-surface-variant block text-[10px] font-semibold uppercase">Totali</span>
                      <span className="text-on-surface font-bold text-sm">{importSummary.totalRows}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-primary/10 border border-primary/25">
                      <span className="text-primary block text-[10px] font-semibold uppercase">Importati</span>
                      <span className="text-primary font-bold text-sm">{importSummary.importedCount}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-surface-container border border-outline-variant/70">
                      <span className="text-on-surface-variant block text-[10px] font-semibold uppercase">Saltati</span>
                      <span className="text-on-surface-variant font-bold text-sm">{importSummary.skippedCount}</span>
                    </div>
                  </div>

                  {importSummary.errors.length > 0 && (
                    <div className="mt-2 pt-2.5 border-t border-outline-variant">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] text-error font-semibold block tabular-nums">
                          Righe con errori ({importSummary.errors.length}):
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyErrorLog}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors border cursor-pointer ${
                            isCopied
                              ? 'bg-primary/15 text-primary border-primary/30'
                              : 'bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface border-outline-variant'
                          }`}
                        >
                          {isCopied ? <Check className="w-3 h-3 text-primary" /> : <Copy className="w-3 h-3" />}
                          <span>{isCopied ? 'Copiato!' : 'Copia Dettagli'}</span>
                        </button>
                      </div>
                      <ul className="text-[11px] text-on-error-container bg-error-container/50 rounded-xl p-2.5 max-h-24 overflow-y-auto space-y-0.5 tabular-nums">
                        {importSummary.errors.map((e, idx) => (
                          <li key={idx}>
                            Riga {e.row}: {e.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Action Button */}
              <button
                type="button"
                onClick={handleExecuteImport}
                disabled={isImporting || (!selectedFile && !csvContent.trim())}
                className="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-semibold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Importazione in corso...</span>
                  </>
                ) : (
                  <>
                    <ArrowRight className="w-4 h-4" />
                    <span>Esegui Importazione</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-primary shrink-0" />
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  I tuoi dati restano sempre tuoi. Puoi scaricare i file in formato CSV standard o un archivio JSON completo in qualsiasi momento.
                </p>
              </div>

              {exportMessage && (
                <div className="p-3 rounded-xl bg-primary/10 border border-primary/30 text-primary text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{exportMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* 1. Measurements CSV */}
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-2 text-on-surface font-semibold text-xs mb-1">
                      <FileSpreadsheet className="w-4 h-4 text-primary" />
                      <span>Biometrie e Misure Corporee</span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant leading-relaxed">
                      Storico peso, massa grassa, circonferenze vita, braccia e torace in formato CSV.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTriggerExport('MEASUREMENTS', 'harukaizen_measurements.csv')}
                    disabled={exportLoadingTarget !== null}
                    className="w-full py-2 px-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface font-medium text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {exportLoadingTarget === 'MEASUREMENTS' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <DownloadCloud className="w-3.5 h-3.5 text-primary" />
                    )}
                    <span>Scarica CSV Misure</span>
                  </button>
                </div>

                {/* 2. Nutrition CSV */}
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-2 text-on-surface font-semibold text-xs mb-1">
                      <FileSpreadsheet className="w-4 h-4 text-primary" />
                      <span>Diario Nutrizionale e Pasti</span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant leading-relaxed">
                      Tutti gli alimenti registrati, macronutrienti e calorie giornaliere.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTriggerExport('NUTRITION_LOGS', 'harukaizen_nutrition.csv')}
                    disabled={exportLoadingTarget !== null}
                    className="w-full py-2 px-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface font-medium text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {exportLoadingTarget === 'NUTRITION_LOGS' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <DownloadCloud className="w-3.5 h-3.5 text-primary" />
                    )}
                    <span>Scarica CSV Nutrizione</span>
                  </button>
                </div>

                {/* 3. Workout Logs CSV */}
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-2 text-on-surface font-semibold text-xs mb-1">
                      <FileSpreadsheet className="w-4 h-4 text-primary" />
                      <span>Allenamenti e Serie</span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant leading-relaxed">
                      Cronologia sessioni, esercizi, carichi, ripetizioni e serie eseguite.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTriggerExport('WORKOUT_LOGS', 'harukaizen_workouts.csv')}
                    disabled={exportLoadingTarget !== null}
                    className="w-full py-2 px-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface font-medium text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {exportLoadingTarget === 'WORKOUT_LOGS' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <DownloadCloud className="w-3.5 h-3.5 text-primary" />
                    )}
                    <span>Scarica CSV Allenamenti</span>
                  </button>
                </div>

                {/* 4. Complete GDPR Snapshot JSON */}
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-2 text-on-surface font-semibold text-xs mb-1">
                      <FileCode className="w-4 h-4 text-on-secondary-container" />
                      <span>Backup Completo (JSON)</span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant leading-relaxed">
                      Archivio completo del profilo, documenti, analisi AI e tutto lo storico dei registri.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTriggerExport('ALL_JSON', 'harukaizen_sovereign_backup.json')}
                    disabled={exportLoadingTarget !== null}
                    className="w-full py-2 px-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer shadow-sm"
                  >
                    {exportLoadingTarget === 'ALL_JSON' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <DownloadCloud className="w-3.5 h-3.5" />
                    )}
                    <span>Scarica Backup JSON</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function CsvPortabilityModal({
  isOpen,
  onClose,
  onSuccess,
  initialTarget,
}: CsvPortabilityModalProps) {
  if (!isOpen) return null;
  return (
    <CsvPortabilityDialog
      key={initialTarget ?? 'default'}
      onClose={onClose}
      onSuccess={onSuccess}
      initialTarget={initialTarget}
    />
  );
}
