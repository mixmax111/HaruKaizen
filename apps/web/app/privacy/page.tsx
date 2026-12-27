import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowLeft,
  Database,
  ExternalLink,
  Lock,
  Server,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  HARUKAIZEN_APP_IDENTIFIER,
  PERSISTENT_MEDICAL_DISCLAIMER_IT,
  WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
} from '@harukaizen/shared';
import { ThemeToggle } from '../../components/layout/theme-toggle';

export const metadata: Metadata = {
  title: 'Privacy Policy — HaruKaizen',
  description:
    'Informativa sulla privacy di HaruKaizen (v1.0.0-rc2): modalità Standalone e Self-Hosted Sync, matrice Google Play Data Safety, zero tracker e diritti GDPR.',
};

interface DataSafetyRow {
  category: string;
  collected: string;
  shared: string;
  encrypted: string;
  deletable: string;
  purpose: string;
}

const DATA_SAFETY_ROWS: DataSafetyRow[] = [
  {
    category: 'Email / Credenziali account (solo Sync self-hosted)',
    collected: 'Opzionale',
    shared: 'No',
    encrypted: 'Sì (HTTPS/TLS + bcrypt 12 round)',
    deletable: 'Sì (DELETE /api/v1/users/account)',
    purpose: 'Autenticazione sull’istanza self-hosted dell’utente; 2FA TOTP opzionale.',
  },
  {
    category: 'Nutrizione, allenamenti, misurazioni, idratazione',
    collected: 'Locale SQLite (Sync opzionale)',
    shared: 'No',
    encrypted: 'Sì (TLS verso server utente)',
    deletable: 'Sì (in-app locale e delete account)',
    purpose: 'Funzionalità core del diario fitness, nutrizione e idratazione.',
  },
  {
    category: 'Dati biometrici importati da Web (Garmin / Open Wearables)',
    collected: 'Solo Sync self-hosted',
    shared: 'No',
    encrypted: 'Sì (TLS)',
    deletable: 'Sì (delete account / gestione record)',
    purpose: `Visualizzazione personale. Calorie attive (${WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT.toLowerCase()}).`,
  },
  {
    category: 'Foto progresso',
    collected: 'Locale (Sync opzionale)',
    shared: 'No',
    encrypted: 'Sì (TLS su sync)',
    deletable: 'Sì',
    purpose: 'Diario visivo personale. Metadati EXIF/GPS rimossi via sharp prima di invii AI.',
  },
  {
    category: 'Chiave API LLM (BYOK)',
    collected: 'Solo SecureStore locale / AES-256-GCM server',
    shared: 'Solo provider LLM scelto',
    encrypted: 'Sì (HTTPS/TLS)',
    deletable: 'Sì',
    purpose: 'Coach AI e stima nutrizionale pasti opzionali.',
  },
  {
    category: 'Pubblicità / Analytics / Crash SDK terzi',
    collected: 'No',
    shared: 'No',
    encrypted: 'N/A',
    deletable: 'N/A',
    purpose: 'Nessun SDK pubblicitario, analytics o crash reporting di terze parti.',
  },
];

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background text-on-surface flex flex-col selection:bg-primary/20 selection:text-on-surface overflow-x-hidden">
      {/* Subtle Botanical Ambient Wash */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <div className="absolute -top-44 left-1/2 -translate-x-1/2 w-[640px] h-[340px] bg-primary/10 blur-[130px] rounded-full" />
        <div className="absolute bottom-[-80px] -right-32 w-[420px] h-[320px] bg-secondary/10 blur-[120px] rounded-full" />
      </div>

      {/* Top Header */}
      <header className="sticky top-0 z-20 w-full border-b border-outline-variant/80 bg-background/85 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="flex items-center gap-2 shrink-0 group"
              aria-label="HaruKaizen Home"
            >
              <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-base transition-transform group-hover:scale-105">
                <span aria-hidden="true">🌸</span>
              </div>
              <span className="font-display font-semibold text-base tracking-tight text-on-surface whitespace-nowrap">
                HaruKaizen
              </span>
            </Link>
            <span className="text-outline-variant hidden sm:inline" aria-hidden="true">
              /
            </span>
            <Link
              href="/"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-primary transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Torna alla home</span>
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <ThemeToggle variant="compact" />
            <Link
              href="/login"
              className="px-2.5 sm:px-3.5 py-2 text-xs font-medium text-on-surface-variant hover:text-on-surface transition-colors whitespace-nowrap"
            >
              Accedi
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
        {/* Hero */}
        <section aria-labelledby="privacy-title" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low border border-outline-variant text-primary font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Privacy by Design</span>
            </span>
            <span className="px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant font-label-data-sm text-on-surface-variant">
              v1.0.0-rc2
            </span>
            <span className="px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant font-label-data-sm text-on-surface-variant">
              {HARUKAIZEN_APP_IDENTIFIER}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant">
              PolyForm Noncommercial 1.0.0
            </span>
          </div>

          <h1
            id="privacy-title"
            className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-on-surface"
          >
            Privacy Policy
          </h1>

          <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed max-w-3xl">
            HaruKaizen è costruito per la <strong className="text-on-surface">sovranità dei tuoi dati</strong>:
            zero pubblicità, zero tracker, zero SDK analytics o crash reporting di terze parti e
            nessuna vendita di dati personali. Ultimo aggiornamento: 27 dicembre 2026.
          </p>

          <div className="sm:hidden pt-1">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Torna alla home</span>
            </Link>
          </div>
        </section>

        {/* Section 1: Standalone vs Self-Hosted */}
        <section
          aria-labelledby="modalita-title"
          className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-8 shadow-sm space-y-5"
        >
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
            <h2 id="modalita-title" className="font-display text-xl sm:text-2xl font-semibold text-on-surface">
              1. Modalità Standalone e Self-Hosted Sync
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-on-surface font-semibold text-sm">
                <Smartphone className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <h3>Modalità Standalone (Solo Telefono)</h3>
              </div>
              <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                Tutti i dati (allenamenti, pasti, idratazione, misurazioni e foto locali) restano
                esclusivamente sul tuo dispositivo tramite <code className="font-mono text-xs text-on-surface">expo-sqlite</code> e{' '}
                <code className="font-mono text-xs text-on-surface">expo-secure-store</code>. Nessun server
                centrale degli autori riceve dati e non serve registrazione.
              </p>
            </div>

            <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-on-surface font-semibold text-sm">
                <Server className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <h3>Modalità Self-Hosted Sync (Docker / VPS)</h3>
              </div>
              <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                Se colleghi l&apos;app alla tua istanza Docker/VPS (PostgreSQL + Redis), il{' '}
                <strong className="text-on-surface">Titolare del trattamento (Data Controller)</strong> sei tu
                (o l&apos;amministratore della tua istanza). Gli autori di HaruKaizen non gestiscono
                cloud centralizzati né accedono ai tuoi dati.
              </p>
            </div>
          </div>
        </section>

        {/* Section 2: Data Safety Matrix */}
        <section
          aria-labelledby="data-safety-title"
          className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-8 shadow-sm space-y-5"
        >
          <div className="space-y-1.5">
            <h2 id="data-safety-title" className="font-display text-xl sm:text-2xl font-semibold text-on-surface">
              2. Categorie di dati e matrice Google Play Data Safety
            </h2>
            <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
              Riepilogo allineato 1:1 a <code className="font-mono text-xs text-on-surface">PRIVACY_POLICY.md</code> e{' '}
              <code className="font-mono text-xs text-on-surface">docs/play-store-release.md</code>.
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-outline-variant">
            <table className="w-full min-w-[680px] text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-surface-container text-on-surface border-b border-outline-variant">
                  <th className="py-3 px-3.5 font-semibold">Categoria dati</th>
                  <th className="py-3 px-3.5 font-semibold">Raccolti</th>
                  <th className="py-3 px-3.5 font-semibold">Condivisi</th>
                  <th className="py-3 px-3.5 font-semibold">Crittografia in transito</th>
                  <th className="py-3 px-3.5 font-semibold">Eliminabili</th>
                  <th className="py-3 px-3.5 font-semibold">Finalità</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/70 text-on-surface-variant">
                {DATA_SAFETY_ROWS.map((row) => (
                  <tr key={row.category} className="align-top">
                    <td className="py-3 px-3.5 font-medium text-on-surface">{row.category}</td>
                    <td className="py-3 px-3.5">{row.collected}</td>
                    <td className="py-3 px-3.5">{row.shared}</td>
                    <td className="py-3 px-3.5">{row.encrypted}</td>
                    <td className="py-3 px-3.5">{row.deletable}</td>
                    <td className="py-3 px-3.5 leading-relaxed">{row.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-on-surface-variant leading-relaxed">
            <strong className="text-on-surface">Dati biometrici e calorie attive:</strong> le calorie attive importate
            da Garmin o Open Wearables (<code className="font-mono text-xs text-on-surface">activeCaloriesKcal</code>) sono
            etichettate come «{WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT}» e <strong className="text-on-surface">non</strong> vengono
            sommate al TDEE né al bilancio calorico. In <code className="font-mono text-xs text-on-surface">v1.0.0-rc2</code> non
            sono inclusi permessi nativi Android <code className="font-mono text-xs text-on-surface">android.permission.health.*</code>.
          </p>
        </section>

        {/* Section 3: Optional External Services */}
        <section
          aria-labelledby="servizi-title"
          className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-8 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <ExternalLink className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
            <h2 id="servizi-title" className="font-display text-xl sm:text-2xl font-semibold text-on-surface">
              3. Servizi esterni opzionali
            </h2>
          </div>

          <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
            Nessun dato personale viene inviato automaticamente a terze parti. I seguenti servizi esterni
            vengono contattati solo su azione esplicita dell&apos;utente:
          </p>

          <ul className="space-y-3 text-xs sm:text-sm text-on-surface-variant leading-relaxed list-disc pl-5">
            <li>
              <strong className="text-on-surface">Open Food Facts</strong>: backend barcode{' '}
              <code className="font-mono text-xs text-on-surface">api/v3/product</code> e ricerca{' '}
              <code className="font-mono text-xs text-on-surface">api/v2/search</code>; app Mobile diretta{' '}
              <code className="font-mono text-xs text-on-surface">api/v2/product</code> e{' '}
              <code className="font-mono text-xs text-on-surface">/cgi/search.pl</code>. Invia solo il codice a barre o il testo cercato.
            </li>
            <li>
              <strong className="text-on-surface">USDA FoodData Central</strong>: fallback di ricerca alimentare lato backend via{' '}
              <code className="font-mono text-xs text-on-surface">USDA_API_KEY</code> (o <code className="font-mono text-xs text-on-surface">DEMO_KEY</code>).
            </li>
            <li>
              <strong className="text-on-surface">Provider AI BYOK scelto dall&apos;utente</strong>: Google Gemini, OpenAI,
              Anthropic, OpenRouter oppure endpoint custom/locale (Ollama, LM Studio, vLLM con controlli SSRF lato server).
              Per le immagini pasto elaborate sul server, i metadati EXIF/GPS/fotocamera vengono rimossi con{' '}
              <code className="font-mono text-xs text-on-surface">sharp</code> prima dell&apos;invio.
            </li>
          </ul>

          <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-4 text-xs sm:text-sm text-on-surface-variant leading-relaxed">
            <strong className="text-on-surface">Nota trasparente — Google Fonts (solo Web App):</strong> l&apos;interfaccia
            Web carica i font tipografici (<code className="font-mono text-xs text-on-surface">Fraunces</code>,{' '}
            <code className="font-mono text-xs text-on-surface">Plus Jakarta Sans</code>,{' '}
            <code className="font-mono text-xs text-on-surface">JetBrains Mono</code>) da{' '}
            <code className="font-mono text-xs text-on-surface">fonts.googleapis.com</code> /{' '}
            <code className="font-mono text-xs text-on-surface">fonts.gstatic.com</code>. Si tratta esclusivamente di un CDN
            tipografico e non di profilazione o tracking.
          </div>
        </section>

        {/* Section 4: Zero Ads / Trackers */}
        <section
          aria-labelledby="zero-tracker-title"
          className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-8 shadow-sm space-y-3"
        >
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
            <h2 id="zero-tracker-title" className="font-display text-xl sm:text-2xl font-semibold text-on-surface">
              4. Zero pubblicità, zero tracker, zero vendita dati
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
            HaruKaizen non integra pubblicità, tracker comportamentali, SDK analytics o crash reporting di
            terze parti (nessun Sentry, Crashlytics, Firebase, Mixpanel, Amplitude, PostHog, AdMob o Meta SDK)
            e non vende né cede dati personali a terzi.
          </p>
        </section>

        {/* Section 5: Security */}
        <section
          aria-labelledby="sicurezza-title"
          className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-8 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
            <h2 id="sicurezza-title" className="font-display text-xl sm:text-2xl font-semibold text-on-surface">
              5. Misure di sicurezza tecniche
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm text-on-surface-variant">
            <div className="rounded-xl bg-surface-container border border-outline-variant/70 p-4">
              <strong className="text-on-surface block mb-1">HTTPS/TLS &amp; rete Android</strong>
              Crittografia in transito e <code className="font-mono text-xs text-on-surface">usesCleartextTraffic: false</code> in produzione.
            </div>
            <div className="rounded-xl bg-surface-container border border-outline-variant/70 p-4">
              <strong className="text-on-surface block mb-1">Chiavi e segreti protetti</strong>
              <code className="font-mono text-xs text-on-surface">expo-secure-store</code> in locale e{' '}
              <code className="font-mono text-xs text-on-surface">AES-256-GCM</code> (<code className="font-mono text-xs text-on-surface">CryptoService</code>) sul server.
            </div>
            <div className="rounded-xl bg-surface-container border border-outline-variant/70 p-4">
              <strong className="text-on-surface block mb-1">Autenticazione robusta</strong>
              Password protette con <code className="font-mono text-xs text-on-surface">bcrypt</code> (12 round), 2FA TOTP opzionale con codici di recupero e <code className="font-mono text-xs text-on-surface">JwtAuthGuard</code>.
            </div>
            <div className="rounded-xl bg-surface-container border border-outline-variant/70 p-4">
              <strong className="text-on-surface block mb-1">Rate limiting Redis &amp; EXIF</strong>
              <code className="font-mono text-xs text-on-surface">ThrottlerGuard</code> distribuito (120 req/60s, endpoint GDPR 3 req/ora) e rimozione EXIF/GPS via <code className="font-mono text-xs text-on-surface">sharp</code>.
            </div>
          </div>
        </section>

        {/* Section 6: GDPR Rights */}
        <section
          aria-labelledby="gdpr-title"
          className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-8 shadow-sm space-y-5"
        >
          <div className="flex items-center gap-2.5">
            <UserCheck className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
            <h2 id="gdpr-title" className="font-display text-xl sm:text-2xl font-semibold text-on-surface">
              6. Diritti GDPR (Art. 13, 15, 17, 20)
            </h2>
          </div>

          <div className="space-y-4">
            <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-5 space-y-1.5">
              <h3 className="font-semibold text-sm text-on-surface">
                Export JSON completo (Art. 15 / 20)
              </h3>
              <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                Endpoint server self-hosted:{' '}
                <code className="font-mono text-xs font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded">
                  POST /api/v1/users/export-data
                </code>{' '}
                (metodo <strong>POST</strong>, conferma password obbligatoria per account locali, limite 3 req/ora).
                Esclude tutti i campi segreti (<code className="font-mono text-xs text-on-surface">passwordHash</code>,{' '}
                <code className="font-mono text-xs text-on-surface">totpSecretEncrypted</code>,{' '}
                <code className="font-mono text-xs text-on-surface">totpRecoveryCodesHash</code>,{' '}
                <code className="font-mono text-xs text-on-surface">llmApiKey</code>,{' '}
                <code className="font-mono text-xs text-on-surface">webhookSecretEncrypted</code>).
              </p>
            </div>

            <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-5 space-y-1.5">
              <h3 className="font-semibold text-sm text-on-surface flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span>Cancellazione account server (Art. 17)</span>
              </h3>
              <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                Endpoint server self-hosted:{' '}
                <code className="font-mono text-xs font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded">
                  DELETE /api/v1/users/account
                </code>{' '}
                (conferma password obbligatoria per account locali, limite 3 req/ora). Esegue una transazione atomica
                a cascata che rimuove tutti i dati associati (zero record orfani).
              </p>
            </div>

            <div className="rounded-xl bg-surface-container border border-outline-variant/80 p-5 space-y-1.5">
              <h3 className="font-semibold text-sm text-on-surface">
                Cancellazione dati locali Mobile
              </h3>
              <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                Disponibile direttamente in-app in <strong className="text-on-surface">Profilo → Cancella tutti i dati locali</strong>{' '}
                (<code className="font-mono text-xs text-on-surface">clearUserOwnedLocalData</code>): elimina le 21 tabelle SQLite
                utente, lo stato di sync e le 4 chiavi AsyncStorage di sincronizzazione. Preserva i cataloghi precaricati
                seed/CREA (<code className="font-mono text-xs text-on-surface">seed-slot-%</code>,{' '}
                <code className="font-mono text-xs text-on-surface">seed-food-%</code>,{' '}
                <code className="font-mono text-xs text-on-surface">crea-%</code>,{' '}
                <code className="font-mono text-xs text-on-surface">local_exercises</code>); eventuali chiavi BYOK in{' '}
                <code className="font-mono text-xs text-on-surface">SecureStore</code> o file foto fisici su disco si gestiscono
                separatamente.
              </p>
            </div>
          </div>

          <p className="text-xs text-on-surface-variant leading-relaxed">
            Gli endpoint GDPR API (<code className="font-mono text-xs text-on-surface">POST /api/v1/users/export-data</code> e{' '}
            <code className="font-mono text-xs text-on-surface">DELETE /api/v1/users/account</code>) sono disponibili sul server
            self-hosted; in <code className="font-mono text-xs text-on-surface">v1.0.0-rc2</code> non è ancora presente un
            pulsante UI dedicato su Web o Mobile per invocarli direttamente. Per assistenza sulla propria istanza, rivolgiti al
            gestore del server self-hosted; per il progetto pubblico consulta{' '}
            <a
              href="https://github.com/mixmax111/HaruKaizen"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline"
            >
              github.com/mixmax111/HaruKaizen
            </a>
            .
          </p>
        </section>

        {/* Section 7: Medical Disclaimer */}
        <section aria-labelledby="disclaimer-title" className="space-y-3">
          <h2 id="disclaimer-title" className="font-display text-xl font-semibold text-on-surface">
            7. Disclaimer medico-informativo
          </h2>
          <div
            role="note"
            className="flex items-start gap-3 rounded-2xl border border-outline-variant bg-surface-container-low p-5 text-xs sm:text-sm leading-relaxed text-on-surface-variant shadow-sm"
          >
            <ShieldAlert className="w-5 h-5 mt-0.5 shrink-0 text-outline" aria-hidden="true" />
            <p>{PERSISTENT_MEDICAL_DISCLAIMER_IT}</p>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-outline-variant/80 py-8 px-4 sm:px-6 lg:px-8 text-xs text-on-surface-variant">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 font-medium">
            <span aria-hidden="true">🌸</span>
            <span className="text-on-surface font-semibold">HaruKaizen</span>
            <span>•</span>
            <span>PolyForm Noncommercial 1.0.0</span>
          </div>
          <nav aria-label="Link di navigazione" className="flex items-center gap-5">
            <Link href="/" className="hover:text-primary transition-colors">
              Home
            </Link>
            <Link href="/login" className="hover:text-primary transition-colors">
              Accedi
            </Link>
            <Link href="/register" className="hover:text-primary transition-colors">
              Registrati
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
