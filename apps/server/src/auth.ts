import { createHmac, createPublicKey, createVerify, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.ts';
import { all, changes, get, run, tx } from './db.ts';
import { audit, type Actor } from './audit.ts';
import { cleanPerms } from './perms.ts';
import { HttpError, bad, cleanCode, conflict, forbidden, isEmail, json, normalizePhone, now, sha256, uid } from './util.ts';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; p?: number }) => Promise<Buffer>;

export interface AuthUser { id: string; role: 'customer' | 'owner' | 'driver' | 'admin'; name: string; email: string | null; phone: string | null; status: string; isSuper: boolean; isGuest: boolean; permissions: Record<string, boolean>; partnerId: string | null; totpEnabled: boolean; phoneVerified: boolean; hasPassword: boolean; sessionId?: string }

export const APP_ROLE: Record<string, AuthUser['role']> = { customer: 'customer', partner: 'owner', driver: 'driver', admin: 'admin' };

export const toAuthUser = (r: any): AuthUser => ({ id: r.id, role: r.role, name: r.name, email: r.email, phone: r.phone, status: r.status, isSuper: !!r.is_super, isGuest: !!r.is_guest, permissions: r.is_super ? Object.fromEntries(['stores', 'products', 'drivers', 'customers', 'orders', 'layouts', 'offers', 'stats', 'add_admins', 'delete_data', 'settings', 'audit'].map((k) => [k, true])) : json(r.permissions, {}), partnerId: r.partner_id, totpEnabled: !!r.totp_enabled, phoneVerified: !!r.phone_verified, hasPassword: !!r.password_hash });
export const publicUser = (u: AuthUser, extra: Record<string, unknown> = {}) => ({ id: u.id, role: u.role, name: u.name, email: u.email, phone: u.phone, status: u.status, isSuper: u.isSuper, isGuest: u.isGuest, permissions: u.permissions, partnerId: u.partnerId, totpEnabled: u.totpEnabled, phoneVerified: u.phoneVerified, hasPassword: u.hasPassword, ...extra });

// ---------- passwords ----------
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 64, { N: config.scryptN, p: config.scryptP });
  return `s2$${config.scryptN}$${config.scryptP}$${salt.toString('base64')}$${h.toString('base64')}`;
}
export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  if (!stored) { await scrypt(pw, Buffer.alloc(16), 64, { N: config.scryptN, p: config.scryptP }); return false; } // constant-ish time
  const f = stored.split('$'); if (f[0] === 's1') f.splice(2, 0, '1'); else if (f[0] !== 's2') return false;
  const [, n, p, salt, hash] = f;
  const h = await scrypt(pw, Buffer.from(salt, 'base64'), 64, { N: Number(n), p: Number(p) });
  const want = Buffer.from(hash, 'base64');
  return want.length === h.length && timingSafeEqual(want, h);
}
/** Stored with an older, faster setting: replaced after the next correct sign-in, when the password is known. */
export const isOldHash = (stored: string) => !stored.startsWith(`s2$${config.scryptN}$${config.scryptP}$`);
const COMMON = new Set('password password1 password12 password123 passw0rd qwertyui qwerty12 qwerty123 qwerty1234 qwertyuiop asdfghjk asdfghjkl zxcvbnm1 1q2w3e4r 1q2w3e4r5t abcd1234 abcd12345 1234abcd abc12345 abc123456 aa123456 aa12345678 a1234567 a12345678 iloveyou admin123 admin1234 admin2024 admin2025 admin2026 welcome1 letmein1 syria123 syria2024 syria2025 syria2026 damascus damascus1 buraq123 buraq1234 buraq2025 buraq2026 maestro1 maestro123'.split(' '));
/** Length, the passwords everyone tries first, and the account's own details; people who run the platform also need letters and digits together. */
export function checkPasswordStrength(pw: string, o: { staff?: boolean; not?: (string | null | undefined)[] } = {}) {
  if (typeof pw !== 'string' || pw.length < 8) throw bad('WEAK_PASSWORD', 'كلمة المرور يجب ألا تقل عن 8 أحرف'); if (pw.length > 200) throw bad('WEAK_PASSWORD', 'كلمة المرور طويلة جداً');
  const p = pw.toLowerCase(); const digits = pw.replace(/\D/g, ''); const row = '01234567890123456789 98765432109876543210'; const own = (o.not ?? []).filter(Boolean).map((x) => x!.toLowerCase());
  if (COMMON.has(p) || new Set(p).size < 3 || (/^\d+$/.test(p) && row.includes(p)) || own.some((x) => p === x || p === x.split('@')[0] || (x.startsWith('+') && digits.length === pw.length && x.endsWith(digits.replace(/^0+/, ''))))) throw bad('WEAK_PASSWORD', 'كلمة المرور سهلة التخمين، اختر غيرها');
  if (o.staff && !(/\p{L}/u.test(pw) && /\d/.test(pw))) throw bad('WEAK_PASSWORD', 'كلمة المرور لهذا الحساب يجب أن تحتوي على حروف وأرقام');
}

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
  const s = get<any>('SELECT s.id AS sid, s.expires_at, s.revoked_at, s.last_seen_at AS used_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', h);
  if (!s || s.revoked_at || s.expires_at < t || s.status !== 'active' || (s.role === 'admin' && t - s.used_at > config.adminIdleDays * 86_400_000)) { sessionCache.delete(h); return null; }
  const user = { ...toAuthUser(s), sessionId: s.sid };
  sessionCache.set(h, { user, exp: t + CACHE_MS });
  if (t - s.used_at > 60_000) { run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', t, s.sid); run('UPDATE users SET last_seen_at = ? WHERE id = ?', t, s.id); }
  return user;
}
export function dropSessionCache() { sessionCache.clear(); }
/** Realtime registers here so a revoked/changed account loses its live socket immediately. */
export const kick = { user: (_id: string) => { /* set by realtime */ } };
export function revokeSession(id: string, userId?: string) { const r = run(`UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL ${userId ? 'AND user_id = ?' : ''}`, ...(userId ? [now(), id, userId] : [now(), id])); dropSessionCache(); if (changes(r) > 0) { const s = get<any>('SELECT user_id FROM sessions WHERE id = ?', id); if (s) kick.user(s.user_id); } return changes(r) > 0; }
/** Also voids outstanding password-reset codes, so none outlives a password change. */
export function revokeAllSessions(userId: string, exceptId?: string) { voidResets(userId); run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id != ?', now(), userId, exceptId ?? ''); dropSessionCache(); kick.user(userId); }
export const voidResets = (userId: string) => run('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', now(), userId);
export const listSessions = (userId: string) => all<any>('SELECT id, app, device, ip, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC', userId, now());

// ---------- brute-force protection ----------
export function checkLocked(key: string) {
  const r = get<any>('SELECT * FROM login_attempts WHERE key = ?', key);
  if (r && r.locked_until > now()) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'محاولات كثيرة، أعد المحاولة بعد قليل', { retryAfterSec: Math.ceil((r.locked_until - now()) / 1000) });
}
/** true when this very failure closed the door. */
export function recordFail(key: string, max?: number): boolean {
  const t = now(); const { windowMs, lockMs } = config.rateLimit; const maxFails = max ?? config.rateLimit.maxFails;
  return tx(() => {
    const r = get<any>('SELECT * FROM login_attempts WHERE key = ?', key);
    if (!r || t - r.first_at > windowMs) { run('INSERT OR REPLACE INTO login_attempts (key, fails, first_at, locked_until) VALUES (?,?,?,0)', key, 1, t); return false; }
    const fails = r.fails + 1;
    run('UPDATE login_attempts SET fails = ?, locked_until = ? WHERE key = ?', fails, fails >= maxFails ? t + lockMs : 0, key); return fails === maxFails;
  });
}
export const clearFails = (key: string) => run('DELETE FROM login_attempts WHERE key = ?', key);
/** One key per account however the identifier was typed (spaces, dashes, +963…), plus a wider ceiling across all addresses. */
export const passwordLock = (row: any, identifier: string, ip: string) => {
  const who = row?.id ?? normalizePhone(identifier) ?? identifier.trim().toLowerCase().slice(0, 120); const near = `pw:${who}|${ip}`; const far = `pw:${who}`;
  return { check: () => { checkLocked(near); checkLocked(far); }, fail: () => { const a = recordFail(near), b = recordFail(far, config.rateLimit.maxFails * 10); return a || b; }, clear: () => { clearFails(near); clearFails(far); } };
};
/** Before changing what an account is signed in with: the password again, or (accounts without one) a sign-in from the last 15 minutes. A borrowed open session is not enough. */
export async function confirmIdentity(u: AuthUser, password: string | undefined) {
  const row = get<any>('SELECT password_hash, is_guest FROM users WHERE id = ?', u.id); if (row.is_guest) return;
  if (!row.password_hash) { if (now() - (get<any>('SELECT created_at FROM sessions WHERE id = ?', u.sessionId)?.created_at ?? 0) > 15 * 60_000) throw bad('REAUTH_REQUIRED', 'للأمان: سجّل الخروج ثم ادخل من جديد، وأعد المحاولة خلال ربع ساعة'); return; }
  if (!password) throw bad('PASSWORD_REQUIRED', 'أدخل كلمة المرور الحالية لتأكيد التغيير');
  const key = `confirm:${u.sessionId}`; checkLocked(key);
  if (!(await verifyPassword(password, row.password_hash))) { recordFail(key); throw new HttpError(401, 'BAD_CREDENTIALS', 'كلمة المرور الحالية غير صحيحة'); }
  clearFails(key);
}

// ---------- outbox providers (dev) ----------
/** SMS / e-mail transport: a gateway webhook when configured, or the local test outbox. With neither, the feature reports "not configured" instead of pretending. */
async function deliver(kind: 'sms' | 'email', url: string, to: string, payload: Record<string, string>) {
  if (url) { const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/json', authorization: `Bearer ${config.webhookToken}` }, body: JSON.stringify({ to, ...payload }) }).catch(() => null); if (!r?.ok) throw new HttpError(502, 'MESSAGE_FAILED', 'تعذّر إرسال الرسالة، حاول لاحقاً'); return; }
  if (config.devOutbox) { run('INSERT INTO dev_outbox (kind, to_addr, body, created_at) VALUES (?,?,?,?)', kind, to, [payload.subject, payload.text].filter(Boolean).join('\n'), now()); return; }
  throw new HttpError(501, kind === 'sms' ? 'SMS_NOT_CONFIGURED' : 'EMAIL_NOT_CONFIGURED', kind === 'sms' ? 'خدمة الرسائل القصيرة غير مفعّلة بعد' : 'خدمة البريد غير مفعّلة بعد');
}
const FAILED = 'تعذّر إرسال الرسالة، حاول لاحقاً';
const smsgateAuth = () => ({ authorization: `Basic ${Buffer.from(`${config.smsgateUser}:${config.smsgatePass}`).toString('base64')}` });
/** Hands the message to the SMSGate phone and returns its id. A code is worthless after five minutes, so it expires instead of arriving late. */
export async function smsgate(phone: string, text: string): Promise<string> {
  const r = await fetch(config.smsgateUrl, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/json', ...smsgateAuth() }, body: JSON.stringify({ textMessage: { text }, phoneNumbers: [phone], ttl: 300, priority: 100 }) }).catch(() => null);
  if (!r?.ok) { console.error('[smsgate]', r ? `HTTP ${r.status}` : 'unreachable'); throw Object.assign(new HttpError(502, 'MESSAGE_FAILED', FAILED), { providerStatus: r?.status ?? 0 }); }
  return String(((await r.json().catch(() => ({}))) as any).id ?? '');
}
/** Pending | Processed | Sent | Delivered | Failed, as the phone reports it. */
export const smsgateState = async (id: string): Promise<{ state: string; error?: string }> => { const j: any = await fetch(`${config.smsgateUrl}/${encodeURIComponent(id)}`, { headers: smsgateAuth(), signal: AbortSignal.timeout(10_000) }).then((r) => r.json()).catch(() => ({})); return { state: j.state ?? '', error: j.recipients?.[0]?.error ?? undefined }; };
/** Providers with a plain web address: {to} = 9639…, {local} = 09…, {text} = the message. Anything else goes through the JSON webhook. */
async function sendSms(phone: string, text: string) {
  if (config.smsgateUser) return void (await smsgate(phone, text));
  if (!/\{(to|local)\}/.test(config.smsWebhook)) return deliver('sms', config.smsWebhook, phone, { text });
  const v: Record<string, string> = { to: phone.replace('+', ''), local: phone.replace(/^\+963/, '0'), text }; const url = config.smsWebhook.replace(/\{(to|local|text)\}/g, (_, k) => encodeURIComponent(v[k]));
  const r = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null); if (!r?.ok) throw new HttpError(502, 'MESSAGE_FAILED', FAILED);
}
/** true when Telegram accepted the code for this number. */
async function sendTelegram(phone: string, code: string) {
  const r: any = await fetch(`${config.telegramUrl}/sendVerificationMessage`, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/json', authorization: `Bearer ${config.telegramToken}` }, body: JSON.stringify({ phone_number: phone, code, ttl: 300 }) }).then((x) => x.json()).catch(() => null);
  if (!r?.ok) console.error('[telegram gateway]', r?.error ?? 'unreachable'); return r?.ok === true;
}
const hasSms = () => !!(config.smsgateUser || config.smsWebhook);
export type Channel = 'telegram' | 'sms' | 'dev-outbox';
export const messenger = {
  /** Telegram first when it is set up; a number without Telegram gets an SMS if there is an SMS gateway. */
  async sendCode(phone: string, code: string): Promise<Channel> {
    if (config.telegramToken) { if (await sendTelegram(phone, code)) return 'telegram'; if (!hasSms()) throw new HttpError(502, 'MESSAGE_FAILED', 'تعذّر إرسال الرمز إلى تيليغرام. تأكد أن رقمك مسجّل فيه، أو ادخل بالبريد وكلمة المرور'); }
    await sendSms(phone, `رمز براق: ${code}`); return hasSms() ? 'sms' : 'dev-outbox';
  },
  sendEmail: (email: string, subject: string, text: string) => deliver('email', config.emailWebhook, email, { subject, text }),
  available: () => ({ sms: !!config.telegramToken || hasSms() || config.devOutbox, email: !!config.emailWebhook || config.devOutbox, test: config.devOutbox, google: config.googleClientId }),
};

// ---------- OTP ----------
export async function requestOtp(phoneRaw: string, ip: string) {
  const phone = normalizePhone(phoneRaw); if (!phone) throw bad('BAD_PHONE', 'رقم الهاتف غير صالح (مثال 09xxxxxxxx أو ‎+9639xxxxxxxx)');
  // limits: per caller (so a stranger cannot use up the owner's requests) and per number (so nobody can flood a phone with messages)
  const count = (where: string, ms: number, ...p: string[]) => get<{ c: number }>(`SELECT COUNT(*) AS c FROM otp_codes WHERE ${where} AND created_at > ?`, ...p, now() - ms)!.c; const TEN = 10 * 60_000, DAY = 86_400_000;
  if (count('phone = ? AND ip = ?', TEN, phone, ip) >= 5 || count('phone = ? AND ip = ?', DAY, phone, ip) >= 10 || count('phone = ?', TEN, phone) >= 8 || count('phone = ?', DAY, phone) >= 25) throw new HttpError(429, 'OTP_RATE', 'طلبت عدة رموز، انتظر قليلاً');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  run('INSERT INTO otp_codes (id, phone, code_hash, expires_at, created_at, ip) VALUES (?,?,?,?,?,?)', uid('otp'), phone, sha256(`${phone}:${code}`), now() + 5 * 60_000, now(), ip);
  return { phone, expiresInSec: 300, delivery: await messenger.sendCode(phone, code) };
}
/** Any code still valid is accepted, and wrong guesses lock out only the address that made them: a stranger can neither read nor block the owner's code. */
export function verifyOtp(phoneRaw: string, code: string, ip: string): string {
  const phone = normalizePhone(phoneRaw); if (!phone) throw bad('BAD_PHONE');
  const key = `otp:${phone}|${ip}`; checkLocked(key);
  const live = all<any>('SELECT * FROM otp_codes WHERE phone = ? AND used_at IS NULL AND expires_at > ? AND attempts < 15 ORDER BY created_at DESC', phone, now());
  if (!live.length) throw bad('OTP_EXPIRED', 'انتهت صلاحية الرمز، اطلب رمزاً جديداً');
  const h = sha256(`${phone}:${cleanCode(code)}`);
  if (!live.some((r) => r.code_hash === h)) {
    recordFail(key); run('UPDATE otp_codes SET attempts = attempts + 1 WHERE phone = ? AND used_at IS NULL', phone);
    throw bad('OTP_WRONG', 'الرمز غير صحيح');
  }
  run('UPDATE otp_codes SET used_at = ? WHERE phone = ? AND used_at IS NULL', now(), phone); clearFails(key);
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
  const part = (i: number) => { const v = json<any>(Buffer.from(parts[i], 'base64url').toString(), null); if (!v || typeof v !== 'object') throw bad('BAD_TOKEN'); return v; }; const header = part(0); const payload = part(1);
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
export const verifyTotp = (secret: string, code: string) => [-1, 0, 1].some((w) => totpCode(secret, now() + w * 30_000) === cleanCode(code));
/** For signing in: each code works once, so one seen over a shoulder is useless. */
export function useTotp(userId: string, secret: string, code: string) {
  const step = Math.floor(now() / 30_000); const w = [-1, 0, 1].find((x) => totpCode(secret, now() + x * 30_000) === cleanCode(code)); if (w === undefined) return false;
  return changes(run('UPDATE users SET totp_step = ? WHERE id = ? AND totp_step < ?', step + w, userId, step + w)) > 0;
}

// ---------- user helpers ----------
/** The account of this app when there is one; otherwise the same person's account elsewhere, so the answer can be "wrong app" rather than "wrong password". */
export const findUserByIdentifier = (id: string, role: string) => { const mail = isEmail(id); const v = mail ? id.toLowerCase() : normalizePhone(id); return v ? get<any>(`SELECT * FROM users WHERE ${mail ? 'email' : 'phone'} = ? ORDER BY role = ? DESC LIMIT 1`, v, role) : undefined; };

export function createCustomer(f: { name?: string; email?: string | null; phone?: string | null; passwordHash?: string | null; googleSub?: string | null; guest?: boolean; phoneVerified?: boolean; emailVerified?: boolean }): string {
  const id = uid('usr');
  run("INSERT INTO users (id, role, email, phone, password_hash, name, is_guest, google_sub, phone_verified, email_verified, created_at, last_login_at) VALUES (?, 'customer', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, f.email ?? null, f.phone ?? null, f.passwordHash ?? null, f.name ?? '', f.guest ? 1 : 0, f.googleSub ?? null, f.phoneVerified ? 1 : 0, f.emailVerified ? 1 : 0, now(), now());
  return id;
}
/** Move everything a guest created into a real account (cart is kept client-side, so nothing is lost). */
export function mergeGuest(guestId: string, targetId: string) {
  if (guestId === targetId) return;
  const g = get<any>('SELECT * FROM users WHERE id = ? AND is_guest = 1', guestId); if (!g) return;
  tx(() => {
    run('UPDATE orders SET idempotency_key = NULL WHERE customer_id = ? AND idempotency_key IN (SELECT idempotency_key FROM orders WHERE customer_id = ?)', guestId, targetId);
    run('UPDATE orders SET customer_id = ? WHERE customer_id = ?', targetId, guestId);
    run('UPDATE complaints SET customer_id = ? WHERE customer_id = ?', targetId, guestId);
    run('UPDATE messages SET thread = ? WHERE thread = ?', `cust:${targetId}`, `cust:${guestId}`);
    run('UPDATE notifications SET user_id = ? WHERE user_id = ?', targetId, guestId);
    run('UPDATE addresses SET user_id = ? WHERE user_id = ?', targetId, guestId);
    run('INSERT OR IGNORE INTO favorites SELECT ?, partner_id FROM favorites WHERE user_id = ?', targetId, guestId);
    run('DELETE FROM favorites WHERE user_id = ?', guestId);
    run('UPDATE sessions SET revoked_at = ? WHERE user_id = ?', now(), guestId);
    run('UPDATE users SET status = ?, phone = NULL, phone_verified = 0 WHERE id = ?', 'suspended', guestId); // the number is free again…
    if (g.phone) run('UPDATE users SET phone = ? WHERE id = ? AND phone IS NULL', g.phone, targetId); // …and moves along when the account has none
  });
  dropSessionCache();
}

export function actorOf(u: AuthUser | null, ip = ''): Actor { return u ? { id: u.id, name: u.name || u.email || u.phone || u.id, role: u.role + (u.isSuper ? ':super' : ''), ip } : { id: null, name: 'anonymous', role: 'none', ip }; }
export { cleanPerms, forbidden, conflict };
