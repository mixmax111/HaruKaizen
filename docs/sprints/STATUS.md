# HaruKaizen v1.0 — Live Sprint, Quality & Backlog Tracker

> **Active Execution Boundary**: **Sprints 8, 9, and 10 (`M9`, `M10`, `M11`) DONE & pushed to `main`; Checkpoint #3 PASSED; Block 4 active (Sprint 11 `M12`: Docker Pro / Caddy / 2FA / MCP next)**.  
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
| **Sprint 6** | Block 2 | **Debug #2** | `M7` | Math audit & edge-case fixes (`TDEE V2/V3`, `CREA`, `Hydration`), PG17 `0_init->6` & `Block 1->2` upgrade drills, SQLite `v1..3->v4` + FTS5 benchmark (`0.432ms`), API `8/8` & Playwright `10/10` Nutrition (`Simple` & `Advanced`) E2E | **`DONE`** | [`sprint-06-debug.md`](sprint-06-debug.md) |
| **Sprint 7** | Block 3 | Dev | `M8` | Gym Pro — Inline last-session ghost + Progressive Overload, automatic 1RM & PR detection + charts, Plate Calculator & Warm-up (`Prisma #7`, `SQLite v5`) + local dev build hooks / React 19 theme fix | **`DONE`** | [`sprint-07.md`](sprint-07.md) |
| **Sprint 8** | Block 3 | Dev | `M9` | Gym Analytics — Supersets/Circuits grouping (Web + Mobile) & Weekly Muscle Volume Heatmap (MEV/MAV/MRV) (`Prisma #8`, `SQLite v6`) | **`DONE`** | [`sprint-08.md`](sprint-08.md) |
| **Sprint 9** | Block 3 | **Debug #3** | `M10` | Live Logger/Timer/Superset stress tests (`60`-op offline chunk recovery), **Maestro YAML** flows (`01..04`) + `verify:maestro-ids` + manual CI workflow, live Playwright **`11/11`** (zero `waitForTimeout`, fixed `/workouts` auth mount race) | **`DONE`** | [`sprint-09-debug.md`](sprint-09-debug.md) |
| **Sprint 10** | Block 4 | Dev | `M11` | Wearables Bridge — On-device Google Health Connect (Android) + Apple HealthKit (iOS) standalone + NestJS `WearablesModule` (`rawBody` HMAC-SHA256, CSV/JSON/XXE-safe TCX, cursor sync, `/wearables`, Anti-Double-Counting, `Prisma #9`, `SQLite v7`) | **`DONE`** | [`sprint-10.md`](sprint-10.md) |
| **Sprint 11** | Block 4 | Dev | `M12` | Docker Pro (`--profile proxy` Caddy HTTPS, Admin/System + `scripts/restore-db.sh`, 2FA TOTP, Token API + read-only MCP, Hybrid AI Coach, GHCR CI, Play Store AAB) | `PLANNED` | `sprint-11.md` *(deferred)* |
| **Sprint 12** | Block 4 | **Debug #4** | `M13` | Full 4-tier E2E pyramid (RC v1.0), `restore-db.sh` drill, OWASP audit, Light/Dark QA, final docs sync | `PLANNED` | `sprint-12-debug.md` *(deferred)* |

---

## 2. User Checkpoint Gates

| Checkpoint | Target Gate | Scope Delivered for Review | Status |
|---|---|---|---|
| **Checkpoint #1** | End of Sprint 3 (`M4`) | Sprint 0 Consolidation + `Simple ↔ Avanzata` + Mobile Standalone (`expo-sqlite`/FTS5) + QR Pairing + Zero ESLint/BUGS + Docker API & Playwright E2E (merged to `main` @ `6cca3e0`) | **`APPROVED & MERGED`** |
| **Checkpoint #2** | End of Sprint 6 (`M7`) | Block 2 — Nutrition V2, Adaptive TDEE V2/V3, Hydration, 18 Micronutrients `JSONB`, CREA/INRAN 100-food catalog + Math Audit + PG17/SQLite Upgrade Drills + Live Docker Playwright & API E2E (`10/10` + `8/8`) (merged to `main` @ `4b508e5`) | **`APPROVED & MERGED`** |
| **Checkpoint #3** | End of Sprint 9 (`M10`) | Block 3 — Gym Pro (Ghost/Overload/1RM/Plates/Warm-up), Supersets, MEV/MAV/MRV Heatmap + Maestro Mobile E2E (`4/4` static verified) + Live Playwright (`11/11`) + Debug & Verify #3 | **`PASSED`** |
| **Checkpoint #4** | End of Sprint 12 (`M13`) | Block 4 — Wearables (`M11` DONE), Caddy HTTPS, Admin/Restore, 2FA, MCP, Hybrid AI, GHCR/Play Store AAB + Full v1.0.0-rc1 Audit | `PENDING` |

---

## 3. Verified Live Baseline Counters (`main`, Post-Sprint 10)

### 3.1 `BUGS/` Audit & Regression Burndown

- **Original 104 Audited Bugs (`BUGS/INDEX.md`)**: **`104 / 104` closed** (`21 / 21 P0`, `65 / 65 P1`, `18 / 18 P2`), **`0` open**.
- **Newly Discovered Regressions on `bf8ff84` / `25c7c46`**: **`7 / 7` closed**, **`0` open**.
- **Sprint 6 Math Audit Hardening**: **`4 / 4`** type-coercion & calendar-overflow edge cases fixed cleanly across `@harukaizen/shared`.
- **Sprint 7 Dev DX & Runtime Fixes**: Auto-built `@harukaizen/shared` + `prisma generate` pre-hooks across root/API/Web scripts, removed React 19 inline `<script>` in Web `RootLayout` (`useInsertionEffect` in `ThemeProvider`), and hardened `ExperienceModeProvider` enum reads.
- **Sprint 8 Stabilization**: Dual camelCase/snake_case heatmap DTO aliases, Web `sessionStorage` rest timer persistence, Mobile `AppState` rest recovery, and zero-warning React 19 / Expo lint fixes.
- **Sprint 9 Debug #3 Hardening**: Per-chunk `offlineSyncQueue.ts` reconciliation + `retryCount` double-bump fix, Web `/workouts` & `/workouts/live` `authLoading` mount guard eliminating transient 401 console errors, removed `waitForTimeout(400)` from `smoke.spec.ts`.
- **Sprint 10 Stabilization**: Fixed `WearablesController` (`UploadedFileDto` + `user.sub`), `wearables-parser.ts` ISO wake-day timezone conversion, nested `DailyBiometricCardSnapshot` alignment across API E2E/Mobile/Web, and Web `/wearables` `react-hooks/set-state-in-effect`.

### 3.2 Lint & TypeScript Baseline

| Check / Workspace | Errors | Warnings | Notes |
|---|---:|---:|---|
| **Web ESLint** (`npm run lint --workspace=web`) | **0** | **0** | `eslint` v9 (`eslint-config-next`), includes `/wearables` & `e2e/*.spec.ts` |
| **API `oxlint`** (`npm run lint --workspace=api`) | **0** | **0** | Clean after Sprint 10 `WearablesModule` |
| **Mobile ESLint** (`npm run lint --workspace=mobile`) | **0** | **0** | Configured via `apps/mobile/eslint.config.js` (`eslint-config-expo/flat`) |
| **No-Disabled-Tests** (`npm run lint:no-disabled-tests`) | **0** | **0** | `402` files, zero skipped/disabled tests |
| **Maestro ID Verifier** (`npm run verify:maestro-ids`) | **0** | **0** | `91` mobile files (`64` static, `14` templates), `4/4` flows, `68` refs, `0` missing |
| **Shared `tsc`** (`packages/shared/tsconfig.json`) | **0** | — | Clean (`npm run build --workspace=@harukaizen/shared`) |
| **API Full `tsc`** (`apps/api/tsconfig.json`) | **0** | — | Source, unit, integration, and `test/app.e2e-spec.ts` all clean |
| **Web `tsc`** (`apps/web/tsconfig.json`) | **0** | — | Source + `/wearables` + Playwright specs clean |
| **Mobile `tsc`** (`apps/mobile/tsconfig.json` & `tsconfig.test.json`) | **0** | — | Both runtime and Vitest configs clean |

### 3.3 Test Suites & CI Pipeline Baseline

| Suite / Pipeline | Status | Verified Counts & Evidence |
|---|---|---|
| **`@harukaizen/shared` (Vitest)** | **PASS** | **13 files, 131 / 131 passed** (incl. `wearables.spec.ts` 6/6) |
| **`apps/api` Full Vitest (Unit + PG17 Integration)** | **PASS** | **46 files, 346 / 346 passed** |
| **`apps/api` HTTP E2E (`vitest.config.e2e.ts`)** | **PASS** | **1 file, 10 / 10 flows passed** (incl. Flow 10 Wearables Bridge & Flow 8 GDPR) |
| **`apps/mobile` Vitest (`vitest.config.mts`) & Bundle** | **PASS** | **13 files, 114 / 114 passed** (incl. `healthSyncService.spec.ts` 5/5 & SQLite `v1..v6→v7`); Android Metro bundle `1506` modules (`2.8MB`) |
| **`apps/web` Production Build (`next build`)** | **PASS** | **13 / 13 routes** compiled cleanly (Turbopack, incl. `/wearables`) |
| **Playwright Web E2E (`apps/web/playwright.config.ts`)** | **PASS** *(Sprint 9)* | **4 files, 11 / 11 passed (`1.3m`)**, `0` `waitForTimeout`, `trace: 'retain-on-failure'` |
| **Prisma Migrations (PG17)** | **PASS** | **9 migrations** (`20261225190000_sprint10_wearables_and_biometrics`), `0` drift |
| **Maestro Mobile E2E** | **READY (MANUAL CI)** | Flows `01..04` + `verify:maestro-ids` (`4/4` PASS) + `.github/workflows/maestro-e2e.yml` (`workflow_dispatch`) |
| **GitHub Actions (`.github/workflows/ci.yml`)** | **UPDATED** | Adds `npm run verify:maestro-ids` gate |
