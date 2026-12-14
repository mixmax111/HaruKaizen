# Sprint 4 — Nutrition V2 (2-Second Fast Logging), Adaptive TDEE V2 & Workout/Rest Day V3 (`M5`)

**Status**: `DONE`  
**Branch**: `feat/block-2-nutrition-v2-health-hub` (branched from `main` @ `6cca3e0`)  
**Scope**: Deliver MacroFactor-grade meal logging speed (Favorites, Recents, Copy Meal/Day, AI Text/Photo capture entry points) across API, Web, and Mobile SQLite (`v3`), build the deterministic EWMA + 7700 kcal/kg Adaptive TDEE V2 check-in engine with strict clinical guardrails, and introduce Workout vs Rest Day V3 calorie & carbohydrate cycling (`targetModeSettings`).

---

## 1. Completed Deliverables

| ID | Deliverable | Outcome | Details |
|---|---|---|---|
| **F-04-01** | 2-Second Fast Logging | **DONE** | Added `UserFavoriteFood` (`user_favorite_foods`) in Prisma (`20261214030000_sprint4_nutrition_v2_adaptive_tdee`) and `local_favorite_foods` in Mobile SQLite `v3`. Added API endpoints (`GET/POST /nutrition/fast-log/favorites`, `DELETE /nutrition/fast-log/favorites/:foodItemId`, `GET /nutrition/fast-log/recents?limit=20`, transactional `POST /nutrition/logs/copy-meal`, `POST /nutrition/logs/copy-day`) + DTOs (`fast-log.dto.ts`). Built Web 1-click Favorites/Recents logging & Star toggles in `LogFoodModal.tsx`, Day/Meal copy buttons in `apps/web/app/nutrition/page.tsx`, and AI Text/Photo tab + shortcuts in `AdvancedFastCaptureModal.tsx`. Implemented local SQLite `favoriteFoodRepository.ts`, `listRecentLoggedFoods`, `copyMealSlotLogs`, `copyDayLogs`, and Washi/Matcha fast logging + AI estimator modal (`AiMealEstimatorModal.tsx`) offline/online in `apps/mobile`. |
| **F-04-02** | Adaptive TDEE V2 Engine & Weekly Check-In | **DONE** | Implemented `packages/shared/src/nutrition/adaptive-tdee.ts` (gap-aware EWMA weight smoothing `EWMA_ALPHA = 0.2`, 7700 kcal/kg intake-weight regression excluding incomplete `< 500 kcal` days, prior TDEE blending `0.35`, `±150 kcal` single check-in TDEE shift clamp, `±200 kcal` weekly target delta clamp, strict physiological floors `1200`/`1500 kcal`, and complete blocking for unknown DOB / `< 18` / pregnant / lactating profiles) plus `tdee-engine.ts` `adaptiveTdeeOverride`. Added Prisma `AdaptiveTdeeCheckIn` (`adaptive_tdee_check_ins`), `AdaptiveTdeeController`/`AdaptiveTdeeService` (`GET /nutrition/adaptive-tdee`, `POST /nutrition/adaptive-tdee/check-in`, `POST /nutrition/adaptive-tdee/check-in/:id/respond`), Web `AdaptiveTdeeCard.tsx` (progressive `SIMPLE`/`ADVANCED` disclosure + SVG trend sparkline), Mobile `adaptiveCheckInRepository.ts`, and bidirectional offline sync (`TOGGLE_FAVORITE_FOOD`, `CREATE_ADAPTIVE_CHECKIN`) across `SyncService`, `UsersService` GDPR export, and `offlineSyncQueue.ts`. |
| **F-04-03** | Workout / Rest Day V3 Targets | **DONE** | Created `packages/shared/src/nutrition/day-type-targets.ts` (`normalizeTargetModeSettings`, `resolveDayType` prioritizing workout logs over ISO weekday schedule, `applyDayTypeTargetModulation` preserving protein constant and modulating delta into carbohydrates with fat/caloric safety floors and special-group opt-out). Persisted `UserSettings.targetModeSettings` (`JSONB` in Postgres, `target_mode_settings_json` in Mobile SQLite `v3`), merged safely in `SettingsService`, wired into `NutritionLogsService.getSummary` + Mobile `getDailyNutritionSummary`, added V3 controls to Web `NutritionSettingsModal.tsx` / `CalorieBalanceBanner.tsx` and Mobile `DayTypeSettingsModal.tsx` / `nutrition.tsx`. |

---

## 2. Database & Sync Parity Migrations

- **Prisma Formal Migration (`prisma/migrations/20261214030000_sprint4_nutrition_v2_adaptive_tdee/migration.sql`)**:
  - `ALTER TABLE "user_settings" ADD COLUMN "target_mode_settings" JSONB;`
  - `CREATE TABLE "user_favorite_foods"` with tenant-scoped `@@unique([userId, foodItemId])`, `@@unique([userId, clientSideId])`, cascade FKs, and `(user_id, deleted_at)` index.
  - `CREATE TABLE "adaptive_tdee_check_ins"` with `@@unique([userId, clientSideId])`, cascade FK, and `(user_id, created_at)` / `(user_id, deleted_at)` indexes.
  - Updated `TestDbTeardown` (`apps/api/src/test/test-db-teardown.ts`) to include both tables cleanly.
- **Mobile SQLite Non-Destructive Upgrade (`apps/mobile/src/db/migrations.ts`)**:
  - Bumped `CURRENT_DB_VERSION = 3` (`20` core tables in `CORE_TABLE_NAMES`); verified `v1 -> v3` and `v2 -> v3` upgrades preserve existing local data safely.

---

## 3. Full Verification Summary (`task-1207`, All Gates Green Post-Edit)

- **Prisma & Docker PG17 (`harukaizen-db` `127.0.0.1:5433`)**:
  - `npx prisma generate` (`v7.10.0`): **PASS**
  - `npx prisma migrate deploy` (`5` migrations total): **PASS**
  - `npx prisma migrate diff --from-config-datasource --to-migrations ./prisma/migrations --exit-code`: **PASS (`0` drift)**
- **Static & Hygiene Gates**:
  - `npm run lint:no-disabled-tests`: **PASS (`0W / 0E` across `345` files)**
  - `npm run lint --workspace=api`: **PASS (`0W / 0E` across `166` files)**
  - `npm run lint --workspace=web`: **PASS (`0E / 0W`)**
  - `npm run lint --workspace=mobile`: **PASS (`0E / 0W`)**
  - `npx tsc --noEmit` (`apps/api/tsconfig.json`, `apps/web/tsconfig.json`, `apps/mobile/tsconfig.json`, `apps/mobile/tsconfig.test.json`): **PASS (`0` errors)**
  - `! rg "Math\.random\(" apps/mobile/src apps/mobile/app`: **PASS (`0` matches)**
- **Automated Test & Build Suites**:
  - **`@harukaizen/shared`** (`build` + `vitest`): **PASS — `7` files, `73 / 73` tests passed** (`adaptive-tdee` 5, `day-type-targets` 4, `timer-machine` 23, `expenditure` 17, `eligibility` 12, `weight` 8, `experience-mode` 4)
  - **`apps/api`** (`nest build` + `vitest` vs live PG17 & Redis 7): **PASS — `41` files, `274 / 274` tests passed**
  - **`apps/api` HTTP E2E** (`test:e2e`): **PASS — `1` file, `7 / 7` flows passed (`8.27s`)**
  - **`apps/mobile`** (`vitest` + Android bundle): **PASS — `11` files, `88 / 88` tests passed**; `expo export --platform android --no-bytecode` **PASS (`1484` modules, `26` assets)**
  - **`apps/web`** (`next build`): **PASS — `12 / 12` routes compiled cleanly**

---

## 4. Next Step

Proceed to **Sprint 5 (`M6`: Nutrition Health Hub — Hydration Tracking, ~18 Micronutrients in `JSONB` / SQLite & Italian CREA / INRAN Food Catalog)**.
