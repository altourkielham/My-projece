/** Isolated TEST environment: its own database, test accounts, and messages shown on screen instead of being sent.
 *  npm run demo            start (keeps what you did last time)
 *  npm run demo -- --reset start from a clean test database
 *  npm run demo -- --keys  the same test data, but with the message and Google keys from .env: codes are really sent */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'); const dir = process.env.BURAQ_TEST_DIR || join(root, 'data', 'test'); const port = Number(process.env.PORT || 4000);
if (process.argv.includes('--reset') && existsSync(join(dir, 'test.db'))) for (const f of ['test.db', 'test.db-wal', 'test.db-shm', 'test.db.audit-anchors']) rmSync(join(dir, f), { force: true });
Object.assign(process.env, { BURAQ_DB: join(dir, 'test.db'), BURAQ_UPLOADS: join(dir, 'uploads'), BURAQ_BACKUPS: join(dir, 'backups'), BURAQ_DEV_OUTBOX: '1', NODE_ENV: 'test' });
const KEYS = ['SMSGATE_USERNAME', 'SMSGATE_PASSWORD', 'SMSGATE_URL', 'TELEGRAM_GATEWAY_TOKEN', 'SMS_WEBHOOK_URL', 'MESSAGE_WEBHOOK_TOKEN', 'GOOGLE_CLIENT_ID']; const envFile = resolve(root, '../../.env'); const real = process.argv.includes('--keys'); // nothing else is ever read from .env here
if (real && existsSync(envFile)) { const e = parseEnv(readFileSync(envFile, 'utf8')); for (const k of KEYS) if (e[k]) process.env[k] = e[k]; }
const { start } = await import('../src/index.ts'); const { get, run, tx } = await import('../src/db.ts'); const { hashPassword } = await import('../src/auth.ts');
const s = await start(port); const now = Date.now();
const PASS = { admin: 'Admin-2026', store: 'Store-2026', driver: 'Driver-2026', customer: 'Zaboun-2026' };
if (!get("SELECT 1 FROM users WHERE id = 'test_admin'")) {
  const h = { a: await hashPassword(PASS.admin), s: await hashPassword(PASS.store), d: await hashPassword(PASS.driver), c: await hashPassword(PASS.customer) };
  tx(() => {
    run("INSERT INTO users (id, role, email, password_hash, name, is_super, created_at) VALUES ('test_admin','admin','admin@buraq.test',?,'المالك',1,?)", h.a, now);
    run("INSERT INTO users (id, role, phone, password_hash, name, partner_id, created_at) VALUES ('test_store','owner','+963933000001',?,'صاحب مايسترو','rest_maestro',?)", h.s, now); run("UPDATE partners SET owner_user_id = 'test_store' WHERE id = 'rest_maestro'"); run("UPDATE partners SET hours = ? WHERE id = 'rest_maestro'", JSON.stringify(Array.from({ length: 7 }, () => ({ open: true, from: '00:00', to: '23:59' })))); // the test store is always open
   
    run("INSERT INTO users (id, role, phone, password_hash, name, created_at) VALUES ('test_driver','driver','+963933000002',?,'سائق تجريبي',?)", h.d, now); run("INSERT INTO drivers (user_id, vehicle) VALUES ('test_driver','دراجة نارية')");
    run("INSERT INTO users (id, role, email, phone, password_hash, name, created_at) VALUES ('test_customer','customer','zaboun@buraq.test','+963933000003',?,'زبون تجريبي',?)", h.c, now);
  });
}
const u = `http://localhost:${port}`; const lan = Object.entries(networkInterfaces()).filter(([n]) => !/docker|veth|br-|vEthernet|VirtualBox|VMware|utun/i.test(n)).flatMap(([, a]) => a ?? []).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address); const sends = !!(process.env.SMSGATE_USERNAME || process.env.TELEGRAM_GATEWAY_TOKEN || process.env.SMS_WEBHOOK_URL);
console.log(`
  بيئة براق التجريبية تعمل (بيانات اختبار معزولة)
  الزبون   ${u}/          zaboun@buraq.test   ${PASS.customer}
  المتجر   ${u}/partner/  0933000001          ${PASS.store}
  السائق   ${u}/driver/   0933000002          ${PASS.driver}
  المدير   ${u}/admin/    admin@buraq.test    ${PASS.admin}
${lan.length ? `\n  من الهاتف (على شبكة Wi-Fi نفسها): ${lan.map((a) => `http://${a}:${port}`).join('  أو  ')}\n` : ''}${real ? `  الرسائل: ${sends ? 'حقيقية، تُرسل إلى الأرقام فعلاً' : 'لا يوجد مفتاح رسائل في .env (npm run keys)'}\n` : ''}  للإيقاف: Ctrl+C
`);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { s.stop().then(() => process.exit(0)); });
