# Sprint 12 (`M13`) — Debug & Verify #4 (`v1.0.0-rc1` Release Candidate Sign-Off)

> **Status**: **`DONE`** — **Checkpoint #4 `PASSED`**, all Sprints 0–12 complete on `main`.  
> **Prior Sprint**: [`sprint-11.md`](sprint-11.md) (`f4f599c`).  
> **Master Blueprint**: [`docs/full-development-plan-objective.md`](../full-development-plan-objective.md)

---

## 1. 4-Tier Verification Pyramid (`v1.0.0-rc1`)

| Tier | Scope / Runner | Status | Verified Result |
|---|---|---|---|
| **Tier 1 — Shared & Static/Security** | Vitest (`@harukaizen/shared`), `oxlint`, ESLint, `tsc`, Prisma diff, license & secret scans | **PASS** | Shared **`13` files / `131/131`**, `lint:no-disabled-tests` **`0/0` (`423` files)**, zero `Math.random()` in mobile src, zero `waitForTimeout` in Playwright, zero hardcoded private keys/tokens, `! test -f LICENSE` (`UNLICENSED`), **`10` Prisma migrations / `0` drift** |
| **Tier 2 — Service & PG17/SQLite Integration** | API Vitest (unit + PG17 integration), Mobile Vitest (`NodeSqliteAdapter` + `expo-sqlite` v7/FTS5) | **PASS** | API **`50` files / `357/357`**, Mobile **`14` files / `115/115`**, Android Metro bundle **`1506` modules (`2.8MB`)** |
| **Tier 3 — API HTTP E2E** | Supertest + live PG17 + Redis 7 (`vitest.config.e2e.ts`) | **PASS** | **`11 / 11` flows passed** (`8.88s` tests) — Auth/ALTCHA, QR Pairing, Food CoW/IDOR, `experienceMode`, Sync Push/Pull, Nutrition V2/V3/CREA/Hydration/Micros/TDEE, Muscle Volume/Supersets, Wearables Bridge (HMAC/XXE/dedup/Anti-Double-Counting), **2FA TOTP / PAT / Read-Only MCP / Admin RBAC**, GDPR export `1.0.0-rc1` & account deletion |
| **Tier 4 — Web & Mobile E2E** | Playwright Chromium (`apps/web/e2e/`) vs built API (`:8002`) + Next.js 16 (`:3000`); Maestro static verifier | **PASS** | Playwright **`5` files / `14 / 14` passed (`1.8m`)**, `0` console/page/5xx errors, `0` `waitForTimeout`; Maestro **`4 / 4` flows (`92` files, `68` refs, `0` missing)** + manual CI workflow |

---

## 2. Live Playwright Web E2E Breakdown (`5` files, `14 / 14` passed)

1. `e2e/altcha-solver.spec.ts` (`2/2`): UTF-8 multi-byte ALTCHA PoW solver correctness.
2. `e2e/nutrition-health-hub.spec.ts` (`2/2`): `SIMPLE` (micro hiding, Hydration add/undo, CREA badge, Favorites/Recents, Copy Day) & `ADVANCED` (18 micronutrients, V3 cycling, Adaptive TDEE).
3. `e2e/smoke.spec.ts` (`6/6`): Landing + Light/Dark theme, registration + ALTCHA + splash, `Semplice ↔ Avanzata` reload persistence, Recipes/LogFood modals, Workouts & Live session, Progress & Web → Mobile QR Pairing SVG lifecycle.
4. `e2e/sprint8-volume-supersets.spec.ts` (`1/1`): Superset plan builder, live A1/A2 session with Undo, MEV/MAV/MRV heatmap threshold persistence.
5. `e2e/sprint10-11-pro.spec.ts` (`3/3`):
   - `/wearables`: Anti-Double-Counting disclaimer (`Solo informativo — non sommato al bilancio calorico`), HMAC secret rotation, CSV upload (`1` imported).
   - `/security`: 2FA TOTP QR SVG + Base32 manual secret rendering, PAT creation (`hk_pat_*`), instant revocation (`Revocato`).
   - `/admin` RBAC + Theme + Experience Mode: non-ADMIN sidebar hides `Sistema`, direct `/admin` renders `Accesso riservato agli amministratori` with zero 403/5xx/console errors, Light ↔ Dark and `Semplice ↔ Avanzata` toggles verified cleanly.

---

## 3. Live PostgreSQL 17 Disaster-Recovery Drill (`scripts/restore-db.sh`)

Executed on disposable database `harukaizen_restore_drill` inside `harukaizen-db` (PG17):
1. Deployed all **`10 / 10` Prisma migrations** from empty DB.
2. Inserted canary rows in `users`, `user_settings`, and `daily_biometrics`.
3. Created compressed dump with `pg_dump --clean --if-exists | gzip` (`9.0K`).
4. Confirmed `./scripts/restore-db.sh --dry-run` validates gzip integrity without modifying data.
5. Simulated total data loss (`DELETE` -> `0` rows in `users`).
6. Executed `./scripts/restore-db.sh --yes` -> created pre-restore safety snapshot, cleanly reset `public` schema under `ON_ERROR_STOP=1`, restored dump, verified `users` count = `1` and exact canary tuple `canary@drill.local|ADVANCED|12345|RMSSD`.
7. Dropped `harukaizen_restore_drill` and removed temporary `/tmp/*.sql.gz` artifacts via EXIT trap.

---

## 4. OWASP, Privacy & Design Invariant Audit

- **Secrets & Tokens**: Zero hardcoded private keys, `ghp_*`, or `sk-*` tokens in `apps/`, `packages/`, `deploy/`, `scripts/`.
- **2FA & PAT Storage**: TOTP secrets encrypted with AES-256-GCM; recovery codes SHA-256 hashed and compared with `timingSafeEqual`; `hk_pat_*` tokens stored strictly as SHA-256 hashes; `findMe()` and GDPR `export-data` strip all secret/hash fields.
- **RBAC & IDOR**: `GET /api/v1/admin/system` enforces `RolesGuard` + `@Roles(UserRole.ADMIN)` (`403` for `USER`); `DELETE /api/v1/tokens/:id` verifies ownership (`403` cross-user); MCP strictly read-only (`-32601` for unknown/mutating methods).
- **Wearables Security**: `rawBody` HMAC-SHA256 verification + ±5 min replay window + XXE DOCTYPE/ENTITY rejection (`400`).
- **Clinical & Anti-Double-Counting Guardrails**: Preserved across Shared, API `DataAggregatorService`/`PromptBuilderService`, Mobile `standaloneAiCoach.ts`, Web `/wearables`, and MCP tools.
- **UI QA**: Light (*Washi & Matcha*) / Dark (*Zen Charcoal*) and `Simple ↔ Avanzata` toggles verified live in Playwright with zero console/page/5xx errors.
- **Licensing**: Remains **`UNLICENSED` (All Rights Reserved)** with no `LICENSE` file.

---

## 5. `v1.0.0-rc1` Sign-Off

All **13 milestones (`Sprint 0..12`, `M0..M13`)** and **4 Debug & Verify Checkpoints** are complete and pushed to `origin/main`.
