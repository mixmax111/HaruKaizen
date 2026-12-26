# HaruKaizen — Guida Release Google Play Store (AAB `v1.0` Internal Testing)

Questa guida riepiloga la configurazione pulita pronta per la build e il caricamento su **Google Play Console (Internal Testing)** dell'app Android (`com.harukaizen.sovereign`) in formato `.aab` tramite **EAS Cloud Keystore**.

> **Modello etico e sovranità dati**: zero pubblicità, zero tracker terzi, zero paywall, zero vendita dati. Per la `v1.0`, i permessi nativi **Health Connect (`android.permission.health.*`) sono rimossi temporaneamente** dal manifest Android così che il primo `.aab` sia pienamente conforme e lineare; il modulo nativo (`react-native-health-connect` + rationale activity) arriverà in **`v1.1`**.

---

## 1. Versionamento & Sicurezza di Rete (`app.json`, `app.config.ts`, `eas.json`)

| Parametro | Valore `v1.0.0-rc1` | Note |
|---|---|---|
| `expo.version` | `1.0.0` | Versione store pubblica (`package.json`: `1.0.0-rc.1`) |
| `expo.android.package` | `com.harukaizen.sovereign` | Identificativo Play Store |
| `expo.android.versionCode` | `1` | Incremento automatico su `eas.json` (`autoIncrement: true`) |
| `expo.ios.bundleIdentifier` | `com.harukaizen.sovereign` | Identificativo App Store |
| `expo.ios.buildNumber` | `"1"` | Build number iOS |
| `usesCleartextTraffic` | `false` in `production` / `true` in `development`/`preview` | Gestito dinamicamente in [`apps/mobile/app.config.ts`](../apps/mobile/app.config.ts) |
| Permessi Android `v1.0` | `CAMERA`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK` | Zero permessi `android.permission.health.*` in `v1.0` |
| Profilo EAS `production` | `android.buildType: "app-bundle"` | Firma con **EAS Cloud Keystore** (compatibile Google Play App Signing) |

---

## 2. Comandi Build & Submit

```bash
cd apps/mobile

# 1. Verifica configurazione risolta per produzione (deve mostrare usesCleartextTraffic: false)
EAS_BUILD_PROFILE=production npx expo config --type public

# 2. Build di produzione Android (.aab firmato con EAS Cloud Keystore)
npx eas-cli build --platform android --profile production

# 3. Build APK di preview per QA su dispositivo fisico / LAN HTTP
npx eas-cli build --platform android --profile preview

# 4. Upload su Google Play Console — Track Internal Testing
npx eas-cli submit --platform android --profile production
```

---

## 3. Matrice Google Play Data Safety (`v1.0`)

| Categoria dati | Raccolti | Condivisi con terze parti | Crittografati in transito | Eliminabili dall'utente | Finalità |
|---|---|---|---|---|---|
| Email / Credenziali account (solo modalità Sync self-hosted) | Opzionale | No | Sì (HTTPS/TLS + bcrypt) | Sì (`DELETE /api/v1/users/account`) | Autenticazione self-hosted |
| Nutrizione, allenamenti, misurazioni, idratazione | Locale SQLite (Sync opzionale) | No | Sì (TLS su server dell'utente) | Sì (in-app e delete account) | Funzionalità core dell'app |
| Dati biometrici importati da Web (Garmin/Open Wearables) | Solo in modalità Sync self-hosted | No | Sì (TLS) | Sì | Visualizzazione personale (kcal attive solo informative) |
| Foto progresso | Locale (Sync opzionale) | No | Sì | Sì | Diario visivo personale |
| Chiave API LLM (BYOK) | Solo su `SecureStore` locale / AES-256-GCM su server self-hosted | Solo verso il provider LLM scelto dall'utente | Sì | Sì | Coach AI opzionale |
| Pubblicità / Analytics / Crash SDK terzi | **No** | **No** | N/A | N/A | — |

---

## 4. Roadmap `v1.1` — Attivazione Nativa Health Connect & HealthKit

Il codice TypeScript (`HealthSyncService`, adapter e tabelle SQLite `local_daily_biometrics`) è già pronto in `apps/mobile/src/services/wearables/`. Per attivare il linking nativo in **`v1.1`**:
1. Installare `react-native-health-connect` (Android) e `@kingstinct/react-native-healthkit` (iOS).
2. Ripristinare i permessi `android.permission.health.*` e aggiungere l'intent filter `ACTION_SHOW_PERMISSIONS_RATIONALE` / `VIEW_PERMISSION_USAGE`.
3. Compilare la dichiarazione speciale *Health Apps / Health Connect* in Play Console con video dimostrativo di consenso e revoca permessi.

---

## 5. Checklist Pre-Submission (`Internal Testing`)

- [x] `android.permission.health.*` rimossi per `v1.0` (nessun rifiuto automatico Play Console).
- [x] `usesCleartextTraffic: false` su profilo `production` via `app.config.ts`.
- [x] Firma delegata a EAS Cloud Keystore (`eas.json` profilo `production`).
- [ ] Pubblicare Privacy Policy HTTPS coerente con la matrice Data Safety sopra riportata.
- [ ] Caricare Feature Graphic (`1024×500`) e screenshot su Play Console.
- [ ] Configurare `submit.production` (service account JSON + `track: "internal"`) o caricare manualmente il `.aab` generato da EAS.
- [ ] Eseguire i flow Maestro E2E (`01..04`) su emulatore o device fisico.
