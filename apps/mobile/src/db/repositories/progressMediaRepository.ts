import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';
import { addMeasurement } from './measurementRepository';

export interface ProgressFileSystemAdapter {
  documentDirectory: string | null;
  getInfoAsync: (fileUri: string) => Promise<{ exists: boolean }>;
  makeDirectoryAsync: (fileUri: string, options?: { intermediates?: boolean }) => Promise<void>;
  copyAsync: (options: { from: string; to: string }) => Promise<void>;
  deleteAsync?: (fileUri: string, options?: { idempotent?: boolean }) => Promise<void>;
}

export interface LocalProgressMediaRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  serverMediaId: string | null;
  localFileUri: string | null;
  localUri: string | null;
  remoteMediaUrl: string | null;
  mediaType: string;
  category: string | null;
  weightKg: number | null;
  notes: string | null;
  capturedAt: string;
  recordedAt: string;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  deletedAt: string | null;
}

interface RawProgressMediaRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  local_file_uri: string | null;
  remote_media_url: string | null;
  media_type: string;
  category: string | null;
  weight_kg: number | null;
  notes: string | null;
  captured_at: string;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  deleted_at: string | null;
}

function mapProgressMediaRow(row: RawProgressMediaRow): LocalProgressMediaRecord {
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    serverMediaId: row.server_id,
    localFileUri: row.local_file_uri,
    localUri: row.local_file_uri,
    remoteMediaUrl: row.remote_media_url,
    mediaType: row.media_type || 'image',
    category: row.category,
    weightKg: row.weight_kg,
    notes: row.notes,
    capturedAt: row.captured_at,
    recordedAt: row.captured_at,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
  };
}

async function resolveFileSystem(
  override?: ProgressFileSystemAdapter | null,
): Promise<ProgressFileSystemAdapter | null> {
  if (override) return override;
  try {
    const fsModule = await import('expo-file-system/legacy');
    return {
      documentDirectory: fsModule.documentDirectory ?? null,
      getInfoAsync: fsModule.getInfoAsync,
      makeDirectoryAsync: fsModule.makeDirectoryAsync,
      copyAsync: fsModule.copyAsync,
      deleteAsync: fsModule.deleteAsync,
    };
  } catch {
    return null;
  }
}

export function listProgressMedia(
  limit = 200,
  db: SQLiteExecutor = getDatabase(),
): LocalProgressMediaRecord[] {
  const rows = db.getAllSync<RawProgressMediaRow>(
    `SELECT * FROM local_progress_media
     WHERE deleted_at IS NULL
     ORDER BY captured_at DESC, created_at DESC
     LIMIT ?`,
    [limit],
  );
  return rows.map(mapProgressMediaRow);
}

export function getProgressMediaById(
  id: string,
  db: SQLiteExecutor = getDatabase(),
): LocalProgressMediaRecord | null {
  const trimmed = id.trim();
  if (!trimmed) return null;
  const row = db.getFirstSync<RawProgressMediaRow>(
    `SELECT * FROM local_progress_media
     WHERE deleted_at IS NULL AND (id = ? OR server_id = ? OR client_side_id = ?)
     LIMIT 1`,
    [trimmed, trimmed, trimmed],
  );
  return row ? mapProgressMediaRow(row) : null;
}

export function getLatestProgressMediaByCategory(
  category?: string | null,
  db: SQLiteExecutor = getDatabase(),
): LocalProgressMediaRecord | null {
  const row =
    category && category.trim()
      ? db.getFirstSync<RawProgressMediaRow>(
          `SELECT * FROM local_progress_media
           WHERE deleted_at IS NULL AND UPPER(TRIM(COALESCE(category, ''))) = UPPER(TRIM(?))
           ORDER BY captured_at DESC, created_at DESC
           LIMIT 1`,
          [category.trim()],
        )
      : db.getFirstSync<RawProgressMediaRow>(
          `SELECT * FROM local_progress_media
           WHERE deleted_at IS NULL
           ORDER BY captured_at DESC, created_at DESC
           LIMIT 1`,
        );
  return row ? mapProgressMediaRow(row) : null;
}

export interface SaveProgressMediaInput {
  id?: string;
  clientSideId?: string;
  serverId?: string | null;
  sourceUri: string;
  remoteMediaUrl?: string | null;
  mediaType?: string;
  category?: string | null;
  weightKg?: number | string | null;
  notes?: string | null;
  recordedAt?: string;
  capturedAt?: string;
  syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED';
  linkMeasurement?: boolean;
}

export async function saveProgressMedia(
  input: SaveProgressMediaInput,
  db: SQLiteExecutor = getDatabase(),
  fileSystemOverride?: ProgressFileSystemAdapter | null,
): Promise<LocalProgressMediaRecord> {
  const now = new Date().toISOString();
  const id = input.id?.trim() || generateUuid();
  const clientSideId = input.clientSideId?.trim() || id;
  const capturedAt =
    (typeof input.recordedAt === 'string' && input.recordedAt.trim()) ||
    (typeof input.capturedAt === 'string' && input.capturedAt.trim()) ||
    now;

  let persistedUri = input.sourceUri.trim();
  const fs = await resolveFileSystem(fileSystemOverride);

  if (fs && fs.documentDirectory && persistedUri) {
    const baseDir = fs.documentDirectory.endsWith('/')
      ? fs.documentDirectory
      : `${fs.documentDirectory}/`;
    const progressDir = `${baseDir}progress`;
    const targetUri = `${progressDir}/${id}.jpg`;

    if (persistedUri !== targetUri) {
      const dirInfo = await fs.getInfoAsync(progressDir);
      if (!dirInfo.exists) {
        await fs.makeDirectoryAsync(progressDir, { intermediates: true });
      }
      await fs.copyAsync({ from: persistedUri, to: targetUri });
      persistedUri = targetUri;
    }
  }

  let parsedWeightKg: number | null = null;
  if (input.weightKg !== undefined && input.weightKg !== null && input.weightKg !== '') {
    const w =
      typeof input.weightKg === 'number'
        ? input.weightKg
        : Number(String(input.weightKg).trim().replace(',', '.'));
    if (Number.isFinite(w) && w > 0) {
      parsedWeightKg = Math.round(w * 100) / 100;
    }
  }

  const syncStatus = input.syncStatus ?? 'LOCAL_ONLY';

  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO local_progress_media (
        id, client_side_id, server_id, local_file_uri, remote_media_url,
        media_type, category, weight_kg, notes, captured_at,
        sync_status, client_updated_at, created_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
      ON CONFLICT(id) DO UPDATE SET
        client_side_id = COALESCE(excluded.client_side_id, local_progress_media.client_side_id),
        server_id = COALESCE(excluded.server_id, local_progress_media.server_id),
        local_file_uri = COALESCE(excluded.local_file_uri, local_progress_media.local_file_uri),
        remote_media_url = COALESCE(excluded.remote_media_url, local_progress_media.remote_media_url),
        category = excluded.category,
        weight_kg = excluded.weight_kg,
        notes = excluded.notes,
        captured_at = excluded.captured_at,
        sync_status = excluded.sync_status,
        client_updated_at = excluded.client_updated_at,
        deleted_at = NULL`,
      [
        id,
        clientSideId,
        input.serverId ?? null,
        persistedUri || null,
        input.remoteMediaUrl ?? null,
        input.mediaType?.trim() || 'image',
        input.category?.trim() || 'FRONT',
        parsedWeightKg,
        input.notes?.trim() || null,
        capturedAt,
        syncStatus,
        now,
        now,
      ],
    );

    if (parsedWeightKg !== null && input.linkMeasurement !== false) {
      addMeasurement(
        {
          weightKg: parsedWeightKg,
          recordedAt: capturedAt,
          syncStatus: 'PHOTO_LINKED',
        },
        db,
      );
    }
  });

  const saved = getProgressMediaById(id, db);
  if (!saved) {
    throw new Error('Impossibile salvare la foto progresso nel database locale');
  }
  return saved;
}

export function listPendingProgressMedia(
  db: SQLiteExecutor = getDatabase(),
): LocalProgressMediaRecord[] {
  const rows = db.getAllSync<RawProgressMediaRow>(
    `SELECT * FROM local_progress_media
     WHERE sync_status IN ('LOCAL_ONLY', 'PENDING')
       AND server_id IS NULL
       AND deleted_at IS NULL
     ORDER BY captured_at ASC, created_at ASC`,
  );
  return rows.map(mapProgressMediaRow);
}

export function markProgressMediaSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  remoteMediaUrl?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const resolvedRemote =
    remoteMediaUrl ?? (serverId ? `/media/file/${serverId}` : null);
  db.runSync(
    `UPDATE local_progress_media
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         remote_media_url = COALESCE(?, remote_media_url)
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, resolvedRemote, idOrClientSideId, idOrClientSideId],
  );
}

export function softDeleteProgressMedia(
  id: string,
  deletedAt = new Date().toISOString(),
  db: SQLiteExecutor = getDatabase(),
): void {
  const existing = db.getFirstSync<RawProgressMediaRow>(
    `SELECT * FROM local_progress_media
     WHERE id = ? OR server_id = ? OR client_side_id = ?
     LIMIT 1`,
    [id, id, id],
  );
  if (!existing) return;

  const nextSyncStatus = existing.server_id ? 'PENDING' : 'LOCAL_ONLY';
  db.runSync(
    `UPDATE local_progress_media
     SET deleted_at = ?, client_updated_at = ?, sync_status = ?
     WHERE id = ?`,
    [deletedAt, deletedAt, nextSyncStatus, existing.id],
  );
}

export function upsertProgressMediaFromServer(
  serverMedia: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalProgressMediaRecord | null {
  if (!serverMedia || typeof serverMedia !== 'object') return null;
  const serverId =
    typeof serverMedia.id === 'string' && serverMedia.id.trim() ? serverMedia.id.trim() : null;
  const cid =
    (typeof serverMedia.clientSideId === 'string' && serverMedia.clientSideId.trim()) ||
    (typeof serverMedia.clientSyncId === 'string' && serverMedia.clientSyncId.trim()) ||
    null;
  if (!serverId && !cid) return null;

  const lookupId = cid ?? serverId!;
  const existing = db.getFirstSync<RawProgressMediaRow>(
    `SELECT * FROM local_progress_media
     WHERE (server_id IS NOT NULL AND server_id = ?)
        OR (client_side_id IS NOT NULL AND client_side_id = ?)
        OR id = ?
     LIMIT 1`,
    [serverId, cid, lookupId],
  );

  const deletedAt =
    typeof serverMedia.deletedAt === 'string' && serverMedia.deletedAt.trim()
      ? serverMedia.deletedAt.trim()
      : null;

  if (deletedAt) {
    if (existing) {
      db.runSync(
        `UPDATE local_progress_media
         SET deleted_at = ?, sync_status = 'SYNCED', server_id = COALESCE(?, server_id)
         WHERE id = ?`,
        [deletedAt, serverId, existing.id],
      );
    }
    return null;
  }

  const now = new Date().toISOString();
  const targetId = existing?.id || cid || serverId!;
  const capturedAt =
    (typeof serverMedia.recordedAt === 'string' && serverMedia.recordedAt.trim()) ||
    (typeof serverMedia.capturedAt === 'string' && serverMedia.capturedAt.trim()) ||
    (typeof serverMedia.createdAt === 'string' && serverMedia.createdAt.trim()) ||
    now;

  let weightKg: number | null = null;
  if (serverMedia.weightKg !== undefined && serverMedia.weightKg !== null) {
    const w = Number(serverMedia.weightKg);
    if (Number.isFinite(w) && w > 0) weightKg = Math.round(w * 100) / 100;
  }

  const remoteUrl =
    typeof serverMedia.remoteMediaUrl === 'string' && serverMedia.remoteMediaUrl.trim()
      ? serverMedia.remoteMediaUrl.trim()
      : typeof serverMedia.url === 'string' && serverMedia.url.trim()
        ? serverMedia.url.trim()
        : serverId
          ? `/media/file/${serverId}`
          : null;

  db.runSync(
    `INSERT INTO local_progress_media (
      id, client_side_id, server_id, local_file_uri, remote_media_url,
      media_type, category, weight_kg, notes, captured_at,
      sync_status, client_updated_at, created_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_progress_media.client_side_id),
      server_id = COALESCE(excluded.server_id, local_progress_media.server_id),
      local_file_uri = COALESCE(local_progress_media.local_file_uri, excluded.local_file_uri),
      remote_media_url = COALESCE(excluded.remote_media_url, local_progress_media.remote_media_url),
      media_type = excluded.media_type,
      category = excluded.category,
      weight_kg = excluded.weight_kg,
      notes = excluded.notes,
      captured_at = excluded.captured_at,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_progress_media.client_updated_at),
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      existing?.local_file_uri ?? null,
      remoteUrl,
      typeof serverMedia.mediaType === 'string' && serverMedia.mediaType.trim()
        ? serverMedia.mediaType.trim()
        : 'image',
      typeof serverMedia.category === 'string' && serverMedia.category.trim()
        ? serverMedia.category.trim()
        : existing?.category ?? 'FRONT',
      weightKg,
      typeof serverMedia.notes === 'string' ? serverMedia.notes : null,
      capturedAt,
      typeof serverMedia.clientUpdatedAt === 'string'
        ? serverMedia.clientUpdatedAt
        : typeof serverMedia.updatedAt === 'string'
          ? serverMedia.updatedAt
          : null,
      typeof serverMedia.createdAt === 'string' ? serverMedia.createdAt : existing?.created_at ?? now,
    ],
  );

  return getProgressMediaById(targetId, db);
}
