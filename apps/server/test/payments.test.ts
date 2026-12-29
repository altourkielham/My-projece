/** Sham Cash and other transfers: the money is confirmed by a manager before the store sees the order. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import { D, DIR, api, boot, customer, driver, order, partner, product, shutdown, superAdmin } from './helper.ts';
let A = '', p: Awaited<ReturnType<typeof partner>>, x: any; const SC = { paymentMethodId: 'pm_shamcash' };
const ACC = { name: 'شام كاش', details: 'حوّل المبلغ ثم اكتب رقم العملية', account: '1234 5678', holder: 'منصة براق', active: true };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
before(async () => { await boot(); A = await superAdmin(); p = await partner(A); x = await product(A, p.id); }); after(shutdown);
const buy = async (c: string, over: any = {}) => (await order(c, p.id, x, { ...SC, ...over })).body.order;
const pay = (c: string, id: string, ref: string, image?: string) => api('POST', `/api/orders/${id}/payment`, { ref, image }, c); const mgr = (id: string, b: any, t = A) => api('POST', `/api/admin/orders/${id}/payment`, b, t);
const see = async (c: string, id: string) => (await api('GET', `/api/orders/${id}`, undefined, c)).body.order; const storeSees = async (id: string) => (await api('GET', '/api/partner/orders', undefined, p.token)).body.orders.some((o: any) => o.id === id);
const titles = async (t: string) => (await api('GET', '/api/me/notifications', undefined, t)).body.notifications.map((n: any) => n.title); let n = 0; const ref = () => `TX${700000 + n++}`;

test('only cash and Sham Cash exist, and Sham Cash stays off until the owner writes the account number', async () => {
  assert.deepEqual((await api('GET', '/api/config')).body.paymentMethods.map((m: any) => m.id), ['pm_cash']); const c = await customer(); assert.equal((await order(c, p.id, x, SC)).body.code, 'PAYMENT_UNAVAILABLE');
  assert.equal((await api('PUT', '/api/admin/payment-methods/pm_shamcash', { ...ACC, account: '' }, A)).body.code, 'ACCOUNT_REQUIRED'); assert.equal((await api('PUT', '/api/admin/payment-methods/pm_shamcash', ACC, p.token)).status, 403); assert.equal((await api('PUT', '/api/admin/payment-methods/pm_shamcash', ACC, A)).status, 200);
  assert.deepEqual((await api('GET', '/api/config')).body.paymentMethods.map((m: any) => m.id), ['pm_cash', 'pm_shamcash']); assert.ok((await api('GET', '/api/partners/rest_maestro')).body.partner.paymentMethodIds.includes('pm_shamcash')); assert.ok((await api('GET', `/api/partners/${p.id}`)).body.partner.paymentMethodIds.includes('pm_shamcash'), 'a new store has it too');
});

test('the whole way: transfer, check, store, driver, delivered, and the money is counted once', async () => {
  const c = await customer('هدى'), other = await customer(); const o = await buy(c); assert.equal(o.status, 'pending_admin'); assert.equal(o.payTo.account, '1234 5678'); assert.ok(o.payBefore > Date.now()); assert.equal(await storeSees(o.id), false, 'the store does not see an unpaid transfer');
  assert.equal((await api('POST', `/api/admin/orders/${o.id}/status`, { to: 'new' }, A)).body.code, 'PAYMENT_REQUIRED'); assert.equal((await mgr(o.id, { action: 'reject', reason: 'لا شيء' })).body.code, 'NOTHING_TO_REVIEW');
  assert.equal((await pay(other, o.id, 'TX1111')).status, 404); assert.equal((await pay(c, o.id, '١٢')).body.code, 'BAD_REF'); const sent = await pay(c, o.id, ' tx-٩٠٠ ١٢٣ ', PNG); assert.equal(sent.status, 200); assert.equal(sent.body.order.paymentStatus, 'review'); assert.equal(sent.body.order.paymentRef, 'TX900123'); assert.equal(sent.body.order.payBefore, null);
  assert.ok((await titles(A)).some((t: string) => t.startsWith('تحويل بانتظار تأكيدك'))); const list = (await api('GET', '/api/admin/orders?payment=review', undefined, A)).body; assert.equal(list.payments.review, 1); assert.equal(list.waiting, 1); assert.equal(list.orders[0].id, o.id); assert.equal((await api('GET', '/api/admin/orders?q=TX900123', undefined, A)).body.total, 1);
  // the receipt: its customer and the managers, nobody else, and not through a public address
  assert.equal((await api('GET', `/api/orders/${o.id}/receipt`, undefined, c)).status, 200); assert.equal((await api('GET', `/api/admin/orders/${o.id}/receipt`, undefined, A)).status, 200); for (const t of [other, p.token]) assert.notEqual((await api('GET', `/api/orders/${o.id}/receipt`, undefined, t)).status, 200); assert.equal((await api('GET', `/api/admin/orders/${o.id}/receipt`, undefined, p.token)).status, 403);
  const f = readdirSync(join(DIR, 'receipts')); assert.equal(f.length, 1); assert.equal((await api('GET', `/uploads/${f[0]}`)).status, 404); assert.equal((await api('GET', `/uploads/../receipts/${f[0]}`)).status, 404); assert.equal((await api('GET', `/uploads/%2e%2e/receipts/${f[0]}`)).status >= 400, true);
  assert.equal((await mgr(o.id, { action: 'confirm' }, p.token)).status, 403); assert.equal((await mgr(o.id, { action: 'confirm', amount: 5 })).body.code, 'SHORT_PAYMENT'); assert.equal((await mgr(o.id, { action: 'confirm' })).status, 200); assert.equal((await mgr(o.id, { action: 'confirm' })).status, 200, 'a second tap changes nothing');
  assert.equal(await storeSees(o.id), true); const so = (await api('GET', '/api/partner/orders', undefined, p.token)).body.orders.find((y: any) => y.id === o.id); assert.equal(so.status, 'new'); assert.equal(so.paymentStatus, 'paid'); assert.equal(so.payTo, undefined); assert.equal(so.paymentRef, undefined, 'the store does not get the transfer details');
  const d = await driver(A); for (const to of ['accepted', 'preparing', 'ready']) assert.equal((await api('POST', `/api/partner/orders/${o.id}/status`, { to, prepMinutes: 5 }, p.token)).status, 200); assert.equal((await api('POST', `/api/driver/offers/${o.id}/accept`, {}, d.token)).status, 200); await api('POST', `/api/driver/deliveries/${o.id}/pickup`, {}, d.token); assert.equal((await api('POST', `/api/driver/deliveries/${o.id}/deliver`, {}, d.token)).status, 200);
  const done = await see(c, o.id); assert.equal(done.status, 'completed'); assert.equal(done.paymentStatus, 'paid'); assert.equal(done.timeline.filter((t: any) => t.status === 'new').length, 1); const st = (await api('GET', '/api/partner/statement', undefined, p.token)).body.statement; assert.equal(st.owedToPartner, o.subtotal - Math.round(o.subtotal * D.get<any>('SELECT commission_rate AS r FROM orders WHERE id = ?', o.id)!.r / 100), 'the platform holds the money and owes the store its share');
});

test('one transaction number pays one order, also when two people send it at once', async () => {
  const c1 = await customer(), c2 = await customer(); const a = await buy(c1), b = await buy(c2); const r = ref(); const both = await Promise.all([pay(c1, a.id, r), pay(c2, b.id, r.toLowerCase())]); assert.deepEqual(both.map((y) => y.status).sort(), [200, 409]);
  await mgr(a.id, { action: 'reject', reason: 'لم يصل المبلغ' }); for (const [c, id] of [[c1, a.id], [c2, b.id]]) if ((await see(c, id)).paymentStatus === 'review') await mgr(id, { action: 'reject', reason: 'لم يصل المبلغ' });
  const o1 = await see(c1, a.id); assert.equal(o1.paymentStatus, 'unpaid'); assert.equal(o1.paymentNote, 'لم يصل المبلغ'); assert.ok((await titles(c1)).includes('لم نجد تحويلك')); assert.equal((await pay(c1, a.id, ref())).status, 200, 'they can correct the number');
});

test('guessing numbers is stopped', async () => { const c1 = await customer(), c2 = await customer(); const a = await buy(c1), b = await buy(c2); const r = ref(); await pay(c1, a.id, r); const codes: number[] = []; for (let i = 0; i < 12; i++) codes.push((await pay(c2, b.id, r)).status); assert.ok(codes.includes(429), codes.join()); });

test('a cancelled order that was paid is marked to be given back; what never arrived is not', async () => {
  const c = await customer(); const a = await buy(c); const r = ref(); await pay(c, a.id, r); await mgr(a.id, { action: 'confirm' }); assert.equal((await api('POST', `/api/partner/orders/${a.id}/status`, { to: 'rejected', reason: 'نفدت المواد' }, p.token)).status, 200);
  assert.equal((await see(c, a.id)).paymentStatus, 'refund'); assert.ok((await titles(A)).some((t: string) => t.startsWith('أعد المبلغ إلى الزبون'))); assert.equal((await api('POST', '/api/auth/delete-account', { password: 'Customer-1' }, c)).body.code, 'REFUND_DUE'); assert.equal((await mgr(a.id, { action: 'nothing' })).body.code, 'NOTHING_TO_REFUND', 'the money did arrive');
  assert.equal((await mgr(a.id, { action: 'refunded', how: 'حُوّل إلى حسابه' })).status, 200); const o = await see(c, a.id); assert.equal(o.paymentStatus, 'refunded'); assert.equal(o.paymentNote, 'حُوّل إلى حسابه'); assert.equal((await mgr(a.id, { action: 'refunded', how: 'مرة ثانية' })).body.code, 'NOTHING_TO_REFUND'); assert.equal((await mgr(a.id, { action: 'confirm' })).body.code, 'ORDER_CLOSED');
  const b = await buy(c); await pay(c, b.id, ref()); await api('POST', `/api/admin/orders/${b.id}/status`, { to: 'cancelled', reason: 'خطأ' }, A); assert.equal((await see(c, b.id)).paymentStatus, 'refund'); assert.equal((await mgr(b.id, { action: 'nothing' })).status, 200); assert.equal((await see(c, b.id)).paymentStatus, 'unpaid');
});

test('an unpaid order lets its goods go after the time given, a sent transfer never does', async () => {
  const { dropUnpaid } = await import('../src/lib/payments.ts'); const y = await product(A, p.id, { stock: 5 }); const c = await customer(); const a = (await order(c, p.id, y, SC)).body.order, b = (await order(c, p.id, y, SC)).body.order; await pay(c, b.id, ref()); D.run('UPDATE orders SET created_at = created_at - 2400000, payment_at = NULL WHERE id IN (?, ?)', a.id, b.id); dropUnpaid();
  assert.equal((await see(c, a.id)).status, 'cancelled'); assert.equal((await see(c, a.id)).paymentStatus, 'unpaid'); assert.equal((await see(c, b.id)).status, 'pending_admin'); assert.equal(D.get<any>('SELECT stock FROM products WHERE id = ?', y.id)!.stock, 4); assert.equal((await pay(c, a.id, ref())).body.code, 'ORDER_CLOSED');
  const late = await buy(c); D.run('UPDATE orders SET created_at = created_at - 1200000 WHERE id = ?', late.id); assert.equal((await api('POST', `/api/orders/${late.id}/cancel`, {}, c)).status, 200, 'cancelling before paying needs no time window');
});

test('a paid transfer cannot be raised above what arrived, nor flipped by hand', async () => {
  const c = await customer(); const o = await buy(c); assert.equal((await api('POST', `/api/orders/${o.id}/items`, { lines: [{ productId: x.id, qty: 1 }] }, c)).status, 200, 'adding is possible before paying'); const now_ = await see(c, o.id); assert.equal(now_.subtotal, 20000); await pay(c, o.id, ref()); assert.equal((await api('POST', `/api/orders/${o.id}/items`, { lines: [{ productId: x.id, qty: 1 }] }, c)).body.code, 'ORDER_PAID');
  await mgr(o.id, { action: 'confirm' }); assert.equal((await api('PATCH', `/api/admin/orders/${o.id}`, { paymentStatus: 'unpaid', reason: 'تجربة' }, A)).body.code, 'USE_PAYMENT_BUTTONS'); assert.equal((await api('PATCH', `/api/admin/orders/${o.id}`, { deliveryFee: 99000, reason: 'تجربة' }, A)).body.code, 'ABOVE_PAID'); assert.equal((await api('POST', `/api/admin/orders/${o.id}/items`, { items: [{ index: 0, qty: 9 }], reason: 'تجربة' }, A)).body.code, 'ABOVE_PAID');
});

test('delivery becomes free from the amount the store chose', async () => {
  const q = await partner(A, { deliveryFee: 5000, freeFrom: 30000 }); const y = await product(A, q.id); const c = await customer(); const quote = async (qty: number) => (await api('POST', '/api/orders/quote', { partnerId: q.id, lines: [{ productId: y.id, qty }] }, c)).body; assert.equal((await quote(2)).deliveryFee, 5000); assert.equal((await quote(3)).deliveryFee, 0); assert.equal((await quote(2)).freeFrom, 30000);
  const o = (await order(c, q.id, y, { lines: [{ productId: y.id, qty: 2 }] })).body.order; assert.equal(o.total, 25000); await api('POST', `/api/orders/${o.id}/items`, { lines: [{ productId: y.id, qty: 1 }] }, c); assert.equal((await see(c, o.id)).total, 30000); assert.equal((await api('PATCH', '/api/partner/me', { freeFrom: 0 }, q.token)).status, 200); assert.equal((await quote(3)).deliveryFee, 5000);
});

test('receipts travel with the full backup, and are erased with the account and after three months', async () => {
  const c = await customer('منى'); const o = await buy(c); await pay(c, o.id, ref(), PNG); const name = D.get<any>('SELECT payment_proof AS f FROM orders WHERE id = ?', o.id)!.f; const file = join(DIR, 'receipts', name); assert.ok(existsSync(file)); const link = (await api('POST', '/api/admin/backups/full', {}, A)).body.url; const b = await api('GET', link); if (b.status === 200) assert.ok(gunzipSync(b.body).includes(Buffer.from(`./receipts/${name}`)));
  assert.equal(b.status, 200); await mgr(o.id, { action: 'confirm' }); await api('POST', `/api/admin/orders/${o.id}/status`, { to: 'completed', reason: 'سُلّم', force: true }, A); const { purgeReceipts } = await import('../src/lib/payments.ts'); purgeReceipts(); assert.ok(existsSync(file)); assert.equal((await api('POST', '/api/auth/delete-account', { password: 'Customer-1' }, c)).status, 200); assert.equal(existsSync(file), false);
  const c2 = await customer(); const o2 = await buy(c2); await pay(c2, o2.id, ref(), PNG); await mgr(o2.id, { action: 'confirm' }); await api('POST', `/api/admin/orders/${o2.id}/status`, { to: 'completed', reason: 'سُلّم', force: true }, A); D.run('UPDATE orders SET updated_at = 1 WHERE id = ?', o2.id); purgeReceipts(); assert.equal((await see(c2, o2.id)).hasReceipt, false);
});
