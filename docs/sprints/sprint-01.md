# Sprint 1 — `Simple ↔ Avanzata` UX Mode, `expo-sqlite` FTS5 Core & Expo Dev Build (`M1`)

**Status**: `DONE`  
**Branch**: `feat/block-1-standalone-sync` (branched from `main` @ `361f0d6`)  
**Scope**: Implement the 100% free `experienceMode: SIMPLE | ADVANCED` (`Semplice ↔ Avanzata`) progressive-disclosure switch across `@harukaizen/shared`, Prisma/PostgreSQL, `apps/api`, `apps/web`, and `apps/mobile`; establish the on-device `expo-sqlite` + FTS5 + `expo-secure-store` + `expo-crypto` local persistence foundation; and configure Expo Dev Build / EAS in `apps/mobile`.

---

## 1. Completed Deliverables

| ID | Deliverable | Outcome | Details |
|---|---|---|---|
| **F-01-01** | `experienceMode: SIMPLE \| ADVANCED` (`Semplice ↔ Avanzata`) | **DONE** | Added pure zero-dependency `ExperienceMode`, `DEFAULT_EXPERIENCE_MODE`, `EXPERIENCE_MODE_VALUES`, `EXPERIENCE_MODE_METADATA`, `isExperienceMode`, and `normalizeExperienceMode` to `@harukaizen/shared`. Added `UserSettings.experienceMode` (`@default("SIMPLE") @map("experience_mode")`) via formal Prisma migration `20261205214113_add_experience_mode`. Hardened `UpdateSettingsDto` (`@ValidateIf((_o, v) => v !== undefined)` on all non-nullable `UserSettings` columns + `clientUpdatedAt` to reject `null` with HTTP 400 while preserving `null` clearing on nullable fields), `SettingsService` (LWW + future-timestamp clamping + `llmApiKey` stripping), `UsersService` (`findMe` & `exportData`), `PortabilityService` (`ALL_JSON`), and `SyncService` (`MutationType.UPDATE_SETTINGS` LWW + sanitized `REJECTED_STALE` winner + non-numeric coercion guard on `expectFiniteRange` + `pullChanges` parity). Wired Web `ExperienceModeProvider` (`useSyncExternalStore` inside `<AuthProvider>`), `ExperienceModeToggle` (`sidebar`, `compact`), `ProfileSettingsModal`, and Progressive Disclosure across `/workouts/live` (keeping `weightWarning` and clinical warnings visible in `SIMPLE`), `NutritionSettingsModal`, `ByokModelCard`, `CalorieBalanceBanner`, `LogFoodModal`, `QuickAddModal`, `dashboard`, `nutrition`, `workouts`, and `insights` without deleting hidden settings or clinical safety warnings. Wired Mobile `useExperienceModeStore` backed by SQLite `local_settings`, toggle in `(tabs)/profile.tsx`, and progressive disclosure across `(tabs)/*` and `insights.tsx`. |
| **F-01-02** | Mobile `expo-sqlite` + FTS5 Core, SecureStore & `expo-crypto` | **DONE** | Installed SDK 58 packages (`expo-sqlite 58.0.18`, `expo-secure-store 58.0.3`, `expo-crypto 58.0.9`). Built `apps/mobile/src/db/` with `SQLiteExecutor` interface, `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`, `PRAGMA user_version = 1` migrations creating all 18 core tables (`local_profile`, `local_settings`, `local_meal_slots`, `local_food_items`, `local_recipes`, `local_recipe_ingredients`, `local_nutrition_logs`, `local_measurements`, `local_exercises`, `local_workout_plans`, `local_workout_days`, `local_workout_day_exercises`, `local_workout_logs`, `local_workout_log_exercises`, `local_workout_log_sets`, `local_progress_media`, `outbox_mutations`, `sync_state`), `inFlightDb` + generation-guarded concurrent `initializeDatabase(dbOverride)` coalescing, external-content FTS5 virtual tables (`food_search_fts`, `exercises_fts` with `unicode61 remove_diacritics 2` + `INSERT`/`UPDATE`/`DELETE` triggers), safe quoted-prefix FTS5 sanitizer with NFC normalization and `\p{M}` combining-diacritic support (`"tok"*`), idempotent parity seed (58 exercises `seed-...`, 10 `CERTIFIED_SEED` foods `8001234000010`–`8001234000102`, 4 default meal slots `Colazione`/`Pranzo`/`Cena`/`Spuntini`), typed repositories (preserving un-synced local `PENDING` `local_settings` when server `clientUpdatedAt` is `null`/invalid), and one-shot transactional legacy AsyncStorage migration running prior to `seedDatabase()` (cleaning up unreferenced `seed-slot-*` rows before inserting server slots, reconciling colliding `client_side_id` on referenced `seed-slot-*` rows, normalizing empty/whitespace `clientSideId` to `NULL`, applying finite numeric coercions, and leaving `legacy_async_migration_v1_done` unset on read failures so next boot retries cleanly). Unified auth tokens into `secureTokenStorage.ts`, `authStore.ts`, and `api.ts` using sanitized `expo-secure-store` keys (`harukaizen.auth_token`, `harukaizen.refresh_token`), `normalizeAuthToken()` empty/whitespace normalization across writes, cold reads, and legacy migration, `WeakMap`-tracked write-failure stage attribution (`getStoredWriteFailureStage`), decoupled per-key `accessMutationEpoch`/`refreshMutationEpoch`, commit-on-success + failure cache invalidation across both `setStoredAuthTokens` and `clearStoredAuthTokens`, unified `authStateMutationEpoch` governance across `useAuthStore` (`initializeAuth`, `setTokens`, `logout`) and `setAuthTokensInStore` (`api.setAuthTokens`), epoch-bound single-flight 401 refresh interceptor eliminating zombie session resurrection and duplicate `clearAuthTokens()` wipes on partial `REFRESH` write failures, named `createAxios` import (`0E/0W` ESLint), and serialized concurrent migration (`NEW-04` and all 7 `Math.random()` ID generators replaced + `syncTracer.ts` UTF-8 BOM removed). |
| **F-01-03** | Expo Dev Build & EAS Config | **DONE** | Installed `expo-dev-client 58.0.22`; aligned `apps/mobile/eas.json` (`development.android.buildType: "apk"`, `preview` APK, `production.autoIncrement: true` AAB); updated `apps/mobile/app.json` (`userInterfaceStyle: "automatic"`, `#F7F5F0` Washi light splash/icon background, `expo-sqlite` `{ "enableFTS": true }`, `expo-secure-store`, `expo-notifications`, `expo-dev-client`, `expo-camera` `{ "recordAudioAndroid": false }`, removed unused `RECORD_AUDIO` and legacy storage permissions — closing `NEW-07`); added `dev:client`, `prebuild`, and `test` scripts; created `vitest.config.mts`, `tsconfig.test.json`, and `node:sqlite` test harness (`test/nodeSqliteAdapter.ts`). |

---

## 2. Created & Modified Files

### `@harukaizen/shared` & Prisma
- `packages/shared/src/enums/index.ts` *(modified)*
- `packages/shared/src/constants/experience-mode.ts` *(new)*
- `packages/shared/src/constants/experience-mode.spec.ts` *(new)*
- `packages/shared/src/index.ts` *(modified)*
- `schema.prisma` *(modified)*
- `prisma/migrations/20261205214113_add_experience_mode/migration.sql` *(new)*

### `apps/api`
- `apps/api/src/settings/dto/update-settings.dto.ts` *(modified)*
- `apps/api/src/settings/settings.service.ts` *(modified)*
- `apps/api/src/settings/settings.service.spec.ts` *(new)*
- `apps/api/src/users/users.service.ts` *(modified)*
- `apps/api/src/users/users.service.spec.ts` *(new)*
- `apps/api/src/portability/portability.service.ts` *(modified)*
- `apps/api/src/sync/dto/batch-sync.dto.ts` *(modified)*
- `apps/api/src/sync/sync.service.ts` *(modified)*
- `apps/api/src/sync/sync.service.spec.ts` *(modified)*

### `apps/web`
- `apps/web/lib/experience-mode-context.tsx` *(new)*
- `apps/web/components/layout/experience-mode-toggle.tsx` *(new)*
- `apps/web/app/layout.tsx` *(modified)*
- `apps/web/lib/auth-context.tsx` *(modified)*
- `apps/web/components/layout/sidebar.tsx` *(modified)*
- `apps/web/components/layout/top-header.tsx` *(modified)*
- `apps/web/components/profile/ProfileSettingsModal.tsx` *(modified)*
- `apps/web/components/nutrition/CalorieBalanceBanner.tsx` *(modified)*
- `apps/web/components/nutrition/NutritionSettingsModal.tsx` *(modified)*
- `apps/web/components/nutrition/LogFoodModal.tsx` *(modified)*
- `apps/web/components/nutrition/QuickAddModal.tsx` *(modified)*
- `apps/web/components/ai/ByokModelCard.tsx` *(modified)*
- `apps/web/app/dashboard/page.tsx` *(modified)*
- `apps/web/app/nutrition/page.tsx` *(modified)*
- `apps/web/app/workouts/page.tsx` *(modified)*
- `apps/web/app/workouts/live/page.tsx` *(modified)*
- `apps/web/app/insights/page.tsx` *(modified)*

### `apps/mobile` & Root Lockfile
- `package-lock.json` *(modified)*
- `apps/mobile/package.json`, `apps/mobile/app.json`, `apps/mobile/eas.json`, `apps/mobile/tsconfig.json` *(modified)*
- `apps/mobile/tsconfig.test.json`, `apps/mobile/vitest.config.mts` *(new)*
- `apps/mobile/test/setup.ts`, `apps/mobile/test/nodeSqliteAdapter.ts` *(new)*
- `apps/mobile/src/utils/uuid.ts`, `apps/mobile/src/utils/uuid.spec.ts` *(new)*
- `apps/mobile/src/utils/syncTracer.ts` *(modified — BOM removed + `generateUuid()`)*
- `apps/mobile/src/db/client.ts`, `apps/mobile/src/db/migrations.ts`, `apps/mobile/src/db/fts.ts`, `apps/mobile/src/db/seed.ts`, `apps/mobile/src/db/legacyMigration.ts`, `apps/mobile/src/db/index.ts`, `apps/mobile/src/db/db.spec.ts` *(new)*
- `apps/mobile/src/db/repositories/{index,settingsRepository,foodRepository,exerciseRepository,mealSlotRepository,outboxRepository,syncStateRepository}.ts` *(new)*
- `apps/mobile/src/services/secureTokenStorage.ts`, `apps/mobile/src/services/secureTokenStorage.spec.ts`, `apps/mobile/src/services/api.spec.ts` *(new)*
- `apps/mobile/src/services/api.ts`, `apps/mobile/src/services/offlineSyncQueue.ts`, `apps/mobile/src/services/offlineSyncQueue.spec.ts` *(modified)*
- `apps/mobile/src/stores/authStore.ts` *(modified)*
- `apps/mobile/src/stores/experienceModeStore.ts`, `apps/mobile/src/stores/experienceModeStore.spec.ts` *(new)*
- `apps/mobile/src/components/CollapsibleExerciseCard.tsx`, `apps/mobile/src/components/nutrition/BarcodeScannerModal.tsx`, `apps/mobile/src/components/nutrition/QuickAddModal.tsx`, `apps/mobile/src/components/nutrition/RecipeEditorModal.tsx`, `apps/mobile/src/components/progress/GhostingCameraModal.tsx` *(modified)*
- `apps/mobile/app/_layout.tsx`, `apps/mobile/app/insights.tsx`, `apps/mobile/app/(tabs)/{index,profile,workout,nutrition,progress}.tsx` *(modified)*

### Sprint Docs
- `docs/sprints/sprint-01.md` *(new)*
- `docs/sprints/STATUS.md`, `docs/full-development-plan-objective.md`, `ROADMAP.md` *(modified)*

---

## 3. Post-Edit Verification Summary

All checks below ran verbatim **after the final code edit**:

- **Shared (`@harukaizen/shared`)**:
  - `npm run build --workspace=@harukaizen/shared && npm run typecheck --workspace=@harukaizen/shared`: **PASS (`0` errors)**
  - `npm test --workspace=@harukaizen/shared`: **PASS — `5` test files, `64 / 64` tests passed** (`timer-machine` 23, `expenditure` 17, `eligibility` 12, `weight` 8, `experience-mode` 4)
- **Prisma & Docker PostgreSQL 17 (`harukaizen-db` on `127.0.0.1:5433`)**:
  - `npx prisma migrate deploy`: **PASS** (`3` migrations found, `No pending migrations to apply`)
  - `npx prisma migrate status`: **PASS** (`Database schema is up to date!`)
  - `npx prisma migrate diff --from-config-datasource --to-schema schema.prisma --exit-code`: **PASS** (`No difference detected.`, exit `0`)
  - `npx prisma migrate diff --from-migrations prisma/migrations --to-schema schema.prisma --exit-code`: **PASS** (`No difference detected.`, exit `0`)
  - `npx tsx prisma/seed.ts`: **PASS** (`58` exercises, `10` certified foods, `admin@harukaizen.local`)
- **API (`apps/api`)**:
  - `npx tsc --noEmit -p apps/api/tsconfig.build.json`: **PASS (`0` errors)**
  - `npx tsc --noEmit --incremental false -p apps/api/tsconfig.json`: `22` pre-existing test errors (`0` new)
  - `npm run build --workspace=api`: **PASS** (`nest build`, exit `0`)
  - `npm run lint --workspace=api` (`oxlint src/ test/`): **PASS** (`0` errors, `10` pre-existing warnings across `157` files)
  - `npm run lint:no-disabled-tests`: **PASS** (`0` warnings, `0` errors across `310` files)
  - `npm test --workspace=api` (against live Docker PG17 `127.0.0.1:5433`): **PASS — `37` test files, `220 / 220` tests passed** (`33` unit files + `4` DB integration suites: `conta-calorie-puro-integration` 15, `workout-plans.integration` 5, `set-type.integration` 4, `dedup-global-foods.migration` 1)
- **Web (`apps/web`)**:
  - `npx tsc --noEmit -p apps/web/tsconfig.json`: **PASS (`0` errors)**
  - `npx eslint . --format json` (in `apps/web`): **`70` errors, `8` warnings** (down `-5E` from `75E/8W` baseline)
  - `npm run build --workspace=web` (`Next.js 16.3.8 Turbopack`): **PASS** (`12/12` routes compiled & generated)
- **Mobile (`apps/mobile`)**:
  - `npx tsc --noEmit -p apps/mobile/tsconfig.json`: **PASS (`0` errors)**
  - `npx tsc --noEmit -p apps/mobile/tsconfig.test.json`: **PASS (`0` errors)**
  - `npm test --workspace=mobile` (`vitest run --config vitest.config.mts`): **PASS — `6` test files, `60 / 60` tests passed** (`db.spec.ts` 13, `experienceModeStore.spec.ts` 4, `offlineSyncQueue.spec.ts` 9, `secureTokenStorage.spec.ts` 24, `api.spec.ts` 9, `uuid.spec.ts` 1)
  - `npx expo config --json`: **PASS** (SDK `58.0.0`, `expo-sqlite` FTS, `expo-secure-store`, `expo-notifications`, `expo-dev-client`, `expo-camera` `recordAudioAndroid: false`)
  - `npx expo export --platform android --no-bytecode`: **PASS** (`1449` modules, `26` assets, `entry-*.js` `2.3MB`)
  - Mobile ESLint (`eslint-config-expo/flat` probe): `13` errors, `9` warnings across `61` source/test files (down `-2W` from `13E/11W` baseline via `syncTracer.ts` BOM removal and `api.ts` named `createAxios` import; newly authored Sprint 1 files and modified auth files report `0E/0W`, and modified Mobile files introduced `0` new errors/warnings, while 6 modified pre-existing files retain pre-existing diagnostics tracked for Sprint 3 `F-03-01`)
  - `grep -rn "Math\.random" apps/mobile/src apps/mobile/app`: **PASS** (`0` matches)
- **Legal Hygiene**: Confirmed zero `LICENSE` files created (`UNLICENSED` preserved).

---

## 4. Next Step

Proceed to **Block 1 — Sprint 2 (`M2`)**: refactor Mobile `_layout.tsx` & `authStore.ts` to zero-server Standalone-First mode (`UNBOARDED | STANDALONE | CLOUD_PAIRED`), wire all 5 tabs + `/insights` to SQLite repositories (eliminating all demo mocks), implement Web -> Mobile QR Code Pairing (`RedisService.getDel` + `/auth/pairing/*`), and complete bidirectional Standalone -> Paired merge (`ProgressMedia.clientSideId`/`category` + `@@unique([userId, clientSideId])`).
