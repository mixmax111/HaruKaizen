# HaruKaizen v1.0 — Live Sprint, Quality & Backlog Tracker

> **Active Execution Boundary**: **Sprint 0 + Block 1 (`main` @ `6cca3e0`) COMPLETE; Block 2 in progress (Sprint 4 & Sprint 5 `DONE` -> next Sprint 6 `Debug #2` -> User Checkpoint #2)**.  
> **Master Blueprint**: [`docs/full-development-plan-objective.md`](../full-development-plan-objective.md)

---

## 1. Sprints 0–12 Master Status

| Sprint | Block | Type | Milestone | Scope Summary | Status | Log / Report |
|---|---|---|---|---|---|---|
| **Sprint 0** | Prep | Prep / Docs | `M0` | Consolidate `feat/docker-sync-parity` -> `main` (`25c7c46`), update `README*`/`ROADMAP`/`CONTRIBUTING`/`.gitignore`, create `full-development-plan-objective.md` & `docs/sprints/` | **`DONE`** | [`sprint-00.md`](sprint-00.md) |
| **Sprint 1** | Block 1 | Dev | `M1` | `experienceMode` (`Simple ↔ Avanzata`) across Shared/Prisma/API/Web/Mobile + `expo-sqlite` FTS5 core + `expo-secure-store` + `expo-dev-client` / `eas.json` | **`DONE`** | [`sprint-01.md`](sprint-01.md) |
| **Sprint 2** | Block 1 | Dev | `M2` | Zero-server Mobile Standalone mode (0 mocks) + Web -> Mobile QR Code Pairing + bidirectional merge + `ProgressMedia` / `@@unique([userId, clientSideId])` migration | **`DONE`** | [`sprint-02.md`](sprint-02.md) |
| **Sprint 3** | Block 1 | **Debug #1** | `M3` / `M4` | Zero ESLint/oxlint/tsc errors, close remaining `BUGS/` + `NEW-01..07` (`104/104`), fix CI `SHADOW_DATABASE_URL`, prune dead Mobile code, API HTTP E2E + Playwright Web E2E vs live Docker | **`DONE`** | [`sprint-03-debug.md`](sprint-03-debug.md) |
| **Sprint 4** | Block 2 | Dev | `M5` | Nutrition V2 (2s fast logging: Favorites, Recents, Copy meal/day, AI) + Adaptive TDEE V2 + Workout/Rest Day V3 (`Prisma #5`, `SQLite v3`) | **`DONE`** | [`sprint-04.md`](sprint-04.md) |
| **Sprint 5** | Block 2 | Dev | `M6` | Nutrition Health Hub — Hydration tracking, 18 Micronutrients (`JSONB`, `ADVANCED`), Italian CREA/INRAN 100-food catalog (`Prisma #6`, `SQLite v4`) | **`DONE`** | [`sprint-05.md`](sprint-05.md) |
| **Sprint 6** | Block 2 | **Debug #2** | `M7` | Math audit (TDEE V2/V3 & CREA), Prisma/SQLite migration upgrade tests, Playwright Nutrition (`Simple` & `Advanced`), FTS5 benchmark | `PLANNED` | `sprint-06-debug.md` *(next)* |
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
| **Checkpoint #1** | End of Sprint 3 (`M4`) | Sprint 0 Consolidation + `Simple ↔ Avanzata` + Mobile Standalone (`expo-sqlite`/FTS5) + QR Pairing + Zero ESLint/BUGS + Docker API & Playwright E2E (merged to `main` @ `6cca3e0`) | **`APPROVED & MERGED`** |
| **Checkpoint #2** | End of Sprint 6 (`M7`) | Block 2 — Nutrition V2, Adaptive TDEE V2/V3, Hydration, 18 Micronutrients `JSONB`, CREA/INRAN + Debug & Verify #2 | `IN_PROGRESS` |
| **Checkpoint #3** | End of Sprint 9 (`M10`) | Block 3 — Gym Pro (Ghost/Overload/1RM/Plates/Warm-up), Supersets, MEV/MAV/MRV Heatmap + Maestro Mobile E2E + Debug & Verify #3 | `PENDING` |
| **Checkpoint #4** | End of Sprint 12 (`M13`) | Block 4 — Wearables, Caddy HTTPS, Admin/Restore, 2FA, MCP, Hybrid AI, GHCR/Play Store AAB + Full v1.0.0-rc1 Audit | `PENDING` |

---

## 3. Verified Live Baseline Counters (`feat/block-2-nutrition-v2-health-hub`, Post-Sprint 5)

### 3.1 `BUGS/` Audit & Regression Burndown

- **Original 104 Audited Bugs (`BUGS/INDEX.md`)**: **`104 / 104` closed** (`21 / 21 P0`, `65 / 65 P1`, `18 / 18 P2`), **`0` open**.
- **Newly Discovered Regressions on `bf8ff84` / `25c7c46`**: **`7 / 7` closed**, **`0` open**.

### 3.2 Lint & TypeScript Baseline

| Check / Workspace | Errors | Warnings | Notes |
|---|---:|---:|---|
| **Web ESLint** (`npm run lint --workspace=web`) | **0** | **0** | `eslint` v9 (`eslint-config-next`), includes `e2e/*.spec.ts` |
| **API `oxlint`** (`npm run lint --workspace=api`) | **0** | **0** | `170` files checked (`96` rules) |
| **Mobile ESLint** (`npm run lint --workspace=mobile`) | **0** | **0** | Configured via `apps/mobile/eslint.config.js` (`eslint-config-expo/flat`) |
| **No-Disabled-Tests** (`npm run lint:no-disabled-tests`) | **0** | **0** | `356` files checked (`vitest/no-disabled-tests`, `jest/no-disabled-tests`) |
| **Shared `tsc`** (`packages/shared/tsconfig.json`) | **0** | — | Clean (`npm run build --workspace=@harukaizen/shared`) |
| **API Full `tsc`** (`apps/api/tsconfig.json`) | **0** | — | Source, unit, integration, and `test/app.e2e-spec.ts` all clean |
| **Web `tsc`** (`apps/web/tsconfig.json`) | **0** | — | Source + Playwright specs clean |
| **Mobile `tsc`** (`apps/mobile/tsconfig.json` & `tsconfig.test.json`) | **0** | — | Both runtime and Vitest configs clean |

### 3.3 Test Suites & CI Pipeline Baseline

| Suite / Pipeline | Status | Verified Counts & Evidence |
|---|---|---|
| **`@harukaizen/shared` (Vitest)** | **PASS** | **8 files, 76 / 76 passed** (adds `health-hub.spec.ts` 3 covering Hydration, 18 Micronutrients & CREA-0001..0100 catalog) |
| **`apps/api` Full Vitest (Unit + PG17 Integration)** | **PASS** | **42 files, 299 / 299 passed** (adds `hydration.service.spec.ts` 11, expanded `nutrition-logs`, `food-aggregator`, `settings`, `sync`, `users`, `conta-calorie-puro-integration`) |
| **`apps/api` HTTP E2E (`vitest.config.e2e.ts`)** | **PASS** | **1 file, 7 / 7 flows passed (`8.38s`)** against live PG17 + Redis 7 |
| **`apps/mobile` Vitest (`vitest.config.mts`) & Bundle** | **PASS** | **11 files, 93 / 93 passed** (SQLite `v4`, `21` tables, `v1/v2/v3->v4` upgrades; FTS5 CREA avg `0.358 ms`); Android Metro bundle `1488` modules, `26` assets |
| **Playwright Web E2E (`apps/web/playwright.config.ts`)** | **PASS (Sprint 3)** | **2 files, 8 / 8 specs** (live Docker Web+API E2E expansion for Nutrition V2/V3/Health Hub scheduled in Sprint 6 Debug #2) |
| **Prisma Migrations (`harukaizen-db` PG17)** | **PASS** | **6 migrations** (added `20261214040000_sprint5_hydration_micronutrients_crea`), `0` drift (`prisma migrate diff --exit-code`), idempotent seed (`2.071s`) |
| **Docker Local & Prod Parity** | **PASS (Sprint 3)** | Full 4-container re-build & Nutrition E2E verification scheduled in Sprint 6 Debug #2 |
| **Maestro Mobile E2E** | **PLANNED** | Deferred to Sprint 9 & Sprint 12 |
| **GitHub Actions (`.github/workflows/ci.yml`)** | **UPDATED** | Creates `harukaizen_shadow_db`, passes `SHADOW_DATABASE_URL`, runs all workspace lints/`tsc`/unit/Mobile/`api test:e2e`, Web/API builds, and Docker multi-stage builds (`main`, `develop`, `gym/**`, `feat/**`) |
