import assert from 'node:assert/strict'; import { createSign, generateKeyPairSync } from 'node:crypto'; import { after, before, test } from 'node:test';
import { Auth, D, api, boot, customer, driver, order, partner, product, shutdown, superAdmin } from './helper.ts';
let admin = ''; before(async () => { await boot(); admin = await superAdmin(); }); after(shutdown);
const { normalizePhone } = await import('../src/util.ts');

test('أرقام سورية بكل الصيغ', () => { for (const x of ['0933123456', '933123456', '+963933123456', '00963 933 123 456', '٠٩٣٣١٢٣٤٥٦']) assert.equal(normalizePhone(x), '+963933123456'); for (const x of ['12345', '0113334444', '+90533']) assert.equal(normalizePhone(x), null); });
test('تسجيل ودخول وخروج وجلسات', async () => {
  const r = await api('POST', '/api/auth/register', { email: 'A@x.com', password: 'Secret-12', name: 'أحمد', phone: '0999111222' }); assert.equal(r.status, 200);
  assert.equal((await api('POST', '/api/auth/register', { email: 'a@X.com', password: 'Secret-12', name: 'ب' })).body.code, 'EMAIL_EXISTS');
  assert.equal((await api('POST', '/api/auth/register', { email: 'b@x.com', password: 'Secret-12', name: 'ب', phone: '+963999111222' })).body.code, 'PHONE_EXISTS');
  assert.equal((await api('POST', '/api/auth/register', { email: 'c@x.com', password: '123', name: 'ب' })).body.code, 'WEAK_PASSWORD');
  const l = await api('POST', '/api/auth/login', { identifier: '00963999111222', password: 'Secret-12', app: 'customer' }); assert.equal(l.status, 200);
  assert.equal((await api('GET', '/api/auth/sessions', undefined, l.body.token)).body.sessions.length, 2);
  assert.equal((await api('POST', '/api/auth/login', { identifier: 'a@x.com', password: 'Secret-12', app: 'admin' })).body.code, 'WRONG_APP');
  await api('POST', '/api/auth/logout-all', undefined, l.body.token); assert.equal((await api('GET', '/api/auth/me', undefined, r.body.token)).status, 401);
});
test('قفل بعد محاولات متكررة', async () => { for (let i = 0; i < 5; i++) assert.equal((await api('POST', '/api/auth/login', { identifier: 'victim@x.com', password: 'wrong', app: 'admin' })).status, 401); const r = await api('POST', '/api/auth/login', { identifier: 'victim@x.com', password: 'wrong', app: 'admin' }); assert.equal(r.status, 429); });
test('OTP: صحيح وخاطئ ومرة واحدة', async () => {
  assert.equal((await api('POST', '/api/auth/otp/request', { phone: '0944555666' })).status, 200);
  const code = /(\d{6})/.exec((await api('GET', '/api/dev/outbox?to=%2B963944555666')).body.items[0].body)![1];
  assert.equal((await api('POST', '/api/auth/otp/verify', { phone: '0944555666', code: code === '000000' ? '111111' : '000000' })).body.code, 'OTP_WRONG');
  const ok = await api('POST', '/api/auth/otp/verify', { phone: '0944555666', code, name: 'هاتف' }); assert.equal(ok.status, 200); assert.equal(ok.body.user.phone, '+963944555666');
  assert.equal((await api('POST', '/api/auth/otp/verify', { phone: '0944555666', code })).body.code, 'OTP_EXPIRED');
});
test('استعادة كلمة المرور', async () => {
  await customer(); await api('POST', '/api/auth/register', { email: 'r@x.com', password: 'Before-12', name: 'ر' }); await api('POST', '/api/auth/forgot', { email: 'r@x.com' });
  const t = /: (\S+)$/.exec((await api('GET', '/api/dev/outbox?to=r@x.com')).body.items[0].body)![1];
  assert.equal((await api('POST', '/api/auth/reset', { token: t, password: 'After-1234' })).status, 200); assert.equal((await api('POST', '/api/auth/reset', { token: t, password: 'After-1234' })).body.code, 'RESET_INVALID');
  assert.equal((await api('POST', '/api/auth/login', { identifier: 'r@x.com', password: 'After-1234' })).status, 200); assert.equal((await api('POST', '/api/auth/login', { identifier: 'r@x.com', password: 'Before-12' })).status, 401);
  assert.equal((await api('POST', '/api/auth/forgot', { email: 'nobody@x.com' })).status, 200);
});
test('ضيف ثم حساب دون خسارة الطلبات', async () => {
  const p = await partner(admin); const pr = await product(admin, p.id); const g = (await api('POST', '/api/auth/guest')).body.token;
  assert.equal((await order(g, p.id, pr)).body.code, 'PHONE_REQUIRED'); await api('PATCH', '/api/auth/profile', { name: 'ضيف', phone: '0955666777' }, g); assert.equal((await order(g, p.id, pr)).status, 201);
  const u = await api('POST', '/api/auth/upgrade', { email: 'g@x.com', password: 'Guest-1234', name: 'غيث' }, g); assert.equal(u.body.user.isGuest, false); assert.equal((await api('GET', '/api/orders', undefined, g)).body.orders.length, 1);
  const g2 = (await api('POST', '/api/auth/guest')).body.token; await api('PATCH', '/api/auth/profile', { phone: '0955666778' }, g2); await order(g2, p.id, pr);
  const m = await api('POST', '/api/auth/login', { identifier: 'g@x.com', password: 'Guest-1234', guestToken: g2 }); assert.equal((await api('GET', '/api/orders', undefined, m.body.token)).body.orders.length, 2);
});
test('التحقق من رمز Google (بمفتاح اختبار محلي)', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }); const jwk = { ...(publicKey.export({ format: 'jwk' }) as any), kid: 'k1' }; const e = (o: any) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const mk = (pl: any) => { const h = `${e({ alg: 'RS256', kid: 'k1' })}.${e(pl)}`; return `${h}.${createSign('RSA-SHA256').update(h).sign(privateKey).toString('base64url')}`; }; const base = { iss: 'https://accounts.google.com', aud: 'cid', sub: '42', email: 'G@gmail.com', email_verified: true, name: 'G', exp: Date.now() / 1000 + 60 };
  assert.equal((await Auth.verifyGoogleIdToken(mk(base), { clientId: 'cid', jwks: [jwk] })).email, 'g@gmail.com');
  for (const x of [{ aud: 'other' }, { exp: 1 }, { iss: 'evil' }]) await assert.rejects(Auth.verifyGoogleIdToken(mk({ ...base, ...x }), { clientId: 'cid', jwks: [jwk] })); await assert.rejects(Auth.verifyGoogleIdToken(mk(base).slice(0, -8) + 'AAAAAAAA', { clientId: 'cid', jwks: [jwk] }));
  assert.equal((await api('POST', '/api/auth/google', { idToken: 'x'.repeat(30) })).body.code, 'GOOGLE_NOT_CONFIGURED');
});
test('المصادقة الثنائية للمدير', async () => {
  await api('POST', '/api/admin/admins', { name: 'ثنائي', email: 'two@x.com', password: 'Admin-1234', permissions: { orders: true } }, admin); const t = (await api('POST', '/api/auth/login', { identifier: 'two@x.com', password: 'Admin-1234', app: 'admin' })).body.token;
  const s = (await api('POST', '/api/auth/2fa/setup', undefined, t)).body.secret; assert.equal((await api('POST', '/api/auth/2fa/enable', { code: Auth.totpCode(s) }, t)).status, 200);
  assert.equal((await api('POST', '/api/auth/login', { identifier: 'two@x.com', password: 'Admin-1234', app: 'admin' })).body.code, 'TOTP_REQUIRED'); assert.equal((await api('POST', '/api/auth/login', { identifier: 'two@x.com', password: 'Admin-1234', app: 'admin', totp: Auth.totpCode(s) })).status, 200);
});
test('الموقوف لا يدخل وجلسته تنتهي', async () => {
  const p = await partner(admin); await api('PATCH', `/api/admin/partners/${p.id}/owner`, { status: 'suspended' }, admin); assert.equal((await api('GET', '/api/partner/me', undefined, p.token)).status, 401);
  const d = await driver(admin); await api('PATCH', `/api/admin/drivers/${d.id}`, { status: 'suspended' }, admin); assert.equal((await api('GET', '/api/driver/me', undefined, d.token)).status, 401);
});
test('لا أسرار في السجل', async () => { const all = JSON.stringify(D.all('SELECT before, after, detail FROM audit_log')); for (const s of ['Secret-12', 'Admin-1234', 'Partner-1x', 'Driver-1x', 's1$']) assert.ok(!all.includes(s), s); });
test('الدخول عبر Google من تطبيق الهاتف: التذكرة لمرة واحدة، ولمن طلبها فقط', async () => {
  const { generateKeyPairSync, createSign } = await import('node:crypto'); const { config } = await import('../src/config.ts'); const { sha256 } = await import('../src/util.ts'); const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }); const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'app' }; const e = (o: any) => Buffer.from(JSON.stringify(o)).toString('base64url'); const h = `${e({ alg: 'RS256', kid: 'app' })}.${e({ iss: 'https://accounts.google.com', aud: 'cid', sub: 'app-1', email: 'app1@gmail.com', email_verified: true, name: 'سارة', exp: Date.now() / 1000 + 600 })}`; const idToken = `${h}.${createSign('RSA-SHA256').update(h).sign(privateKey).toString('base64url')}`;
  const real = globalThis.fetch; config.googleClientId = 'cid'; globalThis.fetch = (async (u: any, o: any) => (String(u).includes('oauth2/v3/certs') ? new Response(JSON.stringify({ keys: [jwk] })) : real(u, o))) as typeof fetch;
  try {
    const secret = 'a'.repeat(64); const ask = async () => (await api('POST', '/api/auth/google', { idToken, phoneApp: sha256(secret) })).body; const use = (ticket: string, s = secret) => api('POST', '/api/auth/google/app', { ticket, secret: s });
    const a = await ask(); assert.ok(a.ticket); assert.equal(a.token, undefined, 'the browser itself is not signed in'); assert.equal((await use(a.ticket, 'b'.repeat(64))).body.code, 'TICKET_INVALID', 'stolen ticket without the secret'); assert.equal((await use(a.ticket)).status, 401, 'and a wrong try burns it');
    const b = await ask(); const ok = await use(b.ticket); assert.equal(ok.status, 200); assert.equal(ok.body.user.email, 'app1@gmail.com'); assert.equal((await api('GET', '/api/auth/me', undefined, ok.body.token)).status, 200); assert.equal((await use(b.ticket)).status, 401, 'used once');
    const c = await ask(); const clock = Date.now; Date.now = () => clock() + 3 * 60_000; try { assert.equal((await use(c.ticket)).status, 401, 'two minutes only'); } finally { Date.now = clock; } assert.equal((await api('POST', '/api/auth/google', { idToken, phoneApp: 'nothex' })).status, 400);
  } finally { globalThis.fetch = real; config.googleClientId = ''; }
});
test('ضيف عاد على هاتف جديد يطلب برقمه نفسه ويفتح به حساباً، ورقم الحساب الحقيقي محمي', async () => {
  const p = await partner(admin); const pr = await product(admin, p.id); const guest = async (phone: string) => { const t = (await api('POST', '/api/auth/guest')).body.token; return { t, r: await api('PATCH', '/api/auth/profile', { name: 'ليلى', phone }, t) }; };
  const a = await guest('0977000001'); const o1 = await order(a.t, p.id, pr); assert.equal(o1.status, 201); const b = await guest('0977000001'); assert.equal(b.r.status, 200); assert.equal(b.r.body.user.phone, '+963977000001'); assert.equal((await order(b.t, p.id, pr)).status, 201);
  const old = (await api('GET', '/api/orders', undefined, a.t)).body.orders; assert.equal(old.length, 1, 'طلب الضيف القديم باقٍ عنده'); assert.equal((await api('GET', '/api/orders', undefined, b.t)).body.orders.length, 1, 'ولا يراه من كتب الرقم'); assert.equal((await api('GET', `/api/admin/orders/${o1.body.order.id}`, undefined, admin)).body.order.customerPhone, '+963977000001', 'رقم الطلب الجاري لا يضيع'); assert.equal((await order(a.t, p.id, pr)).body.code, 'PHONE_REQUIRED');
  const reg = await api('POST', '/api/auth/register', { email: 'layla@x.com', password: 'Secret-12', name: 'ليلى', phone: '0977000001' }); assert.equal(reg.status, 200, JSON.stringify(reg.body)); assert.equal(reg.body.user.phone, '+963977000001');
  const c = await guest('0977000001'); assert.equal(c.r.body.code, 'PHONE_EXISTS'); assert.match(c.r.body.message, /ادخل إليه/); assert.equal((await api('POST', '/api/auth/register', { email: 'other@x.com', password: 'Secret-12', name: 'غيرها', phone: '0977000001' })).body.code, 'PHONE_EXISTS'); assert.equal((await api('GET', '/api/auth/me', undefined, reg.body.token)).body.user.phone, '+963977000001');
});
