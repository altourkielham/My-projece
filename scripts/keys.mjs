// npm run keys   Asks for the outside keys and saves them in .env on this computer only.
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'; import { createInterface } from 'node:readline'; import { fileURLToPath } from 'node:url';
const file = fileURLToPath(new URL('../.env', import.meta.url)); let lines = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/) : [];
const has = (k) => lines.some((l) => l.startsWith(`${k}=`) && l.replace(/^[^=]*=/, '').replace(/'/g, '').trim()); const put = (k, v) => { lines = lines.filter((l) => !l.startsWith(`${k}=`)); if (v) lines.push(`${k}='${v}'`); };
const rl = createInterface({ input: process.stdin }); const input = rl[Symbol.asyncIterator](); const ask = async (q) => { process.stdout.write(q); return ((await input.next()).value ?? '').trim(); };
console.log('\nاكتب القيمة ثم Enter. اتركها فارغة لتبقى كما هي، واكتب - لحذفها.\nتُحفظ في ملف .env على جهازك فقط. لا ترفعه إلى GitHub.\n');
for (const [k, label] of [['SMSGATE_USERNAME', 'اسم المستخدم في SMSGate'], ['SMSGATE_PASSWORD', 'كلمة المرور في SMSGate'], ['TELEGRAM_GATEWAY_TOKEN', 'رمز Telegram Gateway'], ['GOOGLE_CLIENT_ID', 'معرّف Google (Client ID)']]) {
  const v = await ask(`${label}${has(k) ? ' [موجود]' : ''}: `); if (v.includes("'")) { console.log("لا يجوز أن تحتوي القيمة على علامة '"); continue; } if (v) put(k, v === '-' ? '' : v);
}
rl.close(); writeFileSync(file, `${lines.filter((l, i) => l || i < lines.length - 1).join('\n').trimEnd()}\n`); try { chmodSync(file, 0o600); } catch {}
console.log('\nحُفظت. للتأكد من الرسائل: npm run sms:test -- رقمك\nولتجربة التطبيقات بها: npm run demo -- --keys\n');
