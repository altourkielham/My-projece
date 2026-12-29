import { all, get } from '../db.ts';
import { json, now } from '../util.ts';
import { openState } from './hours.ts';

export const KINDS = ['restaurant', 'store', 'grocery', 'pharmacy', 'beauty', 'clothes'] as const;

export function serializePartner(r: any, opts: { admin?: boolean } = {}) {
  const st = openState(r, now());
  const rating = get<{ avg: number | null; c: number }>('SELECT AVG(stars) AS avg, COUNT(*) AS c FROM reviews WHERE partner_id = ?', r.id);
  const p: any = {
    id: r.id, kind: r.kind, name: r.name, description: r.description, logo: r.logo, cover: r.cover, color: r.color, color2: r.color2, phone: r.phone, address: r.address, lat: r.lat, lng: r.lng,
    hours: json(r.hours, []), holidays: json(r.holidays, []), zones: json(r.zones, []), deliveryFee: r.delivery_fee, minOrder: r.min_order, freeFrom: r.free_from, prepMinutes: r.prep_minutes,
    status: r.status, manualOpen: !!r.is_open, acceptingOrders: !!r.accepting_orders, isOpen: st.open, closedReason: st.reason, parentId: r.parent_id, featured: !!r.featured, sortOrder: r.sort_order,
    paymentMethodIds: json(r.payment_method_ids, []), rating: rating?.avg ? Math.round(rating.avg * 10) / 10 : 0, ratingCount: rating?.c ?? 0,
  };
  if (opts.admin) Object.assign(p, { commissionRate: r.commission_rate, ownerUserId: r.owner_user_id, createdAt: r.created_at, lastActivityAt: r.last_activity_at });
  return p;
}

export const serializeProduct = (r: any) => ({
  id: r.id, partnerId: r.partner_id, categoryId: r.category_id, name: r.name, image: r.image, gallery: json(r.gallery, []), description: r.description, ingredients: r.ingredients,
  price: r.price, discountPrice: r.discount_price, sizes: json(r.sizes, []), optionGroups: json(r.option_groups, []), stock: r.stock, available: !!r.available, hidden: !!r.hidden, featured: !!r.featured, order: r.sort_order, updatedAt: r.updated_at,
});
export const serializeCategory = (r: any) => ({ id: r.id, partnerId: r.partner_id, name: r.name, order: r.sort_order, visible: !!r.visible });

export function partnerMenu(partnerId: string, includeHidden = false) {
  const cats = all<any>(`SELECT * FROM categories WHERE partner_id = ? ${includeHidden ? '' : 'AND visible = 1'} ORDER BY sort_order, rowid`, partnerId).map(serializeCategory);
  const products = all<any>(`SELECT * FROM products WHERE partner_id = ? ${includeHidden ? '' : 'AND hidden = 0'} ORDER BY sort_order, rowid`, partnerId).map(serializeProduct);
  return { categories: cats, products };
}

// ---- pricing (same rules as the apps) ----
/** `bulkPrice` for each piece once the order holds `bulkMin` pieces of this size in the same category (three medium pizzas of any kind, for example). */
export interface Size { id: string; name: string; price: number; salePrice?: number | null; bulkMin?: number | null; bulkPrice?: number | null }
export interface OptionGroup { id: string; name: string; required: boolean; multiple: boolean; options: { id: string; name: string; price: number }[] }
const ratio = (price: number, disc: number | null) => (disc != null && price > 0 && disc < price ? disc / price : 1);
export function unitPrice(p: { price: number; discount_price: number | null; sizes: string; option_groups: string }, sizeId: string | null, optionIds: string[], together = 0) {
  const sizes = json<Size[]>(p.sizes, []); const groups = json<OptionGroup[]>(p.option_groups, []);
  let size: Size | undefined;
  if (sizes.length) { size = sizes.find((s) => s.id === sizeId); if (!size) return { error: 'SIZE_REQUIRED' as const }; }
  let unit = size ? (size.salePrice != null && size.salePrice < size.price ? size.salePrice : Math.round(size.price * ratio(p.price, p.discount_price))) : (p.discount_price != null && p.discount_price < p.price ? p.discount_price : p.price);
  if (size?.bulkMin && size.bulkPrice && together >= size.bulkMin) unit = Math.min(unit, size.bulkPrice);
  const opts: { name: string; price: number }[] = [];
  const chosen = new Set(optionIds);
  for (const g of groups) {
    const picked = g.options.filter((o) => chosen.has(o.id));
    if (g.required && !picked.length) return { error: 'OPTION_REQUIRED' as const, group: g.name };
    if (!g.multiple && picked.length > 1) return { error: 'OPTION_SINGLE' as const, group: g.name };
    for (const o of picked) { unit += o.price; opts.push({ name: o.name, price: o.price }); }
  }
  for (const id of chosen) if (!groups.some((g) => g.options.some((o) => o.id === id))) return { error: 'OPTION_UNKNOWN' as const };
  return { unit: Math.round(unit), sizeName: size?.name ?? '', options: opts, error: undefined };
}
export const basePrice = (p: any) => { const s = json<Size[]>(p.sizes, []); return s.length ? Math.min(...s.map((x) => (x.salePrice != null && x.salePrice < x.price ? x.salePrice : Math.round(x.price * ratio(p.price, p.discount_price))))) : p.discount_price != null && p.discount_price < p.price ? p.discount_price : p.price; };
