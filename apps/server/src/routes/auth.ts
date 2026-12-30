import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { forgetReceipts } from '../lib/payments.ts';
import { needAuth } from '../app.ts';
import { audit } from '../audit.ts';
import { APP_ROLE, actorOf, authenticateToken, checkLocked, checkPasswordStrength, clearFails, confirmIdentity, createCustomer, createSession, findUserByIdentifier, hashPassword, isOldHash, listSessions, mergeGuest, messenger, newTotpSecret, passwordLock, publicUser, recordFail, requestOtp, revokeAllSessions, revokeSession, toAuthUser, verifyGoogleIdToken, verifyOtp, useTotp, verifyPassword, verifyTotp, dropSessionCache, voidResets } from '../auth.ts';
import { config } from '../config.ts';
import { changes, get, run, tx } from '../db.ts';
import { atDesk, local, notHere, takeTicket } from '../desk.ts';
import { createOwner, ensureOwner } from '../owner.ts';
import { bad, cleanTyped, conflict, HttpError, isEmail, normalizePhone, now, sha256, uid } from '../util.ts';
import { randomBytes } from 'node:crypto';
import { emit } from '../realtime.ts';
import { addNotice } from '../lib/notices.ts';
import { holdsCash } from '../lib/cash.ts';
import { forgetRewards, mergeRewards, settleGifts } from '../lib/rewards.ts';
import { pushUser } from '../lib/push.ts';

const APP_NAME: Record<string, string> = { customer: 'الزبون', partner: 'المتجر', driver: 'السائق', admin: 'المدير' };
const device = (req: FastifyRequest) => String(req.headers['user-agent'] || '').slice(0, 120);
const appOf = (req: FastifyRequest, body?: any) => String(body?.app || req.headers['x-app'] || 'customer');

const guestOf = (t?: string) => { const g = t ? authenticateToken(t) : null; return g?.isGuest ? g : null; };
const phoneHolder = (phone: string, role = 'customer') => get<any>('SELECT * FROM users WHERE phone = ? AND role = ?', phone, role);
/** A number typed by a guest and never confirmed is only a way to call them. It must not lock out the same person coming back on a new phone, so it moves to whoever gives it next; the old guest keeps their orders. */
function claimPhone(phone: string | null | undefined, me: string | undefined, say: string, role = 'customer', take = true) {
  const h = phone ? phoneHolder(phone, role) : undefined; if (!h || h.id === me) return; if (!h.is_guest || h.phone_verified) throw conflict('PHONE_EXISTS', say); if (take) { run('UPDATE users SET phone = NULL WHERE id = ?', h.id); dropSessionCache(); }
}
const emailHolder = (email: string, role = 'customer') => get<any>('SELECT * FROM users WHERE email = ? AND role = ?', email, role);
/** The e-mail's real owner has just proved it (Google or a reset code). Whoever typed it in earlier without proof loses every other way in. */
function claimByEmail(userId: string) {
  const r = get<any>('SELECT email_verified, role FROM users WHERE id = ?', userId); if (!r || r.email_verified || r.role !== 'customer') return false;
  run('UPDATE users SET email_verified = 1, password_hash = NULL, google_sub = NULL, phone = CASE WHEN phone_verified = 1 THEN NULL ELSE phone END, phone_verified = 0 WHERE id = ?', userId); revokeAllSessions(userId); return true;
}

/** The people who run the platform hear about anything unusual on their own account, in the app and as an alert. */
function warnStaff(id: string, title: string, body: string) { addNotice({ userId: id, title, body, url: '' }); pushUser(id, { title, body, tag: 'security', url: '/', urgent: true }); }
const phoneName = (ua: string) => /Android/i.test(ua) ? 'هاتف أندرويد' : /iPhone|iPad/i.test(ua) ? 'آيفون' : /Windows/i.test(ua) ? 'حاسوب ويندوز' : /Mac OS/i.test(ua) ? 'حاسوب ماك' : 'جهاز غير معروف';
const tickets = new Map<string, { userId: string; challenge: string; until: number; extra: Record<string, unknown> }>();
function finishLogin(req: FastifyRequest, row: any, app: string, guestToken?: string, extra: Record<string, unknown> = {}, desk = false) {
  const u = toAuthUser(row);
  if (u.status !== 'active') throw new HttpError(403, u.status === 'pending' ? 'ACCOUNT_PENDING' : 'ACCOUNT_SUSPENDED', u.status === 'pending' ? 'حسابك بانتظار موافقة الإدارة' : 'هذا الحساب موقوف');
  if (APP_ROLE[app] && APP_ROLE[app] !== u.role) throw new HttpError(403, 'WRONG_APP', `هذا الحساب لتطبيق ${APP_NAME[Object.keys(APP_ROLE).find((k) => APP_ROLE[k] === u.role) ?? ''] ?? 'آخر'}، وأنت الآن في تطبيق ${APP_NAME[app]}. ${u.role === 'admin' ? 'افتح لوحة المدير من اللابتوب.' : 'افتح التطبيق الصحيح.'}`);
  if (guestToken && u.role === 'customer') { const g = authenticateToken(guestToken); if (g?.isGuest) tx(() => { mergeGuest(g.id, u.id); mergeRewards(g.id, u.id); }); } if (u.role === 'customer') settleGifts(u.id);
  if ((u.role === 'admin' || u.role === 'owner') && get('SELECT 1 FROM sessions WHERE user_id = ?', u.id) && !get('SELECT 1 FROM sessions WHERE user_id = ? AND device = ?', u.id, device(req))) warnStaff(u.id, 'دخول إلى حسابك من جهاز جديد', `${phoneName(device(req))}، العنوان ${req.ip}. إن لم تكن أنت فغيّر كلمة المرور فوراً من «حسابي».`);
  const s = createSession(u.id, app, device(req), req.ip); if (desk) run('UPDATE sessions SET desk = 1 WHERE id = ?', s.id);
  run('UPDATE users SET last_login_at = ?, last_seen_at = ? WHERE id = ?', now(), now(), u.id);
  audit(actorOf(u, req.ip), { action: 'auth.login', entity: 'user', entityId: u.id, detail: `تطبيق ${APP_NAME[app] ?? app}` });
  emit({ type: 'auth.login', userId: u.id, partnerId: u.partnerId, payload: { role: u.role, name: u.name, app } });
  return { ok: true, token: s.token, user: publicUser(toAuthUser(get('SELECT * FROM users WHERE id = ?', u.id))), ...extra };
}

export function registerAuth(app: FastifyInstance) {
  // --- customer registration with e-mail + password ---
  app.post('/api/auth/register', async (req) => {
    const b = z.object({ email: z.string(), password: z.string(), name: z.string().min(1).max(80), phone: z.string().optional(), guestToken: z.string().optional() }).parse(req.body);
    const email = b.email.trim().toLowerCase(); if (!isEmail(email)) throw bad('BAD_EMAIL', 'بريد إلكتروني غير صالح');
    const phone = b.phone ? normalizePhone(b.phone) : null; if (b.phone && !phone) throw bad('BAD_PHONE', 'رقم الهاتف غير صالح');
    checkPasswordStrength(b.password, { not: [email, phone] });
    const g = guestOf(b.guestToken); const hash = await hashPassword(b.password);
    const id = tx(() => {
      if (emailHolder(email)) throw conflict('EMAIL_EXISTS', 'البريد مسجل مسبقاً');
      claimPhone(phone, g?.id, 'الرقم مسجل مسبقاً');
      if (g && phone) run('UPDATE users SET phone = NULL, phone_verified = 0 WHERE id = ? AND phone = ?', g.id, phone); // this very guest gave the number at checkout: it follows them
      return createCustomer({ name: b.name.trim(), email, phone, passwordHash: hash });
    });
    return finishLogin(req, get('SELECT * FROM users WHERE id = ?', id), 'customer', b.guestToken);
  });

  // --- e-mail/phone + password for every role/app ---
  app.post('/api/auth/login', async (req) => {
    const b = z.object({ identifier: z.string().min(3), password: z.string().min(1), app: z.string().optional(), totp: z.string().optional(), guestToken: z.string().optional() }).parse(req.body);
    const appName = appOf(req, b); if (appName === 'admin' && !atDesk(req.raw)) throw notHere(); const typed = cleanTyped(b.identifier); let row = findUserByIdentifier(typed, APP_ROLE[appName] ?? 'customer');
    if (appName === 'admin' && !get('SELECT 1 FROM users WHERE is_super = 1')) { // a new installation without its owner: the private file may have arrived after the start
      if ((await ensureOwner().catch(() => 'missing')) === 'missing') throw new HttpError(409, 'NO_OWNER', 'لم يُنشأ حساب المدير بعد. أغلق هذه النافذة وافتح أيقونة «مدير براق» على سطح المكتب لتنشئه.');
      row = findUserByIdentifier(typed, 'admin');
    }
    const lock = passwordLock(row, typed, req.ip); lock.check();
    let ok = await verifyPassword(b.password, row?.password_hash ?? null); if (!ok && cleanTyped(b.password) !== b.password) ok = await verifyPassword(cleanTyped(b.password), row?.password_hash ?? null);
    if (!row || !ok) { if (lock.fail() && row && row.role !== 'customer') warnStaff(row.id, 'محاولات دخول فاشلة إلى حسابك', `من العنوان ${req.ip}. أوقفناها عشر دقائق. إن لم تكن أنت فتأكد أن كلمة مرورك قوية.`); audit(actorOf(null, req.ip), { action: 'auth.login_failed', entity: 'user', entityId: row?.id ?? '', result: 'denied', detail: `تطبيق ${APP_NAME[appName] ?? appName}: ${row ? `حساب ${row.name || 'بلا اسم'}` : 'حساب غير موجود'}` }); /* never the typed text: people sometimes type a password there */ throw new HttpError(401, 'BAD_CREDENTIALS', 'بيانات الدخول غير صحيحة'); }
    if (row.status !== 'active') throw new HttpError(403, row.status === 'pending' ? 'ACCOUNT_PENDING' : 'ACCOUNT_SUSPENDED', row.status === 'pending' ? 'حسابك بانتظار موافقة الإدارة' : 'هذا الحساب موقوف');
    if (row.totp_enabled) {
      if (!b.totp) throw new HttpError(401, 'TOTP_REQUIRED', 'أدخل رمز المصادقة الثنائية');
      const key = `totp:${row.id}`; checkLocked(key); // reachable only with the right password, so this cannot be used to lock a manager out
      if (!useTotp(row.id, row.totp_secret, b.totp)) { recordFail(key); audit(actorOf(toAuthUser(row), req.ip), { action: 'auth.totp_failed', result: 'denied' }); throw new HttpError(401, 'TOTP_WRONG', 'رمز المصادقة غير صحيح'); }
      clearFails(key);
    }
    lock.clear(); if (isOldHash(row.password_hash)) run('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?', await hashPassword(b.password), row.id, row.password_hash);
    return finishLogin(req, row, appName, b.guestToken);
  });

  // --- the desktop icon on the owner's computer ---
  const setups = new Map<string, number>(); const here = (req: FastifyRequest) => config.adminFrom === 'here' && local(req.raw); const owner = () => get<any>('SELECT * FROM users WHERE is_super = 1');
  /** An assistant uses the same laptop: signing out and pressing the icon must not make them the owner. */
  const shared = () => !!get("SELECT 1 FROM users WHERE role = 'admin' AND is_super = 0 AND status = 'active'");
  /** Signs the owner in without a password, unless they asked for one. With no owner yet it opens the form that creates the account. */
  app.post('/api/auth/desk', async (req) => {
    const b = z.object({ ticket: z.string().max(200) }).parse(req.body); if (!here(req)) throw notHere(); if (!takeTicket(b.ticket)) throw new HttpError(401, 'DESK_TICKET', 'افتح لوحة المدير من أيقونة سطح المكتب');
    if (!owner()) await ensureOwner().catch(() => { /* a file with a weak password: the form asks for a better one */ });
    const o = owner(); if (!o) { const setup = randomBytes(24).toString('base64url'); for (const [k, t] of setups) if (t < now()) setups.delete(k); setups.set(setup, now() + 60 * 60_000); return { ok: true, setup }; }
    if (!o.desk_entry || o.totp_enabled || shared()) return { ok: true, ask: true };
    return finishLogin(req, o, 'admin', undefined, {}, true);
  });
  app.post('/api/auth/desk/setup', async (req) => {
    const b = z.object({ setup: z.string(), name: z.string().trim().min(2).max(80), email: z.string(), password: z.string() }).parse(req.body); if (!here(req)) throw notHere(); if (!((setups.get(b.setup) ?? 0) > now())) throw new HttpError(401, 'DESK_TICKET', 'انتهت المهلة. افتح الأيقونة من جديد');
    const email = b.email.trim().toLowerCase(); if (!isEmail(email)) throw bad('BAD_EMAIL', 'بريد إلكتروني غير صالح'); checkPasswordStrength(b.password, { staff: true, not: [email] }); createOwner(email, await hashPassword(b.password), b.name); setups.clear();
    return finishLogin(req, owner(), 'admin', undefined, {}, true);
  });
  /** Just came in through the icon: may set a new password without the old one, as fix-login.bat allows at the same keyboard anyway. */
  const fresh = (req: FastifyRequest) => !!req.user?.isSuper && here(req) && !!get('SELECT 1 FROM sessions WHERE id = ? AND desk = 1 AND created_at > ?', req.user.sessionId, now() - 15 * 60_000);
  app.get('/api/auth/desk', { preHandler: needAuth('admin') }, async (req) => ({ ok: true, here: here(req), on: req.user!.isSuper && !!owner()?.desk_entry, shared: shared(), fresh: fresh(req) }));
  app.put('/api/auth/desk', { preHandler: needAuth('admin') }, async (req) => {
    const b = z.object({ on: z.boolean(), password: z.string().optional() }).parse(req.body); if (!req.user!.isSuper) throw new HttpError(403, 'OWNER_ONLY', 'للمالك الرئيسي فقط'); if (b.on) await confirmIdentity(req.user!, b.password);
    run('UPDATE users SET desk_entry = ? WHERE id = ?', b.on ? 1 : 0, req.user!.id); audit(actorOf(req.user, req.ip), { action: 'auth.desk_entry', entity: 'user', entityId: req.user!.id, detail: b.on ? 'دخول مباشر من الأيقونة' : 'كلمة المرور مطلوبة عند فتح الأيقونة' }); return { ok: true, on: b.on };
  });

  // --- phone + OTP ---
  app.post('/api/auth/otp/request', async (req) => { const b = z.object({ phone: z.string() }).parse(req.body); const r = await requestOtp(b.phone, req.ip); return { ok: true, ...r }; });
  app.post('/api/auth/otp/verify', async (req) => {
    const b = z.object({ phone: z.string(), code: z.string(), name: z.string().max(80).optional(), app: z.string().optional(), guestToken: z.string().optional() }).parse(req.body);
    const phone = verifyOtp(b.phone, b.code, req.ip); const appName = appOf(req, b); const g = guestOf(b.guestToken); const name = b.name?.trim() || ''; let moved = false;
    const row = tx(() => {
      let r = phoneHolder(phone, APP_ROLE[appName] ?? 'customer');
      if (r && r.id === g?.id) { run("UPDATE users SET is_guest = 0, phone_verified = 1, name = CASE WHEN ? != '' THEN ? ELSE name END WHERE id = ?", name, name, r.id); dropSessionCache(); return get<any>('SELECT * FROM users WHERE id = ?', r.id); } // the guest proved their own number: same account, now permanent
      if (r && !r.phone_verified) { // someone typed this number in without proving it: it goes to the person who can, and the two accounts stay apart
        run('UPDATE users SET phone = NULL WHERE id = ?', r.id); dropSessionCache(); audit(actorOf(null, req.ip), { action: 'auth.phone_moved', entity: 'user', entityId: r.id, detail: 'رقم غير مؤكد انتقل إلى صاحبه' }); moved = !r.is_guest; r = undefined;
      }
      if (!r) { if (appName !== 'customer') throw new HttpError(403, 'WRONG_APP', 'لا حساب بهذا الرقم في هذا التطبيق'); r = get<any>('SELECT * FROM users WHERE id = ?', createCustomer({ phone, name, phoneVerified: true })); }
      return r;
    });
    if (row.role === 'admin') throw new HttpError(403, 'USE_PASSWORD', 'حسابات الإدارة تدخل بكلمة المرور');
    return finishLogin(req, row, appName, row.id === g?.id ? undefined : b.guestToken, moved ? { notice: 'هذا الرقم كان مكتوباً في حساب آخر دون تأكيد، ففتحنا لك حساباً جديداً. إن كان ذلك الحساب لك فادخل إليه بالبريد وأكّد الرقم من «حسابي».' } : {});
  });
  /** Signed-in customer proves the number on the account; from then on phone codes open this account. */
  app.post('/api/auth/phone/verify', { preHandler: needAuth('customer') }, async (req) => {
    const u = req.user!; const b = z.object({ phone: z.string(), code: z.string(), password: z.string().optional() }).parse(req.body); const want = normalizePhone(b.phone);
    if (u.phone && u.phone !== want) throw bad('SAVE_PHONE_FIRST', 'احفظ الرقم الجديد أولاً ثم أكّده');
    await confirmIdentity(u, b.password); const phone = verifyOtp(b.phone, b.code, req.ip);
    tx(() => { const h = phoneHolder(phone); if (h && h.id !== u.id) { if (h.phone_verified) throw conflict('PHONE_EXISTS', 'الرقم مؤكد في حساب آخر، ادخل إليه برمز الهاتف'); run('UPDATE users SET phone = NULL WHERE id = ?', h.id); } run('UPDATE users SET phone = ?, phone_verified = 1 WHERE id = ?', phone, u.id); audit(actorOf(u, req.ip), { action: 'auth.phone_verified', entity: 'user', entityId: u.id }); settleGifts(u.id); });
    dropSessionCache(); return { ok: true, user: publicUser(toAuthUser(get('SELECT * FROM users WHERE id = ?', u.id))) };
  });

  // --- Google ---
  app.post('/api/auth/google', async (req) => {
    const b = z.object({ idToken: z.string().min(20), guestToken: z.string().optional(), phoneApp: z.string().regex(/^[0-9a-f]{64}$/).optional() }).parse(req.body);
    const g = await verifyGoogleIdToken(b.idToken, { clientId: config.googleClientId });
    let row = get<any>('SELECT * FROM users WHERE google_sub = ?', g.sub) ?? (g.email ? emailHolder(g.email) : undefined);
    let cleared = false; if (row && row.google_sub !== g.sub) { cleared = !!row.password_hash; cleared = claimByEmail(row.id) && cleared; run('UPDATE users SET google_sub = ?, email_verified = 1 WHERE id = ?', g.sub, row.id); dropSessionCache(); row = get('SELECT * FROM users WHERE id = ?', row.id); }
    if (!row) row = get('SELECT * FROM users WHERE id = ?', createCustomer({ name: g.name, email: g.email || null, googleSub: g.sub, emailVerified: !!g.email }));
    const extra = cleared ? { notice: 'رُبط حسابك بـ Google. ألغينا كلمة المرور القديمة للأمان، ويمكنك تعيين واحدة جديدة من «حسابي».' } : {};
    if (!b.phoneApp) return finishLogin(req, row, 'customer', b.guestToken, extra);
    for (const [k, t] of tickets) if (t.until < now()) tickets.delete(k); if (tickets.size > 5000) throw new HttpError(429, 'TOO_MANY', 'حاول بعد دقيقتين');
    const ticket = randomBytes(24).toString('base64url'); tickets.set(sha256(ticket), { userId: row.id, challenge: b.phoneApp, until: now() + 2 * 60_000, extra }); return { ok: true, ticket };
  });
  /** Google refuses to open inside an app's own page, so the phone app sends the customer to the browser. What comes back is a ticket: good once, for two minutes, and only for the app that asked (it alone knows the secret behind the challenge). */
  app.post('/api/auth/google/app', async (req) => {
    const b = z.object({ ticket: z.string().min(20).max(100), secret: z.string().min(40).max(200), guestToken: z.string().optional() }).parse(req.body); const k = sha256(b.ticket), t = tickets.get(k); tickets.delete(k);
    if (!t || t.until < now() || t.challenge !== sha256(b.secret)) throw new HttpError(401, 'TICKET_INVALID', 'انتهت مهلة الدخول. اضغط زر Google مرة أخرى.');
    return finishLogin(req, get('SELECT * FROM users WHERE id = ?', t.userId), 'customer', b.guestToken, t.extra);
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
    const email = b.email.trim().toLowerCase(); if (!isEmail(email)) throw bad('BAD_EMAIL');
    const phone = b.phone ? normalizePhone(b.phone) : null; if (b.phone && !phone) throw bad('BAD_PHONE'); checkPasswordStrength(b.password, { not: [email, phone] });
    const hash = await hashPassword(b.password);
    tx(() => {
      if (emailHolder(email)) throw conflict('EMAIL_EXISTS', 'البريد مسجل مسبقاً');
      claimPhone(phone, u.id, 'الرقم مسجل مسبقاً');
      run('UPDATE users SET email = ?, phone = COALESCE(?, phone), name = ?, password_hash = ?, is_guest = 0 WHERE id = ?', email, phone, b.name.trim(), hash, u.id);
      audit(actorOf(u, req.ip), { action: 'auth.guest_upgraded', entity: 'user', entityId: u.id }); settleGifts(u.id);
    });
    dropSessionCache();
    return { ok: true, user: publicUser(toAuthUser(get('SELECT * FROM users WHERE id = ?', u.id))) };
  });

  // --- password reset ---
  app.post('/api/auth/forgot', async (req) => {
    const b = z.object({ email: z.string(), app: z.string().optional() }).parse(req.body); const role = APP_ROLE[appOf(req, b)] ?? 'customer'; if (role === 'admin' && !atDesk(req.raw)) throw notHere(); const email = b.email.trim().toLowerCase();
    if (!messenger.available().email) throw new HttpError(501, 'EMAIL_NOT_CONFIGURED', 'خدمة البريد غير مفعّلة بعد'); // same answer for everybody
    checkLockedSoft(`forgot:${email}|${req.ip}`); const flooded = tooMany(`forgot:${email}`, 20); // a stranger cannot use up the owner's requests
    const row = isEmail(email) ? emailHolder(email, role) : undefined;
    if (row && !flooded) {
      const token = randomBytes(24).toString('base64url');
      run('INSERT INTO password_resets (id, user_id, token_hash, expires_at) VALUES (?,?,?,?)', uid('pr'), row.id, sha256(token), now() + 30 * 60_000);
      messenger.sendEmail(email, 'استعادة كلمة المرور — براق', `رمز الاستعادة: ${token}`).catch((e) => audit(actorOf(null), { action: 'system.error', entity: 'email', result: 'error', detail: String(e?.code ?? e).slice(0, 80) })); // not awaited: timing and gateway errors must not reveal who is registered
      audit(actorOf(toAuthUser(row), req.ip), { action: 'auth.password_reset_requested', entity: 'user', entityId: row.id });
    }
    return { ok: true, message: 'إن كان البريد مسجلاً فقد أُرسلت إليه تعليمات الاستعادة' }; // same answer either way (no account enumeration)
  });
  app.post('/api/auth/reset', async (req) => {
    const b = z.object({ token: z.string().min(10), password: z.string() }).parse(req.body);
    const r = get<any>('SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?', sha256(b.token), now()); if (!r) throw bad('RESET_INVALID', 'رمز الاستعادة غير صالح أو منتهٍ'); const who = get<any>('SELECT email, phone, role FROM users WHERE id = ?', r.user_id); checkPasswordStrength(b.password, { staff: who.role !== 'customer', not: [who.email, who.phone] });
    const hash = await hashPassword(b.password);
    tx(() => {
      if (changes(run('UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL', now(), r.id)) === 0) throw bad('RESET_INVALID', 'رمز الاستعادة غير صالح أو منتهٍ'); // one use, even when sent twice at once
      claimByEmail(r.user_id); run('UPDATE users SET password_hash = ? WHERE id = ?', hash, r.user_id); revokeAllSessions(r.user_id);
    });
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
    const u = req.user!; const b = z.object({ name: z.string().min(1).max(80).optional(), phone: z.string().optional(), email: z.string().optional(), password: z.string().optional() }).parse(req.body);
    const phone = b.phone !== undefined ? (b.phone === '' ? null : normalizePhone(b.phone)) : undefined; if (b.phone && !phone) throw bad('BAD_PHONE');
    const email = b.email ? b.email.trim().toLowerCase() : undefined; if (email && !isEmail(email)) throw bad('BAD_EMAIL');
    claimPhone(phone, u.id, u.isGuest ? 'لهذا الرقم حساب. ادخل إليه من صفحة الدخول، أو اكتب رقماً آخر' : 'الرقم مستخدم في حساب آخر', u.role, false);
    if (email && (emailHolder(email, u.role)?.id ?? u.id) !== u.id) throw conflict('EMAIL_EXISTS', 'البريد مستخدم في حساب آخر');
    const cur = get<any>('SELECT * FROM users WHERE id = ?', u.id); const newPhone = phone !== undefined && phone !== cur.phone; const newEmail = !!email && email !== cur.email; const staff = cur.role !== 'customer';
    if (newEmail && cur.is_guest) throw bad('USE_UPGRADE', 'أنشئ حساباً دائماً أولاً');
    if (newEmail || (newPhone && (cur.phone_verified || staff))) await confirmIdentity(u, b.password); // these are ways into the account; an unproved contact number is not
    tx(() => {
      claimPhone(phone, u.id, 'الرقم مستخدم في حساب آخر', u.role);
      run('UPDATE users SET name = COALESCE(?, name), phone = ?, phone_verified = ?, email = ?, email_verified = ? WHERE id = ?', b.name?.trim() ?? null, newPhone ? phone : cur.phone, newPhone ? (staff && phone ? 1 : 0) : cur.phone_verified, newEmail ? email : cur.email, newEmail ? 0 : cur.email_verified, u.id);
      if (newEmail) voidResets(u.id); if (newPhone && phone) settleGifts(u.id);
      if (newEmail || newPhone || (b.name && b.name.trim() !== cur.name)) audit(actorOf(u, req.ip), { action: 'auth.profile_changed', entity: 'user', entityId: u.id, before: { name: cur.name, phone: cur.phone, email: cur.email }, after: { name: b.name?.trim() ?? cur.name, phone: newPhone ? phone : cur.phone, email: newEmail ? email : cur.email } });
    });
    dropSessionCache();
    return { ok: true, user: publicUser(toAuthUser(get('SELECT * FROM users WHERE id = ?', u.id))) };
  });
  app.post('/api/auth/change-password', { preHandler: needAuth() }, async (req) => {
    const b = z.object({ current: z.string().default(''), password: z.string() }).parse(req.body);
    const row = get<any>('SELECT * FROM users WHERE id = ?', req.user!.id); if (row.is_guest) throw bad('USE_UPGRADE', 'أنشئ حساباً دائماً أولاً'); checkPasswordStrength(b.password, { staff: row.role !== 'customer', not: [row.email, row.phone] });
    if (!fresh(req)) await confirmIdentity(req.user!, b.current);
    run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(b.password), row.id);
    revokeAllSessions(row.id, req.user!.sessionId);
    audit(actorOf(req.user, req.ip), { action: 'auth.password_changed', entity: 'user', entityId: row.id });
    return { ok: true };
  });

  /** The person disappears; finished orders keep their amounts, because the stores' accounts depend on them. */
  app.post('/api/auth/delete-account', { preHandler: needAuth('customer', 'driver') }, async (req) => {
    const u = req.user!; const b = z.object({ password: z.string().optional() }).parse(req.body ?? {}); await confirmIdentity(u, b.password);
    tx(() => {
      if (get("SELECT 1 FROM orders WHERE customer_id = ? AND status NOT IN ('completed','rejected','cancelled')", u.id) || get("SELECT 1 FROM deliveries WHERE driver_id = ? AND status IN ('assigned','picked_up')", u.id)) throw conflict('HAS_ACTIVE', 'لديك طلب لم ينتهِ بعد. احذف الحساب بعد اكتماله أو إلغائه');
      if (holdsCash(u.id)) throw conflict('CASH_OPEN', 'معك نقود طلبات لم يُسجَّل تسليمها بعد. سلّمها أولاً');
      if (get("SELECT 1 FROM orders WHERE customer_id = ? AND payment_status = 'refund'", u.id)) throw conflict('REFUND_DUE', 'لك مبلغ بانتظار الإعادة. احذف الحساب بعد أن تستلمه');
      const gone = 'حساب محذوف'; revokeAllSessions(u.id); purge(u.id); forgetReceipts(u.id); forgetRewards(u.id);
      run("UPDATE orders SET customer_name = ?, customer_phone = '', address = '—', address_lat = NULL, address_lng = NULL, note = '' WHERE customer_id = ?", gone, u.id); run('UPDATE order_events SET by_name = ? WHERE by_id = ?', gone, u.id); run('UPDATE reviews SET customer_name = ? WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ?)', gone, u.id);
      run("UPDATE complaints SET subject = 'شكوى من حساب محذوف', body = '', reply = '' WHERE customer_id = ?", u.id); run("UPDATE drivers SET online = 0, busy = 0, lat = NULL, lng = NULL, last_location_at = NULL, vehicle = '', approval = 'rejected' WHERE user_id = ?", u.id);
      run("UPDATE users SET name = ?, phone = NULL, email = NULL, phone_verified = 0, email_verified = 0, google_sub = NULL, password_hash = NULL, status = 'suspended', deleted_at = ? WHERE id = ?", gone, now(), u.id);
      audit({ id: u.id, name: gone, role: u.role, ip: '' }, { action: 'auth.account_deleted', entity: 'user', entityId: u.id }); emit({ type: 'auth.account_deleted', actorId: u.id, payload: { role: u.role } });
    });
    dropSessionCache(); return { ok: true };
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
    await confirmIdentity(req.user!, b.password);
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
/** Rows that hold nothing but the person's own data. */
function purge(id: string) { for (const q of ['DELETE FROM addresses WHERE user_id = ?', 'DELETE FROM favorites WHERE user_id = ?', 'DELETE FROM notifications WHERE user_id = ?', 'DELETE FROM notifications WHERE about = ?', "UPDATE events SET payload = '{}' WHERE user_id = ?", "UPDATE events SET payload = '{}' WHERE actor_id = ?", 'DELETE FROM push_subs WHERE user_id = ?', 'DELETE FROM password_resets WHERE user_id = ?', "DELETE FROM messages WHERE thread = 'cust:' || ?", 'DELETE FROM otp_codes WHERE phone = (SELECT phone FROM users WHERE id = ?)', 'DELETE FROM sessions WHERE user_id = ?']) run(q, id); }
function checkLockedSoft(key: string) { checkLocked(key); recordFail(key); } // max 5 requests / window per e-mail and caller
function tooMany(key: string, max: number) { try { checkLocked(key); } catch { return true; } recordFail(key, max); return false; }
