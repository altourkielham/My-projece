import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { audit } from './audit.ts';
import { actorOf } from './auth.ts';
import { config } from './config.ts';
import { HttpError, now } from './util.ts';

// ---------- request limits ----------
const hits = new Map<string, { n: number; until: number }>();
setInterval(() => { const t = now(); for (const [k, h] of hits) if (h.until <= t) hits.delete(k); }, 60_000).unref();
/** 0 when the call may go on, otherwise the seconds to wait. `first` is true once per window, for the log. */
export function spend(key: string, max: number, ms: number) {
  const t = now(); let h = hits.get(key); if (!h || h.until <= t) hits.set(key, (h = { n: 0, until: t + ms }));
  h.n++; const cap = max * config.rateScale; return { wait: h.n > cap ? Math.ceil((h.until - t) / 1000) : 0, first: h.n === Math.floor(cap) + 1 };
}
const MIN = 60_000;
/** Whole neighbourhoods share one address on Syrian mobile networks, so the limits by address are wide; those by account are what a person can really do. */
function limits(req: FastifyRequest): [string, number, number][] {
  const path = req.url.split('?')[0]; if (!path.startsWith('/api/') || path === '/api/health') return []; const write = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS'; const ip = `ip:${req.ip}`;
  const l: [string, number, number][] = req.user ? [[`u:${req.user.id}`, 900, MIN], ...(write ? [[`w:${req.user.id}`, 240, MIN] as [string, number, number]] : [])] : [[ip, 1500, MIN], ...(write ? [[`w${ip}`, 600, MIN] as [string, number, number]] : [])];
  if (write && path.startsWith('/api/auth/')) l.push([`a${ip}`, 400, 10 * MIN]); if (/^\/api\/auth\/(register|guest)$/.test(path)) l.push([`n${ip}`, 200, 10 * MIN]); if (write && (path === '/api/uploads' || path.endsWith('/payment'))) l.push([`f:${req.user?.id ?? ip}`, 300, 10 * MIN]);
  return l;
}

// ---------- what browsers are told ----------
/** Inline scripts of our own pages, by fingerprint: any other inline script, however it got into the page, does not run. */
const inline = (html: string) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join(' ');
const pageCsp = new Map<string, string>();
export function csp(html: string, host: string) {
  let p = pageCsp.get(html); if (!p) { if (pageCsp.size > 20) pageCsp.clear(); p = inline(html); pageCsp.set(html, p); }
  const h = /^[a-z0-9.:[\]-]+$/i.test(host) ? ` ws://${host} wss://${host}` : ''; const g = 'https://accounts.google.com/gsi/';
  return ["default-src 'self'", `script-src 'self' ${p} ${g}client`, `style-src 'self' 'unsafe-inline' ${g}style`, "img-src 'self' data: blob: https:", "media-src 'self' data: blob: https:", "font-src 'self' data:", `connect-src 'self' data: blob:${h} ${g}`, `frame-src 'self' ${g}`, "worker-src 'self' blob:", "frame-ancestors 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'"].join('; ');
}
const CLOSED = "default-src 'none'; frame-ancestors 'none'";

export function shield(app: FastifyInstance) {
  app.addHook('onRequest', async (req, reply) => {
    for (const [key, max, ms] of limits(req)) {
      const { wait, first } = spend(key, max, ms); if (!wait) continue;
      if (first) audit(actorOf(req.user, req.ip), { action: 'access.rate_limited', entity: 'route', entityId: `${req.method} ${req.url.split('?')[0]}`, result: 'denied' });
      reply.header('retry-after', wait); throw new HttpError(429, 'TOO_MANY_REQUESTS', 'طلبات كثيرة جداً، انتظر قليلاً ثم أعد المحاولة', { retryAfterSec: wait });
    }
  });
  app.addHook('onSend', async (req, reply, body) => {
    const h = (k: string, v: string) => { if (!reply.hasHeader(k)) reply.header(k, v); };
    h('x-content-type-options', 'nosniff'); h('x-frame-options', 'SAMEORIGIN'); h('referrer-policy', 'strict-origin-when-cross-origin'); if (req.protocol === 'https' || /^(localhost|127\.0\.0\.1)(:|$)/.test(req.host)) h('cross-origin-opener-policy', 'same-origin-allow-popups'); /* browsers refuse it on a plain Wi-Fi address */ h('permissions-policy', 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=(), serial=(), bluetooth=()'); h('x-permitted-cross-domain-policies', 'none');
    if (!config.corsOrigins.length) h('cross-origin-resource-policy', 'same-origin'); if (req.protocol === 'https') h('strict-transport-security', 'max-age=31536000; includeSubDomains');
    if (req.url.startsWith('/api/')) h('cache-control', 'no-store');
    if (!reply.hasHeader('content-security-policy')) reply.header('content-security-policy', req.url.startsWith('/api/') ? CLOSED : req.url.startsWith('/uploads/') ? `${CLOSED}; sandbox` : csp(typeof body === 'string' && String(reply.getHeader('content-type')).startsWith('text/html') ? body : '', req.host)); // the service worker obeys the policy it arrives with
    return body;
  });
}
