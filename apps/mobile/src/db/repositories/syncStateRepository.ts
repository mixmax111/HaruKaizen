import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';

export function getSyncState(key: string, db: SQLiteExecutor = getDatabase()): string | null {
  const row = db.getFirstSync<{ value: string | null }>(
    `SELECT value FROM sync_state WHERE key = ? LIMIT 1`,
    [key],
  );
  return row?.value ?? null;
}

export function setSyncState(
  key: string,
  value: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `INSERT INTO sync_state (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, now],
  );
}

export function deleteSyncState(key: string, db: SQLiteExecutor = getDatabase()): void {
  db.runSync(`DELETE FROM sync_state WHERE key = ?`, [key]);
}
