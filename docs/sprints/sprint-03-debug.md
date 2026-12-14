# Sprint 3 — Debug & Verify #1 (`M3` & `M4` → User Checkpoint #1)

**Status**: `DONE`  
**Branch**: `feat/block-1-standalone-sync` -> Fast-forward merged into `main`  
**Scope**: Zero out all ESLint/oxlint/TypeScript debt across workspaces, close remaining `NEW-01`/`NEW-02`/`NEW-06` and all `9` remaining `BUGS/` P2 items (`104 / 104` total audit closure), unblock CI (`SHADOW_DATABASE_URL` + workspace lint/test gates), prune dead legacy Mobile components, and verify Tier 1–3 API + Playwright Web E2E against a live multi-stage `docker-compose.local.yml` stack.

---

## 1. Closed Audit Items & Regressions (`104 / 104 BUGS` + `7 / 7 NEW`)

| Bug ID | File(s) Fixed | Root Cause & Resolution |
|---|---|---|
| **`NEW-01` (P0)** | `apps/api/src/nutrition/food/food.controller.ts`, `food.controller.spec.ts` | Replaced `req?.user?.id` / `req.user.id` (which resolved `undefined` under `JwtStrategy`'s `{ sub, email, role }`) with `@CurrentUser() user: JwtPayload` passing `user.sub` across all endpoints; added controller unit/ownership isolation tests. |
| **`NEW-02` (P1)** | `apps/mobile/src/stores/authStore.ts`, `apps/mobile/src/services/api.ts`, `app/(tabs)/{index,profile}.tsx`, `authStore.spec.ts` | Verified and hardened `CLOUD_PAIRED` logout to read the persisted `refreshToken`, post `POST /auth/logout` with `{ refreshToken }` under a short timeout inside `try/catch` before `clearAuthTokens()`, ensuring Redis revocation online and zero failure offline. |
| **`NEW-06` (P2)** | Monorepo lint, TS tests, Playwright & E2E suites | Eliminated all remaining Web ESLint (`70E/8W` -> `0E/0W`), API `oxlint` (`10W` -> `0E/0W`), API `tsconfig.json` test errors (`22` -> `0`), configured `apps/mobile/eslint.config.js` (`0E/0W`), populated live Playwright & API E2E suites, and resolved CI drift issues. |
| **`01b-01` (P2)** | `apps/api/src/test/test-db-teardown.ts` | Added `prisma.foodItem.deleteMany()` before `prisma.user.deleteMany()` in fallback teardown transaction. |
| **`02b-10` (P2)** | `apps/api/src/nutrition/meal-slots/meal-slots.service.ts`, `meal-slots.service.spec.ts` | Made `getOrCreateDefaultSlots()` atomic via `$transaction` + `pg_advisory_xact_lock(hashtext(userId))` and re-check inside `tx` to prevent duplicate slots on concurrent initial requests. |
| **`02c-03` (P2)** | `apps/api/src/nutrition/migrations/dedup-global-foods.migration.ts`, `.spec.ts` | Consolidated backfill + merges inside a single `$transaction(..., { timeout: 30000 })` with `SELECT ... FOR UPDATE`, batched `= ANY($2::text[])` updates, and post-commit counter updates. |
| **`02c-04` (P2)** | `apps/api/src/nutrition/migrations/run-dedup-migration.ts` | Replaced premature `process.exit()` calls inside `try`/`catch` with `process.exitCode = 1`, safe error formatting, guaranteed `finally { await prisma.$disconnect(); }`, and unhandled rejection guard on `main()`. |
| **`03b-08` (P2)** | `apps/api/src/ai/sandbox/ai-sandbox.service.ts`, `ai-plan.schema.ts`, `.spec.ts` | Switched falsy checks to nullish checks (`weightTargetKg != null`, `restSeconds ?? 90`) + `.min(0)` schema validation so `0kg` bodyweight and `0s` superset rests are preserved. |
| **`03b-09` (P2)** | `apps/api/src/ai/prompts/prompt-builder.service.ts`, `.spec.ts` | Gated `clinicalWarning` instructions on `options?.isPlanGeneration` and truncated oversized documents cleanly to remaining 30,000-character budget instead of discarding whole documents. |
| **`03b-10` (P2)** | `apps/api/src/ai/knowledge/knowledge.service.ts`, `nest-cli.json` | Verified existing fix warns loudly on missing/empty knowledge files and copies `**/*.md` assets during NestJS build. |
| **`04-08` (P2)** | `apps/web/components/auth/{login-form,register-form}.tsx` | Set `showSplash(true)` before `login()` mutates `user` and guarded redirect `useEffect` with `!showSplash`. |
| **`04-09` (P2)** | `apps/web/components/auth/altcha-challenge.tsx` | Verified existing fix aborts in-flight work and guards timers with `isMountedRef`, `runIdRef`, and `AbortController`. |
| **`04-10` (P2)** | `apps/web/lib/altcha-solver.ts`, `apps/web/e2e/altcha-solver.spec.ts`, `apps/mobile/src/utils/altchaSolver.ts`, `.spec.ts` | Replaced Latin1 `charCodeAt & 0xff` / raw `btoa` with UTF-8 `TextEncoder` encoding on both Web and Mobile and verified multi-byte UTF-8 PoW (`caffè 🚀`). |
| **`05b-10` (P2)** | `apps/web/components/nutrition/CreateRecipeModal.tsx` | Added 250ms debounced ingredient search with `AbortController` + sequence guard, enforced `foodItemId` without `customFoodName`, reset state cleanly via unmounting wrapper (`CreateRecipeDialog`), and moved search results dropdown from `position: absolute` into normal modal scroll flow after Playwright E2E caught it obstructing the `Annulla` footer button. |

---

## 2. Debt Cleanup, Dead Code & CI Enhancements

- **Dead Mobile Component Removal**: Audited `apps/mobile` imports and safely removed 3 unreferenced legacy components containing zero unique active logic:
  - Deleted `apps/mobile/src/components/nutrition/BarcodeScannerModal.tsx`
  - Deleted `apps/mobile/src/components/RestTimer.tsx`
  - Deleted `apps/mobile/src/components/FloatingRestPill.tsx`
- **Mobile ESLint Configuration**: Committed `apps/mobile/eslint.config.js` (`eslint-config-expo/flat`) and cleaned every runtime/test lint issue (`0E / 0W`).
- **API Test Environment Isolation**: Updated `apps/api/src/auth/altcha.service.spec.ts` so `ALTCHA_HMAC_KEY` and `NODE_ENV` from shell/CI environments do not leak into the mock `ConfigService` production-missing check.
- **CI Pipeline Hardening (`.github/workflows/ci.yml`)**: Added `feat/**` triggers, created `harukaizen_shadow_db` via `pg` before `prisma migrate diff` (`SHADOW_DATABASE_URL` on PG17 `5433`), and added lint, `tsc`, Mobile Vitest, and API HTTP `test:e2e` stages.
- **Test Infrastructure & Sign-Off Docs**: Created [`docs/TEST_INFRA.md`](../TEST_INFRA.md) and [`docs/TEST_READY.md`](../TEST_READY.md); removed temporary `PROJECT.md` scratchpad.

---

## 3. Full Verification Results (All Post-Edit Gates Green)

- **Prisma (`harukaizen-db` PG17 `127.0.0.1:5433`)**: `npx prisma generate` + `prisma migrate diff --from-config-datasource --to-migrations ./prisma/migrations --exit-code` -> **PASS (`0` drift)**.
- **Lint & TypeScript (`0` Errors, `0` Warnings Across Entire Monorepo)**:
  - `npm run lint:no-disabled-tests`: **`0W / 0E`** across `331` files
  - `npm run lint --workspace=api`: **`0W / 0E`** (`oxlint`, `161` files)
  - `npm run lint --workspace=web`: **`0E / 0W`** (`eslint` v9)
  - `npm run lint --workspace=mobile`: **`0E / 0W`** (`expo lint`)
  - `npx tsc --noEmit` on `apps/api/tsconfig.json`, `apps/web/tsconfig.json`, `apps/mobile/tsconfig.json`, `apps/mobile/tsconfig.test.json`, and `packages/shared`: **`0` errors**
- **Tier 1–2 Unit, Integration & Bundle Suites**:
  - `@harukaizen/shared`: **`5` files, `64 / 64` tests passed**
  - `apps/api` (`vitest run` vs live PG17 + Redis 7): **`40` files, `250 / 250` tests passed** (`nest build` OK)
  - `apps/mobile` (`vitest run --config vitest.config.mts`): **`11` files, `83 / 83` tests passed**; `expo export --platform android --no-bytecode` OK (`1478` modules, `26` assets); zero `Math.random()` matches
  - `apps/web` (`next build`): **`12 / 12` routes compiled cleanly**
- **Tier 3 Live Docker E2E (`docker-compose.local.yml`) & Prod Audit**:
  - Local containers (`hk-postgres-local`, `hk-redis-local`, `hk-api-local`, `hk-web-local`) built & reached `healthy` status (`/api/v1/health` reported PG17 + Redis 7 `CONNECTED`; `http://127.0.0.1:3000` returned `200 OK`).
  - `apps/api` Supertest HTTP E2E (`test:e2e`): **`1` file, `7 / 7` flows passed in `8.38s`**.
  - `apps/web` Playwright E2E (`test:e2e` on Chrome 158 vs `http://127.0.0.1:3000`): **`2` files, `8 / 8` specs passed in `34.2s`** (caught and fixed real overlay overlap bug in `CreateRecipeModal.tsx`).
  - `docker-compose.prod.yml config`: confirmed non-zero failure without required secrets and **zero published host ports** for `postgres` and `redis`.
  - Clean teardown (`docker compose -f docker-compose.local.yml down -v`) + dev PG17/Redis 7 restored cleanly.

---

## 4. Checkpoint #1 Decision Gate

Block 1 (`Sprints 0–3`: Repo Consolidation, `experienceMode`, Standalone Mobile SQLite + QR Pairing + Bidirectional Merge, Zero Lint/BUGS, Full Tier 1–3 Docker E2E) is **complete and merged to `main`**.

**Next Milestone (Awaiting User Approval)**: Start **Block 2 (Sprints 4–6: Nutrition V2 2-Second Fast Logging, Adaptive TDEE V2/V3, Hydration, Micronutrients `JSONB` & Italian CREA/INRAN Catalog)** on a fresh feature branch.
