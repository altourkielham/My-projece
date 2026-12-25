/** Alerts for closed apps, against a local stand-in for Google's push service that decrypts what it receives like a phone would. */
import assert from 'node:assert/strict'; import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto'; import { createServer } from 'node:http'; import { after, before, test } from 'node:test';
const PP = 5600 + Math.floor(Math.random() * 300); process.env.BURAQ_PUSH_TEST_ORIGIN = `http://127.0.0.1:${PP}`;
const { D, api, boot, customer, driver, order, partner, product, shutdown, superAdmin } = await import('./helper.ts'); const { allowedEndpoint, remindWaiting } = await import('../src/lib/push.ts');
type Got = { title: string; body: string; tag: string; url: string; urgent: boolean; h: any }; interface Phone { id: string; ecdh: ReturnType<typeof createECDH>; auth: Buffer; got: Got[]; status: number }
const phones = new Map<string, Phone>(); const svc = createServer((q, r) => { const c: Buffer[] = []; q.on('data', (d) => c.push(d)); q.on('end', () => { const p = phones.get(q.url!.slice(3))!; if (p.status === 201) p.got.push({ ...open(p, Buffer.concat(c)), h: q.headers }); r.statusCode = p.status; r.end(); }); });
/** RFC 8291 + 8188, written from the standard and not with the library that encrypted it. */
function open(p: Phone, b: Buffer) {
  const salt = b.subarray(0, 16), n = b[20], from = b.subarray(21, 21 + n), data = b.subarray(21 + n); const hk = (ikm: Buffer, s: Buffer, info: Buffer, l: number) => Buffer.from(hkdfSync('sha256', ikm, s, info, l));
  const ikm = hk(p.ecdh.computeSecret(from), p.auth, Buffer.concat([Buffer.from('WebPush: info\0'), p.ecdh.getPublicKey(), from]), 32); const d = createDecipheriv('aes-128-gcm', hk(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hk(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  d.setAuthTag(data.subarray(-16)); const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]); return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
}
const phone = async (tok: string, on = true) => { const ecdh = createECDH('prime256v1'); ecdh.generateKeys(); const p: Phone = { id: randomBytes(8).toString('hex'), ecdh, auth: randomBytes(16), got: [], status: 201 }; phones.set(p.id, p); if (on) assert.equal((await sub(p, tok)).status, 200); return p; };
const sub = (p: Phone, tok?: string, over: any = {}) => api('POST', '/api/push/subscribe', { endpoint: `${process.env.BURAQ_PUSH_TEST_ORIGIN}/p/${p.id}`, keys: { p256dh: p.ecdh.getPublicKey().toString('base64url'), auth: p.auth.toString('base64url') }, ...over }, tok);
const until = async (f: () => boolean, m = 'لم يصل') => { for (let i = 0; i < 80; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 25)); } assert.fail(m); }; const quiet = () => new Promise((r) => setTimeout(r, 250)); const titles = (p: Phone) => p.got.map((g) => g.title).join('|');
const st = (t: string, id: string, to: string, x: any = {}) => api('POST', `/api/partner/orders/${id}/status`, { to, ...x }, t);
let admin = ''; before(async () => { await new Promise<void>((r) => svc.listen(PP, '127.0.0.1', r)); await boot(); admin = await superAdmin(); }); after(async () => { await shutdown(); svc.close(); });

test('دورة الطلب والتطبيقات مغلقة: كل طرف يصله ما يخصه وحده', async () => {
  const p = await partner(admin), q = await partner(admin); const pr = await product(admin, p.id); const c = await customer(); const d1 = await driver(admin), d2 = await driver(admin), off = await driver(admin, false);
  const [P, Q, C, D1, D2, OFF, A] = await Promise.all([p.token, q.token, c, d1.token, d2.token, off.token, admin].map((t) => phone(t))); const o = (await order(c, p.id, pr)).body.order;
  await until(() => P.got.length === 1); assert.match(P.got[0].title, /طلب جديد ORD-/); assert.equal(P.got[0].urgent, true); assert.equal(P.got[0].h.urgency, 'high'); assert.equal(P.got[0].h.ttl, '600'); await until(() => A.got.length === 1); assert.equal(A.got[0].url, `/orders/${o.id}`);
  await st(p.token, o.id, 'accepted'); await until(() => C.got.length === 1); assert.equal(C.got[0].title, 'تم قبول طلبك'); assert.equal(C.got[0].tag, P.got[0].tag); await st(p.token, o.id, 'preparing'); await st(p.token, o.id, 'ready');
  await until(() => D1.got.length === 1 && D2.got.length === 1); assert.equal(D1.got[0].title, 'طلب جاهز للتوصيل'); assert.doesNotMatch(JSON.stringify([D1.got, P.got, A.got]), /المزة|زبون|\+963/, 'اسم الزبون أو عنوانه على شاشة القفل');
  assert.equal((await api('POST', `/api/driver/offers/${o.id}/accept`, undefined, d1.token)).status, 200); await until(() => /تعيين سائق/.test(titles(C)));
  const o2 = (await order(c, p.id, pr)).body.order; for (const s of ['accepted', 'preparing', 'ready']) await st(p.token, o2.id, s); await until(() => D2.got.length === 2); await quiet(); assert.equal(D1.got.length, 1, 'السائق المشغول لا يُزعج بطلب لا يستطيع أخذه'); assert.equal(OFF.got.length, 0, 'خارج الدوام'); assert.equal(Q.got.length, 0, 'متجر آخر');
  await api('POST', `/api/admin/orders/${o.id}/assign`, { driverId: d2.id }, admin); await until(() => /نُقل الطلب/.test(titles(D1)) && /أُسند إليك/.test(titles(D2)));
  await api('POST', `/api/admin/orders/${o.id}/status`, { to: 'cancelled', reason: 'سبب' }, admin); await until(() => /أُلغي الطلب الذي معك/.test(titles(D2)) && /أُلغي الطلب ORD/.test(titles(P)) && /أُلغي طلبك/.test(titles(C)));
});
test('توقيع الخادم صحيح، ومفتاحه ثابت', async () => {
  const c = await customer(); const p = await phone(c); assert.equal((await api('POST', '/api/push/test', undefined, c)).status, 200); await until(() => p.got.length === 1); const m = /^vapid t=([^,]+), ?k=(.+)$/.exec(p.got[0].h.authorization)!; const key = (await api('GET', '/api/push/key', undefined, c)).body.key; assert.equal(m[2], key); const raw = Buffer.from(key, 'base64url'); const [h, b, s] = m[1].split('.');
  const pub = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } }); assert.ok(verify('sha256', Buffer.from(`${h}.${b}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))); assert.equal(JSON.parse(Buffer.from(b, 'base64url').toString()).aud, process.env.BURAQ_PUSH_TEST_ORIGIN);
  assert.equal((await api('POST', '/api/push/test', undefined, c)).status, 429);
});
test('الخروج أو التعليق يوقف التنبيه فوراً، والجهاز يتبع آخر من دخل منه', async () => {
  const p = await partner(admin); const pr = await product(admin, p.id); const c = await customer(); const P = await phone(p.token); await order(c, p.id, pr); await until(() => P.got.length === 1); await api('POST', '/api/auth/logout', undefined, p.token); await order(c, p.id, pr); await quiet(); assert.equal(P.got.length, 1, 'وصل بعد الخروج');
  const a = await customer(), b = await customer(); const X = await phone(a); await sub(X, b); assert.equal((await api('POST', '/api/push/test', undefined, a)).body.code, 'NO_DEVICE'); assert.equal((await api('POST', '/api/push/test', undefined, b)).status, 200);
  const d = await driver(admin); const S = await phone(d.token); await api('PATCH', `/api/admin/drivers/${d.id}`, { status: 'suspended' }, admin); const { pushUser } = await import('../src/lib/push.ts'); pushUser(d.id, { title: 'x', tag: 'x' }); await quiet(); assert.equal(S.got.length, 0, 'وصل لحساب معلّق');
});
test('الخادم لا يُستدرج إلى عنوان غير خدمات التنبيه', async () => {
  for (const u of ['http://127.0.0.1:4000/api', 'http://169.254.169.254/latest', 'https://evil.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evil.com/fcm.googleapis.com', 'https://a@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'http://fcm.googleapis.com/x', 'file:///etc/passwd', 'x']) assert.equal(allowedEndpoint(u), false, u);
  for (const u of ['https://fcm.googleapis.com/fcm/send/a:b', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-db5p.notify.windows.com/w/?token=x']) assert.equal(allowedEndpoint(u), true, u);
  const c = await customer(); const p = await phone(c, false); assert.equal((await sub(p, c, { endpoint: 'http://127.0.0.1:1/x' })).body.code, 'BAD_ENDPOINT'); assert.equal((await sub(p, c, { keys: { p256dh: 'AAAA', auth: 'AAAA' } })).body.code, 'BAD_KEYS'); assert.equal((await sub(p)).status, 401);
});
test('جهاز حذف التطبيق يُنسى، وخدمة معطلة لا تؤخر الطلب', async () => {
  const p = await partner(admin); const pr = await product(admin, p.id); const c = await customer(); const P = await phone(p.token); const has = () => !!D.get('SELECT 1 FROM push_subs WHERE endpoint LIKE ?', `%${P.id}`); P.status = 503; const t = Date.now(); assert.equal((await order(c, p.id, pr)).status, 201); assert.ok(Date.now() - t < 500); await quiet(); assert.ok(has(), 'عطل مؤقت لا يحذف الجهاز');
  P.status = 410; await order(c, p.id, pr); await until(() => !has(), 'بقي الجهاز');
});
test('متجر لم يردّ يُذكَّر، ومن ردّ لا يُزعج', async () => {
  const p = await partner(admin); const pr = await product(admin, p.id); const c = await customer(); const a = (await order(c, p.id, pr)).body.order, b = (await order(c, p.id, pr)).body.order; await st(p.token, b.id, 'accepted'); const P = await phone(p.token); remindWaiting(); await quiet(); assert.equal(P.got.length, 0, 'تذكير مبكر');
  D.run('UPDATE orders SET updated_at = ? WHERE id IN (?,?)', Date.now() - 60_000, a.id, b.id); remindWaiting(); await until(() => P.got.length === 1); await quiet(); assert.equal(P.got.length, 1); assert.match(P.got[0].title, new RegExp(a.number)); D.run('UPDATE orders SET updated_at = ? WHERE id = ?', Date.now() - 6 * 60_000, a.id); remindWaiting(); await quiet(); assert.equal(P.got.length, 1, 'تذكير بلا نهاية');
});
test('إشعار المدير ورسالته يصلان لمن وُجّها إليه فقط', async () => {
  const p = await partner(admin); const c = await customer(); const d = await driver(admin); const [P, C, V] = await Promise.all([p.token, c, d.token].map((t) => phone(t))); await api('POST', '/api/admin/notify', { title: 'للسائقين', to: 'driver' }, admin); await until(() => V.got.length === 1); await quiet(); assert.equal(P.got.length + C.got.length, 0);
  await api('POST', '/api/admin/notify', { title: 'لمتجر', to: 'owner', partnerId: p.id }, admin); await until(() => titles(P) === 'لمتجر'); await api('POST', `/api/admin/support/rest:${p.id}`, { text: 'مرحباً' }, admin); await until(() => /رسالة من الإدارة/.test(titles(P)));
});
test('مدير فرعي بلا صلاحية الطلبات لا يصله شيء منها', async () => {
  const mk = async (n: string, permissions: any) => { await api('POST', '/api/admin/admins', { name: n, email: `${n}@x.com`, password: 'Admin-1234', permissions }, admin); return (await api('POST', '/api/auth/login', { identifier: `${n}@x.com`, password: 'Admin-1234', app: 'admin' })).body.token; };
  const [Y, N] = [await phone(await mk('pyes', { orders: true })), await phone(await mk('pno', { stores: true }))]; const p = await partner(admin); const pr = await product(admin, p.id); await order(await customer(), p.id, pr); await until(() => Y.got.length === 1); await quiet(); assert.equal(N.got.length, 0);
});
