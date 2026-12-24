import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { config } from './config.ts';
import { SCHEMA } from './schema.ts';

export type Row = Record<string, any>;

export let db: DatabaseSync;
const cache = new Map<string, StatementSync>();

export function openDb(path = config.dbPath) {
  db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = ${process.env.BURAQ_SYNC === 'NORMAL' ? 'NORMAL' : 'FULL'}; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -64000;`); // FULL: a confirmed order survives a power cut
  db.exec(SCHEMA);
  cache.clear();
  return db;
}
export function closeDb() { try { db?.close(); } catch { /* */ } }

const stmt = (sql: string) => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
export const get = <T = Row>(sql: string, ...p: any[]) => stmt(sql).get(...p) as T | undefined;
export const all = <T = Row>(sql: string, ...p: any[]) => stmt(sql).all(...p) as T[];
export const run = (sql: string, ...p: any[]) => stmt(sql).run(...p) as { changes: number | bigint; lastInsertRowid: number | bigint };
export const changes = (r: { changes: number | bigint }) => Number(r.changes);

let depth = 0;
let pending: (() => void)[] = [];
const rollbackHooks: (() => void)[] = [];
export const onRollback = (fn: () => void) => { rollbackHooks.push(fn); };
/** Runs now, or after the surrounding transaction commits (dropped on rollback): nobody is told about work that never happened. */
export function afterCommit(fn: () => void) { if (depth > 0) pending.push(fn); else fn(); }
/** Atomic block. Single-writer SQLite + BEGIN IMMEDIATE makes check-then-write sequences (stock, driver accept) race-free. */
export function tx<T>(fn: () => T): T {
  if (depth > 0) { depth++; try { return fn(); } finally { depth--; } }
  db.exec('BEGIN IMMEDIATE');
  depth = 1; pending = [];
  let ok = false;
  try { const r = fn(); db.exec('COMMIT'); ok = true; return r; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } rollbackHooks.forEach((h) => h()); throw e; } finally { depth = 0; const q = pending; pending = []; if (ok) q.forEach((f) => { try { f(); } catch (e) { console.error(e); } }); }
}

export function nextCounter(name: string): number {
  const r = get<{ value: number }>('UPDATE counters SET value = value + 1 WHERE name = ? RETURNING value', name);
  if (r) return r.value;
  run('INSERT INTO counters (name, value) VALUES (?, 1)', name);
  return 1;
}
