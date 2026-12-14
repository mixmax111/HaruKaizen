# Sprint 5 — Nutrition Health Hub: Hydration, 18 Micronutrients (`JSONB`) & Italian CREA / INRAN Catalog (`M6`)

**Status**: `DONE`  
**Branch**: `feat/block-2-nutrition-v2-health-hub` (after Sprint 4 `718a1b4`)  
**Scope**: Add cross-platform **Hydration Tracking** (`35 ml/kg + workout` dynamic target or custom `1000–6000 ml` override with `+250 / +500 / +750 ml` quick presets), **18 Key Micronutrients** (`10` Vitamins + `8` Minerals) stored in `JSONB` / SQLite JSON and strictly gated behind `experienceMode === 'ADVANCED'`, and the local **Italian CREA / INRAN** 100-food catalog (`CREA-0001`..`CREA-0100`) with attribution, ranking priority, and instant offline FTS5 search.

---

## 1. Completed Deliverables

| ID | Deliverable | Outcome | Details |
|---|---|---|---|
| **F-05-01** | Hydration Tracking Engine & UI | **DONE** | Implemented `packages/shared/src/nutrition/hydration.ts` (`HYDRATION_QUICK_PRESETS_ML = [250, 500, 750]`, `calculateHydrationTargetMl`, `calculateDailyHydrationSummary`) + Prisma `HydrationLog` & `UserSettings.dailyWaterTargetMl` (`20261214040000_sprint5_hydration_micronutrients_crea`). Built NestJS `HydrationController` / `HydrationService` (`GET/POST /nutrition/hydration`, `DELETE /nutrition/hydration/:id`) + summary integration (`GET /nutrition/summary`), Mobile SQLite `v4` `local_hydration_logs` & `hydrationRepository.ts`, bidirectional sync (`CREATE_HYDRATION_LOG`, `DELETE_RECORD` `'HYDRATION_LOG'`, `UPDATE_SETTINGS.dailyWaterTargetMl`), Web `HydrationCard.tsx` + `NutritionSettingsModal.tsx`, and Mobile Soft & Zen Idratazione card + `DayTypeSettingsModal.tsx`. |
| **F-05-02** | 18 Key Micronutrients (`JSONB`, `ADVANCED` Gated) | **DONE** | Implemented `packages/shared/src/nutrition/micronutrients.ts` (`18` canonical keys: `vitaminAMcg`, `vitaminCMg`, `vitaminDMcg`, `vitaminEMg`, `vitaminKMcg`, `vitaminB1Mg`, `vitaminB2Mg`, `vitaminB6Mg`, `vitaminB12Mcg`, `folateMcg`, `calciumMg`, `ironMg`, `magnesiumMg`, `potassiumMg`, `sodiumMg`, `zincMg`, `seleniumMcg`, `phosphorusMg`; `normalizeMicronutrients`, `scaleMicronutrientsForGrams`, `aggregateDailyMicronutrients` with LARN/RDI sex-aware references, `sodiumMg` `LIMIT_EXCEEDED` ceiling, and completeness `%`). Persisted `FoodItem.micronutrients` & `NutritionLog.micronutrientsConsumed` in Prisma & Mobile SQLite `v4` (`foodRepository`, `nutritionLogRepository`), auto-scaled logs on creation/sync, preserved on `copyMeal`/`copyDay`, and rendered Web `MicronutrientsCard.tsx` + Mobile Micronutrienti card strictly inside `ADVANCED` mode (`SIMPLE` renders zero micronutrient breakdown). |
| **F-05-03** | Italian CREA / INRAN 100-Food Catalog | **DONE** | Built `packages/shared/src/nutrition/crea-inran-catalog.ts` (`CREA-0001`..`CREA-0100` authentic Italian foods per `100g` with macro + 18-key micronutrient profiles, `CREA_CATALOG_ATTRIBUTION`, `searchCreaCatalogLocally`). Seeded idempotently into PostgreSQL via `prisma/seed.ts` (with micronutrient backfill for certified staples) and Mobile SQLite FTS5 via `apps/mobile/src/db/seed.ts`. Updated API `FoodAggregatorService` search priority (`user CoW > CREA_INRAN > verified > unverified`) and exposed subtle `CREA Italia` badges + source attribution across Web and Mobile search surfaces. |

---

## 2. Database & Sync Parity Migrations

- **Prisma Formal Migration (`prisma/migrations/20261214040000_sprint5_hydration_micronutrients_crea/migration.sql`)**:
  - `ALTER TABLE "user_settings" ADD COLUMN "daily_water_target_ml" INTEGER;`
  - `ALTER TABLE "food_items" ADD COLUMN "micronutrients" JSONB;`
  - `ALTER TABLE "nutrition_logs" ADD COLUMN "micronutrients_consumed" JSONB;`
  - `CREATE TABLE "hydration_logs"` with `user_id`, `amount_ml`, `logged_at`, `notes`, `client_side_id`, `deleted_at`, `@@unique([userId, clientSideId])`, cascade FK, and `(user_id, logged_at, deleted_at)` index.
  - Updated `TestDbTeardown` (`apps/api/src/test/test-db-teardown.ts`) to wipe `hydrationLog` cleanly.
- **Mobile SQLite Non-Destructive Upgrade (`apps/mobile/src/db/migrations.ts`)**:
  - Bumped `CURRENT_DB_VERSION = 4` (`21` core tables including `local_hydration_logs`); added `daily_water_target_ml`, `local_foods.micronutrients_json`, and `local_nutrition_logs.micronutrients_consumed_json`; verified `v1->v4`, `v2->v4`, and `v3->v4` non-destructive upgrades in `src/db/db.spec.ts`.

---

## 3. Full Verification Summary (`task-1320` & `task-1330`, All Gates Green Post-Edit)

- **Prisma & Docker PG17 (`harukaizen-db` `127.0.0.1:5433`)**:
  - `npx prisma generate` (`v7.10.0`): **PASS**
  - `npx prisma migrate deploy` (`6` migrations total): **PASS**
  - `npx prisma migrate diff --from-config-datasource --to-migrations ./prisma/migrations --exit-code`: **PASS (`0` drift)**
  - `npx tsx prisma/seed.ts`: **PASS (`2.071s`, `58` exercises, `10` certified foods, `100` CREA/INRAN foods verified idempotently)**
- **Static & Hygiene Gates**:
  - `npm run lint:no-disabled-tests`: **PASS (`0W / 0E` across `356` files)**
  - `npm run lint --workspace=api`: **PASS (`0W / 0E` across `170` files)**
  - `npm run lint --workspace=web`: **PASS (`0E / 0W`)**
  - `npm run lint --workspace=mobile`: **PASS (`0E / 0W`)**
  - `npx tsc --noEmit` (`apps/api/tsconfig.json`, `apps/web/tsconfig.json`, `apps/mobile/tsconfig.json`, `apps/mobile/tsconfig.test.json`): **PASS (`0` errors)**
  - `! rg -n "Math\.random\(" apps/mobile/src apps/mobile/app`: **PASS (`0` matches)**
- **Automated Test, Benchmark & Build Suites**:
  - **`@harukaizen/shared`** (`build` + `vitest`): **PASS — `8` files, `76 / 76` tests passed** (`health-hub` 3, `adaptive-tdee` 5, `timer-machine` 23, `expenditure` 17, `eligibility` 12, `day-type-targets` 4, `weight` 8, `experience-mode` 4)
  - **`apps/api`** (`nest build` + `vitest` vs live PG17 & Redis 7): **PASS — `42` files, `299 / 299` tests passed**
  - **`apps/api` HTTP E2E** (`test:e2e`): **PASS — `1` file (`test/app.e2e-spec.ts`), `7 / 7` flows passed (`8.38s`)**
  - **`apps/mobile`** (`vitest` + Android bundle): **PASS — `11` files, `93 / 93` tests passed**; `[FTS5 CREA Benchmark] queries=40 totalMs=14.33 avgMs=0.358`; `expo export --platform android --no-bytecode` **PASS (`1488` modules, `26` assets, exported `dist`)**
  - **`apps/web`** (`next build`): **PASS — `12 / 12` routes compiled cleanly**

---

## 4. Next Step

Proceed to **Sprint 6 (`M7`: Debug & Verify #2)** — math audit of Adaptive TDEE V2/V3 & CREA nutrition scaling, `0_init -> latest` Prisma & `v1 -> v4` SQLite migration replay checks, live Docker `docker-compose.local.yml` build/seed & Playwright Nutrition E2E (`SIMPLE` & `ADVANCED` modes), and final Block 2 report -> **User Checkpoint #2**.
