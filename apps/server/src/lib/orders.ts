import { all, changes, get, nextCounter, run, tx } from '../db.ts';
import { audit, type Actor } from '../audit.ts';
import { emit } from '../realtime.ts';
import { HttpError, bad, conflict, forbidden, json, notFound, now, uid, points } from '../util.ts';
import { type AuthUser } from '../auth.ts';
import { openState } from './hours.ts';
import { getSettings } from './settings.ts';
import { unitPrice, type Size } from './catalog.ts';
import { addNotice, alertAdmins } from './notices.ts';
import { pushAdmins, pushFreeDrivers, pushStore, pushUser } from './push.ts';
import { CASH } from './report.ts';
import { applyCoupon } from './coupons.ts';
import { syncGoal } from './cash.ts';
import { fitPoints, giveBackPoints, rewardOrder, spend, takePointsAgain, undoRewards, usable } from './rewards.ts';

export type OrderStatus = 'pending_admin' | 'new' | 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'completed' | 'rejected' | 'cancelled';
export const ACTIVE: OrderStatus[] = ['pending_admin', 'new', 'accepted', 'preparing', 'ready', 'out_for_delivery'];
const FLOW: Record<string, OrderStatus[]> = {
  pending_admin: ['new', 'cancelled', 'rejected'],
  new: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'rejected', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['out_for_delivery', 'completed', 'cancelled'],
  out_for_delivery: ['completed', 'cancelled'],
};
export const canMove = (from: string, to: string) => !!FLOW[from]?.includes(to as OrderStatus);

export interface OrderItem { productId: string; name: string; sizeName: string; options: { name: string; price: number }[]; qty: number; unitPrice: number; note: string }
export interface CartLineIn { productId: string; sizeId?: string | null; optionIds?: string[]; qty: number; note?: string }

/** Commission and store net appear only when `finance` is asked for (managers, and owners allowed to see money): never to customers or drivers. */
export function serializeOrder(r: any, opts: { timeline?: boolean; finance?: boolean; pay?: boolean } = {}) {
  const o: any = {
    id: r.id, number: r.number, customerId: r.customer_id, customerName: r.customer_name, customerPhone: r.customer_phone, partnerId: r.partner_id, status: r.status, items: json(r.items, []),
    subtotal: r.subtotal, discount: r.discount, couponCode: r.coupon_code, pointsUsed: r.points_used, pointsValue: r.points_value, deliveryFee: r.delivery_fee, total: r.total,
    paymentMethodId: r.payment_method_id, paymentStatus: r.payment_status, address: r.address, addressLat: r.address_lat, addressLng: r.address_lng, zone: r.zone, note: r.note, prepMinutes: r.prep_minutes,
    rejectReason: r.reject_reason, cancelReason: r.cancel_reason, rated: !!r.rated, createdAt: r.created_at, updatedAt: r.updated_at, acceptedAt: r.accepted_at, readyAt: r.ready_at, pickedAt: r.picked_at, deliveredAt: r.delivered_at,
  };
  if (r.pm_kind !== undefined) { o.paymentKind = r.pm_kind ?? 'cash'; o.paymentName = r.pm_name ?? ''; }
  // transfer details: for the paying customer and the managers only
  if (opts.pay && r.pm_kind && r.pm_kind !== 'cash') Object.assign(o, { payTo: { account: r.pm_account, holder: r.pm_holder, qr: r.pm_qr, details: r.pm_details }, paymentRef: r.payment_ref ?? '', paymentNote: r.payment_note, hasReceipt: !!r.payment_proof, paidAmount: r.paid_amount, payBefore: r.status === 'pending_admin' && r.payment_status === 'unpaid' && getSettings().payMinutes ? Math.max(r.created_at, r.payment_at ?? 0) + getSettings().payMinutes * 60_000 : null });
  if (opts.finance) Object.assign(o, { commissionRate: r.commission_rate, commissionAmount: r.commission_amount, partnerNet: r.partner_net, discountPlatform: r.discount_platform, cashTo: r.cash_to, cashWithDriver: r.status === 'completed' && r.cash_in_at == null && !!r.driver_id && (r.pm_kind ?? 'cash') === 'cash' });
  if (r.partner_name !== undefined) o.partnerName = r.partner_name;
  if (r.driver_id !== undefined) { o.driverId = r.driver_id; o.driverName = r.driver_name ?? null; o.driverPhone = r.driver_phone ?? null; o.deliveryStatus = r.delivery_status ?? null; }
  if (opts.timeline) o.timeline = all<any>('SELECT status, by_name AS byName, note, at FROM order_events WHERE order_id = ? ORDER BY id', r.id);
  return o;
}
export const ORDER_SELECT = `SELECT o.*, p.name AS partner_name, d.driver_id, du.name AS driver_name, du.phone AS driver_phone, d.status AS delivery_status, m.kind AS pm_kind, m.name AS pm_name, m.account AS pm_account, m.holder AS pm_holder, m.qr AS pm_qr, m.details AS pm_details
  FROM orders o JOIN partners p ON p.id = o.partner_id LEFT JOIN payment_methods m ON m.id = o.payment_method_id LEFT JOIN deliveries d ON d.order_id = o.id LEFT JOIN users du ON du.id = d.driver_id`;

/** Paid by a transfer before the store prepares it (anything that is not cash at the door). */
export const customerPays = (o: any) => (get<any>('SELECT kind FROM payment_methods WHERE id = ?', o.payment_method_id)?.kind ?? 'cash') !== 'cash';
/** A change may not push a transferred order above what was received. */
export const covered = (o: any, total: number) => { if (['paid', 'review'].includes(o.payment_status) && customerPays(o) && total > (o.paid_amount || o.total)) throw conflict('ABOVE_PAID', 'الزبون حوّل مبلغاً أقل من الإجمالي الجديد. لا يمكن رفع قيمة طلب مدفوع بتحويل'); };
export const orderView = (id: string, opts: { finance?: boolean; pay?: boolean } = {}) => serializeOrder(get<any>(`${ORDER_SELECT} WHERE o.id = ?`, id), { timeline: true, ...opts });

function event(orderId: string, status: string, by: Actor, note = '') {
  run('INSERT INTO order_events (order_id, status, by_id, by_name, note, at) VALUES (?,?,?,?,?,?)', orderId, status, by.id, by.name, note, now());
}
/** In-app notice about one order; touching it opens the order (stores: their order list). */
function notify(userId: string | null, partnerId: string | null, role: string | null, title: string, body: string, orderId = '', about: string | null = null) {
  addNotice({ userId, role, partnerId, title, body, topic: role === 'admin' ? 'orders' : null, url: role === 'owner' ? '/orders' : orderId ? `/orders/${orderId}` : '', about });
}
const touchPartner = (id: string) => run('UPDATE partners SET last_activity_at = ? WHERE id = ?', now(), id);

// ======================= placing an order =======================
export interface PlaceInput { partnerId: string; lines: CartLineIn[]; address: string; addressLat?: number | null; addressLng?: number | null; zone?: string; paymentMethodId: string; note?: string; couponCode?: string; usePoints?: boolean; expectedTotal?: number; idempotencyKey?: string }

export function priceLines(partnerId: string, lines: CartLineIn[], already: OrderItem[] = []) {
  if (!lines.length) throw bad('EMPTY_CART', 'السلة فارغة');
  if (lines.length > getSettings().maxOrderItems) throw bad('TOO_MANY_ITEMS');
  const items: OrderItem[] = []; const qtyBy = new Map<string, number>(); const rows = new Map<string, any>(); const row = (id: string) => { if (!rows.has(id)) rows.set(id, get<any>('SELECT * FROM products WHERE id = ?', id)); return rows.get(id); };
  // pieces of the same size in the same category count together towards the quantity price, goods already in the order included
  const together = new Map<string, number>(); const same = (p: any, size: string) => `${p.category_id}|${size}`; const count = (p: any, size: string | undefined, n: number) => { if (p && size) together.set(same(p, size), (together.get(same(p, size)) ?? 0) + n); }; const sizeOf = (p: any, id?: string | null) => (p && id ? json<Size[]>(p.sizes, []).find((s) => s.id === id)?.name : undefined);
  for (const l of lines) count(row(l.productId), sizeOf(row(l.productId), l.sizeId), Math.floor(Number(l.qty)) || 0); for (const i of already) count(row(i.productId), i.sizeName, i.qty);
  for (const l of lines) {
    const qty = Math.floor(Number(l.qty)); if (!(qty >= 1 && qty <= 99)) throw bad('BAD_QTY');
    const p = row(l.productId);
    if (!p || p.partner_id !== partnerId) throw bad('PRODUCT_NOT_FOUND', 'منتج غير موجود في هذا المتجر');
    if (!p.available || p.hidden) throw conflict('UNAVAILABLE', `«${p.name}» غير متوفر حالياً`, { productId: p.id });
    const price = unitPrice(p, l.sizeId ?? null, l.optionIds ?? [], together.get(same(p, sizeOf(p, l.sizeId) ?? '')) ?? 0);
    if (price.error !== undefined) throw bad(price.error as string, price.error === 'SIZE_REQUIRED' ? `اختر الحجم لـ «${p.name}»` : (price as any).group ? `اختر من «${(price as any).group}»` : `تغيّرت خيارات «${p.name}»، عدّله في السلة ثم أكّد`);
    items.push({ productId: p.id, name: p.name, sizeName: price.sizeName, options: price.options, qty, unitPrice: price.unit, note: String(l.note ?? '').slice(0, 200) });
    qtyBy.set(p.id, (qtyBy.get(p.id) ?? 0) + qty);
  }
  return { items, qtyBy, subtotal: items.reduce((s, i) => s + i.unitPrice * i.qty, 0) };
}

/** The store's side of an order. What the platform gives away (its own coupons, points) never lowers the store's share. */
export function shares(subtotal: number, discount: number, platform: number, rate: number) { const goods = subtotal - discount + platform; const commission = Math.round(goods * rate / 100); return { commission, net: goods - commission }; }

/** `goods`: the price of the products after discount; from the store's own threshold upwards delivery is free. */
export function deliveryFeeFor(partner: any, zone: string | undefined, goods = 0) {
  const zones = json<{ name: string; fee: number }[]>(partner.zones, []); const z = zones.find((x) => x.name === zone); if (zones.length && !z) throw bad('ZONE_REQUIRED', 'اختر منطقة التوصيل');
  if (partner.free_from > 0 && goods >= partner.free_from) return 0; if (z) return z.fee;
  return partner.delivery_fee || getSettings().defaultDeliveryFee || 0;
}

/** Conditional update, so stock never goes below zero. A product that sells out is switched off by the system and remembered as such (auto_off). */
function takeStock(qtyBy: Map<string, number>, nameOf: (pid: string) => string) {
  for (const [pid, q] of qtyBy) {
    const r = run('UPDATE products SET stock = stock - ?, auto_off = CASE WHEN stock - ? <= 0 AND available = 1 THEN 1 ELSE auto_off END, available = CASE WHEN stock - ? <= 0 THEN 0 ELSE available END WHERE id = ? AND (stock IS NULL OR stock >= ?)', q, q, q, pid, q);
    if (changes(r) === 0) throw conflict('OUT_OF_STOCK', `نفدت كمية «${nameOf(pid)}»`, { productId: pid });
  }
}

export function placeOrder(customer: AuthUser, input: PlaceInput) {
  const st = getSettings();
  if (customer.role !== 'customer') throw forbidden('CUSTOMERS_ONLY');
  if (!customer.phone) throw bad('PHONE_REQUIRED', 'أضف رقم هاتفك للتواصل أثناء التوصيل');
  if (!input.address?.trim()) throw bad('ADDRESS_REQUIRED', 'حدّد عنوان التوصيل');
  return tx(() => {
    // idempotency: a retry of the same request returns the same order, never a duplicate
    if (input.idempotencyKey) {
      const ex = get<any>('SELECT * FROM orders WHERE customer_id = ? AND idempotency_key = ?', customer.id, input.idempotencyKey);
      if (ex) return { order: serializeOrder(get<any>(`${ORDER_SELECT} WHERE o.id = ?`, ex.id), { timeline: true, pay: true }), replayed: true };
    }
    if (st.ordersPaused) throw new HttpError(503, 'ORDERS_PAUSED', st.pauseMessage);
    const partner = get<any>('SELECT * FROM partners WHERE id = ?', input.partnerId); if (!partner) throw bad('PARTNER_NOT_FOUND');
    const os = openState(partner, now()); if (!os.open) throw conflict('PARTNER_CLOSED', 'المتجر مغلق حالياً', { reason: os.reason });
    const pm = get<any>('SELECT * FROM payment_methods WHERE id = ? AND active = 1', input.paymentMethodId);
    if (!pm || !json<string[]>(partner.payment_method_ids, []).includes(pm.id)) throw bad('PAYMENT_UNAVAILABLE', 'طريقة الدفع غير متاحة');
    const { items, qtyBy, subtotal } = priceLines(partner.id, input.lines);
    if (subtotal < partner.min_order) throw bad('MIN_ORDER', `الحد الأدنى للطلب ${partner.min_order}`, { minOrder: partner.min_order });
    const { discount, platform, code } = applyCoupon(input.couponCode ?? '', partner.id, subtotal, customer.id);
    const fee = deliveryFeeFor(partner, input.zone, subtotal - discount);
    const pts = input.usePoints ? usable(customer, subtotal - discount) : null; const pUsed = pts?.points ?? 0, pValue = pts?.value ?? 0; // the store's share is counted before the points: the platform pays for them
    const total = subtotal - discount - pValue + fee;
    if (input.expectedTotal != null && Math.round(input.expectedTotal) !== total) throw conflict('PRICE_CHANGED', 'تغيّرت الأسعار منذ إضافة المنتجات للسلة', { total, subtotal, discount, points: pValue, deliveryFee: fee });
    // atomic stock reservation
    takeStock(qtyBy, (pid) => items.find((i) => i.productId === pid)!.name);
    if (code) run('UPDATE coupons SET uses = uses + 1 WHERE code = ?', code);
    const rate = partner.commission_rate ?? st.defaultCommission;
    const { commission, net } = shares(subtotal, discount, platform, rate);
    const seq = nextCounter('order'); const id = uid('ord'); const t = now();
    const transfer = pm.kind !== 'cash'; const status: OrderStatus = st.autoSendOrders && !transfer ? 'new' : 'pending_admin';
    run(`INSERT INTO orders (id, number, customer_id, partner_id, status, items, subtotal, discount, discount_platform, coupon_code, points_used, points_value, delivery_fee, total, commission_rate, commission_amount, partner_net, payment_method_id,
         customer_name, customer_phone, address, address_lat, address_lng, zone, note, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, `ORD-${100000 + seq}`, customer.id, partner.id, status, JSON.stringify(items), subtotal, discount, platform, code, pUsed, pValue, fee, total, rate, commission, net, pm.id,
      customer.name, customer.phone, input.address.trim(), input.addressLat ?? null, input.addressLng ?? null, input.zone ?? '', (input.note ?? '').slice(0, 300), input.idempotencyKey ?? null, t, t);
    spend(customer.id, id, pUsed, `ORD-${100000 + seq}`);
    const sys: Actor = { id: customer.id, name: customer.name || customer.phone || 'زبون', role: 'customer' };
    event(id, 'pending_admin', sys, 'سُجّل الطلب في النظام المركزي');
    if (status === 'new') event(id, 'new', { id: null, name: 'النظام', role: 'system' }, 'أُرسل تلقائياً إلى المتجر');
    touchPartner(partner.id);
    notify(null, null, 'admin', `طلب جديد ORD-${100000 + seq}`, `${partner.name} — ${customer.name}${transfer ? ` — بانتظار تحويل ${pm.name}` : ''}`, id, customer.id);
    notify(customer.id, null, null, transfer ? 'أكمل الدفع ليبدأ طلبك' : 'تم استلام طلبك', `رقم الطلب ORD-${100000 + seq}`, id); if (transfer) event(id, 'payment', { id: null, name: 'النظام', role: 'system' }, `بانتظار تحويل المبلغ عبر ${pm.name}`);
    if (status === 'new') { notify(null, partner.id, 'owner', `طلب جديد ORD-${100000 + seq}`, `${items.length} صنف`); pushNewOrder(id, `ORD-${100000 + seq}`, partner.id, `${items.length} صنف`); }
    if (!transfer) pushAdmins('orders', { title: status === 'new' ? `طلب جديد ORD-${100000 + seq}` : `ORD-${100000 + seq} بانتظار موافقتك`, body: partner.name, tag: `order-${id}`, url: `/orders/${id}`, urgent: status !== 'new' });
    const order = serializeOrder(get<any>(`${ORDER_SELECT} WHERE o.id = ?`, id), { timeline: true, pay: true });
    emit({ type: 'order.created', partnerId: status === 'new' ? partner.id : null, orderId: id, userId: customer.id, payload: { number: order.number, status, total, partnerName: partner.name } });
    if (status === 'pending_admin' && !transfer) emit({ type: 'admin.order_pending', orderId: id, userId: customer.id, payload: { number: order.number, partnerName: partner.name } });
    audit(sys, { action: 'order.create', entity: 'order', entityId: id, partnerId: partner.id, after: { number: order.number, total, items: items.length, status, ...(pUsed ? { pointsUsed: pUsed } : {}) } });
    return { order, replayed: false };
  });
}

// ======================= add items within the edit window =======================
export const editWindowLeft = (o: any) => o.created_at + getSettings().editWindowMinutes * 60_000 - now();
export const cancelWindowLeft = (o: any) => o.created_at + getSettings().cancelWindowMinutes * 60_000 - now();

export function appendItems(customer: AuthUser, orderId: string, lines: CartLineIn[], key?: string) {
  return tx(() => {
    const o = get<any>('SELECT * FROM orders WHERE id = ? AND customer_id = ?', orderId, customer.id); if (!o) throw notFound('ORDER_NOT_FOUND');
    if (key) { const r = run('INSERT OR IGNORE INTO request_keys (key, at) VALUES (?,?)', `append:${orderId}:${key}`, now()); if (changes(r) === 0) return serializeOrder(get<any>(`${ORDER_SELECT} WHERE o.id = ?`, orderId), { timeline: true, pay: true }); }
    if (!getSettings().editWindowMinutes || !['pending_admin', 'new'].includes(o.status) || editWindowLeft(o) <= 0) throw conflict('EDIT_WINDOW_CLOSED', 'انتهت مهلة إضافة الأصناف');
    const st = getSettings(); if (st.ordersPaused) throw new HttpError(503, 'ORDERS_PAUSED', st.pauseMessage); if (o.payment_status !== 'unpaid') throw conflict('ORDER_PAID', 'دُفع هذا الطلب، أنشئ طلباً جديداً');
    const os = openState(get<any>('SELECT * FROM partners WHERE id = ?', o.partner_id), now()); if (!os.open) throw conflict('PARTNER_CLOSED', 'المتجر مغلق حالياً', { reason: os.reason });
    const { items, qtyBy, subtotal } = priceLines(o.partner_id, lines, json<OrderItem[]>(o.items, []));
    if (json<OrderItem[]>(o.items, []).length + items.length > st.maxOrderItems) throw bad('TOO_MANY_ITEMS', 'عدد الأصناف كبير جداً');
    takeStock(qtyBy, (pid) => items.find((i) => i.productId === pid)!.name);
    const merged = [...json<OrderItem[]>(o.items, []), ...items]; const sub = o.subtotal + subtotal;
    const { commission: comm, net } = shares(sub, o.discount, o.discount_platform, o.commission_rate); const store = get<any>('SELECT free_from FROM partners WHERE id = ?', o.partner_id)!; const fee = store.free_from > 0 && sub - o.discount >= store.free_from ? 0 : o.delivery_fee;
    run('UPDATE orders SET items = ?, subtotal = ?, delivery_fee = ?, total = ?, commission_amount = ?, partner_net = ?, updated_at = ? WHERE id = ?', JSON.stringify(merged), sub, fee, sub - o.discount - o.points_value + fee, comm, net, now(), orderId);
    event(orderId, o.status, { id: customer.id, name: customer.name, role: 'customer' }, `أضاف العميل ${items.length} صنف`);
    emit({ type: 'order.updated', partnerId: o.status === 'new' ? o.partner_id : null, orderId, userId: customer.id, payload: { number: o.number, change: 'items_added' } });
    audit({ id: customer.id, name: customer.name, role: 'customer' }, { action: 'order.append', entity: 'order', entityId: orderId, partnerId: o.partner_id, after: { added: items.length, subtotal: sub } });
    return serializeOrder(get<any>(`${ORDER_SELECT} WHERE o.id = ?`, orderId), { timeline: true, pay: true });
  });
}

/** A manager corrects quantities or removes a line (0) while the order is still being worked on. Prices stay as the customer saw them; stock and money follow. */
export function adminEditItems(actor: Actor, orderId: string, changesIn: { index: number; qty: number }[], reason: string) {
  return tx(() => {
    const o = get<any>('SELECT * FROM orders WHERE id = ?', orderId); if (!o) throw notFound('ORDER_NOT_FOUND'); if (!ACTIVE.includes(o.status)) throw conflict('ORDER_CLOSED', 'انتهى هذا الطلب ولا يمكن تعديل أصنافه');
    const before = json<OrderItem[]>(o.items, []); const items = before.map((i) => ({ ...i })); const more = new Map<string, number>(), less = new Map<string, number>();
    for (const c of changesIn) { const it = items[c.index]; if (!it) throw bad('BAD_ITEM'); const d = c.qty - it.qty; it.qty = c.qty; const m = d > 0 ? more : less; if (d) m.set(it.productId, (m.get(it.productId) ?? 0) + Math.abs(d)); }
    const left = items.filter((i) => i.qty > 0); if (!left.length) throw bad('EMPTY_ORDER', 'لا يمكن إفراغ الطلب. ألغِه بدلاً من ذلك'); if (!more.size && !less.size) return;
    if (o.stock_held) { giveBack(less); takeStock(more, (pid) => items.find((i) => i.productId === pid)!.name); }
    const sub = left.reduce((n, i) => n + i.unitPrice * i.qty, 0); const disc = Math.min(o.discount, sub); const plat = Math.min(o.discount_platform, disc); const { commission: comm, net } = shares(sub, disc, plat, o.commission_rate); const pts = fitPoints(o, sub - disc); const total = sub - disc - pts.value + o.delivery_fee; covered(o, total);
    run('UPDATE orders SET items = ?, subtotal = ?, discount = ?, discount_platform = ?, points_used = ?, points_value = ?, total = ?, commission_amount = ?, partner_net = ?, updated_at = ? WHERE id = ?', JSON.stringify(left), sub, disc, plat, pts.used, pts.value, total, comm, net, o.status === 'new' ? o.updated_at : now(), orderId); giveBackPoints(o, pts.used);
    const say = (l: OrderItem[]) => l.map((i) => `${i.qty}× ${i.name}${i.sizeName ? ` (${i.sizeName})` : ''}`); event(orderId, 'edited', actor, reason);
    notify(o.customer_id, null, null, 'عدّلت الإدارة طلبك', `${o.number} — ${reason}`, orderId); pushUser(o.customer_id, { title: 'عدّلت الإدارة طلبك', body: `${o.number} — ${reason}`, tag: `order-${orderId}`, url: `/orders/${orderId}` });
    if (o.status !== 'pending_admin') { notify(null, o.partner_id, 'owner', `عُدّل الطلب ${o.number}`, reason); pushStore(o.partner_id, { title: `عُدّل الطلب ${o.number}`, body: reason, tag: `order-${orderId}`, url: '/orders', urgent: true }); }
    emit({ type: 'order.updated', partnerId: o.status === 'pending_admin' ? null : o.partner_id, orderId, userId: o.customer_id, driverId: driverOf(orderId), payload: { number: o.number, change: 'items_edited' } });
    audit(actor, { action: 'order.edit_items', entity: 'order', entityId: orderId, partnerId: o.partner_id, before: { items: say(before), total: o.total }, after: { items: say(left), total, reason } });
  });
}

// ======================= status transitions =======================
/** Only what the system switched off when it sold out is switched on again. */
function giveBack(q: Map<string, number>) { for (const [pid, n] of q) run('UPDATE products SET stock = stock + ?, available = CASE WHEN auto_off = 1 AND stock + ? > 0 THEN 1 ELSE available END, auto_off = CASE WHEN stock + ? > 0 THEN 0 ELSE auto_off END WHERE id = ? AND stock IS NOT NULL', n, n, n, pid); }
/** Each order remembers whether it holds stock, so it is given back once and taken again if the order is reopened. */
function restoreStock(o: any) {
  if (!o.stock_held) return;
  for (const it of json<OrderItem[]>(o.items, [])) giveBack(new Map([[it.productId, it.qty]]));
  run('UPDATE orders SET stock_held = 0 WHERE id = ?', o.id);
}
function holdStockAgain(o: any) {
  if (o.stock_held) return; const items = json<OrderItem[]>(o.items, []); const q = new Map<string, number>();
  for (const i of items) if (get('SELECT 1 FROM products WHERE id = ?', i.productId)) q.set(i.productId, (q.get(i.productId) ?? 0) + i.qty); // a product deleted since has no stock to take
  takeStock(q, (pid) => items.find((i) => i.productId === pid)!.name); run('UPDATE orders SET stock_held = 1 WHERE id = ?', o.id);
}
const TITLES: Record<string, string> = { accepted: 'تم قبول طلبك', preparing: 'طلبك قيد التجهيز', ready: 'طلبك جاهز', out_for_delivery: 'طلبك في الطريق', completed: 'تم تسليم طلبك', rejected: 'تعذّر تنفيذ طلبك', cancelled: 'أُلغي طلبك' };

/** Single entry for every status change (partner, admin, driver, customer). */
export function transition(orderId: string, to: OrderStatus, actor: Actor, opts: { note?: string; prepMinutes?: number; force?: boolean; reason?: string } = {}) {
  return tx(() => {
    const o = get<any>('SELECT * FROM orders WHERE id = ?', orderId); if (!o) throw notFound('ORDER_NOT_FOUND');
    if (o.status === to) return serializeOrder(get<any>(`${ORDER_SELECT} WHERE o.id = ?`, orderId), { timeline: true }); // idempotent
    if (!opts.force && !canMove(o.status, to)) throw conflict('BAD_TRANSITION', `لا يمكن الانتقال من ${o.status} إلى ${to}`, { from: o.status, to });
    if (opts.force && !['pending_admin', 'new', 'accepted', 'preparing', 'ready', 'out_for_delivery', 'completed', 'rejected', 'cancelled'].includes(to)) throw bad('BAD_STATUS');
    const transfer = customerPays(o); if (transfer && o.status === 'pending_admin' && !['cancelled', 'rejected'].includes(to) && o.payment_status !== 'paid' && !opts.force) throw conflict('PAYMENT_REQUIRED', 'لم يتأكد وصول المبلغ بعد. أكّد الدفع أولاً');
    const t = now(); const sets: string[] = ['status = ?', 'updated_at = ?']; const vals: any[] = [to, t];
    if (to === 'accepted') { sets.push('accepted_at = ?', 'prep_minutes = ?'); vals.push(t, opts.prepMinutes ?? get<any>('SELECT prep_minutes FROM partners WHERE id = ?', o.partner_id)?.prep_minutes ?? 30); }
    if (to === 'ready') { sets.push('ready_at = ?'); vals.push(t); }
    if (to === 'out_for_delivery') { sets.push('picked_at = ?'); vals.push(t); }
    if (to === 'completed') { sets.push('delivered_at = ?', `payment_status = CASE WHEN ${CASH} THEN 'paid' ELSE payment_status END`); vals.push(t); if (!transfer) { const brought = !!driverOf(orderId); sets.push('cash_to = ?', 'cash_in_at = ?'); vals.push(brought && getSettings().driverCash === 'platform' ? 'platform' : '', brought ? null : t); } }
    if (to === 'rejected') { sets.push('reject_reason = ?'); vals.push(opts.reason ?? opts.note ?? ''); }
    if (to === 'cancelled') { sets.push('cancel_reason = ?'); vals.push(opts.reason ?? opts.note ?? ''); }
    // money already sent for an order that will not happen has to go back to the customer
    const ends = to === 'cancelled' || to === 'rejected'; const owed = transfer && ends && ['paid', 'review'].includes(o.payment_status); if (owed) sets.push("payment_status = 'refund'"); if (transfer && !ends && ['refund', 'refunded'].includes(o.payment_status)) sets.push(`payment_status = '${o.payment_status === 'refunded' ? 'unpaid' : o.paid_amount ? 'paid' : 'review'}'`);
    if (o.status === 'completed') { undoRewards(o); sets.push('delivered_at = NULL', "cash_to = ''", 'cash_in_at = NULL', `payment_status = CASE WHEN ${CASH} THEN 'unpaid' ELSE payment_status END`); }
    run(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`, ...vals, orderId);
    event(orderId, to, actor, opts.note ?? opts.reason ?? '');
    if (to === 'rejected' || to === 'cancelled') { restoreStock(o); giveBackPoints(o); closeDelivery(orderId); } else { holdStockAgain(o); takePointsAgain(o); }
    if (['pending_admin', 'new', 'accepted', 'preparing'].includes(to)) dropDelivery(orderId); // moved back by a manager: it will be offered again once ready
    if (to === 'ready') startDispatch(orderId, o);
    if (to === 'out_for_delivery') { run("UPDATE deliveries SET status = 'picked_up', picked_at = COALESCE(picked_at, ?), delivered_at = NULL WHERE order_id = ? AND driver_id IS NOT NULL AND status != 'picked_up'", t, orderId); syncDriver(driverOf(orderId)); }
    if (to === 'completed') { run("UPDATE deliveries SET status = 'delivered', delivered_at = ? WHERE order_id = ? AND status != 'delivered'", t, orderId); syncDriver(driverOf(orderId)); syncGoal(driverOf(orderId)); }
    const won = to === 'completed' ? rewardOrder(o) : 0;
    if (owed) alertAdmins('orders', { title: `أعد المبلغ إلى الزبون ${o.number}`, body: `${(o.paid_amount || o.total).toLocaleString('en-US')} ${getSettings().currencySymbol} — ${o.customer_name}${o.payment_status === 'review' ? ' — تحقق أولاً من وصوله' : ''}`, url: `/orders/${orderId}`, tag: `pay-${orderId}`, urgent: true, about: o.customer_id });
    touchPartner(o.partner_id);
    const word = `${o.number}${opts.reason ? ' — ' + opts.reason : ''}${won ? ` — ربحت ${points(won)}` : ''}`; if (TITLES[to]) notify(o.customer_id, null, null, TITLES[to], word, orderId);
    if (TITLES[to] && actor.id !== o.customer_id) pushUser(o.customer_id, { title: TITLES[to], body: word, tag: `order-${orderId}`, url: `/orders/${orderId}` });
    if (to === 'new') { notify(null, o.partner_id, 'owner', `طلب جديد ${o.number}`, ''); pushNewOrder(orderId, o.number, o.partner_id); }
    if (to === 'cancelled' && o.status !== 'pending_admin' && actor.role !== 'owner') pushStore(o.partner_id, { title: `أُلغي الطلب ${o.number}`, body: 'لا تجهّزه', tag: `order-${orderId}`, url: '/orders', urgent: true }); // the store may be preparing it with the app closed
    emit({ type: 'order.status', partnerId: o.partner_id, orderId, userId: o.customer_id, driverId: driverOf(orderId), actorId: actor.id, payload: { number: o.number, from: o.status, to, reason: opts.reason ?? opts.note ?? '' } });
    audit(actor, { action: `order.${to}`, entity: 'order', entityId: orderId, partnerId: o.partner_id, before: { status: o.status }, after: { status: to, reason: opts.reason ?? opts.note ?? '' }, detail: opts.force ? 'force' : '' });
    return serializeOrder(get<any>(`${ORDER_SELECT} WHERE o.id = ?`, orderId), { timeline: true });
  });
}

// ======================= delivery & dispatch =======================
function startDispatch(orderId: string, o: any) {
  const ex = get<any>('SELECT * FROM deliveries WHERE order_id = ?', orderId);
  if (ex?.driver_id && ['assigned', 'picked_up'].includes(ex.status)) { run("UPDATE deliveries SET status = 'assigned', picked_at = NULL WHERE order_id = ?", orderId); return; } // moved back from "on the way": the driver keeps it
  if (ex?.driver_id) { dropDelivery(orderId); } else if (ex?.status === 'searching') return;
  run("INSERT OR REPLACE INTO deliveries (order_id, driver_id, status, offered_at) VALUES (?, NULL, 'searching', ?)", orderId, now());
  const mode = getSettings().dispatchMode;
  emit({ type: mode === 'broadcast' ? 'delivery.offer' : 'delivery.unassigned', partnerId: o.partner_id, orderId, payload: { number: o.number, mode } }); // no address or name: drivers on duty read the offer itself
  if (mode === 'broadcast') pushFreeDrivers({ title: 'طلب جاهز للتوصيل', body: `${o.number} من ${partnerName(o.partner_id)}`, tag: `offer-${orderId}`, url: '/', urgent: true, ttl: 600 });
  else pushAdmins('orders', { title: `${o.number} جاهز وينتظر سائقاً`, body: partnerName(o.partner_id), tag: `order-${orderId}`, url: `/orders/${orderId}`, urgent: true });
}
const partnerName = (id: string): string => get<any>('SELECT name FROM partners WHERE id = ?', id)?.name ?? '';
const pushNewOrder = (id: string, number: string, partnerId: string, body = '') => pushStore(partnerId, { title: `طلب جديد ${number}`, body: body || 'بانتظار قبولك', tag: `order-${id}`, url: '/orders', urgent: true, ttl: 600 });
const pushLost = (orderId: string, driverId: string, title: string) => pushUser(driverId, { title, body: get<any>('SELECT number FROM orders WHERE id = ?', orderId)?.number ?? '', tag: `offer-${orderId}`, url: '/', urgent: true });
const driverOf = (orderId: string): string | null => get<any>('SELECT driver_id FROM deliveries WHERE order_id = ?', orderId)?.driver_id ?? null;
/** Counted from the deliveries themselves, so no correction or double completion can make them drift. "cancelled" = lost after pick-up. */
export function syncDriver(id: string | null) {
  if (id) run(`UPDATE drivers SET busy = EXISTS (SELECT 1 FROM deliveries WHERE driver_id = drivers.user_id AND status IN ('assigned','picked_up')),
    completed = (SELECT COUNT(*) FROM deliveries WHERE driver_id = drivers.user_id AND status = 'delivered'), cancelled = (SELECT COUNT(*) FROM deliveries WHERE driver_id = drivers.user_id AND status = 'failed' AND picked_at IS NOT NULL) WHERE user_id = ?`, id);
}
function closeDelivery(orderId: string) {
  const d = get<any>('SELECT * FROM deliveries WHERE order_id = ?', orderId); if (!d || d.status === 'failed') return;
  run("UPDATE deliveries SET status = 'failed' WHERE order_id = ?", orderId); syncDriver(d.driver_id); syncGoal(d.driver_id);
  if (d.driver_id) { emit({ type: 'delivery.cancelled', orderId, driverId: d.driver_id, payload: {} }); if (d.status !== 'delivered') pushLost(orderId, d.driver_id, 'أُلغي الطلب الذي معك'); } else emit({ type: 'delivery.offer_taken', orderId, payload: { reason: 'cancelled' } });
}
function dropDelivery(orderId: string) {
  const d = get<any>('SELECT * FROM deliveries WHERE order_id = ?', orderId); if (!d) return;
  run('DELETE FROM deliveries WHERE order_id = ?', orderId); syncDriver(d.driver_id); syncGoal(d.driver_id);
  if (d.driver_id && ['assigned', 'picked_up'].includes(d.status)) { emit({ type: 'delivery.cancelled', orderId, driverId: d.driver_id, payload: { reopened: true } }); pushLost(orderId, d.driver_id, 'سُحب منك هذا الطلب'); }
}

/** First driver to call wins; the UPDATE is conditional so two simultaneous accepts can never both succeed. */
export function driverAccept(driver: AuthUser, orderId: string) {
  return tx(() => {
    const dr = get<any>('SELECT * FROM drivers WHERE user_id = ?', driver.id);
    if (!dr || dr.approval !== 'approved') throw forbidden('DRIVER_NOT_APPROVED');
    if (!dr.online) throw conflict('DRIVER_OFFLINE', 'فعّل حالة «متصل» أولاً');
    const o = get<any>('SELECT * FROM orders WHERE id = ?', orderId); if (!o) throw notFound('ORDER_NOT_FOUND');
    if (o.status !== 'ready') throw conflict('NOT_READY', 'الطلب غير جاهز للتسليم');
    const r = run("UPDATE deliveries SET driver_id = ?, status = 'assigned', assigned_at = ?, assigned_by = ? WHERE order_id = ? AND status = 'searching' AND driver_id IS NULL", driver.id, now(), driver.id, orderId);
    if (changes(r) === 0) throw conflict('ALREADY_TAKEN', 'سبقك سائق آخر إلى هذا الطلب');
    syncDriver(driver.id);
    const a: Actor = { id: driver.id, name: driver.name, role: 'driver' };
    event(orderId, 'ready', a, `قبل السائق ${driver.name} الطلب`);
    notify(o.customer_id, null, null, 'تم تعيين سائق لطلبك', o.number, orderId); pushUser(o.customer_id, { title: 'تم تعيين سائق لطلبك', body: o.number, tag: `order-${orderId}`, url: `/orders/${orderId}` });
    emit({ type: 'delivery.assigned', partnerId: o.partner_id, orderId, userId: o.customer_id, driverId: driver.id, actorId: driver.id, payload: { number: o.number, driverName: driver.name } });
    emit({ type: 'delivery.offer_taken', orderId, payload: { by: driver.id } });
    audit(a, { action: 'delivery.accept', entity: 'order', entityId: orderId, partnerId: o.partner_id, after: { driverId: driver.id } });
    return serializeOrder(get<any>(`${ORDER_SELECT} WHERE o.id = ?`, orderId), { timeline: true });
  });
}

export function adminAssign(actor: Actor, orderId: string, driverId: string) {
  return tx(() => {
    const o = get<any>('SELECT * FROM orders WHERE id = ?', orderId); if (!o) throw notFound('ORDER_NOT_FOUND');
    if (!['ready', 'out_for_delivery'].includes(o.status)) throw conflict('NOT_READY', 'يمكن إسناد الطلب بعد أن يصبح جاهزاً');
    const dr = get<any>("SELECT d.*, u.name FROM drivers d JOIN users u ON u.id = d.user_id WHERE d.user_id = ? AND d.approval = 'approved' AND u.status = 'active'", driverId); if (!dr) throw bad('DRIVER_NOT_FOUND');
    const d = get<any>('SELECT * FROM deliveries WHERE order_id = ?', orderId);
    if (d?.status === 'delivered') throw conflict('ALREADY_DELIVERED');
    if (d?.driver_id && d.driver_id !== driverId && d.status !== 'failed') { emit({ type: 'delivery.cancelled', orderId, driverId: d.driver_id, payload: { reassigned: true } }); pushLost(orderId, d.driver_id, 'نُقل الطلب إلى سائق آخر'); }
    run(`INSERT INTO deliveries (order_id, driver_id, status, offered_at, assigned_at, assigned_by, reassigned) VALUES (?,?,?,?,?,?,0)
         ON CONFLICT(order_id) DO UPDATE SET driver_id = excluded.driver_id, status = ?, assigned_at = excluded.assigned_at, assigned_by = excluded.assigned_by, reassigned = reassigned + ?`,
      orderId, driverId, o.status === 'out_for_delivery' ? 'picked_up' : 'assigned', now(), now(), actor.id, o.status === 'out_for_delivery' ? 'picked_up' : 'assigned', d?.driver_id && d.driver_id !== driverId ? 1 : 0);
    syncDriver(driverId); if (d?.driver_id !== driverId) { syncDriver(d?.driver_id ?? null); pushUser(driverId, { title: 'أُسند إليك طلب', body: `${o.number} من ${partnerName(o.partner_id)}`, tag: `offer-${orderId}`, url: '/', urgent: true }); }
    event(orderId, o.status, actor, `أسند ${actor.name} الطلب إلى ${dr.name}`);
    emit({ type: 'delivery.assigned', partnerId: o.partner_id, orderId, userId: o.customer_id, driverId, actorId: actor.id, payload: { number: o.number, driverName: dr.name, manual: true } });
    emit({ type: 'delivery.offer_taken', orderId, payload: { by: driverId } });
    audit(actor, { action: 'delivery.assign', entity: 'order', entityId: orderId, partnerId: o.partner_id, before: { driverId: d?.driver_id ?? null }, after: { driverId } });
    return serializeOrder(get<any>(`${ORDER_SELECT} WHERE o.id = ?`, orderId), { timeline: true });
  });
}

export function driverStep(driver: AuthUser, orderId: string, step: 'pickup' | 'deliver') {
  return tx(() => {
    const d = get<any>('SELECT * FROM deliveries WHERE order_id = ?', orderId);
    if (!d || d.driver_id !== driver.id) throw forbidden('NOT_YOUR_ORDER');
    const a: Actor = { id: driver.id, name: driver.name, role: 'driver' };
    if (step === 'pickup') { if (d.status !== 'assigned') throw conflict('BAD_STATE'); run("UPDATE deliveries SET status = 'picked_up', picked_at = ? WHERE order_id = ?", now(), orderId); return transition(orderId, 'out_for_delivery', a, { note: 'استلم السائق الطلب' }); }
    if (d.status !== 'picked_up') throw conflict('BAD_STATE', 'استلم الطلب أولاً');
    return transition(orderId, 'completed', a, { note: 'سلّم السائق الطلب للزبون' });
  });
}

export function customerCancel(customer: AuthUser, orderId: string, reason: string) {
  const o = get<any>('SELECT * FROM orders WHERE id = ? AND customer_id = ?', orderId, customer.id); if (!o) throw notFound('ORDER_NOT_FOUND');
  const st = getSettings();
  const okStatus = ['pending_admin', 'new'].includes(o.status) || (o.status === 'accepted' && st.cancelAfterAccept); const notYetPaid = o.status === 'pending_admin' && o.payment_status === 'unpaid' && customerPays(o); // nothing has started
  if (!notYetPaid && (!st.cancelWindowMinutes || !okStatus || cancelWindowLeft(o) <= 0)) throw conflict('CANCEL_WINDOW_CLOSED', 'انتهت مهلة إلغاء الطلب');
  return transition(orderId, 'cancelled', { id: customer.id, name: customer.name, role: 'customer' }, { reason: reason || 'ألغاه العميل' });
}
