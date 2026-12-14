import { PrismaClient } from '@prisma/client';

export interface DedupMigrationOptions {
  dryRun?: boolean;
}

export interface DedupMigrationResult {
  backfilledSourceCount: number;
  duplicateGroupsFound: number;
  mergedDuplicatesCount: number;
  repointedReferences: {
    recipeIngredients: number;
    nutritionLogs: number;
    dietDayItems: number;
    basedOnCopies: number;
  };
  preCheckPassed: boolean;
  indexCreated: boolean;
}

/**
 * Migrazione con rilevamento e unione atomica dei duplicati (source, external_id)
 * tra le righe globali esistenti (userId IS NULL), aggiornamento dei riferimenti
 * e backfill di source prima della creazione sicura dell'indice univoco parziale.
 */
export async function runDedupGlobalFoodsMigration(
  prisma: PrismaClient,
  options: DedupMigrationOptions = {}
): Promise<DedupMigrationResult> {
  const dryRun = Boolean(options.dryRun);

  const result: DedupMigrationResult = {
    backfilledSourceCount: 0,
    duplicateGroupsFound: 0,
    mergedDuplicatesCount: 0,
    repointedReferences: {
      recipeIngredients: 0,
      nutritionLogs: 0,
      dietDayItems: 0,
      basedOnCopies: 0,
    },
    preCheckPassed: false,
    indexCreated: false,
  };

  if (dryRun) {
    // 2. Rilevamento duplicati (source, external_id) tra righe globali attive (sola lettura)
    const duplicateGroups: Array<{ source: string; external_id: string; cnt: bigint | number }> =
      await prisma.$queryRawUnsafe(`
        SELECT source, external_id, COUNT(*) as cnt
        FROM food_items
        WHERE user_id IS NULL
          AND deleted_at IS NULL
          AND external_id IS NOT NULL
        GROUP BY source, external_id
        HAVING COUNT(*) > 1;
      `);

    result.duplicateGroupsFound = duplicateGroups.length;

    for (const group of duplicateGroups) {
      const rows: Array<{ id: string; created_at: Date }> = await prisma.$queryRawUnsafe(
        `
        SELECT id, created_at
        FROM food_items
        WHERE user_id IS NULL
          AND deleted_at IS NULL
          AND source = $1
          AND external_id = $2
        ORDER BY created_at ASC, id ASC;
      `,
        group.source,
        group.external_id
      );

      if (rows.length <= 1) continue;
      result.mergedDuplicatesCount += rows.length - 1;
    }

    const remainingDuplicates: Array<{ source: string; external_id: string; cnt: bigint | number }> =
      await prisma.$queryRawUnsafe(`
        SELECT source, external_id, COUNT(*) as cnt
        FROM food_items
        WHERE user_id IS NULL
          AND deleted_at IS NULL
          AND external_id IS NOT NULL
        GROUP BY source, external_id
        HAVING COUNT(*) > 1;
      `);

    result.preCheckPassed = remainingDuplicates.length === 0;
    return result;
  }

  const txTotals = await prisma.$transaction(
    async (tx) => {
      let backfilledSourceCount = 0;
      let duplicateGroupsFound = 0;
      let mergedDuplicatesCount = 0;
      const repointedReferences = {
        recipeIngredients: 0,
        nutritionLogs: 0,
        dietDayItems: 0,
        basedOnCopies: 0,
      };

      const mergeDuplicateIds = async (keeperId: string, duplicateIds: string[]) => {
        if (duplicateIds.length === 0) return;

        // Riferimenti in recipe_ingredients
        const repointedRi = await tx.$executeRawUnsafe(
          `UPDATE recipe_ingredients SET food_item_id = $1 WHERE food_item_id = ANY($2::text[]);`,
          keeperId,
          duplicateIds
        );
        repointedReferences.recipeIngredients += Number(repointedRi);

        // Riferimenti in nutrition_logs
        const repointedLogs = await tx.$executeRawUnsafe(
          `UPDATE nutrition_logs SET food_item_id = $1 WHERE food_item_id = ANY($2::text[]);`,
          keeperId,
          duplicateIds
        );
        repointedReferences.nutritionLogs += Number(repointedLogs);

        // Riferimenti in diet_day_items
        const repointedDiet = await tx.$executeRawUnsafe(
          `UPDATE diet_day_items SET food_item_id = $1 WHERE food_item_id = ANY($2::text[]);`,
          keeperId,
          duplicateIds
        );
        repointedReferences.dietDayItems += Number(repointedDiet);

        // Riferimenti in copie CoW (based_on_id)
        const repointedCow = await tx.$executeRawUnsafe(
          `UPDATE food_items SET based_on_id = $1 WHERE based_on_id = ANY($2::text[]);`,
          keeperId,
          duplicateIds
        );
        repointedReferences.basedOnCopies += Number(repointedCow);

        // Soft delete delle righe duplicate rendendole non conflittuali
        const merged = await tx.$executeRawUnsafe(
          `UPDATE food_items
           SET deleted_at = NOW(),
               external_id = external_id || '_merged_' || id
           WHERE id = ANY($1::text[]);`,
          duplicateIds
        );
        mergedDuplicatesCount += Number(merged);
      };

      // 1. Deduplica coppie globali conflittuali prima del backfill e poi backfill source solo su righe globali attive
      const preBackfillConflictGroups: Array<{ external_id: string }> = await tx.$queryRawUnsafe(`
        SELECT external_id
        FROM food_items
        WHERE user_id IS NULL
          AND deleted_at IS NULL
          AND external_id IS NOT NULL
          AND (source IS NULL OR source = '' OR source IN ('LOCAL', 'OPEN_FOOD_FACTS'))
        GROUP BY external_id
        HAVING COUNT(*) > 1;
      `);

      duplicateGroupsFound += preBackfillConflictGroups.length;

      for (const group of preBackfillConflictGroups) {
        const rows: Array<{ id: string }> = await tx.$queryRawUnsafe(
          `
          SELECT id
          FROM food_items
          WHERE user_id IS NULL
            AND deleted_at IS NULL
            AND external_id = $1
            AND (source IS NULL OR source = '' OR source IN ('LOCAL', 'OPEN_FOOD_FACTS'))
          ORDER BY CASE WHEN source = 'OPEN_FOOD_FACTS' THEN 0 ELSE 1 END, created_at ASC, id ASC
          FOR UPDATE;
        `,
          group.external_id
        );

        if (rows.length <= 1) continue;
        await mergeDuplicateIds(
          rows[0].id,
          rows.slice(1).map((r) => r.id)
        );
      }

      const backfillOff = await tx.$executeRawUnsafe(`
        UPDATE food_items
        SET source = 'OPEN_FOOD_FACTS'
        WHERE user_id IS NULL
          AND deleted_at IS NULL
          AND (source IS NULL OR source = '' OR source = 'LOCAL')
          AND external_id IS NOT NULL;
      `);

      const backfillLocal = await tx.$executeRawUnsafe(`
        UPDATE food_items
        SET source = 'LOCAL'
        WHERE user_id IS NULL
          AND deleted_at IS NULL
          AND (source IS NULL OR source = '')
          AND external_id IS NULL;
      `);

      backfilledSourceCount = Number(backfillOff) + Number(backfillLocal);

      // 2. Rilevamento duplicati (source, external_id) tra righe globali attive
      const duplicateGroups: Array<{ source: string; external_id: string; cnt: bigint | number }> =
        await tx.$queryRawUnsafe(`
          SELECT source, external_id, COUNT(*) as cnt
          FROM food_items
          WHERE user_id IS NULL
            AND deleted_at IS NULL
            AND external_id IS NOT NULL
          GROUP BY source, external_id
          HAVING COUNT(*) > 1;
        `);

      duplicateGroupsFound += duplicateGroups.length;

      // 3. Unione e riassegnazione atomica dei riferimenti per ciascun gruppo
      for (const group of duplicateGroups) {
        const rows: Array<{ id: string; created_at: Date }> = await tx.$queryRawUnsafe(
          `
          SELECT id, created_at
          FROM food_items
          WHERE user_id IS NULL
            AND deleted_at IS NULL
            AND source = $1
            AND external_id = $2
          ORDER BY created_at ASC, id ASC
          FOR UPDATE;
        `,
          group.source,
          group.external_id
        );

        if (rows.length <= 1) continue;

        const keeperId = rows[0].id;
        const duplicateIds = rows.slice(1).map((r) => r.id);
        await mergeDuplicateIds(keeperId, duplicateIds);
      }

      // 4. Verifica pre-migrazione: controllo rigoroso che non esistano più duplicati
      const remainingDuplicates: Array<{ source: string; external_id: string; cnt: bigint | number }> =
        await tx.$queryRawUnsafe(`
          SELECT source, external_id, COUNT(*) as cnt
          FROM food_items
          WHERE user_id IS NULL
            AND deleted_at IS NULL
            AND external_id IS NOT NULL
          GROUP BY source, external_id
          HAVING COUNT(*) > 1;
        `);

      const preCheckPassed = remainingDuplicates.length === 0;
      if (!preCheckPassed) {
        throw new Error(
          `Verifica pre-migrazione fallita: permangono ${remainingDuplicates.length} gruppi di duplicati globali.`
        );
      }

      // 5. Creazione sicura dell'indice univoco parziale Postgres
      await tx.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS unique_global_source_external_id
        ON food_items (source, external_id)
        WHERE user_id IS NULL AND deleted_at IS NULL;
      `);

      return {
        backfilledSourceCount,
        duplicateGroupsFound,
        mergedDuplicatesCount,
        repointedReferences,
        preCheckPassed,
        indexCreated: true,
      };
    },
    { timeout: 30000 }
  );

  result.backfilledSourceCount = txTotals.backfilledSourceCount;
  result.duplicateGroupsFound = txTotals.duplicateGroupsFound;
  result.mergedDuplicatesCount = txTotals.mergedDuplicatesCount;
  result.repointedReferences = txTotals.repointedReferences;
  result.preCheckPassed = txTotals.preCheckPassed;
  result.indexCreated = txTotals.indexCreated;

  return result;
}
