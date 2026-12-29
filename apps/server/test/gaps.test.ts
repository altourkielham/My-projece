/** What the full audit of 2026-12-29 added. */
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import ExcelJS from 'exceljs';
import { D, api, boot, customer, driver, order, partner, product, shutdown, superAdmin } from './helper.ts';
let A = ''; before(async () => { await boot(); A = await superAdmin(); }); after(shutdown);
const notes = async (t: string) => (await api('GET', '/api/me/notifications', undefined, t)).body; const titles = async (t: string) => (await notes(t)).notifications.map((n: any) => n.title);
const book = async (b: Buffer) => { const w = new ExcelJS.Workbook(); await w.xlsx.load(b as any); return w; };
const sub = async (perms: Record<string, boolean>) => { const email = `s${Math.random()}@test.local`; const r = await api('POST', '/api/admin/admins', { name: 'مدير فرعي', email, password: 'Sub-Admin-1', permissions: perms }, A); assert.equal(r.status, 200); return (await api('POST', '/api/auth/login', { identifier: email, password: 'Sub-Admin-1', app: 'admin' })).body.token as string; };

test('a notice from the manager is listed for exactly the people it was meant for, and counted until read', async () => {
  const p1 = await partner(A), p2 = await partner(A), d = await driver(A), c = await customer();
  await api('POST', '/api/admin/notify', { title: 'للمتاجر', to: 'owner' }, A); await api('POST', '/api/admin/notify', { title: 'للسائقين', to: 'driver' }, A); await api('POST', '/api/admin/notify', { title: 'للكل', to: 'all' }, A); await api('POST', '/api/admin/notify', { title: 'لمتجر واحد', to: 'owner', partnerId: p1.id }, A);
  assert.deepEqual((await titles(p1.token)).sort(), ['للكل', 'للمتاجر', 'لمتجر واحد'].sort()); assert.deepEqual((await titles(p2.token)).sort(), ['للكل', 'للمتاجر'].sort()); assert.deepEqual((await titles(d.token)).sort(), ['للسائقين', 'للكل'].sort()); assert.deepEqual(await titles(c), ['للكل']);
  assert.equal((await notes(p1.token)).unread, 3); await api('POST', '/api/me/notifications/read', {}, p1.token); assert.equal((await notes(p1.token)).unread, 0); assert.equal((await notes(p2.token)).unread, 2);
  assert.deepEqual(await titles(await customer()), [], 'someone who joined later does not get old notices');
});

test('messages, complaints and driver applications reach the managers in charge, and only them', async () => {
  const p = await partner(A), c = await customer('سامر'); const onlyDrivers = await sub({ drivers: true });
  await api('POST', '/api/me/support', { text: 'أين طلبي؟' }, c); await api('POST', '/api/me/support', { text: 'رجاءً' }, c); await api('POST', '/api/partner/support', { text: 'سؤال عن العمولة' }, p.token); await api('POST', '/api/complaints', { subject: 'تأخير', body: 'تأخر الطلب ساعة' }, c);
  await api('POST', '/api/auth/otp/request', { phone: '0951234567' }); const code = /\d{4,8}/.exec((await api('GET', `/api/dev/outbox?to=${encodeURIComponent('+963951234567')}`)).body.items[0].body)![0];
  assert.equal((await api('POST', '/api/driver/apply', { code, name: 'سائق جديد', phone: '0951234567', password: 'Driver-1x', vehicle: 'دراجة' })).status, 200);
  const t = await titles(A); assert.equal(t.filter((x: string) => x === 'رسالة من سامر').length, 1, 'a run of messages makes one notice'); for (const x of ['شكوى جديدة', 'طلب انضمام سائق']) assert.ok(t.includes(x), x); assert.ok(t.some((x: string) => x.startsWith('رسالة من متجر')));
  assert.deepEqual(await titles(onlyDrivers), ['طلب انضمام سائق']);
  const th = (await api('GET', '/api/admin/support', undefined, A)).body.threads; assert.equal(th.filter((x: any) => x.waiting).length, 2); await api('POST', `/api/admin/support/rest:${p.id}`, { text: 'أهلاً' }, A); assert.equal((await api('GET', '/api/admin/support', undefined, A)).body.threads.filter((x: any) => x.waiting).length, 1);
  assert.ok((await titles(p.token)).includes('رسالة من الإدارة'));
});

test('an order nobody answers is reported to the managers once', async () => {
  const { watchOrders, endForgottenShifts } = await import('../src/lib/watch.ts'); const p = await partner(A); const x = await product(A, p.id); const c = await customer(); const o = (await order(c, p.id, x)).body.order;
  const late = async () => (await titles(A)).filter((t: string) => t === 'المتجر لم يردّ على الطلب').length; watchOrders(); assert.equal(await late(), 0, 'not yet late');
  D.run('UPDATE orders SET updated_at = updated_at - 400000 WHERE id = ?', o.id); watchOrders(); watchOrders(); assert.equal(await late(), 1);
  for (const to of ['accepted', 'preparing', 'ready']) await api('POST', `/api/partner/orders/${o.id}/status`, { to, prepMinutes: 10 }, p.token); D.run('UPDATE deliveries SET offered_at = offered_at - 400000 WHERE order_id = ?', o.id); watchOrders(); watchOrders(); assert.equal((await titles(A)).filter((t: string) => t === 'طلب جاهز بلا سائق').length, 1);
  const d = await driver(A); endForgottenShifts(); assert.equal(D.get<any>('SELECT online FROM drivers WHERE user_id = ?', d.id)!.online, 1); D.run('UPDATE users SET last_seen_at = 1 WHERE id = ?', d.id); D.run('UPDATE drivers SET last_location_at = NULL WHERE user_id = ?', d.id); endForgottenShifts(); assert.equal(D.get<any>('SELECT online FROM drivers WHERE user_id = ?', d.id)!.online, 0);
});

test('a saved address can be corrected, but not somebody else’s', async () => {
  const c = await customer(), other = await customer(); await api('POST', '/api/me/addresses', { label: 'المنزل', text: 'دمشق، المزة' }, c); const a = (await api('GET', '/api/me/addresses', undefined, c)).body.addresses[0];
  assert.equal((await api('PUT', `/api/me/addresses/${a.id}`, { label: 'العمل', text: 'دمشق، البرامكة', lat: 33.5, lng: 36.28 }, other)).status, 404); assert.equal((await api('PUT', `/api/me/addresses/${a.id}`, { label: 'العمل', text: 'دمشق، البرامكة', lat: 33.5, lng: 36.28 }, c)).status, 200);
  const b = (await api('GET', '/api/me/addresses', undefined, c)).body.addresses; assert.equal(b.length, 1); assert.equal(b[0].text, 'دمشق، البرامكة'); assert.equal(b[0].lat, 33.5);
});

test('the manager corrects the lines of an order: stock, money, history and both sides are told', async () => {
  const p = await partner(A); const x = await product(A, p.id, { name: 'أ', price: 10000, stock: 5 }), y = await product(A, p.id, { name: 'ب', price: 3000 }); const c = await customer(); await api('PATCH', `/api/admin/partners/${p.id}`, { commissionRate: 10 }, A);
  const o = (await order(c, p.id, x, { lines: [{ productId: x.id, qty: 3 }, { productId: y.id, qty: 1 }] })).body.order; const stock = () => D.get<any>('SELECT stock FROM products WHERE id = ?', x.id)!.stock; assert.equal(stock(), 2);
  const go = (items: any[], reason = 'نفد المنتج', t = A) => api('POST', `/api/admin/orders/${o.id}/items`, { items, reason }, t);
  assert.equal((await go([{ index: 0, qty: 1 }], 'سبب', p.token)).status, 403); assert.equal((await go([{ index: 0, qty: 0 }, { index: 1, qty: 0 }])).body.code, 'EMPTY_ORDER'); assert.equal((await go([{ index: 0, qty: 9 }])).status, 409); assert.equal(stock(), 2, 'a refused change moves nothing');
  const r = await go([{ index: 0, qty: 1 }, { index: 1, qty: 0 }]); assert.equal(r.status, 200); assert.equal(r.body.order.items.length, 1); assert.equal(r.body.order.subtotal, 10000); assert.equal(r.body.order.commissionAmount, 1000); assert.equal(r.body.order.total, 10000 + o.deliveryFee); assert.equal(stock(), 4); assert.ok(r.body.order.timeline.some((t: any) => t.status === 'edited' && t.note === 'نفد المنتج'));
  assert.ok((await titles(c)).includes('عدّلت الإدارة طلبك')); assert.ok(D.get("SELECT 1 FROM audit_log WHERE action = 'order.edit_items' AND entity_id = ?", o.id));
  await api('POST', `/api/admin/orders/${o.id}/status`, { to: 'cancelled', reason: 'اختبار' }, A); assert.equal(stock(), 5, 'cancelling gives back exactly what is still held'); assert.equal((await go([{ index: 0, qty: 2 }])).status, 409);
});

test('payment methods are added and edited by the manager, chosen per store, and settled on the right side', async () => {
  const p = await partner(A), q = await partner(A); const x = await product(A, p.id); const c = await customer(); assert.equal((await api('POST', '/api/admin/payment-methods', { name: 'حوالة', kind: 'manual' }, p.token)).status, 403);
  const pm = (await api('POST', '/api/admin/payment-methods', { name: 'حوالة يدوية', details: 'اسم المستلم', kind: 'manual', account: '0999' }, A)).body.id; assert.equal((await order(c, p.id, x, { paymentMethodId: pm })).body.code, 'PAYMENT_UNAVAILABLE', 'a store accepts only what was chosen for it');
  await api('PATCH', `/api/admin/partners/${p.id}`, { paymentMethodIds: ['pm_cash', pm], commissionRate: 10 }, A); const o = (await order(c, p.id, x, { paymentMethodId: pm })).body.order; assert.ok(o); await api('POST', `/api/admin/orders/${o.id}/status`, { to: 'new', force: true, reason: 'زبون موثوق' }, A); for (const to of ['accepted', 'preparing', 'ready']) await api('POST', `/api/partner/orders/${o.id}/status`, { to, prepMinutes: 5 }, p.token); await api('POST', `/api/admin/orders/${o.id}/status`, { to: 'completed', reason: 'سُلّم', force: true }, A);
  const row = D.get<any>('SELECT payment_status FROM orders WHERE id = ?', o.id)!; assert.equal(row.payment_status, 'unpaid', 'a transfer is paid when a manager says so'); const st = (await api('GET', '/api/partner/statement', undefined, p.token)).body.statement; assert.equal(st.owedToPartner, 9000); assert.equal(st.owedByPartner, 0); assert.equal(st.unpaid, 10000 + o.deliveryFee);
  await api('PUT', `/api/admin/payment-methods/${pm}`, { name: 'حوالة', account: '0999', active: true, everyStore: true }, A); assert.ok((await api('GET', `/api/partners/${q.id}`)).body.partner.paymentMethodIds.includes(pm)); assert.ok((await api('GET', '/api/config')).body.paymentMethods.some((m: any) => m.name === 'حوالة'));
});

test('more than a hundred stores: pages, home rows, favourites and pick lists stay complete', async () => {
  const t = Date.now(); D.tx(() => { for (let i = 0; i < 640; i++) D.run("INSERT INTO partners (id, kind, name, hours, created_at, updated_at) VALUES (?, 'grocery', ?, ?, ?, ?)", `bulk_${i}`, `بقالة ${String(i).padStart(4, '0')}`, JSON.stringify(Array(7).fill({ open: true, from: '00:00', to: '23:59' })), t, t); });
  const seen = new Set<string>(); let total = 0; for (let offset = 0; ; offset += 100) { const r = (await api('GET', `/api/partners?kind=grocery&limit=100&offset=${offset}`)).body; total = r.total; if (!r.partners.length) break; r.partners.forEach((p: any) => seen.add(p.id)); } assert.equal(total, 640); assert.equal(seen.size, 640);
  assert.equal((await api('GET', '/api/partners?kind=grocery&open=1&limit=5&offset=600')).body.partners.length, 5); assert.equal((await api('GET', '/api/admin/partners/names', undefined, A)).body.partners.length, D.get<any>('SELECT COUNT(*) AS c FROM partners')!.c);
  const c = await customer(); await api('POST', '/api/me/favorites/bulk_639', {}, c); const f = (await api('GET', '/api/me/favorites', undefined, c)).body; assert.equal(f.partners[0].id, 'bulk_639');
});

test('a section can hold picked stores, and the home rows follow the published layout', async () => {
  const p1 = await partner(A, { name: 'برغر الشام' }), p2 = await partner(A, { name: 'شاورما حلب' }), p3 = await partner(A, { name: 'مطعم ثالث' }); const cfg = (await api('GET', '/api/admin/config', undefined, A)).body.config; const main = cfg.sections.find((s: any) => s.kind === 'restaurant');
  cfg.sections.push({ id: 'sub_burger', name: 'برغر', kind: 'restaurant', icon: 'restaurants', image: '', visible: true, comingSoon: false, order: 0, parentId: main.id, link: { type: 'partners', partnerIds: [p2.id, p1.id] } });
  assert.equal((await api('PUT', '/api/admin/config/draft', { config: cfg }, A)).status, 200); assert.equal((await api('GET', '/api/partners?section=sub_burger')).status, 404, 'a draft stays private'); const { token } = (await api('POST', '/api/admin/config/preview-token', {}, A)).body; assert.equal((await api('GET', `/api/partners?section=sub_burger&preview=${token}`)).body.total, 2);
  await api('POST', '/api/admin/config/publish', {}, A); const r = (await api('GET', '/api/partners?section=sub_burger')).body; assert.deepEqual(r.partners.map((p: any) => p.id), [p2.id, p1.id], 'in the order chosen by the manager');
  const g = (await api('GET', '/api/home')).body.groups.find((x: any) => x.sectionId === main.id); assert.ok(g.total >= 3 && g.partners.length <= 6); await api('PATCH', `/api/admin/partners/${p2.id}`, { status: 'suspended' }, A); assert.equal((await api('GET', '/api/partners?section=sub_burger')).body.total, 1); assert.ok(p3.id);
});

test('reduced products are listed on the offers page and nothing else is', async () => {
  const p = await partner(A); const a = await product(A, p.id, { name: 'مخفّض', price: 10000, discountPrice: 7000 }), b = await product(A, p.id, { name: 'عادي' }), s = await product(A, p.id, { name: 'حجم مخفّض', price: 5000, sizes: [{ id: 's1', name: 'وسط', price: 5000, salePrice: 4000 }] }); await product(A, p.id, { name: 'مخفي', price: 10000, discountPrice: 1, hidden: true });
  const ids = (await api('GET', '/api/offers')).body.products.filter((x: any) => x.partnerId === p.id).map((x: any) => x.id); assert.deepEqual(ids.sort(), [a.id, s.id].sort()); assert.ok(b.id);
});

test('reports: the daily, monthly and store figures agree, and the money columns need the permission', async () => {
  const p = await partner(A); const x = await product(A, p.id, { price: 20000 }); const c = await customer(); await api('PATCH', `/api/admin/partners/${p.id}`, { commissionRate: 10, deliveryFee: 5000 }, A);
  for (const paid of [true, false]) { const o = (await order(c, p.id, x)).body.order; assert.ok(o); if (paid) await api('POST', `/api/admin/orders/${o.id}/status`, { to: 'completed', reason: 'سُلّم', force: true }, A); else await api('POST', `/api/admin/orders/${o.id}/status`, { to: 'cancelled', reason: 'ألغاه' }, A); }
  const r = (await api('GET', '/api/partner/report?by=day', undefined, p.token)).body; assert.equal(r.rows.length, 1); assert.deepEqual([r.totals.orders, r.totals.completed, r.totals.cancelled, r.totals.subtotal, r.totals.delivery, r.totals.total, r.totals.commission, r.totals.net, r.totals.collected], [2, 1, 1, 20000, 5000, 25000, 2000, 18000, 25000]); assert.deepEqual({ ...r.rows[0], period: undefined }, { ...r.totals, period: undefined });
  assert.equal((await api('GET', '/api/partner/report?by=month', undefined, p.token)).body.rows[0].period.length, 7);
  const f = (await api('GET', '/api/admin/finance', undefined, A)).body.partners.find((z: any) => z.id === p.id); assert.equal(f.period.net, 18000); assert.equal(f.balance, -2000); assert.equal((await api('GET', `/api/admin/finance?from=${Date.now() + 1000}&to=${Date.now() + 2000}`, undefined, A)).body.partners.find((z: any) => z.id === p.id).period.orders, 0);
  const w = await book((await api('GET', '/api/partner/report/export', undefined, p.token)).body); assert.deepEqual(w.worksheets.map((s) => s.name), ['يومي', 'شهري', 'الطلبات', 'التسويات']); assert.equal(w.worksheets[2].rowCount, 3);
  await api('PATCH', `/api/admin/partners/${p.id}/owner`, { permissions: { finance: false } }, A); const hid = (await api('GET', '/api/partner/report', undefined, p.token)).body; assert.equal(hid.totals.net, undefined); assert.equal(hid.rows[0].commission, undefined); const w2 = await book((await api('GET', '/api/partner/report/export', undefined, p.token)).body); assert.ok(!w2.worksheets[0].getRow(1).values!.toString().includes('العمولة')); assert.equal(w2.worksheets.length, 3);
  for (const u of ['/api/admin/finance/export', `/api/admin/partners/${p.id}/statement/export`]) { const e = await api('GET', u, undefined, A); assert.equal(e.status, 200); assert.ok((await book(e.body)).worksheets.length >= 3); assert.equal((await api('GET', u, undefined, p.token)).status, 403); }
});

test('the full copy holds the database and the photos, for the owner only, through a link that works once', async () => {
  const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(700, 7)]).toString('base64')}`; const up = (await api('POST', '/api/uploads', { dataUrl: png }, A)).body.url as string; const s = await sub({ settings: true }); assert.equal((await api('POST', '/api/admin/backups/full', {}, s)).status, 403);
  const { url } = (await api('POST', '/api/admin/backups/full', {}, A)).body; const r = await api('GET', url); assert.equal(r.status, 200); assert.equal((await api('GET', url)).status, 404); const tar = gunzipSync(r.body); assert.equal(tar.length % 512, 0);
  const files = new Map<string, Buffer>(); for (let i = 0; i < tar.length && tar[i]; ) { const name = tar.subarray(i, i + 100).toString().replace(/\0.*$/s, ''); const size = parseInt(tar.subarray(i + 124, i + 135).toString(), 8); files.set(name, tar.subarray(i + 512, i + 512 + size)); i += 512 + Math.ceil(size / 512) * 512; }
  assert.equal(files.get('./buraq.db')!.subarray(0, 15).toString(), 'SQLite format 3'); assert.equal(files.get(`.${up}`)!.length, 708);
  const { backupIfDue, listBackups } = await import('../src/lib/backup.ts'); const n = listBackups().length; backupIfDue(); assert.equal(listBackups().length, n + 1); assert.equal(backupIfDue(), null, 'one automatic copy a day, however often the server restarts');
});

test('deleting an account removes the person and keeps the store’s books', async () => {
  const p = await partner(A); const x = await product(A, p.id); const c = await customer('ليلى'); const me = (await api('GET', '/api/auth/me', undefined, c)).body.user; await api('POST', '/api/me/addresses', { label: 'المنزل', text: 'عنوان سري' }, c); await api('POST', '/api/me/support', { text: 'رسالة خاصة' }, c); const o = (await order(c, p.id, x, { address: 'عنوان سري 5' })).body.order;
  const del = (password?: string) => api('POST', '/api/auth/delete-account', { password }, c); assert.equal((await del()).body.code, 'PASSWORD_REQUIRED'); assert.equal((await del('Customer-1')).body.code, 'HAS_ACTIVE'); await api('POST', `/api/admin/orders/${o.id}/status`, { to: 'completed', reason: 'سُلّم', force: true }, A); assert.equal((await del('Customer-1')).status, 200);
  assert.equal((await api('GET', '/api/auth/me', undefined, c)).status, 401); assert.equal((await api('POST', '/api/auth/login', { identifier: me.email, password: 'Customer-1', app: 'customer' })).status, 401); const row = D.get<any>('SELECT * FROM orders WHERE id = ?', o.id)!; assert.equal(row.total, o.total); assert.equal(row.customer_phone, '');
  const dump = JSON.stringify(['users', 'orders', 'addresses', 'messages', 'notifications', 'reviews', 'complaints', 'order_events', 'events'].map((t) => D.all(`SELECT * FROM ${t}`))); for (const secret of ['ليلى', me.email, me.phone, 'عنوان سري', 'رسالة خاصة']) assert.ok(!dump.includes(secret), secret);
  assert.equal((await api('POST', '/api/auth/register', { email: me.email, password: 'Customer-1', name: 'ليلى', phone: me.phone })).status, 200, 'the same person may come back'); assert.equal((await api('POST', '/api/auth/delete-account', { password: 'Partner-1x' }, p.token)).status, 403); assert.ok((await api('GET', '/api/privacy')).body.text.includes('حذف حسابك'));
});
