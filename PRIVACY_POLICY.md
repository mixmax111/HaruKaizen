# HaruKaizen — Informativa sulla Privacy (Privacy Policy)

- **Versione applicazione**: `v1.0.0-rc2`
- **Identificativo app (Android / iOS)**: `com.harukaizen.sovereign`
- **Licenza**: **PolyForm Noncommercial License 1.0.0** ([`LICENSE`](./LICENSE))
- **Ultimo aggiornamento**: 27 dicembre 2026
- **Versione web pubblica**: `/privacy` (route statica dell'app Web self-hosted)
- **Allineamento Google Play Data Safety**: [`docs/play-store-release.md`](./docs/play-store-release.md)

HaruKaizen è progettato secondo i principi di **sovranità dei dati**, **privacy by design** e **minimizzazione**: nessuna pubblicità, nessun tracker, nessun SDK di analytics o crash reporting di terze parti, nessuna vendita o profilazione commerciale dei dati.

---

## 1. Modalità d'uso e Titolare del Trattamento (Data Controller)

HaruKaizen funziona in due modalità distinte, scelte liberamente dall'utente:

### 1.1 Modalità Standalone (Solo Telefono)
- Tutti i dati inseriti dall'utente (allenamenti, pasti, idratazione, misurazioni, foto progresso locali, preferenze) risiedono **esclusivamente sul dispositivo** in un database locale SQLite (`expo-sqlite`) e nello storage cifrato di sistema (`expo-secure-store`).
- **Nessun server centrale** gestito dagli autori di HaruKaizen riceve, conserva o tratta i dati personali dell'utente.
- Non è richiesta alcuna registrazione né account email.

### 1.2 Modalità Self-Hosted Sync (Server Docker / VPS dell'utente)
- L'utente può facoltativamente collegare l'app Mobile (o usare la Web App) alla **propria istanza Docker / VPS** con database PostgreSQL e Redis.
- In questa modalità, il **Titolare del trattamento (Data Controller)** è l'utente stesso oppure l'amministratore dell'istanza self-hosted scelta dall'utente.
- Gli autori del progetto open-source / source-available HaruKaizen **non** operano un cloud centrale multi-tenant e **non** hanno accesso ai dati ospitati sulle istanze self-hosted degli utenti.

---

## 2. Categorie di Dati Trattati e Matrice Google Play Data Safety

La tabella seguente corrisponde 1:1 alla matrice **Google Play Data Safety** in [`docs/play-store-release.md`](./docs/play-store-release.md) e al comportamento effettivo del codice sorgente:

| Categoria dati | Raccolti | Condivisi con terze parti | Crittografati in transito | Eliminabili dall'utente | Finalità e dettagli tecnici |
|---|---|---|---|---|---|
| **Email / Credenziali account** (solo modalità Sync self-hosted) | Opzionale | No | Sì (HTTPS/TLS + `bcrypt` 12 round) | Sì (`DELETE /api/v1/users/account`) | Autenticazione sull'istanza self-hosted dell'utente; 2FA TOTP opzionale. |
| **Nutrizione, allenamenti, misurazioni, idratazione** | Locale SQLite (Sync opzionale) | No | Sì (TLS verso il server dell'utente) | Sì (cancellazione locale in-app e `DELETE /api/v1/users/account`) | Funzionalità principali del diario fitness, nutrizione e idratazione. |
| **Dati biometrici importati da Web** (Garmin / Open Wearables) | Solo in modalità Sync self-hosted | No | Sì (TLS) | Sì (via `DELETE /api/v1/users/account` o rimozione record sull'istanza) | Visualizzazione personale (passi, sonno, FC a riposo, HRV, peso). Le calorie attive (`activeCaloriesKcal`) sono **solo informative** e **non** vengono sommate al TDEE né al bilancio calorico. |
| **Foto progresso** | Locale (Sync opzionale) | No | Sì (TLS su sync) | Sì (in-app / gestione file locali / delete account server) | Diario visivo personale. Prima di qualsiasi invio esplicito di un'immagine pasto a un provider AI, i metadati EXIF/GPS/fotocamera vengono rimossi lato server tramite `sharp`. |
| **Chiave API LLM (BYOK)** | Solo su `expo-secure-store` locale / cifrata `AES-256-GCM` sul server self-hosted | Solo verso il provider LLM scelto dall'utente | Sì (HTTPS/TLS verso il provider configurato) | Sì (rimozione manuale/sostituzione chiave o cancellazione account server) | Funzionalità opzionali di Coach AI e stima nutrizionale pasti. |
| **Pubblicità / Analytics / Crash SDK terzi** | **No** | **No** | N/A | N/A | Nessun SDK pubblicitario, di tracciamento o telemetria di terze parti incluso nell'app. |

> **Nota sui dati wearable (`activeCaloriesKcal`)**: *«Solo informativo — non sommato al bilancio calorico»*. Nella release `v1.0.0-rc2` non sono presenti integrazioni native Health Connect / Apple HealthKit né permessi Android `android.permission.health.*`.

---

## 3. Servizi Esterni Opzionali (Solo su Azione Esplicita dell'Utente)

HaruKaizen **non trasmette automaticamente** i dati personali dell'utente a servizi terzi. Le comunicazioni esterne avvengono esclusivamente quando l'utente attiva o richiama in modo esplicito una specifica funzione:

1. **Open Food Facts** (ricerca alimenti e scansione codici a barre):
   - Backend self-hosted: lookup barcode su `https://world.openfoodfacts.org/api/v3/product` e ricerca testuale su `https://world.openfoodfacts.org/api/v2/search` (`User-Agent: HaruKaizen/3.0 (...)`).
   - App Mobile diretta: lookup barcode su `https://world.openfoodfacts.org/api/v2/product/{barcode}.json` e ricerca testuale su `https://world.openfoodfacts.org/cgi/search.pl` (`User-Agent: HaruKaizen-Mobile/3.0`).
   - Dati inviati: esclusivamente il codice a barre scansionato o la stringa di ricerca digitata dall'utente.
2. **USDA FoodData Central** (fallback ricerca nutrizionale lato backend, se utilizzato):
   - Endpoint: `https://api.nal.usda.gov/fdc/v1/foods/search` autenticato con `USDA_API_KEY` (o `DEMO_KEY` di fallback se configurato senza chiave dedicata).
   - Dati inviati: esclusivamente il termine di ricerca alimentare richiesto.
3. **Provider AI BYOK ("Bring Your Own Key") scelto dall'utente**:
   - L'utente decide autonomamente se configurare una propria chiave API e quale provider utilizzare: **Google Gemini**, **OpenAI**, **Anthropic**, **OpenRouter** (`https://openrouter.ai/api/v1`) oppure un **endpoint custom/locale** (es. **Ollama**, **LM Studio**, **vLLM** con validazione anti-SSRF degli host lato backend).
   - In modalità Mobile Standalone, le chiamate AI avvengono **direttamente dal dispositivo** verso il provider scelto (Gemini, OpenAI, Anthropic o endpoint custom OpenAI-compatibile).
   - In modalità Self-Hosted, per la stima pasti da immagine, il server rimuove preventivamente i metadati **EXIF/GPS/fotocamera** via `sharp(imageBuffer).rotate().toBuffer()` prima dell'invio al provider selezionato.
   - Il trattamento dei prompt inviati al provider AI scelto è regolato dall'informativa privacy del rispettivo fornitore (o resta completamente locale nel caso di Ollama / LM Studio / vLLM).
4. **Nota trasparente — Google Fonts (solo Web App)**:
   - L'interfaccia Web carica i font tipografici (`Fraunces`, `Plus Jakarta Sans`, `JetBrains Mono`) da `https://fonts.googleapis.com` e `https://fonts.gstatic.com`.
   - Si tratta esclusivamente del caricamento standard di risorse font via CDN (non utilizzato per profilazione, pubblicità o tracking). L'app Mobile non effettua questa chiamata.

---

## 4. Zero Pubblicità, Zero Tracker, Zero Vendita Dati

- **Zero pubblicità**: nessuna rete pubblicitaria o banner sponsorizzato.
- **Zero tracker e zero analytics/crash SDK terzi**: verificato nei manifest delle dipendenze dell'intero monorepo (`package.json` di root, `shared`, `api`, `web`, `mobile`). Non sono presenti SDK come Sentry, Crashlytics, Firebase Analytics, Mixpanel, Amplitude, PostHog, AdMob o Meta SDK.
- **Zero vendita o monetizzazione dati**: i dati personali e di benessere non vengono mai venduti, affittati o ceduti a terzi per marketing o profilazione.

---

## 5. Misure di Sicurezza Tecniche

HaruKaizen adotta misure di sicurezza moderne lato client e lato server:

- **Crittografia in transito (HTTPS/TLS)**: comunicazioni cifrate verso i server self-hosted e i provider esterni; su Android in produzione `usesCleartextTraffic` è impostato a **`false`** (`apps/mobile/app.config.ts`).
- **Storage sicuro locale (Mobile)**: token di sessione e chiavi API BYOK salvati tramite **`expo-secure-store`** (Keystore Android / Keychain iOS).
- **Crittografia applicativa server (`AES-256-GCM`)**: segreti sensibili memorizzati sul server self-hosted (chiavi LLM BYOK, segreti TOTP 2FA, secret webhook wearable) sono cifrati tramite `CryptoService` con algoritmo **AES-256-GCM**.
- **Hashing password (`bcrypt`)**: le password degli account self-hosted sono protette con `bcrypt` a **12 round**.
- **Autenticazione a due fattori (2FA TOTP)**: opzionale, con app di autenticazione standard e codici di recupero monouso.
- **Protezione API e Rate Limiting distribuito (Redis)**:
  - Autenticazione globale tramite **`JwtAuthGuard`** sugli endpoint protetti.
  - Rate limiting distribuito basato su Redis (`ThrottlerGuard`): limite globale predefinito di **`120 req / 60s`** e limite restrittivo dedicato di **`3 req / ora`** sugli endpoint GDPR sensibili.
- **Sanitizzazione EXIF/GPS**: rimozione automatica dei metadati EXIF (GPS, modello fotocamera, timestamp) tramite `sharp` prima di inviare immagini pasto a provider AI.

---

## 6. Diritti dell'Interessato / GDPR (Art. 13, 15, 17, 20)

Nel rispetto degli articoli 13 (informativa), 15 (accesso), 17 (cancellazione) e 20 (portabilità) del GDPR (Regolamento UE 2016/679):

### 6.1 Export Completo dei Dati in JSON (Art. 15 e 20)
- **Endpoint server self-hosted**: **`POST /api/v1/users/export-data`** *(metodo HTTP `POST`, protetto da `JwtAuthGuard`, non `GET`)*.
- **Sicurezza**: richiede conferma password (`confirmPassword`) per gli account con autenticazione locale e applica rate limiting dedicato (`3 req / ora`).
- **Contenuto**: esporta in formato JSON leggibile profilo, impostazioni, misurazioni, diario nutrizionale, idratazione, slot pasti, ricette, alimenti personali, preferiti, check-in adattivi, schede e sessioni di allenamento, documenti, soglie volume muscolare, connessione/campioni wearable e metadati dei token API personali.
- **Campi segreti esclusi**: non vengono mai esportati `passwordHash`, `totpSecretEncrypted`, `totpRecoveryCodesHash`, `llmApiKey`, `webhookSecretEncrypted` né i valori in chiaro/hash segreti dei token personali.

### 6.2 Cancellazione Definitiva dell'Account Server (Art. 17)
- **Endpoint server self-hosted**: **`DELETE /api/v1/users/account`** (protetto da `JwtAuthGuard`).
- **Sicurezza**: richiede conferma password (`confirmPassword`) per gli account locali e applica rate limiting dedicato (`3 req / ora`).
- **Effetto**: esegue una transazione atomica PostgreSQL a cascata che elimina tutti i dati collegati all'utente, gli alimenti di proprietà, le impostazioni e il record account (**zero record orfani**).

### 6.3 Cancellazione Totale dei Dati Locali su Mobile
- Percorso in-app: **Profilo → Cancella tutti i dati locali** (`clearUserOwnedLocalData`).
- **Cosa elimina**: svuota le **21 tabelle SQLite contenenti dati utente** (tra cui `local_progress_media`, `local_adaptive_check_ins`, `local_favorite_foods`, `local_muscle_volume_thresholds`, `local_biometric_samples`, `local_daily_biometrics`, `local_health_sync_state`, log e schede allenamento, idratazione, nutrizione, ricette, misurazioni, profilo, slot pasti e alimenti personali), la coda `outbox_mutations`, lo stato `sync_state`, i campi di associazione account in `local_settings` e le 4 chiavi AsyncStorage di sincronizzazione, riportando l'app allo stato iniziale (`UNBOARDED`).
- **Trasparenza su ciò che resta invariato**: tale procedura preserva i cataloghi di riferimento precaricati dell'app (`seed-slot-%`, `seed-food-%`, `crea-%` e `local_exercises`). Eventuali chiavi API BYOK salvate in `expo-secure-store` o file foto fisici salvati sul disco del dispositivo possono essere gestiti e rimossi separatamente dalle impostazioni dell'app o del sistema operativo.

### 6.4 Disponibilità UI attuale
- Gli endpoint GDPR server-side (`POST /api/v1/users/export-data` e `DELETE /api/v1/users/account`) sono **attivi e pronti sull'API self-hosted**, invocabili tramite client REST autenticato o strumenti di amministrazione; nella versione `v1.0.0-rc2` **non** è ancora presente un pulsante grafico dedicato su Web o Mobile per richiamare direttamente tali due route API.
- La cancellazione locale completa su Mobile (**Profilo → Cancella tutti i dati locali**) è invece disponibile direttamente nell'interfaccia in-app.

### 6.5 Contatti ed Esercizio dei Diritti (Art. 13)
- In **Modalità Standalone**, tutti i diritti di accesso, modifica ed eliminazione si esercitano direttamente sul dispositivo.
- In **Modalità Self-Hosted Sync**, rivolgiti al Titolare/Amministratore dell'istanza Docker/VPS su cui hai creato l'account.
- Per questioni relative al codice sorgente, sicurezza o documentazione del progetto pubblico: [github.com/mixmax111/HaruKaizen](https://github.com/mixmax111/HaruKaizen).

---

## 7. Conservazione dei Dati e Permessi Piattaforma

- **Conservazione**: i dati restano salvati localmente sul dispositivo o sul server self-hosted scelto dall'utente finché l'utente non li elimina o non disinstalla l'applicazione / rimuove il database. Non esistono backup centralizzati presso gli autori di HaruKaizen.
- **Permessi Android (`v1.0.0-rc2`)**: l'app richiede solo i permessi necessari alle funzionalità core (`CAMERA`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK` e storage media gestito dai plugin Expo). **Zero permessi `android.permission.health.*`** sono presenti in `v1.0`.

---

## 8. Disclaimer Medico-Informativo

> **HaruKaizen è uno strumento informativo di tracciamento fitness e nutrizione, non fornisce diagnosi né prescrizioni mediche. Consulta un medico o nutrizionista prima di modifiche dietetiche rilevanti.**

---

## 9. Aggiornamenti all'Informativa

Eventuali modifiche a questa informativa verranno pubblicate in questo file (`PRIVACY_POLICY.md`) e nella route Web pubblica `/privacy` contestualmente agli aggiornamenti di versione del repository. Per la documentazione tecnica di rilascio sullo store, consulta [`docs/play-store-release.md`](./docs/play-store-release.md).
