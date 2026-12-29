import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { checkPasswordStrength, hashPassword } from './auth.ts';
import { DATA, ROOT } from './config.ts';
import { get, run } from './db.ts';
import { isEmail, now, uid } from './util.ts';

/** The owner's private file is never part of the project: it is looked for beside it, in the data folder and in Downloads. */
function privateFile(): Record<string, string | undefined> {
  if (process.env.OWNER_EMAIL) return process.env; if (process.env.NODE_ENV === 'test') return {};
  for (const dir of [resolve(ROOT, '../..'), DATA, join(homedir(), 'Downloads')]) try { const f = existsSync(dir) && readdirSync(dir).find((n) => /^buraq-owner.*\.(env|txt)$/i.test(n)); if (f) return parseEnv(readFileSync(join(dir, f), 'utf8')); } catch { /* unreadable folder: try the next */ }
  return {};
}
/** First start: the owner's account from OWNER_EMAIL and OWNER_PASSWORD_HASH (or OWNER_PASSWORD). An existing owner is never touched, so the file cannot be used to take the platform over later. */
export async function ensureOwner(): Promise<'exists' | 'created' | 'missing'> {
  if (get('SELECT 1 FROM users WHERE is_super = 1')) return 'exists';
  const e = privateFile(); const email = (e.OWNER_EMAIL ?? '').trim().toLowerCase(); if (!isEmail(email)) return 'missing';
  let hash = (e.OWNER_PASSWORD_HASH ?? '').trim().replace(/:/g, '$'); if (!/^s2\$\d+\$\d+\$[\w+/=]+\$[\w+/=]+$/.test(hash)) { const p = e.OWNER_PASSWORD ?? ''; checkPasswordStrength(p, { staff: true, not: [email] }); hash = await hashPassword(p); }
  run("INSERT INTO users (id, role, email, password_hash, name, is_super, created_at) VALUES (?, 'admin', ?, ?, ?, 1, ?)", uid('adm'), email, hash, (e.OWNER_NAME ?? '').trim() || 'المالك', now()); return 'created';
}
