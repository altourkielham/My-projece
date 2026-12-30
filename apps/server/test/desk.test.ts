/** The admin app lives on one computer: every other device is refused, and the desktop icon signs the owner in. */
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { D, DIR, PORT, URL_, api, boot, customer, driver, partner, shutdown, superAdmin } from './helper.ts';
const Desk = await import('../src/desk.ts'); const { config } = await import('../src/config.ts'); const Auth = await import('../src/auth.ts');
let A = ''; before(async () => { await boot(); }); after(shutdown);
/** A call as another device makes it: by the laptop's address on the Wi-Fi, or through a tunnel. */
const raw = (path: string, headers: Record<string, string>, o: { method?: string; body?: unknown; host?: string } = {}) => new Promise<{ status: number; body: any; text: string }>((ok, no) => { const r = request({ host: o.host ?? '127.0.0.1', port: PORT, path, method: o.method ?? 'GET', headers: { ...(o.body ? { 'content-type': 'application/json' } : {}), ...headers } }, (x) => { let t = ''; x.on('data', (c) => (t += c)); x.on('end', () => { let body: any = null; try { body = JSON.parse(t); } catch { /* a page */ } ok({ status: x.statusCode!, body, text: t }); }); }); r.on('error', no); if (o.body) r.write(JSON.stringify(o.body)); r.end(); });
const AWAY: [string, Record<string, string>][] = [['by the Wi-Fi address', { host: `192.168.1.5:${PORT}` }], ['through a tunnel', { host: `localhost:${PORT}`, 'cf-connecting-ip': '5.5.5.5' }], ['through a proxy', { host: `127.0.0.1:${PORT}`, 'x-forwarded-for': '10.0.0.7' }], ['a web page that points its own name here', { host: `evil.example:${PORT}` }]];

test('no owner yet: the icon opens a form that creates the account, once', async () => {
  const none = await api('POST', '/api/auth/login', { identifier: 'boss@x.com', password: 'Whatever-1', app: 'admin' }); assert.equal(none.body.code, 'NO_OWNER');
  const r = await api('POST', '/api/auth/desk', { ticket: Desk.deskTicket() }); assert.equal(r.status, 200); assert.ok(r.body.setup); assert.equal(r.body.token, undefined); const b = { setup: r.body.setup, name: 'صاحب براق', email: ' Boss@X.com ', password: 'Strong-771' };
  assert.equal((await api('POST', '/api/auth/desk/setup', { ...b, setup: 'x' })).status, 401); assert.equal((await api('POST', '/api/auth/desk/setup', { ...b, password: '12345678' })).status, 400); assert.equal((await api('POST', '/api/auth/desk/setup', { ...b, email: 'nope' })).body.code, 'BAD_EMAIL');
  const [x, y] = await Promise.all([api('POST', '/api/auth/desk/setup', b), api('POST', '/api/auth/desk/setup', { ...b, email: 'second@x.com' })]); assert.deepEqual([x.status, y.status].sort((p, q) => p - q)[0], 200); assert.equal(D.get<any>('SELECT COUNT(*) n FROM users WHERE is_super = 1')!.n, 1, 'one owner only');
  const o = [x, y].find((z) => z.status === 200)!; assert.equal(o.body.user.isSuper, true); assert.equal((await api('GET', '/api/admin/partners', undefined, o.body.token)).status, 200); assert.equal((await api('POST', '/api/auth/desk/setup', b)).status, 401, 'the form is closed for good');
  D.run('DELETE FROM sessions'); D.run('DELETE FROM users WHERE is_super = 1'); Auth.dropSessionCache(); A = await superAdmin();
});

test('the icon signs the owner in; a ticket works once, within a minute, on this computer only', async () => {
  const t = Desk.deskTicket(); const r = await api('POST', '/api/auth/desk', { ticket: t }); assert.equal(r.status, 200); assert.equal(r.body.user.id, 'adm_super'); assert.equal((await api('GET', '/api/admin/partners', undefined, r.body.token)).status, 200);
  assert.equal((await api('POST', '/api/auth/desk', { ticket: t })).body.code, 'DESK_TICKET'); const g = Desk.deskTicket(); for (const bad of ['', 'x', g.slice(0, -1) + (g.endsWith('0') ? '1' : '0'), g.replace(/^\d{13}/, String(Date.now() + 5))]) assert.equal((await api('POST', '/api/auth/desk', { ticket: bad })).status, 401);
  const real = Date.now; Date.now = () => real() - 61_000; const late = Desk.deskTicket(); Date.now = real; assert.equal((await api('POST', '/api/auth/desk', { ticket: late })).status, 401);
  for (const [name, h] of AWAY) assert.equal((await raw('/api/auth/desk', h, { method: 'POST', body: { ticket: Desk.deskTicket() } })).body.code, 'ADMIN_DESKTOP_ONLY', name);
  const f = join(DIR, 'desk.key'); assert.ok(existsSync(f)); assert.equal(statSync(f).mode & 0o077, 0, 'closed to other accounts of the computer'); assert.equal((await raw('/desk.key', { host: `localhost:${PORT}` })).status, 404); assert.doesNotMatch(JSON.stringify(D.all('SELECT * FROM audit_log')), new RegExp(readFileSync(f, 'utf8')));
});

test('the owner can ask for the password at the icon, and two-step sign-in always does', async () => {
  const s = (await api('POST', '/api/auth/desk', { ticket: Desk.deskTicket() })).body.token; assert.deepEqual((({ here, on, fresh }) => ({ here, on, fresh }))((await api('GET', '/api/auth/desk', undefined, s)).body), { here: true, on: true, fresh: true }); assert.equal((await api('GET', '/api/auth/desk', undefined, A)).body.fresh, false);
  assert.equal((await api('PUT', '/api/auth/desk', { on: false }, s)).status, 200); assert.deepEqual((await api('POST', '/api/auth/desk', { ticket: Desk.deskTicket() })).body, { ok: true, ask: true }); assert.equal((await api('PUT', '/api/auth/desk', { on: true }, s)).body.code, 'PASSWORD_REQUIRED'); assert.equal((await api('PUT', '/api/auth/desk', { on: true, password: 'wrong' }, s)).status, 401); assert.equal((await api('PUT', '/api/auth/desk', { on: true, password: 'Owner-Pass-1' }, s)).status, 200);
  D.run("UPDATE users SET totp_enabled = 1 WHERE id = 'adm_super'"); assert.equal((await api('POST', '/api/auth/desk', { ticket: Desk.deskTicket() })).body.ask, true); D.run("UPDATE users SET totp_enabled = 0 WHERE id = 'adm_super'");
  // an assistant on the same laptop cannot become the owner by signing out and pressing the icon
  const h = await api('POST', '/api/admin/admins', { name: 'مساعد', email: 'helper@x.com', password: 'Helper-771', permissions: { orders: true } }, A); assert.ok(h.status < 300, JSON.stringify(h.body)); const hid = D.get<any>("SELECT id FROM users WHERE email = 'helper@x.com'")!.id; assert.deepEqual((await api('POST', '/api/auth/desk', { ticket: Desk.deskTicket() })).body, { ok: true, ask: true }); assert.equal((await api('PATCH', `/api/admin/admins/${hid}`, { status: 'suspended' }, A)).status, 200); assert.ok((await api('POST', '/api/auth/desk', { ticket: Desk.deskTicket() })).body.token);
  // a forgotten password: straight after the icon a new one may be set; from an ordinary session, or later, the old one is asked for
  assert.equal((await api('POST', '/api/auth/change-password', { password: 'Brand-New-9' }, A)).status, 400); D.run('UPDATE sessions SET created_at = created_at - 1000000 WHERE desk = 1'); assert.equal((await api('POST', '/api/auth/change-password', { password: 'Brand-New-9' }, s)).status, 400); const s2 = (await api('POST', '/api/auth/desk', { ticket: Desk.deskTicket() })).body.token; assert.equal((await api('POST', '/api/auth/change-password', { password: 'Brand-New-9' }, s2)).status, 200);
  A = (await api('POST', '/api/auth/login', { identifier: 'owner@test.local', password: 'Brand-New-9', app: 'admin' })).body.token; assert.ok(A);
});

test('a phone or any other device cannot open, sign in to, or use the admin app, even with a valid session', async () => {
  const p = await partner(A), d = await driver(A), c = await customer(); const auth = (t: string) => ({ authorization: `Bearer ${t}` });
  for (const [name, h] of AWAY) {
    for (const path of ['/admin', '/admin/', '/admin/orders', '/admin/assets/app.js', '/%61dmin/', '//admin/', '/ADMIN/']) { const x = await raw(path, h); assert.equal(x.status, 403, `${name} ${path}`); assert.match(x.text, /data-desktop-only/); }
    assert.equal((await raw('/api/auth/login', h, { method: 'POST', body: { identifier: 'owner@test.local', password: 'Brand-New-9', app: 'admin' } })).body.code, 'ADMIN_DESKTOP_ONLY', name); assert.equal((await raw('/api/auth/forgot', h, { method: 'POST', body: { email: 'owner@test.local', app: 'admin' } })).body.code, 'ADMIN_DESKTOP_ONLY');
    for (const path of ['/api/admin/partners', '/api/admin/stats', '/api/auth/me', '/api/me/notifications', '/api/events?since=0', '/%61pi/admin/partners', '/api/admin/backups/full/x']) assert.equal((await raw(path, { ...h, ...auth(A) })).status, 403, `${name} ${path}`); assert.equal((await raw('/api/admin/partners', h)).status, 403);
    // the other three apps go on as before
    assert.equal((await raw('/api/partner/me', { ...h, ...auth(p.token) })).status, 200, name); assert.equal((await raw('/api/driver/me', { ...h, ...auth(d.token) })).status, 200); assert.equal((await raw('/api/auth/me', { ...h, ...auth(c) })).status, 200); assert.equal((await raw('/api/config', h)).status, 200);
  }
  const ws = (headers: Record<string, string>, t: string) => new Promise<string>((ok) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${t}`, { headers }); w.on('message', (m) => { ok(JSON.parse(String(m)).kind); w.close(); }); w.on('error', () => ok('error')); });
  assert.equal(await ws({ host: `localhost:${PORT}` }, A), 'hello'); assert.equal(await ws({ host: `192.168.1.5:${PORT}` }, A), 'error'); assert.equal(await ws({ host: `192.168.1.5:${PORT}` }, c), 'hello');
  assert.equal((await api('GET', '/api/admin/partners', undefined, A)).status, 200, 'the laptop itself is not affected'); assert.ok(D.get("SELECT 1 FROM audit_log WHERE action = 'access.denied' AND detail = 'لوحة المدير من جهاز آخر'"));
  // the owner's password typed into the customer app on a phone says where it belongs
  assert.match((await raw('/api/auth/login', { host: `192.168.1.5:${PORT}` }, { method: 'POST', body: { identifier: 'owner@test.local', password: 'Brand-New-9', app: 'customer' } })).body.message, /من اللابتوب/);
});

test('on a rented server any computer may manage, phones may not, and the icon has no power', async () => {
  config.adminFrom = 'computers'; try {
    const h = { host: 'buraq.example', 'x-forwarded-for': '5.5.5.5', authorization: `Bearer ${A}` }; const pc = { ...h, 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/130' }, ph = { ...h, 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Mobile' };
    assert.equal((await raw('/api/admin/partners', pc)).status, 200); assert.equal((await raw('/api/admin/partners', ph)).status, 403); assert.equal((await raw('/admin/', ph)).status, 403);
    assert.equal((await raw('/api/auth/desk', { host: `localhost:${PORT}` }, { method: 'POST', body: { ticket: Desk.deskTicket() } })).status, 403);
  } finally { config.adminFrom = 'here'; }
});

test('accounts of every kind are made from the laptop, and the phones get their apps from it', async () => {
  const mk = (b: object) => api('POST', '/api/admin/customers', { name: 'أبو سامر', phone: '0955111222', password: 'Samer-2026', ...b }, A); assert.equal((await mk({})).status, 200); assert.equal((await mk({})).body.code, 'PHONE_EXISTS'); assert.equal((await mk({ phone: '12' })).body.code, 'BAD_PHONE'); assert.equal((await mk({ phone: '0955111223', password: '123' })).status, 400);
  const l = await api('POST', '/api/auth/login', { identifier: '0955111222', password: 'Samer-2026', app: 'customer' }); assert.equal(l.status, 200); assert.equal(l.body.user.isGuest, false); assert.equal((await api('POST', '/api/admin/customers', { name: 'س س', phone: '0955111224', password: 'Samer-2026' }, l.body.token)).status, 403); assert.ok(D.get("SELECT 1 FROM audit_log WHERE action = 'customer.create'"));
  const cid = l.body.user.id; const ed = (b: object) => api('PATCH', `/api/admin/customers/${cid}`, b, A); assert.equal((await ed({ name: 'أبو سامر الحلبي', phone: '0955111299' })).status, 200); assert.equal((await api('GET', '/api/auth/me', undefined, l.body.token)).body.user.phone, '+963955111299'); assert.equal((await ed({ password: 'New-Pass-77' })).status, 200); assert.equal((await api('GET', '/api/auth/me', undefined, l.body.token)).status, 401, 'signed out of the old devices'); assert.equal((await api('POST', '/api/auth/login', { identifier: '0955111299', password: 'New-Pass-77', app: 'customer' })).status, 200); assert.equal((await ed({ status: 'suspended' })).status, 200); assert.equal((await api('POST', '/api/auth/login', { identifier: '0955111299', password: 'New-Pass-77', app: 'customer' })).status, 403); assert.doesNotMatch(JSON.stringify(D.all("SELECT * FROM audit_log WHERE action LIKE 'customer.%'")), /New-Pass-77|Samer-2026/);
  const p = (await api('GET', '/api/admin/phones', undefined, A)).body; assert.deepEqual(p.apps.map((a: any) => a.id), ['customer', 'partner', 'driver']); for (const a of p.addresses) assert.match(a, new RegExp(`^http://\\d+\\.\\d+\\.\\d+\\.\\d+:${PORT}$`));
  const f = await raw('/apk/buraq-customer.apk', { host: `192.168.1.5:${PORT}` }); assert.equal(f.status, 200); assert.equal(f.text.slice(0, 2), 'PK'); for (const x of ['buraq-admin.apk', '..%2f..%2fpackage.json', 'x']) assert.equal((await raw(`/apk/${x}`, { host: `192.168.1.5:${PORT}` })).status, 404, x);
});
