/** Store lists for customers. Rows are read light, sorted and cut first; only the page that is sent is built in full. */
import { all, get } from '../db.ts';
import { version } from '../realtime.ts';
import { now } from '../util.ts';
import { serializePartner, serializeProduct } from './catalog.ts';
import { openState } from './hours.ts';
import type { HomeConfig } from './homeConfig.ts';

type Section = HomeConfig['sections'][number];
export interface ListInput { kind?: string; q?: string; featured?: boolean; ids?: string[]; open?: boolean; top?: boolean; limit: number; offset: number }
const LIGHT = 'id, status, is_open, accepting_orders, hours, holidays';

export function listPartners(cfg: HomeConfig, o: ListInput) {
  const w = ["status = 'active'"]; const p: any[] = [];
  if (o.kind) { w.push('kind = ?'); p.push(o.kind); } if (o.q) { w.push('name LIKE ?'); p.push(`%${o.q}%`); } if (o.featured) w.push('featured = 1'); if (o.top) w.push('parent_id IS NULL');
  const hidden = new Set(cfg.hiddenPartnerIds); let rows = all<any>(`SELECT ${o.open === undefined ? 'id' : LIGHT} FROM partners WHERE ${w.join(' AND ')} ORDER BY featured DESC, sort_order, name`, ...p).filter((r) => !hidden.has(r.id));
  const order = o.ids ?? (o.kind ? cfg.partnerOrder[o.kind] ?? [] : []); const place = new Map(order.map((x, i) => [x, i]));
  if (o.ids) rows = rows.filter((r) => place.has(r.id)); if (place.size) rows.sort((a, b) => (place.get(a.id) ?? 1e9) - (place.get(b.id) ?? 1e9));
  if (o.open !== undefined) { const t = now(); rows = rows.filter((r) => openState(r, t).open === o.open); }
  return { total: rows.length, partners: rows.slice(o.offset, o.offset + o.limit).map((r) => serializePartner(get<any>('SELECT * FROM partners WHERE id = ?', r.id))) };
}
/** What a section shows: the stores picked for it, or every store of its kind. */
export const sectionFilter = (s: Section): Pick<ListInput, 'kind' | 'ids'> => (s.link.type === 'partners' ? { ids: s.link.partnerIds ?? [] } : { kind: s.link.kind || s.kind });
/** Home screen rows: the first stores of every main section. */
export function homeGroups(cfg: HomeConfig, size = 6) {
  const seen = new Set<string>();
  return cfg.sections.filter((s) => s.visible && !s.parentId && !s.comingSoon && ['kind', 'none', 'partners'].includes(s.link.type)).sort((a, b) => a.order - b.order).filter((s) => { const key = s.link.type === 'partners' ? s.id : s.link.kind || s.kind; return !seen.has(key) && !!seen.add(key); })
    .map((s) => ({ sectionId: s.id, ...listPartners(cfg, { ...sectionFilter(s), top: s.link.type !== 'partners', limit: size, offset: 0 }) })).filter((g) => g.partners.length);
}
let deals: { at: number; of: number; list: any[] } = { at: 0, of: -1, list: [] };
/** Products sold below their normal price right now, for the offers page. */
export function discounted(cfg: HomeConfig, limit = 60) {
  if (deals.of !== version.catalog || now() - deals.at > 30_000) deals = { at: now(), of: version.catalog, list: all<any>("SELECT p.*, pa.name AS partner_name FROM products p JOIN partners pa ON pa.id = p.partner_id WHERE pa.status = 'active' AND p.hidden = 0 AND p.available = 1 AND ((p.discount_price IS NOT NULL AND p.discount_price < p.price) OR p.sizes GLOB '*\"salePrice\":[0-9]*') ORDER BY p.updated_at DESC LIMIT 400") };
  const hidden = new Set(cfg.hiddenPartnerIds); return deals.list.filter((r) => !hidden.has(r.partner_id)).map((r) => ({ ...serializeProduct(r), partnerName: r.partner_name })).filter((p) => (p.discountPrice != null && p.discountPrice < p.price) || (p.sizes as any[]).some((s) => s.salePrice != null && s.salePrice < s.price)).slice(0, limit);
}
