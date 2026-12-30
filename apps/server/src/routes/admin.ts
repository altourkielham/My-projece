import { createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { needAuth, needPerm } from '../app.ts';
import { audit } from '../audit.ts';
import { actorOf, checkPasswordStrength, dropSessionCache, hashPassword, revokeAllSessions } from '../auth.ts';
import { config } from '../config.ts';
import { all, get, run, tx } from '../db.ts';
import { emit, isConnected } from '../realtime.ts';
import { partnerMenu, serializePartner, serializeProduct } from '../lib/catalog.ts';
import * as M from '../lib/manage.ts';
import { OWNER_PERMS } from '../perms.ts';
import { statement } from '../lib/report.ts';
import { orderStats } from '../lib/stats.ts';
import { bad, conflict, HttpError, isEmail, json, normalizePhone, notFound, now, uid } from '../util.ts';
import { mountOffers } from './partner.ts';

const MAGIC: [string, string, (b: Buffer) => boolean][] = [
  ['jpg', 'image', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['png', 'image', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['webp', 'image', (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP'],
  ['gif', 'image', (b) => /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1'))],
  ['mp4', 'video', (b) => b.subarray(4, 8).toString() === 'ftyp'],
];
export const act = (req: FastifyRequest) => actorOf(req.user, req.ip);
/** Every key is required (e.g. manage products AND delete data). */
export const needAll = (...keys: string[]) => ({ preHandler: keys.map((k) => needPerm(k)) });
const ownerPerms = (p: any) => Object.fromEntries(OWNER_PERMS.map((k) => [k, p?.[k] !== false]));

/** Login identity shared by the account-creating screens: e-mail and/or Syrian mobile + password. */
export function identity(role: 'owner' | 'driver' | 'admin' | 'customer', b: { email?: string; phone?: string }, exceptId = '') {
  const email = b.email?.trim() ? b.email.trim().toLowerCase() : null; const phone = b.phone?.trim() ? normalizePhone(b.phone) : null;
  if (email && !isEmail(email)) throw bad('BAD_EMAIL', 'بريد إلكتروني غير صالح'); if (b.phone?.trim() && !phone) throw bad('BAD_PHONE', 'رقم الهاتف غير صالح');
  if (email && get('SELECT 1 FROM users WHERE email = ? AND role = ? AND id != ?', email, role, exceptId)) throw conflict('EMAIL_EXISTS', 'البريد مستخدم مسبقاً');
  if (phone && get('SELECT 1 FROM users WHERE phone = ? AND role = ? AND id != ?', phone, role, exceptId)) throw conflict('PHONE_EXISTS', 'الرقم مستخدم مسبقاً');
  return { email, phone };
}

export function registerAdmin(app: FastifyInstance) {
  // ----- uploads (images/video are checked by content, not by name) -----
  app.post('/api/uploads', { bodyLimit: 12 * 1024 * 1024, preHandler: needAuth('owner', 'admin') }, async (req) => {
    const b = z.object({ dataUrl: z.string().max(11_000_000) }).parse(req.body); const m = /^data:[\w/+.-]+;base64,(.+)$/s.exec(b.dataUrl); if (!m) throw bad('BAD_FILE', 'ملف غير صالح');
    const buf = Buffer.from(m[1], 'base64'); const t = MAGIC.find((x) => x[2](buf)); if (!t) throw bad('BAD_FILE_TYPE', 'الأنواع المسموحة: JPG وPNG وWebP وGIF وMP4');
    if (t[1] === 'image' && buf.length > 5_000_000) throw new HttpError(413, 'TOO_LARGE', 'الصورة أكبر من 5MB');
    const name = `${createHash('sha256').update(buf).digest('hex').slice(0, 24)}.${t[0]}`; const f = join(config.uploadsDir, name); if (!existsSync(f)) writeFileSync(f, buf);
    return { ok: true, url: `/uploads/${name}`, bytes: buf.length };
  });

  // ----- partners -----
  const stores = needAll('stores'); const may = (req: FastifyRequest, ...k: string[]) => req.user!.isSuper || k.some((x) => req.user!.permissions[x]);
  const ownerOf = (id: string) => { const u = get<any>("SELECT id, name, email, phone, status, permissions, last_login_at, last_seen_at FROM users WHERE partner_id = ? AND role = 'owner' ORDER BY created_at LIMIT 1", id); return u ? { id: u.id, name: u.name, email: u.email, phone: u.phone, status: u.status, permissions: ownerPerms(json(u.permissions, {})), lastLoginAt: u.last_login_at, lastSeenAt: u.last_seen_at, connected: isConnected(u.id) } : null; };
  app.get('/api/admin/partners', { preHandler: needPerm('stores', 'products', 'orders', 'layouts', 'offers', 'stats', 'drivers') }, async (req) => {
    const q = z.object({ q: z.string().max(60).optional(), kind: z.string().optional(), status: z.string().optional(), limit: z.coerce.number().int().min(1).max(500).default(100), offset: z.coerce.number().int().min(0).max(1e9).default(0) }).parse(req.query);
    const w = ['1=1']; const p: any[] = []; if (q.q) { w.push('(name LIKE ? OR phone LIKE ?)'); p.push(`%${q.q}%`, `%${q.q}%`); } if (q.kind) { w.push('kind = ?'); p.push(q.kind); } if (q.status) { w.push('status = ?'); p.push(q.status); }
    const total = get<any>(`SELECT COUNT(*) AS c FROM partners WHERE ${w.join(' AND ')}`, ...p)!.c;
    return { ok: true, total, partners: all<any>(`SELECT * FROM partners WHERE ${w.join(' AND ')} ORDER BY sort_order, name LIMIT ? OFFSET ?`, ...p, q.limit, q.offset).map((r) => ({ ...serializePartner(r, { admin: true }), owner: may(req, 'stores') ? ownerOf(r.id) : null })) };
  });
  /** Every store, for pick lists: only what a list shows, so there is no limit on their number. */
  app.get('/api/admin/partners/names', { preHandler: needPerm('stores', 'products', 'orders', 'layouts', 'offers', 'stats', 'drivers', 'customers') }, async () => ({ ok: true, partners: all<any>('SELECT id, name, kind, logo, color, status, parent_id AS parentId FROM partners ORDER BY sort_order, name') }));
  app.get('/api/admin/partners/:id', { preHandler: needPerm('stores', 'products') }, async (req) => {
    const id = (req.params as any).id; const r = M.getPartnerRow(id);
    return { ok: true, partner: serializePartner(r, { admin: true }), owner: may(req, 'stores') ? ownerOf(id) : null, ...partnerMenu(id, true), ...(may(req, 'stores', 'stats') ? { stats: orderStats(0, now() + 1, id), statement: statement(id) } : { stats: null, statement: null }), branches: all<any>('SELECT * FROM partners WHERE parent_id = ?', id).map((x) => serializePartner(x, { admin: true })) };
  });
  const ownerBody = z.object({ name: z.string().min(1).max(80), email: z.string().optional(), phone: z.string().optional(), password: z.string(), permissions: z.record(z.string(), z.boolean()).optional() });
  function insertOwner(req: FastifyRequest, partnerId: string, o: z.infer<typeof ownerBody>, ident: { email: string | null; phone: string | null }, hash: string) {
    const uidv = uid('own'); run("INSERT INTO users (id, role, email, phone, phone_verified, email_verified, password_hash, name, permissions, partner_id, created_at, created_by) VALUES (?, 'owner', ?, ?, 1, 1, ?, ?, ?, ?, ?, ?)", uidv, ident.email, ident.phone, hash, o.name, JSON.stringify(ownerPerms(o.permissions)), partnerId, now(), req.user!.id);
    run('UPDATE partners SET owner_user_id = ? WHERE id = ?', uidv, partnerId); audit(act(req), { action: 'owner.create', entity: 'user', entityId: uidv, partnerId, after: { name: o.name, email: ident.email, phone: ident.phone } }); return uidv;
  }
  const prepOwner = async (o: z.infer<typeof ownerBody>) => { const i = identity('owner', o); if (!i.email && !i.phone) throw bad('IDENTITY_REQUIRED', 'أدخل بريداً أو رقم هاتف لصاحب المتجر'); checkPasswordStrength(o.password, { staff: true, not: [i.email, i.phone] }); return { i, hash: await hashPassword(o.password) }; };
  /** Create a partner, ready-made categories and (optionally) the owner's account in one atomic step. */
  app.post('/api/admin/partners', stores, async (req) => {
    const { owner, categories, ...data } = z.object({ owner: ownerBody.optional(), categories: z.array(z.string().min(1).max(60)).max(30).optional() }).passthrough().parse(req.body);
    const o = owner ? await prepOwner(owner) : null;
    return tx(() => { const p = M.createPartner(act(req), data as any); (categories ?? []).forEach((name, i) => M.createCategory(act(req), p.id, { name, order: i })); if (owner && o) insertOwner(req, p.id, owner, o.i, o.hash); return { ok: true, partner: p, owner: ownerOf(p.id) }; });
  });
  app.patch('/api/admin/partners/:id', stores, async (req) => ({ ok: true, partner: M.updatePartner(act(req), (req.params as any).id, req.body) }));
  app.delete('/api/admin/partners/:id', needAll('stores', 'delete_data'), async (req) => { const owners = all<any>('SELECT id FROM users WHERE partner_id = ?', (req.params as any).id); M.deletePartner(act(req), (req.params as any).id); owners.forEach((o) => revokeAllSessions(o.id)); return { ok: true }; });
  app.post('/api/admin/partners/:id/owner', stores, async (req) => { const id = (req.params as any).id; M.getPartnerRow(id); if (ownerOf(id)) throw conflict('OWNER_EXISTS', 'للمتجر حساب مالك بالفعل'); const b = ownerBody.parse(req.body); const o = await prepOwner(b); insertOwner(req, id, b, o.i, o.hash); return { ok: true, owner: ownerOf(id) }; });
  app.patch('/api/admin/partners/:id/owner', stores, async (req) => {
    const id = (req.params as any).id; const cur = ownerOf(id); if (!cur) throw notFound('OWNER_NOT_FOUND');
    const b = z.object({ name: z.string().min(1).max(80).optional(), email: z.string().optional(), phone: z.string().optional(), password: z.string().optional(), permissions: z.record(z.string(), z.boolean()).optional(), status: z.enum(['active', 'suspended']).optional() }).parse(req.body);
    const i = identity('owner', b, cur.id); if (b.password) checkPasswordStrength(b.password, { staff: true, not: [i.email, i.phone] }); const hash = b.password ? await hashPassword(b.password) : null;
    run('UPDATE users SET name = COALESCE(?, name), email = COALESCE(?, email), phone = COALESCE(?, phone), password_hash = COALESCE(?, password_hash), permissions = COALESCE(?, permissions), status = COALESCE(?, status) WHERE id = ?', b.name ?? null, i.email, i.phone, hash, b.permissions ? JSON.stringify(ownerPerms({ ...cur.permissions, ...b.permissions })) : null, b.status ?? null, cur.id);
    if (hash || b.status === 'suspended') revokeAllSessions(cur.id); else dropSessionCache();
    audit(act(req), { action: 'owner.update', entity: 'user', entityId: cur.id, partnerId: id, before: { name: cur.name, permissions: cur.permissions, status: cur.status }, after: { name: b.name, permissions: b.permissions, status: b.status, credentialsChanged: !!hash } });
    return { ok: true, owner: ownerOf(id) };
  });
  app.post('/api/admin/partners/reorder', stores, async (req) => { const b = z.object({ ids: z.array(z.string()).max(50_000) }).parse(req.body); tx(() => b.ids.forEach((id, i) => run('UPDATE partners SET sort_order = ? WHERE id = ?', i, id))); audit(act(req), { action: 'partner.reorder', entity: 'partner', after: { count: b.ids.length } }); emit({ type: 'public.catalog', payload: { what: 'order' } }); return { ok: true }; });

  // ----- catalogue of every partner -----
  const prod = needAll('products'); const prodDel = needAll('products', 'delete_data');
  app.get('/api/admin/products', prod, async (req) => {
    const q = z.object({ q: z.string().max(60).optional(), partnerId: z.string().optional(), categoryId: z.string().optional(), filter: z.enum(['all', 'hidden', 'unavailable', 'discounted', 'featured', 'low']).default('all'), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).max(1e9).default(0) }).parse(req.query);
    const w = ['1=1']; const p: any[] = []; if (q.q) { w.push('p.name LIKE ?'); p.push(`%${q.q}%`); } if (q.partnerId) { w.push('p.partner_id = ?'); p.push(q.partnerId); } if (q.categoryId) { w.push('p.category_id = ?'); p.push(q.categoryId); }
    const f = { all: '', hidden: 'p.hidden = 1', unavailable: 'p.available = 0', discounted: "(p.discount_price IS NOT NULL OR p.sizes LIKE '%\"salePrice\":_%' AND p.sizes NOT LIKE '%\"salePrice\":null%')", featured: 'p.featured = 1', low: 'p.stock IS NOT NULL AND p.stock <= 5' }[q.filter]; if (f) w.push(f);
    const total = get<any>(`SELECT COUNT(*) AS c FROM products p WHERE ${w.join(' AND ')}`, ...p)!.c;
    return { ok: true, total, products: all<any>(`SELECT p.*, pa.name AS partner_name, c.name AS category_name FROM products p JOIN partners pa ON pa.id = p.partner_id LEFT JOIN categories c ON c.id = p.category_id WHERE ${w.join(' AND ')} ORDER BY pa.name, p.sort_order LIMIT ? OFFSET ?`, ...p, q.limit, q.offset).map((r) => ({ ...serializeProduct(r), partnerName: r.partner_name, categoryName: r.category_name })) };
  });
  app.post('/api/admin/partners/:id/products', prod, async (req) => ({ ok: true, product: M.createProduct(act(req), (req.params as any).id, req.body) }));
  app.put('/api/admin/products/:id', prod, async (req) => { const { expectedUpdatedAt, ...d } = (req.body ?? {}) as any; return { ok: true, product: M.updateProduct(act(req), (req.params as any).id, d, undefined, expectedUpdatedAt) }; });
  app.delete('/api/admin/products/:id', prodDel, async (req) => { M.deleteProduct(act(req), (req.params as any).id); return { ok: true }; });
  app.post('/api/admin/products/:id/clone', prod, async (req) => ({ ok: true, product: M.cloneProduct(act(req), (req.params as any).id) }));
  app.post('/api/admin/products/bulk-price', prod, async (req) => ({ ok: true, ...M.bulkPrice(act(req), req.body) }));
  app.post('/api/admin/products/reorder', prod, async (req) => { const b = z.object({ ids: z.array(z.string()).max(5000) }).parse(req.body); tx(() => b.ids.forEach((id, i) => run('UPDATE products SET sort_order = ? WHERE id = ?', i, id))); const pid = b.ids[0] ? get<any>('SELECT partner_id FROM products WHERE id = ?', b.ids[0])?.partner_id : null; audit(act(req), { action: 'product.reorder', entity: 'product', partnerId: pid, after: { count: b.ids.length } }); if (pid) M.catalogChanged(pid, 'order'); return { ok: true }; });
  app.post('/api/admin/partners/:id/categories', prod, async (req) => ({ ok: true, category: M.createCategory(act(req), (req.params as any).id, req.body) }));
  app.post('/api/admin/categories/reorder', prod, async (req) => { M.reorderCategories(act(req), z.object({ ids: z.array(z.string()).max(500) }).parse(req.body).ids); return { ok: true }; });
  app.put('/api/admin/categories/:id', prod, async (req) => ({ ok: true, category: M.updateCategory(act(req), (req.params as any).id, req.body) }));
  app.delete('/api/admin/categories/:id', prodDel, async (req) => { M.deleteCategory(act(req), (req.params as any).id); return { ok: true }; });
  mountOffers(app, '/api/admin', needAll('offers'), (req) => z.string().max(60).optional().parse((req.query as any)?.partnerId) || null);
}
