/** Quantity prices ("three medium or more"), returns, moving adverts, and the Maestro menu against the cashier app. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { D, api, boot, customer, order, partner, product, shutdown, superAdmin } from './helper.ts';
let A = ''; const M = 'rest_maestro'; const allDay = Array.from({ length: 7 }, () => ({ open: true, from: '00:00', to: '23:59' }));
before(async () => { await boot(); A = await superAdmin(); await api('PATCH', `/api/admin/partners/${M}`, { hours: allDay }, A); }); after(shutdown);
const quote = async (lines: any[], partnerId = M) => (await api('POST', '/api/orders/quote', { partnerId, lines })).body; const pz = (n: string, size: string, qty = 1) => ({ productId: `prod_maestro_PZ${n}`, sizeId: `sz_PZ${size}`, qty });
const place = (t: string, lines: any[], over: any = {}, key = `k${Math.random()}`) => api('POST', '/api/orders', { partnerId: M, lines, address: 'دمشق، المزة', paymentMethodId: 'pm_cash', ...over }, t, { 'idempotency-key': key });

test('the Maestro menu: seven pizzas, ten drinks, prices of the cashier app', async () => {
  const { products, categories } = (await api('GET', `/api/partners/${M}`)).body; assert.equal(products.filter((p: any) => p.id.includes('_PZ')).length, 7); assert.equal(products.filter((p: any) => p.id.includes('_DR')).length, 10); assert.equal(categories.length, 6); assert.ok(products.every((p: any) => p.image && !/عند طلب/.test(p.description)));
  const price: Record<string, [number, number | null]> = {}; for (const p of products) for (const s of p.sizes) price[s.id] = [s.price, s.salePrice]; assert.deepEqual(price, { sz_PZ01: [40000, null], sz_PZ02: [50000, 45000], sz_PZ03: [75000, 60000], sz_PZ04: [40000, null], sz_PZ05: [50000, 45000], sz_PZ06: [75000, 60000], sz_PZ07: [40000, null], sz_PZ08: [50000, null], sz_PZ09: [75000, null], sz_PZ10: [45000, null], sz_PZ11: [55000, 45000], sz_PZ12: [75000, 60000], sz_PZ13: [60000, null], sz_PZ14: [80000, null], sz_PZ15: [65000, null], sz_PZ16: [85000, null], sz_PZ17: [50000, null], sz_PZ18: [80000, null] });
});

test('three medium pizzas of any kind bring the offer price, exactly as at the till', async () => {
  assert.equal((await quote([pz('01', '01', 2)])).subtotal, 80000); assert.equal((await quote([pz('01', '01', 3)])).subtotal, 105000); assert.equal((await quote([pz('01', '01'), pz('04', '04'), pz('10', '10')])).subtotal, 105000, 'mixed kinds count together');
  assert.equal((await quote([pz('01', '01', 2), pz('07', '07')])).subtotal, 35000 * 2 + 40000, 'four seasons counts, but has no offer price of its own'); assert.equal((await quote([pz('01', '01', 2), pz('01', '02')])).subtotal, 80000 + 45000, 'another size does not count'); assert.equal((await quote([{ ...pz('01', '01'), note: 'بلا ريحان' }, { ...pz('01', '01'), note: '' }, pz('01', '01')])).subtotal, 105000);
  const c = await customer(); const o = (await place(c, [pz('01', '01', 2), pz('04', '04')], { expectedTotal: 105000 })).body.order; assert.equal(o.subtotal, 105000); assert.deepEqual(o.items.map((i: any) => i.unitPrice), [35000, 35000]);
  const two = (await place(c, [pz('01', '01', 2)])).body.order; const r = await api('POST', `/api/orders/${two.id}/items`, { lines: [pz('04', '04')] }, c); assert.equal(r.body.order.subtotal, 80000 + 35000, 'the third one, added within the time allowed, gets the offer');
});

test('a quantity price is checked, edited and follows a general price change', async () => {
  const p = await partner(A); const mk = (sizes: any[]) => api('POST', `/api/admin/partners/${p.id}/products`, { name: 'قميص', price: 10000, sizes }, A); const s = { id: 'a', name: 'M', price: 10000 };
  for (const bad of [{ bulkMin: 3 }, { bulkPrice: 9000 }, { bulkMin: 3, bulkPrice: 10000 }, { bulkMin: 3, bulkPrice: 9500, salePrice: 9000 }]) assert.equal((await mk([{ ...s, ...bad }])).body.code, 'BAD_BULK'); assert.equal((await mk([{ ...s, bulkMin: 1, bulkPrice: 9000 }])).status, 400);
  const x = (await mk([{ ...s, bulkMin: 2, bulkPrice: 9000 }])).body.product; assert.equal((await quote([{ productId: x.id, sizeId: 'a', qty: 2 }], p.id)).subtotal, 18000); assert.equal((await api('POST', '/api/partner/products/bulk-price', { mode: 'percent', value: 10, round: 100 }, p.token)).status, 200); assert.equal((await quote([{ productId: x.id, sizeId: 'a', qty: 2 }], p.id)).subtotal, 19800);
});

test('a menu stored before quantity prices gets them once, and the owner’s own changes stay', async () => {
  const { seedInitial } = await import('../src/seed.ts'); const strip = (id: string, over: any = {}) => { const r = D.get<any>('SELECT sizes FROM products WHERE id = ?', id)!; D.run('UPDATE products SET sizes = ?, description = ? WHERE id = ?', JSON.stringify(JSON.parse(r.sizes).map((s: any, i: number) => { const { bulkMin: _a, bulkPrice: _b, ...k } = s; return i ? k : { ...k, ...over }; })), over.price ? 'وصفي' : 'بيتزا مارغيتا. عند طلب 3 بيتزا وسط أو أكثر يصبح سعر الواحدة 35,000 ل.س.', id); };
  strip('prod_maestro_PZ01'); strip('prod_maestro_PZ04', { price: 42000 }); D.run("DELETE FROM settings WHERE key = 'maestro_bulk'"); seedInitial(); assert.equal((await quote([pz('01', '01', 3)])).subtotal, 105000); assert.equal((await quote([pz('04', '04', 3)])).subtotal, 126000); const d = (id: string) => D.get<any>('SELECT description FROM products WHERE id = ?', id)!.description; assert.equal(d('prod_maestro_PZ01'), ''); assert.equal(d('prod_maestro_PZ04'), 'وصفي');
  strip('prod_maestro_PZ01'); seedInitial(); assert.equal((await quote([pz('01', '01', 3)])).subtotal, 120000, 'never a second time');
});

test('asking for a return: only delivered goods, only in time, once', async () => {
  const p = await partner(A); const x = await product(A, p.id); const c = await customer(), other = await customer(); const o = (await order(c, p.id, x)).body.order; const ask = (t: string, b: any = { reason: 'damaged', items: [0], body: 'مكسور' }) => api('POST', `/api/orders/${o.id}/problem`, b, t); assert.ok((await ask(c)).status >= 400, 'not delivered yet');
  for (const to of ['accepted', 'preparing', 'ready', 'completed']) await api('POST', `/api/admin/orders/${o.id}/status`, { to, reason: 'اختبار', force: true }, A); const see = async () => (await api('GET', `/api/orders/${o.id}`, undefined, c)).body; assert.equal((await see()).order.status, 'completed'); assert.ok((await see()).returnLeftMs > 23 * 3_600_000);
  assert.equal((await ask(other)).status, 404); assert.equal((await ask(c, { reason: 'bored', items: [0] })).status, 400); assert.ok((await ask(c, { reason: 'damaged', items: [7] })).status >= 400); assert.equal((await ask(c)).status, 200); assert.equal((await ask(c)).body.code, 'ALREADY_REPORTED'); assert.ok((await see()).problem);
  const l = (await api('GET', '/api/admin/complaints', undefined, A)).body.complaints; assert.ok(l.some((k: any) => k.subject.startsWith('استرجاع أو استبدال') && k.body.includes('مكسور')));
  const late = (await order(c, p.id, x)).body.order; for (const to of ['accepted', 'preparing', 'ready', 'completed']) await api('POST', `/api/admin/orders/${late.id}/status`, { to, reason: 'اختبار', force: true }, A); const cols = (D.all<any>('PRAGMA table_info(orders)')).map((k) => k.name).filter((k) => ['completed_at', 'delivered_at', 'updated_at', 'created_at'].includes(k)); D.run(`UPDATE orders SET ${cols.map((k) => `${k} = ${k} - 90000000`).join(', ')} WHERE id = ?`, late.id); D.run('UPDATE order_events SET at = at - 90000000 WHERE order_id = ?', late.id); assert.equal((await api('POST', `/api/orders/${late.id}/problem`, { reason: 'damaged', items: [0] }, c)).body.code, 'RETURN_CLOSED');
});

test('moving adverts: GIF accepted by its content, every place and link checked', async () => {
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'); const up = await api('POST', '/api/uploads', { dataUrl: `data:image/gif;base64,${gif.toString('base64')}` }, A); assert.equal(up.status, 200); assert.match(up.body.url, /\.gif$/); assert.equal((await api('POST', '/api/uploads', { dataUrl: `data:image/gif;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}` }, A)).body.code, 'BAD_FILE_TYPE'); assert.equal((await api('POST', '/api/uploads', { dataUrl: `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}` }, A)).body.code, 'BAD_FILE_TYPE');
  const cfg = (await api('GET', '/api/admin/config', undefined, A)).body.config; const b = { ...(cfg.banners[0] ?? {}), id: 'b1', title: 'إعلان', active: true, image: up.body.url }; const put = (over: any) => api('PUT', '/api/admin/config/draft', { config: { ...cfg, banners: [{ ...b, ...over }] } }, A);
  for (const place of ['top', 'middle', 'lists', 'popup']) assert.equal((await put({ place })).status, 200, place); assert.equal((await put({ place: 'everywhere' })).status, 400);
});
test('a new discount, a hidden product and a suspended store reach the offers page at once', async () => {
  const p = await partner(A); const x = await product(A, p.id, { price: 10000 }); const seen = async () => (await api('GET', '/api/offers')).body.products.some((r: any) => r.id === x.id); const set = (b: any) => api('PUT', `/api/admin/products/${x.id}`, b, A);
  assert.equal(await seen(), false); assert.equal((await set({ discountPrice: 8000 })).status, 200); assert.equal(await seen(), true); await set({ hidden: true }); assert.equal(await seen(), false); await set({ hidden: false }); assert.equal(await seen(), true);
  assert.equal((await api('PATCH', `/api/admin/partners/${p.id}`, { status: 'suspended' }, A)).status, 200); assert.equal(await seen(), false);
});
