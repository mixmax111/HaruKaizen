# HaruKaizen — Guida Release Google Play Store (AAB) & Health Connect

Questa guida riepiloga la configurazione pronta per la pubblicazione dell'app Android (`com.harukaizen.sovereign`) in formato `.aab` (Android App Bundle) tramite EAS Build.

> **Modello etico e sovranità dati**: zero pubblicità, zero tracker terzi, zero paywall, zero vendita dati. I permessi **Health Connect** sono facoltativi, granulari e usati esclusivamente per il diario benessere personale (calorie attive **solo informative — mai sommate al bilancio calorico**).

---

## 1. Versionamento (`apps/mobile/app.json` & `eas.json`)

| Parametro | Valore attuale | Note |
|---|---|---|
| `expo.version` | `1.0.0` | Versione semantica pubblica |
| `expo.android.package` | `com.harukaizen.sovereign` | Identificativo Play Store |
| `expo.android.versionCode` | `1` | Incremento automatico su `eas.json` (`autoIncrement: true`) |
| `expo.ios.bundleIdentifier` | `com.harukaizen.sovereign` | Identificativo App Store |
| `expo.ios.buildNumber` | `"1"` | Build number iOS |
| Profilo EAS `production` | `android.buildType: "app-bundle"` | Genera `.aab` firmato per Play Console |

---

## 2. Comandi Build & Submit

```bash
cd apps/mobile

# 1. Build di produzione Android (.aab firmato)
npx eas-cli build --platform android --profile production

# 2. Build locale/preview APK per test su dispositivo fisico
npx eas-cli build --platform android --profile preview

# 3. Upload su Play Console (Internal Testing track)
npx eas-cli submit --platform android --profile production
```

---

## 3. Matrice Google Play Data Safety

| Categoria dati | Raccolti | Condivisi con terze parti | Crittografati in transito | Eliminabili dall'utente | Finalità |
|---|---|---|---|---|---|
| Email / Credenziali account (solo modalità Sync self-hosted) | Opzionale | No | Sì (HTTPS/TLS + bcrypt) | Sì (`DELETE /api/v1/users/me`) | Autenticazione self-hosted |
| Nutrizione, allenamenti, misurazioni, idratazione | Locale SQLite (Sync opzionale) | No | Sì (TLS su server dell'utente) | Sì (in-app e delete account) | Funzionalità core dell'app |
| Dati Health Connect (passi, sonno, FC, HRV, peso, kcal attive) | Solo con consenso esplicito | No | Sì (TLS se sync attivo) | Sì | Visualizzazione personale e trend recupero |
| Foto progresso | Locale (Sync opzionale) | No | Sì | Sì | Diario visivo personale |
| Chiave API LLM (BYOK) | Solo su `SecureStore` locale / AES-256-GCM su server self-hosted | Solo verso il provider LLM scelto dall'utente | Sì | Sì | Coach AI opzionale |
| Pubblicità / Analytics / Crash SDK terzi | **No** | **No** | N/A | N/A | — |

---

## 4. Dichiarazione & Rationale Permessi Health Connect

| Permesso Android | Tipo | Motivazione da inserire su Play Console |
|---|---|---|
| `READ_STEPS` | Lettura | Mostra passi giornalieri nella scheda Wearables e nel riepilogo Coach AI. |
| `READ_SLEEP` | Lettura | Visualizza la durata del sonno notturno attribuita al giorno di risveglio. |
| `READ_RESTING_HEART_RATE` | Lettura | Monitora la frequenza cardiaca a riposo per il recupero. |
| `READ_HEART_RATE_VARIABILITY` | Lettura | Mostra trend HRV (RMSSD/SDNN) come indicatore informativo di recupero. |
| `READ_WEIGHT` | Lettura | Sincronizza pesate da bilance smart con deduplica automatica. |
| `READ_ACTIVE_CALORIES_BURNED` | Lettura | Mostrato **solo a scopo informativo** (mai sommato al bilancio calorico / TDEE). |
| `WRITE_WEIGHT` | Scrittura (opt-in) | Scrive facoltativamente le pesate manuali su Health Connect se abilitato dall'utente. |
| `WRITE_EXERCISE` | Scrittura (opt-in) | Esporta facoltativamente gli allenamenti completati verso Health Connect se abilitato. |

---

## 5. Checklist Pre-Submission

- [ ] Verifica firma keystore gestita da EAS (`eas credentials`).
- [ ] Disabilitare `usesCleartextTraffic` nel profilo store se si pubblica esclusivamente verso server HTTPS (Caddy `--profile proxy`).
- [ ] Allegare video dimostrativo consenso Health Connect e revoca permessi.
- [ ] Pubblicare Privacy Policy coerente con la matrice Data Safety sopra riportata.
- [ ] Eseguire Maestro E2E flows (`01..04`) e `npm run build:bundle` prima del tag `v1.0.0`.
