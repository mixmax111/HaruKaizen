# Sprint 11 (`M12`) — Docker Pro, Admin/Restore, 2FA TOTP, API Tokens/MCP, Hybrid AI & Play Store AAB

> **Status**: **`DONE`** — pushed to `main` (v1.0.0-rc1 feature-complete).  
> **Master Blueprint**: [`docs/full-development-plan-objective.md`](../full-development-plan-objective.md)

---

## 1. Delivered Scope (`F-11-01` .. `F-11-06`)

| ID | Area | Deliverable | Key Files |
|---|---|---|---|
| **F-11-01** | Caddy Automatic HTTPS | Reverse proxy profile `--profile proxy` (`caddy:2-alpine`), security headers, gzip/zstd, `/api/v1/*` → `api:8080`, `/*` → `web:3000` | [`deploy/Caddyfile`](../../deploy/Caddyfile), [`docker-compose.prod.yml`](../../docker-compose.prod.yml), [`.env.example`](../../.env.example) |
| **F-11-02** | Admin Diagnostics & Restore | `GET /api/v1/admin/system` (`RolesGuard` + `@Roles(UserRole.ADMIN)`), PG17 latency/counts, Redis `info('memory')`, Node runtime, safe `BACKUP_DIR` listing (`:ro` mount on `api`), Web `/admin`, `scripts/restore-db.sh` (`--clean --if-exists` + schema reset + safety snapshot) | [`apps/api/src/admin/`](../../apps/api/src/admin/admin.service.ts), [`apps/web/app/admin/page.tsx`](../../apps/web/app/admin/page.tsx), [`scripts/restore-db.sh`](../../scripts/restore-db.sh) |
| **F-11-03** | Optional 2FA TOTP | RFC 6238/4226 pure `node:crypto` + Base32, AES-256-GCM encrypted secret, 8 single-use hashed recovery codes (`timingSafeEqual`), Redis step anti-replay, `Prisma.DbNull` clean disable, Web `LoginForm` 2FA challenge step + `/security` QR via `generateQrSvgData` | [`apps/api/src/auth/totp.util.ts`](../../apps/api/src/auth/totp.util.ts), [`apps/api/src/auth/totp.service.ts`](../../apps/api/src/auth/totp.service.ts), [`apps/web/components/auth/login-form.tsx`](../../apps/web/components/auth/login-form.tsx), [`apps/web/app/security/page.tsx`](../../apps/web/app/security/page.tsx) |
| **F-11-04** | Personal API Tokens & Read-Only MCP | `hk_pat_*` SHA-256 hashed tokens (`GET/POST/DELETE /api/v1/tokens`, ownership/IDOR check), read-only MCP server (`POST /api/v1/mcp` JSON-RPC 2.0 `2025-03-26`, 5 read-only tools, 2 resources, `-32601` on unknown/mutating methods, `GET /mcp/tools`, `GET /mcp/context`), Web `/security` UI + Claude Desktop/Cursor JSON snippet | [`apps/api/src/mcp/`](../../apps/api/src/mcp/mcp.service.ts), [`apps/web/app/security/page.tsx`](../../apps/web/app/security/page.tsx) |
| **F-11-05** | Hybrid Weekly AI Coach | Enriched API `ContextSnapshot`/`DataAggregatorService`/`PromptBuilderService` and Mobile `standaloneAiCoach.ts` with hydration, wearable biometrics (strict **Anti-Double-Counting** disclaimer), and weekly muscle volume heatmap (`MEV/MAV/MRV`) | [`apps/api/src/ai/aggregator/data-aggregator.service.ts`](../../apps/api/src/ai/aggregator/data-aggregator.service.ts), [`apps/api/src/ai/prompts/prompt-builder.service.ts`](../../apps/api/src/ai/prompts/prompt-builder.service.ts), [`apps/mobile/src/services/standaloneAiCoach.ts`](../../apps/mobile/src/services/standaloneAiCoach.ts) |
| **F-11-06** | GHCR Multi-Arch & Play Store AAB | GitHub Actions multi-stage `linux/amd64,linux/arm64` release workflow (`release-ghcr.yml`), `apps/mobile/app.json` (`android.versionCode: 1`, `ios.buildNumber: "1"`), Data Safety & Health Connect rationale guide | [`.github/workflows/release-ghcr.yml`](../../.github/workflows/release-ghcr.yml), [`apps/mobile/app.json`](../../apps/mobile/app.json), [`docs/play-store-release.md`](../play-store-release.md) |

---

## 2. Database Migration & Hardening

- **Prisma Migration #10**: `prisma/migrations/20261226100000_sprint11_totp_and_api_tokens/migration.sql`
  - Added `totp_enabled`, `totp_secret_encrypted`, `totp_recovery_codes_hash`, `totp_enabled_at` on `users`.
  - Added `personal_api_tokens` table (`token_hash` unique SHA-256, `token_prefix`, `scopes`, `expires_at`, `revoked_at`, `onDelete: Cascade`).
  - Zero schema drift confirmed via `prisma migrate diff --exit-code`.
- **GDPR & Privacy Hardening**:
  - `UsersService.findMe()` and `exportData()` (version `1.0.0-rc1`) strip `totpSecretEncrypted`, `totpRecoveryCodesHash`, and `tokenHash`.
  - `UsersService.deleteAccount()` cascades/deletes `personalApiToken`.
  - `RedisService.info(section)` added as a clean read-only helper for `AdminService`.

---

## 3. Verified Quality Matrix

| Check | Status | Verified Result |
|---|---|---|
| License Invariant (`! test -f LICENSE`) | **PASS** | `UNLICENSED` (no `LICENSE` file) |
| `lint:no-disabled-tests` | **PASS** | `0` warnings, `0` errors (`422` files) |
| `! rg Math.random apps/mobile/src/` | **PASS** | `0` matches |
| `verify:maestro-ids` | **PASS** | `92` mobile files (`64` static, `14` templates), `4/4` flows, `68` refs, `0` missing |
| `prisma migrate deploy` & `diff --exit-code` | **PASS** | **10 migrations**, `No difference detected.` |
| `@harukaizen/shared` Vitest | **PASS** | **13 files, 131 / 131 passed** |
| API `oxlint` & `tsc --noEmit` & `nest build` | **PASS** | `0` warnings, `0` errors (`199` files) |
| API Vitest (Unit + PG17 Integration) | **PASS** | **50 files, 357 / 357 passed** |
| API HTTP E2E (`vitest.config.e2e.ts`) | **PASS** | **1 file, 11 / 11 flows passed** (incl. **Flow 11** 2FA/PAT/MCP/IDOR/RBAC & **Flow 8** GDPR `1.0.0-rc1`) |
| Web ESLint, `tsc --noEmit`, `next build` | **PASS** | `0` warnings, `0` errors, **15 / 15 routes** (Turbopack, incl. `/security` & `/admin`) |
| Mobile `expo lint`, `tsc`, `tsconfig.test.json` | **PASS** | `0` warnings, `0` errors |
| Mobile Vitest & Android Metro Bundle | **PASS** | **14 files, 115 / 115 passed** (incl. `standaloneAiCoach.spec.ts`); `1506` modules (`2.8MB`) |
| `bash -n scripts/restore-db.sh` | **PASS** | Valid syntax |
| `docker compose -f docker-compose.prod.yml --profile proxy config` | **PASS** | Valid Compose config with Caddy HTTPS proxy & `:ro` backups mount |

---

## 4. Issues Fixed During Verification

1. `apps/api/src/auth/auth.service.spec.ts`: passed 3rd `TotpService` mock argument to `AuthController`.
2. `apps/mobile/src/services/standaloneAiCoach.spec.ts`: aligned `local_exercises` columns (`secondary_muscle_groups_json`, `created_at`), removed unknown `isCompleted` field on `CreateWorkoutLogSetInput`, and guarded duplicate `db.closeSync()` after `resetDatabaseForTests()`.
3. `docker-compose.prod.yml` & `scripts/restore-db.sh`: added `--clean --if-exists` to `db-backup` `pg_dump` and explicit `DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;` pre-restore reset so both plain and `--clean` dumps restore cleanly under `ON_ERROR_STOP=1`.
4. `apps/api/test/app.e2e-spec.ts`: awaited `fetchSolvedAltcha()` before opening outer `supertest` requests in Flow 11 (avoiding nested `server.close()`), and asserted `exportMetadata.version === '1.0.0-rc1'` in Flow 8.
