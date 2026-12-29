import { z } from 'zod';
import { all, get, run, tx } from '../db.ts';
import { json, now, uid, bad, notFound } from '../util.ts';

/** kind: every store of that kind; partners: only the stores picked here. */
const link = z.object({ type: z.enum(['none', 'kind', 'partner', 'partners', 'url']).default('none'), kind: z.string().optional(), partnerId: z.string().optional(), partnerIds: z.array(z.string()).max(2000).optional(), url: z.string().optional() });
export const sectionSchema = z.object({
  id: z.string().min(1), name: z.string().min(1).max(60), kind: z.string().default('restaurant'), icon: z.string().default('stores'), image: z.string().default(''),
  visible: z.boolean().default(true), comingSoon: z.boolean().default(false), order: z.number().default(0), parentId: z.string().nullable().default(null), link: link.default({ type: 'none' }),
});
export const bannerSchema = z.object({
  id: z.string().min(1), title: z.string().max(80).default(''), subtitle: z.string().max(140).default(''), mediaType: z.enum(['image', 'video']).default('image'), media: z.string().default(''),
  showText: z.boolean().default(true), link: z.object({ type: z.enum(['none', 'partner', 'product', 'url']).default('none'), partnerId: z.string().default(''), productId: z.string().default(''), productName: z.string().max(160).default(''), url: z.string().default('') }).default({ type: 'none', partnerId: '', productId: '', productName: '', url: '' }),
  /** top: big moving strip at the top of the home screen; middle: between its sections; lists: above the lists of stores and offers; popup: once when the app opens. */
  place: z.enum(['top', 'middle', 'lists', 'popup']).default('top'),
  active: z.boolean().default(true), startsAt: z.string().default(''), endsAt: z.string().default(''), order: z.number().default(0),
});
export const homeConfigSchema = z.object({
  sections: z.array(sectionSchema).max(200).default([]),
  banners: z.array(bannerSchema).max(100).default([]),
  featuredPartnerIds: z.array(z.string()).max(200).default([]),
  featuredProductIds: z.array(z.string()).max(500).default([]),
  partnerOrder: z.record(z.string(), z.array(z.string())).default({}),
  hiddenPartnerIds: z.array(z.string()).default([]),
  texts: z.record(z.string(), z.string().max(300)).default({}),
});
export type HomeConfig = z.infer<typeof homeConfigSchema>;

export const DEFAULT_HOME: HomeConfig = homeConfigSchema.parse({
  sections: [
    { id: 'svc_restaurants', name: 'مطاعم', kind: 'restaurant', icon: 'restaurants', image: 'sections/restaurants.jpg', order: 0, link: { type: 'kind', kind: 'restaurant' } },
    { id: 'svc_stores', name: 'متاجر', kind: 'store', icon: 'stores', image: 'sections/store.jpg', order: 1, link: { type: 'kind', kind: 'store' } },
    { id: 'svc_clothes', name: 'ملابس', kind: 'clothes', icon: 'clothes', image: 'sections/clothes.jpg', order: 2, link: { type: 'kind', kind: 'clothes' } },
    { id: 'svc_pharmacy', name: 'صيدليات', kind: 'pharmacy', icon: 'pharmacy', image: 'sections/pharmacy.jpg', order: 3, link: { type: 'kind', kind: 'pharmacy' } },
    { id: 'svc_beauty', name: 'جمال وصحة', kind: 'beauty', icon: 'beauty', image: 'sections/beauty.jpg', order: 4, link: { type: 'kind', kind: 'beauty' } },
  ],
  texts: { 'customer.searchPlaceholder': 'ابحث عن أي شيء…', 'customer.homeTitle': 'الأقسام' },
});

export function ensureConfig() {
  if (!get("SELECT 1 FROM config_versions WHERE state = 'published'")) run("INSERT INTO config_versions (state, data, note, created_at, published_at) VALUES ('published', ?, 'النسخة الأولى', ?, ?)", JSON.stringify(DEFAULT_HOME), now(), now());
}
/** Web addresses only: a `javascript:` link would run inside every customer's app. "shop.com" gains https://; anything else is refused on save and blanked on read. */
function safeLinks(c: HomeConfig, strict = false): HomeConfig {
  const fix = (u: string | undefined, where: string) => { const v = (u ?? '').trim(); if (!v || /^(https?:\/\/|\/(?![/\\]))/i.test(v)) return v; if (/^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(v)) return `https://${v}`; if (strict) throw bad('BAD_LINK', `رابط غير صالح في «${where}»: يجب أن يبدأ بـ https://`); return ''; };
  for (const s of c.sections) if (s.link.url) s.link.url = fix(s.link.url, s.name); for (const b of c.banners) if (b.link.url) b.link.url = fix(b.link.url, b.title || 'بانر'); return c;
}
export const publishedConfig = (): HomeConfig => safeLinks(homeConfigSchema.parse(json(get<any>("SELECT data FROM config_versions WHERE state = 'published' ORDER BY id DESC LIMIT 1")?.data, DEFAULT_HOME)));
export const publishedMeta = () => get<any>("SELECT id, note, created_at, published_at FROM config_versions WHERE state = 'published' ORDER BY id DESC LIMIT 1");
export function draftConfig(): { config: HomeConfig; id: number | null; dirty: boolean } {
  const d = get<any>("SELECT id, data FROM config_versions WHERE state = 'draft' ORDER BY id DESC LIMIT 1");
  return d ? { config: safeLinks(homeConfigSchema.parse(json(d.data, DEFAULT_HOME))), id: d.id, dirty: true } : { config: publishedConfig(), id: null, dirty: false };
}
/** Names for the picked products, including ones not published yet. */
export const productNames = (ids: string[]): Record<string, string> => ids.length ? Object.fromEntries(all<any>(`SELECT p.id, p.name, r.name AS partner FROM products p JOIN partners r ON r.id = p.partner_id WHERE p.id IN (${ids.map(() => '?').join(',')})`, ...ids).map((x) => [x.id, `${x.name} — ${x.partner}`])) : {};
export function saveDraft(data: unknown, by: string | null, note = '') {
  const cfg = safeLinks(homeConfigSchema.parse(data), true);
  return tx(() => {
    run("DELETE FROM config_versions WHERE state = 'draft'");
    const r = run("INSERT INTO config_versions (state, data, note, created_by, created_at) VALUES ('draft', ?, ?, ?, ?)", JSON.stringify(cfg), note, by, now());
    return { id: Number(r.lastInsertRowid), config: cfg };
  });
}
export function publishDraft(by: string | null, note = '') {
  return tx(() => {
    const d = get<any>("SELECT * FROM config_versions WHERE state = 'draft' ORDER BY id DESC LIMIT 1"); if (!d) throw bad('NO_DRAFT', 'لا توجد تعديلات غير منشورة');
    run("UPDATE config_versions SET state = 'archived' WHERE state = 'published'");
    run("UPDATE config_versions SET state = 'published', published_at = ?, note = ?, created_by = COALESCE(created_by, ?) WHERE id = ?", now(), note || d.note, by, d.id);
    return d.id as number;
  });
}
export const configVersions = (limit = 50) => all<any>("SELECT id, state, note, created_by, created_at, published_at FROM config_versions ORDER BY id DESC LIMIT ?", limit);
/** Restoring never rewrites history: the old version becomes a new draft (preview, then publish). */
export function restoreVersion(id: number, by: string | null) {
  const v = get<any>('SELECT * FROM config_versions WHERE id = ?', id); if (!v) throw notFound('VERSION_NOT_FOUND');
  return saveDraft(json(v.data, DEFAULT_HOME), by, `استعادة النسخة #${id}`);
}
export function createPreviewToken(): string { const t = uid('pv') + uid(''); run('DELETE FROM preview_tokens WHERE expires_at < ?', now()); run('INSERT INTO preview_tokens (token_hash, expires_at) VALUES (?,?)', sha(t), now() + 30 * 60_000); return t; }
import { sha256 as sha } from '../util.ts';
export const previewTokenValid = (t: string) => !!get('SELECT 1 FROM preview_tokens WHERE token_hash = ? AND expires_at > ?', sha(t), now());
