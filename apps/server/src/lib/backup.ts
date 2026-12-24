import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.ts';
import { anchorAudit } from '../audit.ts';
import { db } from '../db.ts';

/** Consistent online snapshot (VACUUM INTO). Keeps the newest `keep` files. */
export function backupNow(label = 'auto', keep = 14) {
  anchorAudit(); const file = `buraq-${new Date().toISOString().replace(/[:.]/g, '-')}-${label.replace(/[^a-z0-9]/gi, '')}.db`;
  db.exec(`VACUUM INTO '${join(config.backupsDir, file).replace(/'/g, "''")}'`);
  for (const f of listBackups().slice(keep)) unlinkSync(join(config.backupsDir, f.file));
  return { file, bytes: statSync(join(config.backupsDir, file)).size };
}
export const listBackups = () => readdirSync(config.backupsDir).filter((f) => f.endsWith('.db')).map((file) => { const s = statSync(join(config.backupsDir, file)); return { file, bytes: s.size, at: s.mtimeMs }; }).sort((a, b) => b.at - a.at);
