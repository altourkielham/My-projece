import { createReadStream, mkdtempSync, readdirSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createGzip } from 'node:zlib';
import { config } from '../config.ts';
import { anchorAudit } from '../audit.ts';
import { db } from '../db.ts';

const snapshot = (file: string) => { anchorAudit(); db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); };
/** Consistent online snapshot (VACUUM INTO). Keeps the newest `keep` files. */
export function backupNow(label = 'auto', keep = 14) {
  const file = `buraq-${new Date().toISOString().replace(/[:.]/g, '-')}-${label.replace(/[^a-z0-9]/gi, '')}.db`; snapshot(join(config.backupsDir, file));
  for (const f of listBackups().slice(keep)) unlinkSync(join(config.backupsDir, f.file));
  return { file, bytes: statSync(join(config.backupsDir, file)).size };
}
export const listBackups = () => readdirSync(config.backupsDir).filter((f) => f.endsWith('.db')).map((file) => { const s = statSync(join(config.backupsDir, file)); return { file, bytes: s.size, at: s.mtimeMs }; }).sort((a, b) => b.at - a.at);
/** Checked every hour against the last copy on disk, so restarting the server never postpones the daily copy. */
export function backupIfDue(every = 24 * 3_600_000) { const last = listBackups().find((b) => b.file.endsWith('-auto.db')); if (last && Date.now() - last.at < every - 60_000) return null; return backupNow(); }

// ---------- everything in one file: database + photos, the format `deploy/buraq.sh restore` reads ----------
function header(name: string, size: number, mtime: number, dir = false) {
  const h = Buffer.alloc(512); const put = (v: string, at: number, len: number) => h.write(v, at, len, 'utf8'); const oct = (n: number, len: number) => `${Math.floor(n).toString(8).padStart(len - 1, '0')}\0`;
  put(name, 0, 100); put(oct(dir ? 0o755 : 0o644, 8), 100, 8); put(oct(0, 8), 108, 8); put(oct(0, 8), 116, 8); put(oct(size, 12), 124, 12); put(oct(mtime / 1000, 12), 136, 12); put('        ', 148, 8); put(dir ? '5' : '0', 156, 1); put('ustar\0', 257, 6); put('00', 263, 2);
  put(`${h.reduce((s, b) => s + b, 0).toString(8).padStart(6, '0')}\0 `, 148, 8); return h;
}
async function* entries(dbFile: string): AsyncGenerator<Buffer> {
  async function* file(path: string, name: string) {
    let s; try { s = statSync(path); } catch { return; } if (!s.isFile()) return; yield header(name, s.size, s.mtimeMs); let sent = 0;
    for await (const c of createReadStream(path, { end: Math.max(0, s.size - 1) })) { if (sent >= s.size) break; sent += (c as Buffer).length; yield c as Buffer; } if (sent !== s.size) throw new Error(`${name} changed while being copied`); if (s.size % 512) yield Buffer.alloc(512 - (s.size % 512));
  }
  yield* file(dbFile, './buraq.db'); yield header('./uploads/', 0, Date.now(), true); for (const f of readdirSync(config.uploadsDir)) if (/^[\w.-]{1,80}$/.test(f)) yield* file(join(config.uploadsDir, f), `./uploads/${f}`);
  yield header('./receipts/', 0, Date.now(), true); for (const f of readdirSync(config.receiptsDir)) if (/^[\w.-]{1,80}$/.test(f)) yield* file(join(config.receiptsDir, f), `./receipts/${f}`); yield Buffer.alloc(1024);
}
export function fullBackup() {
  const dir = mkdtempSync(join(tmpdir(), 'buraq-full-')); const f = join(dir, 'buraq.db'); const clean = () => rmSync(dir, { recursive: true, force: true });
  try { snapshot(f); } catch (e) { clean(); throw e; }
  const src = Readable.from(entries(f)); const out = createGzip({ level: 1 }); src.on('error', (e) => out.destroy(e)); src.pipe(out); out.on('close', () => { src.destroy(); clean(); }); return out;
}
