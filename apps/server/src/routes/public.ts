import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { all, get } from '../db.ts';
import { messenger } from '../auth.ts';
import { openState } from '../lib/hours.ts';
import { getSettings, PRIVACY } from '../lib/settings.ts';
import { publicRewards } from '../lib/rewards.ts';
import { discounted, homeGroups, listPartners, sectionFilter } from '../lib/listing.ts';
import { draftConfig, previewTokenValid, publishedConfig, publishedMeta } from '../lib/homeConfig.ts';
import { partnerMenu, serializePartner, serializeProduct, basePrice, KINDS } from '../lib/catalog.ts';
import { json, notFound, now } from '../util.ts';
import { onlineCounts } from '../realtime.ts';

export const publicSettings = () => { const s = getSettings(); return { platformName: s.platformName, platformLogo: s.platformLogo, tagline: s.tagline, brandColor: s.brandColor, currencyCode: s.currencyCode, currencySymbol: s.currencySymbol, supportPhone: s.supportPhone, supportEmail: s.supportEmail, ordersPaused: s.ordersPaused, pauseMessage: s.pauseMessage, cancelWindowMinutes: s.cancelWindowMinutes, editWindowMinutes: s.editWindowMinutes, cancelAfterAccept: s.cancelAfterAccept, payMinutes: s.payMinutes, returnHours: s.returnHours, rewards: publicRewards(), auth: messenger.available() }; };

export function registerPublic(app: FastifyInstance) {
  app.get('/api/health', async () => ({ ok: true, time: now() }));

  /** Everything a client needs to draw its shell: settings + published (or previewed) home layout. */
  app.get('/api/config', async (req) => {
    const pv = String(req.headers['x-preview-token'] || (req.query as any)?.preview || '');
    const preview = pv && previewTokenValid(pv);
    const cfg = preview ? draftConfig().config : publishedConfig();
    const t = now(); const d = new Date(t).toLocaleDateString('en-CA');
    return { ok: true, preview: !!preview, settings: publicSettings(), config: { ...cfg, banners: cfg.banners.filter((b) => b.active && (!b.startsAt || b.startsAt <= d) && (!b.endsAt || b.endsAt >= d)).sort((a, b) => a.order - b.order), sections: cfg.sections.filter((s) => s.visible).sort((a, b) => a.order - b.order) }, version: publishedMeta()?.id ?? 0, paymentMethods: all<any>('SELECT id, name, kind, details FROM payment_methods WHERE active = 1') };
  });

  /** The layout a visitor sees: published, or the draft for whoever holds a preview link. */
  const layout = (req: any) => { const pv = String(req.query?.preview || ''); return pv && previewTokenValid(pv) ? draftConfig().config : publishedConfig(); };
  app.get('/api/partners', async (req) => {
    const q = z.object({ kind: z.string().optional(), section: z.string().max(80).optional(), q: z.string().max(60).optional(), featured: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1e9).default(0), open: z.enum(['0', '1']).optional() }).parse(req.query);
    const cfg = layout(req); const s = q.section ? cfg.sections.find((x) => x.id === q.section) : undefined; if (q.section && !s) throw notFound('SECTION_NOT_FOUND');
    return { ok: true, ...listPartners(cfg, { ...(s ? sectionFilter(s) : { kind: q.kind || undefined }), q: q.q, featured: q.featured === '1', open: q.open === undefined ? undefined : q.open === '1', limit: q.limit, offset: q.offset }) };
  });
  app.get('/api/home', async (req) => ({ ok: true, groups: homeGroups(layout(req)) }));

  /** Hand-picked stores and products for the home screen, in the order chosen by the admin. */
  app.get('/api/featured', async (req) => {
    const cfg = layout(req);
    const partners = cfg.featuredPartnerIds.map((x) => get<any>("SELECT * FROM partners WHERE id = ? AND status = 'active'", x)).filter(Boolean).map((r) => serializePartner(r));
    const products = cfg.featuredProductIds.map((x) => get<any>("SELECT p.*, pa.name AS partner_name FROM products p JOIN partners pa ON pa.id = p.partner_id WHERE p.id = ? AND p.hidden = 0 AND p.available = 1 AND pa.status = 'active'", x)).filter(Boolean).map((r: any) => ({ ...serializeProduct(r), partnerName: r.partner_name }));
    return { ok: true, partners, products };
  });

  app.get('/api/partners/:id', async (req) => {
    const id = (req.params as any).id; const r = get<any>("SELECT * FROM partners WHERE id = ? AND status = 'active'", id); if (!r) throw notFound('PARTNER_NOT_FOUND');
    const offers = all<any>("SELECT id, title, description, image, ends_at AS endsAt FROM offers WHERE partner_id = ? AND active = 1 AND (ends_at IS NULL OR ends_at = '' OR ends_at >= ?)", id, new Date().toLocaleDateString('en-CA'));
    const reviews = all<any>('SELECT customer_name AS customerName, stars, text, at FROM reviews WHERE partner_id = ? ORDER BY at DESC LIMIT 10', id);
    const branches = all<any>("SELECT id, name, address, phone FROM partners WHERE parent_id = ? AND status = 'active'", r.parent_id ?? id);
    return { ok: true, partner: serializePartner(r), ...partnerMenu(id), offers, reviews, branches: branches.filter((b) => b.id !== id) };
  });

  app.get('/api/search', async (req) => {
    const q = z.object({ q: z.string().min(1).max(60) }).parse(req.query); const like = `%${q.q}%`; const hidden = new Set(publishedConfig().hiddenPartnerIds);
    const partners = all<any>("SELECT * FROM partners WHERE status = 'active' AND (name LIKE ? OR description LIKE ?) LIMIT 20", like, like).filter((r) => !hidden.has(r.id)).map((r) => serializePartner(r));
    const products = all<any>("SELECT p.*, pa.name AS partner_name FROM products p JOIN partners pa ON pa.id = p.partner_id WHERE pa.status = 'active' AND p.hidden = 0 AND (p.name LIKE ? OR p.description LIKE ? OR p.ingredients LIKE ?) ORDER BY p.name LIMIT 30", like, like, like).filter((r) => !hidden.has(r.partner_id)).map((r) => ({ ...serializeProduct(r), partnerName: r.partner_name, from: basePrice(r) }));
    return { ok: true, partners, products };
  });

  app.get('/api/offers', async () => ({ ok: true, products: discounted(publishedConfig()), offers: all<any>("SELECT o.id, o.partner_id AS partnerId, o.title, o.description, o.image, o.ends_at AS endsAt, p.name AS partnerName FROM offers o LEFT JOIN partners p ON p.id = o.partner_id WHERE o.active = 1 AND (o.ends_at IS NULL OR o.ends_at = '' OR o.ends_at >= ?) AND (o.partner_id IS NULL OR p.status = 'active')", new Date().toLocaleDateString('en-CA')) }));
  app.get('/api/privacy', async () => ({ ok: true, text: getSettings().privacyText || PRIVACY, supportPhone: getSettings().supportPhone, supportEmail: getSettings().supportEmail }));
  app.get('/api/kinds', async () => ({ ok: true, kinds: KINDS }));
}
export { json, openState, onlineCounts };
