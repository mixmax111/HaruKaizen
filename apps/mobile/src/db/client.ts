import { openDatabaseSync } from 'expo-sqlite';
import { runMigrations } from './migrations';
import { seedDatabase } from './seed';
import { migrateLegacyAsyncStorage } from './legacyMigration';

export const DATABASE_NAME = 'harukaizen.db';

export interface SQLiteRunResult {
  lastInsertRowId: number;
  changes: number;
}

export type SQLiteBindPrimitive = string | number | null | boolean | Uint8Array | ArrayBuffer;
export type SQLiteBindArgs = Record<string, SQLiteBindPrimitive> | SQLiteBindPrimitive[];

export interface SQLiteExecutor {
  execAsync(source: string): Promise<void>;
  execSync(source: string): void;
  runAsync(source: string, params: SQLiteBindArgs): Promise<SQLiteRunResult>;
  runAsync(source: string, ...params: SQLiteBindPrimitive[]): Promise<SQLiteRunResult>;
  runSync(source: string, params: SQLiteBindArgs): SQLiteRunResult;
  runSync(source: string, ...params: SQLiteBindPrimitive[]): SQLiteRunResult;
  getFirstAsync<T>(source: string, params: SQLiteBindArgs): Promise<T | null>;
  getFirstAsync<T>(source: string, ...params: SQLiteBindPrimitive[]): Promise<T | null>;
  getFirstSync<T>(source: string, params: SQLiteBindArgs): T | null;
  getFirstSync<T>(source: string, ...params: SQLiteBindPrimitive[]): T | null;
  getAllAsync<T>(source: string, params: SQLiteBindArgs): Promise<T[]>;
  getAllAsync<T>(source: string, ...params: SQLiteBindPrimitive[]): Promise<T[]>;
  getAllSync<T>(source: string, params: SQLiteBindArgs): T[];
  getAllSync<T>(source: string, ...params: SQLiteBindPrimitive[]): T[];
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
  withTransactionSync(task: () => void): void;
  withExclusiveTransactionAsync?(task: (txn: SQLiteExecutor) => Promise<void>): Promise<void>;
  isInTransactionSync?(): boolean;
  closeAsync?(): Promise<void>;
  closeSync?(): void;
}

let activeDb: SQLiteExecutor | null = null;
let initializedPromise: Promise<SQLiteExecutor> | null = null;
let isBootComplete = false;

export function applyPragmas(db: SQLiteExecutor): void {
  db.execSync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);
}

export function isDatabaseInitialized(): boolean {
  return activeDb !== null && isBootComplete;
}

export function getDatabase(): SQLiteExecutor {
  if (activeDb) {
    return activeDb;
  }

  const db: SQLiteExecutor = openDatabaseSync(DATABASE_NAME);
  applyPragmas(db);
  runMigrations(db);
  seedDatabase(db);
  activeDb = db;
  isBootComplete = true;
  return db;
}

export async function initializeDatabase(
  dbOverride?: SQLiteExecutor,
  options?: { skipSeed?: boolean; skipLegacyMigration?: boolean },
): Promise<SQLiteExecutor> {
  if (dbOverride && activeDb !== dbOverride) {
    activeDb = null;
    initializedPromise = null;
    isBootComplete = false;
  }

  if (initializedPromise) {
    return initializedPromise;
  }

  initializedPromise = (async () => {
    const db: SQLiteExecutor = dbOverride ?? activeDb ?? openDatabaseSync(DATABASE_NAME);
    applyPragmas(db);
    runMigrations(db);
    if (!options?.skipLegacyMigration) {
      try {
        const migrationResult = await migrateLegacyAsyncStorage(db);
        if (!migrationResult.migrated && !migrationResult.alreadyMigrated && migrationResult.error) {
          console.warn(
            '[DB] Migrazione legacy AsyncStorage rimandata per errore di lettura:',
            migrationResult.error,
          );
        }
      } catch (err) {
        console.warn('[DB] Migrazione legacy AsyncStorage fallita (verrà ritentata al prossimo avvio):', err);
      }
    }
    if (!options?.skipSeed) {
      seedDatabase(db);
    }
    activeDb = db;
    isBootComplete = true;
    return db;
  })();

  try {
    return await initializedPromise;
  } catch (err) {
    initializedPromise = null;
    throw err;
  }
}

export function resetDatabaseForTests(): void {
  if (activeDb && typeof activeDb.closeSync === 'function') {
    try {
      activeDb.closeSync();
    } catch {
      // ignore close failures during test cleanup
    }
  }
  activeDb = null;
  initializedPromise = null;
  isBootComplete = false;
}
