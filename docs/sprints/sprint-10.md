# Sprint 10 (`M11`) — Wearables Bridge (On-Device + Server Bridge)

- **Status**: **`DONE`**
- **Date**: 2026-12-25
- **Scope**: Spec `A3` (Google Health Connect Android + Apple HealthKit iOS) & Spec `A4` (NestJS `WearablesModule` senza container Docker aggiuntivi)

---

## 1. Delivered Features

### 1.1 Shared Engine (`@harukaizen/shared`)
- [`packages/shared/src/wearables/wearables.ts`](../../packages/shared/src/wearables/wearables.ts) & [`wearables.spec.ts`](../../packages/shared/src/wearables/wearables.spec.ts)
  - Enum canonici `BiometricSource`, `HrvMetricType` (`RMSSD` vs `SDNN`), `WearableMetricKind`, `SERVER_WEARABLE_SOURCES`.
  - **Anti-Echo**: `isSelfEchoSourceApp` filtra `com.harukaizen.sovereign` (inclusi suffissi).
  - **Deduplica temporale peso**: `shouldSkipWeightAsDuplicate` applica priorità `MANUAL` entro `±15 min` e `< 0.1 kg`.
  - **Attribuzione sonno**: `attributeSleepToWakeDateKey` assegna ogni sessione al giorno locale di risveglio (`Europe/Rome` default).
  - **Normalizzazione unità**: `normalizeWeightToKg` (`lb`/`g`/`kg`), `normalizeEnergyToKcal` (`kJ`/`J`/`kcal`).
  - **Contratto `DailyBiometricCardSnapshot`**: `hrv: { ms, type }` e `activeCalories: { kcal, includedInCalorieBalance: false, disclaimer: "Solo informativo — non sommato al bilancio calorico" }`.

### 1.2 Database & Prisma Migration #9
- [`schema.prisma`](../../schema.prisma) & [`prisma/migrations/20261225190000_sprint10_wearables_and_biometrics/migration.sql`](../../prisma/migrations/20261225190000_sprint10_wearables_and_biometrics/migration.sql)
  - `UserSettings`: flag opt-in `sync_write_workouts`, `sync_write_weight`, `health_connect_enabled`, `apple_health_enabled` (tutti default `false`).
  - `Measurement`: colonne `source` (`'MANUAL'`), `external_id`, `source_app`, `measured_at` + vincolo `UNIQUE(user_id, source, external_id)`.
  - Nuovi modelli (con `onDelete: Cascade`): `WearableConnection` (`encrypted_webhook_secret` AES-256-GCM, `user_token`), `DailyBiometric` (`UNIQUE(user_id, date_key, source)`), `BiometricSample` (`UNIQUE(user_id, source, external_id)`).
  - Aggiornati `users.service.ts` (GDPR export senza esporre `encryptedWebhookSecret`, cancellazione atomica), `update-settings.dto.ts`, e `test-db-teardown.ts`.

### 1.3 NestJS `WearablesModule` (`A4`, zero container extra)
- Abilitato `rawBody: true` in [`apps/api/src/main.ts`](../../apps/api/src/main.ts) e registrato `WearablesModule` in [`apps/api/src/app.module.ts`](../../apps/api/src/app.module.ts).
- **Canale A (`POST /api/v1/wearables/webhook/:userToken`)**: `@Public()`, `@Throttle(30/min)`, verifica `HMAC-SHA256` (`X-Signature-256`) su `req.rawBody` via `crypto.timingSafeEqual`, finestra anti-replay `X-Timestamp` `±5 min`, `401` su firma/timestamp mancante/invalido/scaduto, rotazione segreto (`POST /connection/rotate`).
- **Canale B (`POST /api/v1/wearables/import`)**: JWT (`user.sub`), limite 10 MB, parser Garmin CSV, Garmin/Open Wearables JSON (con fix timezone `toDateKey()` per timestamp ISO completi), TCX XML pure-TS anti-XXE (rifiuta `<!DOCTYPE`/`<!ENTITY` con `400`), report parziale `{ imported, skipped_duplicates, failed, errors }`, `external_id` deterministico SHA-256 di fallback.
- **Mobile Pull (`GET /api/v1/wearables/sync`)**: paginazione a cursor (`limit`, `cursor`, `since`, `next_cursor`, `server_time`, `deleted_at`) filtrata sulle sole sorgenti server (`GARMIN_*`, `OPEN_WEARABLES`).
- **Card (`GET /api/v1/wearables/daily`)** & **Connessione (`GET /api/v1/wearables/connection`)**.
- **Anti-Double-Counting**: le `activeCaloriesKcal` da wearable non vengono mai aggiunte a `WorkoutLog` né al bilancio calorico di `GET /api/v1/nutrition/summary` (nemmeno in modalità `ACTIVE`).

### 1.4 Mobile On-Device Bridge & SQLite `v7` (`A3`)
- [`apps/mobile/src/db/migrations.ts`](../../apps/mobile/src/db/migrations.ts): `CURRENT_DB_VERSION = 7` (`25` tabelle core), tabelle `local_daily_biometrics`, `local_biometric_samples`, `local_health_sync_state` e nuove colonne su `local_measurements` e `local_settings` (migrazione non distruttiva `v1..v6 → v7`).
- [`apps/mobile/src/db/repositories/biometricsRepository.ts`](../../apps/mobile/src/db/repositories/biometricsRepository.ts) + cleanup cambio account in `offlineSyncQueue.ts`.
- [`healthConnectAdapter.ts`](../../apps/mobile/src/services/wearables/healthConnectAdapter.ts) (`RMSSD`, aggregate Steps/ActiveCalories, `ChangeTokens`, `deletedObjectIds`) & [`healthKitAdapter.ts`](../../apps/mobile/src/services/wearables/healthKitAdapter.ts) (`SDNN`, `HKAnchoredObjectQuery`, `deletedObjectIds`) via bridge nativo iniettabile / `NativeModules` (zero `require()` statici di pacchetti nativi non installati).
- [`healthSyncService.ts`](../../apps/mobile/src/services/wearables/healthSyncService.ts) & [`wearablesPullService.ts`](../../apps/mobile/src/services/wearables/wearablesPullService.ts).
- UI: [`DailyBiometricsCard.tsx`](../../apps/mobile/src/components/biometrics/DailyBiometricsCard.tsx) (montata in `index.tsx`), [`WearablesSettingsModal.tsx`](../../apps/mobile/src/components/biometrics/WearablesSettingsModal.tsx) (6 toggle lettura, 2 toggle scrittura opt-in default `false`, stato e "Sincronizza ora", montata in `profile.tsx`).
- Permessi in [`apps/mobile/app.json`](../../apps/mobile/app.json): `android.permission.health.*` (6 read + 2 write) e iOS `infoPlist` (`NSHealthShareUsageDescription`, `NSHealthUpdateUsageDescription`).

### 1.5 Web UI (`apps/web`)
- Hook `useDailyBiometrics()` in [`apps/web/lib/queries/telemetry.ts`](../../apps/web/lib/queries/telemetry.ts).
- [`DailyBiometricsSummaryCard.tsx`](../../apps/web/components/wearables/DailyBiometricsSummaryCard.tsx) (montata in `/dashboard` e `/wearables`, badge `RMSSD`/`SDNN`, disclaimer obbligatorio).
- Nuova rotta [`apps/web/app/wearables/page.tsx`](../../apps/web/app/wearables/page.tsx) (auth guard, endpoint webhook + copia + rotazione segreto mostrato una sola volta + snippet `curl` HMAC, drag-and-drop/upload `.csv`/`.json`/`.tcx` 10 MB con report).
- Collegamento `Wearables` nella [`sidebar.tsx`](../../apps/web/components/layout/sidebar.tsx).

---

## 2. Verification Matrix (Exact Counts)

| Gate | Status | Result |
|---|---|---|
| License invariant (`! test -f LICENSE`) | **PASS** | `UNLICENSED` preservato; `PROJECT.md` rimosso |
| Shared build & Vitest | **PASS** | `13` file, **`131 / 131`** test |
| Prisma (`migrate deploy`, `migrate diff`, `generate`) | **PASS** | `9` migrazioni, **`No difference detected.`** |
| `npm run verify:maestro-ids` | **PASS** | `91` file (`64` static, `14` template), `4/4` flow, `68` ref, `0` missing |
| `npm run lint:no-disabled-tests` | **PASS** | `0` warning, `0` errori (`402` file) |
| `! rg Math.random` (Mobile) | **PASS** | `0` match |
| API `oxlint` / `tsc` / `nest build` | **PASS** | `0` warning, `0` errori |
| API Vitest (Unit + PG17 Integration) | **PASS** | `46` file, **`346 / 346`** test |
| API HTTP E2E (`vitest.config.e2e.ts`) | **PASS** | `1` file, **`10 / 10`** flow (incl. Flow 10 Wearables Bridge & Flow 8 GDPR) |
| Web ESLint / `tsc` / `next build` | **PASS** | `0` warning, `0` errori, **`13 / 13`** rotte (Turbopack, incl. `/wearables`) |
| Mobile `expo lint` / `tsc` / `tsc test` | **PASS** | `0` warning, `0` errori |
| Mobile Vitest (`vitest.config.mts`) | **PASS** | `13` file, **`114 / 114`** test (incl. `healthSyncService.spec.ts` 5/5 & SQLite `v1..v6→v7`) |
| Mobile Android Metro Bundle | **PASS** | **`1506` moduli** (`2.8MB`) |

---

## 3. Defects Caught & Fixed During Sprint 10
1. `WearablesController`: sostituito `Express.Multer.File` con `UploadedFileDto` e corretto `@CurrentUser() user.id` → `JwtPayload` / `user.sub`.
2. `wearables-parser.ts`: corretto `toDateKey()` per instradare i timestamp ISO completi attraverso `attributeSleepToWakeDateKey` anziché troncare la data UTC.
3. Allineati API E2E Flow 10, `DailyBiometricsCard`, `DailyBiometricsSummaryCard` e `healthSyncService.spec.ts` alla forma annidata `DailyBiometricCardSnapshot` (`hrv.{ms,type}`, `activeCalories.{kcal,includedInCalorieBalance,disclaimer}`).
4. Rimosso `setState` sincrono in `useEffect` in `apps/web/app/wearables/page.tsx` (`react-hooks/set-state-in-effect`).
5. Sostituito `better-sqlite3` con `NodeSqliteAdapter` (`node:sqlite`), aggiornati i token `ThemeColors` (`cardBorder`, `secondaryContainer`) e gli stili in `profile.tsx`.
