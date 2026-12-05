import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SQLiteBindArgs, SQLiteBindPrimitive, SQLiteExecutor, SQLiteRunResult } from '../src/db/client';

type NormalizedArgs =
  | { kind: 'positional'; values: SQLInputValue[] }
  | { kind: 'named'; object: Record<string, SQLInputValue> };

function sanitizeBindValue(val: unknown): SQLInputValue {
  if (val === undefined || val === null) {
    return null;
  }
  if (typeof val === 'boolean') {
    return val ? 1 : 0;
  }
  if (typeof val === 'number' || typeof val === 'string' || val instanceof Uint8Array) {
    return val;
  }
  if (val instanceof ArrayBuffer) {
    return new Uint8Array(val);
  }
  return String(val);
}

function normalizeArgs(args: unknown[]): NormalizedArgs {
  if (args.length === 0) {
    return { kind: 'positional', values: [] };
  }

  if (args.length === 1 && Array.isArray(args[0])) {
    return {
      kind: 'positional',
      values: args[0].map(sanitizeBindValue),
    };
  }

  if (
    args.length === 1 &&
    args[0] !== null &&
    typeof args[0] === 'object' &&
    !(args[0] instanceof Uint8Array) &&
    !(args[0] instanceof ArrayBuffer)
  ) {
    const named: Record<string, SQLInputValue> = {};
    for (const [k, v] of Object.entries(args[0] as Record<string, unknown>)) {
      named[k] = sanitizeBindValue(v);
    }
    return { kind: 'named', object: named };
  }

  return {
    kind: 'positional',
    values: args.map(sanitizeBindValue),
  };
}

/**
 * Wraps Node 22 built-in `node:sqlite` (`DatabaseSync`) and normalizes all behavioral
 * differences against `expo-sqlite ~58.0.18` (lastInsertRowId, null misses, plain-object rows,
 * boolean->1|0, undefined->null, param styles, and nested transaction/savepoint handling).
 */
export class NodeSqliteAdapter implements SQLiteExecutor {
  public readonly db: DatabaseSync;
  private txDepth = 0;

  constructor(filename = ':memory:') {
    this.db = new DatabaseSync(filename);
  }

  isInTransactionSync(): boolean {
    return this.txDepth > 0;
  }

  execSync(source: string): void {
    this.db.exec(source);
  }

  async execAsync(source: string): Promise<void> {
    this.execSync(source);
  }

  runSync(source: string, params: SQLiteBindArgs): SQLiteRunResult;
  runSync(source: string, ...params: SQLiteBindPrimitive[]): SQLiteRunResult;
  runSync(source: string, ...args: unknown[]): SQLiteRunResult {
    const stmt = this.db.prepare(source);
    const normalized = normalizeArgs(args);
    const res =
      normalized.kind === 'named'
        ? stmt.run(normalized.object)
        : stmt.run(...normalized.values);
    return {
      lastInsertRowId: Number(res.lastInsertRowid),
      changes: Number(res.changes),
    };
  }

  async runAsync(source: string, params: SQLiteBindArgs): Promise<SQLiteRunResult>;
  async runAsync(source: string, ...params: SQLiteBindPrimitive[]): Promise<SQLiteRunResult>;
  async runAsync(source: string, ...args: unknown[]): Promise<SQLiteRunResult> {
    return this.runSync(source, ...(args as SQLiteBindPrimitive[]));
  }

  getFirstSync<T>(source: string, params: SQLiteBindArgs): T | null;
  getFirstSync<T>(source: string, ...params: SQLiteBindPrimitive[]): T | null;
  getFirstSync<T>(source: string, ...args: unknown[]): T | null {
    const stmt = this.db.prepare(source);
    const normalized = normalizeArgs(args);
    const row =
      normalized.kind === 'named'
        ? stmt.get(normalized.object)
        : stmt.get(...normalized.values);
    if (row === undefined || row === null) {
      return null;
    }
    return { ...row } as T;
  }

  async getFirstAsync<T>(source: string, params: SQLiteBindArgs): Promise<T | null>;
  async getFirstAsync<T>(source: string, ...params: SQLiteBindPrimitive[]): Promise<T | null>;
  async getFirstAsync<T>(source: string, ...args: unknown[]): Promise<T | null> {
    return this.getFirstSync<T>(source, ...(args as SQLiteBindPrimitive[]));
  }

  getAllSync<T>(source: string, params: SQLiteBindArgs): T[];
  getAllSync<T>(source: string, ...params: SQLiteBindPrimitive[]): T[];
  getAllSync<T>(source: string, ...args: unknown[]): T[] {
    const stmt = this.db.prepare(source);
    const normalized = normalizeArgs(args);
    const rows =
      normalized.kind === 'named'
        ? stmt.all(normalized.object)
        : stmt.all(...normalized.values);
    return rows.map((row) => ({ ...row } as T));
  }

  async getAllAsync<T>(source: string, params: SQLiteBindArgs): Promise<T[]>;
  async getAllAsync<T>(source: string, ...params: SQLiteBindPrimitive[]): Promise<T[]>;
  async getAllAsync<T>(source: string, ...args: unknown[]): Promise<T[]> {
    return this.getAllSync<T>(source, ...(args as SQLiteBindPrimitive[]));
  }

  withTransactionSync(task: () => void): void {
    const isOuter = this.txDepth === 0;
    const spName = `sp_${this.txDepth + 1}`;
    this.db.exec(isOuter ? 'BEGIN IMMEDIATE;' : `SAVEPOINT ${spName};`);
    this.txDepth++;
    try {
      task();
      this.db.exec(isOuter ? 'COMMIT;' : `RELEASE SAVEPOINT ${spName};`);
    } catch (err) {
      try {
        this.db.exec(
          isOuter
            ? 'ROLLBACK;'
            : `ROLLBACK TO SAVEPOINT ${spName}; RELEASE SAVEPOINT ${spName};`,
        );
      } catch {
        // ignore rollback cleanup failure
      }
      throw err;
    } finally {
      this.txDepth--;
    }
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    const isOuter = this.txDepth === 0;
    const spName = `sp_${this.txDepth + 1}`;
    this.db.exec(isOuter ? 'BEGIN IMMEDIATE;' : `SAVEPOINT ${spName};`);
    this.txDepth++;
    try {
      await task();
      this.db.exec(isOuter ? 'COMMIT;' : `RELEASE SAVEPOINT ${spName};`);
    } catch (err) {
      try {
        this.db.exec(
          isOuter
            ? 'ROLLBACK;'
            : `ROLLBACK TO SAVEPOINT ${spName}; RELEASE SAVEPOINT ${spName};`,
        );
      } catch {
        // ignore rollback cleanup failure
      }
      throw err;
    } finally {
      this.txDepth--;
    }
  }

  async withExclusiveTransactionAsync(task: (txn: SQLiteExecutor) => Promise<void>): Promise<void> {
    await this.withTransactionAsync(async () => {
      await task(this);
    });
  }

  closeSync(): void {
    this.db.close();
  }

  async closeAsync(): Promise<void> {
    this.closeSync();
  }
}
