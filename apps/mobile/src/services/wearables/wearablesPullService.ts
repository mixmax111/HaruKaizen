import { isServerWearableSource } from '@harukaizen/shared';
import type { SQLiteExecutor } from '../../db/client';
import { getDatabase } from '../../db/client';
import {
  upsertDailyBiometricFromServer,
  type UpsertDailyBiometricFromServerInput,
} from '../../db/repositories/biometricsRepository';
import { getSyncState, setSyncState } from '../../db/repositories/syncStateRepository';
import { apiClient } from '../api';

export const WEARABLES_SERVER_SYNC_SINCE_KEY = 'wearables_server_sync_since';

export interface WearablesSyncPageResponse {
  records: UpsertDailyBiometricFromServerInput[];
  next_cursor: string | null;
  server_time: string;
}

export interface WearablesPullResult {
  pulled: number;
  deleted: number;
  pages: number;
  serverTime: string | null;
}

/**
 * Pulls server-side wearable biometrics (GARMIN_*, OPEN_WEARABLES) into local SQLite
 * via cursor-paginated GET /api/v1/wearables/sync.
 */
export async function pullServerWearables(
  options: {
    db?: SQLiteExecutor;
    limit?: number;
    maxPages?: number;
    fetchPage?: (params: {
      since?: string;
      cursor?: string;
      limit: number;
    }) => Promise<WearablesSyncPageResponse>;
  } = {},
): Promise<WearablesPullResult> {
  const db = options.db ?? getDatabase();
  const limit = Math.min(200, Math.max(1, options.limit ?? 50));
  const maxPages = Math.max(1, options.maxPages ?? 20);
  const since = getSyncState(WEARABLES_SERVER_SYNC_SINCE_KEY, db) ?? undefined;

  const fetchPage =
    options.fetchPage ??
    (async (params: { since?: string; cursor?: string; limit: number }) => {
      const res = await apiClient.get('/wearables/sync', { params });
      return (res.data?.data ?? res.data) as WearablesSyncPageResponse;
    });

  let cursor: string | undefined;
  let pulled = 0;
  let deleted = 0;
  let pages = 0;
  let lastServerTime: string | null = null;

  while (pages < maxPages) {
    const page = await fetchPage({ since, cursor, limit });
    pages += 1;
    if (page.server_time) {
      lastServerTime = page.server_time;
    }

    const records = Array.isArray(page.records) ? page.records : [];
    db.withTransactionSync(() => {
      for (const rec of records) {
        if (!isServerWearableSource(rec.source)) {
          continue;
        }
        upsertDailyBiometricFromServer(rec, db);
        if (rec.deletedAt || rec.deleted_at) {
          deleted += 1;
        } else {
          pulled += 1;
        }
      }
    });

    if (!page.next_cursor) {
      break;
    }
    cursor = page.next_cursor;
  }

  if (lastServerTime) {
    setSyncState(WEARABLES_SERVER_SYNC_SINCE_KEY, lastServerTime, db);
  }

  return {
    pulled,
    deleted,
    pages,
    serverTime: lastServerTime,
  };
}
