# HaruKaizen v1.0 — Live Sprint, Quality & Backlog Tracker

> **Active Execution Boundary**: **Sprint 0 + Block 1 (Sprints 1–3 -> User Checkpoint #1) COMPLETE**. Sprints 4–12 remain `PLANNED` pending User Checkpoint #1 confirmation.  
> **Master Blueprint**: [`docs/full-development-plan-objective.md`](../full-development-plan-objective.md)

---

## 1. Sprints 0–12 Master Status

| Sprint | Block | Type | Milestone | Scope Summary | Status | Log / Report |
|---|---|---|---|---|---|---|
| **Sprint 0** | Prep | Prep / Docs | `M0` | Consolidate `feat/docker-sync-parity` -> `main` (`25c7c46`), update `README*`/`ROADMAP`/`CONTRIBUTING`/`.gitignore`, create `full-development-plan-objective.md` & `docs/sprints/` | **`DONE`** | [`sprint-00.md`](sprint-00.md) |
| **Sprint 1** | Block 1 | Dev | `M1` | `experienceMode` (`Simple ↔ Avanzata`) across Shared/Prisma/API/Web/Mobile + `expo-sqlite` FTS5 core + `expo-secure-store` + `expo-dev-client` / `eas.json` | **`DONE`** | [`sprint-01.md`](sprint-01.md) |
| **Sprint 2** | Block 1 | Dev | `M2` | Zero-server Mobile Standalone mode (0 mocks) + Web -> Mobile QR Code Pairing + bidirectional merge + `ProgressMedia` / `@@unique([userId, clientSideId])` migration | **`DONE`** | [`sprint-02.md`](sprint-02.md) |
| **Sprint 3** | Block 1 | **Debug #1** | `M3` / `M4` | Zero ESLint/oxlint/tsc errors, close remaining `BUGS/` + `NEW-01..07` (`104/104`), fix CI `SHADOW_DATABASE_URL`, prune dead Mobile code, API HTTP E2E + Playwright Web E2E vs live Docker | **`DONE`** | [`sprint-03-debug.md`](sprint-03-debug.md) |
| **Sprint 4** | Block 2 | Dev | `M5` | Nutrition V2 (2s fast logging: Favorites, Recents, Copy meal/day, AI) + Adaptive TDEE V2 + Workout/Rest Day V3 | `PLANNED` | `sprint-04.md` *(deferred)* |
| **Sprint 5** | Block 2 | Dev | `M6` | Nutrition Health Hub — Hydration tracking, ~18 Micronutrients (`JSONB`, `ADVANCED`), Italian CREA/INRAN catalog | `PLANNED` | `sprint-05.md` *(deferred)* |
| **Sprint 6** | Block 2 | **Debug #2** | `M7` | Math audit (TDEE V2/V3 & CREA), Prisma/SQLite migration upgrade tests, Playwright Nutrition (`Simple` & `Advanced`), FTS5 benchmark | `PLANNED` | `sprint-06-debug.md` *(deferred)* |
| **Sprint 7** | Block 3 | Dev | `M8` | Gym Pro — Inline last-session ghost + Progressive Overload, automatic 1RM & PR detection + charts, Plate Calculator & Warm-up | `PLANNED` | `sprint-07.md` *(deferred)* |
| **Sprint 8** | Block 3 | Dev | `M9` | Gym Analytics — Supersets/Circuits grouping (Web + Mobile) & Weekly Muscle Volume Heatmap (MEV/MAV/MRV) | `PLANNED` | `sprint-08.md` *(deferred)* |
| **Sprint 9** | Block 3 | **Debug #3** | `M10` | Live Logger/Timer/Superset stress tests, **Maestro YAML** Mobile E2E (airplane mode -> reconnect -> sync), Playwright Gym & Analytics | `PLANNED` | `sprint-09-debug.md` *(deferred)* |
| **Sprint 10** | Block 4 | Dev | `M11` | Wearables Bridge — On-device Google Health Connect (Android) + Apple HealthKit (iOS) standalone + Garmin/Open Wearables Docker bridge | `PLANNED` | `sprint-10.md` *(deferred)* |
| **Sprint 11** | Block 4 | Dev | `M12` | Docker Pro (`--profile proxy` Caddy HTTPS, Admin/System + `scripts/restore-db.sh`, 2FA TOTP, Token API + read-only MCP, Hybrid AI Coach, GHCR CI, Play Store AAB) | `PLANNED` | `sprint-11.md` *(deferred)* |
| **Sprint 12** | Block 4 | **Debug #4** | `M13` | Full 4-tier E2E pyramid (RC v1.0), `restore-db.sh` drill, OWASP audit, Light/Dark QA, final docs sync | `PLANNED` | `sprint-12-debug.md` *(deferred)* |

---

## 2. User Checkpoint Gates

| Checkpoint | Target Gate | Scope Delivered for Review | Status |
|---|---|---|---|
| **Checkpoint #1** | End of Sprint 3 (`M4`) | Sprint 0 Consolidation + `Simple ↔ Avanzata` + Mobile Standalone (`expo-sqlite`/FTS5) + QR Pairing + Zero ESLint/BUGS + Docker API & Playwright E2E (merged to `main`) | **`READY FOR USER REVIEW`** |
| **Checkpoint #2** | End of Sprint 6 (`M7`) | Block 2 — Nutrition V2, Adaptive TDEE V2/V3, Hydration, Micronutrients `JSONB`, CREA/INRAN + Debug & Verify #2 | `PENDING` |
| **Checkpoint #3** | End of Sprint 9 (`M10`) | Block 3 — Gym Pro (Ghost/Overload/1RM/Plates/Warm-up), Supersets, MEV/MAV/MRV Heatmap + Maestro Mobile E2E + Debug & Verify #3 | `PENDING` |
| **Checkpoint #4** | End of Sprint 12 (`M13`) | Block 4 — Wearables, Caddy HTTPS, Admin/Restore, 2FA, MCP, Hybrid AI, GHCR/Play Store AAB + Full v1.0.0-rc1 Audit | `PENDING` |

---

## 3. Verified Live Baseline Counters (`main` / `feat/block-1-standalone-sync`, Post-Sprint 3)

### 3.1 `BUGS/` Audit & Regression Burndown

- **Original 104 Audited Bugs (`BUGS/INDEX.md`)**: **`104 / 104` closed** (`21 / 21 P0`, `65 / 65 P1`, `18 / 18 P2`), **`0` open**.
  - Closed in Sprint 3 (`9 P2`): `01b-01` (`test-db-teardown.ts`), `02b-10` (`meal-slots.service.ts` advisory-locked init), `02c-03` (`dedup-global-foods.migration.ts` single `$transaction`), `02c-04` (`run-dedup-migration.ts` safe `process.exitCode` + `$disconnect`), `03b-08` (`ai-sandbox.service.ts` nullish `0kg`/`0s` + `.min(0)`), `03b-09` (`prompt-builder.service.ts` `isPlanGeneration` gate + 30k doc truncation), `03b-10` (verified `knowledge.service.ts` + `nest-cli.json` assets), `04-08` (`login-form.tsx`/`register-form.tsx` `!showSplash`), `04-09` (verified `altcha-challenge.tsx` abort/unmount guard), `04-10` (UTF-8 `TextEncoder` in Web `altcha-solver.ts` & Mobile `altchaSolver.ts`), `05b-10` (`CreateRecipeModal.tsx` debounce/abort, drop `customFoodName`, unmount reset, flow-contained dropdown).
- **Newly Discovered Regressions on `bf8ff84` / `25c7c46`**: **`7 / 7` closed**, **`0` open**:
  - **`NEW-01` (P0 — FIXED Sprint 3)**: `apps/api/src/nutrition/food/food.controller.ts` migrated from `req.user.id` (`undefined`) to `@CurrentUser() user: JwtPayload` (`user.sub`), backed by `food.controller.spec.ts` + HTTP E2E Flow 4.
  - **`NEW-02` (P1 — FIXED Sprint 2 & HARDENED Sprint 3)**: `apps/mobile/src/stores/authStore.ts` + `services/api.ts` revoke Redis RT via `POST /auth/logout` with `{ refreshToken }` before clearing local tokens and succeed offline (`authStore.spec.ts`).
  - **`NEW-03` (P1 — FIXED Sprint 2)**: `apps/mobile/app/(tabs)/workout.tsx` & `workoutRepository.ts` parse `"80kg"` via `parsePrescribedWeightKg`.
  - **`NEW-04` (P2 — FIXED Sprint 1)**: Zero `Math.random()` across Mobile (`expo-crypto` `randomUUID()` via `src/utils/uuid.ts`).
  - **`NEW-05` (P2 — FIXED Sprint 2)**: Formal migration `20261206231800_add_progress_media_sync_and_scoped_client_ids` scopes `clientSideId` per tenant (`@@unique([userId, clientSideId])`).
  - **`NEW-06` (P2 — FIXED Sprint 3)**: Zero lint/TS debt across API/Web/Mobile, dead Mobile components deleted (`FloatingRestPill.tsx`, `RestTimer.tsx`, `nutrition/BarcodeScannerModal.tsx`), live API E2E & Web Playwright suites active.
  - **`NEW-07` (P2 — FIXED Sprint 1)**: `apps/mobile/app.json` aligned to Expo 58, Washi `#F7F5F0` theme, `recordAudioAndroid: false`, and least-privilege permissions.

### 3.2 Lint & TypeScript Baseline

| Check / Workspace | Errors | Warnings | Notes |
|---|---:|---:|---|
| **Web ESLint** (`npm run lint --workspace=web`) | **0** | **0** | `eslint` v9 (`eslint-config-next`), includes `e2e/*.spec.ts` |
| **API `oxlint`** (`npm run lint --workspace=api`) | **0** | **0** | `161` files checked |
| **Mobile ESLint** (`npm run lint --workspace=mobile`) | **0** | **0** | Configured via `apps/mobile/eslint.config.js` (`eslint-config-expo/flat`) |
| **No-Disabled-Tests** (`npm run lint:no-disabled-tests`) | **0** | **0** | `331` files checked (`vitest/no-disabled-tests`, `jest/no-disabled-tests`) |
| **Shared `tsc`** (`packages/shared/tsconfig.json`) | **0** | — | Clean |
| **API Full `tsc`** (`apps/api/tsconfig.json`) | **0** | — | Source, unit, integration, and `test/app.e2e-spec.ts` all clean |
| **Web `tsc`** (`apps/web/tsconfig.json`) | **0** | — | Source + Playwright specs clean |
| **Mobile `tsc`** (`apps/mobile/tsconfig.json` & `tsconfig.test.json`) | **0** | — | Both runtime and Vitest configs clean |

### 3.3 Test Suites & CI Pipeline Baseline (`412` Passing Automated Tests)

| Suite / Pipeline | Status | Verified Counts & Evidence |
|---|---|---|
| **`@harukaizen/shared` (Vitest)** | **PASS** | **5 files, 64 / 64 passed** (`timer-machine` 23, `expenditure` 17, `eligibility` 12, `weight` 8, `experience-mode` 4) |
| **`apps/api` Full Vitest (Unit + PG17 Integration)** | **PASS** | **40 files, 250 / 250 passed** (includes `food.controller.spec` 3, `meal-slots.service.spec` 2, `sync.integration` 1, `conta-calorie-puro-integration` 15, `workout-plans.integration` 5, `set-type.integration` 4, `dedup-global-foods.migration` 2) |
| **`apps/api` HTTP E2E (`vitest.config.e2e.ts`)** | **PASS** | **1 file, 7 / 7 flows passed (`8.38s`)** against live Docker PG17 + Redis 7 (`health`, `auth/altcha/rt`, `pairing`, `food/NEW-01`, `settings`, `sync`, `gdpr`) |
| **`apps/mobile` Vitest (`vitest.config.mts`) & Bundle** | **PASS** | **11 files, 83 / 83 passed** (includes `authStore.spec` 3, `altchaSolver.spec` 5, `db.spec` 13, `repositories.spec` 6, `mergeSync.spec` 1, `secureTokenStorage.spec` 24, `api.spec` 9, `offlineSyncQueue.spec` 9, `pairingUri.spec` 8, `experienceModeStore.spec` 4, `uuid.spec` 1); Android Metro bundle `1478` modules, `26` assets |
| **Playwright Web E2E (`apps/web/playwright.config.ts`)** | **PASS** | **2 files, 8 / 8 specs passed (`34.2s`)** against live Docker `hk-web-local` + `hk-api-local` (`altcha-solver` 2 UTF-8 tests + `smoke` 6 end-to-end user journeys) |
| **Prisma Migrations (`harukaizen-db` PG17)** | **PASS** | **4 migrations**, `0` drift (`prisma migrate diff --exit-code`) |
| **Docker Local & Prod Parity** | **PASS** | `docker-compose.local.yml` (`postgres`, `redis`, `api`, `web`) all healthy; `docker-compose.prod.yml` rejects unset secrets and exposes 0 DB/Redis host ports |
| **Maestro Mobile E2E** | **PLANNED** | Deferred to Sprint 9 & Sprint 12 |
| **GitHub Actions (`.github/workflows/ci.yml`)** | **UPDATED** | Creates `harukaizen_shadow_db`, passes `SHADOW_DATABASE_URL`, runs all workspace lints/`tsc`/unit/Mobile/`api test:e2e`, Web/API builds, and Docker multi-stage builds (`main`, `develop`, `gym/**`, `feat/**`) |
