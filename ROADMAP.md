# 🗺️ Roadmap di Sviluppo HaruKaizen

Questo documento riallinea le priorità storiche dell'audit iniziale con lo stato reale di `main` (post-merge PR #1 `25c7c46` / `bf8ff84`) e rimanda al piano esecutivo completo in **12 Sprint** per il rilascio **HaruKaizen v1.0**:

- 📘 **Piano Completo e Obiettivo Finale v1.0**: [`docs/full-development-plan-objective.md`](docs/full-development-plan-objective.md)
- 📊 **Tracker Stato Live & Backlog**: [`docs/sprints/STATUS.md`](docs/sprints/STATUS.md)
- 📝 **Log Sprint 0 (Prep & Consolidamento)**: [`docs/sprints/sprint-00.md`](docs/sprints/sprint-00.md)
- 📝 **Log Sprint 1 (`Simple ↔ Avanzata`, SQLite/FTS5 & Dev Build)**: [`docs/sprints/sprint-01.md`](docs/sprints/sprint-01.md)

---

## ✅ 1. Stato delle Priorità Storiche (Baseline `25c7c46` / `bf8ff84`)

| ID Storico | Iniziativa | Stato Attuale | Evidenza / Note Operative |
|---|---|---|
| **1.1** | **Mobile: Query Diretta a Open Food Facts** | **DONE (`bf8ff84` / `25c7c46`)** | Implementato `apps/mobile/src/services/openFoodFactsDirect.ts` con User-Agent dedicato e sync delta verso API *(nota: Sprint 3 chiude il bug P0 `NEW-01` su `food.controller.ts`)*. |
| **1.2** | **Produzione: Hardening Rete & Credenziali** | **DONE (`bf8ff84` / `25c7c46`)** | Creato `docker-compose.prod.yml` (zero porte host PG/Redis, rete isolata `backend-network`, daemon `db-backup` ogni 6h, segreti fail-fast `:?`) e `prisma/seed.ts` sicuro in `NODE_ENV=production` (`SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD >= 12`). |
| **1.3** | **Decisione Legale sulla Licenza** | **SETTLED (PolyForm Noncommercial 1.0.0)** | Adottata la **[PolyForm Noncommercial License 1.0.0](LICENSE)** (`Copyright 2026 HaruKaizen Authors (mixmax111)`). Uso commerciale su richiesta tramite GitHub (`https://github.com/mixmax111` / GitHub Issues). |
| **1.4** | **Rate Limiting Distribuito su Redis** | **DONE (`bf8ff84` / `25c7c46`)** | Implementati `RedisService`, `ThrottlerStorageRedisService` (`APP_GUARD` globale) e rotazione/revoca refresh token `auth:rt:${jti}` su Redis. |
| **2.1** | **Mobile: SQLite (`expo-sqlite`) + FTS5** | **DONE (Sprint 1–2, v7 in Sprint 10)** | Persistenza locale relazionale `expo-sqlite` v7 + FTS5, migrazione `AsyncStorage`, `expo-secure-store` e UI Standalone 100% locale completati. Riferimento storico: [`docs/mobile_persistence_architecture.md`](docs/mobile_persistence_architecture.md). |
| **2.2** | **Sincronizzazione PULL Bidirezionale Reale** | **DONE (`bf8ff84` / `25c7c46`)** | Implementato `GET /api/v1/sync/pull?since=` + client mobile in `offlineSyncQueue.ts`. Estensione merge standalone → paired in Sprint 2 (`F-02-03`). |
| **2.3** | **UI Gestione Ricette su Mobile** | **DONE (`bf8ff84` / `25c7c46`)** | Implementato `apps/mobile/src/components/nutrition/RecipeEditorModal.tsx` integrato in `apps/mobile/app/(tabs)/nutrition.tsx`. |
| **2.4** | **CI/CD Minima & Migrazioni Prisma Formali** | **DONE (Sprint 3 & 11)** | Pipeline `.github/workflows/ci.yml` (`SHADOW_DATABASE_URL` risolto, gate `verify:maestro-ids`), `maestro-e2e.yml`, `release-ghcr.yml` (`linux/amd64,linux/arm64`) e **10 migrazioni Prisma** (`0` drift). |
| **2.5** | **Test E2E & Collaudo Offline Mobile** | **DONE (Sprint 3, 9, 12 + Polish)** | API HTTP E2E **`11/11`**, Playwright Web E2E **`5` file / `15/15`**, stress test offline `60`-op e **Maestro YAML** (`01..04`, `verify:maestro-ids` `4/4`). |
| **3.1** | **Motore Nutrizionale Adattivo (TDEE V2)** | **DONE (Sprint 4)** | Media esponenziale del peso + check-in settimanale in `@harukaizen/shared`, API e Mobile. |
| **3.2** | **Calcolo Differenziato Giorni Workout / Rest (V3)** | **DONE (Sprint 4)** | Target differenziati allenamento/riposo con migrazioni formali Prisma + SQLite. |
| **3.3** | **Tabelle Nutrizionali Italiane CREA / INRAN** | **DONE (Sprint 5)** | Catalogo alimenti base italiani su PostgreSQL e SQLite FTS5. |
| **3.4** | **Validazione Professionale Guardrail Sanitari** | **SOFT GUARDRAILS (`v1.0.0-rc1`) + EXTERNAL REVIEW (Pre-GA)** | Guardrail condivisi in `@harukaizen/shared` (`evaluateClinicalGuardrails`), avvisi + conferma esplicita in `MANUAL` sotto `1200`/`1500` kcal, divieto rigido deficit nei prompt AI per gruppi protetti (`<18`, gravidanza, allattamento, BMI `<18.5`) e banner medico persistente su Web e Mobile; revisione clinica esterna prima del rilascio GA. |

---

## 🧭 2. Piano Generale in 12 Sprint (v1.0)

Il ciclo di sviluppo completo alterna **2 Sprint di Sviluppo + 1 Sprint di Debug & Verifica E2E**, con controllo qualità continuo (max 3 agenti concorrenti e User Checkpoint ogni 3 sprint):

| Blocco | Sprint | Obiettivo Principale | Stato |
|---|---|---|---|
| **Prep** | **Sprint 0** | Consolidamento Git (`feat/docker-sync-parity` → `main`), aggiornamento `README*`/`ROADMAP`, piano completo `docs/full-development-plan-objective.md` e tracker `docs/sprints/` | **DONE** |
| **Blocco 1** | **Sprint 1** | Toggle UX gratuito `Simple ↔ Avanzata` (`experienceMode`), core `expo-sqlite` + FTS5 + `expo-secure-store`, Expo Dev Build & `eas.json` | **DONE** |
| **Blocco 1** | **Sprint 2** | Modalità Mobile Standalone 100% zero-server (Play Store) + QR Code Pairing Web → Mobile + merge bidirezionale | **DONE** |
| **Blocco 1** | **Sprint 3** | **Debug & Verify #1** — Zero ESLint Web, chiusura `BUGS/` (`104/104`) + `NEW-01..07`, fix CI `SHADOW_DATABASE_URL`, suite SQLite/Sync, API E2E & Playwright E2E → **Checkpoint #1 PASSED** | **DONE** |
| **Blocco 2** | **Sprint 4** | Nutrition V2 (logging rapido in 2s) + Adaptive TDEE V2 + target Workout/Rest V3 | **DONE** |
| **Blocco 2** | **Sprint 5** | Nutrition Health Hub — Idratazione, ~18 micronutrienti in `JSONB` (Advanced) e catalogo italiano CREA/INRAN | **DONE** |
| **Blocco 2** | **Sprint 6** | **Debug & Verify #2** — Audit matematico TDEE/CREA, upgrade test migrazioni Prisma/SQLite, Playwright Nutrition (`Simple` & `Advanced`), benchmark FTS5 → **Checkpoint #2 PASSED** | **DONE** |
| **Blocco 3** | **Sprint 7** | Gym Pro — Ghost ultima sessione + Progressive Overload, 1RM & PR automatici con grafici, Plate Calculator & Warm-up | **DONE** |
| **Blocco 3** | **Sprint 8** | Gym Analytics — Superset/Circuiti (Web + Mobile) & Heatmap Volume Settimanale (MEV/MAV/MRV) | **DONE** |
| **Blocco 3** | **Sprint 9** | **Debug & Verify #3** — Stress test Live Logger/Timer/Superset, suite **Maestro YAML** offline/reconnect, Playwright Gym & Analytics → **Checkpoint #3 PASSED** | **DONE** |
| **Blocco 4** | **Sprint 10** | Wearables Bridge — Google Health Connect (Android) + Apple HealthKit (iOS) standalone + webhook/import Garmin/Open Wearables su Docker | **DONE** |
| **Blocco 4** | **Sprint 11** | Docker Pro (`--profile proxy` Caddy HTTPS, Admin/System + `scripts/restore-db.sh`, 2FA TOTP, Token API + MCP read-only, AI Coach ibrido, GHCR CI, Play Store AAB) | **DONE** |
| **Blocco 4** | **Sprint 12** | **Debug & Verify #4 (`v1.0.0-rc1`)** — Piramide E2E completa (`5` file Playwright `14/14`, `11/11` API E2E, `4/4` Maestro), drill `restore-db.sh`, audit OWASP, QA Light/Dark, sync finale docs → **Checkpoint #4 PASSED** | **DONE** |

Per specifiche dettagliate, report e Definition of Done di ciascuno sprint, consulta [`docs/full-development-plan-objective.md`](docs/full-development-plan-objective.md), [`docs/sprints/sprint-11.md`](docs/sprints/sprint-11.md) e [`docs/sprints/sprint-12-debug.md`](docs/sprints/sprint-12-debug.md).
