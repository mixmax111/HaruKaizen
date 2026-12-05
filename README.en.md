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

## 📊 Project Status (`main`)

| Module | Channel | Status | Implemented Reality on `main` |
|---|---|:---:|---|
| **Backend API (`apps/api`)** | REST NestJS 12 / Prisma 7 | **Late Beta** | TDEE engine, biomechanical gym expenditure, dynamic meal slots & recipes, Open Food Facts / USDA lookup, Redis shared service (food cache + distributed `ThrottlerGuard` + rotating/revoked refresh tokens `auth:rt:${jti}`), `POST /api/v1/sync/batch` + `GET /api/v1/sync/pull`, `PATCH /api/v1/workout/plans/:id`, AI `.md` knowledge assets bundled in `dist/`, production-safe `prisma/seed.ts`, GDPR export/deletion. |
| **Frontend Web (`apps/web`)** | Next.js 16.3.8 / React 19 | **Late Beta** | Soft & Zen Light/Dark UI, `/api/v1/[...path]` reverse proxy, `/register` initial weight, dashboard telemetry, meal diary/recipes/CoW modals, manual `WorkoutPlanBuilderModal` & live gym logger, authenticated `/progress` gallery, `/insights` BYOK AI Coach & PDF Semi-RAG, CSV/XLSX/JSON portability. |
| **Mobile App (`apps/mobile`)** | Expo SDK 58 (`~58.1.1`) / RN `0.88.1` | **Early Beta** | Soft & Zen Light/Dark UI, direct Open Food Facts lookup with delta sync, AsyncStorage outbox with Sync Push + Pull (`GET /api/v1/sync/pull`), native `RecipeEditorModal`, `/insights` AI Coach screen, barcode scanner, live workout logger & rest timer. *(Planned in Sprints 1–2: `expo-sqlite` + FTS5 local DB, zero-server Play Store Standalone mode, `Simple ↔ Avanzata` toggle, and Web -> Mobile QR Code Pairing).* |
| **Shared Core (`packages/shared`)** | TypeScript | **Stable** | Deterministic TDEE, calorie balance, recipe nutrition calculator, biomechanical gym expenditure, rest timer state machine, eligibility & weight resolution cascade (60/60 unit tests passing). |

> 📌 **Full Roadmap & Live Sprint Tracker**: see [`docs/full-development-plan-objective.md`](docs/full-development-plan-objective.md), [`docs/sprints/STATUS.md`](docs/sprints/STATUS.md), and [`ROADMAP.md`](ROADMAP.md).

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

## 🐳 Production Docker & Security (`docker-compose.prod.yml`)

- **Network isolation**: `postgres` (`17-alpine`) and `redis` (`7-alpine`) expose **zero host ports** and communicate solely over `backend-network`.
- **Fail-fast required secrets**: `POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, and `ALTCHA_HMAC_KEY` are enforced with `:?` syntax.
- **Automated `db-backup` daemon**: runs `pg_dump | gzip` every 6 hours inside `postgres_backups_data`, retaining the latest 7 compressed dumps.
- **Production-safe `prisma/seed.ts`**: idempotently seeds **58 verified exercises** and **10 `CERTIFIED_SEED` foods**. When `NODE_ENV=production`, default admin creation is **skipped** unless both `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (`>= 12` chars) are explicitly provided.
- **Redis security**: used for food search caching, distributed `ThrottlerGuard` rate limiting, and rotating/revoked refresh tokens (`auth:rt:${jti}`).
- **Key environment variables**: `REDIS_URL`, `INTERNAL_API_URL`, `WEB_ORIGIN`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, plus optional `OFF_CONTACT_EMAIL`, `OFF_PRODUCT_RATE_LIMIT`, `OFF_SEARCH_RATE_LIMIT`, `USDA_API_KEY`, `COOKIE_SECURE`, and `SHADOW_DATABASE_URL`.
- **Update flow**:
  ```bash
  git pull origin main
  docker compose -f docker-compose.prod.yml up -d --build
  ```

---

## 🧪 Verification & Test Baseline

```bash
npm test --workspace=@harukaizen/shared            # 4 files, 60/60 tests passed
npx tsc --noEmit -p packages/shared/tsconfig.json  # 0 errors
npm run lint:no-disabled-tests                     # 0 errors, 0 warnings
npm run lint --workspace=api                       # oxlint: 0 errors (10 unused-var warnings)
npx tsc --noEmit -p apps/api/tsconfig.build.json   # 0 errors
npm test --workspace=api                           # 179 unit tests (31 files) + 25 DB integration tests (4 files, requires live Postgres)
npx tsc --noEmit -p apps/web/tsconfig.json         # 0 errors (75E/8W Web ESLint cleanup scheduled Sprint 3)
npx tsc --noEmit -p apps/mobile/tsconfig.json      # 0 errors
npx vitest run apps/mobile/src/services/offlineSyncQueue.spec.ts  # 1 file, 9/9 tests passed
```

---

## 🛡️ Privacy, Outgoing Network Flows & License

- **Open Food Facts**: barcode lookup and product search queries are forwarded to `world.openfoodfacts.org` ([ODbL license](https://opendatacommons.org/licenses/odbl/)).
- **USDA FoodData Central**: server-side fallback search for US foods.
- **AI Providers (BYOK)**: meal images (EXIF stripped) and macro prompts are sent to user-configured providers only when the user supplies their own API key.
- **License**: **`UNLICENSED` (All Rights Reserved)** — per owner decision, this repository does not publish an open-source `LICENSE` file. Archived license evaluation notes remain available at [docs/license-options.md](docs/license-options.md).
