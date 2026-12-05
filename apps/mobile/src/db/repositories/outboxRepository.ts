import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';

export interface OutboxMutationRecord {
  id: string;
  clientSideId: string;
  mutationType: string;
  payload: Record<string, any>;
  status: 'PENDING' | 'FAILED' | 'SYNCED';
  retryCount: number;
  lastError: string | null;
  clientUpdatedAt: string;
  createdAt: string;
  updatedAt: string;
}

interface RawOutboxRow {
  id: string;
  client_side_id: string;
  mutation_type: string;
  payload_json: string;
  status: string;
  retry_count: number;
  last_error: string | null;
  client_updated_at: string;
  created_at: string;
  updated_at: string;
}

function mapOutboxRow(row: RawOutboxRow): OutboxMutationRecord {
  let payload: Record<string, any> = {};
  try {
    const parsed = JSON.parse(row.payload_json);
    if (parsed && typeof parsed === 'object') {
      payload = parsed;
    }
  } catch {
    payload = {};
  }

  return {
    id: row.id,
    clientSideId: row.client_side_id,
    mutationType: row.mutation_type,
    payload,
    status: (row.status as OutboxMutationRecord['status']) || 'PENDING',
    retryCount: row.retry_count,
    lastError: row.last_error,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function enqueueOutboxMutation(
  input: {
    id?: string;
    clientSideId: string;
    mutationType: string;
    payload: Record<string, any>;
    clientUpdatedAt?: string;
    retryCount?: number;
    lastError?: string | null;
  },
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  const id = input.id || input.clientSideId;
  const clientUpdatedAt = input.clientUpdatedAt || input.payload?.clientUpdatedAt || now;

  db.runSync(
    `INSERT OR IGNORE INTO outbox_mutations (
      id, client_side_id, mutation_type, payload_json, status,
      retry_count, last_error, client_updated_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?)`,
    [
      id,
      input.clientSideId,
      input.mutationType,
      JSON.stringify(input.payload),
      input.retryCount ?? 0,
      input.lastError ?? null,
      clientUpdatedAt,
      now,
      now,
    ],
  );
}

export function listPendingOutboxMutations(
  limit = 50,
  db: SQLiteExecutor = getDatabase(),
): OutboxMutationRecord[] {
  const rows = db.getAllSync<RawOutboxRow>(
    `SELECT * FROM outbox_mutations
     WHERE status IN ('PENDING', 'FAILED')
     ORDER BY created_at ASC
     LIMIT ?`,
    [limit],
  );
  return rows.map(mapOutboxRow);
}

export function markOutboxSynced(
  clientSideId: string,
  db: SQLiteExecutor = getDatabase(),
): void {
  db.runSync(`DELETE FROM outbox_mutations WHERE client_side_id = ?`, [clientSideId]);
}

export function markOutboxFailed(
  clientSideId: string,
  error: string,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE outbox_mutations
     SET status = 'FAILED',
         retry_count = retry_count + 1,
         last_error = ?,
         updated_at = ?
     WHERE client_side_id = ?`,
    [error, now, clientSideId],
  );
}

export function clearOutbox(db: SQLiteExecutor = getDatabase()): void {
  db.runSync(`DELETE FROM outbox_mutations`);
}
