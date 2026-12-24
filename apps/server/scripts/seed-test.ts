/** Bulk data for load tests. Refuses to run without an explicit BURAQ_DB, so it can never touch the real database. */
import { writeFileSync } from 'node:fs';
import { sha256 } from '../src/util.ts';
if (!process.env.BURAQ_DB) { console.error('BURAQ_DB مطلوب'); process.exit(1); }
const { openDb, run, tx, closeDb, get } = await import('../src/db.ts'); const { seedInitial } = await import('../src/seed.ts'); const { hashPassword } = await import('../src/auth.ts');
const N = { customers: 5000, stores: 100, drivers: 200, admins: 10, products: 10_000, orders: 10_000 }; const t0 = Date.now(); const now = t0; openDb(); seedInitial(); const pw = await hashPassword('Load-Test-1'); const D = 86_400_000;
const hours = JSON.stringify(Array.from({ length: 7 }, () => ({ open: true, from: '00:00', to: '23:59' }))); const kinds = ['restaurant', 'store', 'pharmacy', 'beauty', 'clothes']; const tokens: any = { customers: [], stores: [], drivers: [], admins: [] };
const sess = (kind: string, id: string, app: string, extra: object = {}) => { const token = `load-${id}-0123456789abcdef0123456789abcdef`; run('INSERT INTO sessions (id, user_id, token_hash, app, device, created_at, last_seen_at, expires_at) VALUES (?,?,?,?,?,?,?,?)', `s_${id}`, id, sha256(token), app, 'load', now, now, now + 30 * D); tokens[kind].push({ id, token, ...extra }); };
tx(() => {
  for (let i = 0; i < N.customers; i++) { const id = `lc${i}`; run("INSERT INTO users (id, role, email, phone, password_hash, name, created_at) VALUES (?,'customer',?,?,?,?,?)", id, `lc${i}@load.test`, `+96394${String(1000000 + i)}`, pw, `زبون ${i}`, now - (i % 90) * D); sess('customers', id, 'customer'); }
  for (let i = 0; i < N.admins; i++) { const id = `la${i}`; run("INSERT INTO users (id, role, email, password_hash, name, is_super, created_at) VALUES (?,'admin',?,?,?,?,?)", id, `la${i}@load.test`, pw, `مدير ${i}`, i ? 0 : 1, now); if (i) run('UPDATE users SET permissions = ? WHERE id = ?', '{"stores":true,"products":true,"orders":true,"stats":true,"drivers":true}', id); sess('admins', id, 'admin'); }
  for (let i = 0; i < N.drivers; i++) { const id = `ld${i}`; run("INSERT INTO users (id, role, phone, password_hash, name, created_at) VALUES (?,'driver',?,?,?,?)", id, `+96395${String(1000000 + i)}`, pw, `سائق ${i}`, now); run('INSERT INTO drivers (user_id, vehicle, online) VALUES (?,?,1)', id, 'دراجة'); sess('drivers', id, 'driver'); }
  const per = N.products / N.stores;
  for (let s = 0; s < N.stores; s++) {
    const p = `lp${s}`, o = `lo${s}`; run("INSERT INTO partners (id, kind, name, hours, delivery_fee, owner_user_id, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)", p, kinds[s % 5], `متجر ${s}`, hours, 5000, o, s + 1, now, now);
    run("INSERT INTO users (id, role, phone, password_hash, name, partner_id, created_at) VALUES (?,'owner',?,?,?,?,?)", o, `+96396${String(1000000 + s)}`, pw, `صاحب ${s}`, p, now); sess('stores', o, 'partner', { partnerId: p });
    for (let c = 0; c < 5; c++) run('INSERT INTO categories (id, partner_id, name, sort_order) VALUES (?,?,?,?)', `${p}c${c}`, p, `قسم ${c}`, c);
    for (let k = 0; k < per; k++) run('INSERT INTO products (id, partner_id, category_id, name, description, price, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', `${p}x${k}`, p, `${p}c${k % 5}`, `منتج ${s}-${k}`, 'وصف منتج للاختبار', 5000 + (k % 40) * 1000, k, now, now);
  }
  for (let i = 0; i < N.orders; i++) {
    const c = (i * 7) % N.customers, s = (i * 13) % N.stores, k = (i * 31) % per, price = 5000 + (k % 40) * 1000, at = now - Math.floor((i / N.orders) * 60 * D) - 3_600_000, bad = i % 12 === 0, com = Math.round(price / 10), id = `lh${i}`;
    run('INSERT INTO orders (id, number, customer_id, partner_id, status, items, subtotal, delivery_fee, total, commission_rate, commission_amount, partner_net, payment_method_id, payment_status, customer_name, customer_phone, address, created_at, updated_at, accepted_at, ready_at, picked_at, delivered_at) VALUES (?,?,?,?,?,?,?,?,?,10,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, `L-${i}`, `lc${c}`, `lp${s}`, bad ? 'cancelled' : 'completed', JSON.stringify([{ productId: `lp${s}x${k}`, name: `منتج ${s}-${k}`, sizeName: '', options: [], qty: 1, unitPrice: price, note: '' }]), price, 5000, price + 5000, com, price - com, 'pm_cash', bad ? 'unpaid' : 'paid', `زبون ${c}`, `+96394${1000000 + c}`, 'عنوان اختبار', at, at, at + 60_000, bad ? null : at + 1_500_000, bad ? null : at + 1_800_000, bad ? null : at + 3_000_000);
    if (!bad) run("INSERT INTO deliveries (order_id, driver_id, status, assigned_at, picked_at, delivered_at) VALUES (?,?,'delivered',?,?,?)", id, `ld${i % N.drivers}`, at + 1_600_000, at + 1_800_000, at + 3_000_000);
  }
});
const c = (t: string, w = '1=1') => get<any>(`SELECT COUNT(*) AS c FROM ${t} WHERE ${w}`)!.c;
console.log(JSON.stringify({ seconds: (Date.now() - t0) / 1000, customers: c('users', "role='customer'"), stores: c('partners'), drivers: c('drivers'), admins: c('users', "role='admin'"), products: c('products'), orders: c('orders') }));
if (process.env.TOKENS_OUT) writeFileSync(process.env.TOKENS_OUT, JSON.stringify(tokens)); closeDb();
