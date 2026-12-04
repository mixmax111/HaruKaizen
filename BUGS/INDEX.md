# HaruKaizen Codebase Bug Audit — Master Index

Complete chunked audit covering **100% of non-test source files** (`208 / 208` `.ts`/`.tsx` files across `apps/api/src`, `packages/shared/src`, `apps/web/{app,components,lib}`, and `apps/mobile/{app,src}`).

## Audit Reports Summary

| Report | Area | Files Analyzed | P0 | P1 | P2 | Total | Status |
|---|---|---|---|---|---|---|---|
| [01-api-core-auth-users.md](./01-api-core-auth-users.md) | API Core, Auth, Users & Settings | 34 | 2 | 6 | 2 | 10 | COMPLETE |
| [01b-api-misc.md](./01b-api-misc.md) | API Entrypoint & Test Helper | 3 | 0 | 0 | 1 | 1 | COMPLETE |
| [02-api-nutrition-measurements-media.md](./02-api-nutrition-measurements-media.md) | API Measurements, Media, Documents, Portability & Nutrition (Part A) | 30 | 3 | 7 | 0 | 10 | PARTIAL (-> 02b) |
| [02b-api-nutrition-part2.md](./02b-api-nutrition-part2.md) | API Nutrition (Part B) | 15 | 3 | 6 | 1 | 10 | PARTIAL (-> 02c) |
| [02c-api-nutrition-migrations.md](./02c-api-nutrition-migrations.md) | API Nutrition Migrations (Part C) | 2 | 0 | 2 | 2 | 4 | COMPLETE |
| [03-api-workout-ai-sync-shared.md](./03-api-workout-ai-sync-shared.md) | API Workout, Sync & AI Insights (Part A) | 21 | 4 | 5 | 0 | 9 | PARTIAL (-> 03b) |
| [03b-api-ai-sandbox-shared.md](./03b-api-ai-sandbox-shared.md) | API AI Sandbox & Shared Package (Part B) | 22 | 1 | 6 | 3 | 10 | COMPLETE |
| [04-web-auth-layout-lib.md](./04-web-auth-layout-lib.md) | Web Core, Proxy, Auth, Layout & Lib | 21 | 0 | 7 | 3 | 10 | COMPLETE |
| [05-web-features-pages.md](./05-web-features-pages.md) | Web Features & Pages (Part A) | 8 | 1 | 6 | 3 | 10 | PARTIAL (-> 05b) |
| [05b-web-components.md](./05b-web-components.md) | Web Features & Modals (Part B) | 20 | 1 | 8 | 1 | 10 | COMPLETE |
| [06-mobile-app.md](./06-mobile-app.md) | Mobile App Screens, Stores & Services (Part A) | 19 | 4 | 6 | 0 | 10 | PARTIAL (-> 06b) |
| [06b-mobile-components.md](./06b-mobile-components.md) | Mobile App Components & Utils (Part B) | 13 | 2 | 6 | 2 | 10 | COMPLETE |
| **TOTAL** | **All Workspaces (`208 / 208` source files)** | **208** | **21** | **65** | **18** | **104** | **100% COVERED** |

## Top-Priority P0 & Critical P1 Summary

### API (`13 P0`, `32 P1`)
- **Broken Auth/User & Validation Contracts**:
  - **[P0]** `apps/api/src/nutrition/meal-slots/meal-slots.controller.ts:28`, `recipes/recipes.controller.ts:27`, `ai/ai-nutrition.controller.ts:29` pass `req.user.id` (`undefined` because `JwtStrategy` returns `{ sub, email, role }`), causing cross-tenant leaks on `list`/`reorder` and 500/403 errors on mutations.
  - **[P0]** `apps/api/src/users/users.controller.ts:9` (`PasswordConfirmationDto`) and **[P1]** `apps/api/src/nutrition/ai/ai-nutrition.controller.ts:15` (`EstimateTextDto`) lack `class-validator` decorators, getting rejected with 400 by global `ValidationPipe({ forbidNonWhitelisted: true })`.
- **Security, Multi-Tenant IDOR & Auth**:
  - **[P0]** `apps/api/src/main.ts:24` CORS prefix match (`startsWith`) permits `http://10.evil.com` / `http://172.evil.com` with `credentials: true`.
  - **[P0]** `apps/api/src/nutrition/food/food.service.ts:62-68` & `food-aggregator.service.ts:108-116` expose private/soft-deleted `FoodItem` records on unauthenticated/search endpoints.
  - **[P0]** `apps/api/src/nutrition/logs/nutrition-logs.service.ts:39-64,108-135`, `workout/logs/workout-logs.service.ts:16,88`, `sync/sync.service.ts:241,274,403,642`, and `ai/sandbox/ai-sandbox.service.ts:249` lack `userId`/`deletedAt` ownership scoping on FK bindings and global `@unique` `clientSideId` lookups (cross-tenant IDOR, set overwrite, and global catalog pollution).
  - **[P1]** `apps/api/src/auth/auth.service.ts:70` & `auth.controller.ts:78` refresh without DB user/revocation checks and fail logout on expired access tokens; `env.validation.ts:17` ships hardcoded fallback `ALTCHA_HMAC_KEY`; `throttler-storage-redis.service.ts:1` leaves `@Throttle` inactive; `provider.factory.ts:52` allows unvalidated `customBaseUrl` SSRF.
- **Data Integrity & Math/Parsing Bugs (P1)**:
  - `dedup-global-foods.migration.ts:48-60,153-169` corrupts user CoW rows in `backfillOff` and crashes `dryRun` mode.
  - `usda-fallback.service.ts:512` misparses kJ as kcal and saturated/trans fatty acids as total fat; `food-aggregator.service.ts:39-46` sorts `NULLS FIRST`, bypassing user CoW overrides.
  - `diet-plans.service.ts:12`, `workout-plans.service.ts:13`, and `ai-sandbox.service.ts:299` break single-active-plan exclusivity.
  - `portability` module (`xlsx-parser.ts:35`, `portability.service.ts:243,716`, `smart-sanitizer.ts:171`) shifts columns on empty Excel headers, drops workout schema errors/unbounded `numSets`, matches `'g'` against date headers, and rolls US `MM/DD/YYYY` dates forward.

### Shared Package (`0 P0`, `3 P1`)
- **[P1]** `packages/shared/src/workout/expenditure.ts:232` — `excessMinutes / 60` divides a per-minute rate by 60 (60x undercount of passive rest).
- **[P1]** `packages/shared/src/workout/timer-machine.ts:217,227` — `EXTEND_REST`/`ADD_SECONDS`/`SUBTRACT_SECONDS`/`RESUME` miscompute remaining time while `PAUSED`, and `SKIP_REST` leaks paused duration into `actualRestSeconds`.

### Web App (`2 P0`, `21 P1`)
- **[P0]** `apps/web/app/progress/page.tsx:128` — `<img src="/media/file/...">` requests protected route without Bearer auth -> 401 on every progress photo.
- **[P0]** `apps/web/components/nutrition/LogFoodModal.tsx:66,120` — Missing `TransformInterceptor` `.data` unwrap crashes `userRecipes.map` and wipes CoW selected food state.
- **[P1]** Broken API field contracts in `apps/web/app/dashboard/page.tsx:49,76,305` (`/nutrition/summary`, `/workout/logs`, `/ai/insights`) and nutrition/portability modals (`LogFoodModal.tsx:275`, `MealSlotsManagerModal.tsx:71`, `NutritionSettingsModal.tsx:45`, `AdvancedFastCaptureModal.tsx:158`).
- **[P1]** `apps/web/components/portability/CsvPortabilityModal.tsx:109,489,619` disables valid Excel imports and leaves stale `selectedFile` active after "Pulisci".
- **[P1]** `apps/web/lib/api.ts:105` & `auth-context.tsx:39,50` wipe valid sessions on non-auth retry errors, race startup refresh tokens, and swallow `/users/me` failures; `app/api/v1/[...path]/route.ts:17,30` corrupts encoded proxy responses and skips path traversal checks.
- **[P1]** `apps/web/app/workouts/live/page.tsx:219` recreates elapsed workout timer on every set/note edit.

### Mobile App (`6 P0`, `12 P1`)
- **[P0]** `apps/mobile/app/(tabs)/index.tsx:140` — Logout ignores `clearAuthTokens()` / `useAuthStore`, bouncing straight back into `(tabs)`.
- **[P0]** `apps/mobile/src/services/api.ts:126` — `refreshPromise` permanently deadlocks if `!refreshToken` returns before `try/finally`.
- **[P0]** `apps/mobile/src/services/offlineSyncQueue.ts:162` & `stores/syncStore.ts:111` — Pre-await queue snapshots overwrite concurrent offline mutations, and raw `fetch` / missing tokens fail with 401 (`syncStore` also sends wrong nutrition keys).
- **[P0]** `apps/mobile/src/components/progress/GhostingCameraModal.tsx:124` — Appends unwhitelisted `category` (`400 Bad Request`) while firing `onPhotoUploaded` anyway and bypassing `apiClient` token refresh.
- **[P0]** `apps/mobile/src/components/nutrition/BarcodeScannerModal.tsx:189` — Offline fallback queues `proteins`/`carbs`/`fats` instead of `*Consumed`, losing all macros on sync.
- **[P1]** `apps/mobile/app/(auth)/register.tsx:101` unmounts mid-onboarding before `PATCH /users/me` and `POST /measurements`; `profile.tsx:279` fakes `/settings` save success on `!ok`; `workout.tsx:137,200` mutates `DEFAULT_FREE_EXERCISES` and dual-enqueues per-set junk mutations; `useRestTimer.ts:68` adds instead of subtracts seconds.
