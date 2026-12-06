# Sprint 2 — Mobile Standalone Zero-Server Mode, Web→Mobile QR Pairing & Bidirectional Merge (`M2`)

**Status**: `DONE`  
**Branch**: `feat/block-1-standalone-sync`  
**Scope**: Enable 100% zero-server Play Store Mobile Standalone usage backed by `expo-sqlite` (eliminating all hardcoded dashboard/nutrition/progress demo mocks), deliver secure Web → Mobile QR Code Pairing (`RedisService.getDel` + `/auth/pairing/*` + scannable ISO 18004 SVG QR modal + mobile pre-flight `/health` & camera scanner), and formalize tenant-scoped bidirectional PUSH/PULL merge (`ProgressMedia.clientSideId`/`category` + `@@unique([userId, clientSideId])`).

---

## 1. Completed Deliverables

| ID | Deliverable | Outcome | Details |
|---|---|---|---|
| **F-02-01** | Zero-Server Mobile Standalone Mode | **DONE** | Refactored `apps/mobile/src/stores/authStore.ts`, `apps/mobile/app/_layout.tsx`, and `(auth)/_layout.tsx` to govern explicit `AppMode` (`UNBOARDED \| STANDALONE \| CLOUD_PAIRED`) alongside `pairedUserId`/`pairedEmail` and SQLite initialization on startup (`db` migration `v2`). Created Soft & Zen `apps/mobile/app/(auth)/welcome.tsx` letting users start immediately offline with zero server (optional biometric/activity/`ExperienceMode` onboarding persisted in SQLite) or link to Docker. Implemented complete SQLite repositories (`profileRepository.ts`, `measurementRepository.ts`, `nutritionLogRepository.ts`, `recipeRepository.ts`, `workoutRepository.ts` with `parsePrescribedWeightKg` closing `NEW-03`, `progressMediaRepository.ts` persisting files in `documentDirectory/progress/{id}.jpg`), standalone deterministic + BYOK AI coach (`standaloneAiCoach.ts`), and wired all 5 tabs (`index`, `workout`, `nutrition`, `progress`, `profile`) + `insights.tsx` with zero hardcoded demo mocks or Unsplash placeholders, fixing `/workouts/logs` -> `/workout/logs` in `syncStore.ts` and unifying `GhostingCameraModal` around `GhostingCamera`. |
| **F-02-02** | Web → Mobile QR Code Pairing | **DONE** | Added atomic `RedisService.getDel()` (`GETDEL` + in-memory fallback) and pairing endpoints in `AuthController`/`AuthService`: `POST /auth/pairing/create` (32-byte `base64url` code + 180s Redis SHA-256 hash + reverse index), `@Public() @Throttle({ default: { limit: 10, ttl: 60000 } }) POST /auth/pairing/exchange` (single-use consumption + active DB user check + `{ accessToken, refreshToken, user }` + `refresh_token` cookie), and `DELETE /auth/pairing/:id` (owner-checked revocation). Created dependency-free ISO/IEC 18004 QR SVG encoder (`apps/web/lib/qr-svg.ts`, verified 19/19 via `zbarimg`) and Soft & Zen `MobilePairingModal.tsx` (`harukaizen://pair?v=1&server=...&code=...`, editable LAN/HTTPS server URL, 180s countdown, regenerate/revoke/copy) linked from `sidebar.tsx` and `ProfileSettingsModal.tsx`. Built Mobile `pairingUri.ts` (strict scheme/SSRF host checks) and `QrPairingModal.tsx` (`CameraView` scanner + manual fallback, `/health` 200 pre-flight before token exchange, account-mismatch guard). |
| **F-02-03** | Bidirectional Merge & Tenant-Scoped Migrations | **DONE** | Updated `schema.prisma` + formal SQL migration `20261206231800_add_progress_media_sync_and_scoped_client_ids` adding `ProgressMedia.clientSideId`/`category` + `WorkoutPlan.clientSideId` and switching global `@unique clientSideId` to composite `@@unique([userId, clientSideId])` across `Measurement`, `WorkoutLog`, `UserDocument`, `ProgressMedia`, and `WorkoutPlan`. Updated `MediaService` idempotency (`userId_clientSideId` + concurrent `P2002` disk cleanup) and expanded `SyncService` + `MutationType` (`UPDATE_PROFILE`, `CREATE_WORKOUT_PLAN`, `UPDATE_WORKOUT_PLAN`, `DELETE_RECORD`, delta `pullChanges` `userProfile` + `progressMedia` metadata without `filePath`). Implemented `mergeStandaloneToCloud()` in `apps/mobile/src/services/offlineSyncQueue.ts` (dependency-ordered chunked push, pending progress photo upload retaining `localUri`, transactional `hydratePulledChangesToSqlite` with tombstones) + repository/pairing/merge Vitest suites. |

---

## 2. Verification Summary (All Gates Green Post-Edit)

- **Prisma & Docker PG17 (`harukaizen-db` `127.0.0.1:5433`)**:
  - `npx prisma migrate deploy`: **PASS** (`4` migrations applied cleanly)
  - `npx prisma migrate diff --from-migrations prisma/migrations --to-schema schema.prisma --exit-code`: **PASS** (`0` drift)
  - `npx prisma migrate diff --from-config-datasource --to-schema schema.prisma --exit-code`: **PASS** (`0` drift)
  - `npx prisma generate`: **PASS** (`v7.10.0`)
- **`@harukaizen/shared`**: `build` + `vitest`: **PASS — `5` files, `64 / 64` tests passed**
- **`apps/api`**: `nest build` + `tsc --noEmit -p tsconfig.build.json` + `oxlint`: **PASS**; full `vitest` (vs live PG17): **PASS — `38` files, `240 / 240` tests passed**
- **`apps/web`**: `tsc --noEmit`: **PASS (`0` errors)**; `eslint --max-warnings=0` on owned Sprint 2 files: **PASS (`0E/0W`)**; `next build`: **PASS**; `zbarimg` QR verification: **`19 / 19` passed**
- **`apps/mobile`**: `tsc --noEmit` (`tsconfig.json` & `tsconfig.test.json`): **PASS (`0` errors)**; `vitest`: **PASS — `9` files, `75 / 75` tests passed**; `expo export --platform android --no-bytecode`: **PASS** (`1478` modules, `26` assets)
- **Hygiene**: `lint:no-disabled-tests`: **PASS (`0` warnings/errors across `327` files)**; zero telemetry/terminal jargon strings; zero `Math.random()` in mobile `src/`/`app/`.

---

## 3. Next Step

Proceed to **Block 1 — Sprint 3 (`M3` + `M4`: Debug & Verify #1 → User Checkpoint #1)**: zero out remaining Web/API/Mobile ESLint & test TS diagnostics, close remaining `BUGS/` P0/P1/P2 items (`NEW-01`, `NEW-02`, 9 P2s), align CI `SHADOW_DATABASE_URL`, execute full API E2E + Playwright Web E2E against live Docker Compose stack, author `docs/sprints/sprint-03-debug.md`, and pause at **User Checkpoint #1**.
