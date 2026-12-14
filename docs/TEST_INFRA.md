# HaruKaizen — Test Infrastructure & Verification Runbook

This document describes the automated 4-tier quality and verification infrastructure established in Sprint 3 (`M3` / `M4`) across `@harukaizen/shared`, `apps/api`, `apps/web`, `apps/mobile`, Prisma PostgreSQL 17 migrations, Docker Compose stacks, and GitHub Actions CI.

---

## 1. Test & Verification Pyramid

| Tier | Scope | Tools & Config | Target Environment | Sprint Status |
|---|---|---|---|---|
| **Tier 0 — Static & Hygiene** | TypeScript strict checks, ESLint, Oxlint, disabled-test ban, schema drift | `tsc --noEmit`, `oxlint` (`api` & root `lint:no-disabled-tests`), `eslint` (`web` v9, `mobile` Expo), `prisma migrate diff` | Local / CI | **Active** (`0E / 0W`) |
| **Tier 1 — Shared & Unit Contracts** | Pure domain math, timer state machine, ALTCHA UTF-8 PoW, SQLite repositories, offline merge queue, controller isolation | Vitest (`packages/shared/vitest.config.ts`, `apps/api/vitest.config.ts`, `apps/mobile/vitest.config.mts`) | In-process + Node `node:sqlite` + PG17 mocks | **Active** |
| **Tier 2 — Real Database & Build Integration** | Live PostgreSQL 17 integration specs, NestJS production build, Next.js 16 standalone build, Expo Android Metro bundle export | Vitest + Docker PG17 (`harukaizen-db:5433`) + Redis 7 (`harukaizen-redis:6379`), `nest build`, `next build`, `expo export --platform android --no-bytecode` | Docker PG17 / Redis 7 | **Active** |
| **Tier 3 — Opaque-Box Docker E2E** | Full HTTP API lifecycle (Supertest against real PG17 + Redis 7) and Web browser journeys (Playwright Chromium against live Docker Compose stack) | `apps/api/vitest.config.e2e.ts` (`test/app.e2e-spec.ts`), `apps/web/playwright.config.ts` (`e2e/*.spec.ts`) | `docker-compose.local.yml` (`5432`, `6379`, `8002`, `3000`) | **Active** |
| **Tier 4 — Mobile E2E & Ops Drills** | Maestro YAML airplane-mode → reconnect → sync E2E, `scripts/restore-db.sh` disaster-recovery drill, OWASP audit | Maestro CLI, shell DR scripts | Android Emulator / Docker Prod | **Planned** (Sprints 9–12) |

---

## 2. Local Databases & Docker Parity Stacks

### 2.1 Development Backing Services (`docker-compose.yml`)
- **PostgreSQL 17 Alpine (`harukaizen-db`)**: bound strictly to `127.0.0.1:5433` (`harukaizen` / `harukaizen_secret` / `harukaizen_db`, plus `harukaizen_shadow_db` for `prisma migrate diff`).
- **Redis 7 Alpine (`harukaizen-redis`)**: bound strictly to `127.0.0.1:6379` (appendonly persistence enabled).

Start/check dev backing services:
```bash
docker compose -f docker-compose.yml up -d
```

### 2.2 Full Stack E2E Parity (`docker-compose.local.yml`)
Builds multi-stage production-equivalent Docker images for API (`apps/api/Dockerfile`, port `8002 -> 8080`) and Web (`apps/web/Dockerfile`, port `3000 -> 3000`) wired to `hk-postgres-local` (`127.0.0.1:5432`) and `hk-redis-local` (`127.0.0.1:6379`).
> Note: stop standalone `harukaizen-redis` before starting `docker-compose.local.yml` so host port `6379` does not collide, and run `docker compose -f docker-compose.local.yml down -v` afterwards to leave workspace volumes clean.

### 2.3 Production Security & Isolation (`docker-compose.prod.yml`)
- Requires explicit secrets via `${VAR:?... is required in production}` (`POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, `ALTCHA_HMAC_KEY`).
- `postgres`, `redis`, and `db-backup` run strictly on the internal `backend-network` bridge with **zero published host ports**.

---

## 3. Running Verification Suites

### Static Analysis, Lint & TypeScript
```bash
npx prisma generate
npm run lint:no-disabled-tests
npm run lint --workspace=api
npm run lint --workspace=web
npm run lint --workspace=mobile
npx tsc --noEmit -p apps/api/tsconfig.json
npx tsc --noEmit -p apps/web/tsconfig.json
npx tsc --noEmit -p apps/mobile/tsconfig.json
npx tsc --noEmit -p apps/mobile/tsconfig.test.json
```

### Prisma Zero-Drift Verification
```bash
DATABASE_URL="postgresql://harukaizen:harukaizen_secret@127.0.0.1:5433/harukaizen_db?schema=public" \
SHADOW_DATABASE_URL="postgresql://harukaizen:harukaizen_secret@127.0.0.1:5433/harukaizen_shadow_db?schema=public" \
npx prisma migrate diff --from-config-datasource --to-migrations ./prisma/migrations --exit-code
```

### Unit, Integration & Bundle Suites
```bash
npm run build --workspace=@harukaizen/shared && npm test --workspace=@harukaizen/shared
npm run build --workspace=api
DATABASE_URL="postgresql://harukaizen:harukaizen_secret@127.0.0.1:5433/harukaizen_db?schema=public" \
DATABASE_URL_TEST="postgresql://harukaizen:harukaizen_secret@127.0.0.1:5433/harukaizen_db?schema=public" \
REDIS_URL="redis://127.0.0.1:6379" \
JWT_SECRET="test_jwt_secret_at_least_32_characters_long" \
JWT_REFRESH_SECRET="test_refresh_secret_at_least_32_chars" \
ENCRYPTION_KEY="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" \
ALTCHA_HMAC_KEY="test_altcha_hmac_key_local" \
npm test --workspace=api
npm test --workspace=mobile
npm run build:bundle --workspace=mobile
npm run build --workspace=web
```

### Tier 3 Opaque-Box E2E Suites
1. **API HTTP E2E (`apps/api/vitest.config.e2e.ts`)**:
```bash
DATABASE_URL="postgresql://harukaizen:harukaizen_local_secret@127.0.0.1:5432/harukaizen_db?schema=public" \
DATABASE_URL_TEST="postgresql://harukaizen:harukaizen_local_secret@127.0.0.1:5432/harukaizen_db?schema=public" \
REDIS_URL="redis://127.0.0.1:6379" \
JWT_SECRET="harukaizen_super_secure_local_jwt_secret_32_chars_min" \
JWT_REFRESH_SECRET="harukaizen_super_secure_local_refresh_secret_32_chars_min" \
ENCRYPTION_KEY="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" \
ALTCHA_HMAC_KEY="harukaizen_local_edition_altcha_hmac_key_2026_docker" \
npm run test:e2e --workspace=api
```

2. **Web Playwright E2E (`apps/web/playwright.config.ts`)**:
- Executable resolution automatically uses `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` if set, Playwright's managed Chromium if installed, or system `/usr/bin/google-chrome` (`--no-sandbox --disable-setuid-sandbox`) for headless VM parity.
```bash
PLAYWRIGHT_BASE_URL="http://127.0.0.1:3000" npm run test:e2e --workspace=web
```

---

## 4. GitHub Actions CI Gates (`.github/workflows/ci.yml`)
- Triggers on `push` and `pull_request` for `main`, `develop`, `gym/**`, and `feat/**`.
- Provisions live `postgres:17-alpine` (`5433`) and `redis:7-alpine` (`6379`) service containers, creates `harukaizen_shadow_db` via `pg` before running `prisma migrate diff`, runs all workspace lints (`api` oxlint, `web` eslint, `mobile` expo lint, root `lint:no-disabled-tests`), runs all workspace `tsc` checks, executes `@harukaizen/shared`, `apps/mobile`, `apps/api` unit/integration + `apps/api` `test:e2e`, and builds multi-stage Docker images for `api` and `web`.
