'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  ShieldCheck,
  ShieldOff,
  Terminal,
  Trash2,
} from 'lucide-react';
import { AppLayout } from '../../components/layout/app-layout';
import { apiClient } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { generateQrSvgData } from '../../lib/qr-svg';

interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  remainingRecoveryCodes: number;
}

interface TwoFactorSetupPayload {
  secret: string;
  otpauthUrl: string;
  issuer: string;
}

interface PersonalTokenRecord {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface CreatedTokenPayload extends PersonalTokenRecord {
  token: string;
}

function extractApiError(err: unknown, fallback: string): string {
  const errObj = err as {
    response?: { data?: { error?: { message?: string }; message?: string } };
  };
  return (
    errObj?.response?.data?.error?.message ||
    errObj?.response?.data?.message ||
    fallback
  );
}

export default function SecurityPage() {
  const { user, isLoading: authLoading } = useAuth();

  const [loaded, setLoaded] = useState(false);
  const [twoFactorStatus, setTwoFactorStatus] = useState<TwoFactorStatus | null>(null);
  const [setupData, setSetupData] = useState<TwoFactorSetupPayload | null>(null);
  const [enableCode, setEnableCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [is2faBusy, setIs2faBusy] = useState(false);

  const [tokens, setTokens] = useState<PersonalTokenRecord[]>([]);
  const [tokenName, setTokenName] = useState('');
  const [tokenExpiresDays, setTokenExpiresDays] = useState('90');
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);
  const [isTokenBusy, setIsTokenBusy] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const isLoading = !authLoading && Boolean(user) && !loaded;

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;

    Promise.all([apiClient.get('/auth/2fa/status'), apiClient.get('/tokens')])
      .then(([statusRes, tokensRes]) => {
        if (!active) return;
        setTwoFactorStatus((statusRes.data?.data ?? statusRes.data) as TwoFactorStatus);
        const list = tokensRes.data?.data ?? tokensRes.data;
        setTokens(Array.isArray(list) ? (list as PersonalTokenRecord[]) : []);
      })
      .catch(() => {
        if (active) setErrorBanner('Impossibile caricare le impostazioni di sicurezza.');
      })
      .finally(() => {
        if (active) setLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user]);

  const qrSvg = useMemo(() => {
    if (!setupData?.otpauthUrl) return null;
    try {
      return generateQrSvgData(setupData.otpauthUrl, {
        ecLevel: 'M',
        allowFallbackToL: true,
        quietZone: 4,
      });
    } catch {
      return null;
    }
  }, [setupData]);

  const mcpEndpoint = useMemo(() => {
    const base = (process.env.NEXT_PUBLIC_API_URL || '/api/v1').replace(/\/+$/, '');
    if (base.startsWith('http')) {
      return `${base}/mcp`;
    }
    if (typeof window !== 'undefined') {
      return `${window.location.origin}${base}/mcp`;
    }
    return '/api/v1/mcp';
  }, []);

  const mcpConfigSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            harukaizen: {
              url: mcpEndpoint,
              headers: {
                Authorization: `Bearer ${newlyCreatedToken || 'hk_pat_INCOLLA_IL_TUO_TOKEN'}`,
              },
            },
          },
        },
        null,
        2,
      ),
    [mcpEndpoint, newlyCreatedToken],
  );

  const handleCopy = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2500);
    } catch {
      setErrorBanner('Copia negli appunti non riuscita.');
    }
  }, []);

  const handleStart2faSetup = async () => {
    setErrorBanner(null);
    setSuccessBanner(null);
    setRecoveryCodes(null);
    setIs2faBusy(true);
    try {
      const res = await apiClient.post('/auth/2fa/setup');
      setSetupData((res.data?.data ?? res.data) as TwoFactorSetupPayload);
      setEnableCode('');
    } catch (err: unknown) {
      setErrorBanner(extractApiError(err, 'Impossibile avviare la configurazione 2FA.'));
    } finally {
      setIs2faBusy(false);
    }
  };

  const handleEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enableCode.trim()) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    setIs2faBusy(true);
    try {
      const res = await apiClient.post('/auth/2fa/enable', { code: enableCode.trim() });
      const payload = (res.data?.data ?? res.data) as {
        enabled: boolean;
        enabledAt: string;
        recoveryCodes: string[];
      };
      setRecoveryCodes(payload.recoveryCodes);
      setTwoFactorStatus({
        enabled: true,
        enabledAt: payload.enabledAt,
        remainingRecoveryCodes: payload.recoveryCodes.length,
      });
      setSetupData(null);
      setEnableCode('');
      setSuccessBanner('2FA TOTP attivata. Salva subito i tuoi codici di recupero monouso.');
    } catch (err: unknown) {
      setErrorBanner(extractApiError(err, 'Codice TOTP non valido o scaduto.'));
    } finally {
      setIs2faBusy(false);
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disableCode.trim()) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    setIs2faBusy(true);
    try {
      await apiClient.post('/auth/2fa/disable', {
        code: disableCode.trim(),
        password: disablePassword || undefined,
      });
      setTwoFactorStatus({ enabled: false, enabledAt: null, remainingRecoveryCodes: 0 });
      setRecoveryCodes(null);
      setDisableCode('');
      setDisablePassword('');
      setSuccessBanner('2FA TOTP disattivata correttamente.');
    } catch (err: unknown) {
      setErrorBanner(extractApiError(err, 'Impossibile disattivare la 2FA. Controlla codice e password.'));
    } finally {
      setIs2faBusy(false);
    }
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tokenName.trim();
    if (!trimmed) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    setIsTokenBusy(true);
    try {
      const expiresInDays = tokenExpiresDays ? Number(tokenExpiresDays) : undefined;
      const res = await apiClient.post('/tokens', {
        name: trimmed,
        scopes: ['mcp:read'],
        ...(expiresInDays && expiresInDays > 0 ? { expiresInDays } : {}),
      });
      const created = (res.data?.data ?? res.data) as CreatedTokenPayload;
      setNewlyCreatedToken(created.token);
      setTokens((prev) => [
        {
          id: created.id,
          name: created.name,
          tokenPrefix: created.tokenPrefix,
          scopes: created.scopes,
          lastUsedAt: null,
          expiresAt: created.expiresAt,
          revokedAt: null,
          createdAt: created.createdAt,
        },
        ...prev,
      ]);
      setTokenName('');
      setSuccessBanner('Token API personale creato. Copialo subito: non sarà più mostrato in chiaro.');
    } catch (err: unknown) {
      setErrorBanner(extractApiError(err, 'Creazione del token API non riuscita.'));
    } finally {
      setIsTokenBusy(false);
    }
  };

  const handleRevokeToken = async (tokenId: string) => {
    setErrorBanner(null);
    setSuccessBanner(null);
    setIsTokenBusy(true);
    try {
      const res = await apiClient.delete(`/tokens/${tokenId}`);
      const revoked = (res.data?.data ?? res.data) as { revokedAt?: string };
      setTokens((prev) =>
        prev.map((t) =>
          t.id === tokenId
            ? { ...t, revokedAt: revoked?.revokedAt || new Date().toISOString() }
            : t,
        ),
      );
      setSuccessBanner('Token API revocato immediatamente.');
    } catch (err: unknown) {
      setErrorBanner(extractApiError(err, 'Impossibile revocare il token selezionato.'));
    } finally {
      setIsTokenBusy(false);
    }
  };

  return (
    <AppLayout breadcrumbs={['Sicurezza & MCP']}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Header */}
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-on-surface tracking-tight">
              Sicurezza & MCP
            </h1>
            <p className="text-sm text-on-surface-variant mt-1">
              Proteggi l’account con autenticazione a 2 fattori (TOTP) e genera token read-only per il server MCP locale.
            </p>
          </div>
        </div>

        {errorBanner && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-error-container border border-error/30 text-on-error-container text-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error" />
            <span>{errorBanner}</span>
          </div>
        )}

        {successBanner && (
          <div
            role="status"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-primary/10 border border-primary/25 text-on-surface text-sm"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-primary" />
            <span>{successBanner}</span>
          </div>
        )}

        {isLoading ? (
          <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-8 text-center text-sm text-on-surface-variant">
            Caricamento impostazioni di sicurezza...
          </div>
        ) : (
          <>
            {/* ── 2FA TOTP Card ─────────────────────────────────────────── */}
            <section className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-on-surface">
                    Autenticazione a 2 Fattori (TOTP RFC 6238)
                  </h2>
                  <p className="text-sm text-on-surface-variant mt-0.5">
                    Compatibile con Aegis, Bitwarden, Google Authenticator e 1Password. Segreto cifrato AES-256-GCM.
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold shrink-0 self-start sm:self-center ${
                    twoFactorStatus?.enabled
                      ? 'bg-primary/15 text-primary border border-primary/30'
                      : 'bg-surface-container border border-outline-variant text-on-surface-variant'
                  }`}
                >
                  {twoFactorStatus?.enabled ? (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Attiva</span>
                    </>
                  ) : (
                    <>
                      <ShieldOff className="w-3.5 h-3.5" />
                      <span>Non attiva</span>
                    </>
                  )}
                </span>
              </div>

              {/* Not enabled: start setup or complete setup */}
              {!twoFactorStatus?.enabled && !setupData && (
                <button
                  type="button"
                  onClick={handleStart2faSetup}
                  disabled={is2faBusy}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {is2faBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  <span>Configura 2FA</span>
                </button>
              )}

              {!twoFactorStatus?.enabled && setupData && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 rounded-xl bg-surface-container border border-outline-variant p-4 sm:p-5">
                  <div className="flex flex-col items-center justify-center gap-3">
                    {qrSvg ? (
                      <div className="p-3 bg-white rounded-xl border border-outline-variant/70 shadow-sm">
                        <svg
                          viewBox={qrSvg.viewBox}
                          className="w-44 h-44 block"
                          role="img"
                          aria-label="Codice QR per configurare la 2FA TOTP"
                          shapeRendering="crispEdges"
                        >
                          <rect width={qrSvg.viewBoxSize} height={qrSvg.viewBoxSize} fill="#FFFFFF" />
                          <path d={qrSvg.pathD} fill="#1F2924" />
                        </svg>
                      </div>
                    ) : (
                      <p className="text-xs text-on-surface-variant">
                        Usa il segreto manuale qui accanto.
                      </p>
                    )}
                    <span className="text-xs text-on-surface-variant text-center">
                      Scansiona il QR con la tua app Authenticator
                    </span>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="text-xs font-semibold text-on-surface-variant block mb-1">
                        Segreto manuale (Base32)
                      </label>
                      <div className="flex items-center gap-2">
                        <code
                          data-testid="totp-manual-secret"
                          className="flex-1 px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-mono text-on-surface break-all"
                        >
                          {setupData.secret}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy(setupData.secret, 'totp-secret')}
                          className="p-2 rounded-lg bg-surface-container-low hover:bg-surface-container-high border border-outline-variant text-on-surface cursor-pointer shrink-0"
                          aria-label="Copia segreto TOTP"
                        >
                          {copiedKey === 'totp-secret' ? (
                            <CheckCircle2 className="w-4 h-4 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <form onSubmit={handleEnable2fa} className="space-y-3">
                      <div>
                        <label
                          htmlFor="totp-enable-code"
                          className="text-xs font-semibold text-on-surface block mb-1"
                        >
                          Codice a 6 cifre di conferma
                        </label>
                        <input
                          id="totp-enable-code"
                          type="text"
                          inputMode="numeric"
                          required
                          placeholder="123456"
                          value={enableCode}
                          onChange={(e) => setEnableCode(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant text-sm font-mono tracking-widest text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={is2faBusy || !enableCode.trim()}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-sm font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {is2faBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                          <span>Attiva 2FA</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSetupData(null)}
                          className="px-3 py-2 rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                        >
                          Annulla
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {/* One-time recovery codes */}
              {recoveryCodes && recoveryCodes.length > 0 && (
                <div className="rounded-xl bg-secondary-container/40 border border-outline-variant p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-on-surface">
                      Codici di recupero monouso (salvali ora!)
                    </h3>
                    <button
                      type="button"
                      onClick={() => handleCopy(recoveryCodes.join('\n'), 'recovery-codes')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface cursor-pointer"
                    >
                      {copiedKey === 'recovery-codes' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copia tutti</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {recoveryCodes.map((code) => (
                      <code
                        key={code}
                        className="px-2.5 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-mono text-center text-on-surface"
                      >
                        {code}
                      </code>
                    ))}
                  </div>
                </div>
              )}

              {/* Enabled: status + disable form */}
              {twoFactorStatus?.enabled && (
                <div className="space-y-4 pt-2 border-t border-outline-variant/60">
                  <p className="text-xs text-on-surface-variant">
                    Codici di recupero rimanenti:{' '}
                    <span className="font-semibold font-mono text-on-surface">
                      {twoFactorStatus.remainingRecoveryCodes}
                    </span>
                    {twoFactorStatus.enabledAt && (
                      <> • Attivata il {new Date(twoFactorStatus.enabledAt).toLocaleDateString('it-IT')}</>
                    )}
                  </p>
                  <form onSubmit={handleDisable2fa} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label htmlFor="disable-2fa-password" className="text-xs font-semibold text-on-surface block mb-1">
                        Password attuale
                      </label>
                      <input
                        id="disable-2fa-password"
                        type="password"
                        value={disablePassword}
                        onChange={(e) => setDisablePassword(e.target.value)}
                        placeholder="Password"
                        className="w-full px-3 py-2 rounded-xl bg-surface-container border border-outline-variant text-sm text-on-surface focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label htmlFor="disable-2fa-code" className="text-xs font-semibold text-on-surface block mb-1">
                        Codice TOTP / recupero
                      </label>
                      <input
                        id="disable-2fa-code"
                        type="text"
                        required
                        value={disableCode}
                        onChange={(e) => setDisableCode(e.target.value)}
                        placeholder="123456"
                        className="w-full px-3 py-2 rounded-xl bg-surface-container border border-outline-variant text-sm font-mono text-on-surface focus:outline-none focus:border-primary"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={is2faBusy || !disableCode.trim()}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-error-container hover:bg-error/20 border border-error/30 text-on-error-container text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      <ShieldOff className="w-4 h-4" />
                      <span>Disattiva 2FA</span>
                    </button>
                  </form>
                </div>
              )}
            </section>

            {/* ── Personal API Tokens & Read-Only MCP Card ──────────────── */}
            <section className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 sm:p-6 space-y-5">
              <div className="flex items-start gap-2.5">
                <KeyRound className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-lg font-semibold text-on-surface">
                    Token API Personali & Server MCP (Solo Lettura)
                  </h2>
                  <p className="text-sm text-on-surface-variant mt-0.5">
                    Connetti client AI locali (Claude Desktop, Cursor) al tuo diario in sola lettura tramite token{' '}
                    <code className="text-xs font-mono">hk_pat_*</code> cifrati con SHA-256 e revocabili istantaneamente.
                  </p>
                </div>
              </div>

              <form onSubmit={handleCreateToken} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div className="sm:col-span-2">
                  <label htmlFor="pat-name" className="text-xs font-semibold text-on-surface block mb-1">
                    Nome token
                  </label>
                  <input
                    id="pat-name"
                    type="text"
                    required
                    maxLength={80}
                    placeholder="es. Claude Desktop"
                    value={tokenName}
                    onChange={(e) => setTokenName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container border border-outline-variant text-sm text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label htmlFor="pat-expiry" className="text-xs font-semibold text-on-surface block mb-1">
                    Scadenza
                  </label>
                  <select
                    id="pat-expiry"
                    value={tokenExpiresDays}
                    onChange={(e) => setTokenExpiresDays(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-surface-container border border-outline-variant text-sm text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="30">30 giorni</option>
                    <option value="90">90 giorni</option>
                    <option value="365">1 anno</option>
                    <option value="">Nessuna scadenza</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={isTokenBusy || !tokenName.trim()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {isTokenBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                  <span>Crea token</span>
                </button>
              </form>

              {newlyCreatedToken && (
                <div className="rounded-xl bg-primary/10 border border-primary/30 p-4 space-y-2">
                  <p className="text-xs font-semibold text-on-surface">
                    Nuovo token generato (visibile una sola volta):
                  </p>
                  <div className="flex items-center gap-2">
                    <code
                      data-testid="created-pat-value"
                      className="flex-1 px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-mono text-on-surface break-all"
                    >
                      {newlyCreatedToken}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(newlyCreatedToken, 'new-pat')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface cursor-pointer shrink-0"
                    >
                      {copiedKey === 'new-pat' ? (
                        <CheckCircle2 className="w-4 h-4 text-primary" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>Copia</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Token List */}
              <div className="space-y-2">
                {tokens.length === 0 ? (
                  <p className="text-sm text-on-surface-variant">
                    Nessun token API personale creato.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="border-b border-outline-variant text-xs uppercase text-outline">
                          <th className="py-2 pr-4 font-semibold">Nome</th>
                          <th className="py-2 pr-4 font-semibold">Prefisso</th>
                          <th className="py-2 pr-4 font-semibold">Scope</th>
                          <th className="py-2 pr-4 font-semibold">Stato</th>
                          <th className="py-2 text-right font-semibold">Azione</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tokens.map((t) => (
                          <tr key={t.id} className="border-b border-outline-variant/50 last:border-b-0">
                            <td className="py-2.5 pr-4 font-medium text-on-surface">{t.name}</td>
                            <td className="py-2.5 pr-4 font-mono text-xs text-on-surface-variant">
                              {t.tokenPrefix}…
                            </td>
                            <td className="py-2.5 pr-4 text-xs text-on-surface-variant">
                              {t.scopes.join(', ')}
                            </td>
                            <td className="py-2.5 pr-4">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                  t.revokedAt
                                    ? 'bg-error-container text-on-error-container'
                                    : 'bg-primary/15 text-primary'
                                }`}
                              >
                                {t.revokedAt ? 'Revocato' : 'Attivo'}
                              </span>
                            </td>
                            <td className="py-2.5 text-right">
                              {!t.revokedAt && (
                                <button
                                  type="button"
                                  disabled={isTokenBusy}
                                  onClick={() => handleRevokeToken(t.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-error hover:bg-error-container/60 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Revoca</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* MCP Config Snippet */}
              <div className="pt-4 border-t border-outline-variant/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-primary" />
                    <h3 className="text-sm font-semibold text-on-surface">
                      Configurazione Claude Desktop / Cursor (JSON)
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(mcpConfigSnippet, 'mcp-snippet')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-surface-container border border-outline-variant text-xs font-semibold text-on-surface cursor-pointer"
                  >
                    {copiedKey === 'mcp-snippet' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>Copia JSON</span>
                  </button>
                </div>
                <pre className="rounded-xl bg-surface-container border border-outline-variant p-3.5 text-xs font-mono text-on-surface overflow-x-auto">
                  {mcpConfigSnippet}
                </pre>
              </div>
            </section>
          </>
        )}
      </div>
    </AppLayout>
  );
}
