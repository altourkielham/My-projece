import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { needAuth } from '../app.ts';
import { audit } from '../audit.ts';
import { actorOf } from '../auth.ts';
import { all, get, run, tx } from '../db.ts';
import { emit } from '../realtime.ts';
import { partnerMenu, serializePartner } from '../lib/catalog.ts';
import * as M from '../lib/manage.ts';
import { ORDER_SELECT, orderView, serializeOrder, transition, type OrderStatus } from '../lib/orders.ts';
import { receiveCash, storeCash } from '../lib/cash.ts';
import { alertAdmins, startsRun } from '../lib/notices.ts';
import { ordersSheet, periodSheet, periods, settlementsSheet, statement, totals } from '../lib/report.ts';
import { breakdowns, orderStats } from '../lib/stats.ts';
import { xlsx } from '../lib/xlsx.ts';
import { HttpError, bad, conflict, forbidden, notFound, now, uid } from '../util.ts';

const offerFields = z.object({ title: z.string().min(1).max(80), description: z.string().max(300).default(''), image: z.string().max(2000).default(''), active: z.boolean().default(true), endsAt: z.string().max(10).default('') });
const couponFields = z.object({ code: z.string().min(2).max(30).regex(/^\S+$/), type: z.enum(['percent', 'fixed']), value: z.number().int().min(1), minOrder: z.number().int().min(0).default(0), active: z.boolean().default(true), maxUses: z.number().int().min(0).max(1e9).default(0), perUser: z.number().int().min(0).max(1000).default(0), endsAt: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''), newOnly: z.boolean().default(false), shown: z.boolean().default(false) });
const okPercent = (d: { type: string; value: number }) => { if (d.type === 'percent' && d.value > 100) throw bad('BAD_PERCENT', 'النسبة لا تتجاوز 100%'); };
const offerRow = (r: any) => ({ id: r.id, partnerId: r.partner_id, title: r.title, description: r.description, image: r.image, active: !!r.active, endsAt: r.ends_at ?? '' });
const couponRow = (r: any) => ({ id: r.id, partnerId: r.partner_id, code: r.code, type: r.type, value: r.value, minOrder: r.min_order, active: !!r.active, uses: r.uses, maxUses: r.max_uses, perUser: r.per_user, endsAt: r.ends_at, newOnly: !!r.new_only, shown: !!r.shown });

/** Offer & coupon endpoints, mounted for partners (own scope) and admins (any scope, null = platform-wide). */
export function mountOffers(app: FastifyInstance, base: string, guard: any, scope: (req: FastifyRequest) => string | null) {
  const own = (table: string, req: FastifyRequest) => { const r = get<any>(`SELECT * FROM ${table} WHERE id = ?`, (req.params as any).id); if (!r || (req.user!.role === 'owner' && r.partner_id !== scope(req))) throw notFound(); return r; };
  const done = (req: FastifyRequest, action: string, entity: string, id: string, pid: string | null, before: unknown, after: unknown) => { audit(actorOf(req.user, req.ip), { action, entity, entityId: id, partnerId: pid, before, after }); emit({ type: 'public.catalog', partnerId: pid, payload: { partnerId: pid, what: entity } }); };
  app.get(`${base}/offers`, guard, async (req) => { const p = scope(req); return { ok: true, offers: (p ? all<any>('SELECT * FROM offers WHERE partner_id = ? ORDER BY sort_order', p) : all<any>('SELECT * FROM offers ORDER BY sort_order')).map(offerRow), coupons: (p ? all<any>('SELECT * FROM coupons WHERE partner_id = ?', p) : all<any>('SELECT * FROM coupons')).map(couponRow) }; });
  app.post(`${base}/offers`, guard, async (req) => { const d = offerFields.parse(req.body); const id = uid('off'); const p = scope(req); run('INSERT INTO offers (id, partner_id, title, description, image, active, ends_at) VALUES (?,?,?,?,?,?,?)', id, p, d.title, d.description, d.image, d.active ? 1 : 0, d.endsAt); done(req, 'offer.create', 'offer', id, p, undefined, d); return { ok: true, id }; });
  app.put(`${base}/offers/:id`, guard, async (req) => { const r = own('offers', req); const d = offerFields.parse(req.body); run('UPDATE offers SET title=?, description=?, image=?, active=?, ends_at=? WHERE id=?', d.title, d.description, d.image, d.active ? 1 : 0, d.endsAt, r.id); done(req, 'offer.update', 'offer', r.id, r.partner_id, offerRow(r), d); return { ok: true }; });
  app.delete(`${base}/offers/:id`, guard, async (req) => { const r = own('offers', req); run('DELETE FROM offers WHERE id = ?', r.id); done(req, 'offer.delete', 'offer', r.id, r.partner_id, offerRow(r), undefined); return { ok: true }; });
  app.post(`${base}/coupons`, guard, async (req) => { const d = couponFields.parse(req.body); okPercent(d); if (get('SELECT 1 FROM coupons WHERE code = ?', d.code)) throw conflict('COUPON_EXISTS', 'الرمز مستخدم'); const id = uid('cpn'); const p = scope(req); run('INSERT INTO coupons (id, code, partner_id, type, value, min_order, active, max_uses, per_user, ends_at, new_only, shown) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', id, d.code, p, d.type, d.value, d.minOrder, d.active ? 1 : 0, d.maxUses, d.perUser, d.endsAt, d.newOnly ? 1 : 0, d.shown ? 1 : 0); done(req, 'coupon.create', 'coupon', id, p, undefined, { type: d.type, value: d.value }); return { ok: true, id }; });
  app.put(`${base}/coupons/:id`, guard, async (req) => { const r = own('coupons', req); const d = couponFields.parse({ ...couponRow(r), ...(req.body as object) }); okPercent(d); if (get('SELECT 1 FROM coupons WHERE code = ? AND id != ?', d.code, r.id)) throw conflict('COUPON_EXISTS'); run('UPDATE coupons SET code=?, type=?, value=?, min_order=?, active=?, max_uses=?, per_user=?, ends_at=?, new_only=?, shown=? WHERE id=?', d.code, d.type, d.value, d.minOrder, d.active ? 1 : 0, d.maxUses, d.perUser, d.endsAt, d.newOnly ? 1 : 0, d.shown ? 1 : 0, r.id); done(req, 'coupon.update', 'coupon', r.id, r.partner_id, { type: r.type, value: r.value }, { type: d.type, value: d.value }); return { ok: true }; });
  app.delete(`${base}/coupons/:id`, guard, async (req) => { const r = own('coupons', req); run('DELETE FROM coupons WHERE id = ?', r.id); done(req, 'coupon.delete', 'coupon', r.id, r.partner_id, { type: r.type, value: r.value }, undefined); return { ok: true }; });
}

export function registerPartner(app: FastifyInstance) {
  const base = '/api/partner';
  const pid = (req: FastifyRequest) => { const p = req.user!.partnerId; if (!p) throw forbidden('NO_PARTNER', 'لا يوجد نشاط مرتبط بحسابك'); return p; };
  const guard = (perm?: string) => ({ preHandler: async (req: FastifyRequest) => { await needAuth('owner')(req); if (req.method !== 'GET' && !/\/(orders\/[^/]+\/status|support)$/.test(req.url.split('?')[0]) && get<any>('SELECT status FROM partners WHERE id = ?', req.user!.partnerId)?.status === 'suspended') throw forbidden('PARTNER_SUSPENDED', 'نشاطك معلّق من الإدارة. يمكنك إنهاء الطلبات الجارية ومراسلة الإدارة فقط'); if (perm && req.user!.permissions[perm] === false) throw forbidden('PERMISSION_DENIED', 'هذه الصلاحية غير مفعّلة لحسابك'); } });
  const act = (req: FastifyRequest) => actorOf(req.user, req.ip); const money = (req: FastifyRequest) => ({ finance: req.user!.permissions.finance !== false });

  app.get(`${base}/me`, guard(), async (req) => { const id = pid(req); return { ok: true, partner: serializePartner(M.getPartnerRow(id)), ...partnerMenu(id, true), permissions: req.user!.permissions }; });
  app.patch(`${base}/me`, guard(), async (req) => {
    const allowed = M.partnerFields.pick({ name: true, description: true, logo: true, cover: true, color: true, color2: true, phone: true, address: true, lat: true, lng: true, minOrder: true, deliveryFee: true, freeFrom: true, manualOpen: true, acceptingOrders: true, hours: true, holidays: true, zones: true, prepMinutes: true }).strict().parse(req.body);
    if (['hours', 'holidays', 'prepMinutes'].some((k) => k in allowed) && req.user!.permissions.hours === false) throw forbidden('PERMISSION_DENIED');
    return { ok: true, partner: serializePartner(M.getPartnerRow((M.updatePartner(act(req), pid(req), allowed)).id)) };
  });

  app.post(`${base}/categories`, guard('products'), async (req) => ({ ok: true, category: M.createCategory(act(req), pid(req), req.body) }));
  app.post(`${base}/categories/reorder`, guard('products'), async (req) => { M.reorderCategories(act(req), z.object({ ids: z.array(z.string()).max(500) }).parse(req.body).ids, pid(req)); return { ok: true }; });
  app.put(`${base}/categories/:id`, guard('products'), async (req) => ({ ok: true, category: M.updateCategory(act(req), (req.params as any).id, req.body, pid(req)) }));
  app.delete(`${base}/categories/:id`, guard('products'), async (req) => { M.deleteCategory(act(req), (req.params as any).id, pid(req)); return { ok: true }; });
  app.post(`${base}/products`, guard('products'), async (req) => ({ ok: true, product: M.createProduct(act(req), pid(req), req.body) }));
  app.put(`${base}/products/:id`, guard('products'), async (req) => { const { expectedUpdatedAt, ...d } = (req.body ?? {}) as any; return { ok: true, product: M.updateProduct(act(req), (req.params as any).id, d, pid(req), expectedUpdatedAt) }; });
  app.delete(`${base}/products/:id`, guard('products'), async (req) => { M.deleteProduct(act(req), (req.params as any).id, pid(req)); return { ok: true }; });
  app.post(`${base}/products/:id/clone`, guard('products'), async (req) => ({ ok: true, product: M.cloneProduct(act(req), (req.params as any).id, pid(req)) }));
  app.post(`${base}/products/bulk-price`, guard('products'), async (req) => ({ ok: true, ...M.bulkPrice(act(req), req.body, pid(req)) }));
  app.post(`${base}/products/reorder`, guard('products'), async (req) => { const b = z.object({ ids: z.array(z.string()).max(5000) }).parse(req.body); const p = pid(req); tx(() => b.ids.forEach((x, i) => run('UPDATE products SET sort_order = ? WHERE id = ? AND partner_id = ?', i, x, p))); audit(act(req), { action: 'product.reorder', entity: 'product', partnerId: p, after: { count: b.ids.length } }); M.catalogChanged(p, 'order'); return { ok: true }; });
  mountOffers(app, base, guard('offers'), (req) => pid(req));
  // cash of this store's orders that drivers still carry
  app.get(`${base}/driver-cash`, guard(), async (req) => ({ ok: true, drivers: storeCash(pid(req)) }));
  app.post(`${base}/driver-cash/:id`, guard(), async (req) => { const b = z.object({ orders: z.array(z.string()).min(1).max(5000) }).parse(req.body); return { ok: true, ...receiveCash(act(req), (req.params as any).id, b.orders, pid(req)) }; });

  // ----- orders -----
  app.get(`${base}/orders`, guard(), async (req) => {
    const q = z.object({ status: z.string().optional(), limit: z.coerce.number().int().min(1).max(200).default(100), offset: z.coerce.number().int().min(0).max(1e9).default(0) }).parse(req.query);
    const st = (q.status ?? '').split(',').filter(Boolean); const id = pid(req);
    const rows = all<any>(`${ORDER_SELECT} WHERE o.partner_id = ? AND o.status != 'pending_admin' ${st.length ? `AND o.status IN (${st.map(() => '?').join(',')})` : ''} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`, id, ...st, q.limit, q.offset);
    return { ok: true, orders: rows.map((r) => serializeOrder(r, money(req))), counts: Object.fromEntries(all<any>("SELECT status, COUNT(*) AS c FROM orders WHERE partner_id = ? AND status != 'pending_admin' GROUP BY status", id).map((r) => [r.status, r.c])) };
  });
  const mine = (req: FastifyRequest) => { const r = get<any>("SELECT * FROM orders WHERE id = ? AND partner_id = ? AND status != 'pending_admin'", (req.params as any).id, pid(req)); if (!r) throw notFound('ORDER_NOT_FOUND'); return r; };
  app.get(`${base}/orders/:id`, guard(), async (req) => { const o = mine(req); return { ok: true, order: orderView(o.id, money(req)) }; });
  app.post(`${base}/orders/:id/status`, guard(), async (req) => {
    const o = mine(req); const b = z.object({ to: z.enum(['accepted', 'rejected', 'preparing', 'ready', 'completed', 'cancelled']), prepMinutes: z.number().int().min(1).max(600).optional(), reason: z.string().max(200).optional() }).parse(req.body);
    if (['rejected', 'cancelled'].includes(b.to) && !b.reason?.trim()) throw bad('REASON_REQUIRED', 'اكتب السبب');
    if (b.to === 'completed') { const d = get<any>('SELECT driver_id FROM deliveries WHERE order_id = ?', o.id); if (d?.driver_id) throw conflict('DRIVER_ASSIGNED', 'السائق هو من يؤكد التسليم'); }
    if (o.status === 'out_for_delivery') throw conflict('WITH_DRIVER', 'الطلب مع السائق');
    transition(o.id, b.to as OrderStatus, act(req), { prepMinutes: b.prepMinutes, reason: b.reason }); return { ok: true, order: orderView(o.id, money(req)) };
  });

  // ----- numbers -----
  app.get(`${base}/stats`, guard(), async (req) => { const q = z.object({ from: z.coerce.number().default(0), to: z.coerce.number().default(0) }).parse(req.query); const to = q.to || now() + 1; const from = q.from || to - 30 * 86_400_000; return { ok: true, stats: orderStats(from, to, pid(req)), ...breakdowns(from, to, pid(req)) }; });
  /** Daily or monthly report. Commission and net only for accounts allowed to see money. */
  const report = (req: FastifyRequest) => { const q = z.object({ from: z.coerce.number().default(0), to: z.coerce.number().default(0), by: z.enum(['day', 'month']).default('day') }).parse(req.query); const to = q.to || now() + 1; return { from: q.from || to - 30 * 86_400_000, to, by: q.by }; };
  const strip = <T extends { commission: number; net: number }>(req: FastifyRequest, r: T) => { if (money(req).finance) return r; const { commission: _c, net: _n, ...rest } = r; return rest; };
  app.get(`${base}/report`, guard(), async (req) => { const { from, to, by } = report(req); return { ok: true, rows: periods(from, to, by, pid(req)).map((r) => strip(req, r)), totals: strip(req, totals(from, to, pid(req))) }; });
  app.get(`${base}/report/export`, guard(), async (req, reply) => {
    const { from, to } = report(req); const p = pid(req); const m = money(req).finance; audit(act(req), { action: 'export.report', partnerId: p });
    return xlsx(reply, 'report', [periodSheet('يومي', periods(from, to, 'day', p), m), periodSheet('شهري', periods(from, to, 'month', p), m), ordersSheet(from, to, p, m), ...(m ? [settlementsSheet(p)] : [])]);
  });
  app.get(`${base}/statement`, guard('finance'), async (req) => ({ ok: true, statement: statement(pid(req)), payouts: all('SELECT id, amount, note, at FROM payouts WHERE partner_id = ? ORDER BY at DESC LIMIT 100', pid(req)) }));
  app.get(`${base}/support`, guard(), async (req) => ({ ok: true, messages: all('SELECT id, from_role AS "from", from_name AS fromName, text, at FROM messages WHERE thread = ? ORDER BY at', `rest:${pid(req)}`) }));
  app.post(`${base}/support`, guard(), async (req) => { const b = z.object({ text: z.string().min(1).max(500) }).parse(req.body); const first = startsRun(`rest:${pid(req)}`, 'restaurant'); alertAdmins('stores', { title: `رسالة من ${M.getPartnerRow(pid(req)).name}`, body: b.text, url: '/messages', tag: `chat-rest:${pid(req)}` }, first); run('INSERT INTO messages (id, thread, from_role, from_name, text, at) VALUES (?,?,?,?,?,?)', uid('msg'), `rest:${pid(req)}`, 'restaurant', req.user!.name, b.text, now()); emit({ type: 'support.message', partnerId: pid(req), payload: { thread: `rest:${pid(req)}`, from: 'restaurant' } }); return { ok: true }; });
}
export { HttpError };
