/** Web Push: reaches a phone while the app is closed. The text is encrypted for that one device; the push service (Google, Mozilla, Apple, Microsoft) only carries it. */
import { createHash } from 'node:crypto';
import * as webpush from 'web-push';
import { config } from '../config.ts';
import { afterCommit, all, get, run } from '../db.ts';
import { bad, now } from '../util.ts';
import { getSettings } from './settings.ts';

export interface PushMessage { title: string; body?: string; /** Same tag: the newer alert replaces the older one. */ tag: string; /** Page to open inside the app. */ url?: string; /** Rings through battery saving and stays until touched. */ urgent?: boolean; /** Useless after this many seconds. */ ttl?: number }
interface Sub { endpoint: string; p256dh: string; auth: string }
export type SendResult = 'sent' | 'gone' | 'failed';

/** Only real push services: the address comes from the browser, and the server must never be sent to fetch anything else. */
const SERVICES = [/^fcm\.googleapis\.com$/, /^(.+\.)?push\.services\.mozilla\.com$/, /^(.+\.)?push\.apple\.com$/, /^(.+\.)?notify\.windows\.com$/];
export function allowedEndpoint(raw: string) {
  let u: URL; try { u = new URL(raw); } catch { return false; } if (config.pushTestOrigin && u.origin === config.pushTestOrigin) return true;
  return u.protocol === 'https:' && !u.port && !u.username && SERVICES.some((r) => r.test(u.hostname));
}

/** The server's own key pair, made once and kept in the database so subscriptions survive restarts and restores. */
export function pushKeys(): { publicKey: string; privateKey: string } {
  const read = () => get<{ value: string }>("SELECT value FROM secrets WHERE key = 'vapid'"); let r = read();
  if (!r) { run("INSERT OR IGNORE INTO secrets (key, value) VALUES ('vapid', ?)", JSON.stringify(webpush.generateVAPIDKeys())); r = read(); }
  return JSON.parse(r!.value);
}

const bytes = (s: string) => Buffer.from(s, 'base64url').length; const MAX_DEVICES = 10;
/** A device belongs to the login that switched it on: signing out, suspension or a revoked session silences it at once. */
export function subscribe(userId: string, sessionId: string, s: Sub) {
  if (!allowedEndpoint(s.endpoint)) throw bad('BAD_ENDPOINT', 'خدمة التنبيهات في هذا المتصفح غير مدعومة'); if (bytes(s.p256dh) !== 65 || bytes(s.auth) !== 16) throw bad('BAD_KEYS', 'تعذّر تفعيل التنبيهات');
  run('INSERT INTO push_subs (endpoint, session_id, user_id, p256dh, auth, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET session_id = excluded.session_id, user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at, fails = 0', s.endpoint, sessionId, userId, s.p256dh, s.auth, now());
  run('DELETE FROM push_subs WHERE user_id = ? AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?)', userId, userId, MAX_DEVICES);
}
export const unsubscribe = (userId: string, endpoint: string) => { run('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?', endpoint, userId); };
export const purgePush = () => { run('DELETE FROM push_subs WHERE NOT EXISTS (SELECT 1 FROM sessions s WHERE s.id = push_subs.session_id AND s.revoked_at IS NULL AND s.expires_at > ?)', now()); };

const LIVE = "FROM push_subs ps JOIN sessions s ON s.id = ps.session_id AND s.revoked_at IS NULL AND s.expires_at > ? JOIN users u ON u.id = ps.user_id AND u.status = 'active'";
const pick = (where: string, ...p: any[]) => all<Sub>(`SELECT ps.endpoint, ps.p256dh, ps.auth ${LIVE} ${where}`, now(), ...p);
export const devicesOf = { session: (id: string) => pick('WHERE ps.session_id = ?', id) };

// ---------- sending ----------
let closed = false; let running = 0; const queue: { s: Sub; body: string; m: PushMessage; until: number; tries: number }[] = []; const PARALLEL = 20; const RETRY = [5_000, 30_000];
export const openPush = () => { closed = false; }; export const closePush = () => { closed = true; queue.length = 0; };

export async function send(s: Sub, body: string, m: PushMessage): Promise<SendResult> {
  if (!allowedEndpoint(s.endpoint)) return 'gone'; const k = pushKeys(); const topic = createHash('sha256').update(m.tag).digest('base64url').slice(0, 32);
  try {
    const d = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: m.ttl ?? 3600, urgency: m.urgent ? 'high' : 'normal', topic, vapidDetails: { subject: config.pushContact, ...k } });
    const { 'Content-Length': _, ...headers } = d.headers as Record<string, any>;
    const r = await fetch(d.endpoint, { method: 'POST', headers: Object.fromEntries(Object.entries(headers).map(([a, b]) => [a, String(b)])), body: new Uint8Array(d.body as Buffer), redirect: 'manual', signal: AbortSignal.timeout(10_000) }); await r.body?.cancel().catch(() => {});
    if (r.status >= 200 && r.status < 300) return 'sent'; if (r.status === 404 || r.status === 410) return 'gone'; // the browser dropped it
    return 'failed';
  } catch { return 'failed'; }
}
function pump() {
  while (!closed && running < PARALLEL && queue.length) {
    const j = queue.shift()!; running++;
    void send(j.s, j.body, j.m).then((r) => {
      if (closed) return; if (r === 'gone') run('DELETE FROM push_subs WHERE endpoint = ?', j.s.endpoint); else if (r === 'sent') run('UPDATE push_subs SET fails = 0, ok_at = ? WHERE endpoint = ?', now(), j.s.endpoint);
      else { const w = RETRY[j.tries]; if (w && now() + w < j.until) setTimeout(() => { if (!closed) { queue.push({ ...j, tries: j.tries + 1 }); pump(); } }, w).unref(); else { run('UPDATE push_subs SET fails = fails + 1 WHERE endpoint = ?', j.s.endpoint); run('DELETE FROM push_subs WHERE endpoint = ? AND fails >= 20', j.s.endpoint); } }
    }).catch((e) => console.error('push', e)).finally(() => { running--; pump(); });
  }
}
/** Never delays or breaks the order itself: sent after the commit, in the background. */
function deliver(find: () => Sub[], m: PushMessage) {
  afterCommit(() => { try { const subs = find(); if (!subs.length) return; const body = payload(m); const until = now() + (m.ttl ?? 3600) * 1000; for (const s of subs) queue.push({ s, body, m, until, tries: 0 }); pump(); } catch (e) { console.error('push', e); } });
}
export const payload = (m: PushMessage) => JSON.stringify({ title: m.title.slice(0, 120), body: (m.body ?? '').slice(0, 300), tag: m.tag, url: m.url ?? '/', urgent: !!m.urgent });

export const pushUser = (id: string, m: PushMessage) => deliver(() => pick('WHERE ps.user_id = ?', id), m);
export const pushStore = (partnerId: string, m: PushMessage) => deliver(() => pick("WHERE u.role = 'owner' AND u.partner_id = ?", partnerId), m);
/** Drivers who could take the order now: approved, on duty and without a delivery in hand. */
export const pushFreeDrivers = (m: PushMessage) => deliver(() => pick("JOIN drivers d ON d.user_id = u.id AND d.approval = 'approved' AND d.online = 1 AND d.busy = 0 WHERE u.role = 'driver'"), m);
export const pushAdmins = (perm: string, m: PushMessage) => deliver(() => pick("WHERE u.role = 'admin' AND (u.is_super = 1 OR json_extract(u.permissions, '$.' || ?) = 1)", perm), m);
export const pushRole = (role: 'all' | 'customer' | 'owner' | 'driver', m: PushMessage) => deliver(() => (role === 'all' ? pick('WHERE 1 = 1') : pick('WHERE u.role = ?', role)), m);

const min = 60_000;
/** Called once a minute: a store that has not answered is reminded for five minutes, and drivers once if nobody took the order. */
export function remindWaiting() {
  const t = now();
  for (const o of all<any>("SELECT id, number, partner_id FROM orders WHERE status = 'new' AND updated_at BETWEEN ? AND ?", t - 5.5 * min, t - 0.75 * min)) pushStore(o.partner_id, { title: `${o.number} بانتظار ردّك`, body: 'الزبون ينتظر قبول الطلب', tag: `order-${o.id}`, url: '/orders', urgent: true, ttl: 120 });
  for (const o of all<any>("SELECT o.id, o.number, p.name FROM deliveries d JOIN orders o ON o.id = d.order_id JOIN partners p ON p.id = o.partner_id WHERE d.status = 'searching' AND o.status = 'ready' AND d.offered_at > ? AND d.offered_at <= ?", t - 3 * min, t - 2 * min)) if (getSettings().dispatchMode === 'broadcast') pushFreeDrivers({ title: 'طلب ما زال بانتظار سائق', body: `${o.number} من ${o.name}`, tag: `offer-${o.id}`, url: '/', urgent: true, ttl: 300 });
}
