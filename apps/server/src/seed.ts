import { all, get, run, tx } from './db.ts';
import { ensureConfig } from './lib/homeConfig.ts';
import { defaultHours } from './lib/hours.ts';
import { json, now } from './util.ts';
import maestro from './maestro.json' with { type: 'json' };

/** Menus stored before quantity prices existed only promised "3 medium pizzas or more" in the description. Once, and only where the owner changed neither the size's price nor the text. */
function quantityPrice() {
  if (get("SELECT 1 FROM settings WHERE key = 'maestro_bulk'")) return;
  tx(() => {
    for (const m of maestro as any[]) { const r = get<any>('SELECT sizes, description FROM products WHERE id = ?', m.id); if (!r) continue; const old = json<any[]>(r.sizes, []); const sizes = old.map((s) => { const n = m.sizes.find((x: any) => x.id === s.id); return n?.bulkMin && s.price === n.price && s.bulkMin === undefined ? { ...s, bulkMin: n.bulkMin, bulkPrice: n.bulkPrice } : s; });
      const text = r.description === `${m.name}.` || r.description === `${m.name}. عند طلب 3 بيتزا وسط أو أكثر يصبح سعر الواحدة 35,000 ل.س.` ? '' : r.description; if (text !== r.description || JSON.stringify(sizes) !== JSON.stringify(old)) run('UPDATE products SET sizes = ?, description = ?, updated_at = ? WHERE id = ?', JSON.stringify(sizes), text, now(), m.id); }
    run("INSERT INTO settings (key, value, updated_at) VALUES ('maestro_bulk', '1', ?)", now());
  });
}
/** First start: payment method, published layout and the real Maestro Pizza menu that already existed in the apps. Runs once. */
export function seedInitial() {
  ensureConfig();
  run("INSERT OR IGNORE INTO payment_methods (id, name, kind, active, details) VALUES ('pm_cash', 'الدفع عند الاستلام', 'cash', 1, 'نقداً عند وصول الطلب')");
  // Sham Cash waits, switched off, for the owner's own account number
  if (!get("SELECT 1 FROM settings WHERE key = 'shamcash'")) tx(() => {
    run("INSERT OR IGNORE INTO payment_methods (id, name, kind, active, details) VALUES ('pm_shamcash', 'شام كاش', 'manual', 0, 'حوّل المبلغ من تطبيق شام كاش، ثم اكتب رقم العملية')");
    for (const p of all<any>('SELECT id, payment_method_ids FROM partners')) run('UPDATE partners SET payment_method_ids = ? WHERE id = ?', JSON.stringify([...new Set([...json<string[]>(p.payment_method_ids, []), 'pm_shamcash'])]), p.id);
    run("INSERT INTO settings (key, value, updated_at) VALUES ('shamcash', '1', ?)", now());
  });
  quantityPrice();
  if (get("SELECT 1 FROM settings WHERE key = 'seeded'")) return;
  tx(() => {
    const t = now();
    run("INSERT OR IGNORE INTO partners (id, kind, name, description, logo, payment_method_ids, hours, created_at, updated_at, last_activity_at) VALUES ('rest_maestro', 'restaurant', 'مايسترو بيتزا', 'أشهى البيتزا والمناقيش والوجبات السريعة بطابع عصري فاخر.', 'menu/maestro-logo.jpg', '[\"pm_cash\",\"pm_shamcash\"]', ?, ?, ?, ?)", JSON.stringify(defaultHours()), t, t, t);
    ['البيتزا', 'المناقيش', 'الوجبات', 'المشروبات', 'الإضافات', 'العروض'].forEach((n, i) => run('INSERT OR IGNORE INTO categories (id, partner_id, name, sort_order) VALUES (?, ?, ?, ?)', `cat_maestro_${i}`, 'rest_maestro', n, i));
    for (const p of maestro as any[]) run('INSERT OR IGNORE INTO products (id, partner_id, category_id, name, image, description, ingredients, price, sizes, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', p.id, 'rest_maestro', p.categoryId, p.name, p.image, p.description, p.ingredients, p.price, JSON.stringify(p.sizes), p.order, t, t);
    run("INSERT INTO settings (key, value, updated_at) VALUES ('seeded', '1', ?)", t);
  });
}
