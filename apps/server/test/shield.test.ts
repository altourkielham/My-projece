/** The outer defences: limits, headers, passwords, owner account, sign-in warnings. */
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Auth, D, PORT, URL_, api, boot, customer, partner, shutdown, superAdmin } from './helper.ts';
let A = ''; const { config } = await import('../src/config.ts'); config.adminFrom = 'computers'; /* these calls come from many pretended addresses; desk.test.ts covers the laptop rule */ before(async () => { await boot(); A = await superAdmin(); }); after(shutdown);
const ua = (agent: string, ip = '10.9.0.1') => ({ 'user-agent': agent, 'x-forwarded-for': ip }); const notices = async (t: string) => (await api('GET', '/api/me/notifications', undefined, t)).body.notifications as any[];

test('security headers on pages, the interface and uploaded files', async () => {
  const j = await fetch(`${URL_}/api/config`); assert.equal(j.headers.get('x-content-type-options'), 'nosniff'); assert.equal(j.headers.get('cache-control'), 'no-store'); assert.match(j.headers.get('content-security-policy')!, /default-src 'none'/); assert.equal(j.headers.get('access-control-allow-origin'), null, 'no other site may read answers'); assert.equal(j.headers.get('strict-transport-security'), null, 'not over plain http');
  const s = await fetch(`${URL_}/api/config`, { headers: { 'x-forwarded-proto': 'https', origin: 'https://evil.example' } }); assert.match(s.headers.get('strict-transport-security')!, /max-age=31536000/); assert.equal(s.headers.get('access-control-allow-origin'), null);
  const { csp } = await import('../src/shield.ts'); const c = csp('<script>var a=1</script><script type="module" src="/x.js"></script>', 'shop.example:4000'); assert.match(c, /script-src 'self' 'sha256-[\w+/=]+' https:\/\/accounts\.google\.com/); assert.doesNotMatch(c.split(';')[1], /unsafe-inline/); assert.match(c, /wss:\/\/shop\.example:4000/); assert.doesNotMatch(csp('', "x'; script-src *"), /script-src \*/, 'a forged Host changes nothing'); assert.match(c, /frame-ancestors 'self'/);
});

test('oversized bodies are refused before they are read', async () => { const c = await customer(); assert.equal((await api('PATCH', '/api/auth/profile', { name: 'x'.repeat(1_200_000) }, c)).status, 413); });

test('passwords everyone tries first are refused; staff need letters and digits', async () => {
  const reg = (password: string, email = 'nobody77@mail.com') => api('POST', '/api/auth/register', { email, password, name: 'س', phone: '0955123456' }); for (const p of ['12345678', 'Password1', 'aaaaaaaa', '987654321', 'nobody77', '0955123456', 'nobody77@mail.com', 'short1']) assert.equal((await reg(p)).body.code, 'WEAK_PASSWORD', p);
  const mk = (password: string) => api('POST', '/api/admin/admins', { name: 'مدير', email: 'm77@x.com', password, permissions: { orders: true } }, A); for (const p of ['onlyletters', '73920184', 'Admin2026']) assert.equal((await mk(p)).body.code, 'WEAK_PASSWORD', p); assert.equal((await mk('Zahra-841')).status, 200); assert.equal((await reg('زهرة الشام 7')).status, 200, 'Arabic is welcome');
});

test('older password records still open the account and are strengthened on the way', async () => {
  const { scryptSync, randomBytes } = await import('node:crypto'); const salt = randomBytes(16); const old = `s1$1024$${salt.toString('base64')}$${scryptSync('Legacy-77', salt, 64, { N: 1024 }).toString('base64')}`; D.run("INSERT INTO users (id, role, email, password_hash, name, created_at) VALUES ('leg','customer','leg@x.com',?,'قديم',1)", old);
  const go = (password: string) => api('POST', '/api/auth/login', { identifier: 'leg@x.com', password }); assert.equal((await go('Legacy-78')).status, 401); assert.equal(D.get<any>("SELECT password_hash AS h FROM users WHERE id='leg'")!.h, old); assert.equal((await go('Legacy-77')).status, 200); const h = D.get<any>("SELECT password_hash AS h FROM users WHERE id='leg'")!.h; assert.match(h, /^s2\$1024\$5\$/); assert.equal((await go('Legacy-77')).status, 200); assert.equal((await go('Legacy-78')).status, 401);
});

test('a code from the authenticator works once', async () => {
  await api('POST', '/api/admin/admins', { name: 'رمز', email: 'once@x.com', password: 'Zahra-842', permissions: { orders: true } }, A); const f = { identifier: 'once@x.com', password: 'Zahra-842', app: 'admin' }; const t = (await api('POST', '/api/auth/login', f)).body.token; const s = (await api('POST', '/api/auth/2fa/setup', undefined, t)).body.secret; await api('POST', '/api/auth/2fa/enable', { code: Auth.totpCode(s) }, t);
  const code = Auth.totpCode(s); assert.equal((await api('POST', '/api/auth/login', { ...f, totp: code })).status, 200); assert.equal((await api('POST', '/api/auth/login', { ...f, totp: code })).body.code, 'TOTP_WRONG'); assert.equal((await api('POST', '/api/auth/login', { ...f, totp: Auth.totpCode(s, Date.now() + 30_000) })).status, 200, 'the next one does');
});

test('staff are told about a new device and about someone guessing', async () => {
  const p = await partner(A); const phone = D.get<any>('SELECT phone FROM users WHERE id = ?', p.ownerId)!.phone; const log = (password: string, h: Record<string, string>) => api('POST', '/api/auth/login', { identifier: phone, password, app: 'partner' }, undefined, h);
  await log('Partner-1x', ua('Mozilla (Linux; Android 13)')); await log('Partner-1x', ua('Mozilla (Linux; Android 13)', '10.9.0.7')); let n = (await notices(p.token)).filter((x) => x.title === 'دخول إلى حسابك من جهاز جديد'); assert.equal(n.length, 1); assert.match(n[0].body, /هاتف أندرويد/);
  for (let i = 0; i < 7; i++) await log(`Guess-${i}000`, ua('curl', '10.9.9.9')); n = (await notices(p.token)).filter((x) => x.title === 'محاولات دخول فاشلة إلى حسابك'); assert.equal(n.length, 1, 'once, not for every try'); assert.match(n[0].body, /10\.9\.9\.9/);
  assert.ok(!(await notices(A)).some((x) => x.title.includes('حسابك')), 'nobody else is told');
});

test('a manager who has been away for a week signs in again; customers stay signed in', async () => {
  const c = await customer(); const t = (await api('POST', '/api/auth/login', { identifier: 'm77@x.com', password: 'Zahra-841', app: 'admin' })).body.token; assert.equal((await api('GET', '/api/auth/me', undefined, t)).status, 200); D.run('UPDATE sessions SET last_seen_at = last_seen_at - ?', 8 * 86_400_000); Auth.dropSessionCache(); assert.equal((await api('GET', '/api/auth/me', undefined, t)).status, 401); assert.equal((await api('GET', '/api/auth/me', undefined, c)).status, 200);
  A = (await api('POST', '/api/auth/login', { identifier: 'owner@test.local', password: 'Owner-Pass-1', app: 'admin' })).body.token;
});

test('the owner account comes from a private file, once, and can never be replaced by it', async () => {
  const { ensureOwner } = await import('../src/owner.ts'); process.env.OWNER_EMAIL = 'Boss@Example.com'; process.env.OWNER_PASSWORD_HASH = (await Auth.hashPassword('Private-55')).replace(/\$/g, ':'); assert.equal(await ensureOwner(), 'exists'); assert.equal(D.get('SELECT 1 FROM users WHERE email = ?', 'boss@example.com'), undefined);
  D.run("UPDATE users SET is_super = 0 WHERE id = 'adm_super'"); assert.equal(await ensureOwner(), 'created'); const r = await api('POST', '/api/auth/login', { identifier: 'boss@example.com', password: 'Private-55', app: 'admin' }); assert.equal(r.status, 200); assert.equal(r.body.user.isSuper, true); assert.equal(await ensureOwner(), 'exists');
  D.run("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = 'boss@example.com')"); D.run("DELETE FROM users WHERE email = 'boss@example.com'"); process.env.OWNER_PASSWORD_HASH = ''; process.env.OWNER_PASSWORD = '12345678'; await assert.rejects(ensureOwner(), /سهلة/); process.env.OWNER_PASSWORD = 'Private-56'; assert.equal(await ensureOwner(), 'created'); D.run("DELETE FROM users WHERE email = 'boss@example.com'"); D.run("UPDATE users SET is_super = 1 WHERE id = 'adm_super'"); delete process.env.OWNER_EMAIL; delete process.env.OWNER_PASSWORD;
  // the file itself, as it is found beside the project or in Downloads
  const { parseEnv } = await import('node:util'); const f = join(mkdtempSync(join(tmpdir(), 'own-')), 'buraq-owner.txt'); writeFileSync(f, 'OWNER_EMAIL=a@b.co\r\nOWNER_PASSWORD_HASH=s2:16384:5:ab+/=:cd=\r\n'); assert.equal(parseEnv((await import('node:fs')).readFileSync(f, 'utf8')).OWNER_PASSWORD_HASH, 's2:16384:5:ab+/=:cd=');
});

test('the owner gets in with a pasted or Arabic-typed password, and is told what is wrong otherwise', async () => {
  const try_ = (identifier: string, password: string, app = 'admin') => api('POST', '/api/auth/login', { identifier, password, app });
  for (const [id, pw] of [['owner@test.local', 'Owner-Pass-1 '], ['\u200fOwner@test.local\u200e ', '\u200fOwner-Pass-1\u200e'], ['owner@test.local', 'Owner-Pass-١'], ['owner@test.local', 'Owner-Pass-۱']]) assert.equal((await try_(id, pw)).status, 200, JSON.stringify([id, pw]));
  assert.equal((await try_('owner@test.local', 'owner-pass-1')).body.code, 'BAD_CREDENTIALS'); assert.equal((await try_('owner@test.local', 'Owner Pass-1')).status, 401);
  const w = await try_('owner@test.local', 'Owner-Pass-1', 'customer'); assert.equal(w.body.code, 'WRONG_APP'); assert.match(w.body.message, /لتطبيق المدير.*تطبيق الزبون/);
  assert.equal((await try_('owner@test.local', 'wrong-one', 'customer')).body.code, 'BAD_CREDENTIALS', 'which app it belongs to is told only with the right password');
  // no owner yet: said clearly, and the private file is read again without a restart
  D.run("UPDATE users SET is_super = 0 WHERE id = 'adm_super'"); assert.equal((await try_('late@example.com', 'Private-57')).body.code, 'NO_OWNER');
  process.env.OWNER_EMAIL = 'late@example.com'; process.env.OWNER_PASSWORD = 'Private-57'; const r = await try_('late@example.com', 'Private-57'); assert.equal(r.status, 200); assert.equal(r.body.user.isSuper, true);
  D.run("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = 'late@example.com')"); D.run("DELETE FROM users WHERE email = 'late@example.com'"); D.run("UPDATE users SET is_super = 1 WHERE id = 'adm_super'"); delete process.env.OWNER_EMAIL; delete process.env.OWNER_PASSWORD;
});

test('fix-login: the owner is set again from the private file only when the start asks for it, once', async () => {
  const { ensureOwner } = await import('../src/owner.ts'); const before = D.get<any>("SELECT email, password_hash, totp_enabled, totp_secret FROM users WHERE id = 'adm_super'")!; const old = (await api('POST', '/api/auth/login', { identifier: 'owner@test.local', password: 'Owner-Pass-1', app: 'admin' })).body.token;
  process.env.OWNER_EMAIL = 'fixed@example.com'; process.env.OWNER_PASSWORD = 'Private-58'; assert.equal(await ensureOwner(), 'exists'); process.env.BURAQ_OWNER_RESET = '1'; D.run("UPDATE users SET totp_enabled = 1 WHERE id = 'adm_super'");
  assert.equal(await ensureOwner(), 'reset'); assert.equal(process.env.BURAQ_OWNER_RESET, undefined); assert.equal(await ensureOwner(), 'exists'); Auth.dropSessionCache();
  const r = await api('POST', '/api/auth/login', { identifier: 'fixed@example.com', password: 'Private-58', app: 'admin' }); assert.equal(r.status, 200); assert.equal(r.body.user.id, 'adm_super'); assert.equal((await api('GET', '/api/auth/me', undefined, old)).status, 401, 'older sessions end'); assert.equal(D.get<any>('SELECT COUNT(*) n FROM users WHERE is_super = 1')!.n, 1); assert.ok(D.get("SELECT 1 FROM audit_log WHERE action = 'auth.owner_reset'"));
  delete process.env.OWNER_EMAIL; delete process.env.OWNER_PASSWORD; process.env.BURAQ_OWNER_RESET = '1'; assert.equal(await ensureOwner(), 'missing', 'without the file nothing changes'); assert.equal(D.get<any>("SELECT email FROM users WHERE id = 'adm_super'")!.email, 'fixed@example.com');
  D.run("UPDATE users SET email = ?, password_hash = ?, totp_enabled = ?, totp_secret = ? WHERE id = 'adm_super'", before.email, before.password_hash, before.totp_enabled, before.totp_secret); A = (await api('POST', '/api/auth/login', { identifier: 'owner@test.local', password: 'Owner-Pass-1', app: 'admin' })).body.token;
});

test('floods are stopped, one caller at a time', async () => {
  const c = await customer(), other = await customer(); const fire = (n: number, t: string) => Promise.all(Array.from({ length: n }, () => api('PATCH', '/api/auth/profile', { name: 'ا' }, t).then((r) => r.status))); const s = [...await fire(150, c), ...await fire(150, c)]; assert.ok(s.filter((x) => x === 200).length >= 200); assert.ok(s.includes(429)); assert.equal((await fire(1, other))[0], 200, 'other people do not notice');
  const g = await Promise.all(Array.from({ length: 230 }, () => api('POST', '/api/auth/guest', {}, undefined, { 'x-forwarded-for': '10.77.0.1' }).then((r) => r.status))); assert.equal(g.filter((x) => x === 200).length, 200); assert.equal(g.filter((x) => x === 429).length, 30); assert.equal((await api('POST', '/api/auth/guest', {}, undefined, { 'x-forwarded-for': '10.77.0.2' })).status, 200); assert.equal(D.get<any>("SELECT COUNT(*) AS c FROM audit_log WHERE action = 'access.rate_limited'")!.c, 2, 'logged once per flood');
});

test('one account cannot hold connections without end', async () => {
  const c = await customer(); const { default: WS } = await import('ws'); const all = Array.from({ length: 15 }, () => new WS(`ws://127.0.0.1:${PORT}/ws?token=${c}`)); let closed = 0; for (const w of all) w.on('close', () => closed++); await Promise.all(all.map((w) => new Promise((ok) => w.on('message', ok)))); await new Promise((r) => setTimeout(r, 300)); assert.equal(closed, 3); all.forEach((w) => w.terminate());
});

test('path tricks and other methods lead nowhere', async () => {
  const raw = (path: string, method = 'GET') => new Promise<number>((ok) => { const r = request({ host: '127.0.0.1', port: PORT, path, method }, (x) => { x.resume(); ok(x.statusCode!); }); r.end(); }); for (const p of ['/uploads/../t.db', '/uploads/..%2ft.db', '/uploads/%2e%2e%2ft.db', '/../../package.json', '/uploads/....//t.db', '/.env', '/admin/../../.env', '/uploads/%00', '/uploads/']) { const s = await raw(p); assert.ok(s >= 300 && s !== 500, `${p} ${s}`); } assert.ok(await raw('/api/config', 'TRACE') >= 400);
});
