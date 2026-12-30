import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { join } from 'node:path';
import { config } from './config.ts';
import { SCHEMA } from './schema.ts';

export type Row = Record<string, any>;

export let db: DatabaseSync;
const cache = new Map<string, StatementSync>();

export function openDb(path = config.dbPath) {
  db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = ${process.env.BURAQ_SYNC === 'NORMAL' ? 'NORMAL' : 'FULL'}; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -64000;`); // FULL: a confirmed order survives a power cut
  db.exec(SCHEMA); migrate();
  cache.clear();
  return db;
}
/** Columns added after the first version: an existing database gains them in place and keeps all its data. */
function migrate() {
  const add = (table: string, col: string, def: string, fill = '') => {
    if ((db.prepare(`PRAGMA table_info(${table})`).all() as any[]).some((c) => c.name === col)) return;
    db.exec('BEGIN IMMEDIATE'); try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); if (fill) db.exec(fill); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  const users = (db.prepare("SELECT sql FROM sqlite_master WHERE name = 'users'").get() as any).sql as string; const oldUnique = /phone TEXT UNIQUE/.test(users);
  if (oldUnique && db.prepare('SELECT 1 FROM users LIMIT 1').get()) { const f = join(config.backupsDir, `buraq-${new Date().toISOString().replace(/[:.]/g, '-')}-beforeupgrade.db`); db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`); }
  add('users', 'phone_verified', 'INTEGER NOT NULL DEFAULT 0', "UPDATE users SET phone_verified = 1 WHERE phone IS NOT NULL AND (role IN ('owner','admin') OR (role = 'driver' AND status NOT IN ('pending','rejected')) OR (role = 'customer' AND is_guest = 0 AND password_hash IS NULL AND google_sub IS NULL))"); // staff were vetted by a manager; password-less customers came in through a phone code
  add('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0', "UPDATE users SET email_verified = 1 WHERE email IS NOT NULL AND (role != 'customer' OR google_sub IS NOT NULL)");
  add('otp_codes', 'ip', "TEXT NOT NULL DEFAULT ''");
  add('products', 'auto_off', 'INTEGER NOT NULL DEFAULT 0', 'UPDATE products SET auto_off = 1 WHERE stock <= 0 AND available = 0');
  add('orders', 'stock_held', 'INTEGER NOT NULL DEFAULT 1', "UPDATE orders SET stock_held = 0 WHERE status IN ('cancelled','rejected')");
  add('notifications', 'topic', 'TEXT', "UPDATE notifications SET topic = CASE WHEN title LIKE 'طلب جديد%' THEN 'orders' ELSE 'customers' END WHERE role = 'admin'");
  add('notifications', 'url', "TEXT NOT NULL DEFAULT ''"); add('notifications', 'about', 'TEXT'); add('users', 'notices_seen_at', 'INTEGER'); add('users', 'deleted_at', 'INTEGER');
  add('users', 'totp_step', 'INTEGER NOT NULL DEFAULT 0');
  for (const c of ['account', 'holder', 'qr']) add('payment_methods', c, "TEXT NOT NULL DEFAULT ''"); add('partners', 'free_from', 'INTEGER NOT NULL DEFAULT 0');
  add('orders', 'payment_ref', 'TEXT'); add('orders', 'payment_proof', "TEXT NOT NULL DEFAULT ''"); add('orders', 'payment_note', "TEXT NOT NULL DEFAULT ''"); add('orders', 'payment_at', 'INTEGER'); add('orders', 'paid_amount', 'INTEGER NOT NULL DEFAULT 0');
  add('users', 'invite_code', 'TEXT'); add('users', 'invited_by', 'TEXT');
  add('orders', 'discount_platform', 'INTEGER NOT NULL DEFAULT 0'); add('orders', 'points_used', 'INTEGER NOT NULL DEFAULT 0'); add('orders', 'points_value', 'INTEGER NOT NULL DEFAULT 0'); add('orders', 'cash_to', "TEXT NOT NULL DEFAULT ''");
  add('orders', 'cash_in_at', 'INTEGER', "UPDATE orders SET cash_in_at = COALESCE(delivered_at, updated_at) WHERE status = 'completed'"); // money of the past was settled by hand: no driver starts with a debt
  for (const c of ['max_uses', 'per_user', 'new_only', 'shown']) add('coupons', c, 'INTEGER NOT NULL DEFAULT 0'); add('coupons', 'ends_at', "TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payref ON orders(payment_ref) WHERE payment_ref IS NOT NULL; CREATE INDEX IF NOT EXISTS idx_orders_pay ON orders(payment_status, status); CREATE INDEX IF NOT EXISTS idx_orders_coupon ON orders(coupon_code, customer_id) WHERE coupon_code != \'\'; CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(customer_phone) WHERE customer_phone != \'\'; CREATE INDEX IF NOT EXISTS idx_orders_cash ON orders(status, payment_method_id) WHERE cash_in_at IS NULL');
  if (oldUnique) { // SQLite cannot drop a UNIQUE from a column, so the table is rebuilt (the documented procedure), all rows kept
    const cols = (db.prepare('PRAGMA table_info(users)').all() as any[]).map((c) => c.name).join(', ');
    db.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE');
    try { db.exec(`${/CREATE TABLE IF NOT EXISTS users \([\s\S]*?\n\);/.exec(SCHEMA)![0].replace('IF NOT EXISTS users', 'users_new')} INSERT INTO users_new (${cols}) SELECT ${cols} FROM users; DROP TABLE users; ALTER TABLE users_new RENAME TO users;`); if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('foreign keys'); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); }
    db.exec(SCHEMA);
  }
  add('users', 'desk_entry', 'INTEGER NOT NULL DEFAULT 1'); add('sessions', 'desk', 'INTEGER NOT NULL DEFAULT 0'); // after the table above was rebuilt
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_invite ON users(invite_code) WHERE invite_code IS NOT NULL');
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
