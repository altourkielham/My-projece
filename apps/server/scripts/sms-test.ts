/** npm run sms:test -- 09xxxxxxxx   Sends one real message with the keys in .env and reports what happened to it. */
import { messenger, smsgate, smsgateState } from '../src/auth.ts'; import { config } from '../src/config.ts'; import { normalizePhone } from '../src/util.ts';
const phone = normalizePhone(process.argv[2] ?? ''); const stop = (m: string): never => { console.error(`\n${m}\n`); process.exit(1); };
if (!phone) stop('اكتب الرقم بعد الأمر، مثال: npm run sms:test -- 0933123456');
if (!config.smsgateUser && !config.telegramToken && !config.smsWebhook) stop('لا يوجد مفتاح رسائل بعد. أضفه أولاً: npm run keys');
const code = String(Math.floor(100000 + Math.random() * 900000)), text = `براق: رسالة تجربة ${code}`;
try {
  if (!config.smsgateUser) { const via = await messenger.sendCode(phone!, code); console.log(`\nقبلت الخدمة الرسالة (${via}). تأكد أن الرمز ${code} وصل إلى ${phone}.\n`); process.exit(0); }
  const id = await smsgate(phone!, text); console.log(`\nقبل SMSGate الرسالة. أنتظر هاتف الإرسال… (الرمز ${code})`); let s: { state: string; error?: string } = { state: '' };
  for (let i = 0; i < 30; i++) { s = await smsgateState(id); if (['Sent', 'Delivered', 'Failed'].includes(s.state)) break; await new Promise((r) => setTimeout(r, 2000)); }
  if (s.state === 'Failed') stop(`فشل الإرسال من الهاتف${s.error ? `: ${s.error}` : ''}. تأكد من رصيد الشريحة والتغطية وإذن الرسائل في تطبيق SMSGate.`);
  if (!['Sent', 'Delivered'].includes(s.state)) stop('الرسالة ما زالت تنتظر. افتح تطبيق SMSGate على هاتف الإرسال، وتأكد أنه Online ومتصل بالإنترنت.');
  console.log(`\n${s.state === 'Delivered' ? 'وصلت الرسالة' : 'أرسلها الهاتف'} إلى ${phone}. تأكد أن الرمز ${code} ظهر عندك.\n`);
} catch (e: any) { const st = e?.providerStatus; stop(st === 401 || st === 403 ? 'اسم المستخدم أو كلمة المرور في SMSGate غير صحيحة. أعد: npm run keys' : st === 0 ? 'لا يمكن الوصول إلى خدمة الرسائل. تأكد من الإنترنت.' : `${e?.message ?? e}${st ? ` (رد الخدمة ${st})` : ''}`); }
