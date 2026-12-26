'use client';

import React, { useState, useEffect } from 'react';
import { apiClient, getApiErrorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useExperienceMode } from '../../lib/experience-mode-context';
import {
  Cpu,
  Key,
  Globe,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Eye,
  EyeOff,
  Server,
  Zap,
} from 'lucide-react';

interface SettingsData {
  preferredLlmProvider?: string;
  preferredLlmModel?: string;
  customLlmBaseUrl?: string;
  hasApiKey?: boolean;
}

const MODEL_PRESETS: Record<
  string,
  { fast: string; reasoning: string; vision: string }
> = {
  gemini: {
    fast: 'gemini-2.5-flash',
    reasoning: 'gemini-2.5-pro',
    vision: 'gemini-2.5-flash',
  },
  openai: {
    fast: 'gpt-4o-mini',
    reasoning: 'o3-mini',
    vision: 'gpt-4o',
  },
  anthropic: {
    fast: 'claude-3-5-haiku-20241022',
    reasoning: 'claude-3-7-sonnet-20250219',
    vision: 'claude-3-5-sonnet-20241022',
  },
  openrouter: {
    fast: 'google/gemini-2.5-flash',
    reasoning: 'deepseek/deepseek-r1',
    vision: 'anthropic/claude-3.5-sonnet',
  },
  local_custom: {
    fast: 'llama3.2:3b',
    reasoning: 'qwen2.5-coder:32b',
    vision: 'llava:13b',
  },
};

export function ByokModelCard() {
  const { user, isLoading: authLoading } = useAuth();
  const { isAdvanced } = useExperienceMode();
  const [provider, setProvider] = useState<string>('gemini');
  const [modelType, setModelType] = useState<'fast' | 'reasoning' | 'vision' | 'custom'>('fast');
  const [customModelId, setCustomModelId] = useState<string>('');
  const [apiKey, setApiKey] = useState<string>('');
  const [hasExistingKey, setHasExistingKey] = useState<boolean>(false);
  const [customBaseUrl, setCustomBaseUrl] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);
  const [showGuide, setShowGuide] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    apiClient
      .get('/settings')
      .then((res) => {
        if (!active) return;
        const data: SettingsData = res.data?.data ?? res.data;
        if (data) {
          const prov = data.preferredLlmProvider || 'gemini';
          setProvider(prov);
          setHasExistingKey(Boolean(data.hasApiKey));
          setCustomBaseUrl(data.customLlmBaseUrl || '');

          const currentModel = data.preferredLlmModel || '';
          const presets = MODEL_PRESETS[prov] || MODEL_PRESETS.gemini;

          if (currentModel === presets.fast) setModelType('fast');
          else if (currentModel === presets.reasoning) setModelType('reasoning');
          else if (currentModel === presets.vision) setModelType('vision');
          else if (currentModel) {
            setModelType('custom');
            setCustomModelId(currentModel);
          } else {
            setModelType('fast');
          }
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        console.warn('Impossibile caricare impostazioni AI:', err);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  const handleProviderChange = (newProvider: string) => {
    setProvider(newProvider);
    if (newProvider === 'local_custom' && !customBaseUrl) {
      setCustomBaseUrl('http://localhost:11434/v1');
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      let finalModel = '';
      const presets = MODEL_PRESETS[provider] || MODEL_PRESETS.gemini;
      if (modelType === 'custom') {
        finalModel = customModelId.trim();
      } else {
        finalModel = presets[modelType];
      }

      const payload: Record<string, unknown> = {
        preferredLlmProvider: provider,
      };

      if (isAdvanced || modelType !== 'custom') {
        payload.preferredLlmModel = finalModel;
      }

      if (isAdvanced) {
        payload.customLlmBaseUrl = customBaseUrl.trim() || null;
      }

      if (apiKey.trim()) {
        payload.llmApiKey = apiKey.trim();
      }

      await apiClient.patch('/settings', payload);
      setFeedback({ type: 'success', message: 'Configurazione Sovereign AI salvata e criptata!' });
      if (apiKey.trim()) {
        setHasExistingKey(true);
        setApiKey('');
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: getApiErrorMessage(err, 'Errore durante il salvataggio delle impostazioni AI.'),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-surface-container-low border border-outline-variant p-5 sm:p-6 rounded-2xl flex flex-col gap-5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-primary/10 border border-primary/20 text-primary rounded-xl shrink-0">
            <Cpu size={20} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-on-surface">
              Motore AI Personale (Cloud o Locale)
            </h3>
            <p className="text-xs text-on-surface-variant">
              Scegli il fornitore AI, inserisci la tua chiave API o collega un modello locale
            </p>
          </div>
        </div>
        <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 self-start sm:self-auto shrink-0">
          Privacy Locale Supportata
        </span>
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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Fornitore LLM */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
            <Globe size={14} className="text-on-surface-variant" /> Fornitore / Provider
          </label>
          <select
            value={provider}
            onChange={(e) => handleProviderChange(e.target.value)}
            className="w-full bg-surface-container border border-outline-variant text-on-surface text-xs rounded-xl p-3 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
          >
            <option value="gemini">Google Gemini (Consigliato - Multimodale e veloce)</option>
            <option value="openai">OpenAI (GPT-4o / o3-mini)</option>
            <option value="anthropic">Anthropic (Claude 3.5 / 3.7)</option>
            <option value="openrouter">OpenRouter (Multi-modello)</option>
            {(isAdvanced || provider === 'local_custom') && (
              <option value="local_custom">100% Locale (Ollama / LM Studio / vLLM)</option>
            )}
          </select>
        </div>

        {/* Preset Modello Ibrido */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
            <Zap size={14} className="text-on-surface-variant" /> Profilo Modello
          </label>
          <div
            className={`grid ${
              isAdvanced ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'
            } gap-1 bg-surface-container p-1 rounded-xl border border-outline-variant`}
          >
            <button
              type="button"
              onClick={() => setModelType('fast')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                modelType === 'fast'
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Veloce
            </button>
            <button
              type="button"
              onClick={() => setModelType('reasoning')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                modelType === 'reasoning'
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Analisi
            </button>
            {isAdvanced && (
              <>
                <button
                  type="button"
                  onClick={() => setModelType('vision')}
                  className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    modelType === 'vision'
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Visione
                </button>
                <button
                  type="button"
                  onClick={() => setModelType('custom')}
                  className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    modelType === 'custom'
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Personalizzato
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Input ID Modello Personalizzato (se custom in Avanzata) */}
      {isAdvanced && modelType === 'custom' && (
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-on-surface">
            Identificativo modello personalizzato
          </label>
          <input
            type="text"
            placeholder="es. deepseek/deepseek-r1, llama3.3:70b, mistral-large-latest"
            value={customModelId}
            onChange={(e) => setCustomModelId(e.target.value)}
            className="w-full bg-surface-container border border-outline-variant text-on-surface placeholder:text-outline text-xs rounded-xl p-3 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
          />
        </div>
      )}

      <div className={`grid grid-cols-1 ${isAdvanced ? 'md:grid-cols-2' : ''} gap-4`}>
        {/* Chiave API Mascherata */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-on-surface flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <Key size={14} className="text-on-surface-variant" /> Chiave API (cifrata)
            </span>
            {hasExistingKey && (
              <span className="text-[11px] text-primary font-medium">✓ Chiave salvata</span>
            )}
          </label>
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              placeholder={
                provider === 'local_custom'
                  ? 'Opzionale per server locali (es. Ollama)'
                  : hasExistingKey
                  ? '•••••••••••••••••••••••••••••• (già salvata, scrivi per aggiornare)'
                  : 'Incolla la tua chiave API...'
              }
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="w-full bg-surface-container border border-outline-variant text-on-surface placeholder:text-outline text-xs rounded-xl p-3 pr-10 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
            />
            <button
              type="button"
              onClick={() => setShowKey(!showKey)}
              aria-label={showKey ? 'Nascondi chiave API' : 'Mostra chiave API'}
              className="absolute right-3 top-3 text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        {/* Custom Base URL (Avanzata) */}
        {isAdvanced && (
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
              <Server size={14} className="text-on-surface-variant" /> Indirizzo Server Personalizzato (opzionale)
            </label>
            <input
              type="text"
              placeholder={
                provider === 'local_custom'
                  ? 'http://localhost:11434/v1 (Ollama) o http://localhost:1234/v1'
                  : 'Endpoint ufficiale predefinito'
              }
              value={customBaseUrl}
              onChange={(e) => setCustomBaseUrl(e.target.value)}
              className="w-full bg-surface-container border border-outline-variant text-on-surface placeholder:text-outline text-xs rounded-xl p-3 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
            />
          </div>
        )}
      </div>

      {/* Guida Local LLM Collapsible (Avanzata) */}
      {isAdvanced && (
        <div className="border border-outline-variant rounded-xl overflow-hidden bg-surface-container/60">
          <button
            type="button"
            onClick={() => setShowGuide(!showGuide)}
            className="w-full p-3.5 flex items-center justify-between gap-2 text-xs font-semibold text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 text-left">
              <HelpCircle size={16} className="text-primary shrink-0" />
              <span>Guida alla configurazione 100% locale (Ollama / LM Studio)</span>
            </span>
            {showGuide ? <ChevronUp size={16} className="shrink-0" /> : <ChevronDown size={16} className="shrink-0" />}
          </button>

          {showGuide && (
            <div className="p-4 pt-2 text-xs text-on-surface-variant border-t border-outline-variant flex flex-col gap-3">
              <p className="leading-relaxed">
                Per mantenere i tuoi dati esclusivamente sul tuo computer o server locale, puoi collegare un modello eseguito con Ollama o LM Studio:
              </p>
              <div className="bg-surface-container-lowest p-3 rounded-xl border border-outline-variant font-mono text-[11px] text-on-surface space-y-1 overflow-x-auto">
                <p className="text-primary"># 1. Avvia Ollama consentendo richieste da HaruKaizen:</p>
                <p>OLLAMA_ORIGINS=&quot;*&quot; ollama run llama3.3:70b</p>
                <p className="text-on-surface-variant mt-2"># 2. In HaruKaizen imposta:</p>
                <p>Fornitore: 100% Locale</p>
                <p>Indirizzo: http://localhost:11434/v1</p>
              </div>
              <p className="text-[11px] text-on-surface-variant">
                Con LM Studio, attiva il server locale sulla porta <span className="tabular-nums">1234</span> e imposta{' '}
                <code className="text-primary font-mono">http://localhost:1234/v1</code>.
              </p>
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="px-6 py-2.5 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
        >
          {saving ? 'Salvataggio in corso...' : 'Salva Configurazione AI'}
        </button>
      </div>
    </div>
  );
}

