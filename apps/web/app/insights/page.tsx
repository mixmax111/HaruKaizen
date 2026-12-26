'use client';

import React, { useEffect, useState } from 'react';
import { AppLayout } from '../../components/layout/app-layout';
import { apiClient, getApiErrorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useExperienceMode } from '../../lib/experience-mode-context';
import {
  Sparkles,
  CheckSquare,
  Square,
  Calendar,
  Loader2,
  Camera,
  Layers,
} from 'lucide-react';
import { ByokModelCard } from '../../components/ai/ByokModelCard';
import { DocumentManager } from '../../components/ai/DocumentManager';
import { AiSandboxDrafts } from '../../components/ai/AiSandboxDrafts';
import { GeneratePlanModal } from '../../components/ai/GeneratePlanModal';
import { MedicalDisclaimerBanner } from '../../components/common/MedicalDisclaimerBanner';

interface InsightReport {
  id: string;
  reportType: string;
  timeframeCode: string;
  coachMessage: string;
  actionItems?: string[];
  createdAt: string;
}

export default function InsightsPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { isAdvanced } = useExperienceMode();
  const [reports, setReports] = useState<InsightReport[]>([]);
  const [activeReport, setActiveReport] = useState<InsightReport | null>(null);
  const [generating, setGenerating] = useState(false);
  const [includePhotos, setIncludePhotos] = useState(false);
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [completedTasks, setCompletedTasks] = useState<Record<string, boolean>>({});
  const [sandboxRefreshTrigger, setSandboxRefreshTrigger] = useState(0);

  const fetchReports = async () => {
    try {
      const res = await apiClient.get('/ai/insights');
      const raw = res.data?.data ?? res.data ?? [];
      const data = Array.isArray(raw) ? (raw as InsightReport[]) : [];
      setReports(data);
      if (data.length > 0) setActiveReport(data[0]);
    } catch (err: unknown) {
      console.warn('Errore recupero report AI:', err);
    }
  };

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    apiClient
      .get('/ai/insights')
      .then((res) => {
        if (!active) return;
        const raw = res.data?.data ?? res.data ?? [];
        const data = Array.isArray(raw) ? (raw as InsightReport[]) : [];
        setReports(data);
        if (data.length > 0) setActiveReport(data[0]);
      })
      .catch((err: unknown) => {
        if (!active) return;
        console.warn('Errore recupero report AI:', err);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  const handleGenerateOnDemand = async () => {
    setGenerating(true);
    try {
      const res = await apiClient.post('/ai/insights/generate', {
        includeProgressPhotos: isAdvanced ? includePhotos : false,
      });
      await fetchReports();
      setActiveReport((res.data?.data ?? res.data) as InsightReport);
    } catch (err: unknown) {
      alert(getApiErrorMessage(err, 'Errore durante la generazione del report.'));
    } finally {
      setGenerating(false);
    }
  };

  const toggleTask = (item: string) => {
    setCompletedTasks((prev) => ({ ...prev, [item]: !prev[item] }));
  };

  return (
    <AppLayout breadcrumbs={['HaruKaizen', 'Coach AI']}>
      <div className="flex flex-col gap-7 max-w-6xl mx-auto pb-16">
        <MedicalDisclaimerBanner />
        {/* Header Principale */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-on-surface flex items-center gap-2.5">
              <span>Coach AI e Analisi</span>
              <Sparkles size={22} className="text-primary shrink-0" />
            </h1>
            <p className="text-sm text-on-surface-variant mt-1">
              Consigli Kaizen sui tuoi progressi, documenti medici di riferimento e bozze di piani da rivedere
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isAdvanced && (
              <>
                <label className="flex items-center gap-2 bg-surface-container-low border border-outline-variant px-3.5 py-2.5 rounded-xl text-xs text-on-surface cursor-pointer hover:border-primary/40 transition-colors shadow-sm">
                  <input
                    type="checkbox"
                    checked={includePhotos}
                    onChange={(e) => setIncludePhotos(e.target.checked)}
                    className="rounded border-outline-variant accent-primary"
                  />
                  <Camera size={15} className="text-primary" />
                  <span>Includi foto progressi</span>
                </label>

                <button
                  type="button"
                  onClick={() => setIsPlanModalOpen(true)}
                  className="flex items-center gap-2 px-4 py-2.5 bg-secondary-container hover:bg-secondary/20 text-on-secondary-container border border-secondary/30 font-semibold rounded-xl text-xs shadow-sm transition-colors cursor-pointer"
                >
                  <Layers size={16} /> Genera Bozza Piano
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleGenerateOnDemand}
              disabled={generating}
              className="flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 size={16} className="animate-spin" /> Elaborazione in corso...
                </>
              ) : (
                <>
                  <Sparkles size={16} /> Genera Report Settimanale
                </>
              )}
            </button>
          </div>
        </div>

        {/* 1. Card BYOK & Hybrid Model Selector */}
        <ByokModelCard />

        {/* 2. Medical & Coach Documents Manager (Avanzata) */}
        {isAdvanced && <DocumentManager />}

        {/* 3. AI Sandbox Drafts Section (Avanzata) */}
        {isAdvanced && <AiSandboxDrafts key={sandboxRefreshTrigger} />}

        {/* 4. Storico Report & Report Settimanale Attivo */}
        <div className="flex flex-col gap-3">
          <h2 className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider flex items-center gap-2">
            <Calendar size={15} className="text-primary" /> Report Settimanali
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Colonna Storico */}
            <div className="bg-surface-container-low border border-outline-variant p-5 rounded-2xl flex flex-col gap-3 h-fit shadow-sm">
              <h3 className="text-xs font-semibold text-on-surface uppercase tracking-wider mb-1">
                Archivio Feedback
              </h3>
              {reports.length === 0 ? (
                <p className="text-xs text-on-surface-variant py-4 text-center">Nessun report generato finora.</p>
              ) : (
                reports.map((report) => (
                  <div
                    key={report.id}
                    onClick={() => setActiveReport(report)}
                    className={`p-3.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                      activeReport?.id === report.id
                        ? 'bg-primary/10 border-primary/40 text-on-surface'
                        : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{report.reportType}</span>
                      <span className="text-[11px] text-on-surface-variant tabular-nums shrink-0">
                        {new Date(report.createdAt).toLocaleDateString('it-IT')}
                      </span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant mt-1 truncate tabular-nums">
                      Intervallo: {report.timeframeCode}
                    </p>
                  </div>
                ))
              )}
            </div>

            {/* Colonna Report Dettagliato */}
            <div className="lg:col-span-2 flex flex-col gap-6">
              {activeReport ? (
                <>
                  {/* Checklist Action Items */}
                  <div className="bg-surface-container-low border border-outline-variant p-5 sm:p-6 rounded-2xl shadow-sm">
                    <h3 className="text-sm font-semibold text-on-surface flex items-center gap-2 mb-3.5">
                      <CheckSquare size={18} className="text-primary" /> Obiettivi della Settimana
                    </h3>
                    <div className="flex flex-col gap-2.5">
                      {activeReport.actionItems?.map((item: string, idx: number) => {
                        const isDone = Boolean(completedTasks[item]);
                        return (
                          <div
                            key={idx}
                            onClick={() => toggleTask(item)}
                            className={`p-3 rounded-xl border text-xs flex items-center gap-3 cursor-pointer transition-colors select-none ${
                              isDone
                                ? 'bg-primary/10 border-primary/30 text-primary line-through'
                                : 'bg-surface-container border-outline-variant text-on-surface hover:border-primary/40'
                            }`}
                          >
                            {isDone ? (
                              <CheckSquare size={16} className="text-primary shrink-0" />
                            ) : (
                              <Square size={16} className="text-outline shrink-0" />
                            )}
                            <span>{item}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Dialogo e Feedback Coach */}
                  <div className="bg-surface-container-low border border-outline-variant p-5 sm:p-6 rounded-2xl shadow-sm">
                    <h3 className="text-sm font-semibold text-on-surface mb-3.5">
                      Analisi e Considerazioni
                    </h3>
                    <div className="text-xs sm:text-sm text-on-surface-variant leading-relaxed whitespace-pre-line font-sans">
                      {activeReport.coachMessage}
                    </div>
                  </div>
                </>
              ) : (
                <div className="bg-surface-container-low border border-outline-variant p-10 sm:p-12 rounded-2xl text-center text-xs text-on-surface-variant shadow-sm">
                  Nessun report selezionato. Clicca su &quot;Genera Report Settimanale&quot; per iniziare.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Modal Generazione Piano Sandbox (Avanzata) */}
        {isAdvanced && (
          <GeneratePlanModal
            isOpen={isPlanModalOpen}
            onClose={() => setIsPlanModalOpen(false)}
            onSuccess={() => {
              setSandboxRefreshTrigger((prev) => prev + 1);
            }}
          />
        )}
      </div>
    </AppLayout>
  );
}
