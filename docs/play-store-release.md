# HaruKaizen — Guida Release Google Play Store (AAB `v1.0` Internal Testing)

Questa guida riepiloga la configurazione pulita pronta per la build e il caricamento su **Google Play Console (Internal Testing)** dell'app Android (`com.harukaizen.sovereign`) in formato `.aab` tramite **EAS Cloud Keystore**.

> **Modello etico e sovranità dati**: zero pubblicità, zero tracker terzi, zero paywall, zero vendita dati. Per la `v1.0`, i permessi nativi **Health Connect (`android.permission.health.*`) sono rimossi temporaneamente** dal manifest Android così che il primo `.aab` sia pienamente conforme e lineare; il modulo nativo (`react-native-health-connect` + rationale activity) arriverà in **`v1.1` (Sprint 13)**.
>
> **Informativa Privacy**: [`PRIVACY_POLICY.md`](../PRIVACY_POLICY.md) · Route Web pubblica statica: **`/privacy`** (`apps/web/app/privacy/page.tsx`).

---

## 1. Versionamento & Sicurezza di Rete (`app.json`, `app.config.ts`, `eas.json`)

| Parametro | Valore `v1.0.0-rc2` | Note |
|---|---|---|
| `expo.version` | `1.0.0` *(vedi nota GA)* | **Importante per App Store**: mantenere / riportare `expo.version` al formato strettamente numerico **`"1.0.0"`** al rilascio GA `v1.0.0` (eventuali bump prerelease `"1.0.0-rc.2"` in fase RC vanno riportati a `"1.0.0"` numerico prima della submission App Store). |
| `expo.android.package` | `com.harukaizen.sovereign` | Identificativo Play Store |
| `expo.android.versionCode` | `1` | Incremento automatico su `eas.json` (`autoIncrement: true`) |
| `expo.ios.bundleIdentifier` | `com.harukaizen.sovereign` | Identificativo App Store |
| `expo.ios.buildNumber` | `"1"` | Build number iOS |
| `extra.eas.projectId` | `73da7e9d-4d94-45da-9bcf-88903a415f8e` | Progetto EAS collegato |
| `usesCleartextTraffic` | `false` in `production` / `true` in `development`/`preview` | Gestito dinamicamente in [`apps/mobile/app.config.ts`](../apps/mobile/app.config.ts) |
| Permessi Android `v1.0` | `CAMERA`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK` *(+ `READ_EXTERNAL_STORAGE`/`WRITE_EXTERNAL_STORAGE` auto-aggiunti dai plugin Expo in prebuild)* | **Zero permessi `android.permission.health.*`** in `v1.0` |
| Profilo EAS `production` | `android.buildType: "app-bundle"` | Firma con **EAS Cloud Keystore** (compatibile Google Play App Signing) |

---

## 2. Flussi di Build & Submit (`.aab` Internal Testing)

Sono disponibili **due** flussi per generare il pacchetto `.aab` firmato con **EAS Cloud Keystore**.

### 2.1 Flusso A — Locale in 3 comandi (da workstation)

```bash
cd apps/mobile

# 1. Verifica configurazione risolta per produzione (deve mostrare usesCleartextTraffic: false)
EAS_BUILD_PROFILE=production npx expo config --type public

# 2. Build di produzione Android (.aab firmato con EAS Cloud Keystore)
npx eas-cli build --platform android --profile production

# 3. Upload su Google Play Console — Track Internal Testing
npx eas-cli submit --platform android --profile production
```

*(Facoltativo per QA su dispositivo fisico / LAN HTTP: `npx eas-cli build --platform android --profile preview` per APK interno.)*

### 2.2 Flusso B — Workflow GitHub Actions manuale (`.github/workflows/eas-build.yml`)

Per avviare la build cloud direttamente da GitHub senza installare EAS CLI in locale, usa il workflow [`eas-build.yml`](../.github/workflows/eas-build.yml):

- **Trigger**: `workflow_dispatch` (solo avvio manuale).
- **Input configurabili**:
  - `profile`: `production` *(default, `.aab` Play Store)* | `preview` *(APK interno)*
  - `platform`: `android` *(default)* | `ios`
- **Prerequisito**: configurare il secret di repository **`EXPO_TOKEN`** in *Settings → Secrets and variables → Actions* (lo step iniziale esegue un fail-fast esplicito se manca).
- **Pipeline**:
  1. `actions/checkout@v7` + `actions/setup-node@v7` (`node-version: 22`, cache npm).
  2. `npm ci --ignore-scripts && npm run build:shared`.
  3. `expo/expo-github-action@v9` (`eas-version: latest`, `token: ${{ secrets.EXPO_TOKEN }}`).
  4. Pre-check automatico `EAS_BUILD_PROFILE="${PROFILE}" npx expo config --type public` in `apps/mobile`.
  5. Avvio build `eas build --platform "${PLATFORM}" --profile "${PROFILE}" --non-interactive --no-wait`.

---

## 3. Matrice Google Play Data Safety (`v1.0`, allineata 1:1 a [`PRIVACY_POLICY.md`](../PRIVACY_POLICY.md))

| Categoria dati | Raccolti | Condivisi con terze parti | Crittografati in transito | Eliminabili dall'utente | Finalità |
|---|---|---|---|---|---|
| Email / Credenziali account (solo modalità Sync self-hosted) | Opzionale | No | Sì (HTTPS/TLS + `bcrypt`) | Sì (`DELETE /api/v1/users/account`; export JSON via **`POST /api/v1/users/export-data`**) | Autenticazione self-hosted |
| Nutrizione, allenamenti, misurazioni, idratazione | Locale SQLite (Sync opzionale) | No | Sì (TLS su server dell'utente) | Sì (in-app SQLite wipe e `DELETE /api/v1/users/account`) | Funzionalità core dell'app |
| Dati biometrici importati da Web (Garmin/Open Wearables) | Solo in modalità Sync self-hosted | No | Sì (TLS) | Sì (`DELETE /api/v1/users/account` / soft-delete) | Visualizzazione personale (`activeCaloriesKcal` solo informative, non sommate al TDEE) |
| Foto progresso | Locale (Sync opzionale) | No | Sì | Sì | Diario visivo personale (EXIF/GPS rimosso via `sharp` prima di eventuali invii AI) |
| Chiave API LLM (BYOK) | Solo su `SecureStore` locale / AES-256-GCM su server self-hosted | Solo verso il provider LLM scelto dall'utente (nessun invio automatico) | Sì | Sì | Coach AI opzionale |
| Pubblicità / Analytics / Crash SDK terzi | **No** *(Mobile/API/Web)* | **No** | N/A | N/A | — |

> **Nota trasparenza font Web**: la sola Web App (`apps/web/app/layout.tsx`) carica i caratteri tipografici (`Fraunces`, `JetBrains Mono`, `Plus Jakarta Sans`) dal CDN standard di Google Fonts (`https://fonts.googleapis.com` / `fonts.gstatic.com`). Non sono presenti cookie pubblicitari, tracker o SDK analytics/crash su Mobile, Web o API.
>
> **Nota endpoint GDPR**: l'export completo JSON sull'API self-hosted utilizza **`POST /api/v1/users/export-data`** (non `GET`, con conferma password e rate limit `3 req/ora`), così come la cancellazione definitiva **`DELETE /api/v1/users/account`** (`3 req/ora`).

---

## 4. Esiti Pre-Build Check Mobile (`v1.0.0-rc2`)

Verifica read-only eseguita in `apps/mobile` tramite `EAS_BUILD_PROFILE=production npx expo config --type prebuild --json` (senza generare `apps/mobile/android/`):

- [x] **`usesCleartextTraffic: false`** confermato in `expo-build-properties` per il profilo `production`.
- [x] **Zero permessi `android.permission.health.*`** nel manifest risolto (`hasHealthPerm: false`).
- [x] **Package / Bundle ID**: `com.harukaizen.sovereign` (`android.versionCode: 1`, `ios.buildNumber: "1"`, `extra.eas.projectId` valorizzato).
- [x] **Asset grafici**: `icon.png`, `adaptive-icon.png` e `splash-icon.png` verificati `1024×1024` RGBA PNG; `favicon.png` `48×48` RGBA PNG.
- [x] **Sicurezza repository (`.gitignore`)**: sia root `.gitignore` sia `apps/mobile/.gitignore` escludono `android/`, `*.jks`, `*.keystore` e `credentials.json`.

**Note minori pre-GA (non bloccanti per Android Internal Testing)**:
- I plugin Expo aggiungono automaticamente `android.permission.READ_EXTERNAL_STORAGE` e `WRITE_EXTERNAL_STORAGE` durante la prebuild; valutare eventuale scoping/rimozione se non necessari su Android 13+.
- In `apps/mobile/app.json` (`ios.infoPlist`) sono ancora presenti le chiavi legacy `NSHealthShareUsageDescription` e `NSHealthUpdateUsageDescription`, residuo dell'integrazione HealthKit rimandata a `v1.1` (Sprint 13): verificarle o rimuoverle temporaneamente prima della submission iOS `v1.0`.
- `npx --no-install expo-doctor` non è installato localmente nel workspace (da eseguire in locale o in CI con rete se desiderato prima della GA).

---

## 5. Roadmap `v1.1` — Attivazione Nativa Health Connect & HealthKit (Sprint 13)

Il codice TypeScript (`HealthSyncService`, adapter e tabelle SQLite `local_daily_biometrics`) è già pronto in `apps/mobile/src/services/wearables/`. Per attivare il linking nativo in **`v1.1` (Sprint 13)**:
1. Installare `react-native-health-connect` (Android) e `@kingstinct/react-native-healthkit` (iOS).
2. Ripristinare i permessi `android.permission.health.*` e aggiungere l'intent filter `ACTION_SHOW_PERMISSIONS_RATIONALE` / `VIEW_PERMISSION_USAGE`.
3. Compilare la dichiarazione speciale *Health Apps / Health Connect* in Play Console con video dimostrativo di consenso e revoca permessi.

---

## 6. Checklist Pre-Submission (`Internal Testing` → GA)

- [x] `android.permission.health.*` rimossi per `v1.0` (nessun rifiuto automatico Play Console).
- [x] `usesCleartextTraffic: false` su profilo `production` via `app.config.ts`.
- [x] Firma delegata a EAS Cloud Keystore (`eas.json` profilo `production`) + workflow manuale `.github/workflows/eas-build.yml`.
- [x] Pre-build check asset `1024×1024`, `.gitignore` e `com.harukaizen.sovereign` completato.
- [x] Bozza Privacy Policy allineata 1:1 a Data Safety ([`PRIVACY_POLICY.md`](../PRIVACY_POLICY.md) e route Web `/privacy`).
- [ ] Esporre la route `/privacy` su dominio HTTPS pubblico (obbligatorio su Google Play Console prima della submission).
- [ ] Configurare il secret `EXPO_TOKEN` su GitHub (se si usa il flusso B `eas-build.yml`).
- [ ] Caricare Feature Graphic (`1024×500`) e screenshot su Play Console.
- [ ] Configurare `submit.production` (service account JSON + `track: "internal"`) o caricare manualmente il `.aab` generato da EAS.
- [ ] Verificare che `expo.version` sia riportato al formato numerico `"1.0.0"` alla GA `v1.0.0` (compatibilità App Store).
- [ ] Ottenere sign-off clinico esterno sul dossier [`docs/clinical-review-dossier.md`](./clinical-review-dossier.md) (Gate `3.4`).
- [ ] Eseguire i flow Maestro E2E (`01..04`) su emulatore o device fisico (via [`maestro-e2e.yml`](../.github/workflows/maestro-e2e.yml)).
