/** Login codes through Telegram and a plain-address SMS provider, against local stand-ins that record what they receive. */
import assert from 'node:assert/strict'; import { createServer } from 'node:http'; import { after, before, beforeEach, test } from 'node:test';
const TP = 5900 + Math.floor(Math.random() * 90); process.env.BURAQ_TELEGRAM_TEST_ORIGIN = `http://127.0.0.1:${TP}`;
const { api, boot, shutdown } = await import('./helper.ts'); const { config } = await import('../src/config.ts'); const { smsgateState } = await import('../src/auth.ts');
const got: { url: string; auth?: string; body: any }[] = []; let reply: any, status = 200; const clear = () => { config.telegramToken = config.smsWebhook = config.smsgateUser = ''; };
const svc = createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { got.push({ url: q.url!, auth: q.headers.authorization, body: b ? JSON.parse(b) : null }); r.statusCode = q.url!.startsWith('/sms?') || q.url === '/sms-json' ? 200 : status; r.end(JSON.stringify(reply)); }); });
before(async () => { await new Promise<void>((ok) => svc.listen(TP, ok)); await boot(); }); after(async () => { clear(); await shutdown(); svc.close(); }); beforeEach(() => { clear(); got.length = 0; status = 200; reply = { ok: true, result: { request_id: '1' } }; });
const ask = (phone: string) => api('POST', '/api/auth/otp/request', { phone }); const SMS = `http://127.0.0.1:${TP}/sms?user=u&to={to}&l={local}&msg={text}`;

test('تيليغرام: يصل الرمز نفسه ويدخل الزبون به', async () => {
  config.telegramToken = 'tok'; const r = await ask('0977000001'); assert.equal(r.status, 200); assert.equal(r.body.delivery, 'telegram');
  assert.equal(got[0].url, '/sendVerificationMessage'); assert.equal(got[0].auth, 'Bearer tok'); assert.equal(got[0].body.phone_number, '+963977000001'); assert.match(got[0].body.code, /^\d{6}$/); assert.equal(got[0].body.ttl, 300); assert.ok(!JSON.stringify(r.body).includes(got[0].body.code));
  assert.equal((await api('POST', '/api/auth/otp/verify', { phone: '0977000001', code: got[0].body.code, name: 'ت' })).status, 200);
});
test('رقم بلا تيليغرام: يتحول إلى الرسائل القصيرة إن وُجدت، وإلا رسالة واضحة', async () => {
  config.telegramToken = 'tok'; reply = { ok: false, error: 'PHONE_NUMBER_NOT_FOUND' }; const a = await ask('0977000002'); assert.equal(a.status, 502); assert.match(a.body.message, /تيليغرام/);
  config.smsWebhook = SMS; const b = await ask('0977000002'); assert.equal(b.body.delivery, 'sms'); const u = new URL(got.at(-1)!.url, 'http://x').searchParams; assert.equal(u.get('to'), '963977000002'); assert.equal(u.get('l'), '0977000002'); assert.match(u.get('msg')!, /^رمز براق: \d{6}$/);
});
test('تعطل الخدمة لا يدّعي أن الرمز أُرسل', async () => { config.telegramToken = 'tok'; status = 500; reply = 'x'; assert.equal((await ask('0977000003')).status, 502); clear(); config.smsWebhook = 'http://127.0.0.1:1/s?to={to}&m={text}'; assert.equal((await ask('0977000003')).status, 502); });
test('البوابة العامة بصيغة JSON ما زالت تعمل', async () => { config.smsWebhook = `http://127.0.0.1:${TP}/sms-json`; assert.equal((await ask('0977000004')).body.delivery, 'sms'); assert.equal(got[0].body.to, '+963977000004'); assert.match(got[0].body.text, /رمز براق/); });
test('SMSGate: الشكل الرسمي للطلب، ورمز صالح للدخول، وحالة الرسالة', async () => {
  Object.assign(config, { smsgateUser: 'USER', smsgatePass: 'pass:1', smsgateUrl: `http://127.0.0.1:${TP}/3rdparty/v1/message` }); status = 202; reply = { id: 'm1', state: 'Pending' }; const r = await ask('0977000005'); assert.equal(r.body.delivery, 'sms');
  assert.equal(got[0].url, '/3rdparty/v1/message'); assert.equal(Buffer.from(got[0].auth!.split(' ')[1], 'base64').toString(), 'USER:pass:1'); assert.deepEqual(got[0].body.phoneNumbers, ['+963977000005']); assert.equal(got[0].body.ttl, 300); const code = /\d{6}/.exec(got[0].body.textMessage.text)![0];
  assert.equal((await api('POST', '/api/auth/otp/verify', { phone: '0977000005', code, name: 'س' })).status, 200);
  status = 200; reply = { id: 'm1', state: 'Failed', recipients: [{ error: 'no service' }] }; assert.deepEqual(await smsgateState('m1'), { state: 'Failed', error: 'no service' }); assert.equal(got.at(-1)!.url, '/3rdparty/v1/message/m1');
  status = 401; const bad = await ask('0977000006'); assert.equal(bad.status, 502); assert.ok(!/pass:1|401|providerStatus/.test(JSON.stringify(bad.body)));
});
