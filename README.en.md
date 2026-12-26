# 🌸💪 HaruKaizen (春改善)

[![Node.js](https://img.shields.io/badge/Node.js-v22%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16_Turbopack-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?style=for-the-badge&logo=nestjs&logoColor=white)](https://nestjs.com/)
[![React Native](https://img.shields.io/badge/Expo-SDK_58-000020?style=for-the-badge&logo=expo&logoColor=white)](https://expo.dev/)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?style=for-the-badge&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17_Alpine-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7_Alpine-DC382D?style=for-the-badge&logo=redis&logoColor=white)](https://redis.io/)

> **"Physical transformation is not a single event, but the compound sum of daily continuous improvements."**  
> *Haru* (春, spring and renewal) meets *Kaizen* (改善, continuous improvement).

**HaruKaizen** is a self-hosted, sovereign health and fitness tracking platform:
- 🚫 **100% free, zero paywalls**: all features (macro calculator, custom recipes, live gym logger, telemetry, BYOK AI) are completely free with no subscriptions or ads.
- 🔒 **Data ownership**: PostgreSQL, Redis, and uploaded documents stay on your own machine or home server.
- 🥗 **Pure Calorie Counter**: deterministic physiological formulas (Mifflin-St Jeor + ACSM net expenditure) with safety guardrails for minors, pregnancy, and lactation.
- 🌿 **Soft & Zen UI**: Light-first (*Washi & Matcha*) and Dark (*Zen Charcoal*) themes across Web and Mobile.

> [!CAUTION]
> ### ⚠️ Medical and Healthcare Disclaimer
> **HaruKaizen is personal tracking software and does not provide medical diagnoses, therapies, or dietary prescriptions.**  
> Energy expenditure estimations and nutritional targets are theoretical models and **do not replace licensed healthcare providers, physicians, or registered dietitians**.

---

## 📊 Project Status (`main` — `v1.0.0-rc1`)

All 12 planned sprints (Blocks 1–4, Checkpoints #1–#4 `PASSED`) are complete and verified on `main`:

| Module | Channel | Status | Implemented Reality on `main` |
|---|---|:---:|---|
| **Backend API (`apps/api`)** | REST NestJS 12 / Prisma 7 | **RC `v1.0.0-rc1`** | Adaptive TDEE V2 & Workout/Rest V3, Italian **CREA/INRAN** catalog, hydration & 18 micronutrients `JSONB`, ACSM net expenditure + weekly muscle volume heatmap (`MEV/MAV/MRV`) & supersets, **Wearables Bridge** (HMAC-SHA256 `rawBody`, CSV/JSON/XXE-safe TCX, weight dedup), optional **2FA TOTP** RFC 6238, **`hk_pat_*` API tokens & read-only MCP server** (`/api/v1/mcp`), **`/api/v1/admin/system`** RBAC diagnostics, Redis rate-limit/revocation, bidirectional sync, Hybrid AI Coach, GDPR export `1.0.0-rc1`. |
| **Frontend Web (`apps/web`)** | Next.js 16.3.8 / React 19 | **RC `v1.0.0-rc1`** | Soft & Zen Light/Dark UI, free **`Simple ↔ Avanzata`** progressive disclosure, `15/15` routes incl. `/wearables`, `/security` (2FA QR + PAT + MCP snippet), `/admin` (live PG17/Redis/backups RBAC), `/workouts/live` supersets, `/nutrition` Health Hub, `/progress`, `/insights`, and Web → Mobile QR pairing. |
| **Mobile App (`apps/mobile`)** | Expo SDK 58 (`~58.1.1`) / RN `0.88.1` | **RC `v1.0.0-rc1`** | Soft & Zen Light/Dark UI, **`expo-sqlite` v7 + FTS5**, **`expo-secure-store`**, **100% Standalone zero-server mode**, **QR Code Pairing** + bidirectional merge, live logger (ghost/PR/superset/heatmap), **Health Connect (Android) & HealthKit (iOS)**, enriched standalone AI Coach, Play Store `.aab` config (`versionCode: 1`, `buildNumber: "1"`), and **Maestro E2E** flows (`01..04`). |
| **Shared Core (`packages/shared`)** | TypeScript | **Stable (`v1.0.0-rc1`)** | Deterministic TDEE V1/V2/V3, nutrition/hydration/micronutrients, CREA/INRAN, ACSM, 1RM/plate calc, `MEV/MAV/MRV` heatmap, wearables normalization & Anti-Double-Counting (`13` files, `131/131` passing). |

> 📌 **Docs & Tracking**: [`docs/full-development-plan-objective.md`](docs/full-development-plan-objective.md), [`docs/sprints/STATUS.md`](docs/sprints/STATUS.md), [`docs/sprints/sprint-12-debug.md`](docs/sprints/sprint-12-debug.md), [`docs/play-store-release.md`](docs/play-store-release.md), and [`ROADMAP.md`](ROADMAP.md).

---

## 🚀 Quickstart

### 1. Clone & Install

```bash
git clone https://github.com/mixmax111/HaruKaizen.git
cd HaruKaizen
npm install
```

### 2. Option A — Bare-Metal Hot-Reload (`docker-compose.yml`)

Runs PostgreSQL 17 (`127.0.0.1:5433`) and Redis 7 (`127.0.0.1:6379`) in Docker, with apps running locally:

```bash
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
cp apps/mobile/.env.example apps/mobile/.env

docker compose up -d
npm run db:generate
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

- **Web Dashboard (bare-metal)**: `http://localhost:3001` (`next dev -p 3001` — set `WEB_ORIGIN="http://localhost:3001"` and `INTERNAL_API_URL="http://127.0.0.1:8002/api/v1"`)
- **API Core**: `http://localhost:8002/api/v1` (`GET /api/v1/health`)
- **Mobile Metro**: `npm run dev:mobile:clean` (`http://localhost:8081`)

### 3. Option B — Full Local Docker Stack (`docker-compose.local.yml`)

```bash
cp .env.local.example .env
docker compose -f docker-compose.local.yml up -d --build
```

- **Web Dashboard (Docker)**: `http://localhost:3000`
- **API Core (Docker)**: `http://localhost:8002/api/v1` (container entrypoint automatically runs `prisma migrate deploy` + `prisma/seed.ts`)
- **PostgreSQL 17**: `127.0.0.1:5432`, **Redis 7**: `127.0.0.1:6379`

> [!IMPORTANT]
> **Always use formal Prisma migrations** (`npm run db:migrate:deploy` for deployment/CI, `npx prisma migrate dev` when authoring schema changes). **NEVER run `npm run db:push`** against shared or production databases.

---

## 🐳 Production Docker, Caddy HTTPS & Security (`docker-compose.prod.yml`)

- **Network isolation**: `postgres` (`17-alpine`) and `redis` (`7-alpine`) expose **zero host ports** and communicate solely over `backend-network`.
- **Optional automatic HTTPS (`--profile proxy`)**: `caddy:2-alpine` (`deploy/Caddyfile`, `HARUKAIZEN_DOMAIN`, `CADDY_EMAIL`) proxies `/api/v1/*` → `api:8080` and `/*` → `web:3000`.
- **Automated `db-backup` daemon & DR restore**: runs `pg_dump --clean --if-exists | gzip` every 6 hours inside `postgres_backups_data` (mounted `:ro` on `api` for `/admin`); restore safely with `./scripts/restore-db.sh` (live PG17 drill verified).
- **GHCR Multi-Arch CI**: `.github/workflows/release-ghcr.yml` publishes `linux/amd64,linux/arm64` images for `api` and `web`.
- **Fail-fast required secrets**: `POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, and `ALTCHA_HMAC_KEY` are enforced with `:?` syntax.
- **Production-safe `prisma/seed.ts`**: skips default admin creation in `NODE_ENV=production` unless `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (`>= 12` chars) are explicitly set.
- **Quick 3-command deploy (GHCR multi-arch + Caddy HTTPS)**:
  ```bash
  cp .env.prod.example .env.prod
  # Edit .env.prod with real secrets, DOMAIN/HARUKAIZEN_DOMAIN, CADDY_EMAIL, and HARUKAIZEN_IMAGE_TAG=v1.0.0-rc1
  docker compose --env-file .env.prod -f docker-compose.prod.yml --profile proxy pull
  docker compose --env-file .env.prod -f docker-compose.prod.yml --profile proxy up -d
  ```
  *(Or build locally from source with `docker compose --env-file .env.prod -f docker-compose.prod.yml --profile proxy up -d --build`.)*

---

## 🧪 Verification & Test Baseline (`v1.0.0-rc1`)

```bash
npm test --workspace=@harukaizen/shared            # 14 files, 137/137 passed
npm run lint:no-disabled-tests                     # 0 errors, 0 warnings (428 files)
npm run verify:maestro-ids                         # 93 mobile files, 4/4 flows, 68 refs, 0 missing
npm run lint --workspace=api                       # oxlint: 0 errors, 0 warnings (199 files)
npm test --workspace=api                           # 50 files, 360/360 unit + PG17 integration passed
npm run test:e2e --workspace=api                   # 1 file, 11/11 HTTP E2E flows passed
npm run lint --workspace=apps/web                  # ESLint: 0 errors, 0 warnings
npm run build --workspace=apps/web                 # next build: 15/15 routes (Turbopack)
npm run test:e2e --workspace=apps/web              # Playwright: 5 files, 15/15 passed (0 waitForTimeout)
npm run lint --workspace=apps/mobile               # expo lint: 0 errors, 0 warnings
npm test --workspace=apps/mobile                   # 14 files, 116/116 passed (+ Android bundle 1508 modules, 2.9MB)
```

---

## 🛡️ Privacy, Outgoing Network Flows & License

- **Open Food Facts**: barcode lookup and product search queries are forwarded to `world.openfoodfacts.org` ([ODbL license](https://opendatacommons.org/licenses/odbl/)).
- **USDA FoodData Central**: server-side fallback search for US foods.
- **AI Providers (BYOK)**: meal images (EXIF stripped) and macro prompts are sent to user-configured providers only when the user supplies their own API key.
- **License**: **PolyForm Noncommercial License 1.0.0** — see [LICENSE](LICENSE) (`Copyright 2026 HaruKaizen Authors (mixmax111)`). Personal, educational, and non-commercial use is permitted; for commercial licensing inquiries contact [mixmax111 on GitHub](https://github.com/mixmax111) or open an issue on the repository.
