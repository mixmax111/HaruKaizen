# Sprint 0 — Prep, Git Consolidation & Living Docs (`M0`)

**Status**: `DONE`  
**Scope**: Consolidate `feat/docker-sync-parity` into `main`, align root project documentation with actual codebase reality, author the 12-sprint master development plan (`docs/full-development-plan-objective.md`), and initialize continuous sprint tracking (`docs/sprints/STATUS.md`).  
**Consolidated Base**: `main` @ `25c7c46` (PR #1 fast-forward merge of `feat/docker-sync-parity` `bf8ff84` over `5c6b18c`).

---

## 1. Completed Deliverables

| ID | Deliverable | Outcome | Details |
|---|---|---|---|
| **F-00-01** | Git Consolidation (`feat/docker-sync-parity` -> `main`) | **DONE** | Executed `git fetch origin --prune`, verified `git diff bf8ff84..origin/main` was empty, fast-forwarded local `main` from `5c6b18c` to `25c7c46`, verified `git merge-base --is-ancestor feat/docker-sync-parity main` exited `0`, and verified `gh api repos/mixmax111/HaruKaizen/branches/main/protection` (`HTTP 404 — Branch not protected`). |
| **F-00-02** | Living Root Docs & Hygiene | **DONE** | Updated `README.md`, `README.en.md`, `ROADMAP.md`, `CONTRIBUTING.md`, and `.gitignore`: aligned Expo SDK `52` -> `58` (`~58.1.1`, RN `0.88.1`, React `19.3.0`), Soft & Zen UI, `docker-compose.yml`/`local.yml`/`prod.yml` (`db-backup`, zero host DB/Redis ports), Redis distributed throttler & RT rotation/revocation, Sync PULL (`GET /api/v1/sync/pull`), Mobile direct OFF + `RecipeEditorModal` + `/insights`, Web `/register` initial weight & `WorkoutPlanBuilderModal`, production-safe `prisma/seed.ts` (58 exercises, 10 `CERTIFIED_SEED` foods), formal `npm run db:migrate:deploy` (no `db:push`), fixed clone URL to `mixmax111/HaruKaizen.git`, updated SetType migration command to `scripts/migrate-settype.cjs`, removed all local Windows filesystem URIs, clarified bare-metal Web port `3001` vs Docker `3000`, and preserved **`UNLICENSED` (All Rights Reserved)** with zero `LICENSE` file. |
| **F-00-03** | Master Development Plan Document | **DONE** | Created [`docs/full-development-plan-objective.md`](../full-development-plan-objective.md) (`# HaruKaizen — Full Development Plan & Final Objective`) detailing the v1.0 hybrid vision, verified baseline, architectural guardrails, all 12 sprints across Blocks 1–4, 4-tier testing pyramid, and checkpoint protocol. |
| **F-00-04** | Persistent Sprint Tracking | **DONE** | Created [`docs/sprints/STATUS.md`](STATUS.md) (only Sprint 0 marked `DONE`; Sprints 1–12 strictly `PLANNED`; verified `BUGS/` `95/104` + `NEW-01..07`, lint/tsc/test/CI baselines) and this `sprint-00.md` execution log. |

---

## 2. Modified & Created Files (`8` Explicit Deliverables)

1. `README.md`
2. `README.en.md`
3. `ROADMAP.md`
4. `CONTRIBUTING.md`
5. `.gitignore`
6. `docs/full-development-plan-objective.md` *(new)*
7. `docs/sprints/STATUS.md` *(new)*
8. `docs/sprints/sprint-00.md` *(new)*

---

## 3. Verification Summary (Verified on `main` @ `25c7c46`)

- **License Check**: Confirmed zero `LICENSE` files exist in the repository (`UNLICENSED` posture preserved).
- **Hygiene & Link Checks**: Confirmed zero local Windows filesystem URIs, legacy clone URL typos, or nonexistent `.sql` SetType script references across all modified/created docs, zero `db:push` recommendations, and all relative markdown links resolve to existing files.
- **Static & Unit Suite Baseline**:
  - `npm test --workspace=@harukaizen/shared`: **PASS** (`4 files, 60/60 tests passed`)
  - `npx tsc --noEmit -p packages/shared/tsconfig.json`: **PASS** (`exit 0`)
  - `npm run lint:no-disabled-tests`: **PASS** (`0 warnings, 0 errors` on `280` files)
  - `npm run lint --workspace=api`: **PASS** (`oxlint`: `0 errors, 10 warnings` on `155` files)
  - `npx tsc --noEmit -p apps/api/tsconfig.build.json`: **PASS** (`exit 0`)
  - `npx tsc --noEmit -p apps/web/tsconfig.json`: **PASS** (`exit 0`)
  - `npx tsc --noEmit -p apps/mobile/tsconfig.json`: **PASS** (`exit 0`)
  - `npx vitest run apps/mobile/src/services/offlineSyncQueue.spec.ts`: **PASS** (`1 file, 9/9 tests passed`)
  - `apps/api` non-DB unit suite (excluding 4 live-Postgres specs): **PASS** (`31 files, 179/179 tests passed`)
- **Known Open Baseline Items Handed Over to Block 1 (Sprints 1–3)**:
  - `NEW-01` P0 (`food.controller.ts` `req.user.id`), `NEW-02` P1 (mobile logout RT revocation), `NEW-03` P1 (`workout.tsx` `"80kg"` `NaN`), `9` remaining `BUGS/` P2 items, `75E/8W` Web ESLint errors, `13E/11W` unconfigured Mobile ESLint, `22` API test `tsconfig.json` errors, `.github/workflows/ci.yml` `SHADOW_DATABASE_URL` port `5433` mismatch (`P1001`), and empty E2E stubs.

---

## 4. Next Step

Begin **Block 1 — Sprint 1 (`M1`)**: implement `experienceMode: SIMPLE | ADVANCED` (`Simple ↔ Avanzata`) across `@harukaizen/shared`, Prisma migration, `apps/api`, `apps/web`, and `apps/mobile`, alongside the `expo-sqlite` + FTS5 local persistence core and Expo Dev Build / `eas.json` configuration.
