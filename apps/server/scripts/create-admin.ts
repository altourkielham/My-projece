/** npm run admin:create -w @mrp/server -- --email you@mail.com --name "الاسم" --password "********" [--reset] */
import { closeDb, get, openDb, run } from '../src/db.ts';
import { checkPasswordStrength, hashPassword } from '../src/auth.ts';
import { isEmail, now, uid } from '../src/util.ts';
process.umask(0o077); const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : ''; };
const email = arg('email').toLowerCase(), password = arg('password') || process.env.ADMIN_PASSWORD || '', name = arg('name') || 'المالك';
if (!isEmail(email)) { console.error('--email مطلوب'); process.exit(1); }
try { checkPasswordStrength(password, { staff: true, not: [email] }); } catch (e) { console.error((e as Error).message); process.exit(1); } openDb();
const ex = get<any>("SELECT * FROM users WHERE is_super = 1");
if (ex && !process.argv.includes('--reset')) { console.error(`يوجد حساب مالك بالفعل (${ex.email}). أضف --reset لتغيير بريده وكلمة مروره.`); process.exit(1); }
const h = await hashPassword(password);
if (ex) { run('UPDATE users SET email = ?, password_hash = ?, name = ?, status = ?, totp_enabled = 0, totp_secret = NULL WHERE id = ?', email, h, name, 'active', ex.id); run('UPDATE sessions SET revoked_at = ? WHERE user_id = ?', now(), ex.id); }
else run("INSERT INTO users (id, role, email, password_hash, name, is_super, created_at) VALUES (?, 'admin', ?, ?, ?, 1, ?)", uid('adm'), email, h, name, now());
closeDb(); console.log('تم: حساب المالك جاهز —', email);
