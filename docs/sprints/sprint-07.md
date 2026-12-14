# Sprint 7 — Gym Pro: Ghost Sets, Progressive Overload, Automatic 1RM / PR Detection, Longitudinal Charts & Barbell Plate / Warm-up Tools (`M8`)

**Status**: `DONE`  
**Branch**: `main` (merged `feat/block-3-gym-pro-analytics` `8123573` and pushed directly to `main` per user workflow update)  
**Scope**: Upgrade the workout logging and progression loop across `@harukaizen/shared`, PostgreSQL/Prisma, NestJS API, Next.js Web, and Expo SQLite Mobile (`CURRENT_DB_VERSION = 5`) with inline previous-session **Ghost sets**, deterministic **Progressive Overload** nudges, automatic **Estimated 1RM** (`Epley`, `Brzycki`, `Average`) & **PR** detection (`WEIGHT_PR`, `E1RM_PR`, `VOLUME_PR`), longitudinal progression charts, configurable **Barbell Plate Calculator** (`gymPlatePreferences`), and **4-step Warm-up Ramp Generator**, alongside monorepo local dev/runtime fixes for Windows/Next.js 16.

---

## 1. Completed Deliverables

| ID | Deliverable | Outcome | Details |
|---|---|---|---|
| **F-07-01** | Shared Gym Pro Engines (`@harukaizen/shared`) | **DONE** | Built [`packages/shared/src/workout/progression.ts`](../../packages/shared/src/workout/progression.ts) (`calculateEstimated1RM`, `parseRepsTargetRange`, `buildExerciseProgressionSeries`, `detectExercisePRs`, `buildExerciseGhostAndOverload`) and [`packages/shared/src/workout/plate-calculator.ts`](../../packages/shared/src/workout/plate-calculator.ts) (`STANDARD_METRIC_PLATES_KG`, `DEFAULT_GYM_PLATE_PREFERENCES`, `normalizeGymPlatePreferences`, `calculateBarbellPlates`, `generateWarmupRamp`), re-exported via [`packages/shared/src/index.ts`](../../packages/shared/src/index.ts) with unit tests in `progression.spec.ts` and `plate-calculator.spec.ts`. |
| **F-07-02** | API Gym Pro Endpoints & Sync/GDPR Parity | **DONE** | Added [`GhostBatchDto`](../../apps/api/src/workout/logs/dto/workout-log.dto.ts), `POST /workout/logs/ghost-batch`, `GET /workout/logs/records`, `GET /workout/logs/exercises/:exerciseId/history`, and `summary.newPRs` computation inside [`WorkoutLogsService`](../../apps/api/src/workout/logs/workout-logs.service.ts). Extended [`UpdateSettingsDto`](../../apps/api/src/settings/dto/update-settings.dto.ts), [`SettingsService`](../../apps/api/src/settings/settings.service.ts), [`SyncService`](../../apps/api/src/sync/sync.service.ts), and [`UsersService`](../../apps/api/src/users/users.service.ts) (`findMe` & GDPR `exportData`) to validate, merge, normalize, and sync `gymPlatePreferences`. |
| **F-07-03** | Web Gym Pro Logger & Progression Charts | **DONE** | Created [`PlateCalculatorModal.tsx`](../../apps/web/components/workouts/PlateCalculatorModal.tsx) and [`ExerciseProgressionPanel.tsx`](../../apps/web/components/workouts/ExerciseProgressionPanel.tsx) (Recharts progression visualization with PR markers, `Epley` / `Brzycki` / `Media` toggle, and overload hints). Mounted longitudinal progression panel in `/workouts` and wired inline Ghost sets, Overload nudges, live `PR!` badges, `Dischi / Warm-up` modal, and `newPRs` finish modal celebration in `/workouts/live`. |
| **F-07-04** | Mobile Offline Gym Pro & SQLite `v5` | **DONE** | Implemented `getExerciseHistoryAndProgression`, `getExerciseGhostBatch`, `listExercisePersonalRecords`, and `detectSessionPrsFromLocalHistory` inside [`workoutRepository.ts`](../../apps/mobile/src/db/repositories/workoutRepository.ts), persisted `gymPlatePreferences` across [`settingsRepository.ts`](../../apps/mobile/src/db/repositories/settingsRepository.ts) and bidirectional sync, created [`PlateCalculatorModal.tsx`](../../apps/mobile/src/components/PlateCalculatorModal.tsx) and [`ExerciseProgressionModal.tsx`](../../apps/mobile/src/components/ExerciseProgressionModal.tsx) (`react-native-svg`), and wired inline Ghost/Overload/`PR!` hints and post-workout PR banner into [`CollapsibleExerciseCard.tsx`](../../apps/mobile/src/components/CollapsibleExerciseCard.tsx) & [`workout.tsx`](../../apps/mobile/app/(tabs)/workout.tsx). |
| **B-07-05** | Local Dev Auto-Build Hooks & React 19 Web Fixes | **DONE** | Fixed stale `@harukaizen/shared` / Prisma client DX after pulls by adding `build:shared`, `predev*`, and updated `postinstall` scripts in [`package.json`](../../package.json), `prestart:dev` / `prebuild` in [`apps/api/package.json`](../../apps/api/package.json), and `predev` / `prebuild` in [`apps/web/package.json`](../../apps/web/package.json). Eliminated the React 19 `<script>` tag console error by moving pre-paint theme initialization from [`apps/web/app/layout.tsx`](../../apps/web/app/layout.tsx) into [`apps/web/lib/theme-context.tsx`](../../apps/web/lib/theme-context.tsx) (`useInsertionEffect`), and added defensive enum fallbacks in [`apps/web/lib/experience-mode-context.tsx`](../../apps/web/lib/experience-mode-context.tsx). |

---

## 2. Database & Sync Parity Migrations

- **Prisma Formal Migration (`prisma/migrations/20261214060000_sprint7_gym_pro_indexes_and_plate_prefs/migration.sql`)**:
  - `ALTER TABLE "user_settings" ADD COLUMN "gym_plate_preferences" JSONB;`
  - Created progression lookup indexes: `workout_logs_user_id_deleted_at_finished_at_date_idx`, `workout_log_exercises_exercise_id_workout_log_id_idx`, and `workout_log_sets_workout_log_exercise_id_order_index_idx`.
- **Mobile SQLite Non-Destructive Upgrade (`apps/mobile/src/db/migrations.ts`)**:
  - Bumped `CURRENT_DB_VERSION = 5`, added `local_settings.gym_plate_preferences_json TEXT`, and created `idx_local_workout_logs_history`, `idx_local_workout_log_ex_lookup`, and `idx_local_workout_log_sets_order`; verified `v1->v5`, `v2->v5`, `v3->v5`, and `v4->v5` non-destructive upgrades in [`apps/mobile/src/db/db.spec.ts`](../../apps/mobile/src/db/db.spec.ts).

---

## 3. Full Verification Summary (`task-1922` & `task-1943`, All Gates Green Post-Edit)

- **Prisma & Docker PG17 (`harukaizen-db` `127.0.0.1:5433`)**:
  - `npx prisma generate` (`v7.10.0`): **PASS**
  - `npx prisma migrate deploy` (`7` migrations total): **PASS**
  - `npx prisma migrate diff --from-config-datasource --to-migrations ./prisma/migrations --exit-code`: **PASS (`0` drift)**
- **Static & Hygiene Gates**:
  - `! test -f LICENSE`: **PASS**
  - `npm run lint:no-disabled-tests`: **PASS (`0` warnings / `0` errors across `365` files)**
  - `npm run lint --workspace=api`: **PASS (`0` warnings / `0` errors across `170` files)**
  - `npm run lint --workspace=web`: **PASS (`0` errors / `0` warnings)**
  - `npm run lint --workspace=mobile`: **PASS (`0` errors / `0` warnings)**
  - `npx tsc --noEmit` (`apps/api/tsconfig.json`, `apps/web/tsconfig.json`, `apps/mobile/tsconfig.json`, `apps/mobile/tsconfig.test.json`): **PASS (`0` errors)**
  - `! rg -n "Math\.random\(" apps/mobile/src apps/mobile/app`: **PASS (`0` matches)**
- **Automated Test & Build Suites**:
  - **`@harukaizen/shared`** (`build` + `vitest`): **PASS — `10` files, `86 / 86` tests passed**
  - **`apps/api`** (`nest build` + `vitest` unit/integration vs live PG17 & Redis 7): **PASS — `42` files, `307 / 307` tests passed**
  - **`apps/api` HTTP E2E** (`test:e2e`): **PASS — `1` file (`test/app.e2e-spec.ts`), `8 / 8` flows passed (`5.60s` tests / `10.86s` total)**
  - **`apps/mobile`** (`vitest` + Android Metro bundle): **PASS — `11` files, `95 / 95` tests passed**; `expo export --platform android --no-bytecode` **PASS (`1492` modules, `26` assets, exported `dist`)**
  - **`apps/web`** (`next build` Turbopack): **PASS — `12 / 12` routes compiled cleanly**

---

## 4. Next Step

Proceed to **Sprint 8 (`M9`: Gym Analytics)** — Supersets & Circuits grouping (`supersetGroupId`) across Prisma / API / Web / Mobile + Weekly Muscle Volume Heatmap (`MEV` / `MAV` / `MRV`).
