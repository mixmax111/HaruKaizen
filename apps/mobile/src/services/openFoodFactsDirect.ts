import { apiClient } from './api';
import { generateClientSideId, useOfflineSyncStore } from './offlineSyncQueue';

export const OFF_USER_AGENT = 'HaruKaizen-Mobile/3.0';
export const OFF_TIMEOUT_MS = 6000;

export interface DirectOffFood {
  source: 'OPEN_FOOD_FACTS';
  externalId: string;
  barcode: string;
  name: string;
  brand?: string;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  fiberPer100g?: number;
}

export interface SyncOffFoodDeltaInput {
  source?: string;
  externalId?: string;
  barcode?: string;
  name: string;
  brand?: string;
  kcalPer100g?: number;
  proteinPer100g?: number;
  carbsPer100g?: number;
  fatPer100g?: number;
  fiberPer100g?: number;
}

export interface SyncOffFoodDeltaResult {
  foodItemId?: string;
  clientSideId: string;
  queuedOffline: boolean;
  foodItem?: any;
}

function toSafeNonNegativeNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const num = typeof val === 'number' ? val : Number(String(val).replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return undefined;
  return num;
}

function roundToOneDecimal(val: number): number {
  return Math.round(val * 10) / 10;
}

export function parseOffProduct(
  product: any,
  fallbackBarcode?: string,
  options?: { allowFallbackName?: boolean; skipEmptyMacros?: boolean }
): DirectOffFood | null {
  if (!product || typeof product !== 'object') return null;

  const nutriments = product.nutriments && typeof product.nutriments === 'object' ? product.nutriments : {};

  let rawKcal =
    toSafeNonNegativeNumber(nutriments['energy-kcal_100g']) ??
    toSafeNonNegativeNumber(nutriments['energy-kcal']);

  if (rawKcal === undefined) {
    const rawKj =
      toSafeNonNegativeNumber(nutriments['energy-kj_100g']) ??
      toSafeNonNegativeNumber(nutriments['energy-kj']);
    if (rawKj !== undefined) {
      rawKcal = rawKj / 4.184;
    }
  }

  const kcalPer100g = rawKcal !== undefined ? Math.round(rawKcal) : 0;
  const proteinPer100g = roundToOneDecimal(
    toSafeNonNegativeNumber(nutriments.proteins_100g) ??
      toSafeNonNegativeNumber(nutriments.proteins) ??
      0
  );
  const carbsPer100g = roundToOneDecimal(
    toSafeNonNegativeNumber(nutriments.carbohydrates_100g) ??
      toSafeNonNegativeNumber(nutriments.carbohydrates) ??
      0
  );
  const fatPer100g = roundToOneDecimal(
    toSafeNonNegativeNumber(nutriments.fat_100g) ??
      toSafeNonNegativeNumber(nutriments.fat) ??
      0
  );
  const rawFiber =
    toSafeNonNegativeNumber(nutriments.fiber_100g) ??
    toSafeNonNegativeNumber(nutriments.fiber);
  const fiberPer100g = rawFiber !== undefined ? roundToOneDecimal(rawFiber) : undefined;

  if (
    options?.skipEmptyMacros &&
    kcalPer100g === 0 &&
    proteinPer100g === 0 &&
    carbsPer100g === 0 &&
    fatPer100g === 0
  ) {
    return null;
  }

  const baseName =
    (typeof product.product_name_it === 'string' && product.product_name_it.trim()) ||
    (typeof product.product_name === 'string' && product.product_name.trim()) ||
    (typeof product.generic_name_it === 'string' && product.generic_name_it.trim()) ||
    (typeof product.generic_name === 'string' && product.generic_name.trim()) ||
    '';

  if (!baseName && !options?.allowFallbackName) {
    return null;
  }

  const brand =
    typeof product.brands === 'string' && product.brands.trim() ? product.brands.trim() : undefined;
  const resolvedName = baseName || 'Alimento Open Food Facts';
  const barcode = String(product.code || product._id || fallbackBarcode || '').trim();

  return {
    source: 'OPEN_FOOD_FACTS',
    externalId: barcode,
    barcode,
    name: resolvedName,
    brand,
    kcalPer100g,
    proteinPer100g,
    carbsPer100g,
    fatPer100g,
    fiberPer100g,
  };
}

/**
 * Interroga direttamente Open Food Facts v2 dal dispositivo mobile con timeout 6s.
 * Ritorna null su miss, timeout o errore di rete così il chiamante può usare il fallback backend.
 */
export async function fetchProductByBarcodeDirect(barcode: string): Promise<DirectOffFood | null> {
  const cleanBarcode = barcode?.trim();
  if (!cleanBarcode) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

  try {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleanBarcode)}.json`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': OFF_USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return null;
    }

    const data = await res.json();
    const found =
      data &&
      (data.status === 1 || data.status === 'success' || data.status === 'success_with_warnings') &&
      Boolean(data.product);

    if (!found) {
      return null;
    }

    return parseOffProduct(data.product, cleanBarcode, {
      allowFallbackName: true,
      skipEmptyMacros: false,
    });
  } catch (err: any) {
    console.warn('[OpenFoodFactsDirect] Lookup barcode diretto fallito:', err?.message || err);
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Ricerca testuale diretta su Open Food Facts dal dispositivo mobile con timeout 6s.
 * Ritorna array vuoto su timeout o errore così il chiamante può effettuare fallback sul backend.
 */
export async function searchFoodsDirect(query: string): Promise<DirectOffFood[]> {
  const trimmed = query?.trim();
  if (!trimmed) return [];

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

  try {
    const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
      trimmed
    )}&search_simple=1&action=process&json=1&page_size=15`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': OFF_USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return [];
    }

    const data = await res.json();
    const rawProducts = Array.isArray(data?.products) ? data.products : [];
    const results: DirectOffFood[] = [];
    const seen = new Set<string>();

    for (const rawProduct of rawProducts) {
      const parsed = parseOffProduct(rawProduct, undefined, {
        allowFallbackName: false,
        skipEmptyMacros: true,
      });
      if (!parsed) continue;

      const dedupKey = parsed.barcode
        ? `ean:${parsed.barcode}`
        : `name:${parsed.name.toLowerCase()}:${parsed.brand?.toLowerCase() || ''}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      results.push(parsed);
    }

    return results;
  } catch (err: any) {
    console.warn('[OpenFoodFactsDirect] Ricerca diretta fallita:', err?.message || err);
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Persiste sul backend solo il delta dell'alimento OFF effettivamente selezionato o registrato.
 * In assenza di rete o su errore transitorio accoda CREATE_FOOD_ITEM in modo idempotente.
 */
export async function syncOffFoodDeltaToBackend(
  food: SyncOffFoodDeltaInput
): Promise<SyncOffFoodDeltaResult> {
  const { isDatabaseInitialized } = await import('../db/client');
  const { markFoodSynced, upsertFoodItem } = await import('../db/repositories/foodRepository');
  const { useAuthStore } = await import('../stores/authStore');

  const extId = String(food.externalId || food.barcode || '').trim();
  const clientSideId = extId ? `off_${extId}` : generateClientSideId();
  const nowIso = new Date().toISOString();
  const appMode = useAuthStore.getState().appMode;
  const isStandalone = appMode === 'STANDALONE';

  const baseName = food.name?.trim() || 'Alimento Open Food Facts';
  const displayName =
    food.brand && !baseName.toLowerCase().includes(food.brand.toLowerCase())
      ? `${baseName} - ${food.brand}`
      : baseName;

  const calories100g = Math.max(0, Number(food.kcalPer100g ?? 0));
  const protein100g = Math.max(0, Number(food.proteinPer100g ?? 0));
  const carbs100g = Math.max(0, Number(food.carbsPer100g ?? 0));
  const fat100g = Math.max(0, Number(food.fatPer100g ?? 0));
  const fiber100g =
    food.fiberPer100g !== undefined &&
    food.fiberPer100g !== null &&
    Number.isFinite(Number(food.fiberPer100g))
      ? Math.max(0, Number(food.fiberPer100g))
      : undefined;

  let localSavedFood: any = undefined;
  if (isDatabaseInitialized()) {
    try {
      localSavedFood = upsertFoodItem({
        id: clientSideId,
        clientSideId,
        name: displayName,
        brand: food.brand?.trim() || null,
        barcode: extId || null,
        calories100g,
        protein100g,
        carbs100g,
        fat100g,
        fiber100g: fiber100g ?? null,
        source: food.source || 'OPEN_FOOD_FACTS',
        externalId: extId || null,
        fetchedAt: nowIso,
        syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        clientUpdatedAt: nowIso,
      });
    } catch {
      // Non-fatal if local cache upsert fails
    }
  }

  if (isStandalone) {
    return {
      foodItemId: localSavedFood?.id || clientSideId,
      clientSideId,
      queuedOffline: false,
      foodItem: localSavedFood,
    };
  }

  const apiPayload: Record<string, any> = {
    name: displayName,
    calories100g,
    protein100g,
    carbs100g,
    fat100g,
    source: food.source || 'OPEN_FOOD_FACTS',
    clientSideId,
    clientUpdatedAt: nowIso,
  };

  if (extId) {
    apiPayload.barcode = extId;
  }
  if (fiber100g !== undefined) {
    apiPayload.fiber100g = fiber100g;
  }

  try {
    const res = await apiClient.post('/nutrition/food', apiPayload);
    const envelope = res.data?.data ?? res.data;
    const savedFood = envelope?.data ?? envelope?.winner ?? envelope;
    const serverFoodId = typeof savedFood?.id === 'string' ? savedFood.id : undefined;
    if (isDatabaseInitialized() && serverFoodId) {
      try {
        markFoodSynced(clientSideId, serverFoodId);
      } catch {
        // ignore
      }
    }
    return {
      foodItemId: serverFoodId || localSavedFood?.id,
      clientSideId,
      queuedOffline: false,
      foodItem: savedFood || localSavedFood,
    };
  } catch (err: any) {
    const status = err?.response?.status;
    if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      throw err;
    }

    await useOfflineSyncStore.getState().enqueueMutation(
      'CREATE_FOOD_ITEM',
      {
        ...apiPayload,
        ...(extId ? { externalId: extId } : {}),
      },
      clientSideId
    );

    return {
      foodItemId: localSavedFood?.id,
      clientSideId,
      queuedOffline: true,
      foodItem: localSavedFood,
    };
  }
}
