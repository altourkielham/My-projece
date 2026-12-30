import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { needAuth } from '../app.ts';
import { audit } from '../audit.ts';
import { actorOf, checkPasswordStrength, hashPassword, messenger, verifyOtp } from '../auth.ts';
import { all, get, run, tx } from '../db.ts';
import { emit } from '../realtime.ts';
import { ORDER_SELECT, driverAccept, driverStep, serializeOrder } from '../lib/orders.ts';
import { getSettings } from '../lib/settings.ts';
import { alertAdmins } from '../lib/notices.ts';
import { driverCash, driverDay } from '../lib/cash.ts';
import { bad, conflict, forbidden, normalizePhone, now, uid } from '../util.ts';

export const driverRow = (id: string) => get<any>('SELECT d.*, u.name, u.phone, u.email, u.status, u.created_at, u.last_seen_at FROM drivers d JOIN users u ON u.id = d.user_id WHERE d.user_id = ?', id);
export const serializeDriver = (r: any) => ({ id: r.user_id, name: r.name, phone: r.phone, email: r.email, status: r.status, vehicle: r.vehicle, approval: r.approval, online: !!r.online, busy: !!r.busy, lat: r.lat, lng: r.lng, lastLocationAt: r.last_location_at, completed: r.completed, cancelled: r.cancelled, createdAt: r.created_at, lastSeenAt: r.last_seen_at });

export function registerDriver(app: FastifyInstance) {
  const guard = { preHandler: async (req: FastifyRequest) => { await needAuth('driver')(req); if (get<any>('SELECT approval FROM drivers WHERE user_id = ?', req.user!.id)?.approval !== 'approved') throw forbidden('DRIVER_NOT_APPROVED', 'حسابك بانتظار موافقة الإدارة'); } };

  /** Public join request: account stays "pending" until an admin approves it. */
  app.post('/api/driver/apply', async (req) => {
    const b = z.object({ name: z.string().min(2).max(80), phone: z.string(), password: z.string(), vehicle: z.string().max(60).default(''), code: z.string().max(10).optional() }).parse(req.body);
    const phone = normalizePhone(b.phone); if (!phone) throw bad('BAD_PHONE', 'رقم الهاتف غير صالح'); checkPasswordStrength(b.password, { staff: true, not: [phone] });
    const taken = () => { const h = get<any>("SELECT id, phone_verified FROM users WHERE phone = ? AND role = 'driver'", phone); if (h && (h.phone_verified || !proved)) throw conflict('PHONE_EXISTS', 'الرقم مسجل مسبقاً'); return h; };
    // nobody can apply with somebody else's number once text messages are on (without a gateway the manager checks it by phone)
    const proved = messenger.available().sms; taken(); if (proved) { if (!b.code) throw bad('CODE_REQUIRED', 'أدخل الرمز المرسل إلى هاتفك'); verifyOtp(b.phone, b.code, req.ip); }
    const id = uid('drv'); const hash = await hashPassword(b.password);
    tx(() => { const h = taken(); if (h) run('UPDATE users SET phone = NULL WHERE id = ?', h.id); run("INSERT INTO users (id, role, phone, phone_verified, password_hash, name, status, created_at) VALUES (?, 'driver', ?, ?, ?, ?, 'pending', ?)", id, phone, proved ? 1 : 0, hash, b.name.trim(), now()); run("INSERT INTO drivers (user_id, vehicle, approval) VALUES (?, ?, 'pending')", id, b.vehicle); });
    audit({ id, name: b.name, role: 'driver', ip: req.ip }, { action: 'driver.apply', entity: 'driver', entityId: id }); emit({ type: 'driver.applied', actorId: id, payload: { name: b.name } }); alertAdmins('drivers', { title: 'طلب انضمام سائق', body: b.name, url: '/drivers', tag: `apply-${id}`, about: id });
    return { ok: true };
  });

  app.get('/api/driver/me', guard, async (req) => ({ ok: true, driver: serializeDriver(driverRow(req.user!.id)), dispatchMode: getSettings().dispatchMode, cash: driverCash(req.user!.id), day: driverDay(req.user!.id) }));
  app.post('/api/driver/online', guard, async (req) => {
    const b = z.object({ online: z.boolean() }).parse(req.body); const id = req.user!.id;
    if (!b.online && get("SELECT 1 FROM deliveries WHERE driver_id = ? AND status IN ('assigned','picked_up')", id)) throw conflict('HAS_ACTIVE', 'أكمل التوصيلة الحالية أولاً');
    run('UPDATE drivers SET online = ? WHERE user_id = ?', b.online ? 1 : 0, id);
    if (!b.online) run('UPDATE drivers SET lat = NULL, lng = NULL WHERE user_id = ?', id); // no location is kept while off duty
    audit(actorOf(req.user, req.ip), { action: b.online ? 'driver.online' : 'driver.offline', entity: 'driver', entityId: id }); emit({ type: b.online ? 'driver.online' : 'driver.offline', driverId: id, actorId: id, payload: { name: req.user!.name } });
    return { ok: true, driver: serializeDriver(driverRow(id)) };
  });
  /** Location is accepted only while the driver is on duty. */
  app.post('/api/driver/location', guard, async (req) => {
    const b = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).parse(req.body); const id = req.user!.id;
    if (!get<any>('SELECT online FROM drivers WHERE user_id = ?', id)?.online) throw conflict('DRIVER_OFFLINE');
    run('UPDATE drivers SET lat = ?, lng = ?, last_location_at = ? WHERE user_id = ?', b.lat, b.lng, now(), id);
    return { ok: true };
  });
  app.get('/api/driver/offers', guard, async (req) => {
    const d = driverRow(req.user!.id); if (!d.online || getSettings().dispatchMode !== 'broadcast') return { ok: true, offers: [] };
    const rows = all<any>(`${ORDER_SELECT} WHERE d.status = 'searching' AND o.status = 'ready' ORDER BY d.offered_at LIMIT 30`);
    // the customer's phone and exact note stay hidden until the driver accepts
    return { ok: true, offers: rows.map((r) => { const o = serializeOrder(r); const p = get<any>('SELECT name, address, phone, lat, lng FROM partners WHERE id = ?', r.partner_id); return { id: o.id, number: o.number, partnerName: o.partnerName, partnerAddress: p.address, address: o.address, zone: o.zone, total: o.total, deliveryFee: o.deliveryFee, items: o.items.length, readyAt: o.readyAt }; }) };
  });
  app.post('/api/driver/offers/:id/accept', guard, async (req) => ({ ok: true, order: withPartner(driverAccept(req.user!, (req.params as any).id)) }));
  app.get('/api/driver/deliveries', guard, async (req) => {
    const q = z.object({ active: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query);
    const w = q.active === '1' ? "AND d.status IN ('assigned','picked_up')" : q.active === '0' ? "AND d.status IN ('delivered','failed')" : '';
    return { ok: true, deliveries: all<any>(`${ORDER_SELECT} WHERE d.driver_id = ? ${w} ORDER BY COALESCE(d.assigned_at, 0) DESC LIMIT ?`, req.user!.id, q.limit).map((r) => withPartner(serializeOrder(r))) };
  });
  app.post('/api/driver/deliveries/:id/pickup', guard, async (req) => ({ ok: true, order: withPartner(driverStep(req.user!, (req.params as any).id, 'pickup')) }));
  app.post('/api/driver/deliveries/:id/deliver', guard, async (req) => ({ ok: true, order: withPartner(driverStep(req.user!, (req.params as any).id, 'deliver')) }));
}
const withPartner = (o: any) => { const p = get<any>('SELECT address, phone, lat, lng FROM partners WHERE id = ?', o.partnerId); return { ...o, partnerAddress: p?.address ?? '', partnerPhone: p?.phone ?? '', partnerLat: p?.lat ?? null, partnerLng: p?.lng ?? null }; };
