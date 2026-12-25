# Sprint 9 (`M10`) — Debug & Verify #3 (Maestro Flows + Real VM E2E + Stress Tests)

> **Status**: **`DONE`** (committed & pushed to `origin/main`)  
> **Branch**: `main`  
> **Checkpoint Gate**: **Checkpoint #3 (`M10`) — PASSED**

---

## 1. Real Bugs Caught & Fixed During Debug #3

1. **Multi-chunk `offlineSyncQueue.ts` Mid-Flight Failure Reconciliation**:
   - *Root cause*: `flushQueue` only updated Zustand state, `AsyncStorage`, and SQLite `markOutboxSynced` / `markOutboxFailed` after the entire `for (let i = 0; i < sortedQueue.length; i += BATCH_CHUNK_SIZE)` loop finished. If chunk 1 (`50` ops) succeeded on the server and chunk 2 (`10` ops) threw a network error, chunk 1 remained queued and was re-sent on retry.
   - *Fix*: Added `persistReconciliation` inside the chunk loop in [`apps/mobile/src/services/offlineSyncQueue.ts`](../../apps/mobile/src/services/offlineSyncQueue.ts) with `persistedSyncedIds` guard, and passed an empty failed map in the chunk network `catch` block so chunk-1 item errors never double-increment `retryCount`.
2. **Web `/workouts` & `/workouts/live` Unauthenticated Mount Race**:
   - *Root cause*: `Playwright` `assertCleanDiagnostics` caught transient `401 Unauthorized` console errors on direct `page.goto('/workouts')` and `page.reload()` because both pages destructured `{ user }` from `useAuth()` without waiting for `isLoading: authLoading` silent refresh to settle.
   - *Fix*: Added `if (authLoading || !user) return;` guards in [`apps/web/app/workouts/page.tsx`](../../apps/web/app/workouts/page.tsx) and [`apps/web/app/workouts/live/page.tsx`](../../apps/web/app/workouts/live/page.tsx).
3. **Playwright Hygiene (`waitForTimeout` Elimination & Trace Retention)**:
   - Removed the pre-existing `page.waitForTimeout(400)` in [`apps/web/e2e/smoke.spec.ts`](../../apps/web/e2e/smoke.spec.ts) (replaced with deterministic `waitForResponse` on `/food`).
   - Updated [`apps/web/playwright.config.ts`](../../apps/web/playwright.config.ts) to `trace: 'retain-on-failure'`.

---

## 2. Maestro Mobile E2E Catalog & Static Verifier

- **App ID**: `com.harukaizen.sovereign`
- **Flows in [`.maestro/flows/`](../../.maestro/flows/)**:
  1. `01-auth-onboarding.yaml` — standalone quick setup + `ExperienceMode` `SIMPLE → ADVANCED` (`15` refs, `0` missing)
  2. `02-live-logger-superset.yaml` — superset merge `A1`/`A2`, auto-advance focus, `END_OF_ROUND` timer, Undo cancel, finish (`20` refs, `0` missing)
  3. `03-heatmap-thresholds.yaml` — 13-group heatmap inspection, breakdown tooltip, invalid `MEV > MRV` error, valid threshold save (`20` refs, `0` missing)
  4. `04-offline-queue-recovery.yaml` — `setAirplaneMode: enabled` → offline hydration & workout mutations → pending count check → `setAirplaneMode: disabled` → sync flush (`13` refs, `0` missing)
- **Canonical `testID` & `tabBarButtonTestID` instrumentation**: `_layout.tsx`, `welcome.tsx`, `login.tsx`, `index.tsx`, `nutrition.tsx`, `profile.tsx`, `workout.tsx`, `CollapsibleExerciseCard.tsx`, `RestTimerBanner.tsx`, `MuscleVolumeHeatmapModal.tsx`, `MuscleThresholdEditorModal.tsx`.
- **Static Verifier**: [`scripts/verify-maestro-ids.mjs`](../../scripts/verify-maestro-ids.mjs) wired as `npm run verify:maestro-ids` in [`package.json`](../../package.json) and [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) (supports static, template, and ternary `testID` expressions).
- **Manual CI Workflow**: [`.github/workflows/maestro-e2e.yml`](../../.github/workflows/maestro-e2e.yml) (`workflow_dispatch` inputs: `platform`, `flow`, `api_env`; JUnit XML `if: always()`; failure screenshots/debug logs `if: failure()`).

### Manual Prerequisites for Running `maestro-e2e.yml`
The remote Linux VM does not ship an Android/iOS emulator or Maestro CLI, so full device execution runs via `workflow_dispatch`:
1. Attach a prebuilt debug binary before invoking the workflow (Android `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` or iOS simulator `.app` bundle built via EAS dev-client / `expo run`).
2. For `api_env: local-docker` or `staging`, configure the corresponding backend endpoint (`EXPO_PUBLIC_API_URL`) and test credentials/network reachability from the emulator.

---

## 3. Verification Matrix (Real VM Execution)

| Gate | Status | Observed Evidence |
|---|---|---|
| `npm run verify:maestro-ids` | **PASS** | `82` mobile files scanned (`57` static + `13` templates); **`4/4` flows, `68` id refs, `0` missing, `0` structure errors** |
| `! rg -n "waitForTimeout" apps/web/e2e` | **PASS** | `0` fixed sleeps in Web E2E |
| `apps/mobile` Vitest (incl. [`offlineStress.spec.ts`](../../apps/mobile/src/services/offlineStress.spec.ts)) | **PASS** | **`12` files, `108 / 108` passed** (`60`-op `50+10` mid-flight chunk-2 failure recovery, `0` dupes, `retryCount` guard, `ALREADY_SYNCED` replay, asymmetric superset + warmup + undo, SQLite heatmap edge cases) |
| `apps/mobile` Android Metro Bundle | **PASS** | `1497` modules bundled cleanly |
| `apps/web` Playwright Live E2E (vs built API + Web + Docker PG17 `5433` + Redis 7 `6379`) | **PASS** | **`4` files, `11 / 11` passed (`1.3m`)** — `altcha-solver` (2), `nutrition-health-hub` (2), `smoke` (6), `sprint8-volume-supersets` (1) — `0` console/page/5xx errors |
| Web ESLint & `tsc` | **PASS** | `0` errors / `0` warnings |
| Mobile `expo lint`, `tsc`, `tsc test` | **PASS** | `0` errors / `0` warnings |
| `apps/api` HTTP E2E (PG17 + Redis 7) | **PASS** | `9 / 9` flows (baseline verified in Sprint 8 `0b8d35a`) |
| `! rg -n "Math\.random\(" apps/mobile/{src,app}` | **PASS** | `0` matches |

> **Environment Note**: Because `harukaizen-redis` already binds host `127.0.0.1:6379` (colliding with `docker-compose.local.yml`), live Playwright E2E ran against the freshly built production `apps/api/dist/main.js` (`PORT=8002`) and `next start -p 3000 -H 127.0.0.1` backed directly by the live Docker PG17 (`127.0.0.1:5433`) and Redis 7 (`127.0.0.1:6379`) containers. Both temporary node processes exited cleanly with zero orphans.
