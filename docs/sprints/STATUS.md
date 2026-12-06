# HaruKaizen v1.0 — Live Sprint, Quality & Backlog Tracker

> **Active Execution Boundary**: **Sprint 0 + Block 1 (Sprints 1–3 -> User Checkpoint #1)**. Sprints 4–12 remain `PLANNED` until explicit User Checkpoint approvals.  
> **Master Blueprint**: [`docs/full-development-plan-objective.md`](../full-development-plan-objective.md)

---

## 1. Sprints 0–12 Master Status

| Sprint | Block | Type | Milestone | Scope Summary | Status | Log / Report |
|---|---|---|---|---|---|---|
| **Sprint 0** | Prep | Prep / Docs | `M0` | Consolidate `feat/docker-sync-parity` -> `main` (`25c7c46`), update `README*`/`ROADMAP`/`CONTRIBUTING`/`.gitignore`, create `full-development-plan-objective.md` & `docs/sprints/` | **`DONE`** | [`sprint-00.md`](sprint-00.md) |
| **Sprint 1** | Block 1 | Dev | `M1` | `experienceMode` (`Simple ↔ Avanzata`) across Shared/Prisma/API/Web/Mobile + `expo-sqlite` FTS5 core + `expo-secure-store` + `expo-dev-client` / `eas.json` | **`DONE`** | [`sprint-01.md`](sprint-01.md) |
| **Sprint 2** | Block 1 | Dev | `M2` | Zero-server Mobile Standalone mode (0 mocks) + Web -> Mobile QR Code Pairing + bidirectional merge + `ProgressMedia` / `@@unique([userId, clientSideId])` migration | `PLANNED` | `sprint-02.md` *(pending)* |
| **Sprint 3** | Block 1 | **Debug #1** | `M3` / `M4` | Zero ESLint/oxlint errors, close remaining `BUGS/` + `NEW-01..07`, fix CI `SHADOW_DATABASE_URL`, SQLite/Sync tests, API E2E + Playwright Web E2E vs Docker | `PLANNED` | `sprint-03-debug.md` *(pending)* |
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
| **Checkpoint #1** | End of Sprint 3 (`M4`) | Sprint 0 Consolidation + `Simple ↔ Avanzata` + Mobile Standalone (`expo-sqlite`/FTS5) + QR Pairing + Zero ESLint/BUGS + Docker API & Playwright E2E | `PENDING` |
| **Checkpoint #2** | End of Sprint 6 (`M7`) | Block 2 — Nutrition V2, Adaptive TDEE V2/V3, Hydration, Micronutrients `JSONB`, CREA/INRAN + Debug & Verify #2 | `PENDING` |
| **Checkpoint #3** | End of Sprint 9 (`M10`) | Block 3 — Gym Pro (Ghost/Overload/1RM/Plates/Warm-up), Supersets, MEV/MAV/MRV Heatmap + Maestro Mobile E2E + Debug & Verify #3 | `PENDING` |
| **Checkpoint #4** | End of Sprint 12 (`M13`) | Block 4 — Wearables, Caddy HTTPS, Admin/Restore, 2FA, MCP, Hybrid AI, GHCR/Play Store AAB + Full v1.0.0-rc1 Audit | `PENDING` |

---

## 3. Verified Live Baseline Counters (`feat/block-1-standalone-sync`, Post-Sprint 1)

### 3.1 `BUGS/` Audit & Regression Burndown

- **Original 104 Audited Bugs (`BUGS/INDEX.md`)**: **`95 / 104` closed** (`21 / 21 P0`, `65 / 65 P1`, `9 / 18 P2`), **`9 P2` open**:
  - `01b-01` (`apps/api/src/test/test-db-teardown.ts` incomplete fallback teardown)
  - `02b-10` (`apps/api/src/nutrition/meal-slots/meal-slots.service.ts` non-atomic default slots creation)
  - `02c-03` (`apps/api/src/nutrition/migrations/dedup-global-foods.migration.ts` non-atomic outer query/pre-commit counters)
  - `02c-04` (`apps/api/src/nutrition/migrations/run-dedup-migration.ts` `process.exit()` bypassing `$disconnect()`)
  - `03b-08` (`apps/api/src/ai/sandbox/ai-sandbox.service.ts` falsy coercion drops `0kg` & `restSeconds: 0`)
  - `03b-09` (`apps/api/src/ai/prompts/prompt-builder.service.ts` unused `isPlanGeneration` & skips docs > 30k chars)
  - `04-08` (`apps/web/components/auth/login-form.tsx` & `register-form.tsx` missing `!showSplash` redirect guard)
  - `04-10` (`apps/web/lib/altcha-solver.ts` & `apps/mobile/src/utils/altchaSolver.ts` non-UTF-8 `charCodeAt`/`btoa`)
  - `05b-10` (`apps/web/components/nutrition/CreateRecipeModal.tsx` un-debounced search, non-whitelisted `customFoodName`, no reset)
- **Newly Discovered Regressions on `bf8ff84` / `25c7c46`** (`5` open, `2` closed in Sprint 1):
  - **`NEW-01` (P0)**: `apps/api/src/nutrition/food/food.controller.ts` passes `req.user.id` (`undefined` because `JwtStrategy` returns `sub`), breaking user-scoped food creation (`POST /nutrition/food`), CoW, restore, and private reads.
  - **`NEW-02` (P1)**: `apps/mobile/app/(tabs)/index.tsx` & `profile.tsx` call `POST /auth/logout` without forwarding `refreshToken`, leaving Redis `auth:rt:${jti}` unrevoked.
  - **`NEW-03` (P1)**: `apps/mobile/app/(tabs)/workout.tsx` coerces `"80kg"` strings with `Number(...)` -> `NaN` when `weightTargetKg` is absent.
  - **`NEW-04` (P2 — FIXED Sprint 1)**: All 7 `Math.random()` ID generators across `apps/mobile` replaced with `expo-crypto` `randomUUID()` via `src/utils/uuid.ts`.
  - **`NEW-05` (P2)**: `schema.prisma` uses global `@unique clientSideId` on `Measurement`, `WorkoutLog`, `WorkoutLogSet`, `UserDocument`, omits `ProgressMedia.clientSideId`/`category`, and defaults `UserSettings.isDarkMode` to `true` (targeted Sprint 2).
  - **`NEW-06` (P2)**: Remaining Web ESLint errors (`70E/8W`), API `oxlint` warnings (`10W`), empty Web Playwright stubs, and starter API E2E stub (targeted Sprint 3).
  - **`NEW-07` (P2 — FIXED Sprint 1)**: `apps/mobile/app.json` updated to `userInterfaceStyle: "automatic"`, Washi `#F7F5F0` splash/icon, `expo-sqlite` FTS5 + `expo-secure-store` + `expo-notifications` + `expo-dev-client`, `expo-camera` `recordAudioAndroid: false`, and pruned `RECORD_AUDIO`/legacy storage permissions.

### 3.2 Lint & TypeScript Baseline

| Check / Workspace | Errors | Warnings | Notes |
|---|---:|---:|---|
| **Web ESLint** (`npm run lint --workspace=web`) | **70** | **8** | 78 total problems (improved `-5E` from `75E/8W`; Sprint 3 target: `0E/0W`) |
| **API `oxlint`** (`npm run lint --workspace=api`) | **0** | **10** | 157 files checked; 10 pre-existing `no-unused-vars` warnings (Sprint 3 target: `0E/0W`) |
| **Mobile ESLint** (`eslint-config-expo/flat` probe) | **13** | **9** | Unconfigured (`no eslint.config.js` committed yet; `-2W` via `syncTracer.ts` BOM removal & `api.ts` named `createAxios` import; `0E/0W` on newly authored Sprint 1 files and modified auth files `api.ts`, `authStore.ts`, `secureTokenStorage.ts`, `secureTokenStorage.spec.ts`, `api.spec.ts`, and `0` new diagnostics in modified files, with pre-existing diagnostics retained in 6 modified + 4 unmodified files; Sprint 3 target: commit config & `0E/0W`) |
| **No-Disabled-Tests** (`npm run lint:no-disabled-tests`) | **0** | **0** | 310 files checked (`vitest/no-disabled-tests`, `jest/no-disabled-tests`) |
| **Shared `tsc`** (`packages/shared/tsconfig.json`) | **0** | — | Clean |
| **API Build `tsc`** (`apps/api/tsconfig.build.json`) | **0** | — | Clean |
| **API Full `tsc`** (`apps/api/tsconfig.json`) | **22** | — | Solely in test files (`20x TS18048` in `conta-calorie-puro-integration.spec.ts`, `1x TS2554` `exercises.controller.spec.ts`, `1x TS2307` `test/app.e2e-spec.ts`; Sprint 3 target: `0`) |
| **Web `tsc`** (`apps/web/tsconfig.json`) | **0** | — | Clean |
| **Mobile `tsc`** (`apps/mobile/tsconfig.json` & `tsconfig.test.json`) | **0** | — | Both runtime and test configs clean (`0` errors) |

### 3.3 Test Suites & CI Pipeline Baseline

| Suite / Pipeline | Status | Verified Counts |
|---|---|---|
| **`@harukaizen/shared` (Vitest)** | **PASS** | **5 files, 64 / 64 passed** (`timer-machine` 23, `expenditure` 17, `eligibility` 12, `weight` 8, `experience-mode` 4) |
| **`apps/api` Full Vitest (Unit + Live Docker PG17)** | **PASS** | **37 files, 220 / 220 passed** (`33` unit files + `4` live DB integration suites: `conta-calorie-puro-integration` 15, `workout-plans.integration` 5, `set-type.integration` 4, `dedup-global-foods.migration` 1) |
| **`apps/api` E2E (`vitest.config.e2e.ts`)** | **STUB** | **1 starter stub** (`app.e2e-spec.ts`; real Docker E2E suite in Sprint 3) |
| **`apps/mobile` Vitest (`vitest.config.mts`)** | **PASS** | **6 files, 60 / 60 passed** (`db.spec.ts` 13, `experienceModeStore.spec.ts` 4, `offlineSyncQueue.spec.ts` 9, `secureTokenStorage.spec.ts` 24, `api.spec.ts` 9, `uuid.spec.ts` 1) |
| **Prisma Migrations (`harukaizen-db` PG17)** | **PASS** | **3 migrations** (`0_init`, `add_calorie_model_v2`, `20261205214113_add_experience_mode`), `0` drift |
| **Playwright Web E2E** | **STUB** | **0 specs** (`playwright.config.ts` & `e2e/smoke.spec.ts` are 0-byte files; Sprint 3) |
| **Maestro Mobile E2E** | **PLANNED** | **0 flows** (Sprint 9 & Sprint 12) |
| **GitHub Actions (`.github/workflows/ci.yml`)** | **FAILING** | Fails at `prisma migrate diff` (`P1001`: missing `SHADOW_DATABASE_URL` on port `5433` — fix scheduled Sprint 3) |
