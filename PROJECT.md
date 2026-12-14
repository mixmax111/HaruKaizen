# Project: HaruKaizen v1.0

> **Active Execution Boundary**: Sprint 0 + Block 1 (Sprints 1–3, ending with Debug & Verify #1 and **User Checkpoint #1**). Sprints 4–12 (`M5`–`M13`) are cataloged below for architectural completeness and deferred until explicit user approval at Checkpoint #1.

---

## Architecture
- **Monorepo Layout**: npm workspaces (`apps/*`, `packages/*`) with `.npmrc` (`legacy-peer-deps=true`) and Node `v22.23.5`.
- **`packages/shared` (`@harukaizen/shared`)**: Pure, I/O-free TypeScript domain engines (`nutrition/tdee-engine`, `calorie-balance`, `recipe-calculator`, `workout/expenditure`, `eligibility`, `timer-machine`, `weight`, `enums`). Note: align `zod` dependency (`3.25.76` in `apps/api` vs `4.6.5` at root) before introducing shared Zod contracts.
- **`apps/api` (NestJS 12 + Prisma 7 + PostgreSQL 17 + Redis 7)**:
  - Global prefix `/api/v1`, Helmet, strict RFC1918/loopback/WEB_ORIGIN CORS, `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`, global Redis-backed `ThrottlerGuard` and `JwtAuthGuard`, `AuthService` with ALTCHA PoW + rotating refresh tokens in Redis (`auth:rt:${jti}`), AES-256-GCM BYOK encryption, `SyncService` (`POST /sync/batch` + `GET /sync/pull`).
  - Formal Prisma migrations ONLY (`prisma migrate dev` / `prisma migrate deploy`, NEVER `db push`), keeping `apps/api/Dockerfile`, `docker-entrypoint.sh`, `docker-compose*.yml`, and `prisma/seed.ts` (production-safe admin gating + 58 exercises + 10 certified foods) in sync.
- **`apps/web` (Next.js 16.3.8 + React 19 + Tailwind + TanStack Query)**:
  - Soft & Zen Light-first ("Washi & Matcha") + Dark ("Zen Charcoal") UI, App Router reverse proxy `/api/v1/[...path]` -> `INTERNAL_API_URL`, in-memory access token + httpOnly cookie refresh mutex.
- **`apps/mobile` (Expo SDK 58 / React Native 0.88.1 / NativeWind v4 / Zustand v5)**:
  - Transitioning from auth-gated AsyncStorage MVP to **Standalone-First Local-First** architecture powered by `expo-sqlite` + FTS5 + `expo-dev-client` + `expo-secure-store` + `expo-crypto`, with zero server required out of the box and optional Web -> Mobile QR Code Pairing to a self-hosted Docker server for bidirectional PUSH/PULL merge.
- **Docker Infrastructure**:
  - `docker-compose.yml` (dev Postgres 17 `5433` + Redis 7 `6379`), `docker-compose.local.yml` (full local stack: PG `5432`, Redis `6379`, API `8002`, Web `3000`), `docker-compose.prod.yml` (isolated `backend-network`, zero DB/Redis host ports, 6h `db-backup` daemon, fail-fast env vars).
- **Legal Posture**: `UNLICENSED` (All Rights Reserved — NEVER create a `LICENSE` file).

---

## Code Layout
```text
HaruKaizen/
├── .github/workflows/ci.yml          # CI pipeline (Postgres 17, Redis 7, migrations, build, lint, tests)
├── docker-compose.yml                # Dev infra (Postgres 5433, Redis 6379)
├── docker-compose.local.yml          # Full local Docker stack (PG, Redis, API 8002, Web 3000)
├── docker-compose.prod.yml           # Production Docker stack + db-backup
├── schema.prisma                     # PostgreSQL 17 authoritative server schema (root)
├── prisma/
│   ├── migrations/                   # Formal SQL migrations (never db push)
│   └── seed.ts                       # Idempotent seed (58 exercises, 10 foods, prod-safe admin)
├── docs/
│   ├── full-development-plan-objective.md  # Complete 12-sprint roadmap & v1.0 objective (Sprint 0)
│   └── sprints/
│       ├── STATUS.md                 # Master live sprint, bug, lint & test tracker
│       └── sprint-XX.md              # Per-sprint logs & sprint-{03,06,09,12}-debug.md reports
├── BUGS/                             # Codebase bug audit reports & INDEX.md
├── packages/shared/src/              # Pure shared engines, enums, & contracts
├── apps/api/
│   ├── src/                          # NestJS modules (auth, users, settings, sync, nutrition, workout, ai, media, documents, portability)
│   └── test/                         # API E2E tests (vitest.config.e2e.ts)
├── apps/web/
│   ├── app/                          # Next.js App Router pages & /api/v1 proxy
│   ├── components/                   # Soft & Zen UI components & modals
│   ├── lib/                          # API client, AuthContext, ThemeContext, ExperienceModeContext, queries
│   ├── playwright.config.ts          # Playwright E2E configuration (Sprint 3)
│   └── e2e/                          # Playwright E2E Web specs against Docker stack (Sprint 3)
└── apps/mobile/
    ├── app/                          # Expo Router (_layout, (auth), (tabs), insights)
    ├── src/
    │   ├── db/                       # expo-sqlite client, PRAGMA user_version migrations, FTS5, repositories (Sprint 1)
    │   ├── services/                 # API client, offlineSyncQueue, pairing, openFoodFactsDirect
    │   ├── stores/                   # Zustand stores (auth/appMode, settings/experienceMode, theme, sync)
    │   ├── components/               # Mobile UI components
    │   └── utils/                    # altchaSolver, syncTracer, URL validators
    ├── app.json                      # Expo SDK 58 app config & native plugins
    └── eas.json                      # EAS Build profiles (development, preview, production AAB)
```

---

## Feature Inventory

Every feature from `ORIGINAL_REQUEST.md` is assigned a concrete Milestone below (none unassigned).

### Active Scope (Sprint 0 + Block 1: Sprints 1–3 -> User Checkpoint #1)

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F-00-01 | Git Consolidation (`feat/docker-sync-parity` -> `main`) | Fetch `origin`, verify PR #1 (`25c7c46`) parity with `bf8ff84`, fast-forward local `main` cleanly to `origin/main` | M0 | ORIGINAL_REQUEST / Survey 1 |
| F-00-02 | Living Root Docs Sync | Update `README.md`, `README.en.md`, `ROADMAP.md` (Expo SDK 58, Soft & Zen UI, Docker prod/local, Redis security, Sync PULL, direct OFF, prod-safe `seed.ts` + 58 exercises, formal migrations, fix clone URL & `file:///` links, keep `UNLICENSED` with no `LICENSE` file) | M0 | ORIGINAL_REQUEST / Survey 1, 3 |
| F-00-03 | Full Development Plan Document | Create `docs/full-development-plan-objective.md` titled `"HaruKaizen — Full Development Plan & Final Objective"` covering v1.0 vision, guardrails, 12 sprints, 4-tier pyramid, and checkpoints | M0 | ORIGINAL_REQUEST / Survey 3 |
| F-00-04 | Persistent Sprint Tracking | Create `docs/sprints/STATUS.md` and `docs/sprints/sprint-00.md` (maintained continuously across Sprints 0–3+) | M0 | ORIGINAL_REQUEST / Survey 3 |
| F-01-01 | `experienceMode: SIMPLE \| ADVANCED` (`Simple ↔ Avanzata`) | Default `SIMPLE`, 100% free toggleable anytime without data loss across `@harukaizen/shared`, Prisma migration (`UserSettings.experience_mode`), API (`settings`, `users`, `sync` `UPDATE_SETTINGS`), Web (`ExperienceModeContext` + Sidebar/Header toggle + progressive disclosure), and Mobile (SQLite settings + toggle + progressive disclosure) | M1 | ORIGINAL_REQUEST §2 / Survey 2, 3 |
| F-01-02 | Mobile `expo-sqlite` + FTS5 Core | Install `expo-sqlite ~58.0.18`, `expo-secure-store ~58.0.3`, `expo-crypto ~58.0.8`; build `src/db/` WAL/FK engine, `PRAGMA user_version` migrations, full standalone relational schema + `food_search_fts` / `exercises_fts` triggers + sanitized prefix query, one-shot AsyncStorage migration, SecureStore token migration, `Crypto.randomUUID()` | M1 | ORIGINAL_REQUEST §3, §8 / Survey 2, 3 |
| F-01-03 | Expo Dev Build & EAS Config | Install `expo-dev-client ~58.0.21`; create `apps/mobile/eas.json` (`development`, `preview`, `production` AAB); align `apps/mobile/app.json` (`expo-sqlite`, `expo-secure-store`, `expo-notifications` plugins, `userInterfaceStyle: "automatic"`, remove unused `RECORD_AUDIO` / legacy storage permissions) | M1 | ORIGINAL_REQUEST §3, §8 / Survey 2, 3 |
| F-02-01 | Zero-Server Mobile Standalone Mode | Refactor `_layout.tsx` & `authStore.ts` to `UNBOARDED \| STANDALONE \| CLOUD_PAIRED`; fast local onboarding; wire all 5 tabs + `/insights` to SQLite repositories + `@harukaizen/shared`; remove ALL hardcoded mocks (`index.tsx` demo stats, `nutrition.tsx` hardcoded targets, `progress.tsx` Unsplash URL); persistent local `expo-file-system` progress photos + unified `GhostingCamera`; fix `workout.tsx` `"80kg"` `NaN` (`NEW-03`) & `syncStore.ts` `/workouts/logs` typo | M2 | ORIGINAL_REQUEST §3, §8 / Survey 2, 3 |
| F-02-02 | Web -> Mobile QR Code Pairing | `RedisService.getDel`, `POST /auth/pairing/create` (180s TTL `auth:pair:<sha256>`), `@Public() POST /auth/pairing/exchange`, `DELETE /auth/pairing/:id`; Web QR modal (`harukaizen://pair?v=1&server=...&code=...`, editable reachable LAN/HTTPS URL, countdown/revoke); Mobile QR scanner (`expo-camera`), strict URL validation, `/health` pre-flight before exchange, account-mismatch guard | M2 | ORIGINAL_REQUEST §3, §5, §8 / Survey 1, 2, 3 |
| F-02-03 | Bidirectional Standalone -> Paired Merge | Formal Prisma migration adding `ProgressMedia.clientSideId` + `category` and unifying `@@unique([userId, clientSideId])`; expand `MutationType` (`UPDATE_PROFILE`, `UPDATE_SETTINGS`, `CREATE_WORKOUT_PLAN`, `UPDATE_WORKOUT_PLAN`, `DELETE_RECORD`) and `PullSyncResponse` (`userProfile`, oldest measurement fallback); chunked dependency-ordered push + photo upload + transactional pull reconciliation | M2 | ORIGINAL_REQUEST §3, §8 / Survey 1, 3 |
| F-03-01 | Zero ESLint & Lint Remediation | Eliminate all remaining Web ESLint errors (75E + 8W -> 0 errors, 0 warnings across 17 files), resolve API `oxlint` warnings (10 -> 0), commit clean `apps/mobile/eslint.config.js` with 0 errors and remove dead duplicate Mobile components, fix 22 API test TS errors in `apps/api/tsconfig.json` | M3 | ORIGINAL_REQUEST §6, §8 / Survey 1, 2, 3 |
| F-03-02 | Open `BUGS/` P0/P1/P2 Closure | Fix `NEW-01` P0 (`food.controller.ts` `req.user.id` -> `@CurrentUser()` `user.sub`), `NEW-02` P1 (mobile logout revokes Redis RT), and close all 9 remaining `BUGS/` P2 items (`01b-01`, `02b-10`, `02c-03`, `02c-04`, `03b-08`, `03b-09`, `04-08`, `04-10`, `05b-10`) | M3 | ORIGINAL_REQUEST §6, §8 / Survey 1, 2, 3 |
| F-03-03 | SQLite + Sync Unit/Contract Suite & CI Fix | Comprehensive Vitest unit/contract tests for Mobile SQLite/FTS5/Merge/Pairing + API Sync/Pairing/Food/Settings/Meals/AI fixes; fix `.github/workflows/ci.yml` (`SHADOW_DATABASE_URL` port `5433` + `harukaizen_shadow_db` + Web/Mobile/API lint gates) | M3 | ORIGINAL_REQUEST §6, §8 / Survey 1, 2, 3 |
| F-03-04 | API E2E Suite vs Real Docker PG17 + Redis 7 | Replace `apps/api/test/app.e2e-spec.ts` starter with real E2E specs (Auth + ALTCHA + RT rotation/logout, QR Pairing, Food CoW/ownership, Settings `experienceMode`, GDPR export/delete, Bidirectional Sync Push/Pull) verified against real Docker Postgres 17 + Redis 7 | M4 | ORIGINAL_REQUEST §6, §8 / Survey 2, 3 |
| F-03-05 | Playwright Web E2E vs Real Docker Stack | Author `TEST_INFRA.md`, populate `apps/web/playwright.config.ts` & `apps/web/e2e/*.spec.ts` (Auth+Splash, `Simple ↔ Avanzata`, Dashboard, Nutrition+Recipes+CoW, Workout Plan+Live Logger, Progress Photo+Charts, QR Pairing modal), wire into CI, and publish `TEST_READY.md` | M4 | ORIGINAL_REQUEST §6, §8 / Survey 2, 3 |
| F-03-06 | Sprint 3 Verification Report & Checkpoint #1 | Execute full Tier 1–3 + Docker verification pyramid, write `docs/sprints/sprint-03-debug.md`, update `docs/sprints/STATUS.md`, and pause at User Checkpoint #1 | M4 | ORIGINAL_REQUEST §8, §9 / Survey 3 |

### Deferred Scope (Blocks 2–4: Sprints 4–12 — Post-Checkpoint #1 Approval)

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F-04-01 | Nutrition V2 — 2-Second Fast Logging | Favorites, Recents, Copy meal / Copy day, streamlined AI text + photo capture | M5 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-04-02 | Adaptive TDEE V2 | Exponential weight trend + intake regression + weekly check-in proposals in `@harukaizen/shared` | M5 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-04-03 | Workout / Rest Day V3 Targets | Training vs rest day calorie/carb modulation + formal Prisma & SQLite migration | M5 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-05-01 | Hydration Tracking | Daily water intake targets & logs across Web, Mobile SQLite, API, Sync | M6 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-05-02 | ~18 Key Micronutrients (`JSONB`) | Progressive Disclosure (`ADVANCED` mode) micronutrient tracking in Postgres `JSONB` & SQLite JSON | M6 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-05-03 | Italian CREA / INRAN Food Catalog | Verified open-data catalog seeded in Postgres & Mobile SQLite FTS5 | M6 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-06-01 | Debug & Verify #2 | Math audit (TDEE V2/V3 & CREA), Prisma/SQLite migration upgrade tests, Playwright E2E Nutrition (`Simple` & `Advanced`), FTS5 perf benchmark, `sprint-06-debug.md` | M7 (DEFERRED) | ORIGINAL_REQUEST §6, §8 |
| F-07-01 | Gym Pro — Last-Session Ghost & Overload | Inline previous-session values + live Progressive Overload recommendations | M8 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-07-02 | Automatic 1RM, PR Detection & Charts | Epley/Brzycki 1RM tracking, PR badges, per-exercise progression charts | M8 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-07-03 | Plate Calculator & Warm-up Generator | Barbell plate loader & automated warm-up ramp sets | M8 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-08-01 | Supersets & Circuits Grouping | Grouped sets/circuits across Web, Mobile, Prisma, Sync | M9 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-08-02 | Weekly Muscle Volume Heatmap (MEV/MAV/MRV) | Per-muscle weekly set volume analytics vs hypertrophy landmarks | M9 (DEFERRED) | ORIGINAL_REQUEST §1, §8 |
| F-09-01 | Debug & Verify #3 & Maestro E2E | Live Logger/Timer/Superset stress tests, Maestro YAML Mobile E2E (airplane mode -> reconnect -> sync), Playwright Gym E2E, `sprint-09-debug.md` | M10 (DEFERRED) | ORIGINAL_REQUEST §6, §8 |
| F-10-01 | On-Device Wearables (Health Connect & HealthKit) | Steps, sleep, resting HR, HRV, smart-scale weight working standalone too | M11 (DEFERRED) | ORIGINAL_REQUEST §4, §8 |
| F-10-02 | Garmin / Open Wearables Docker Bridge | Server webhook/import + Sync parity | M11 (DEFERRED) | ORIGINAL_REQUEST §4, §8 |
| F-11-01 | Caddy Automatic HTTPS (`--profile proxy`) | Optional TLS reverse proxy profile in `docker-compose.prod.yml` | M12 (DEFERRED) | ORIGINAL_REQUEST §5, §8 |
| F-11-02 | Admin/System Dashboard & `scripts/restore-db.sh` | Live DB/Redis diagnostics + tested backup/restore script & UI | M12 (DEFERRED) | ORIGINAL_REQUEST §5, §8 |
| F-11-03 | Optional 2FA TOTP | TOTP enrollment, verification, recovery codes | M12 (DEFERRED) | ORIGINAL_REQUEST §5, §8 |
| F-11-04 | Personal API Tokens & Read-Only MCP Server | Scoped API keys + read-only MCP endpoints on Docker | M12 (DEFERRED) | ORIGINAL_REQUEST §4, §8 |
| F-11-05 | Hybrid Weekly AI Coach | Standalone Mobile BYOK + Docker Semi-RAG weekly coaching | M12 (DEFERRED) | ORIGINAL_REQUEST §4, §8 |
| F-11-06 | GHCR Publishing & Play Store AAB Release | GitHub Actions GHCR container publishing + Play Store release config | M12 (DEFERRED) | ORIGINAL_REQUEST §5, §8 |
| F-12-01 | Debug & Verify #4 — RC v1.0 | Full 4-tier pyramid, `restore-db.sh` drill, OWASP audit, Light/Dark QA, final docs sync, `sprint-12-debug.md` | M13 (DEFERRED) | ORIGINAL_REQUEST §6, §8 |

---

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|------|-------|--------------|--------|
| M0 | Sprint 0 — Prep, Git Consolidation & Living Docs | Consolidate `main` (`25c7c46` -> `361f0d6`), update `README.md`/`README.en.md`/`ROADMAP.md` (keep `UNLICENSED`, no `LICENSE`), write `docs/full-development-plan-objective.md`, `docs/sprints/STATUS.md`, `docs/sprints/sprint-00.md` | none | DONE (`361f0d6`) |
| M1 | Sprint 1 — `experienceMode`, `expo-sqlite` FTS5 Core & EAS Dev Build | `ExperienceMode` (`SIMPLE`/`ADVANCED`) across Shared/Prisma/API/Web/Mobile; `expo-sqlite ~58.0.18` + FTS5 + `expo-secure-store` + `expo-crypto` + `expo-dev-client` + `eas.json` + `app.json`; update `sprint-01.md` & `STATUS.md` | M0 | IN_PROGRESS |
| M2 | Sprint 2 — Mobile Standalone Mode, Web->Mobile QR Pairing & Bidirectional Merge | Zero-server Mobile onboarding & SQLite wiring (0 hardcoded mocks); QR Pairing API/Web/Mobile with `/health` pre-flight & Redis `getDel`; formal Prisma migration (`ProgressMedia.clientSideId` + `@@unique([userId, clientSideId])`) & chunked bidirectional merge; update `sprint-02.md` & `STATUS.md` | M1 | PLANNED |
| M3 | Sprint 3A — ESLint/Lint Zeroing, `BUGS/` Closure, CI Fix & Unit/Contract Suite | Web ESLint 0 errors, API oxlint 0 warnings, Mobile ESLint config 0 errors, API test `tsconfig` 0 errors, close `NEW-01` P0 + `NEW-02` P1 + 9 `BUGS/` P2, fix `.github/workflows/ci.yml` (`5433` `SHADOW_DATABASE_URL`), add SQLite/Sync/Pairing unit tests | M2 | PLANNED |
| M4 | Sprint 3B (E2E Testing Track) — Real Docker API & Playwright E2E + Debug Report #1 | Author `TEST_INFRA.md`, full API E2E + Playwright Web E2E vs real Docker Postgres 17 + Redis 7, publish `TEST_READY.md`, execute full Tier 1–3 verification & write `docs/sprints/sprint-03-debug.md` + `STATUS.md` -> **User Checkpoint #1** | M3 | PLANNED |
| M5 | Sprint 4 — Nutrition V2 & Adaptive TDEE V2/V3 | F-04-01..03 | M4 + User Approval | DEFERRED |
| M6 | Sprint 5 — Nutrition Health Hub & CREA/INRAN | F-05-01..03 | M5 | DEFERRED |
| M7 | Sprint 6 — Debug & Verify #2 | F-06-01 | M6 | DEFERRED |
| M8 | Sprint 7 — Gym Pro | F-07-01..03 | M7 + User Approval | DEFERRED |
| M9 | Sprint 8 — Gym Analytics | F-08-01..02 | M8 | DEFERRED |
| M10 | Sprint 9 — Debug & Verify #3 & Maestro | F-09-01 | M9 | DEFERRED |
| M11 | Sprint 10 — Wearables Bridge | F-10-01..02 | M10 + User Approval | DEFERRED |
| M12 | Sprint 11 — Docker Pro, Hybrid AI & Store Release | F-11-01..06 | M11 | DEFERRED |
| M13 | Sprint 12 — Debug & Verify #4 (RC v1.0) | F-12-01 | M12 | DEFERRED |

---

## Interface Contracts

### `@harukaizen/shared` ↔ `apps/api` ↔ `apps/web` ↔ `apps/mobile` (`ExperienceMode`)
- Enum `ExperienceMode`: `'SIMPLE' | 'ADVANCED'` (default `'SIMPLE'`).
- Prisma `UserSettings.experienceMode`: `String @default("SIMPLE") @map("experience_mode")` via formal migration `add_experience_mode`.
- `UpdateSettingsDto`: `@IsOptional() @IsIn(['SIMPLE', 'ADVANCED']) experienceMode?: ExperienceMode`, `@IsOptional() @IsDateString() clientUpdatedAt?: string`.
- `UsersService.findMe` & `exportData`: must explicitly include `experienceMode: true` in `userSettings.select`.
- `SyncService`: `UPDATE_SETTINGS` batch mutation with LWW on `clientUpdatedAt` (`safeClientUpdatedAt < existing.clientUpdatedAt -> REJECTED_STALE`); `pullChanges()` returns sanitized `settings` (no `llmApiKey`).
- Downgrading `ADVANCED` -> `SIMPLE` hides advanced UI controls ONLY — never mutates or deletes saved targets, sets, keys, or documents.

### `apps/mobile` Local Persistence (`expo-sqlite` + FTS5 + `expo-secure-store`)
- SQLite DB opens with `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;` and tracks schema via `PRAGMA user_version`.
- Core tables: `local_profile`, `local_settings`, `local_meal_slots`, `local_food_items` (+ `food_search_fts` FTS5 + triggers), `local_recipes`, `local_recipe_ingredients`, `local_nutrition_logs`, `local_measurements`, `local_exercises` (+ `exercises_fts` FTS5 + triggers), `local_workout_plans`, `local_workout_days`, `local_workout_day_exercises`, `local_workout_logs`, `local_workout_log_exercises`, `local_workout_log_sets`, `local_progress_media`, `outbox_mutations`, `sync_state`.
- FTS5 queries MUST sanitize user input into quoted prefix tokens (`"tok"*`) to prevent FTS syntax errors on punctuation/operators.
- Auth tokens (`accessToken`, `refreshToken`) stored in `expo-secure-store` (with one-time migration from legacy AsyncStorage keys); IDs generated via `expo-crypto` `randomUUID()`.

### Web ↔ API ↔ Mobile QR Code Pairing (`AuthModule` + `RedisService`)
- `RedisService.getDel(key: string): Promise<string | null>` (atomic Redis `GETDEL` / Lua `GET+DEL` + `memoryKv` fallback).
- `POST /api/v1/auth/pairing/create` (`JwtAuthGuard`, throttled 5/min): generates 24-byte `base64url` code, stores `auth:pair:${sha256(code)}` -> `{ userId, email, role, createdAt }` with 180s TTL, returns `{ pairingId, code, expiresAt }`.
- `POST /api/v1/auth/pairing/exchange` (`@Public()`, throttled 10/min): `{ code, deviceName? }` -> atomically consumes via `getDel`, verifies active user, mints `{ accessToken, refreshToken, user }`.
- `DELETE /api/v1/auth/pairing/:id` (`JwtAuthGuard`): revokes active unredeemed pairing session.
- QR Payload: `harukaizen://pair?v=1&server=<urlencoded_api_base_url>&code=<one_time_token>` (never embeds JWTs, refresh tokens, or secrets).
- Mobile MUST validate URL scheme (`https://` or RFC1918/`*.local` HTTP) and execute `GET <server>/health` pre-flight (5s timeout) BEFORE calling `/auth/pairing/exchange`, and guard against switching to a different `paired_user_id` without user confirmation.

### Bidirectional Standalone -> Paired Merge (`SyncModule` + `ProgressMedia`)
- Prisma formal migration: `ProgressMedia.clientSideId` (`@@unique([userId, clientSideId])`) + `category` (`String?`), and unify `Measurement`, `WorkoutLog`, `WorkoutLogSet`, `UserDocument` from global `@unique clientSideId` to `@@unique([userId, clientSideId])`.
- `BatchSyncDto.MutationType`: add `UPDATE_PROFILE`, `UPDATE_SETTINGS`, `CREATE_WORKOUT_PLAN`, `UPDATE_WORKOUT_PLAN`, `DELETE_RECORD` (soft-delete tombstone), enforce `@ArrayMaxSize(200)`.
- `PullSyncResponse`: include `userProfile` (`heightCm`, `birthDate`, `sex`, `lifestyleMultiplier`) and fallback latest `measurement` if none exist within `INITIAL_PULL_WINDOW_DAYS = 90`.
- Mobile pairing merge sequence: confirm merge with user -> enqueue `LOCAL_ONLY` active + tombstoned records -> chunked `POST /sync/batch` (`<= 50` per batch sorted by dependency weight) -> sequential multipart `POST /media/progress/upload` (keeping `local_file_uri`) -> `GET /sync/pull` inside single SQLite transaction.

### Fixed Security & Bug Contracts (Sprint 3)
- `apps/api/src/nutrition/food/food.controller.ts`: MUST inject `@CurrentUser() user: JwtPayload` and pass `user.sub` (never `req.user.id`).
- `apps/mobile`: logout MUST forward `refreshToken` so Redis `auth:rt:${jti}` is revoked; workout weight target MUST prefer `weightTargetKg` then `parseFloat` fallback (no `Number("80kg") -> NaN`).
- `.github/workflows/ci.yml`: set `SHADOW_DATABASE_URL` pointing to Postgres on port `5433` (`harukaizen_shadow_db`) and create it before `prisma migrate diff`.
