# HaruKaizen — Full Development Plan & Final Objective

> **Version**: v1.0.0-rc1 (`Sprints 0–12 + Release Polish` Complete)  
> **Consolidated Baseline**: `main` @ `f5711f7` (+ Release Polish & `v1.0.0-rc1` tag)  
> **Execution Status**: **ALL Sprints 0–12 (`M0`–`M13`) `DONE`, Checkpoints #1–#4 `PASSED`**. GA (`v1.0.0`) promotion awaits manual `rc1` verification & external clinical review (`3.4`).  
> **Live Tracker**: [`docs/sprints/STATUS.md`](sprints/STATUS.md) · **Latest Debug Log**: [`docs/sprints/sprint-12-debug.md`](sprints/sprint-12-debug.md)

---

## 1. Final v1.0 Vision ("MacroFactor + Hevy + Health Hub" Self-Hosted & Zen)

HaruKaizen v1.0 unifies three categories—adaptive evidence-based nutrition (**MacroFactor-grade**), structured strength progression (**Hevy-grade**), and holistic biometric tracking (**Cronometer + Open Wearables Health Hub**)—into a calm, privacy-respecting, self-hostable platform with zero commercial lock-in.

### 1.1 Core Product Pillars & User-Approved Specifications

1. **100% Free Forever (Zero Paywalls, Zero Ads, Zero Tracking)**
   - Every core capability, advanced analytics tool, wearable integration, and BYOK AI feature is free for all users forever.
   - Zero subscription gates, feature locks, or third-party ad/telemetry SDKs.

2. **Dual UX Complexity Switch (`experienceMode: SIMPLE | ADVANCED` — `Simple ↔ Avanzata`)**
   - Default mode: **`SIMPLE`**, providing a calm, uncluttered Play Store-friendly daily flow (calorie/macro bars, 2-second meal logging, barcode scan, simple weight chart, clean workout checklist + rest timer, concise coach message).
   - **`ADVANCED`** unlocks the complete pro suite: manual physiological macro/TDEE knobs (`AUTO`/`MANUAL`, `ACTIVE` burned-calorie recovery %, deficit/surplus %, g/kg protein, fat %), ~18 micronutrients, RPE & `SetType` (`WARMUP`, `DROPSET`, `FAILURE`), biomechanical net/gross kcal metrics, MEV/MAV/MRV muscle volume heatmap, Plate Calculator & Warm-up generator, AI Sandbox drafts, Semi-RAG PDF documents, custom BYOK provider endpoints, CSV/XLSX/JSON portability, Sync queue diagnostics, and Docker server pairing/developer controls.
   - Freely toggleable in 1 tap at any time on Web and Mobile (`experienceMode` is a **pure UX presentation switch**: downgrading `ADVANCED` -> `SIMPLE` hides advanced controls calmly without deleting or mutating stored data).

3. **Mobile-First & Standalone Play Store Architecture (Zero Server Required)**
   - Built on **local-first `expo-sqlite` + FTS5** and **Expo Dev Build / EAS `.aab`**, so users installing from Google Play Store can run the full app **100% standalone on-device** with zero PC, NAS, or Docker server required (onboard immediately, log workouts/nutrition/recipes/weight/local progress photos, run on-device wearables sync, and optionally use direct BYOK AI).
   - Connecting to a self-hosted home PC/NAS/VPS Docker server (via **Web -> Mobile QR Code Pairing** or manual LAN/HTTPS URL) is an **optional upgrade** that unlocks bidirectional **PUSH + PULL** merge with PostgreSQL 17, the Web dashboard, Semi-RAG PDF knowledge processing, server-side wearable webhooks, and automated DB backups.

4. **Nutrition V2/V3 & Health Hub**
   - **2-Second Fast Logging**: Favorites, Recents, Copy Meal / Copy Day, streamlined AI text + photo estimation (EXIF-stripped), direct Open Food Facts lookup, and instant offline SQLite FTS5 search.
   - **Adaptive TDEE V2 & Workout/Rest Day V3**: Exponential moving weight trend + intake regression + weekly adaptive target check-ins in `@harukaizen/shared`, plus differentiated calorie/carb targets for training vs rest days.
   - **Health Hub**: Hydration logging & targets, **~18 key micronutrients stored in `JSONB`** (with Progressive Disclosure in `ADVANCED` mode), and the **Italian CREA / INRAN open food catalog** indexed in both PostgreSQL and SQLite FTS5.

5. **Gym Pro & Progression Analytics**
   - **Inline Last-Session Ghost & Progressive Overload**: Previous session weight/reps/RPE displayed inline per set plus live progression recommendations.
   - **Automatic 1RM, PR Detection & Charts**: Epley/Brzycki estimated 1RM tracking, PR badges, and per-exercise progression charts.
   - **Plate Calculator & Warm-up Generator**: Barbell plate breakdown and automated warm-up ramp sets.
   - **Supersets / Circuits & Volume Heatmap**: Superset/circuit grouping across Web, Mobile, Prisma, and Sync, plus Weekly Muscle Volume Heatmap calibrated against **MEV / MAV / MRV** landmarks.

6. **Wearables Bridge & Hybrid AI + MCP**
   - **On-Device Wearables**: Native **Google Health Connect** (Android) and **Apple HealthKit** (iOS) syncing steps, sleep, resting HR, HRV, and smart-scale weight — working seamlessly in Standalone mode too.
   - **Server Wearables**: Garmin / Open Wearables webhook and file import on Docker with full Sync parity.
   - **Hybrid AI Coach**: Direct BYOK on Mobile Standalone or Semi-RAG-enriched weekly/on-demand coaching on Docker, plus **Personal API Tokens** and a **read-only MCP Server** on Docker for external AI assistants.

7. **Docker Self-Hosted Pro & Release Engineering**
   - Optional **`--profile proxy`** with **Caddy automatic HTTPS** in `docker-compose.prod.yml`.
   - Web **Admin / System Dashboard** (live Postgres/Redis health, backup inspection) + tested **`scripts/restore-db.sh`**.
   - Optional **2FA TOTP** account security.
   - **GitHub Actions CI/CD** publishing multi-stage Docker images to **GHCR (`ghcr.io`)** and production **EAS `.aab`** release configuration for Google Play Store.

8. **Medical Guardrails & Legal Posture**
   - Strict clinical safety protections remain hard invariants across every sprint (minor `< 18`, pregnancy, lactation, unknown age/weight blocking automated calorie estimates; 1200/1500 kcal floors; explicit medical disclaimer).
   - **License**: **PolyForm Noncommercial License 1.0.0** — see root [`LICENSE`](../LICENSE) (`Copyright 2026 HaruKaizen Authors (mixmax111)`). Commercial licensing inquiries via `https://github.com/mixmax111` / GitHub Issues.

---

## 2. Verified Current Baseline (`main` @ `25c7c46` / `bf8ff84`)

### 2.1 Technology Stack & Monorepo Versions

| Workspace | Stack & Verified Versions | Role |
|---|---|---|
| **Root Monorepo** | Node `v22.23.5`, npm workspaces (`.npmrc`: `legacy-peer-deps=true`), Prisma `^7.0.0`, `@prisma/adapter-pg ^7.10.0`, root `zod ^4.1.8` (`4.6.5` installed) | Shared orchestration, root `schema.prisma`, formal `prisma/migrations/`, `prisma/seed.ts` |
| **`packages/shared`** | `@harukaizen/shared` (TypeScript `^6.0.2`, 0 runtime dependencies) | Pure deterministic domain engines: TDEE, calorie balance, recipe calculator, biomechanical gym expenditure, timer state machine, eligibility, weight resolution, enums |
| **`apps/api`** | NestJS `12.0.1`, Prisma 7, PostgreSQL `17-alpine`, Redis `7-alpine` (`ioredis ^6.0.0`), `zod ^3.25.74` (`3.25.76` installed), Vercel `ai ^7.0.127`, `oxlint ^1.58.0`, `vitest ^4.1.2` | `/api/v1` REST API, Helmet, strict RFC1918/loopback/WEB_ORIGIN CORS, global `ValidationPipe`, Redis `ThrottlerGuard`, JWT + ALTCHA + Redis RT rotation, AES-256-GCM BYOK, Sync Batch + Pull |
| **`apps/web`** | Next.js `16.3.8` (App Router + Turbopack + `output: "standalone"`), React `19.2.8`, Tailwind `3.4.19`, TanStack Query `^5.104.1`, Recharts `^3.10.1`, `@playwright/test ^1.63.0` | Soft & Zen Light/Dark dashboard, `/api/v1/[...path]` reverse proxy, `/register` initial weight, `WorkoutPlanBuilderModal`, live gym logger, nutrition/recipes/CoW, `/progress`, `/insights`, CSV/XLSX/JSON |
| **`apps/mobile`** | Expo SDK `~58.1.1`, React Native `0.88.1`, React `19.3.0`, Expo Router `~58.0.34`, NativeWind `^4.2.7`, Zustand `^5.0.0` | Soft & Zen UI, direct Open Food Facts lookup, AsyncStorage outbox Push + Pull (`GET /api/v1/sync/pull`), native `RecipeEditorModal`, `/insights` AI Coach, barcode scanner, live workout & rest timer |

### 2.2 Capabilities Already Live on `main` (`25c7c46`)
- **Soft & Zen UI (`5c6b18c`)**: Light-first *Washi & Matcha* and Dark *Zen Charcoal* across Web and Mobile.
- **Docker Infrastructure (`bf8ff84`)**:
  - `docker-compose.yml`: dev Postgres 17 (`127.0.0.1:5433`) + Redis 7 (`127.0.0.1:6379`).
  - `docker-compose.local.yml`: full local container stack (PG `5432`, Redis `6379`, API `8002`, Web `3000`).
  - `docker-compose.prod.yml`: isolated `backend-network`, zero exposed DB/Redis host ports, fail-fast required env vars, `db-backup` 6h daemon retaining latest 7 dumps.
  - `apps/api/Dockerfile` + `apps/api/docker-entrypoint.sh`: non-root `nestjs:1001`, auto-executes `prisma migrate deploy` + `tsx prisma/seed.ts`, copies `ai/knowledge/*.md` into `dist/`.
- **Redis Security & Auth**: `RedisService` with graceful fallback, distributed `ThrottlerStorageRedisService`, and refresh token rotation/revocation via `auth:rt:${jti}`.
- **Sync & Feature Parity**: `GET /api/v1/sync/pull` + `POST /api/v1/sync/batch`, `PATCH /api/v1/workout/plans/:id`, production-safe `prisma/seed.ts` (58 exercises, 10 `CERTIFIED_SEED` foods, prod admin gating via `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD >= 12`), Web `/register` initial weight, Web `WorkoutPlanBuilderModal`, Mobile direct OFF + `RecipeEditorModal` + `/insights`.

### 2.3 Known Open Backlog Entering Block 1
- **Bugs**: `9/104` P2 items remain open from `BUGS/INDEX.md` (`01b-01`, `02b-10`, `02c-03`, `02c-04`, `03b-08`, `03b-09`, `04-08`, `04-10`, `05b-10`), plus newly discovered `bf8ff84` regressions:
  - `NEW-01` (**P0**): `apps/api/src/nutrition/food/food.controller.ts` uses `req.user.id` (`undefined`) instead of `@CurrentUser() user: JwtPayload` (`user.sub`).
  - `NEW-02` (**P1**): Mobile logout (`index.tsx` / `profile.tsx`) omits `refreshToken`, leaving Redis `auth:rt:${jti}` active.
  - `NEW-03` (**P1**): Mobile `workout.tsx` calls `Number("80kg")` -> `NaN` when `weightTargetKg` is absent.
  - `NEW-04`..`NEW-07` (**P2**): `Math.random()` UUID in `offlineSyncQueue.ts`, global `@unique clientSideId` on 4 Prisma models + missing `ProgressMedia.clientSideId`/`category`, Web ESLint/empty E2E stubs, Mobile `app.json` alignment.
- **Lint / Typecheck / CI**:
  - Web ESLint: **75 errors, 8 warnings** across 17 files.
  - API `oxlint`: **0 errors, 10 warnings** (`no-unused-vars`).
  - API `tsconfig.json`: **22 errors** in test files (`tsconfig.build.json` has **0 errors**).
  - Mobile ESLint: no committed `eslint.config.js` (`expo lint` reports **13 errors, 11 warnings**).
  - `.github/workflows/ci.yml`: failing at `prisma migrate diff` (`P1001` missing `SHADOW_DATABASE_URL` on port `5433`).
  - `apps/web/playwright.config.ts` and `apps/web/e2e/smoke.spec.ts` are 0-byte stubs; `apps/api/test/app.e2e-spec.ts` is the NestJS starter stub.
  - `zod` version split (`4.6.5` at root vs `3.25.76` in `apps/api`) — must be aligned before placing Zod contracts in `@harukaizen/shared`.

---

## 3. Architectural Guardrails & Non-Negotiable Rules

1. **Formal Prisma Migrations Only (Never `db push`)**:
   - Every schema change in root `schema.prisma` MUST produce an atomic SQL migration under `prisma/migrations/` via `npx prisma migrate dev` and deploy cleanly via `npm run db:migrate:deploy` (`docker-entrypoint.sh`).
   - `npm run db:push` is strictly forbidden on shared, CI, or production databases.
2. **Docker-First Parity Across Every Sprint**:
   - Any new runtime dependency, build asset, migration, environment variable, or service profile MUST keep `apps/api/Dockerfile`, `apps/web/Dockerfile`, `docker-entrypoint.sh`, `docker-compose*.yml`, `.dockerignore`, and `.env*.example` synchronized and verified against live containers.
3. **Pure `@harukaizen/shared` Domain Logic**:
   - All physiological, mathematical, state-machine, and validation logic shared across API, Web, and Mobile lives in `packages/shared` with zero I/O side effects and deterministic inputs.
   - Align `zod` dependency versions across `package.json`, `packages/shared/package.json`, and `apps/api/package.json` (verified compatible with `ai@^7.0.127`) before exporting shared Zod schemas.
4. **Mobile SQLite SSOT, Security & FTS5 Hygiene**:
   - Open SQLite with `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;` and track schema upgrades strictly via `PRAGMA user_version`.
   - Sanitize all FTS5 user search strings into safe quoted prefix tokens (`"tok"*`) so punctuation/operators never throw SQLite syntax errors.
   - Store auth/pairing secrets exclusively in `expo-secure-store` (migrating legacy AsyncStorage keys one-time); generate UUIDs via `expo-crypto` `randomUUID()`.
5. **QR Pairing & Sync Multi-Tenant Integrity**:
   - QR codes encode `harukaizen://pair?v=1&server=<urlencoded_api_url>&code=<one_time_token>` — **NEVER** embed JWTs, refresh tokens, or encryption keys.
   - Consume pairing codes atomically via Redis `GETDEL` (`auth:pair:${sha256(code)}`, 180s TTL); Mobile validates `https://` / RFC1918 LAN URLs and runs `GET <server>/health` pre-flight **before** exchanging the one-time code, and guards against cross-account silent merges.
   - Enforce `@@unique([userId, clientSideId])` across all syncable Prisma models and `@CurrentUser() user: JwtPayload` (`user.sub`) across every authenticated controller.
6. **Agent Governance & Checkpoint Cadence**:
   - **Maximum 3 concurrent agents** executing in parallel at any point.
   - Continuous sprint documentation in `docs/sprints/STATUS.md` and `docs/sprints/sprint-XX.md`.
   - **Mandatory User Checkpoint** pause after every 2 dev + 1 debug block (`Sprint 3`, `Sprint 6`, `Sprint 9`, `Sprint 12`).

---

## 4. Complete 12-Sprint Master Plan

> **Cadence Rule**: Every **2 Development Sprints** are immediately followed by **1 Debug, E2E & Verification Sprint** (Sprints **3, 6, 9, 12**).

### Prep — Sprint 0: Git Consolidation & Living Docs (`M0` — DONE)
- **Goal**: Consolidate PR #1 (`feat/docker-sync-parity` -> `main`), bring all root documentation into strict alignment with codebase reality, author this master development plan, and initialize sprint tracking.
- **Deliverables**: `F-00-01` Git fast-forward & verification; `F-00-02` updated `README.md`, `README.en.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `.gitignore` (`UNLICENSED`, no `LICENSE` file); `F-00-03` `docs/full-development-plan-objective.md`; `F-00-04` `docs/sprints/STATUS.md` & `docs/sprints/sprint-00.md`.
- **Schema / Docker Impact**: None.
- **DoD**: Local `main` fast-forwarded to `25c7c46`; zero broken links or `db:push` instructions in updated docs; all static/unit baseline checks passing cleanly.

---

### Block 1 (Sprints 1–3 -> User Checkpoint #1 — ACTIVE SCOPE)

#### Sprint 1 (Dev — `M1` — DONE): `Simple ↔ Avanzata` UX Mode, `expo-sqlite` FTS5 Core & Expo Dev Build
- **Goal**: Introduce the free `experienceMode` UX complexity switch across all layers and establish the on-device `expo-sqlite` + FTS5 + `expo-secure-store` + Expo Dev Build / EAS foundation in `apps/mobile`.
- **Deliverables**:
  - **`F-01-01` `experienceMode: SIMPLE | ADVANCED` (`Simple ↔ Avanzata`)**: `ExperienceMode` enum in `@harukaizen/shared`; `UserSettings.experienceMode` (`@default("SIMPLE")`) in API (`settings`, `users`, `sync` `UPDATE_SETTINGS` with LWW); Web `ExperienceModeContext` + Sidebar/Header toggle + progressive disclosure across `/workouts/live`, `/nutrition`, `/insights`; Mobile SQLite `local_settings` + 1-tap toggle. Downgrading `ADVANCED` -> `SIMPLE` never deletes/mutates user data.
  - **`F-01-02` Mobile `expo-sqlite` + FTS5 Core**: Install `expo-sqlite ~58.0.18`, `expo-secure-store ~58.0.3`, `expo-crypto ~58.0.8`; build `apps/mobile/src/db/` (WAL + FK pragmas, `PRAGMA user_version` migrations, full standalone relational tables + `food_search_fts` / `exercises_fts` triggers + sanitized prefix query); one-shot AsyncStorage -> SQLite/SecureStore migration; replace `Math.random()` UUID with `Crypto.randomUUID()`.
  - **`F-01-03` Expo Dev Build & EAS Config**: Install `expo-dev-client ~58.0.21`; align `apps/mobile/eas.json` (`development`, `preview` APK, `production` AAB); align `apps/mobile/app.json` (`expo-sqlite`, `expo-secure-store`, `expo-notifications` plugins, `userInterfaceStyle: "automatic"`, prune unused `RECORD_AUDIO`/legacy storage permissions).
- **Schema / Docker Impact**: Formal Prisma migration `add_experience_mode` on `UserSettings` (verified via `prisma migrate deploy` in Docker).
- **DoD**: `ExperienceMode` round-trips cleanly across Shared/API/Web/Mobile; SQLite WAL + FTS5 + migrations pass unit tests; `apps/mobile` TypeScript and Metro export bundle succeed with zero errors.

#### Sprint 2 (Dev — `M2`): Zero-Server Mobile Standalone Mode, QR Pairing & Bidirectional Merge
- **Goal**: Enable 100% standalone Play Store usage on Mobile with zero server required, and implement seamless Web -> Mobile QR Code pairing with non-destructive bidirectional merge.
- **Deliverables**:
  - **`F-02-01` Zero-Server Mobile Standalone Mode**: Refactor `apps/mobile/app/_layout.tsx` & `authStore.ts` to `UNBOARDED | STANDALONE | CLOUD_PAIRED`; fast local onboarding (profile, default meal slots, initial weight, 58 exercises, 10 starter foods); wire all 5 tabs + `/insights` to SQLite repositories + `@harukaizen/shared`; remove ALL hardcoded demo mocks (`index.tsx`, `nutrition.tsx`, `progress.tsx` Unsplash URL); persist local photos via `expo-file-system` + unified `GhostingCamera`; fix `workout.tsx` `"80kg"` `NaN` (`NEW-03`) & `syncStore.ts` `/workouts/logs` typo.
  - **`F-02-02` Web -> Mobile QR Code Pairing**: `RedisService.getDel`; `POST /api/v1/auth/pairing/create` (180s TTL `auth:pair:${sha256}`, throttled), `@Public() POST /auth/pairing/exchange` (atomic `getDel`), `DELETE /auth/pairing/:id`; Web QR modal (`harukaizen://pair?v=1&server=...&code=...`, editable LAN/HTTPS URL, countdown/revoke); Mobile QR scanner (`expo-camera`), strict URL validator, `GET /health` pre-flight before consuming pairing code, cross-account guard.
  - **`F-02-03` Bidirectional Standalone -> Paired Merge**: Expand `BatchSyncDto.MutationType` (`UPDATE_PROFILE`, `UPDATE_SETTINGS`, `CREATE_WORKOUT_PLAN`, `UPDATE_WORKOUT_PLAN`, `DELETE_RECORD`, `@ArrayMaxSize(200)`) and `PullSyncResponse` (`userProfile`, latest measurement fallback); chunked dependency-ordered push (`<= 50`) + sequential multipart photo upload + transactional pull reconciliation.
- **Schema / Docker Impact**: Formal Prisma migration adding `ProgressMedia.clientSideId` + `category` (`@@unique([userId, clientSideId])`) and migrating `Measurement`, `WorkoutLog`, `WorkoutLogSet`, `UserDocument` from global `@unique clientSideId` to `@@unique([userId, clientSideId])`.
- **DoD**: Fresh Mobile install boots and runs full nutrition/workout/progress flows offline with zero server; QR scan pairs to local Docker server and merges local SQLite records cleanly without duplicates or data loss.

#### Sprint 3 (Debug & Verify #1 — `M3` & `M4`): Lint Zero, `BUGS/` Closure, API E2E & Playwright Web E2E -> **Checkpoint #1**
- **Goal**: Eliminate all technical debt, close remaining security/functional bugs, unblock CI, and build the automated Tier 1–3 verification foundation against real Docker Postgres 17 + Redis 7.
- **Deliverables**:
  - **`F-03-01`**: Eliminate all **75 Web ESLint errors + 8 warnings** (`0 errors, 0 warnings`), clear **10 API `oxlint` warnings**, fix **22 API test `tsconfig.json` errors**, commit clean `apps/mobile/eslint.config.js` (`0 errors`) & remove dead duplicate Mobile components.
  - **`F-03-02`**: Fix **`NEW-01` P0** (`food.controller.ts` `req.user.id` -> `@CurrentUser()` `user.sub`), **`NEW-02` P1** (mobile logout revokes Redis RT), and close all **9 remaining `BUGS/` P2 items** (`01b-01`, `02b-10`, `02c-03`, `02c-04`, `03b-08`, `03b-09`, `04-08`, `04-10`, `05b-10`).
  - **`F-03-03`**: Comprehensive Vitest unit/contract tests for SQLite, FTS5, Merge, Pairing, `FoodController`, `MealSlotsService`, `SyncService`; fix `.github/workflows/ci.yml` (`SHADOW_DATABASE_URL` port `5433` + `harukaizen_shadow_db` + Web/Mobile/API lint gates).
  - **`F-03-04` & `F-03-05`**: Author `TEST_INFRA.md`; replace `apps/api/test/app.e2e-spec.ts` with real API E2E suites against Docker Postgres 17 + Redis 7; populate `apps/web/playwright.config.ts` & `apps/web/e2e/*.spec.ts` against `docker-compose.local.yml`; wire into CI and publish `TEST_READY.md`.
  - **`F-03-06`**: Execute complete Tier 1–3 verification pyramid, write `docs/sprints/sprint-03-debug.md`, update `docs/sprints/STATUS.md`, and **PAUSE at User Checkpoint #1**.
- **Schema / Docker Impact**: No new schema features; full Docker build + runtime verification of `docker-compose.local.yml` and `docker-compose.prod.yml`.
- **DoD**: `0` ESLint/oxlint/tsc errors across all workspaces; `0` open `BUGS/` items; green CI pipeline + passing API E2E & Playwright Web E2E against live Docker containers; User Checkpoint #1 report presented.

---

### Block 2 (Sprints 4–6 -> User Checkpoint #2 — DEFERRED UNTIL CHECKPOINT #1)

#### Sprint 4 (Dev — `M5`): Nutrition V2 (2-Second Fast Logging) & Adaptive TDEE V2 / V3
- **Goal**: Achieve MacroFactor-grade meal logging speed and dynamic physiological expenditure adaptation.
- **Deliverables**:
  - **`F-04-01` 2-Second Fast Logging**: Favorites, Recents, Copy Meal / Copy Day across Web and Mobile SQLite; streamlined AI text + photo capture entry points.
  - **`F-04-02` Adaptive TDEE V2**: Exponential moving weight trend + intake regression + weekly target check-in proposal engine in `@harukaizen/shared` (strictly honoring clinical guardrails).
  - **`F-04-03` Workout / Rest Day V3 Targets**: Differentiated training-day vs rest-day calorie & carbohydrate modulation (`targetModeSettings`).
- **Schema / Docker Impact**: Formal Prisma + SQLite migrations for adaptive check-in history, favorites, and V3 day-type target settings.
- **DoD**: 100% deterministic unit tests in `@harukaizen/shared`; fast logging & TDEE check-in flows persisted across SQLite, API Sync, and Web.

#### Sprint 5 (Dev — `M6`): Nutrition Health Hub — Hydration, Micronutrients & Italian CREA/INRAN
- **Goal**: Expand nutrition into a Cronometer-grade Health Hub while preserving `SIMPLE` mode calm.
- **Deliverables**:
  - **`F-05-01` Hydration Tracking**: Daily water targets and quick logging across Web, Mobile SQLite, API, and Sync.
  - **`F-05-02` ~18 Key Micronutrients (`JSONB`)**: Progressive Disclosure (`ADVANCED` mode only) tracking key vitamins/minerals in PostgreSQL `JSONB` and Mobile SQLite JSON.
  - **`F-05-03` Italian CREA / INRAN Food Catalog**: Verified open-data attribution/licensing; deterministic importer/seeder populating PostgreSQL and Mobile SQLite FTS5.
- **Schema / Docker Impact**: Formal Prisma + SQLite migrations for hydration logs & food/log micronutrient `JSONB`; verified container seed/startup timing with CREA catalog.
- **DoD**: `SIMPLE` mode remains visually minimal; `ADVANCED` surfaces full micronutrient & hydration breakdown; CREA search runs sub-5ms offline on SQLite FTS5.

#### Sprint 6 (Debug & Verify #2 — `M7`): Math Audit, Migration Upgrade & Nutrition E2E -> **Checkpoint #2**
- **Goal**: Independently verify adaptive math, schema upgrade safety, and Nutrition V2/V3/Health Hub behavior end-to-end.
- **Deliverables**: **`F-06-01`** Mathematical audit of Adaptive TDEE V2/V3 & CREA nutrition scaling; Prisma (`0_init` -> latest) and SQLite (`user_version` `v1` -> latest) non-destructive upgrade tests; Playwright E2E covering Nutrition in both `SIMPLE` and `ADVANCED` modes; SQLite FTS5 search latency benchmark; verification report in `docs/sprints/sprint-06-debug.md` + `STATUS.md` update -> **User Checkpoint #2**.
- **Schema / Docker Impact**: Migration replay verification on real Docker Postgres 17.
- **DoD**: Zero math regressions on edge cases; zero data loss on Prisma/SQLite upgrade drills; all Playwright & API Nutrition E2E green.

---

### Block 3 (Sprints 7–9 -> User Checkpoint #3 — DEFERRED UNTIL CHECKPOINT #2)

#### Sprint 7 (Dev — `M8`): Gym Pro — Ghost Sets, Progressive Overload, 1RM/PRs & Plates
- **Goal**: Elevate the Live Workout Logger to Hevy-grade progression ergonomics.
- **Deliverables**:
  - **`F-07-01` Inline Last-Session Ghost & Progressive Overload**: Previous completed session weight/reps/RPE displayed inline per set + adaptive overload nudges.
  - **`F-07-02` Automatic 1RM, PR Detection & Progression Charts**: Epley/Brzycki estimated 1RM calculation in `@harukaizen/shared`, PR badges, and per-exercise longitudinal charts on Web and Mobile.
  - **`F-07-03` Plate Calculator & Warm-up Generator**: Barbell plate loader utility and automated warm-up set ramp generator (tucked appropriately for `SIMPLE` vs `ADVANCED`).
- **Schema / Docker Impact**: Formal Prisma + SQLite migrations if PR/1RM snapshot indexes or user plate preferences are persisted; full Sync parity.
- **DoD**: Shared 1RM/overload formulas covered by unit tests; inline ghost & plate tools responsive offline on Mobile and online on Web.

#### Sprint 8 (Dev — `M9`): Gym Analytics — Supersets / Circuits & Muscle Volume Heatmap
- **Goal**: Add structured multi-exercise grouping and hypertrophy volume intelligence.
- **Deliverables**:
  - **`F-08-01` Supersets & Circuits Grouping**: Exercise group IDs/types (`supersetGroupId`) across Workout Plans, Live Logger, Mobile SQLite, Prisma, and Sync.
  - **`F-08-02` Weekly Muscle Volume Heatmap (MEV / MAV / MRV)**: Per-muscle weekly effective set aggregation in `@harukaizen/shared` with Soft & Zen heatmap visualizations against configurable MEV/MAV/MRV landmarks.
- **Schema / Docker Impact**: Formal Prisma + SQLite migrations for `supersetGroupId`/muscle mapping; Sync PULL/PUSH backward compatibility verified.
- **DoD**: Supersets sync cleanly between Mobile and Web; MEV/MAV/MRV calculations match shared contract specs.

#### Sprint 9 (Debug & Verify #3 — `M10`): Live Logger Stress Test & Maestro Mobile E2E -> **Checkpoint #3**
- **Goal**: Stress-test the offline/online Live Gym state machine and introduce automated Maestro Mobile E2E verification.
- **Deliverables**: **`F-09-01`** Stress tests for Live Logger, `timerMachineReducer`, and Supersets across offline/reconnect boundaries; initial **Maestro YAML Mobile E2E suite** (airplane mode -> log workout + meals -> reconnect -> verify bidirectional Sync with Docker backend); Playwright E2E Gym & Volume Analytics specs; security & bundle performance audit; report in `docs/sprints/sprint-09-debug.md` + `STATUS.md` update -> **User Checkpoint #3**.
- **Schema / Docker Impact**: Full Docker backend verification for Maestro offline/reconnect sync flows.
- **DoD**: Zero timer drift or set loss under interruption/offline stress; Maestro & Playwright suites passing cleanly.

---

### Block 4 (Sprints 10–12 -> Checkpoint #4 RC v1.0 — DEFERRED UNTIL CHECKPOINT #3)

#### Sprint 10 (Dev — `M11`): Wearables Bridge (Health Connect, HealthKit & Garmin/Open Wearables)
- **Goal**: Unify passive daily telemetry (steps, sleep, resting HR, HRV, smart-scale weight) across Mobile standalone and Docker self-hosted setups.
- **Deliverables**:
  - **`F-10-01` On-Device Wearables Bridge**: Native **Google Health Connect** (Android) and **Apple HealthKit** (iOS) integrations storing biometric telemetry in Mobile SQLite (100% functional in Standalone mode) with bidirectional sync when paired.
  - **`F-10-02` Garmin / Open Wearables Docker Bridge**: Server-side webhook/file import pipeline with strict schema validation, deduplication, and Sync PULL parity.
- **Schema / Docker Impact**: Formal Prisma + SQLite migrations for daily wearable recovery/sleep/HRV/steps/weight telemetry and EAS native permissions/entitlements.
- **DoD**: On-device Health Connect/HealthKit syncs cleanly without server; Docker webhook/import ingests sample Garmin/Open Wearables payloads idempotently.

#### Sprint 11 (Dev — `M12`): Docker Self-Hosted Pro, Hybrid AI Coach, MCP & Play Store Release
- **Goal**: Complete production self-hosting ergonomics, hybrid AI coaching, external MCP integration, and distribution pipelines.
- **Deliverables**:
  - **`F-11-01` Caddy Automatic HTTPS (`--profile proxy`)**: Optional Caddy service + config profile in `docker-compose.prod.yml` for one-command TLS reverse proxy.
  - **`F-11-02` Admin/System Dashboard & `scripts/restore-db.sh`**: Live DB/Redis diagnostics page in Web (`ADMIN` role) + automated, tested `scripts/restore-db.sh` script.
  - **`F-11-03` Optional 2FA TOTP**: TOTP enrollment, verification, and encrypted recovery codes.
  - **`F-11-04` Personal API Tokens & Read-Only MCP Server**: Scoped revocable tokens + read-only MCP endpoints on Docker exposing sanitized fitness/nutrition context to external AI tools.
  - **`F-11-05` Hybrid Weekly AI Coach**: Standalone BYOK prompt orchestration on Mobile + Semi-RAG-enriched weekly coaching insights on Docker.
  - **`F-11-06` GHCR Image Publishing & Play Store AAB Config**: GitHub Actions workflow publishing `api` and `web` images to `ghcr.io` on release/tags + finalized Play Store EAS production `.aab` configuration and store privacy metadata.
- **Schema / Docker Impact**: Formal Prisma migration for 2FA TOTP & Personal API Tokens; updated `docker-compose.prod.yml` (`--profile proxy`); verified multi-stage Docker images.
- **DoD**: Caddy HTTPS profile validates cleanly; `restore-db.sh` verified; TOTP + read-only MCP + hybrid AI coach verified; GHCR workflow & EAS production config ready.

#### Sprint 12 (Debug & Verify #4 — `M13`): Full v1.0.0-rc1 Release Candidate Audit -> **Checkpoint #4**
- **Goal**: End-to-end release-candidate verification across all 4 testing tiers, security, disaster recovery, UI accessibility, and documentation parity.
- **Deliverables**: **`F-12-01`** Full 4-tier test pyramid execution (Vitest unit/contract + API E2E on Docker PG17/Redis7 + Playwright Web E2E + Maestro Mobile E2E); live **`scripts/restore-db.sh` backup/restore drill** on Docker volumes; OWASP security & multi-tenant IDOR re-audit; full Light/Dark (*Washi & Matcha* / *Zen Charcoal*) & `Simple ↔ Avanzata` visual QA; final `README*`/`ROADMAP`/sprint documentation sync; v1.0.0-rc1 readiness report in `docs/sprints/sprint-12-debug.md` + `STATUS.md` -> **Final Checkpoint #4**.
- **Schema / Docker Impact**: Zero pending schema drift (`prisma migrate diff --exit-code` green); clean Docker Compose startup for both `local` and `prod` profiles.
- **DoD**: 100% green across all 4 testing tiers, disaster-recovery drill, security audit, and documentation checks; `HaruKaizen v1.0.0-rc1` signed off for release.

---

## 5. 4-Tier Testing Pyramid & CI/CD Gates

| Tier | Tools & Environment | Scope & Cadence |
|---|---|---|
| **Tier 1 — Static & Unit/Contract** | `tsc --noEmit`, `eslint`, `oxlint`, `lint:no-disabled-tests`, **Vitest** (`@harukaizen/shared`, `apps/api` unit, `apps/mobile` SQLite/FTS5/Outbox/Merge) | Every dev & debug sprint; mandatory PR gate in CI. |
| **Tier 2 — API Integration & E2E** | **Vitest + Supertest** (`apps/api/vitest.config.e2e.ts`) against real Docker **PostgreSQL 17 + Redis 7** | Sprints 3, 6, 9, 12 + CI (`prisma migrate deploy` + `prisma migrate diff` + 4 DB specs + full E2E suite). |
| **Tier 3 — Web Opaque-Box E2E** | **Playwright** (`apps/web/playwright.config.ts`, `apps/web/e2e/*.spec.ts`) against live **`docker-compose.local.yml`** / **`prod.yml`** | Initiated Sprint 3; expanded Sprints 6, 9, 12 covering Auth/ALTCHA, `Simple ↔ Avanzata`, Nutrition/CREA, Gym Pro/Analytics, QR Pairing, Admin/2FA, Light/Dark. |
| **Tier 4 — Mobile Bundle, Maestro E2E & Ops Drills** | `expo export` bundle check, **Maestro YAML** offline/airplane-mode -> reconnect -> sync flows, `scripts/restore-db.sh` disaster recovery drill, OWASP audit | Bundle check every sprint; full Maestro YAML flows introduced Sprint 9 and verified end-to-end with backup/restore & OWASP drills in Sprint 12. |

---

## 6. Sprint Execution & Tracking Protocol

1. **Master Status (`docs/sprints/STATUS.md`)**: Updated at the start and close of every sprint with exact milestone state, checkpoint status, live bug counts, ESLint/oxlint counters, and test suite totals.
2. **Per-Sprint Logs (`docs/sprints/sprint-XX.md`)**: Every dev sprint logs goals, commits/files changed, Prisma/SQLite migrations, Docker parity verification, and exact verification commands/outputs.
3. **Debug & Verify Reports (`docs/sprints/sprint-{03,06,09,12}-debug.md`)**: Every 3rd sprint records the complete 4-tier test matrix, bug closures, performance/security findings, and Checkpoint Gate summary.
4. **Honesty Policy**: Metrics, test counts, commit SHAs, and pass statuses are recorded **only** from real post-edit command executions — never pre-marked or extrapolated.
