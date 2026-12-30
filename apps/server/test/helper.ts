import { mkdtempSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'buraq-test-'));
Object.assign(process.env, { BURAQ_DB: join(dir, 't.db'), BURAQ_UPLOADS: join(dir, 'up'), BURAQ_BACKUPS: join(dir, 'bk'), BURAQ_DEV_OUTBOX: '1', BURAQ_SCRYPT_N: '1024', NODE_ENV: 'test' });
export const DIR = dir;
const { start } = await import('../src/index.ts');
export const D = await import('../src/db.ts');
export const Auth = await import('../src/auth.ts');
/** A port the system says is free: test files run side by side. */
export const PORT = await new Promise<number>((done) => { const s = createServer().listen(0, () => { const p = (s.address() as AddressInfo).port; s.close(() => done(p)); }); }); export const URL_ = `http://127.0.0.1:${PORT}`;
let srv: Awaited<ReturnType<typeof start>>;
export const boot = async () => { srv = await start(PORT); }; export const shutdown = async () => { await srv.stop(); };
export async function api(method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
  const r = await fetch(URL_ + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || ''; return { status: r.status, body: ct.includes('json') ? await r.json() as any : Buffer.from(await r.arrayBuffer()) as any };
}
export async function superAdmin() {
  D.run("INSERT INTO users (id, role, email, password_hash, name, is_super, created_at) VALUES ('adm_super','admin','owner@test.local',?,'المالك',1,?)", await Auth.hashPassword('Owner-Pass-1'), Date.now());
  return (await api('POST', '/api/auth/login', { identifier: 'owner@test.local', password: 'Owner-Pass-1', app: 'admin' })).body.token as string;
}
let n = 0;
export async function customer(name = 'زبون') { n++; const phone = `09${String(30000000 + n)}`; const r = await api('POST', '/api/auth/register', { email: `c${n}@test.local`, password: 'Customer-1', name, phone }); return r.body.token as string; }
const allDay = Array.from({ length: 7 }, () => ({ open: true, from: '00:00', to: '23:59' }));
export async function partner(admin: string, over: any = {}) {
  n++; const phone = `09${String(40000000 + n)}`;
  const r = await api('POST', '/api/admin/partners', { kind: 'restaurant', name: `متجر ${n}`, hours: allDay, categories: ['عام'], owner: { name: 'صاحب', phone, password: 'Partner-1x' }, ...over }, admin);
  if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  const login = await api('POST', '/api/auth/login', { identifier: phone, password: 'Partner-1x', app: 'partner' }); return { id: r.body.partner.id as string, token: login.body.token as string, ownerId: r.body.owner.id };
}
export const product = async (admin: string, pid: string, over: any = {}) => (await api('POST', `/api/admin/partners/${pid}/products`, { name: 'منتج', price: 10000, ...over }, admin)).body.product;
export async function driver(admin: string, online = true) { n++; const phone = `09${String(50000000 + n)}`; const r = await api('POST', '/api/admin/drivers', { name: `سائق ${n}`, phone, password: 'Driver-1x' }, admin); const l = await api('POST', '/api/auth/login', { identifier: phone, password: 'Driver-1x', app: 'driver' }); if (online) await api('POST', '/api/driver/online', { online: true }, l.body.token); return { id: r.body.driver.id as string, token: l.body.token as string }; }
export const order = (tok: string, pid: string, prod: any, over: any = {}, key = `k-${Math.random()}`) => api('POST', '/api/orders', { partnerId: pid, lines: [{ productId: prod.id, qty: 1 }], address: 'دمشق، المزة', paymentMethodId: 'pm_cash', ...over }, tok, key ? { 'idempotency-key': key } : {});
