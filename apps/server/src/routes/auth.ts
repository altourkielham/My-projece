import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { needAuth } from '../app.ts';
import { audit } from '../audit.ts';
import { APP_ROLE, actorOf, authenticateToken, checkLocked, checkPasswordStrength, clearFails, createCustomer, createSession, findUserByIdentifier, hashPassword, listSessions, mergeGuest, messenger, newTotpSecret, publicUser, recordFail, requestOtp, revokeAllSessions, revokeSession, toAuthUser, verifyGoogleIdToken, verifyOtp, verifyPassword, verifyTotp, dropSessionCache } from '../auth.ts';
import { config } from '../config.ts';
import { get, run, tx } from '../db.ts';
import { bad, conflict, HttpError, isEmail, normalizePhone, now, sha256, uid } from '../util.ts';
import { randomBytes } from 'node:crypto';
import { emit } from '../realtime.ts';

const device = (req: FastifyRequest) => String(req.headers['user-agent'] || '').slice(0, 120);
const appOf = (req: FastifyRequest, body?: any) => String(body?.app || req.headers['x-app'] || 'customer');

function finishLogin(req: FastifyRequest, row: any, app: string, guestToken?: string) {
  const u = toAuthUser(row);
  if (u.status !== 'active') throw new HttpError(403, u.status === 'pending' ? 'ACCOUNT_PENDING' : 'ACCOUNT_SUSPENDED', u.status === 'pending' ? 'حسابك بانتظار موافقة الإدارة' : 'هذا الحساب موقوف');
  if (APP_ROLE[app] && APP_ROLE[app] !== u.role) throw new HttpError(403, 'WRONG_APP', 'هذا الحساب غير مخصص لهذا التطبيق');
  if (guestToken && u.role === 'customer') { const g = authenticateToken(guestToken); if (g?.isGuest) mergeGuest(g.id, u.id); }
  const s = createSession(u.id, app, device(req), req.ip);
  run('UPDATE users SET last_login_at = ?, last_seen_at = ? WHERE id = ?', now(), now(), u.id);
  audit(actorOf(u, req.ip), { action: 'auth.login', entity: 'user', entityId: u.id, detail: app });
  emit({ type: 'auth.login', userId: u.id, partnerId: u.partnerId, payload: { role: u.role, name: u.name, app } });
  return { ok: true, token: s.token, user: publicUser(u) };
}

export function registerAuth(app: FastifyInstance) {
  // --- customer registration with e-mail + password ---
  app.post('/api/auth/register', async (req) => {
    const b = z.object({ email: z.string(), password: z.string(), name: z.string().min(1).max(80), phone: z.string().optional(), guestToken: z.string().optional() }).parse(req.body);
    const email = b.email.trim().toLowerCase(); if (!isEmail(email)) throw bad('BAD_EMAIL', 'بريد إلكتروني غير صالح');
    checkPasswordStrength(b.password);
    const phone = b.phone ? normalizePhone(b.phone) : null; if (b.phone && !phone) throw bad('BAD_PHONE', 'رقم الهاتف غير صالح');
    if (get('SELECT 1 FROM users WHERE email = ?', email)) throw conflict('EMAIL_EXISTS', 'البريد مسجل مسبقاً');
    if (phone && get('SELECT 1 FROM users WHERE phone = ?', phone)) throw conflict('PHONE_EXISTS', 'الرقم مسجل مسبقاً');
    const id = createCustomer({ name: b.name.trim(), email, phone, passwordHash: await hashPassword(b.password) });
    return finishLogin(req, get('SELECT * FROM users WHERE id = ?', id), 'customer', b.guestToken);
  });

  // --- e-mail/phone + password for every role/app ---
  app.post('/api/auth/login', async (req) => {
    const b = z.object({ identifier: z.string().min(3), password: z.string().min(1), app: z.string().optional(), totp: z.string().optional(), guestToken: z.string().optional() }).parse(req.body);
    const appName = appOf(req, b); const key = `pw:${b.identifier.toLowerCase()}|${req.ip}`;
    checkLocked(key);
    const row = findUserByIdentifier(b.identifier.trim());
    const ok = await verifyPassword(b.password, row?.password_hash ?? null);
    if (!row || !ok) { recordFail(key); audit(actorOf(null, req.ip), { action: 'auth.login_failed', entity: 'user', entityId: row?.id ?? '', result: 'denied', detail: appName }); throw new HttpError(401, 'BAD_CREDENTIALS', 'بيانات الدخول غير صحيحة'); }
    if (row.status !== 'active') throw new HttpError(403, row.status === 'pending' ? 'ACCOUNT_PENDING' : 'ACCOUNT_SUSPENDED', row.status === 'pending' ? 'حسابك بانتظار موافقة الإدارة' : 'هذا الحساب موقوف');
    if (row.totp_enabled) {
      if (!b.totp) throw new HttpError(401, 'TOTP_REQUIRED', 'أدخل رمز المصادقة الثنائية');
      if (!verifyTotp(row.totp_secret, b.totp)) { recordFail(key); audit(actorOf(toAuthUser(row), req.ip), { action: 'auth.totp_failed', result: 'denied' }); throw new HttpError(401, 'TOTP_WRONG', 'رمز المصادقة غير صحيح'); }
    }
    clearFails(key);
    return finishLogin(req, row, appName, b.guestToken);
  });

  // --- phone + OTP ---
  app.post('/api/auth/otp/request', async (req) => { const b = z.object({ phone: z.string() }).parse(req.body); const r = await requestOtp(b.phone, req.ip); return { ok: true, ...r, delivery: config.devOutbox ? 'dev-outbox' : 'sms' }; });
  app.post('/api/auth/otp/verify', async (req) => {
    const b = z.object({ phone: z.string(), code: z.string(), name: z.string().max(80).optional(), app: z.string().optional(), guestToken: z.string().optional() }).parse(req.body);
    const phone = verifyOtp(b.phone, b.code); const appName = appOf(req, b);
    let row = get<any>('SELECT * FROM users WHERE phone = ?', phone);
    if (!row) { if (appName !== 'customer') throw new HttpError(403, 'WRONG_APP'); row = get('SELECT * FROM users WHERE id = ?', createCustomer({ phone, name: b.name?.trim() || '' })); }
    return finishLogin(req, row, appName, b.guestToken);
  });

  // --- Google ---
  app.post('/api/auth/google', async (req) => {
    const b = z.object({ idToken: z.string().min(20), guestToken: z.string().optional() }).parse(req.body);
    const g = await verifyGoogleIdToken(b.idToken, { clientId: config.googleClientId });
    let row = get<any>('SELECT * FROM users WHERE google_sub = ?', g.sub) ?? (g.email ? get<any>('SELECT * FROM users WHERE email = ?', g.email) : undefined);
    if (row && !row.google_sub) run('UPDATE users SET google_sub = ? WHERE id = ?', g.sub, row.id);
    if (!row) row = get('SELECT * FROM users WHERE id = ?', createCustomer({ name: g.name, email: g.email || null, googleSub: g.sub }));
    return finishLogin(req, row, 'customer', b.guestToken);
  });

  // --- guest ---
  app.post('/api/auth/guest', async (req) => {
    const id = createCustomer({ guest: true, name: 'ضيف' });
    return finishLogin(req, get('SELECT * FROM users WHERE id = ?', id), 'customer');
  });
  /** Turns the current guest into a real account (same user id, so orders/addresses stay). */
  app.post('/api/auth/upgrade', { preHandler: needAuth('customer') }, async (req) => {
    const u = req.user!; if (!u.isGuest) throw bad('NOT_GUEST');
    const b = z.object({ email: z.string(), password: z.string(), name: z.string().min(1).max(80), phone: z.string().optional() }).parse(req.body);
    const email = b.email.trim().toLowerCase(); if (!isEmail(email)) throw bad('BAD_EMAIL'); checkPasswordStrength(b.password);
    const phone = b.phone ? normalizePhone(b.phone) : null; if (b.phone && !phone) throw bad('BAD_PHONE');
    if (get('SELECT 1 FROM users WHERE email = ?', email)) throw conflict('EMAIL_EXISTS');
    if (phone && get('SELECT 1 FROM users WHERE phone = ?', phone)) throw conflict('PHONE_EXISTS');
    run('UPDATE users SET email = ?, phone = COALESCE(?, phone), name = ?, password_hash = ?, is_guest = 0 WHERE id = ?', email, phone, b.name.trim(), await hashPassword(b.password), u.id);
    dropSessionCache();
    return { ok: true, user: publicUser(toAuthUser(get('SELECT * FROM users WHERE id = ?', u.id))) };
  });

  // --- password reset ---
  app.post('/api/auth/forgot', async (req) => {
    const b = z.object({ email: z.string() }).parse(req.body); const email = b.email.trim().toLowerCase();
    checkLockedSoft(`forgot:${email}`);
    const row = isEmail(email) ? get<any>('SELECT * FROM users WHERE email = ?', email) : undefined;
    if (row) {
      const token = randomBytes(24).toString('base64url');
      run('INSERT INTO password_resets (id, user_id, token_hash, expires_at) VALUES (?,?,?,?)', uid('pr'), row.id, sha256(token), now() + 30 * 60_000);
      await messenger.sendEmail(email, 'استعادة كلمة المرور — براق', `رمز الاستعادة: ${token}`);
      audit(actorOf(toAuthUser(row), req.ip), { action: 'auth.password_reset_requested', entity: 'user', entityId: row.id });
    }
    return { ok: true, message: 'إن كان البريد مسجلاً فقد أُرسلت إليه تعليمات الاستعادة' }; // same answer either way (no account enumeration)
  });
  app.post('/api/auth/reset', async (req) => {
    const b = z.object({ token: z.string().min(10), password: z.string() }).parse(req.body); checkPasswordStrength(b.password);
    const r = get<any>('SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?', sha256(b.token), now()); if (!r) throw bad('RESET_INVALID', 'رمز الاستعادة غير صالح أو منتهٍ');
    const hash = await hashPassword(b.password);
    tx(() => { run('UPDATE users SET password_hash = ? WHERE id = ?', hash, r.user_id); run('UPDATE password_resets SET used_at = ? WHERE id = ?', now(), r.id); });
    revokeAllSessions(r.user_id);
    audit({ id: r.user_id, name: '', role: 'user', ip: req.ip }, { action: 'auth.password_reset', entity: 'user', entityId: r.user_id });
    return { ok: true };
  });

  // --- session & profile ---
  app.get('/api/auth/me', { preHandler: needAuth() }, async (req) => ({ ok: true, user: publicUser(req.user!) }));
  app.post('/api/auth/logout', { preHandler: needAuth() }, async (req) => { revokeSession(req.user!.sessionId!); audit(actorOf(req.user, req.ip), { action: 'auth.logout', entity: 'user', entityId: req.user!.id }); return { ok: true }; });
  app.post('/api/auth/logout-all', { preHandler: needAuth() }, async (req) => { revokeAllSessions(req.user!.id); audit(actorOf(req.user, req.ip), { action: 'auth.logout_all', entity: 'user', entityId: req.user!.id }); return { ok: true }; });
  app.get('/api/auth/sessions', { preHandler: needAuth() }, async (req) => ({ ok: true, sessions: listSessions(req.user!.id).map((s) => ({ id: s.id, app: s.app, device: s.device, ip: s.ip, createdAt: s.created_at, lastSeenAt: s.last_seen_at, current: s.id === req.user!.sessionId })) }));
  app.delete('/api/auth/sessions/:id', { preHandler: needAuth() }, async (req) => { revokeSession((req.params as any).id, req.user!.id); return { ok: true }; });
  app.patch('/api/auth/profile', { preHandler: needAuth() }, async (req) => {
    const u = req.user!; const b = z.object({ name: z.string().min(1).max(80).optional(), phone: z.string().optional(), email: z.string().optional() }).parse(req.body);
    const phone = b.phone !== undefined ? (b.phone === '' ? null : normalizePhone(b.phone)) : undefined; if (b.phone && !phone) throw bad('BAD_PHONE');
    const email = b.email ? b.email.trim().toLowerCase() : undefined; if (email && !isEmail(email)) throw bad('BAD_EMAIL');
    if (phone && get('SELECT 1 FROM users WHERE phone = ? AND id != ?', phone, u.id)) throw conflict('PHONE_EXISTS', 'الرقم مستخدم في حساب آخر');
    if (email && get('SELECT 1 FROM users WHERE email = ? AND id != ?', email, u.id)) throw conflict('EMAIL_EXISTS', 'البريد مستخدم في حساب آخر');
    run('UPDATE users SET name = COALESCE(?, name), phone = CASE WHEN ? THEN ? ELSE phone END, email = COALESCE(?, email) WHERE id = ?', b.name?.trim() ?? null, phone !== undefined ? 1 : 0, phone ?? null, email ?? null, u.id);
    dropSessionCache();
    return { ok: true, user: publicUser(toAuthUser(get('SELECT * FROM users WHERE id = ?', u.id))) };
  });
  app.post('/api/auth/change-password', { preHandler: needAuth() }, async (req) => {
    const b = z.object({ current: z.string(), password: z.string() }).parse(req.body); checkPasswordStrength(b.password);
    const row = get<any>('SELECT * FROM users WHERE id = ?', req.user!.id);
    if (!(await verifyPassword(b.current, row.password_hash))) throw new HttpError(401, 'BAD_CREDENTIALS', 'كلمة المرور الحالية غير صحيحة');
    run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(b.password), row.id);
    revokeAllSessions(row.id, req.user!.sessionId);
    audit(actorOf(req.user, req.ip), { action: 'auth.password_changed', entity: 'user', entityId: row.id });
    return { ok: true };
  });

  // --- two-factor (admins) ---
  app.post('/api/auth/2fa/setup', { preHandler: needAuth('admin') }, async (req) => {
    if (get<any>('SELECT totp_enabled FROM users WHERE id = ?', req.user!.id)?.totp_enabled) throw bad('TOTP_ENABLED', 'المصادقة الثنائية مفعّلة. أوقفها بكلمة المرور أولاً'); // a stolen session must not switch it off
    const secret = newTotpSecret(); run('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?', secret, req.user!.id);
    return { ok: true, secret, otpauth: `otpauth://totp/Buraq:${encodeURIComponent(req.user!.email || req.user!.id)}?secret=${secret}&issuer=Buraq` };
  });
  app.post('/api/auth/2fa/enable', { preHandler: needAuth('admin') }, async (req) => {
    const b = z.object({ code: z.string() }).parse(req.body); const row = get<any>('SELECT * FROM users WHERE id = ?', req.user!.id);
    if (!row.totp_secret || !verifyTotp(row.totp_secret, b.code)) throw bad('TOTP_WRONG', 'الرمز غير صحيح');
    run('UPDATE users SET totp_enabled = 1 WHERE id = ?', row.id); dropSessionCache();
    audit(actorOf(req.user, req.ip), { action: 'auth.2fa_enabled', entity: 'user', entityId: row.id });
    return { ok: true };
  });
  app.post('/api/auth/2fa/disable', { preHandler: needAuth('admin') }, async (req) => {
    const b = z.object({ password: z.string() }).parse(req.body); const row = get<any>('SELECT * FROM users WHERE id = ?', req.user!.id);
    if (!(await verifyPassword(b.password, row.password_hash))) throw new HttpError(401, 'BAD_CREDENTIALS');
    run('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?', row.id); dropSessionCache();
    audit(actorOf(req.user, req.ip), { action: 'auth.2fa_disabled', entity: 'user', entityId: row.id });
    return { ok: true };
  });

  // --- dev outbox (OTP / reset mails) — only when explicitly enabled for local testing ---
  if (config.devOutbox && config.env !== 'production') {
    app.get('/api/dev/outbox', async (req) => {
      const q = z.object({ to: z.string().optional() }).parse(req.query);
      const { all } = await import('../db.ts');
      return { ok: true, items: q.to ? all('SELECT * FROM dev_outbox WHERE to_addr = ? ORDER BY id DESC LIMIT 20', q.to) : all('SELECT * FROM dev_outbox ORDER BY id DESC LIMIT 20') };
    });
  }
}
function checkLockedSoft(key: string) { checkLocked(key); recordFail(key); } // max 5 requests / window per e-mail
