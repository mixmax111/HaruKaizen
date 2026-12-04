# Audit Report: API Entrypoint & Test Helper (Misc)
- Status: COMPLETE
- Files Analyzed (3): apps/api/src/app.controller.ts, apps/api/src/app.service.ts, apps/api/src/test/test-db-teardown.ts
- NEXT_CURSOR: NONE

## Findings (1)
1. **[P2]** `apps/api/src/test/test-db-teardown.ts:29-45` — Fallback `deleteMany()` transaction omits `prisma.foodItem.deleteMany()` even though `'food_items'` is included in `tablenames` (`line 17`), so fallback cleanup can leave `food_items` rows behind or fail `prisma.user.deleteMany()` on FK constraints. **Fix**: Add `prisma.foodItem.deleteMany()` before `prisma.user.deleteMany()` inside the fallback `$transaction`.
