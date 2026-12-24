import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { needAuth } from '../app.ts';
import { actorOf } from '../auth.ts';
import { audit } from '../audit.ts';
import { all, get, run } from '../db.ts';
import { ORDER_SELECT, appendItems, customerCancel, editWindowLeft, cancelWindowLeft, placeOrder, serializeOrder } from '../lib/orders.ts';
import { bad, conflict, notFound, now, uid } from '../util.ts';
import { eventsSince, lastEventId } from '../realtime.ts';
import { emit } from '../realtime.ts';
import { getSettings } from '../lib/settings.ts';

const line = z.object({ productId: z.string(), sizeId: z.string().nullable().optional(), optionIds: z.array(z.string()).max(40).optional(), qty: z.number().int().min(1).max(99), note: z.string().max(200).optional() });

export function registerCustomer(app: FastifyInstance) {
  const auth = { preHandler: needAuth('customer') };

  // ----- orders -----
  app.post('/api/orders', auth, async (req, reply) => {
    const b = z.object({ partnerId: z.string(), lines: z.array(line).min(1).max(80), address: z.string().min(3).max(300), addressLat: z.number().nullable().optional(), addressLng: z.number().nullable().optional(), zone: z.string().max(60).optional(), paymentMethodId: z.string(), note: z.string().max(300).optional(), couponCode: z.string().max(40).optional(), expectedTotal: z.number().optional() }).parse(req.body);
    const key = String(req.headers['idempotency-key'] || '').slice(0, 80) || undefined;
    const r = placeOrder(req.user!, { ...b, lines: b.lines as any, idempotencyKey: key });
    return reply.status(r.replayed ? 200 : 201).send({ ok: true, replayed: r.replayed, order: r.order });
  });
  app.get('/api/orders', auth, async (req) => {
    const q = z.object({ active: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1e9).default(0) }).parse(req.query);
    const where = q.active === '1' ? "AND o.status IN ('pending_admin','new','accepted','preparing','ready','out_for_delivery')" : q.active === '0' ? "AND o.status IN ('completed','rejected','cancelled')" : '';
    return { ok: true, orders: all<any>(`${ORDER_SELECT} WHERE o.customer_id = ? ${where} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`, req.user!.id, q.limit, q.offset).map((r) => serializeOrder(r)) };
  });
  app.get('/api/orders/:id', auth, async (req) => {
    const r = get<any>(`${ORDER_SELECT} WHERE o.id = ? AND o.customer_id = ?`, (req.params as any).id, req.user!.id); if (!r) throw notFound('ORDER_NOT_FOUND');
    const raw = get<any>('SELECT * FROM orders WHERE id = ?', r.id);
    const drv = r.driver_id ? get<any>('SELECT lat, lng, last_location_at FROM drivers WHERE user_id = ?', r.driver_id) : null;
    return { ok: true, order: serializeOrder(r, { timeline: true }), cancelLeftMs: Math.max(0, cancelWindowLeft(raw)), editLeftMs: Math.max(0, editWindowLeft(raw)), driverLocation: drv && ['assigned', 'picked_up'].includes(r.delivery_status) ? { lat: drv.lat, lng: drv.lng, at: drv.last_location_at } : null };
  });
  app.post('/api/orders/:id/cancel', auth, async (req) => { const b = z.object({ reason: z.string().max(200).optional() }).parse(req.body ?? {}); return { ok: true, order: customerCancel(req.user!, (req.params as any).id, b.reason ?? '') }; });
  app.post('/api/orders/:id/items', auth, async (req) => { const b = z.object({ lines: z.array(line).min(1).max(40) }).parse(req.body); return { ok: true, order: appendItems(req.user!, (req.params as any).id, b.lines as any, String(req.headers['idempotency-key'] || '').slice(0, 80) || undefined) }; });
  app.post('/api/orders/:id/rate', auth, async (req) => {
    const b = z.object({ stars: z.number().int().min(1).max(5), text: z.string().max(400).optional() }).parse(req.body);
    const o = get<any>('SELECT * FROM orders WHERE id = ? AND customer_id = ?', (req.params as any).id, req.user!.id); if (!o) throw notFound('ORDER_NOT_FOUND');
    if (o.status !== 'completed') throw conflict('NOT_COMPLETED'); if (o.rated) throw conflict('ALREADY_RATED');
    run('UPDATE orders SET rated = 1 WHERE id = ?', o.id); run('INSERT INTO reviews (id, partner_id, order_id, customer_name, stars, text, at) VALUES (?,?,?,?,?,?,?)', uid('rev'), o.partner_id, o.id, req.user!.name || 'عميل', b.stars, b.text ?? '', now());
    return { ok: true };
  });
  /** Price quote used by the cart screen (same rules as order creation, nothing is written). */
  app.post('/api/orders/quote', async (req) => {
    const b = z.object({ partnerId: z.string(), lines: z.array(line).min(1), zone: z.string().optional(), couponCode: z.string().optional() }).parse(req.body);
    const { priceLines, deliveryFeeFor } = await import('../lib/orders.ts');
    const p = get<any>("SELECT * FROM partners WHERE id = ? AND status = 'active'", b.partnerId); if (!p) throw notFound('PARTNER_NOT_FOUND');
    const { items, subtotal } = priceLines(p.id, b.lines as any);
    let discount = 0; let couponError = '';
    if (b.couponCode?.trim()) { const c = get<any>('SELECT * FROM coupons WHERE code = ? AND active = 1', b.couponCode.trim()); if (!c || (c.partner_id && c.partner_id !== p.id)) couponError = 'كوبون غير صالح'; else if (subtotal < c.min_order) couponError = `الحد الأدنى ${c.min_order}`; else discount = Math.min(subtotal, c.type === 'percent' ? Math.round(subtotal * c.value / 100) : c.value); }
    let fee = 0; try { fee = deliveryFeeFor(p, b.zone); } catch { fee = p.delivery_fee; }
    return { ok: true, items, subtotal, discount, couponError, deliveryFee: fee, total: subtotal - discount + fee, minOrder: p.min_order };
  });

  // ----- addresses -----
  app.get('/api/me/addresses', auth, async (req) => ({ ok: true, addresses: all<any>('SELECT id, label, text, lat, lng, zone FROM addresses WHERE user_id = ?', req.user!.id) }));
  app.post('/api/me/addresses', auth, async (req) => {
    const b = z.object({ label: z.string().min(1).max(40), text: z.string().min(3).max(300), lat: z.number().nullable().optional(), lng: z.number().nullable().optional(), zone: z.string().max(60).optional() }).parse(req.body);
    const id = uid('adr'); run('INSERT INTO addresses (id, user_id, label, text, lat, lng, zone) VALUES (?,?,?,?,?,?,?)', id, req.user!.id, b.label, b.text, b.lat ?? null, b.lng ?? null, b.zone ?? null);
    return { ok: true, id };
  });
  app.delete('/api/me/addresses/:id', auth, async (req) => { run('DELETE FROM addresses WHERE id = ? AND user_id = ?', (req.params as any).id, req.user!.id); return { ok: true }; });

  // ----- favorites -----
  app.get('/api/me/favorites', auth, async (req) => ({ ok: true, ids: all<any>('SELECT partner_id FROM favorites WHERE user_id = ?', req.user!.id).map((r) => r.partner_id) }));
  app.post('/api/me/favorites/:partnerId', auth, async (req) => {
    const pid = (req.params as any).partnerId; const has = get('SELECT 1 FROM favorites WHERE user_id = ? AND partner_id = ?', req.user!.id, pid);
    if (has) run('DELETE FROM favorites WHERE user_id = ? AND partner_id = ?', req.user!.id, pid); else { if (!get('SELECT 1 FROM partners WHERE id = ?', pid)) throw notFound('PARTNER_NOT_FOUND'); run('INSERT INTO favorites (user_id, partner_id) VALUES (?,?)', req.user!.id, pid); }
    return { ok: true, favorite: !has };
  });

  // ----- notifications, complaints, support -----
  app.get('/api/me/notifications', { preHandler: needAuth() }, async (req) => {
    const u = req.user!;
    const topics = u.role !== 'admin' ? [] : ['orders', 'customers'].filter((k) => u.isSuper || u.permissions[k]); // a manager reads only the notices of their own areas
    const rows = all<any>(`SELECT * FROM notifications WHERE (topic IS NULL OR topic IN (${topics.map(() => '?').join(',') || 'NULL'})) AND (user_id = ? OR (user_id IS NULL AND role = ? AND (partner_id IS NULL OR partner_id = ?)) OR (user_id IS NULL AND role IS NULL AND partner_id IS NULL)) ORDER BY at DESC LIMIT 60`, ...topics, u.id, u.role, u.partnerId ?? '');
    return { ok: true, notifications: rows.map((r) => ({ id: r.id, title: r.title, body: r.body, at: r.at, read: (JSON.parse(r.read_by) as string[]).includes(u.id) })) };
  });
  app.post('/api/me/notifications/read', { preHandler: needAuth() }, async (req) => {
    const u = req.user!;
    for (const r of all<any>('SELECT id, read_by FROM notifications ORDER BY at DESC LIMIT 100')) { const a = JSON.parse(r.read_by) as string[]; if (!a.includes(u.id)) run('UPDATE notifications SET read_by = ? WHERE id = ?', JSON.stringify([...a, u.id]), r.id); }
    return { ok: true };
  });
  app.post('/api/complaints', auth, async (req) => {
    const b = z.object({ subject: z.string().min(2).max(120), body: z.string().min(2).max(1000), orderNumber: z.string().max(30).optional() }).parse(req.body);
    const o = b.orderNumber ? get<any>('SELECT partner_id FROM orders WHERE number = ? AND customer_id = ?', b.orderNumber, req.user!.id) : undefined;
    const id = uid('cmp'); run('INSERT INTO complaints (id, customer_id, partner_id, order_number, subject, body, at) VALUES (?,?,?,?,?,?,?)', id, req.user!.id, o?.partner_id ?? null, b.orderNumber ?? '', b.subject, b.body, now());
    run("INSERT INTO notifications (id, role, topic, title, body, at) VALUES (?, 'admin', 'customers', 'شكوى جديدة', ?, ?)", uid('n'), b.subject, now());
    emit({ type: 'complaint.created', userId: req.user!.id, partnerId: o?.partner_id ?? null, payload: { subject: b.subject } });
    return { ok: true, id };
  });
  app.get('/api/me/complaints', auth, async (req) => ({ ok: true, complaints: all<any>('SELECT id, subject, body, status, reply, at, order_number AS orderNumber FROM complaints WHERE customer_id = ? ORDER BY at DESC', req.user!.id) }));
  app.get('/api/me/support', auth, async (req) => ({ ok: true, messages: all<any>('SELECT id, from_role AS "from", from_name AS fromName, text, at FROM messages WHERE thread = ? ORDER BY at', `cust:${req.user!.id}`) }));
  app.post('/api/me/support', auth, async (req) => {
    const b = z.object({ text: z.string().min(1).max(500) }).parse(req.body);
    run('INSERT INTO messages (id, thread, from_role, from_name, text, at) VALUES (?,?,?,?,?,?)', uid('msg'), `cust:${req.user!.id}`, 'customer', req.user!.name, b.text, now());
    emit({ type: 'support.message', userId: req.user!.id, payload: { thread: `cust:${req.user!.id}`, from: 'customer' } });
    return { ok: true };
  });

  // ----- missed-event replay for reconnecting clients (all roles) -----
  app.get('/api/events', { preHandler: needAuth() }, async (req) => {
    const since = z.coerce.number().int().min(0).default(0).parse((req.query as any).since);
    return { ok: true, lastEventId: lastEventId(), events: eventsSince(req.user!, since) };
  });
  app.get('/api/me/summary', { preHandler: needAuth() }, async (req) => ({ ok: true, user: req.user, settings: { ordersPaused: getSettings().ordersPaused } }));
}
export { bad, actorOf, audit };
