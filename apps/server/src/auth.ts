import { createHmac, createPublicKey, createVerify, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.ts';
import { all, changes, get, run, tx } from './db.ts';
import { audit, type Actor } from './audit.ts';
import { cleanPerms } from './perms.ts';
import { HttpError, bad, conflict, forbidden, isEmail, json, normalizePhone, now, sha256, uid } from './util.ts';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number }) => Promise<Buffer>;

export interface AuthUser { id: string; role: 'customer' | 'owner' | 'driver' | 'admin'; name: string; email: string | null; phone: string | null; status: string; isSuper: boolean; isGuest: boolean; permissions: Record<string, boolean>; partnerId: string | null; totpEnabled: boolean; sessionId?: string }

export const APP_ROLE: Record<string, AuthUser['role']> = { customer: 'customer', partner: 'owner', driver: 'driver', admin: 'admin' };

export const toAuthUser = (r: any): AuthUser => ({ id: r.id, role: r.role, name: r.name, email: r.email, phone: r.phone, status: r.status, isSuper: !!r.is_super, isGuest: !!r.is_guest, permissions: r.is_super ? Object.fromEntries(['stores', 'products', 'drivers', 'customers', 'orders', 'layouts', 'offers', 'stats', 'add_admins', 'delete_data', 'settings', 'audit'].map((k) => [k, true])) : json(r.permissions, {}), partnerId: r.partner_id, totpEnabled: !!r.totp_enabled });
export const publicUser = (u: AuthUser, extra: Record<string, unknown> = {}) => ({ id: u.id, role: u.role, name: u.name, email: u.email, phone: u.phone, status: u.status, isSuper: u.isSuper, isGuest: u.isGuest, permissions: u.permissions, partnerId: u.partnerId, totpEnabled: u.totpEnabled, ...extra });

// ---------- passwords ----------
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 64, { N: config.scryptN });
  return `s1$${config.scryptN}$${salt.toString('base64')}$${h.toString('base64')}`;
}
export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  if (!stored) { await scrypt(pw, Buffer.alloc(16), 64, { N: config.scryptN }); return false; } // constant-ish time
  const [v, n, salt, hash] = stored.split('$');
  if (v !== 's1') return false;
  const h = await scrypt(pw, Buffer.from(salt, 'base64'), 64, { N: Number(n) });
  const want = Buffer.from(hash, 'base64');
  return want.length === h.length && timingSafeEqual(want, h);
}
export function checkPasswordStrength(pw: string) { if (typeof pw !== 'string' || pw.length < 8) throw bad('WEAK_PASSWORD', 'كلمة المرور يجب ألا تقل عن 8 أحرف'); }

// ---------- sessions ----------
const sessionCache = new Map<string, { user: AuthUser; exp: number }>();
const CACHE_MS = 30_000;
export function createSession(userId: string, app: string, device: string, ip: string) {
  const token = randomBytes(32).toString('base64url');
  const id = uid('ses'); const t = now();
  run('INSERT INTO sessions (id, user_id, token_hash, app, device, ip, created_at, last_seen_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?)', id, userId, sha256(token), app, device.slice(0, 120), ip, t, t, t + config.sessionDays * 86_400_000);
  return { token, id };
}
export function authenticateToken(token: string): AuthUser | null {
  if (!token) return null;
  const h = sha256(token); const t = now();
  const c = sessionCache.get(h);
  if (c && c.exp > t) return c.user;
  const s = get<any>('SELECT s.id AS sid, s.expires_at, s.revoked_at, s.last_seen_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', h);
  if (!s || s.revoked_at || s.expires_at < t || s.status !== 'active') { sessionCache.delete(h); return null; }
  const user = { ...toAuthUser(s), sessionId: s.sid };
  sessionCache.set(h, { user, exp: t + CACHE_MS });
  if (t - s.last_seen_at > 60_000) { run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', t, s.sid); run('UPDATE users SET last_seen_at = ? WHERE id = ?', t, s.id); }
  return user;
}
export function dropSessionCache() { sessionCache.clear(); }
/** Realtime registers here so a revoked/changed account loses its live socket immediately. */
export const kick = { user: (_id: string) => { /* set by realtime */ } };
export function revokeSession(id: string, userId?: string) { const r = run(`UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL ${userId ? 'AND user_id = ?' : ''}`, ...(userId ? [now(), id, userId] : [now(), id])); dropSessionCache(); if (changes(r) > 0) { const s = get<any>('SELECT user_id FROM sessions WHERE id = ?', id); if (s) kick.user(s.user_id); } return changes(r) > 0; }
export function revokeAllSessions(userId: string, exceptId?: string) { run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id != ?', now(), userId, exceptId ?? ''); dropSessionCache(); kick.user(userId); }
export const listSessions = (userId: string) => all<any>('SELECT id, app, device, ip, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC', userId, now());

// ---------- brute-force protection ----------
export function checkLocked(key: string) {
  const r = get<any>('SELECT * FROM login_attempts WHERE key = ?', key);
  if (r && r.locked_until > now()) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'محاولات كثيرة، أعد المحاولة بعد قليل', { retryAfterSec: Math.ceil((r.locked_until - now()) / 1000) });
}
export function recordFail(key: string) {
  const t = now(); const { maxFails, windowMs, lockMs } = config.rateLimit;
  tx(() => {
    const r = get<any>('SELECT * FROM login_attempts WHERE key = ?', key);
    if (!r || t - r.first_at > windowMs) { run('INSERT OR REPLACE INTO login_attempts (key, fails, first_at, locked_until) VALUES (?,?,?,0)', key, 1, t); return; }
    const fails = r.fails + 1;
    run('UPDATE login_attempts SET fails = ?, locked_until = ? WHERE key = ?', fails, fails >= maxFails ? t + lockMs : 0, key);
  });
}
export const clearFails = (key: string) => run('DELETE FROM login_attempts WHERE key = ?', key);

// ---------- outbox providers (dev) ----------
/** SMS / e-mail transport: a gateway webhook when configured, or the local test outbox. With neither, the feature reports "not configured" instead of pretending. */
async function deliver(kind: 'sms' | 'email', url: string, to: string, payload: Record<string, string>) {
  if (url) { const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/json', authorization: `Bearer ${config.webhookToken}` }, body: JSON.stringify({ to, ...payload }) }).catch(() => null); if (!r?.ok) throw new HttpError(502, 'MESSAGE_FAILED', 'تعذّر إرسال الرسالة، حاول لاحقاً'); return; }
  if (config.devOutbox) { run('INSERT INTO dev_outbox (kind, to_addr, body, created_at) VALUES (?,?,?,?)', kind, to, [payload.subject, payload.text].filter(Boolean).join('\n'), now()); return; }
  throw new HttpError(501, kind === 'sms' ? 'SMS_NOT_CONFIGURED' : 'EMAIL_NOT_CONFIGURED', kind === 'sms' ? 'خدمة الرسائل القصيرة غير مفعّلة بعد' : 'خدمة البريد غير مفعّلة بعد');
}
export const messenger = {
  sendSms: (phone: string, text: string) => deliver('sms', config.smsWebhook, phone, { text }),
  sendEmail: (email: string, subject: string, text: string) => deliver('email', config.emailWebhook, email, { subject, text }),
  available: () => ({ sms: !!config.smsWebhook || config.devOutbox, email: !!config.emailWebhook || config.devOutbox, test: config.devOutbox, google: config.googleClientId }),
};

// ---------- OTP ----------
export async function requestOtp(phoneRaw: string, ip: string) {
  const phone = normalizePhone(phoneRaw); if (!phone) throw bad('BAD_PHONE', 'رقم الهاتف غير صالح (مثال 09xxxxxxxx أو ‎+9639xxxxxxxx)');
  checkLocked(`otp:${phone}`);
  const recent = get<{ c: number }>('SELECT COUNT(*) AS c FROM otp_codes WHERE phone = ? AND created_at > ?', phone, now() - 10 * 60_000)!.c;
  if (recent >= 5) throw new HttpError(429, 'OTP_RATE', 'طلبت عدة رموز، انتظر قليلاً');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  run('INSERT INTO otp_codes (id, phone, code_hash, expires_at, created_at) VALUES (?,?,?,?,?)', uid('otp'), phone, sha256(`${phone}:${code}`), now() + 5 * 60_000, now());
  await messenger.sendSms(phone, `رمز براق: ${code}`);
  return { phone, expiresInSec: 300 };
}
export function verifyOtp(phoneRaw: string, code: string): string {
  const phone = normalizePhone(phoneRaw); if (!phone) throw bad('BAD_PHONE');
  checkLocked(`otp:${phone}`);
  const r = get<any>('SELECT * FROM otp_codes WHERE phone = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1', phone, now());
  if (!r) throw bad('OTP_EXPIRED', 'انتهت صلاحية الرمز، اطلب رمزاً جديداً');
  if (sha256(`${phone}:${String(code).trim()}`) !== r.code_hash) {
    recordFail(`otp:${phone}`); run('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?', r.id);
    throw bad('OTP_WRONG', 'الرمز غير صحيح');
  }
  run('UPDATE otp_codes SET used_at = ? WHERE id = ?', now(), r.id); clearFails(`otp:${phone}`);
  return phone;
}

// ---------- Google ID token (RS256 verification against Google's published keys) ----------
export interface Jwk { kid: string; n: string; e: string; kty: string }
let jwksCache: { keys: Jwk[]; at: number } | null = null;
export async function fetchGoogleJwks(): Promise<Jwk[]> {
  if (jwksCache && now() - jwksCache.at < 3_600_000) return jwksCache.keys;
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs'); if (!res.ok) throw new HttpError(502, 'GOOGLE_UNREACHABLE');
  jwksCache = { keys: ((await res.json()) as any).keys, at: now() }; return jwksCache.keys;
}
export async function verifyGoogleIdToken(idToken: string, opts: { clientId: string; jwks?: Jwk[]; nowSec?: number }) {
  if (!opts.clientId) throw new HttpError(501, 'GOOGLE_NOT_CONFIGURED', 'تسجيل Google غير مفعّل: يلزم GOOGLE_CLIENT_ID');
  const parts = String(idToken).split('.'); if (parts.length !== 3) throw bad('BAD_TOKEN');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString()); const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  if (header.alg !== 'RS256') throw bad('BAD_TOKEN');
  const key = (opts.jwks ?? (await fetchGoogleJwks())).find((k) => k.kid === header.kid); if (!key) throw bad('BAD_TOKEN', 'مفتاح غير معروف');
  const ok = createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`).verify(createPublicKey({ key: key as any, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  const t = opts.nowSec ?? Math.floor(now() / 1000);
  if (!ok || !['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss) || payload.aud !== opts.clientId || payload.exp < t || !payload.sub) throw new HttpError(401, 'GOOGLE_INVALID', 'تعذّر التحقق من حساب Google');
  return { sub: String(payload.sub), email: payload.email_verified ? String(payload.email || '').toLowerCase() : '', name: String(payload.name || '') };
}

// ---------- TOTP (RFC 6238) for admin two-factor ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotpSecret = () => { let s = ''; for (const b of randomBytes(20)) s += B32[b % 32]; return s; };
const b32decode = (s: string) => { let bits = ''; for (const c of s.replace(/=+$/, '')) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
export function totpCode(secret: string, atMs = now()) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(atMs / 30_000)));
  const h = createHmac('sha1', b32decode(secret)).update(counter).digest(); const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
}
export const verifyTotp = (secret: string, code: string) => [-1, 0, 1].some((w) => totpCode(secret, now() + w * 30_000) === String(code).trim());

// ---------- user helpers ----------
export const findUserByIdentifier = (id: string) => isEmail(id) ? get<any>('SELECT * FROM users WHERE email = ?', id.toLowerCase()) : (() => { const p = normalizePhone(id); return p ? get<any>('SELECT * FROM users WHERE phone = ?', p) : undefined; })();

export function createCustomer(f: { name?: string; email?: string | null; phone?: string | null; passwordHash?: string | null; googleSub?: string | null; guest?: boolean }): string {
  const id = uid('usr');
  run("INSERT INTO users (id, role, email, phone, password_hash, name, is_guest, google_sub, created_at, last_login_at) VALUES (?, 'customer', ?, ?, ?, ?, ?, ?, ?, ?)", id, f.email ?? null, f.phone ?? null, f.passwordHash ?? null, f.name ?? '', f.guest ? 1 : 0, f.googleSub ?? null, now(), now());
  return id;
}
/** Move everything a guest created into a real account (cart is kept client-side, so nothing is lost). */
export function mergeGuest(guestId: string, targetId: string) {
  if (guestId === targetId) return;
  const g = get<any>('SELECT * FROM users WHERE id = ? AND is_guest = 1', guestId); if (!g) return;
  tx(() => {
    run('UPDATE orders SET customer_id = ? WHERE customer_id = ?', targetId, guestId);
    run('UPDATE addresses SET user_id = ? WHERE user_id = ?', targetId, guestId);
    run('INSERT OR IGNORE INTO favorites SELECT ?, partner_id FROM favorites WHERE user_id = ?', targetId, guestId);
    run('DELETE FROM favorites WHERE user_id = ?', guestId);
    run('UPDATE sessions SET revoked_at = ? WHERE user_id = ?', now(), guestId);
    run('UPDATE users SET status = ? WHERE id = ?', 'suspended', guestId);
  });
  dropSessionCache();
}

export function actorOf(u: AuthUser | null, ip = ''): Actor { return u ? { id: u.id, name: u.name || u.email || u.phone || u.id, role: u.role + (u.isSuper ? ':super' : ''), ip } : { id: null, name: 'anonymous', role: 'none', ip }; }
export { cleanPerms, forbidden, conflict };
