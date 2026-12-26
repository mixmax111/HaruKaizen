# 🌸💪 HaruKaizen (春改善)

[![Node.js](https://img.shields.io/badge/Node.js-v22%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16_Turbopack-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?style=for-the-badge&logo=nestjs&logoColor=white)](https://nestjs.com/)
[![React Native](https://img.shields.io/badge/Expo-SDK_58-000020?style=for-the-badge&logo=expo&logoColor=white)](https://expo.dev/)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?style=for-the-badge&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17_Alpine-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7_Alpine-DC382D?style=for-the-badge&logo=redis&logoColor=white)](https://redis.io/)

> **"La trasformazione fisica non è un evento isolato, ma la somma di costanti miglioramenti quotidiani."**  
> *Haru* (春, primavera e rinascita) incontra *Kaizen* (改善, miglioramento continuo).

**HaruKaizen** è una piattaforma self-hosted per il monitoraggio del fitness, della nutrizione e della ricomposizione corporea, concepita per funzionare su server personale, NAS o computer domestico:
- 🚫 **100% gratuito, nessun paywall**: tutte le funzionalità applicative (motore macro, ricette custom, live gym logger, telemetria biometrica, BYOK AI) sono libere da restrizioni commerciali o pubblicità.
- 🔒 **Controllo sovrano dei dati**: il database PostgreSQL, Redis e i documenti caricati risiedono sulla tua infrastruttura.
- 🥗 **Conta Calorie PURO**: calcolo deterministico basato su fisiologia energetica (Mifflin-St Jeor + dispendio ACSM netto) con tutele per gruppi speciali.
- 🌿 **UI Soft & Zen**: tema Light-first (*Washi & Matcha*) e tema Dark (*Zen Charcoal*) su Web e Mobile.

> [!CAUTION]
> ### ⚠️ Disclaimer Medico e Sanitario
> **HaruKaizen è un'applicazione software di supporto al tracciamento personale e non fornisce diagnosi, indicazioni terapeutiche né prescrizioni dietetiche o mediche.**  
> Le stime del fabbisogno calorico (TDEE) e i suggerimenti nutrizionali costituiscono modelli matematici teorici e **non sostituiscono in alcun modo il parere di un medico, pediatra, dietista o nutrizionista abilitato**.  
> In caso di età minore di 18 anni, gravidanza, allattamento, patologie metaboliche o disturbi dell'alimentazione, l'uso dell'applicazione deve essere autorizzato e supervisionato da un professionista sanitario.

---

## 📊 Stato del Progetto (`v1.0.0-rc1` — Sprint 0–12 completati)

Sul branch `main` (piano completo in 12 Sprint concluso, Checkpoint #1–#4 `PASSED`) la piattaforma è pronta come **Release Candidate `v1.0.0-rc1`**:

| Modulo / Applicazione | Canale | Stato Attuale | Capacità Reali su `main` |
|---|---|:---:|---|
| **Backend API (`apps/api`)** | NestJS 12 / Prisma 7 | **RC v1.0.0-rc1** | Motore TDEE V2 adattivo & Workout/Rest V3, catalogo italiano **CREA/INRAN**, idratazione & 18 micronutrienti `JSONB`, dispendio gym ACSM + volume muscolare settimanale (`MEV/MAV/MRV`) & superset/circuiti, **Wearables Bridge** (HMAC-SHA256 `rawBody`, CSV/JSON/TCX anti-XXE, deduplica peso), **2FA TOTP** RFC 6238, **Token API `hk_pat_*` & server MCP read-only** (`/api/v1/mcp`), diagnostica **`/api/v1/admin/system`**, Redis condiviso, `sync/batch` + `sync/pull`, Coach AI ibrido, export GDPR `1.0.0-rc1` e cancellazione account. |
| **Frontend Web (`apps/web`)** | Next.js 16.3.8 / React 19 | **RC v1.0.0-rc1** | UI Soft & Zen Light/Dark con modalità gratuita **`Simple ↔ Avanzata`**, `15/15` route statiche/dinamiche: dashboard, diario nutrizionale & idratazione, ricette/CoW, `WorkoutPlanBuilderModal` con superset, live gym logger, heatmap volume muscolare, galleria `/progress`, `/wearables`, `/insights` BYOK AI Coach & PDF Semi-RAG, `/security` (QR 2FA TOTP + token PAT + config MCP), `/admin` (diagnostica PG17/Redis/backup RBAC) e QR Code Pairing Web → Mobile. |
| **App Mobile (`apps/mobile`)** | Expo SDK 58 (`~58.1.1`) / RN `0.88.1` | **RC v1.0.0-rc1** | UI Soft & Zen Light/Dark con **`Simple ↔ Avanzata`**, persistenza locale **`expo-sqlite` v7 + ricerca FTS5**, token in **`expo-secure-store`**, modalità **Standalone 100% locale** zero-server, **QR Code Pairing** Web → Mobile con merge bidirezionale, live workout logger con ghost/PR/superset/heatmap, **Health Connect (Android) & HealthKit (iOS)**, Coach AI standalone arricchito (idratazione/biometria/volume), configurazione EAS `.aab` (`versionCode: 1`, `buildNumber: "1"`) e suite **Maestro E2E** (`01..04`). |
| **Libreria Condivisa (`packages/shared`)** | TypeScript | **Stabile (`v1.0.0-rc1`)** | Motore deterministico TDEE V1/V2/V3, macro/fibre/idratazione/micronutrienti, CREA/INRAN, ACSM, 1RM/plate calculator, heatmap `MEV/MAV/MRV`, normalizzazione wearables & Anti-Double-Counting (`13` file, `131/131` test passati). |

> 📌 **Pianificazione, report e tracciamento**: consulta [`docs/full-development-plan-objective.md`](docs/full-development-plan-objective.md), [`docs/sprints/STATUS.md`](docs/sprints/STATUS.md), [`docs/sprints/sprint-12-debug.md`](docs/sprints/sprint-12-debug.md), [`docs/play-store-release.md`](docs/play-store-release.md) e [`ROADMAP.md`](ROADMAP.md).

---

## 📑 Indice dei Contenuti
1. [Prerequisiti di Sistema](#-1-prerequisiti-di-sistema)
2. [Installazione e Setup Iniziale](#-2-installazione-e-setup-iniziale)
3. [Configurazione dell'Ambiente (.env)](#-3-configurazione-dellambiente-env)
4. [Inizializzazione e Manutenzione del Database (Prisma)](#-4-inizializzazione-e-manutenzione-del-database-prisma)
5. [Guida all'Avvio: Sviluppo Locale](#-5-guida-allavvio-sviluppo-locale)
6. [Guida al Deployment: Produzione & VPS](#-6-guida-al-deployment-produzione--vps)
7. [App Mobile (Expo SDK 58)](#-7-app-mobile-expo-sdk-58)
8. [Verifica e Controllo Qualità](#-8-verifica-e-controllo-qualità)
9. [Privacy Onesta e Flussi di Rete](#-9-privacy-onesta-e-flussi-di-rete)
10. [Attribuzioni Dati & Licenza](#-10-attribuzioni-dati--licenza)

---

## 🛠️ 1. Prerequisiti di Sistema

- **Node.js**: versione `v22.x LTS` o superiore (testato su `v22.23.5`, con `npm` v10+). Il file `.npmrc` alla radice imposta `legacy-peer-deps=true` per la compatibilità del monorepo.
- **Docker & Docker Compose**: Compose v2 per PostgreSQL 17 Alpine, Redis 7 Alpine e lo stack containerizzato.
- **Git**: per clonazione e aggiornamenti sul branch `main`.

---

## 📥 2. Installazione e Setup Iniziale

```bash
# 1. Clona il repository ufficiale
git clone https://github.com/mixmax111/HaruKaizen.git
cd HaruKaizen

# 2. Installa le dipendenze di tutti i workspace monorepo (esegue anche prisma generate via postinstall)
npm install
```

Il comando `npm install` alla radice collega automaticamente `apps/api`, `apps/web`, `apps/mobile` e `packages/shared`.

---

## ⚙️ 3. Configurazione dell'Ambiente (.env)

Il repository distingue tre template principali alla radice:
- **`.env.example`**: pensato per sviluppo **bare-metal** (`npm run dev`) abbinato ai container di supporto di `docker-compose.yml` (PostgreSQL su `127.0.0.1:5433`, Redis su `127.0.0.1:6379`, Web su `http://localhost:3001`).
- **`.env.local.example`**: pensato per lo **stack Docker completo** `docker-compose.local.yml` (PostgreSQL su `127.0.0.1:5432`, Redis su `127.0.0.1:6379`, API su `8002`, Web su `http://localhost:3000`, `INTERNAL_API_URL=http://api:8080/api/v1`).
- **`.env.prod.example`**: pensato per la **produzione self-hosted / VPS** con `docker-compose.prod.yml` (immagini multi-arch GHCR, bind sicuro `127.0.0.1`, `TRUST_PROXY=1`, Caddy HTTPS `--profile proxy`, `REDIS_PASSWORD` opzionale e `SEED_ADMIN_*`).

Copia i template adatti al tuo scenario:

```bash
# Per sviluppo bare-metal con docker-compose.yml (PG 5433):
cp .env.example .env

# Oppure per stack Docker completo con docker-compose.local.yml (PG 5432):
# cp .env.local.example .env

# Oppure per deploy produzione VPS / NAS con docker-compose.prod.yml:
# cp .env.prod.example .env.prod

# File specifici per workspace (se avvii i servizi bare-metal senza root .env completo)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
cp apps/mobile/.env.example apps/mobile/.env
```

### Tabella Completa delle Variabili d'Ambiente

| Variabile | Workspace | Scopo e Descrizione | Valore Consigliato / Esempio |
|---|---|---|---|
| `PORT` | API | Porta di ascolto del server HTTP NestJS. | `8002` (dev) / `8080` (container) |
| `BIND_HOST` | Compose Prod | Interfaccia host su cui pubblicare `api`/`web` (`127.0.0.1` dietro reverse proxy). | `127.0.0.1` |
| `DATABASE_URL` | Root, API | Stringa PostgreSQL per Prisma e NestJS. | `postgresql://harukaizen:...@127.0.0.1:5433/harukaizen_db?schema=public` (`5432` in `local.yml`) |
| `SHADOW_DATABASE_URL` | Root | *(Opzionale)* DB shadow usato da `prisma migrate diff` / `migrate dev`. | `postgresql://harukaizen:...@127.0.0.1:5433/harukaizen_shadow_db?schema=public` |
| `REDIS_URL` | API | Istanza Redis usata per **cache alimenti**, **rate limiting distribuito (`ThrottlerGuard`)**, **anti-replay 2FA TOTP** e **rotazione/revoca refresh token (`auth:rt:${jti}`)**. | `redis://127.0.0.1:6379` (dev) / `redis://redis:6379` (Docker) |
| `REDIS_PASSWORD` | Compose Prod | *(Opzionale)* Abilita `requirepass` su Redis 7 interno (`healthcheck` allineato automaticamente). | Stringa casuale (`openssl rand -hex 24`) |
| `WEB_ORIGIN` | API | Origine frontend autorizzata per CORS e cookie HTTPS. | `http://localhost:3001` (bare-metal) / `http://localhost:3000` (Docker) / `https://tuodominio.it` |
| `INTERNAL_API_URL` | Web | URL interno usato dal proxy App Router Next.js (`/api/v1/[...path]`) lato server. | `http://127.0.0.1:8002/api/v1` (bare-metal) / `http://api:8080/api/v1` (Docker) |
| `NEXT_PUBLIC_API_URL` | Web | Fallback URL REST (porta `8002`). Il browser comunica via `/api/v1`. | `http://localhost:8002/api/v1` / `https://tuodominio.it/api/v1` |
| `API_PUBLIC_URL` | API | URL pubblico esterno dell'API (es. snippet webhook wearables & MCP). | `http://localhost:8002` (dev) / `https://tuodominio.it` (prod) |
| `TRUST_PROXY` | API | Numero di hop reverse proxy fidati (`0` in dev/LAN, `1` dietro Caddy/NGINX). | `0` (dev) / `1` (prod) |
| `LOG_LEVEL` | API | Livello di verbosità dei log applicativi. | `info` |
| `BACKUP_DIR` | API | Directory dei dump `.sql.gz` letta in sola lettura dalla pagina `/admin`. | `/backups` |
| `GHCR_OWNER` | Compose Prod | Owner GitHub Container Registry per pull immagini pre-compilate. | `mixmax111` |
| `HARUKAIZEN_IMAGE_TAG` | Compose Prod | Tag immagini GHCR (`latest`, `v1.0.0-rc1`, ...). | `v1.0.0-rc1` |
| `DOMAIN` / `HARUKAIZEN_DOMAIN` | Caddy Prod | Dominio HTTPS servito dal profilo `--profile proxy` (`:80` per test HTTP locale). | `app.tuodominio.it` |
| `CADDY_EMAIL` | Caddy Prod | Email per rinnovo automatico certificati Let's Encrypt. | `admin@tuodominio.it` |
| `EXPO_PUBLIC_API_URL` | Mobile | Endpoint REST raggiungibile dallo smartphone (IP LAN o HTTPS). | `http://192.168.1.X:8002/api/v1` |
| `JWT_SECRET` | API | Chiave simmetrica firma access token (min 32 caratteri). | Generare con `openssl rand -hex 32` |
| `JWT_REFRESH_SECRET` | API | Chiave per i refresh token (diversa da `JWT_SECRET`, min 32 caratteri). | Generare con `openssl rand -hex 32` |
| `ENCRYPTION_KEY` | API | Chiave AES-256-GCM (esattamente 64 caratteri hex = 32 byte) per cifrare le chiavi AI BYOK e i segreti TOTP/Wearables. | Generare con `openssl rand -hex 32` |
| `ALTCHA_HMAC_KEY` | API | Segreto HMAC per captcha proof-of-work ALTCHA (min 16 caratteri; il fallback dev è rifiutato se `NODE_ENV=production`). | Generare con `openssl rand -hex 32` |
| `SEED_ADMIN_EMAIL` | Root / API | *(Opzionale in dev; richiesto in prod per creare l'admin)* Email dell'account admin iniziale creato da `prisma/seed.ts`. | `admin@tuodominio.it` |
| `SEED_ADMIN_PASSWORD` | Root / API | *(Opzionale in dev; obbligatorio >= 12 caratteri con `SEED_ADMIN_EMAIL` in prod)* Password dell'account admin iniziale. | Stringa robusta (>= 12 caratteri) |
| `OFF_CONTACT_EMAIL` | API | *(Opzionale)* Email inserita nello `User-Agent` verso Open Food Facts. | `support@harukaizen.local` |
| `OFF_PRODUCT_RATE_LIMIT` | API | *(Opzionale)* Richieste/minuto massime verso OFF per barcode (default `15`). | `15` |
| `OFF_SEARCH_RATE_LIMIT` | API | *(Opzionale)* Ricerche/minuto massime verso OFF (default `10`). | `10` |
| `USDA_API_KEY` | API | *(Opzionale)* Chiave USDA FoodData Central (default `DEMO_KEY`). | La tua API Key USDA |
| `COOKIE_SECURE` | API | *(Opzionale)* Forza flag `Secure` sui cookie di refresh e HSTS (`true` solo sotto HTTPS). | `false` (locale HTTP) / `true` (HTTPS) |

> [!WARNING]
> ### 🔑 Gestione Critica di `ENCRYPTION_KEY`
> Genera la chiave di cifratura tramite terminale:
> ```bash
> openssl rand -hex 32
> ```
> **Non modificare né smarrire questo valore dopo il primo avvio**: la perdita di `ENCRYPTION_KEY` rende permanentemente illeggibili tutte le chiavi AI BYOK salvate nel database.

---

## 🗄️ 4. Inizializzazione e Manutenzione del Database (Prisma)

HaruKaizen utilizza esclusivamente **migrazioni formali Prisma** (`prisma/migrations/`, a partire dalla baseline `0_init` e successive incrementali come `20261118120900_add_calorie_model_v2`).

> [!IMPORTANT]
> **Utilizzare sempre `npm run db:migrate:deploy`** (in deploy/CI) e `npx prisma migrate dev` (durante lo sviluppo di nuove modifiche a `schema.prisma`).  
> **NON usare mai `npm run db:push`** su ambienti condivisi, di staging o di produzione, per evitare drift dello schema e perdita della cronologia `_prisma_migrations`.  
> Nei container Docker (`apps/api/docker-entrypoint.sh`), l'avvio dell'API esegue automaticamente `prisma migrate deploy` seguito da `tsx prisma/seed.ts`.

### A. Installazione Pulita (Fresh Setup bare-metal)

```bash
# 1. Genera i tipi TypeScript del client Prisma
npm run db:generate

# 2. Applica le migrazioni strutturali formali
npm run db:migrate:deploy

# 3. Popola il database in modo idempotente (esercizi, alimenti certificati e admin secondo le regole prod/dev)
npm run db:seed
```

### B. Aggiornamento di un'Istanza Legacy (Transizione da vecchio `db push` a `0_init`)

Se un database storico era stato creato prima dell'adozione delle migrazioni formali, `prisma migrate deploy` può restituire `P3005: The database schema is not empty`. In quel caso, esegui il baselining certificato una sola volta:

```bash
# 1. Backup preventivo obbligatorio
pg_dump -U harukaizen -h localhost -d harukaizen_db -Fc -f backup_pre_baseline.dump

# 2. Se l'istanza include il vecchio valore enum SetType 'DROP', normalizzarlo con lo script Node dedicato
#    (si connette a localhost:5432 al database passato come argomento)
node scripts/migrate-settype.cjs harukaizen_db

# 3. Rimozione MIRATA di sole vecchie voci di ottobre da _prisma_migrations
#    ⚠️ NON eseguire MAI su database già baselined/migrati dopo 0_init!
psql -U harukaizen -h localhost -d harukaizen_db -c "DELETE FROM \"_prisma_migrations\" WHERE \"migration_name\" IN ('20261020225712_add_ai_rag_sandbox', '20261021001500_add_offline_sync_idempotency');"

# 4. Registra la baseline 0_init come già applicata e deploya le successive
npx prisma migrate resolve --applied 0_init
npm run db:migrate:deploy
npm run db:migrate:status
```

### Seeding Idempotente (`prisma/seed.ts`)
`npm run db:seed` (eseguito anche all'avvio del container API) è idempotente e popola:
- **58 esercizi verificati** con categoria biomeccanica, attrezzatura e valore MET standard.
- **10 alimenti certificati (`CERTIFIED_SEED`)** con valori per 100 g e barcode univoci.
- **Account Amministratore (Production-Safe)**:
  - Con **`NODE_ENV=production`**: **salta** la creazione di qualsiasi utente admin di default a meno che non siano impostate entrambe le variabili `SEED_ADMIN_EMAIL` e `SEED_ADMIN_PASSWORD` (minimo **12 caratteri**). Nessuna password hardcoded viene creata in produzione.
  - Con **`NODE_ENV !== 'production'`**: crea o verifica l'utente `SEED_ADMIN_EMAIL || admin@harukaizen.local` con `SEED_ADMIN_PASSWORD || AdminSecurePass2026!`.

---

## 💻 5. Guida all'Avvio: Sviluppo Locale

### Opzione A: Sviluppo Hot-Reload Bare-Metal (`docker-compose.yml`)

Avvia solo PostgreSQL (`127.0.0.1:5433`) e Redis (`127.0.0.1:6379`) in container e lancia le app in locale:

```bash
# 1. Avvia infrastruttura dev (PG 5433 + Redis 6379)
docker compose up -d

# 2. Applica migrazioni e seed
npm run db:migrate:deploy
npm run db:seed

# 3. Avvia Backend (8002) e Web (3001) insieme
npm run dev
```

Porte locali in modalità hot-reload bare-metal:
- **Frontend Web**: `http://localhost:3001` (`next dev -p 3001`, imposta `WEB_ORIGIN="http://localhost:3001"` e `INTERNAL_API_URL="http://127.0.0.1:8002/api/v1"`).
- **Backend API**: `http://localhost:8002/api/v1` (Healthcheck: `http://localhost:8002/api/v1/health`).
- **Metro Bundler Mobile**: `npm run dev:mobile:clean` (`http://localhost:8081`).

### Opzione B: Stack Locale Tutto in Docker (`docker-compose.local.yml`)

```bash
cp .env.local.example .env
docker compose -f docker-compose.local.yml up -d --build
```

In questa modalità l'intero stack gira in container:
- **Frontend Web**: `http://localhost:3000` (porta mappata `3000:3000`)
- **Backend API**: `http://localhost:8002/api/v1` (mappata `8002:8080`, con `prisma migrate deploy` + `seed.ts` automatici all'avvio)
- **PostgreSQL 17**: `127.0.0.1:5432` (bind esclusivo su loopback)
- **Redis 7**: `127.0.0.1:6379` (bind esclusivo su loopback)

---

## 🌐 6. Guida al Deployment: Produzione & VPS

Usa sempre **`docker-compose.prod.yml`** per installazioni esposte su server/VPS/NAS.

### 1. Sicurezza di Rete e Segreti Fail-Fast
- **Zero porte host per DB/Cache**: `postgres` e `redis` sono raggiungibili esclusivamente dentro la rete interna `backend-network` (nessuna porta `5432` o `6379` pubblicata sull'host).
- **Variabili obbligatorie fail-fast**: `docker-compose.prod.yml` rifiuta l'avvio se mancano `POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY` o `ALTCHA_HMAC_KEY`.
- **Entrypoint automatico**: il container API (`nestjs:1001`) esegue automaticamente `prisma migrate deploy` e `tsx prisma/seed.ts` prima di avviare `node apps/api/dist/main.js`.

### 2. Reverse Proxy HTTPS & Avvio Rapido (3 Comandi con GHCR)
`docker-compose.prod.yml` include il profilo opzionale **`--profile proxy`** con **Caddy 2** (`deploy/Caddyfile`, certificati TLS automatici Let's Encrypt e header HSTS solo su HTTPS), più `BIND_HOST=127.0.0.1` e supporto duale `image: ghcr.io/...` / `--build`:

```bash
# 1. Prepara il file d'ambiente di produzione con segreti reali, DOMAIN/HARUKAIZEN_DOMAIN e CADDY_EMAIL
cp .env.prod.example .env.prod

# 2. Scarica le immagini multi-arch (linux/amd64, linux/arm64) pubblicate da GHCR
docker compose --env-file .env.prod -f docker-compose.prod.yml --profile proxy pull

# 3. Avvia l'intero stack con Caddy HTTPS automatico
docker compose --env-file .env.prod -f docker-compose.prod.yml --profile proxy up -d
```
*(In alternativa puoi compilare localmente da sorgente aggiungendo `--build` al comando `up -d`.)*

### 3. Diagnostica `/admin`, Backup Automatico e Ripristino DR
`docker-compose.prod.yml` include il container dedicato **`db-backup`** (`postgres:17-alpine`), che esegue automaticamente `pg_dump --clean --if-exists | gzip` ogni **6 ore** nel volume `postgres_backups_data` (montato `:ro` in `/backups` sull'API per la console web **`/admin`**, riservata al ruolo `ADMIN`), conservando gli **ultimi 7 backup**:

```bash
# Elenca i dump disponibili (o consulta direttamente /admin)
./scripts/restore-db.sh --list --backup-dir /backups

# Verifica l'archivio senza modificare il database
./scripts/restore-db.sh --latest --backup-dir /backups --dry-run

# Ripristino sicuro (crea prima uno snapshot di sicurezza pre-restore)
./scripts/restore-db.sh --latest --container harukaizen-postgres-prod --db harukaizen_db
```

### 4. Procedura di Aggiornamento su Server
```bash
# Aggiornamento da GHCR (aggiorna HARUKAIZEN_IMAGE_TAG in .env.prod)
docker compose --env-file .env.prod -f docker-compose.prod.yml --profile proxy pull
docker compose --env-file .env.prod -f docker-compose.prod.yml --profile proxy up -d
```
*(Se esegui una build locale da repository: `git pull origin main && docker compose --env-file .env.prod -f docker-compose.prod.yml --profile proxy up -d --build`.)*
Il container API eseguirà automaticamente `prisma migrate deploy` e `prisma/seed.ts` all'avvio. Se esegui un aggiornamento bare-metal fuori container, usa:
```bash
npm install
npm run db:generate
npm run db:migrate:deploy
npm run db:migrate:status
```

---

## 📱 7. App Mobile (Expo SDK 58)

L'app mobile usa **Expo SDK 58 (`~58.1.1`)**, **React Native `0.88.1`** e **React `19.3.0`**.

### Avvio Sviluppo su Smartphone / Emulatore
1. Imposta in `apps/mobile/.env` l'indirizzo LAN raggiungibile dallo smartphone (es. `EXPO_PUBLIC_API_URL="http://192.168.1.X:8002/api/v1"`, oppure `http://10.0.2.2:8002/api/v1` su emulatore Android).
2. Avvia Metro Bundler:
   ```bash
   npm run dev:mobile:clean
   ```
3. Nella schermata di login è inoltre disponibile il selettore URL server per puntare al proprio backend Docker locale.

### Capacità Mobile (`v1.0.0-rc1`)
Su `main` l'app mobile integra già l'intera suite sovrana offline-first:
- Persistenza locale relazionale **`expo-sqlite` v7 + ricerca FTS5** e token cifrati in **`expo-secure-store`**.
- Modalità **Standalone 100% locale** (zero PC/server richiesto per utenti Play Store) e **QR Code Pairing** Web → Mobile con merge bidirezionale.
- Toggle UI gratuito **`Simple ↔ Avanzata`** (`experienceMode`), **Health Connect (Android) & HealthKit (iOS)**, Coach AI standalone arricchito (idratazione/biometria/volume).
- Configurazione **Expo Dev Build** (`expo-dev-client`), **`apps/mobile/eas.json`** / `app.json` (`versionCode: 1`, `buildNumber: "1"`, guida [`docs/play-store-release.md`](docs/play-store-release.md)) e suite **Maestro E2E** (`01..04`).

---

## 🧪 8. Verifica e Controllo Qualità (`v1.0.0-rc1`)

Comandi di verifica reali del monorepo (baseline verificata su `main` per `v1.0.0-rc1`):

```bash
# 1. Libreria condivisa (@harukaizen/shared): 14 file, 137/137 test + typecheck
npm test --workspace=@harukaizen/shared
npx tsc --noEmit -p packages/shared/tsconfig.json

# 2. Regola anti-test disabilitati (.skip / .todo) e Maestro ID verifier (0 errori)
npm run lint:no-disabled-tests   # 428 file, 0 errori, 0 warning
npm run verify:maestro-ids       # 93 file mobile, 4/4 flow, 68 ref, 0 mancanti

# 3. Backend API: oxlint (0 errori / 0 warning, 199 file), typecheck, test e HTTP E2E
npm run lint --workspace=api
npx tsc --noEmit -p apps/api/tsconfig.json
npm test --workspace=api         # 50 file, 360/360 test unit + PG17 integration
npm run test:e2e --workspace=api # 1 file, 11/11 flow HTTP E2E

# 4. Frontend Web: ESLint (0 errori / 0 warning), typecheck, build Next.js e Playwright E2E
npm run lint --workspace=apps/web
npx tsc --noEmit -p apps/web/tsconfig.json
npm run build --workspace=apps/web    # 15/15 route (Turbopack)
npm run test:e2e --workspace=apps/web # Playwright: 5 file, 15/15 test (0 waitForTimeout)

# 5. App Mobile: expo lint (0/0), typecheck, test SQLite/sync e bundle Android
npm run lint --workspace=apps/mobile
npx tsc --noEmit -p apps/mobile/tsconfig.json
npm test --workspace=apps/mobile      # 14 file, 116/116 test
npm run build:bundle --workspace=apps/mobile # 1508 moduli (2.9MB)
```

### 🏋️‍♂️ Modello Fisiologico Gym / Live Workout & Calcolo Calorie
- **Formula Fisiologica**: Stima deterministica biomeccanica basata su formula ACSM: `kcal/min = (MET * 3.5 * pesoKg) / 200` con valori MET derivati dal *Compendium of Physical Activities (2024 Adult)* modulati su RPE e intensità di carico.
- **Calorie Nette vs Lorde**: L'interfaccia mostra e salva in `caloriesBurned` il dispendio energetico **NETTO** (`MET - 1`), scorporando la componente del metabolismo basale già computata nel TDEE base (`1 MET = 1.05 kcal/kg/h`). Il valore lordo è conservato in `grossCaloriesBurned`.
- **Calorie Attive Manuali (`manualCaloriesBurned`)**: Se inserite manualmente al termine dell'allenamento, hanno precedenza assoluta disattivando il calcolo automatico (`calorieModelVersion = 2`).
- **Risoluzione a Cascata del Peso Corporeo**: Centralizzata in `resolveUserWeightKg` (`packages/shared`): ultima misurazione con `recordedAt <= data allenamento`, altrimenti ultima misurazione disponibile, altrimenti `null` (nessun fallback arbitrario). Se la misurazione supera i 90 giorni viene mostrato un avviso consultivo.
- **Tutele Fisiologiche di Blocco**: La stima calorica automatica viene bloccata (`null`) se: `birthDate == null`, età `< 18` anni, peso sconosciuto, data futura o età `> 120` anni.

---

## 🛡️ 9. Privacy Onesta e Flussi di Rete

HaruKaizen non raccoglie telemetria proprietaria né vende dati biometrici. Tuttavia, alcune funzioni interrogano provider esterni quando attivate dall'utente:

| Destinazione | Quando avviene la chiamata | Dati Trasmessi | Nota di Riservatezza |
|---|---|---|---|
| **Open Food Facts** (`world.openfoodfacts.org`) | Scansione barcode o ricerca testuale alimento (dal backend o direttamente dal client mobile) | Barcode numerico o termine cercato, IP chiamante, User-Agent (`HaruKaizen/...`). | Nessun dato personale o identificativo utente viene trasmesso. |
| **USDA FoodData Central** (`api.nal.usda.gov`) | Fallback server-side per alimenti non trovati su OFF | Termine cercato, API Key USDA, IP server. | Nessun dato utente trasmesso. |
| **Provider AI (OpenAI / Anthropic / Gemini / Custom)** | Solo se l'utente attiva funzioni AI inserendo la propria chiave (BYOK) | Testo pasto o immagine (con **metadati EXIF rimossi**), prompt/contesto configurato dall'utente. | Dati clinici sensibili (es. gravidanza/allattamento) esclusi dai prompt nutrizionali. |

Chi ospita un'istanza accessibile a terzi è responsabile di fornire informativa privacy (Art. 9 GDPR), gestire il consenso per eventuali minori e regolare la retention dei backup storici oltre `DELETE /api/v1/users/account`.

---

## 📚 10. Attribuzioni Dati & Licenza

- **Open Food Facts**: dati nutrizionali sotto licenza [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/).
- **USDA FoodData Central**: tabelle nutrizionali statunitensi di pubblico dominio ([USDA](https://fdc.nal.usda.gov/)).
- **Compendium of Physical Activities**: valori MET derivati da Ainsworth BE et al. (*Medicine & Science in Sports & Exercise*).
- **Licenza del Software HaruKaizen**: **PolyForm Noncommercial License 1.0.0** — vedi [LICENSE](LICENSE) (`Copyright 2026 HaruKaizen Authors (mixmax111)`). L'uso personale, educativo e non commerciale è consentito; per licenze commerciali contatta [mixmax111 su GitHub](https://github.com/mixmax111) o apri una Issue sul repository.
