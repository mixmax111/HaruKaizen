# Sprint 8 (`M9`) — Weekly Muscle Volume Heatmap (`MEV / MAV / MRV`) & Supersets / Circuits

> **Status**: **`DONE`** (committed & pushed to `origin/main`)  
> **Branch**: `main`  
> **Scope**: Spec A1 (13-group anatomical muscle volume heatmap + 3-tier `MEV / MAV / MRV` thresholds) & Spec A2 (Supersets & Circuits data model, auto-dissolution, `getNextActiveSet` state machine, context-aware `INTRA_BLOCK` / `END_OF_ROUND` Rest Timer, `SIMPLE` & `ADVANCED` UI parity).

---

## 1. Deliverables Summary

### 1.1 `@harukaizen/shared`
- [`packages/shared/src/workout/muscle-volume.ts`](../../packages/shared/src/workout/muscle-volume.ts) + `muscle-volume.spec.ts`: 13 anatomical muscle groups mapped deterministically to 6 legacy macro categories, fractional set counting (`1.0` primary, configurable `0.5` secondary deduplicated, warmup/skipped excluded, unilateral `1` set), 3-tier threshold resolution (`mesocycle` → `user` → `default`), ordering validation (`0 <= MEV <= MAV_min <= MAV_max <= MRV`), and 5-state heatmap classification (`NO_DATA`, `BELOW_MEV`, `OPTIMAL_MAV`, `APPROACHING_MRV`, `OVER_MRV`).
- [`packages/shared/src/workout/superset-blocks.ts`](../../packages/shared/src/workout/superset-blocks.ts) + `superset-blocks.spec.ts`: `WorkoutBlockType` (`STRAIGHT | SUPERSET | CIRCUIT`), `normalizeExerciseBlocks` (auto-dissolves blocks with `< 2` exercises to `STRAIGHT`), `assignBlockLabels` (`A1`/`A2`/`B1`), `createBlockFromExercises`, `removeExerciseFromBlock`, `getNextActiveSet`, and `resolveUndoSetEffect`.
- [`packages/shared/src/workout/timer-machine.ts`](../../packages/shared/src/workout/timer-machine.ts) + `timer-machine.spec.ts`: extended with `RestTimerKind` (`STANDARD | INTRA_BLOCK | END_OF_ROUND`).

### 1.2 Database & Persistence (`Prisma #8` + `Mobile SQLite v6`)
- [`schema.prisma`](../../schema.prisma) & [`prisma/migrations/20261225160000_sprint8_muscle_volume_and_supersets/`](../../prisma/migrations/20261225160000_sprint8_muscle_volume_and_supersets/): anatomical muscle columns + 58-exercise seed backfill, `WorkoutDayExercise` & `WorkoutLogExercise` block metadata (`blockId`, `blockType`, `blockPosition`, `roundRestSeconds`, `intraBlockRestSeconds`, `orderIndex`), and `muscle_volume_thresholds`.
- [`apps/mobile/src/db/migrations.ts`](../../apps/mobile/src/db/migrations.ts): bumped `CURRENT_DB_VERSION = 6` with `local_muscle_volume_thresholds`, block columns, seed parity, and non-destructive `v1..v5 -> v6` upgrade tests.
- [`apps/mobile/src/db/repositories/muscleVolumeRepository.ts`](../../apps/mobile/src/db/repositories/muscleVolumeRepository.ts), `exerciseRepository.ts`, and `workoutRepository.ts`.

### 1.3 Backend API (`apps/api`)
- [`apps/api/src/workout/volume/`](../../apps/api/src/workout/volume/): `GET /api/v1/workout/volume/heatmap`, `GET/PUT /api/v1/workout/volume/thresholds`, `DELETE /api/v1/workout/volume/thresholds/:muscleGroup` (emitting dual camelCase + snake_case keys and `macroSummary` array).
- [`apps/api/src/workout/plans/`](../../apps/api/src/workout/plans/) & [`apps/api/src/workout/logs/`](../../apps/api/src/workout/logs/): block normalization on save, `DELETE /exercises/:exerciseId/sets/:setId` (Undo), `PATCH /exercises/:exerciseId/skip`, `PATCH /:id/exercises/reorder`.
- [`apps/api/src/sync/sync.service.ts`](../../apps/api/src/sync/sync.service.ts) & [`apps/api/src/users/users.service.ts`](../../apps/api/src/users/users.service.ts): `UPSERT_MUSCLE_THRESHOLD` and superset `CREATE_WORKOUT_LOG` sync push/pull parity + GDPR export/delete coverage.
- [`apps/api/test/app.e2e-spec.ts`](../../apps/api/test/app.e2e-spec.ts): added **Flow 9** validating superset creation, 1-exercise auto-dissolution, warmup exclusion, Undo `DELETE`, skip, reorder, heatmap 13 groups + 6 legacy macros, threshold `400` validation / `200` override / `DELETE` reset, and `/api/v1/sync/batch` + `/pull` parity.

### 1.4 Web (`apps/web`) & Mobile (`apps/mobile`) UI
- Web: `MuscleVolumeHeatmapPanel.tsx`, `VolumeThresholdsModal.tsx` (mounted in `/workouts`), `WorkoutPlanBuilderModal.tsx` (superset/circuit grouping), and [`apps/web/app/workouts/live/page.tsx`](../../apps/web/app/workouts/live/page.tsx) (reload persistence via `sessionStorage` + module-level helpers, `A1`/`A2` slot badges, merge/unmerge/skip, `END_OF_ROUND`/`INTRA_BLOCK` timer, Undo `DELETE`, `ADVANCED` intra-block rest/auto-advance/reorder).
- Mobile: `MuscleVolumeHeatmapModal.tsx`, `MuscleThresholdEditorModal.tsx` (derived `useMemo` + keyed content eliminating `set-state-in-effect`), `useRestTimer.ts` (`restKind`, `contextLabel`, `AppState` foreground recovery), `RestTimerBanner.tsx`, `CollapsibleExerciseCard.tsx`, and [`apps/mobile/app/(tabs)/workout.tsx`](../../apps/mobile/app/(tabs)/workout.tsx) wired with canonical Sprint 9 Maestro `testID`s.

---

## 2. Verification Gate Results

| Check | Result | Evidence |
|---|---|---|
| `! test -f LICENSE` | **PASS** | All-rights-reserved invariant preserved |
| `npm run build:shared` | **PASS** | `@harukaizen/shared` compiled cleanly |
| Prisma migrations (`PG17`) | **PASS** | `8` migrations deployed, `0` schema drift |
| `npm run lint:no-disabled-tests` | **PASS** | `0` disabled tests |
| `@harukaizen/shared` Vitest | **PASS** | `12` files, `125 / 125` passed |
| API `oxlint`, `tsc`, `nest build` | **PASS** | `0` errors / `0` warnings |
| API Vitest (Unit + PG17 Int) | **PASS** | `44` files, `340 / 340` passed |
| API HTTP E2E (`vitest.config.e2e.ts`) | **PASS** | `1` file, `9 / 9` flows passed (incl. Flow 9) |
| Web ESLint, `tsc`, `next build` | **PASS** | `0` errors / `0` warnings, `12 / 12` routes compiled (Turbopack) |
| Mobile `expo lint`, `tsc`, `tsc test` | **PASS** | `0` errors / `0` warnings |
| Mobile Vitest (`vitest.config.mts`) | **PASS** | `11` files, `103 / 103` passed |
| Mobile Android Metro Bundle | **PASS** | `1497` modules bundled cleanly |
| `! rg -n "Math\.random\(" apps/mobile/{src,app}` | **PASS** | `0` matches |

---

## 3. Fixes Applied During Finalization
- Fixed `randomUUID` import, switched Flow 9 sync call from `/api/v1/sync/push` to `/api/v1/sync/batch` (`{ id, type, timestamp, payload }`), and updated `macroSummary` assertion to check array item `.macroCategory`.
- Extracted `clearPersistedLiveTimer` / `persistLiveTimer` to module scope in `apps/web/app/workouts/live/page.tsx` to resolve `react-hooks/purity`.
- Refactored `MuscleVolumeHeatmapModal.tsx` (`useMemo` instead of effect `setState`) and `MuscleThresholdEditorModal.tsx` (`key`-scoped reset + `handleSelectMesocycle` + `readonly T[]`) to achieve `0` ESLint errors and `0` warnings on Mobile.
- Noted pre-existing `offlineSyncQueue.ts` multi-chunk flush gap for Sprint 9 (`flushQueue` reconciles after all chunks finish instead of per-chunk).
