import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { audit } from './audit.ts';
import { actorOf, checkPasswordStrength, hashPassword } from './auth.ts';
import { DATA, ROOT } from './config.ts';
import { get, run, tx } from './db.ts';
import { conflict, isEmail, now, uid } from './util.ts';

/** The owner's private file is never part of the project: it is looked for beside it, in the data folder and in Downloads. */
function privateFile(): Record<string, string | undefined> {
  if (process.env.OWNER_EMAIL) return process.env; if (process.env.NODE_ENV === 'test') return {};
  for (const dir of [resolve(ROOT, '../..'), DATA, join(homedir(), 'Downloads')]) try { const f = existsSync(dir) && readdirSync(dir).find((n) => /^buraq-owner.*\.(env|txt)$/i.test(n)); if (f) return parseEnv(readFileSync(join(dir, f), 'utf8')); } catch { /* unreadable folder: try the next */ }
  return {};
}
/** First start: the owner's account from OWNER_EMAIL and OWNER_PASSWORD_HASH (or OWNER_PASSWORD). An existing owner is never touched, so the file cannot be used to take the platform over later. */
export async function ensureOwner(): Promise<'exists' | 'created' | 'missing' | 'reset'> {
  const old = get<any>('SELECT id FROM users WHERE is_super = 1'); const reset = !!old && process.env.BURAQ_OWNER_RESET === '1'; delete process.env.BURAQ_OWNER_RESET; if (old && !reset) return 'exists';
  const e = privateFile(); const email = (e.OWNER_EMAIL ?? '').trim().toLowerCase(); if (!isEmail(email)) return 'missing';
  let hash = (e.OWNER_PASSWORD_HASH ?? '').trim().replace(/:/g, '$'); if (!/^s2\$\d+\$\d+\$[\w+/=]+\$[\w+/=]+$/.test(hash)) { const p = e.OWNER_PASSWORD ?? ''; checkPasswordStrength(p, { staff: true, not: [email] }); hash = await hashPassword(p); }
  if (old) { // the owner cannot get in and started the server with fix-login.bat: only someone who already controls this computer can do that
    tx(() => { run("UPDATE users SET email = NULL WHERE email = ? AND id != ? AND role = 'admin'", email, old.id); run("UPDATE users SET email = ?, password_hash = ?, status = 'active', totp_enabled = 0, totp_secret = NULL WHERE id = ?", email, hash, old.id); run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', now(), old.id); run('DELETE FROM login_attempts WHERE key LIKE ?', `pw:${old.id}%`); });
    audit(actorOf(null), { action: 'auth.owner_reset', entity: 'user', entityId: old.id, detail: 'أُعيد ضبط دخول المالك من الملف الخاص عند تشغيل الخادم' }); return 'reset';
  }
  createOwner(email, hash, (e.OWNER_NAME ?? '').trim() || 'المالك'); return 'created';
}
/** There is one owner; a second is refused inside the same step. */
export const createOwner = (email: string, hash: string, name: string) => tx(() => {
  if (get('SELECT 1 FROM users WHERE is_super = 1')) throw conflict('OWNER_EXISTS', 'حساب المدير موجود بالفعل');
  if (get("SELECT 1 FROM users WHERE email = ? AND role = 'admin'", email)) throw conflict('EMAIL_EXISTS', 'البريد مستخدم مسبقاً');
  run("INSERT INTO users (id, role, email, password_hash, name, is_super, created_at) VALUES (?, 'admin', ?, ?, ?, 1, ?)", uid('adm'), email, hash, name, now());
});
