/** Catalogue and partner mutations shared by the admin and partner APIs. Every change is audited and broadcast. */
import { z } from 'zod';
import { all, get, run, tx } from '../db.ts';
import { audit, type Actor } from '../audit.ts';
import { emit } from '../realtime.ts';
import { bad, conflict, json, normalizePhone, notFound, now, uid } from '../util.ts';
import { KINDS, serializeCategory, serializePartner, serializeProduct } from './catalog.ts';
import { defaultHours } from './hours.ts';

const money = z.number().int().min(0).max(1_000_000_000);
const hhmm = z.string().regex(/^\d{2}:\d{2}$/);
export const hoursSchema = z.array(z.object({ open: z.boolean(), from: hhmm, to: hhmm })).length(7);
const imageRef = z.string().max(2000).refine((v) => !v.startsWith('data:'), 'ارفع الصورة أولاً عبر /api/uploads');

export const partnerFields = z.object({
  kind: z.enum(KINDS), name: z.string().min(1).max(80), description: z.string().max(600), logo: imageRef, cover: imageRef, color: z.string().regex(/^#[0-9a-fA-F]{6}$/), color2: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  phone: z.string().max(30), address: z.string().max(300), lat: z.number().min(-90).max(90).nullable(), lng: z.number().min(-180).max(180).nullable(), hours: hoursSchema, holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(200),
  zones: z.array(z.object({ name: z.string().min(1).max(60), fee: money })).max(100), deliveryFee: money, minOrder: money, freeFrom: money, prepMinutes: z.number().int().min(1).max(600),
  status: z.enum(['active', 'suspended']), manualOpen: z.boolean(), acceptingOrders: z.boolean(), commissionRate: z.number().min(0).max(100).nullable(), parentId: z.string().nullable(), featured: z.boolean(), sortOrder: z.number().int(),
  paymentMethodIds: z.array(z.string()).max(20),
}).partial();
const COLUMN: Record<string, string> = { deliveryFee: 'delivery_fee', minOrder: 'min_order', freeFrom: 'free_from', prepMinutes: 'prep_minutes', manualOpen: 'is_open', acceptingOrders: 'accepting_orders', commissionRate: 'commission_rate', parentId: 'parent_id', sortOrder: 'sort_order', paymentMethodIds: 'payment_method_ids' };
const JSON_COLS = new Set(['hours', 'holidays', 'zones', 'paymentMethodIds']);
const toDb = (k: string, v: any) => (JSON_COLS.has(k) ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export function catalogChanged(partnerId: string, what: string) {
  run('UPDATE partners SET last_activity_at = ? WHERE id = ?', now(), partnerId);
  emit({ type: 'public.catalog', partnerId, payload: { partnerId, what } });
}
export function getPartnerRow(id: string) { const r = get<any>('SELECT * FROM partners WHERE id = ?', id); if (!r) throw notFound('PARTNER_NOT_FOUND'); return r; }

export function createPartner(actor: Actor, data: z.infer<typeof partnerFields>) {
  const d = partnerFields.parse(data); if (!d.name || !d.kind) throw bad('NAME_AND_KIND_REQUIRED', 'اسم المتجر ونوعه مطلوبان');
  if (d.parentId && !get('SELECT 1 FROM partners WHERE id = ?', d.parentId)) throw bad('PARENT_NOT_FOUND');
  return tx(() => {
    const id = uid('ptn'); const t = now();
    run('INSERT INTO partners (id, kind, name, hours, payment_method_ids, created_at, updated_at, last_activity_at) VALUES (?,?,?,?,?,?,?,?)', id, d.kind, d.name, JSON.stringify(d.hours ?? defaultHours()), JSON.stringify(all<any>('SELECT id FROM payment_methods ORDER BY rowid').map((m) => m.id)), t, t, t);
    writePartner(id, d);
    audit(actor, { action: 'partner.create', entity: 'partner', entityId: id, partnerId: id, after: d });
    emit({ type: 'public.catalog', partnerId: id, payload: { partnerId: id, what: 'partner' } });
    return serializePartner(getPartnerRow(id), { admin: true });
  });
}
function writePartner(id: string, d: Record<string, any>) {
  const keys = Object.keys(d).filter((k) => d[k] !== undefined);
  if (!keys.length) return;
  run(`UPDATE partners SET ${keys.map((k) => `${COLUMN[k] ?? k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => toDb(k, d[k])), now(), id);
}
export function updatePartner(actor: Actor, id: string, data: unknown) {
  const d = partnerFields.parse(data);
  if (d.parentId === id) throw bad('BAD_PARENT');
  return tx(() => {
    const before = serializePartner(getPartnerRow(id), { admin: true });
    writePartner(id, d);
    const after = serializePartner(getPartnerRow(id), { admin: true });
    const changed = Object.keys(d);
    audit(actor, { action: 'partner.update', entity: 'partner', entityId: id, partnerId: id, before: Object.fromEntries(changed.map((k) => [k, (before as any)[k]])), after: Object.fromEntries(changed.map((k) => [k, (after as any)[k]])) });
    catalogChanged(id, 'partner');
    return after;
  });
}
export function deletePartner(actor: Actor, id: string) {
  return tx(() => {
    const p = getPartnerRow(id);
    if (get('SELECT 1 FROM orders WHERE partner_id = ? LIMIT 1', id)) throw conflict('HAS_ORDERS', 'لا يمكن حذف متجر له طلبات؛ علّقه بدلاً من ذلك');
    run('UPDATE users SET status = ?, partner_id = NULL WHERE partner_id = ?', 'suspended', id);
    run('DELETE FROM offers WHERE partner_id = ?', id); run('DELETE FROM coupons WHERE partner_id = ?', id); run('DELETE FROM favorites WHERE partner_id = ?', id);
    run('DELETE FROM partners WHERE id = ?', id); // cascades categories and products
    audit(actor, { action: 'partner.delete', entity: 'partner', entityId: id, partnerId: id, before: { name: p.name } });
    emit({ type: 'public.catalog', partnerId: id, payload: { partnerId: id, what: 'partner_deleted' } });
  });
}

// ---------- categories ----------
export const categoryFields = z.object({ name: z.string().min(1).max(60), order: z.number().int().optional(), visible: z.boolean().optional() });
export function createCategory(actor: Actor, partnerId: string, data: unknown) {
  const d = categoryFields.parse(data); getPartnerRow(partnerId);
  const id = uid('cat'); const order = d.order ?? (get<any>('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM categories WHERE partner_id = ?', partnerId)!.n);
  run('INSERT INTO categories (id, partner_id, name, sort_order, visible) VALUES (?,?,?,?,?)', id, partnerId, d.name, order, d.visible === false ? 0 : 1);
  audit(actor, { action: 'category.create', entity: 'category', entityId: id, partnerId, after: d }); catalogChanged(partnerId, 'category');
  return serializeCategory(get('SELECT * FROM categories WHERE id = ?', id));
}
export function updateCategory(actor: Actor, id: string, data: unknown, partnerId?: string) {
  const c = get<any>('SELECT * FROM categories WHERE id = ?', id); if (!c || (partnerId && c.partner_id !== partnerId)) throw notFound('CATEGORY_NOT_FOUND');
  const d = categoryFields.partial().parse(data);
  run('UPDATE categories SET name = COALESCE(?, name), sort_order = COALESCE(?, sort_order), visible = COALESCE(?, visible) WHERE id = ?', d.name ?? null, d.order ?? null, d.visible === undefined ? null : d.visible ? 1 : 0, id);
  audit(actor, { action: 'category.update', entity: 'category', entityId: id, partnerId: c.partner_id, before: serializeCategory(c), after: d }); catalogChanged(c.partner_id, 'category');
  return serializeCategory(get('SELECT * FROM categories WHERE id = ?', id));
}
export function deleteCategory(actor: Actor, id: string, partnerId?: string) {
  const c = get<any>('SELECT * FROM categories WHERE id = ?', id); if (!c || (partnerId && c.partner_id !== partnerId)) throw notFound('CATEGORY_NOT_FOUND');
  run('UPDATE products SET category_id = NULL WHERE category_id = ?', id); run('DELETE FROM categories WHERE id = ?', id);
  audit(actor, { action: 'category.delete', entity: 'category', entityId: id, partnerId: c.partner_id, before: serializeCategory(c) }); catalogChanged(c.partner_id, 'category');
}

// ---------- products ----------
const size = z.object({ id: z.string().min(1), name: z.string().min(1).max(60), price: money, salePrice: money.nullable().optional(), bulkMin: z.number().int().min(2).max(99).nullable().optional(), bulkPrice: money.nullable().optional() });
const group = z.object({ id: z.string().min(1), name: z.string().min(1).max(60), required: z.boolean(), multiple: z.boolean(), options: z.array(z.object({ id: z.string().min(1), name: z.string().min(1).max(60), price: money })).max(50) });
export const productFields = z.object({
  categoryId: z.string().nullable(), name: z.string().min(1).max(120), image: imageRef, gallery: z.array(z.object({ id: z.string(), src: imageRef, label: z.string().max(60) })).max(12),
  description: z.string().max(800), ingredients: z.string().max(800), price: money, discountPrice: money.nullable(), sizes: z.array(size).max(30), optionGroups: z.array(group).max(20),
  stock: z.number().int().min(0).max(1_000_000).nullable(), available: z.boolean(), hidden: z.boolean(), featured: z.boolean(), order: z.number().int(),
}).partial();
const PCOL: Record<string, string> = { categoryId: 'category_id', discountPrice: 'discount_price', optionGroups: 'option_groups', order: 'sort_order' };
const PJSON = new Set(['gallery', 'sizes', 'optionGroups']);
function checkProduct(partnerId: string, d: any, current?: any) {
  if (d.categoryId && !get('SELECT 1 FROM categories WHERE id = ? AND partner_id = ?', d.categoryId, partnerId)) throw bad('BAD_CATEGORY', 'القسم لا يتبع هذا المتجر');
  const price = d.price ?? current?.price ?? 0; const sizes = d.sizes ?? json(current?.sizes, []);
  const disc = d.discountPrice !== undefined ? d.discountPrice : current?.discount_price;
  if (!sizes.length && !(price > 0)) throw bad('PRICE_REQUIRED', 'السعر مطلوب');
  if (disc != null && price > 0 && disc >= price) throw bad('BAD_DISCOUNT', 'سعر الخصم يجب أن يكون أقل من السعر');
  for (const s of sizes) if (s.salePrice != null && s.salePrice >= s.price) throw bad('BAD_DISCOUNT', 'سعر خصم الحجم يجب أن يكون أقل من سعره');
  for (const s of sizes) if (!!s.bulkMin !== !!s.bulkPrice || (s.bulkPrice && s.bulkPrice >= (s.salePrice ?? s.price))) throw bad('BAD_BULK', `سعر الكمية لـ «${s.name}»: اكتب العدد والسعر معاً، والسعر أقل من سعر القطعة`);
}
function writeProduct(id: string, d: Record<string, any>) {
  const keys = Object.keys(d).filter((k) => d[k] !== undefined); if (!keys.length) return;
  run(`UPDATE products SET ${keys.map((k) => `${PCOL[k] ?? k} = ?`).join(', ')}${d.available !== undefined ? ', auto_off = 0' : ''}, updated_at = ? WHERE id = ?`, ...keys.map((k) => (PJSON.has(k) ? JSON.stringify(d[k]) : typeof d[k] === 'boolean' ? (d[k] ? 1 : 0) : d[k])), now(), id);
}
export function createProduct(actor: Actor, partnerId: string, data: unknown) {
  const d = productFields.parse(data); if (!d.name) throw bad('NAME_REQUIRED'); getPartnerRow(partnerId); checkProduct(partnerId, d);
  return tx(() => {
    const id = uid('prd'); const t = now();
    const order = d.order ?? get<any>('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM products WHERE partner_id = ?', partnerId)!.n;
    run('INSERT INTO products (id, partner_id, name, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?)', id, partnerId, d.name, order, t, t);
    writeProduct(id, d);
    audit(actor, { action: 'product.create', entity: 'product', entityId: id, partnerId, after: d }); catalogChanged(partnerId, 'product');
    return serializeProduct(get('SELECT * FROM products WHERE id = ?', id));
  });
}
function productRow(id: string, partnerId?: string) { const r = get<any>('SELECT * FROM products WHERE id = ?', id); if (!r || (partnerId && r.partner_id !== partnerId)) throw notFound('PRODUCT_NOT_FOUND'); return r; }
/** `expectedUpdatedAt` gives optimistic concurrency: two editors of the same product can't silently overwrite each other. */
export function updateProduct(actor: Actor, id: string, data: unknown, partnerId?: string, expectedUpdatedAt?: number) {
  const d = productFields.parse(data);
  return tx(() => {
    const cur = productRow(id, partnerId);
    if (expectedUpdatedAt != null && cur.updated_at !== expectedUpdatedAt) throw conflict('EDIT_CONFLICT', 'عدّل شخص آخر هذا المنتج قبلك، أعد تحميله', { current: { ...serializeProduct(cur), updatedAt: cur.updated_at } });
    checkProduct(cur.partner_id, d, cur);
    writeProduct(id, d);
    const before = serializeProduct(cur); const after = serializeProduct(productRow(id));
    const ks = Object.keys(d);
    audit(actor, { action: d.price !== undefined && d.price !== cur.price ? 'product.price_change' : 'product.update', entity: 'product', entityId: id, partnerId: cur.partner_id, before: Object.fromEntries(ks.map((k) => [k, (before as any)[k]])), after: Object.fromEntries(ks.map((k) => [k, (after as any)[k]])) });
    catalogChanged(cur.partner_id, 'product');
    return { ...after, updatedAt: productRow(id).updated_at };
  });
}
export function deleteProduct(actor: Actor, id: string, partnerId?: string) {
  const cur = productRow(id, partnerId);
  run('DELETE FROM products WHERE id = ?', id);
  audit(actor, { action: 'product.delete', entity: 'product', entityId: id, partnerId: cur.partner_id, before: { name: cur.name, price: cur.price } }); catalogChanged(cur.partner_id, 'product');
}
export function cloneProduct(actor: Actor, id: string, partnerId?: string) {
  const cur = productRow(id, partnerId);
  const { id: _i, partnerId: _p, ...rest } = serializeProduct(cur) as any;
  return createProduct(actor, cur.partner_id, { ...rest, name: `${cur.name} (نسخة)`, order: undefined, hidden: true });
}
/** The whole order in one step; `ownPartnerId` limits a store to its own categories. */
export function reorderCategories(actor: Actor, ids: string[], ownPartnerId?: string) {
  const first = ids[0] ? get<any>('SELECT partner_id FROM categories WHERE id = ?', ids[0]) : null; const pid = ownPartnerId ?? first?.partner_id; if (!pid) throw notFound('CATEGORY_NOT_FOUND');
  tx(() => ids.forEach((id, i) => run('UPDATE categories SET sort_order = ? WHERE id = ? AND partner_id = ?', i, id, pid)));
  audit(actor, { action: 'category.reorder', entity: 'category', partnerId: pid, after: { count: ids.length } }); catalogChanged(pid, 'order');
}
export const bulkPriceSchema = z.object({ partnerId: z.string().optional(), categoryId: z.string().optional(), productIds: z.array(z.string()).max(5000).optional(), mode: z.enum(['percent', 'amount']), value: z.number().min(-1_000_000_000).max(1_000_000_000), round: z.number().int().min(1).max(10000).default(1) });
export function bulkPrice(actor: Actor, data: unknown, ownPartnerId?: string) {
  const d = bulkPriceSchema.parse(data);
  if (d.mode === 'percent' && (d.value > 1000 || d.value < -90)) throw bad('BAD_VALUE', 'النسبة بين ‎-90 و ‎1000');
  const where: string[] = []; const p: any[] = [];
  if (ownPartnerId) { where.push('partner_id = ?'); p.push(ownPartnerId); } else if (d.partnerId) { where.push('partner_id = ?'); p.push(d.partnerId); }
  if (d.categoryId) { where.push('category_id = ?'); p.push(d.categoryId); }
  if (d.productIds?.length) { where.push(`id IN (${d.productIds.map(() => '?').join(',')})`); p.push(...d.productIds); }
  if (!where.length) throw bad('SCOPE_REQUIRED', 'حدّد متجراً أو قسماً أو منتجات');
  const exact = (n: number) => Math.round(d.mode === 'percent' ? n * (1 + d.value / 100) : n + d.value);
  /** Rounding may never make something free: below half a step the exact price stays. A change that reaches zero is refused for the whole batch. */
  const f = (n: number, name: string) => { if (!n) return 0; const x = exact(n); if (x <= 0) throw bad('PRICE_TOO_LOW', `سعر «${name}» سيصبح صفراً أو أقل. لم يتغيّر شيء`); if (x > 1_000_000_000) throw bad('PRICE_TOO_HIGH', `سعر «${name}» سيتجاوز الحد المسموح`); return Math.round(x / d.round) * d.round || x; };
  /** Price and sale price together: rounding both to the same number would silently end the discount. */
  const pair = (price: number, sale: number | null | undefined, name: string): [number, number | null] => { const p = f(price, name); if (sale == null) return [p, null]; const s = f(sale, name); return s < p ? [p, s] : [exact(price), exact(sale) < exact(price) ? exact(sale) : null]; };
  return tx(() => {
    const rows = all<any>(`SELECT * FROM products WHERE ${where.join(' AND ')}`, ...p);
    for (const r of rows) {
      const sizes = json<any[]>(r.sizes, []).map((s) => { const [price, salePrice] = pair(s.price, s.salePrice, `${r.name} ${s.name}`); if (!s.bulkPrice) return { ...s, price, salePrice }; const b = f(s.bulkPrice, `${r.name} ${s.name}`); return { ...s, price, salePrice, bulkPrice: b < (salePrice ?? price) ? b : exact(s.bulkPrice) }; }); const [price, sale] = pair(r.price, r.discount_price, r.name);
      run('UPDATE products SET price = ?, discount_price = ?, sizes = ?, updated_at = ? WHERE id = ?', price, sale, JSON.stringify(sizes), now(), r.id);
    }
    audit(actor, { action: 'product.bulk_price', entity: 'product', partnerId: ownPartnerId ?? d.partnerId ?? null, after: { count: rows.length, mode: d.mode, value: d.value, categoryId: d.categoryId }, before: { sample: rows.slice(0, 20).map((r) => ({ name: r.name, price: r.price })) } });
    for (const pid of new Set(rows.map((r) => r.partner_id))) catalogChanged(pid, 'price');
    return { updated: rows.length };
  });
}
export { normalizePhone };
