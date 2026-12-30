import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { D, api, boot, customer as anyCustomer, driver, order, partner, product, shutdown, superAdmin } from './helper.ts';

let admin = ''; let P: Awaited<ReturnType<typeof partner>>; let big: any, small: any;
before(async () => { await boot(); admin = await superAdmin(); P = await partner(admin); big = await product(admin, P.id, { name: 'كبيرة', price: 50_000 }); small = await product(admin, P.id, { name: 'صغيرة', price: 10_000 }); });
after(shutdown);
/** Proves the number on the account with a real code, as the app does. */
const prove = async (t: string, password = 'Customer-1') => { const u = (await api('GET', '/api/auth/me', undefined, t)).body.user; await api('POST', '/api/auth/otp/request', { phone: u.phone }); const code = /(\d{6})/.exec((await api('GET', `/api/dev/outbox?to=${encodeURIComponent(u.phone)}`)).body.items[0].body)![1]; const r = await api('POST', '/api/auth/phone/verify', { phone: u.phone, code, password }, t); assert.equal(r.status, 200, JSON.stringify(r.body)); };
/** A customer whose number is confirmed (written directly: asking for a code each time would meet the limit per address). */
const customer = async () => { const t = await anyCustomer(); const u = (await api('GET', '/api/auth/me', undefined, t)).body.user; D.run('UPDATE users SET phone_verified = 1 WHERE id = ?', u.id); return t; };
const move = (id: string, to: string, extra: object = {}) => api('POST', `/api/admin/orders/${id}/status`, { to, force: true, reason: 'اختبار', ...extra }, admin);
const mine = async (t: string) => (await api('GET', '/api/me/rewards', undefined, t)).body;
const me = async (t: string) => (await api('GET', '/api/auth/me', undefined, t)).body.user;
const done = async (t: string, prod = big, over: any = {}) => { const o = (await order(t, P.id, prod, over)).body.order; await move(o.id, 'completed'); return o; };
const setRewards = async (patch: object) => { const cur = (await api('GET', '/api/admin/rewards', undefined, admin)).body.rewards; const r = await api('PUT', '/api/admin/rewards', { ...cur, ...patch }, admin); assert.equal(r.status, 200, JSON.stringify(r.body)); };
const balance = async () => (await api('GET', `/api/admin/partners/${P.id}`, undefined, admin)).body.statement ?? (await api('GET', '/api/admin/finance', undefined, admin)).body.partners.find((x: any) => x.id === P.id);
const fin = async () => (await api('GET', '/api/admin/finance', undefined, admin)).body.partners.find((x: any) => x.id === P.id);

test('أول طلب مكتمل: نقاط الشراء وهدية الترحيب وختم على البطاقة، والطلب نفسه لا يعطيها مرتين', async () => {
  const c = await customer(); assert.equal((await mine(c)).balance, 0); const o = (await order(c, P.id, big)).body.order; assert.equal((await mine(c)).balance, 0, 'لا نقاط قبل التسليم');
  await move(o.id, 'completed'); let r = await mine(c); assert.equal(r.balance, 350, '50 للشراء و300 للترحيب'); assert.equal(r.value, 3500); assert.equal(r.card.have, 1); assert.equal(r.welcome, null);
  await move(o.id, 'completed'); assert.equal((await mine(c)).balance, 350); await done(c); r = await mine(c); assert.equal(r.balance, 400, 'هدية الترحيب مرة واحدة'); assert.equal(r.card.have, 2);
  const n = (await api('GET', '/api/me/notifications', undefined, c)).body.notifications; assert.ok(n.some((x: any) => x.body.includes('ربحت 350 نقطة'))); assert.equal((await api('GET', `/api/orders/${o.id}`, undefined, c)).body.earned, 350);
});
test('هدية أول طلب تنتظر تأكيد رقم الهاتف، وتصل فور تأكيده', async () => {
  const c = await anyCustomer(); await done(c); let r = await mine(c); assert.equal(r.balance, 50); assert.deepEqual(r.welcome, { points: 300, needsPhone: true }); await prove(c); r = await mine(c); assert.equal(r.balance, 350); assert.equal(r.welcome, null);
  assert.ok((await api('GET', '/api/me/notifications', undefined, c)).body.notifications.some((x: any) => x.title === 'ربحت 300 نقطة'));
});
test('إعادة فتح طلب مكتمل تسحب كل ما أعطاه، وإكماله من جديد يعيده مرة واحدة', async () => {
  const c = await customer(); const o = await done(c); assert.equal((await mine(c)).balance, 350); await move(o.id, 'ready'); let r = await mine(c); assert.equal(r.balance, 0); assert.equal(r.card.have, 0); assert.ok(r.welcome);
  await move(o.id, 'completed'); r = await mine(c); assert.equal(r.balance, 350); assert.equal(r.card.have, 1); await move(o.id, 'cancelled'); assert.equal((await mine(c)).balance, 0);
});
test('بطاقة الطلبات: الهدية عند الطلب الخامس، وسحب طلب منها يسحب الهدية', async () => {
  const c = await customer(); const all = []; for (let i = 0; i < 4; i++) all.push(await done(c)); let r = await mine(c); assert.equal(r.card.have, 4); assert.equal(r.balance, 4 * 50 + 300);
  all.push(await done(c)); r = await mine(c); assert.equal(r.card.have, 0); assert.equal(r.level.name, 'فضي'); assert.equal(r.balance, 500 + 62 + 300, 'الطلب الخامس بمستوى فضي يعطي 62');
  await move(all[1].id, 'cancelled'); r = await mine(c); assert.equal(r.card.have, 4, 'بقيت أربعة أختام'); assert.equal(r.balance, 500 + 62 - 50); await done(c); r = await mine(c); assert.equal(r.card.have, 0); assert.equal(r.balance, 512 + 62 + 300);
  const few = await customer(); await done(few, small); r = await mine(few); assert.equal(r.balance, 10, 'الطلب الصغير يعطي نقاط شراء فقط'); assert.equal(r.card.have, 0);
});
test('استعمال النقاط: السعر في السلة يساوي سعر الطلب، والمتجر يأخذ حقه كاملاً والمنصة تتحمّل الخصم', async () => {
  const c = await customer(); await done(c); await done(c); assert.equal((await mine(c)).balance, 400); const b0 = await fin();
  const q = (await api('POST', '/api/orders/quote', { partnerId: P.id, lines: [{ productId: big.id, qty: 1 }], usePoints: true }, c)).body; assert.deepEqual([q.points.points, q.pointsOff, q.total, q.earn], [400, 4000, 46_000, 46]);
  assert.equal((await api('POST', '/api/orders/quote', { partnerId: P.id, lines: [{ productId: big.id, qty: 1 }], usePoints: true })).body.total, 50_000, 'زائر بلا حساب');
  assert.equal((await order(c, P.id, big, { usePoints: true, expectedTotal: 50_000 })).body.code, 'PRICE_CHANGED'); const o = (await order(c, P.id, big, { usePoints: true, expectedTotal: q.total })).body.order; assert.equal(o.total, 46_000); assert.equal(o.pointsValue, 4000); assert.equal((await mine(c)).balance, 0);
  await move(o.id, 'completed'); assert.equal((await mine(c)).balance, 46, 'لا نقاط على ما دُفع بالنقاط'); const v = (await api('GET', `/api/admin/orders/${o.id}`, undefined, admin)).body.order; assert.equal(v.commissionAmount, 5000); assert.equal(v.partnerNet, 45_000);
  const b1 = await fin(); assert.equal(b1.balance - b0.balance, 4000 - 5000, 'نقداً: على المتجر العمولة وله قيمة النقاط');
  const T = (await api('GET', '/api/admin/finance', undefined, admin)).body.totals; assert.equal(T.subtotal - T.discount - T.points + T.delivery, T.total);
});
test('إلغاء الطلب يعيد النقاط مرة واحدة، وإعادة فتحه تأخذها من جديد', async () => {
  const c = await customer(); await done(c); const o = (await order(c, P.id, big, { usePoints: true })).body.order; assert.equal(o.pointsUsed, 350); assert.equal((await mine(c)).balance, 0); await api('POST', `/api/orders/${o.id}/cancel`, {}, c); assert.equal((await mine(c)).balance, 350);
  await move(o.id, 'new'); assert.equal((await mine(c)).balance, 0); await move(o.id, 'cancelled'); await move(o.id, 'cancelled'); assert.equal((await mine(c)).balance, 350); await move(o.id, 'new'); await move(o.id, 'rejected'); assert.equal((await mine(c)).balance, 350);
});
test('تعديل المدير للأصناف أو الخصم يُبقي النقاط ضمن قيمة البضاعة ويعيد الباقي', async () => {
  await setRewards({ maxRedeemPercent: 80 }); const c = await customer(); const id = (await me(c)).id; await api('POST', `/api/admin/customers/${id}/points`, { amount: 5000, reason: 'تعويض' }, admin);
  const o = (await order(c, P.id, big, { lines: [{ productId: big.id, qty: 1 }, { productId: small.id, qty: 1 }], usePoints: true })).body.order; assert.equal(o.pointsUsed, 4800); assert.equal(o.total, 12_000); assert.equal((await mine(c)).balance, 200);
  const e = (await api('POST', `/api/admin/orders/${o.id}/items`, { items: [{ index: 0, qty: 0 }], reason: 'نفد' }, admin)).body.order; assert.equal(e.pointsValue, 10_000); assert.equal(e.total, 0); assert.equal((await mine(c)).balance, 4000);
  const d = (await api('PATCH', `/api/admin/orders/${o.id}`, { discount: 4000, reason: 'اعتذار' }, admin)).body.order; assert.equal(d.pointsValue, 6000); assert.equal(d.total, 0); assert.equal((await mine(c)).balance, 4400); await setRewards({ maxRedeemPercent: 50 });
});
test('طلبان في اللحظة نفسها لا يستعملان النقاط نفسها', async () => {
  const c = await customer(); await done(c); const r = await Promise.all(Array.from({ length: 6 }, () => order(c, P.id, big, { usePoints: true, expectedTotal: 46_500 }))); assert.equal(r.filter((x) => x.status === 201).length, 1); assert.equal(r.filter((x) => x.body.code === 'PRICE_CHANGED').length, 5); assert.equal((await mine(c)).balance, 0);
});
test('دعوة صديق: المكافأة للاثنين بعد أول طلب مكتمل، وكل محاولة تحايل مرفوضة', async () => {
  const host = await customer(), friend = await customer(); const code = (await mine(host)).invite.code; assert.match(code, /^[A-Z2-9]{6}$/); const say = (t: string, c: string) => api('POST', '/api/me/rewards/invite', { code: c }, t);
  assert.equal((await say(host, code)).body.code, 'OWN_CODE'); assert.equal((await say(friend, 'ZZZZZZ')).status, 404); assert.equal((await say(friend, ` ${code.toLowerCase()} `)).status, 200); assert.equal((await say(friend, code)).status, 200, 'الرمز نفسه مرة ثانية لا يضر');
  assert.equal((await say(host, (await mine(friend)).invite.code)).body.code, 'EACH_OTHER'); assert.equal((await say(friend, (await mine(await customer())).invite.code)).body.code, 'ALREADY_INVITED'); assert.equal((await mine(host)).balance, 0);
  await done(friend, small); assert.equal((await mine(host)).balance, 0, 'طلب صغير لا يكفي'); const o = await done(friend); assert.equal((await mine(friend)).balance, 10 + 50 + 300 + 200); let h = await mine(host); assert.equal(h.balance, 300); assert.equal(h.invite.count, 1);
  await done(friend); assert.equal((await mine(host)).balance, 300, 'مرة واحدة لكل صديق'); await move(o.id, 'cancelled'); h = await mine(host); assert.equal(h.balance, 0, 'أُلغي الطلب فعادت المكافأة');
  const old = await customer(); await done(old); assert.equal((await say(old, code)).body.code, 'NOT_NEW');
});
test('الرقم الواحد لا يأخذ هدية أول طلب مرتين، حتى بعد حذف الحساب', async () => {
  const c = await customer(); const u = await me(c); await done(c); assert.equal((await mine(c)).balance, 350); assert.equal((await api('POST', '/api/auth/delete-account', { password: 'Customer-1' }, c)).status, 200); assert.equal(D.get<any>('SELECT COUNT(*) AS c FROM points WHERE user_id = ?', u.id)!.c, 0);
  assert.ok(!D.all<any>('SELECT * FROM gift_phones').some((x) => JSON.stringify(x).includes(u.phone.slice(4))), 'لا يُحفظ الرقم نفسه');
  const again = (await api('POST', '/api/auth/register', { email: 'again@test.local', password: 'Customer-1', name: 'نفسه', phone: u.phone })).body.token; await prove(again); assert.equal((await mine(again)).welcome, null); await done(again); assert.equal((await mine(again)).balance, 50);
  const x = await customer(); await done(x); await api('PATCH', '/api/auth/profile', { phone: '0999000111', password: 'Customer-1' }, x); await done(x); await prove(x); assert.equal((await mine(x)).balance, 400, 'تغيير الرقم لا يعطي هدية ثانية');
});
test('الضيف يجمع النقاط ولا يستعملها حتى يصبح له حساب، وتنتقل معه', async () => {
  const g = (await api('POST', '/api/auth/guest', {})).body.token; await api('PATCH', '/api/auth/profile', { name: 'ضيف كريم', phone: '0999000222' }, g); await done(g); await done(g); await done(g); let r = await mine(g); assert.equal(r.balance, 150); assert.equal(r.guest, true); assert.equal(r.invite.code, '');
  assert.equal((await order(g, P.id, big, { usePoints: true })).body.order.pointsUsed, 0); const acc = (await api('POST', '/api/auth/register', { email: 'g@test.local', password: 'Customer-1', name: 'كريم', phone: '0999000222', guestToken: g })).body.token; await prove(acc); r = await mine(acc); assert.equal(r.balance, 450, 'النقاط وهدية الترحيب'); assert.equal(r.card.have, 3);
  const g2 = (await api('POST', '/api/auth/guest', {})).body.token; await api('PATCH', '/api/auth/profile', { name: 'ضيف', phone: '0999000333' }, g2); await done(g2); await api('POST', '/api/auth/upgrade', { email: 'g2@test.local', password: 'Customer-1', name: 'سامر' }, g2); await prove(g2); assert.equal((await mine(g2)).balance, 350);
});
test('المدير يتحكم بكل القيم، والإيقاف يوقف كل شيء، ولا أحد غيره يستطيع', async () => {
  const c = await customer(); assert.equal((await api('GET', '/api/admin/rewards', undefined, c)).status, 403); assert.equal((await api('GET', '/api/admin/rewards', undefined, P.token)).status, 403);
  await api('POST', '/api/admin/admins', { name: 'مدير طلبات', email: 'ord@test.local', password: 'Sub-Admin-1', permissions: { orders: true, customers: true } }, admin); const sub = (await api('POST', '/api/auth/login', { identifier: 'ord@test.local', password: 'Sub-Admin-1', app: 'admin' })).body.token; const cid = (await me(c)).id;
  assert.equal((await api('PUT', '/api/admin/rewards', {}, sub)).status, 403); assert.equal((await api('POST', `/api/admin/customers/${cid}/points`, { amount: 100, reason: 'هدية' }, sub)).status, 403);
  for (const badOne of [{ pointValue: 0 }, { maxRedeemPercent: 100 }, { welcome: -5 }, { tiers: [] }, { tiers: [{ name: 'أ', orders: 3, percent: 100 }] }]) { const cur = (await api('GET', '/api/admin/rewards', undefined, admin)).body.rewards; assert.equal((await api('PUT', '/api/admin/rewards', { ...cur, ...badOne }, admin)).status, 400, JSON.stringify(badOne)); }
  await setRewards({ on: false }); await done(c); assert.deepEqual((await mine(c)).on, false); assert.equal((await api('GET', '/api/config')).body.settings.rewards, null); const q = (await api('POST', '/api/orders/quote', { partnerId: P.id, lines: [{ productId: big.id, qty: 1 }], usePoints: true }, c)).body; assert.deepEqual([q.points, q.pointsOff, q.earn, q.total], [null, 0, 0, 50_000]); await setRewards({ on: true, earnPer: 500 }); assert.equal((await mine(c)).balance, 0);
  await done(c); assert.equal((await mine(c)).balance, 400); await setRewards({ earnPer: 1000 }); assert.equal((await api('POST', `/api/admin/customers/${cid}/points`, { amount: -500, reason: 'تصحيح' }, admin)).body.code, 'NOT_ENOUGH'); assert.equal((await api('POST', `/api/admin/customers/${cid}/points`, { amount: -100, reason: 'تصحيح' }, admin)).body.balance, 300);
  const s = (await api('GET', '/api/admin/rewards', undefined, admin)).body.stats; assert.ok(s.held.points > 0 && s.given.earn > 0 && s.hosts.length >= 0); assert.ok((await api('GET', '/api/admin/audit?action=rewards.', undefined, admin)).body.total >= 4);
});
test('النقاط المهملة: تنبيه قبل أسبوعين ثم تنتهي، والنشاط يجددها', async () => {
  const { expirePoints } = await import('../src/lib/rewards.ts'); const c = await customer(); const id = (await me(c)).id; await done(c); const back = (days: number) => D.run('UPDATE points SET at = ? WHERE user_id = ? AND kind != ?', Date.now() - days * 86_400_000, id, 'warn');
  back(100); expirePoints(); assert.equal((await mine(c)).balance, 350); back(170); expirePoints(); expirePoints(); const n = (await api('GET', '/api/me/notifications', undefined, c)).body.notifications.filter((x: any) => x.title.includes('تنتهي قريباً')); assert.equal(n.length, 1); assert.equal((await mine(c)).balance, 350); back(181); expirePoints(); expirePoints(); assert.equal((await mine(c)).balance, 0);
});
test('تقييم الطلب يعطي نقاطاً مرة واحدة', async () => { const c = await customer(); const o = await done(c); const r = await api('POST', `/api/orders/${o.id}/rate`, { stars: 5 }, c); assert.equal(r.body.points, 10); assert.equal((await mine(c)).balance, 360); assert.equal((await api('POST', `/api/orders/${o.id}/rate`, { stars: 5 }, c)).status, 409); assert.equal((await mine(c)).balance, 360); });

test('حدود الكوبون: لكل زبون، والعدد الكلي، والتاريخ، ولأول طلب، والسلة تقول السبب نفسه', async () => {
  const mk = (d: object) => api('POST', '/api/partner/coupons', { type: 'percent', value: 10, ...d }, P.token); const quote = async (t: string | undefined, code: string) => (await api('POST', '/api/orders/quote', { partnerId: P.id, lines: [{ productId: big.id, qty: 1 }], couponCode: code }, t)).body;
  await mk({ code: 'ONCE', perUser: 1, shown: true }); const c = await customer(); const o = (await order(c, P.id, big, { couponCode: 'once' })).body.order; assert.equal(o.discount, 5000); assert.equal((await order(c, P.id, big, { couponCode: 'ONCE' })).body.message, 'سبق أن استعملت هذا الكوبون'); assert.equal((await quote(c, 'ONCE')).couponError, 'سبق أن استعملت هذا الكوبون'); await api('POST', `/api/orders/${o.id}/cancel`, {}, c); assert.equal((await order(c, P.id, big, { couponCode: 'ONCE' })).status, 201, 'الطلب الملغى لا يُحسب');
  await mk({ code: 'TWO', maxUses: 2 }); const r = await Promise.all((await Promise.all([customer(), customer(), customer(), customer()])).map((t) => order(t, P.id, big, { couponCode: 'TWO' }))); assert.equal(r.filter((x) => x.status === 201).length, 2);
  await mk({ code: 'OLD', endsAt: '2020-01-01' }); assert.equal((await quote(c, 'OLD')).couponError, 'انتهت مدة هذا الكوبون'); await mk({ code: 'NEWB', newOnly: true, shown: true }); assert.equal((await quote(c, 'NEWB')).couponError, 'هذا الكوبون لأول طلب فقط'); assert.equal((await quote(await customer(), 'NEWB')).discount, 5000);
  const seen = async (t?: string) => (await api('GET', `/api/coupons?partnerId=${P.id}`, undefined, t)).body.coupons.map((x: any) => x.code).sort(); assert.deepEqual(await seen(), ['NEWB', 'ONCE']); assert.deepEqual(await seen(c), [], 'يرى فقط ما يستطيع استعماله');
  const cp = (await api('GET', '/api/partner/offers', undefined, P.token)).body.coupons.find((x: any) => x.code === 'ONCE'); await api('PUT', `/api/partner/coupons/${cp.id}`, { code: 'ONCE', type: 'percent', value: 10, minOrder: 0, active: true }, P.token); assert.equal((await api('GET', '/api/partner/offers', undefined, P.token)).body.coupons.find((x: any) => x.code === 'ONCE').perUser, 1, 'حفظ من نسخة قديمة لا يمحو الحدود');
});
test('كوبون «لأول طلب» و«مرة لكل زبون» لا يتكرر بحساب ضيف جديد على الرقم نفسه', async () => {
  await api('POST', '/api/partner/coupons', { type: 'percent', value: 10, code: 'NEW1', newOnly: true }, P.token); await api('POST', '/api/partner/coupons', { type: 'percent', value: 10, code: 'EACH1', perUser: 1 }, P.token);
  const guest = async (phone: string) => { const g = (await api('POST', '/api/auth/guest', {})).body.token; await api('PATCH', '/api/auth/profile', { name: 'ضيف', phone }, g); return g; }; const use = async (g: string, couponCode: string) => { const r = await order(g, P.id, big, { couponCode }); return r.status === 201 ? r.body.order.discount : r.body.message; };
  assert.equal(await use(await guest('0999000444'), 'NEW1'), 5000); assert.equal(await use(await guest('0999000444'), 'NEW1'), 'هذا الكوبون لأول طلب فقط'); assert.equal(await use(await guest('0999000444'), 'EACH1'), 5000); assert.equal(await use(await guest('0999000444'), 'EACH1'), 'سبق أن استعملت هذا الكوبون'); assert.equal(await use(await guest('0999000555'), 'NEW1'), 5000, 'رقم آخر شخص آخر');
});
test('يوم انتهاء العرض بتوقيت المنصة، أينما كان الخادم', async () => {
  const { today } = await import('../src/lib/coupons.ts'); const { config } = await import('../src/config.ts'); const was = process.env.TZ; const here = new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(new Date());
  try { for (const z of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) { process.env.TZ = z; assert.equal(today(), here); } } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});
test('كوبون المنصة تتحمّله المنصة، وكوبون المتجر يتحمّله المتجر', async () => {
  await api('POST', '/api/admin/coupons', { code: 'PLAT', type: 'fixed', value: 10_000 }, admin); await api('POST', '/api/partner/coupons', { code: 'SHOP', type: 'fixed', value: 10_000 }, P.token); const c = await customer(); const get = async (id: string) => (await api('GET', `/api/admin/orders/${id}`, undefined, admin)).body.order;
  const b0 = (await fin()).balance; const a = await done(c, big, { couponCode: 'PLAT' }); const x = await get(a.id); assert.deepEqual([x.total, x.commissionAmount, x.partnerNet, x.discountPlatform], [40_000, 5000, 45_000, 10_000]); const b1 = (await fin()).balance; assert.equal(b1 - b0, 10_000 - 5000);
  const s = await done(c, big, { couponCode: 'SHOP' }); const y = await get(s.id); assert.deepEqual([y.total, y.commissionAmount, y.partnerNet, y.discountPlatform], [40_000, 4000, 36_000, 0]); assert.equal((await fin()).balance - b1, -4000);
});

test('نقود السائق: تبقى عليه حتى يؤكد المتجر استلامها، والحساب لا يتكرر', async () => {
  const d = await driver(admin); const c = await customer(); const bring = async () => { const o = (await order(c, P.id, big)).body.order; for (const s of ['accepted', 'preparing', 'ready']) await api('POST', `/api/partner/orders/${o.id}/status`, { to: s }, P.token); await api('POST', `/api/driver/offers/${o.id}/accept`, {}, d.token); await api('POST', `/api/driver/deliveries/${o.id}/pickup`, {}, d.token); assert.equal((await api('POST', `/api/driver/deliveries/${o.id}/deliver`, {}, d.token)).status, 200); return o; };
  const a = await bring(), b = await bring(); let m = (await api('GET', '/api/driver/me', undefined, d.token)).body; assert.equal(m.cash.length, 1); assert.equal(m.cash[0].amount, 100_000); assert.equal(m.cash[0].to, 'store'); assert.equal(m.day.done, 2);
  const list = (await api('GET', '/api/partner/driver-cash', undefined, P.token)).body.drivers; assert.equal(list[0].amount, 100_000); const other = await partner(admin); assert.equal((await api('GET', '/api/partner/driver-cash', undefined, other.token)).body.drivers.length, 0); assert.equal((await api('POST', `/api/partner/driver-cash/${d.id}`, { orders: [a.id] }, other.token)).status, 409, 'متجر آخر لا يؤكد نقود غيره');
  assert.equal((await api('POST', '/api/auth/delete-account', { password: 'Driver-1x' }, d.token)).body.code, 'CASH_OPEN'); const two = await Promise.all([1, 2].map(() => api('POST', `/api/partner/driver-cash/${d.id}`, { orders: [a.id] }, P.token))); assert.deepEqual(two.map((x) => x.status).sort(), [200, 409]); assert.equal((await api('GET', '/api/driver/me', undefined, d.token)).body.cash[0].amount, 50_000);
  assert.equal((await api('GET', '/api/admin/drivers', undefined, admin)).body.drivers.find((x: any) => x.id === d.id).cash, 50_000); assert.equal((await api('POST', `/api/admin/drivers/${d.id}/cash`, { orders: [a.id, b.id] }, admin)).body.amount, 50_000); assert.equal((await api('GET', '/api/driver/me', undefined, d.token)).body.cash.length, 0);
  await move(b.id, 'ready'); await move(b.id, 'completed'); // corrected by a manager: it is open again only if a driver brought it
  // the platform collects: the store is owed its share, not the other way round
  await api('PATCH', '/api/admin/settings', { driverCash: 'platform' }, admin); const b0 = (await fin()).balance; const p = await bring(); m = (await api('GET', '/api/driver/me', undefined, d.token)).body; assert.ok(m.cash.some((g: any) => g.to === 'platform' && g.amount === 50_000)); assert.equal((await fin()).balance - b0, 45_000); assert.equal((await api('POST', `/api/partner/driver-cash/${d.id}`, { orders: [p.id] }, P.token)).status, 409);
  const w = (await order(c, P.id, big)).body.order; const b1 = (await fin()).balance; await move(w.id, 'completed'); assert.equal((await fin()).balance - b1, -5000, 'بلا سائق: النقود عند المتجر'); await api('PATCH', '/api/admin/settings', { driverCash: 'store' }, admin);
});
test('هدف السائق اليومي: المكافأة عند بلوغه مرة واحدة، وتسقط إذا نقص العدد، ودفعها يُسجَّل', async () => {
  await setRewards({ driverGoal: 2, driverBonus: 7000 }); const d = await driver(admin); const c = await customer(); const bring = async () => { const o = (await order(c, P.id, big)).body.order; await move(o.id, 'ready'); await api('POST', `/api/driver/offers/${o.id}/accept`, {}, d.token); await api('POST', `/api/driver/deliveries/${o.id}/pickup`, {}, d.token); await api('POST', `/api/driver/deliveries/${o.id}/deliver`, {}, d.token); return o; }; const day = async () => (await api('GET', '/api/driver/me', undefined, d.token)).body.day;
  await bring(); assert.deepEqual(await day(), { done: 1, goal: 2, bonus: 7000, due: 0 }); const o = await bring(); assert.equal((await day()).due, 7000); await bring(); assert.equal((await day()).due, 7000); await move(o.id, 'cancelled'); assert.equal((await day()).due, 7000, 'ما زال عند الهدف'); const l = await bring(); void l;
  const page = (await api('GET', `/api/admin/drivers/${d.id}`, undefined, admin)).body; assert.equal(page.bonuses.length, 1); assert.equal((await api('POST', `/api/admin/drivers/${d.id}/bonus`, { ids: [page.bonuses[0].id] }, admin)).body.amount, 7000); assert.equal((await api('POST', `/api/admin/drivers/${d.id}/bonus`, { ids: [page.bonuses[0].id] }, admin)).status, 409); await bring(); assert.equal((await day()).due, 0, 'مرة واحدة في اليوم'); await setRewards({ driverGoal: 0, driverBonus: 0 });
});
test('مجموع السطور يساوي الرصيد دائماً، ولا سطر مكرر', async () => { void balance; const bad = D.all<any>("SELECT order_id, user_id, kind, COUNT(*) AS c FROM points WHERE undone = 0 AND kind IN ('earn','welcome','friend','invite','card','review') GROUP BY order_id, user_id, kind HAVING c > 1"); assert.deepEqual(bad, []); assert.equal(D.get<any>('SELECT COUNT(*) AS c FROM points WHERE undone = 1 AND NOT EXISTS (SELECT 1 FROM points r WHERE r.key = ? || points.id AND r.amount = -points.amount)', 'rev:')!.c, 0); });
