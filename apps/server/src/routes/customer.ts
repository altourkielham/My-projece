import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { needAuth } from '../app.ts';
import { actorOf } from '../auth.ts';
import { audit } from '../audit.ts';
import { all, get, run, tx } from '../db.ts';
import { ORDER_SELECT, appendItems, customerCancel, editWindowLeft, cancelWindowLeft, placeOrder, serializeOrder } from '../lib/orders.ts';
import { bad, conflict, json, notFound, now, uid } from '../util.ts';
import { eventsSince, lastEventId } from '../realtime.ts';
import { emit } from '../realtime.ts';
import { getSettings } from '../lib/settings.ts';
import { publishedConfig } from '../lib/homeConfig.ts';
import { listPartners } from '../lib/listing.ts';
import { alertAdmins, noticeFilter, startsRun } from '../lib/notices.ts';
import { receipt, submitProof } from '../lib/payments.ts';
import { applyCoupon, openCoupons } from '../lib/coupons.ts';
import { earnFor, levelOf, myRewards, rewardReview, rewards, usable, useInvite } from '../lib/rewards.ts';

const line = z.object({ productId: z.string(), sizeId: z.string().nullable().optional(), optionIds: z.array(z.string()).max(40).optional(), qty: z.number().int().min(1).max(99), note: z.string().max(200).optional() });

const PROBLEM = { damaged: 'صنف تالف', wrong: 'صنف خاطئ', missing: 'صنف ناقص', expired: 'صنف منتهي الصلاحية' };
const returnLeft = (o: any) => (o.status === 'completed' && o.delivered_at ? Math.max(0, o.delivered_at + getSettings().returnHours * 3_600_000 - now()) : 0);
export function registerCustomer(app: FastifyInstance) {
  const auth = { preHandler: needAuth('customer') };

  // ----- orders -----
  app.post('/api/orders', auth, async (req, reply) => {
    const b = z.object({ partnerId: z.string(), lines: z.array(line).min(1).max(80), address: z.string().min(3).max(300), addressLat: z.number().nullable().optional(), addressLng: z.number().nullable().optional(), zone: z.string().max(60).optional(), paymentMethodId: z.string(), note: z.string().max(300).optional(), couponCode: z.string().max(40).optional(), usePoints: z.boolean().optional(), expectedTotal: z.number().optional() }).parse(req.body);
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
    return { ok: true, order: serializeOrder(r, { timeline: true, pay: true }), cancelLeftMs: Math.max(0, cancelWindowLeft(raw)), returnLeftMs: returnLeft(raw), problem: get('SELECT id, status, reply FROM complaints WHERE order_number = ? AND customer_id = ? AND subject LIKE ? ORDER BY at DESC LIMIT 1', raw.number, req.user!.id, 'استرجاع%') ?? null, editLeftMs: Math.max(0, editWindowLeft(raw)), earned: get<any>("SELECT COALESCE(SUM(amount), 0) AS n FROM points WHERE order_id = ? AND user_id = ? AND undone = 0 AND kind IN ('earn','welcome','friend','card','review')", raw.id, req.user!.id)!.n, driverLocation: drv && ['assigned', 'picked_up'].includes(r.delivery_status) ? { lat: drv.lat, lng: drv.lng, at: drv.last_location_at } : null };
  });
  /** The customer sent the money: transaction number, and a photo of the receipt if they have one. */
  app.post('/api/orders/:id/payment', { ...auth, bodyLimit: 5 * 1024 * 1024 }, async (req) => { const b = z.object({ ref: z.string().min(1).max(60), image: z.string().max(4_500_000).optional() }).parse(req.body); return { ok: true, order: submitProof(req.user!, (req.params as any).id, b) }; });
  app.get('/api/orders/:id/receipt', auth, async (req, reply) => { const f = receipt((req.params as any).id, req.user!.id); return reply.header('cache-control', 'private, no-store').type(f.type).send(f.data); });
  app.post('/api/orders/:id/cancel', auth, async (req) => { const b = z.object({ reason: z.string().max(200).optional() }).parse(req.body ?? {}); return { ok: true, order: customerCancel(req.user!, (req.params as any).id, b.reason ?? '') }; });
  app.post('/api/orders/:id/items', auth, async (req) => { const b = z.object({ lines: z.array(line).min(1).max(40) }).parse(req.body); return { ok: true, order: appendItems(req.user!, (req.params as any).id, b.lines as any, String(req.headers['idempotency-key'] || '').slice(0, 80) || undefined) }; });
  app.post('/api/orders/:id/rate', auth, async (req) => {
    const b = z.object({ stars: z.number().int().min(1).max(5), text: z.string().max(400).optional() }).parse(req.body);
    return tx(() => {
    const o = get<any>('SELECT * FROM orders WHERE id = ? AND customer_id = ?', (req.params as any).id, req.user!.id); if (!o) throw notFound('ORDER_NOT_FOUND');
    if (o.status !== 'completed') throw conflict('NOT_COMPLETED'); if (o.rated) throw conflict('ALREADY_RATED');
    run('UPDATE orders SET rated = 1 WHERE id = ?', o.id); run('INSERT INTO reviews (id, partner_id, order_id, customer_name, stars, text, at) VALUES (?,?,?,?,?,?,?)', uid('rev'), o.partner_id, o.id, req.user!.name || 'عميل', b.stars, b.text ?? '', now());
    return { ok: true, points: rewardReview(o) };
    });
  });
  /** Price quote used by the cart screen (same rules as order creation, nothing is written). */
  app.post('/api/orders/quote', async (req) => {
    const b = z.object({ partnerId: z.string(), lines: z.array(line).min(1), zone: z.string().optional(), couponCode: z.string().max(40).optional(), usePoints: z.boolean().optional() }).parse(req.body); const me = req.user?.role === 'customer' ? req.user : null;
    const { priceLines, deliveryFeeFor } = await import('../lib/orders.ts');
    const p = get<any>("SELECT * FROM partners WHERE id = ? AND status = 'active'", b.partnerId); if (!p) throw notFound('PARTNER_NOT_FOUND');
    const { items, subtotal } = priceLines(p.id, b.lines as any);
    let discount = 0; let couponError = '';
    if (b.couponCode?.trim()) try { discount = applyCoupon(b.couponCode, p.id, subtotal, me?.id ?? null).discount; } catch (e) { couponError = (e as Error).message; }
    let fee = 0; try { fee = deliveryFeeFor(p, b.zone, subtotal - discount); } catch { fee = p.delivery_fee; }
    const pts = usable(me, subtotal - discount); const off = b.usePoints ? pts?.value ?? 0 : 0; const R = rewards();
    return { ok: true, items, subtotal, discount, couponError, points: pts, pointsOff: off, earn: R.on ? earnFor(subtotal - discount - off, me ? levelOf(me.id).percent : 100) : 0, deliveryFee: fee, total: subtotal - discount - off + fee, minOrder: p.min_order, freeFrom: p.free_from };
  });

  // ----- rewards -----
  app.get('/api/coupons', async (req) => ({ ok: true, coupons: openCoupons((req.query as any)?.partnerId ? String((req.query as any).partnerId).slice(0, 80) : null, req.user?.role === 'customer' ? req.user.id : null) }));
  app.get('/api/me/rewards', auth, async (req) => ({ ok: true, ...myRewards(req.user!) }));
  app.post('/api/me/rewards/invite', auth, async (req) => { const b = z.object({ code: z.string().min(1).max(20) }).parse(req.body); useInvite(req.user!, b.code); return { ok: true, ...myRewards(req.user!) }; });

  // ----- addresses -----
  app.get('/api/me/addresses', auth, async (req) => ({ ok: true, addresses: all<any>('SELECT id, label, text, lat, lng, zone FROM addresses WHERE user_id = ?', req.user!.id) }));
  app.post('/api/me/addresses', auth, async (req) => {
    const b = z.object({ label: z.string().min(1).max(40), text: z.string().min(3).max(300), lat: z.number().nullable().optional(), lng: z.number().nullable().optional(), zone: z.string().max(60).optional() }).parse(req.body);
    const id = uid('adr'); run('INSERT INTO addresses (id, user_id, label, text, lat, lng, zone) VALUES (?,?,?,?,?,?,?)', id, req.user!.id, b.label, b.text, b.lat ?? null, b.lng ?? null, b.zone ?? null);
    return { ok: true, id };
  });
  app.put('/api/me/addresses/:id', auth, async (req) => {
    const b = z.object({ label: z.string().min(1).max(40), text: z.string().min(3).max(300), lat: z.number().nullable().default(null), lng: z.number().nullable().default(null) }).parse(req.body);
    const r = run('UPDATE addresses SET label = ?, text = ?, lat = ?, lng = ? WHERE id = ? AND user_id = ?', b.label, b.text, b.lat, b.lng, (req.params as any).id, req.user!.id); if (!Number(r.changes)) throw notFound('ADDRESS_NOT_FOUND'); return { ok: true };
  });
  app.delete('/api/me/addresses/:id', auth, async (req) => { run('DELETE FROM addresses WHERE id = ? AND user_id = ?', (req.params as any).id, req.user!.id); return { ok: true }; });

  // ----- favorites -----
  app.get('/api/me/favorites', auth, async (req) => { const ids = all<any>('SELECT partner_id FROM favorites WHERE user_id = ? ORDER BY rowid DESC', req.user!.id).map((r) => r.partner_id); if ((req.query as any)?.only === 'ids') return { ok: true, ids }; return { ok: true, ids, partners: ids.length ? listPartners(publishedConfig(), { ids, limit: 200, offset: 0 }).partners : [] }; });
  app.post('/api/me/favorites/:partnerId', auth, async (req) => {
    const pid = (req.params as any).partnerId; const has = get('SELECT 1 FROM favorites WHERE user_id = ? AND partner_id = ?', req.user!.id, pid);
    if (has) run('DELETE FROM favorites WHERE user_id = ? AND partner_id = ?', req.user!.id, pid); else { if (!get('SELECT 1 FROM partners WHERE id = ?', pid)) throw notFound('PARTNER_NOT_FOUND'); run('INSERT INTO favorites (user_id, partner_id) VALUES (?,?)', req.user!.id, pid); }
    return { ok: true, favorite: !has };
  });

  // ----- notifications, complaints, support -----
  app.get('/api/me/notifications', { preHandler: needAuth() }, async (req) => {
    const u = req.user!; const f = noticeFilter(u); const seen = get<any>('SELECT notices_seen_at AS t FROM users WHERE id = ?', u.id)?.t ?? 0;
    const list = all<any>(`SELECT * FROM notifications WHERE ${f.where} ORDER BY at DESC LIMIT 60`, ...f.params).map((r) => ({ id: r.id, title: r.title, body: r.body, url: r.url, at: r.at, read: r.at <= seen || (JSON.parse(r.read_by) as string[]).includes(u.id) }));
    return { ok: true, notifications: list, unread: list.filter((n) => !n.read).length };
  });
  app.post('/api/me/notifications/read', { preHandler: needAuth() }, async (req) => { run('UPDATE users SET notices_seen_at = ? WHERE id = ?', now(), req.user!.id); return { ok: true }; });
  app.post('/api/complaints', auth, async (req) => {
    const b = z.object({ subject: z.string().min(2).max(120), body: z.string().min(2).max(1000), orderNumber: z.string().max(30).optional() }).parse(req.body);
    const o = b.orderNumber ? get<any>('SELECT partner_id FROM orders WHERE number = ? AND customer_id = ?', b.orderNumber, req.user!.id) : undefined;
    const id = uid('cmp'); run('INSERT INTO complaints (id, customer_id, partner_id, order_number, subject, body, at) VALUES (?,?,?,?,?,?,?)', id, req.user!.id, o?.partner_id ?? null, b.orderNumber ?? '', b.subject, b.body, now());
    alertAdmins('customers', { title: 'شكوى جديدة', body: b.subject, url: '/complaints', tag: `complaint-${id}`, about: req.user!.id });
    emit({ type: 'complaint.created', userId: req.user!.id, partnerId: o?.partner_id ?? null, payload: { subject: b.subject } });
    return { ok: true, id };
  });
  /** A damaged, wrong, missing or expired item of a delivered order, within the hours set by the manager. One open request per order. */
  app.post('/api/orders/:id/problem', auth, async (req) => {
    const b = z.object({ reason: z.enum(['damaged', 'wrong', 'missing', 'expired']), items: z.array(z.number().int().min(0).max(500)).min(1).max(100), body: z.string().trim().max(600).default('') }).parse(req.body); const u = req.user!;
    const o = get<any>('SELECT * FROM orders WHERE id = ? AND customer_id = ?', (req.params as any).id, u.id); if (!o) throw notFound('ORDER_NOT_FOUND'); if (o.status !== 'completed' || returnLeft(o) <= 0) throw conflict('RETURN_CLOSED', 'انتهت مهلة الاسترجاع. تواصل مع الدعم');
    return tx(() => {
      if (get("SELECT 1 FROM complaints WHERE order_number = ? AND customer_id = ? AND subject LIKE 'استرجاع%' AND status != 'resolved'", o.number, u.id)) throw conflict('ALREADY_REPORTED', 'طلبك وصلنا ونعمل عليه');
      const all_ = json<any[]>(o.items, []); const names = [...new Set(b.items)].flatMap((i) => (all_[i] ? [`${all_[i].qty}× ${all_[i].name}${all_[i].sizeName ? ` (${all_[i].sizeName})` : ''}`] : [])); if (!names.length) throw bad('BAD_ITEM', 'اختر الصنف');
      const subject = `استرجاع أو استبدال: ${PROBLEM[b.reason]}`; const id = uid('cmp'); run('INSERT INTO complaints (id, customer_id, partner_id, order_number, subject, body, at) VALUES (?,?,?,?,?,?,?)', id, u.id, o.partner_id, o.number, subject, `${names.join('، ')}${b.body ? `\n${b.body}` : ''}`, now());
      alertAdmins('customers', { title: subject, body: `${o.number} — ${names.join('، ')}`, url: '/complaints', tag: `complaint-${id}`, urgent: true, about: u.id }); emit({ type: 'complaint.created', userId: u.id, partnerId: o.partner_id, payload: { subject } }); return { ok: true, id };
    });
  });
  app.get('/api/me/complaints', auth, async (req) => ({ ok: true, complaints: all<any>('SELECT id, subject, body, status, reply, at, order_number AS orderNumber FROM complaints WHERE customer_id = ? ORDER BY at DESC', req.user!.id) }));
  app.get('/api/me/support', auth, async (req) => ({ ok: true, messages: all<any>('SELECT id, from_role AS "from", from_name AS fromName, text, at FROM messages WHERE thread = ? ORDER BY at', `cust:${req.user!.id}`) }));
  app.post('/api/me/support', auth, async (req) => {
    const b = z.object({ text: z.string().min(1).max(500) }).parse(req.body);
    const thread = `cust:${req.user!.id}`; const first = startsRun(thread, 'customer'); run('INSERT INTO messages (id, thread, from_role, from_name, text, at) VALUES (?,?,?,?,?,?)', uid('msg'), thread, 'customer', req.user!.name, b.text, now());
    alertAdmins('customers', { title: `رسالة من ${req.user!.name || 'زبون'}`, body: b.text, url: '/messages', tag: `chat-${thread}`, about: req.user!.id }, first);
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
