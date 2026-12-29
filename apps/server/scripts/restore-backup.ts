/** npm run backup:restore -- <file.db>   Stop the server first. The current database is kept next to it. */
import { chmodSync, copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { anchorAudit, audit } from '../src/audit.ts';
import { config } from '../src/config.ts';
import { closeDb, openDb } from '../src/db.ts';
process.umask(0o077); const a = process.argv[2]; if (!a) { console.error('اكتب اسم ملف النسخة. الموجود في:', config.backupsDir); process.exit(1); }
const src = isAbsolute(a) ? a : join(config.backupsDir, a); if (!existsSync(src)) { console.error('الملف غير موجود:', src); process.exit(1); }
if (await fetch(`http://127.0.0.1:${config.port}/api/health`).then(() => true, () => false)) { console.error('أوقف الخادم أولاً.'); process.exit(1); }
let ok = '', n = 0; try { const t = new DatabaseSync(src, { readOnly: true }); ok = (t.prepare('PRAGMA integrity_check').get() as any).integrity_check; n = (t.prepare('SELECT COUNT(*) AS c FROM orders').get() as any).c; t.close(); } catch (e) { ok = (e as Error).message; } if (ok !== 'ok') { console.error('النسخة تالفة:', ok); process.exit(1); }
if (existsSync(config.dbPath)) { const cur = new DatabaseSync(config.dbPath); cur.exec('PRAGMA wal_checkpoint(TRUNCATE)'); cur.close(); const keep = `${config.dbPath}.before-restore-${Date.now()}`; renameSync(config.dbPath, keep); console.log('حُفظت القاعدة الحالية في', basename(keep)); }
for (const x of ['-wal', '-shm']) rmSync(config.dbPath + x, { force: true });
copyFileSync(src, config.dbPath); chmodSync(config.dbPath, 0o600); /* a downloaded copy may be readable by everyone */ openDb(); anchorAudit(true); audit({ id: null, name: 'سطر الأوامر', role: 'system' }, { action: 'backup.restore', detail: basename(src) }); closeDb(); console.log(`تمت الاستعادة (${n} طلب). شغّل الخادم الآن.`);
