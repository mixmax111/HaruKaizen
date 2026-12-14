# Sprint 6 — Debug & Verify #2 (`M7` → User Checkpoint #2)

**Status**: `DONE`  
**Branch**: `feat/block-2-nutrition-v2-health-hub`  
**Scope**: Independent mathematical audit of Adaptive TDEE V2, Day Type V3 cycling, Hydration & 18-key Micronutrient / CREA scaling (`@harukaizen/shared`), PG17 fresh replay (`0_init -> 6 migrations`) & non-destructive `Block 1 -> Block 2` upgrade drills, SQLite `v1..v3 -> v4` upgrade & FTS5 `< 5 ms` benchmark verification, expanded Tier 2 API HTTP E2E (`8/8` flows) & Tier 3 live Docker `docker-compose.local.yml` Playwright Web E2E (`10/10` specs covering Nutrition in `SIMPLE` & `ADVANCED` modes), and `docker-compose.prod.yml` parity checks -> **User Checkpoint #2**.

---

## 1. Independent Math Audit Findings & Edge-Case Hardening

| File | Finding & Fix | Verification Coverage |
|---|---|---|
| `packages/shared/src/nutrition/micronutrients.ts` | Guarded `normalizeMicronutrients` against `null`, `undefined`, booleans (`true`/`false`), objects, and arrays prior to `Number(val)` coercion so dirty records such as `{ vitaminCMg: null }` do not coerce to `0` and falsely increment `trackedLogsCount`. | `health-hub.spec.ts` (`4` tests total) — asserts rejection of `null`/`undefined`/boolean/empty-string/array/object inputs, zero inflation of `trackedLogsCount`, exact linear scaling on `CREA-0050` (`37.5g`) and `CREA-0001` (`80g`), sequential ID & sodium parity across all `100` CREA items, full `18`-key catalog coverage, sodium thresholds (`1699` / `1700` / `2000` / `2001`), and LARN sex-specific RDI differences (`Fe`, `Vit C`, `Zn`). |
| `packages/shared/src/nutrition/day-type-targets.ts` | Added `parseStrictFiniteNumber` in `normalizeTargetModeSettings` so `null`, `boolean`, empty string, and non-numeric entries in `workoutDayCalorieDeltaPct`, `restDayCalorieDeltaPct`, `scheduledWorkoutDays`, and `activeAdaptiveTdeeKcal` cleanly fall back rather than coercing to `0`/`1`. | `day-type-targets.spec.ts` (`5` tests total) — verifies coercion safety, `WORKOUT_LOG > SCHEDULE > DEFAULT` precedence (including ISO Sunday `7` & `autoDetectFromWorkoutLogs: false`), balanced (`carbsModulationPriority: false`) vs carb-prioritized modulation with constant protein, low-carb fat/carbs safety floors, and special-group / unknown-DOB opt-out. |
| `packages/shared/src/nutrition/adaptive-tdee.ts` | Added `parseStrictFiniteNumber` on `weightKg` & daily `calories` and added calendar non-overflow verification (`parsed.toISOString().slice(0, 10) === datePart`) in `toUtcDateKey` so invalid dates such as `'2026-02-31'` are rejected instead of rolling over to `'2026-03-03'`. | `adaptive-tdee.spec.ts` (`6` tests total) — hand-verified gap-aware EWMA curve (`[80, 80.49, 79.31]` over 3d and 7d-clamped gaps), exact `7700 kcal/kg` regression + `0.35` prior blend (`2570`), invalid calendar dates & boolean coercion rejection, `MANUAL` non-overwrite (`calorieDeltaFromPrevious: 0`), confidence tiers (`LOW`/`MEDIUM`/`HIGH`), and absolute `1100`–`5500 kcal` bounds. |
| `packages/shared/src/nutrition/hydration.ts` | Applied `parseStrictFiniteNumber` to `customTargetMl`, `weightKg`, `workoutMinutesToday`, `targetMl`, and log `amountMl` so `true`/`null`/`''` never coerce into spurious milliliter entries or targets. | `health-hub.spec.ts` — verifies auto target clamps (`1500`–`4500 ml`), `50 ml` rounding (`65 kg -> 2300 ml`), workout bonus on missing weight (`2500 + 500 = 3000 ml`), out-of-range `customTargetMl` fallback, and coercion-safe summary aggregation. |

---

## 2. Database Migration Replay, Upgrade Safety & FTS5 Benchmark Drills

- **PostgreSQL 17 Fresh Replay (`0_init` -> `6` migrations, `harukaizen_replay_drill`)**:
  - Applied all `6` Prisma migrations from empty DB (`npx prisma migrate deploy` -> **PASS**); schema diff parity `prisma migrate diff --exit-code` -> **`0` drift**.
  - Idempotent CREA/INRAN seeding (`npx tsx prisma/seed.ts`): Run #1 completed in **`2.158s`** (`58` exercises, `10` certified foods, `100` CREA foods inserted); Run #2 completed in **`1.897s`** (`100` total, `0` inserted).
  - Verified row counts via `psql`: `exercises=58`, `crea_foods=100`, `certified_foods=10`.
- **PostgreSQL 17 Non-Destructive Upgrade Drill (`Block 1 (4)` -> `Block 2 (6)`, `harukaizen_upgrade_drill`)**:
  - Applied Block 1 migrations (`0_init` through `20261206231800_add_progress_media_sync_and_scoped_client_ids`), seeded legacy rows (`users`, `user_settings`, `food_items`, `nutrition_logs`), and executed `npx prisma migrate deploy` for Sprint 4 & Sprint 5.
  - Verified zero schema drift and 100% row survival (`users=1`, `settings=1,null_fields=1`, `foods=1,micros_null=1`, `logs=1,micros_null=1`, `new_tables=3`: `user_favorite_foods`, `adaptive_tdee_check_ins`, `hydration_logs`). Temporary drill DBs dropped cleanly.
- **Mobile SQLite `v1..v3 -> v4` Upgrades & Offline FTS5 Search Benchmark (`apps/mobile/src/db/db.spec.ts`)**:
  - Verified `CURRENT_DB_VERSION = 4` (`21` core tables), non-destructive `v1 -> v4`, `v2 -> v4`, and `v3 -> v4` upgrades preserving existing records, and `>= 100` seeded CREA/INRAN records offline.
  - **`[FTS5 CREA Benchmark]`**: `queries=40 totalMs=17.26 avgMs=0.432` (**`0.432 ms` average**, `> 11x` faster than the `< 5 ms` target).

---

## 3. Expanded E2E Suites, Live Docker Parity & CI Hardening

- **API HTTP E2E Expansion (`apps/api/test/app.e2e-spec.ts`)**:
  - Added **Flow 7** covering `CREA_INRAN` food search & ranking, Favorites CRUD lifecycle, Recents & `copy-day` (`micronutrientsConsumed` scaled to `1740 mg` Calcium & `975 mg` Sodium at `150g`), V3 Day Cycling + custom `2800 ml` hydration settings, Hydration POST/GET/DELETE, `/nutrition/summary` (`targets.dayType === 'WORKOUT'`, `hydration`, 18-key `micronutrients`), 8-day Adaptive TDEE check-in (`READY -> ACCEPT`), and bidirectional `SYNC` batch/pull parity; updated **Flow 8** GDPR export assertions (`hydrationLogs`, `favoriteFoods`, `adaptiveCheckIns`, `dailyWaterTargetMl`).
  - Result: **`1` file, `8 / 8` flows passed in `9.57s`** against live PG17 + Redis 7.
- **Playwright Web E2E Expansion (`apps/web/e2e/nutrition-health-hub.spec.ts`)**:
  - Added two opaque-box browser journeys covering **Test 1 (`SIMPLE`)** (strict micronutrient/CSV hiding, `+500 / +250 / Undo` hydration, CREA search & badge, favorite toggle + 1-click `+100g` log, Favorites `(1)` & Recents `(1)` verification, and `Copia giorno da ieri` on next day) and **Test 2 (`ADVANCED`)** (unlocking V3 cycling & `3000 ml` custom target, logging CREA Salmone, asserting 18 Micronutrients / `Vitamine (10)` / `Minerali (8)` filter tabs / `Fonte CREA` attribution, Adaptive TDEE card, and immediate hiding when returning to `Semplice`), asserting zero page/console errors and zero HTTP `5xx`.
  - Result against live `docker-compose.local.yml` (`http://127.0.0.1:3000`): **`3` files, `10 / 10` Playwright specs passed in `52.2s`** (`altcha-solver.spec.ts` 2, `nutrition-health-hub.spec.ts` 2, `smoke.spec.ts` 6).
- **Docker Local Build/Seed & Production Parity**:
  - Built & booted full `docker-compose.local.yml` (`hk-postgres-local`, `hk-redis-local`, `hk-api-local`, `hk-web-local` all `healthy`); verified `docker-entrypoint.sh` ran all `6` migrations and seeded `100` CREA/INRAN items (`crea_in_docker=100`), `10` certified foods, and `58` exercises cleanly inside the Alpine runner.
  - Verified `docker-compose.prod.yml config` interpolation and strict zero-host-port isolation for `postgres`, `redis`, and `db-backup`.
- **CI Seed Verification (`.github/workflows/ci.yml`)**:
  - Added idempotent double-execution of `npx tsx prisma/seed.ts` after `@harukaizen/shared` build.

---

## 4. Final Post-Edit Full Verification Summary (`task-1511`, All Gates Green)

- **Hygiene & Prisma**: `! test -f LICENSE` (**PASS**); `npx prisma generate` (**PASS**); `npx prisma migrate deploy` (`6` migrations, **PASS**); `npx prisma migrate diff --exit-code` (**PASS, `0` drift**); `npx tsx prisma/seed.ts` (**PASS**).
- **Static Lints & `tsc`**:
  - `npm run lint:no-disabled-tests`: **`0W / 0E`** (`357` files)
  - `npm run lint --workspace=api`: **`0W / 0E`** (`170` files)
  - `npm run lint --workspace=web`: **`0E / 0W`**
  - `npm run lint --workspace=mobile`: **`0E / 0W`**
  - `npx tsc --noEmit` across `packages/shared`, `apps/api`, `apps/web`, `apps/mobile` (`tsconfig.json` & `tsconfig.test.json`): **`0` errors**
  - `! rg -n "Math\.random\(" apps/mobile/src apps/mobile/app`: **`0` matches**
- **Automated Test & Build Suites**:
  - **`@harukaizen/shared`**: **`8` files, `79 / 79` tests passed**
  - **`apps/api` Unit & PG17 Integration**: **`42` files, `299 / 299` tests passed** (`nest build` OK)
  - **`apps/api` HTTP E2E**: **`1` file, `8 / 8` flows passed (`9.57s`)**
  - **`apps/mobile` Vitest & Bundle**: **`11` files, `93 / 93` tests passed** (`[FTS5 CREA Benchmark] avgMs=0.432`); Android Metro export **`1488` modules, `26` assets**
  - **`apps/web` Production Build & Playwright E2E**: `next build` **`12 / 12` routes**; Playwright **`3` files, `10 / 10` passed (`52.2s`)**

---

## 5. Checkpoint #2 Decision Gate

Block 2 (`Sprints 4–6`: Nutrition V2 2s Fast Logging, Adaptive TDEE V2, Workout/Rest Day V3 Cycling, Hydration, 18 Micronutrients `JSONB` gated to `ADVANCED`, Italian CREA/INRAN 100-food catalog, and full Debug & Verify #2) is **complete and ready for User Checkpoint #2 review**.

**Next Milestone (Paused Pending User Approval)**: Fast-forward merge `feat/block-2-nutrition-v2-health-hub` into `main` and proceed to **Block 3 (Sprints 7–9: Gym Pro — Ghost Sets, Progressive Overload, 1RM/PRs, Plate Calculator, Warm-up, Supersets/Circuits & MEV/MAV/MRV Heatmap)**.
