import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { afterCommit, all, get, run } from './db.ts';
import { json, now } from './util.ts';
import { spend } from './shield.ts';
import { authenticateToken, kick, type AuthUser } from './auth.ts';
import { atDesk } from './desk.ts';

export interface EventInput { type: string; partnerId?: string | null; orderId?: string | null; userId?: string | null; driverId?: string | null; actorId?: string | null; payload?: Record<string, unknown> }
export interface EventRow { id: number; type: string; partnerId: string | null; orderId: string | null; userId: string | null; driverId: string | null; actorId: string | null; payload: any; at: number }

interface Client { ws: WebSocket; user: AuthUser; alive: boolean }
const clients = new Set<Client>();
let wss: WebSocketServer | null = null;

/** Which permissions let a sub-admin follow each family of events. */
const neededPerms = (t: string, partnerId: string | null): string[] => t.startsWith('order.') || t.startsWith('delivery.') || t === 'admin.order_pending' ? ['orders', 'stats'] : t.startsWith('driver.') || t.startsWith('presence.') ? ['drivers', 'stores'] : t.startsWith('support.') ? [partnerId ? 'stores' : 'customers'] : t.startsWith('complaint.') ? ['customers'] : t.startsWith('admin.') ? ['add_admins'] : [];
kick.user = (id) => { for (const c of clients) if (c.user.id === id) { try { c.ws.close(4403); } catch { /* */ } } };

/** Who may see an event: admins (with a relevant permission), the owning partner, the customer, the driver. */
export function canSee(u: AuthUser, e: { type: string; partnerId: string | null; userId: string | null; driverId: string | null; payload?: any }): boolean {
  if (e.type === 'public.notice') { const { to, partnerId } = e.payload ?? {}; return u.role === 'admin' ? u.isSuper || u.permissions.audit || u.permissions.offers : to === 'all' || (to === u.role && (!partnerId || partnerId === u.partnerId)); }
  if (e.type === 'rewards.points') return u.role === 'customer' && e.userId === u.id; // the managers read the points themselves
  if (e.type.startsWith('public.')) return true; // catalogue / layout changes: everybody refreshes
  switch (u.role) {
    case 'admin': return u.isSuper || u.permissions.audit || neededPerms(e.type, e.partnerId).some((k) => u.permissions[k]);
    case 'owner': return !!u.partnerId && e.partnerId === u.partnerId && !e.type.startsWith('admin.');
    case 'customer': return e.userId === u.id;
    case 'driver': return e.driverId === u.id || ((e.type === 'delivery.offer' || e.type === 'delivery.offer_taken') && !!get("SELECT 1 FROM drivers WHERE user_id = ? AND approval = 'approved' AND online = 1", u.id));
    default: return false;
  }
}

/** Goes up with every catalogue change, so cached lists are rebuilt at once. */
export const version = { catalog: 0 };
export function emit(e: EventInput): EventRow {
  const at = now(); if (e.type === 'public.catalog') version.catalog++;
  const r = run('INSERT INTO events (type, partner_id, order_id, user_id, driver_id, actor_id, payload, at) VALUES (?,?,?,?,?,?,?,?)', e.type, e.partnerId ?? null, e.orderId ?? null, e.userId ?? null, e.driverId ?? null, e.actorId ?? null, JSON.stringify(e.payload ?? {}), at);
  const row: EventRow = { id: Number(r.lastInsertRowid), type: e.type, partnerId: e.partnerId ?? null, orderId: e.orderId ?? null, userId: e.userId ?? null, driverId: e.driverId ?? null, actorId: e.actorId ?? null, payload: e.payload ?? {}, at };
  if (clients.size) afterCommit(() => {
    const msg = JSON.stringify({ kind: 'event', event: row });
    for (const c of clients) if (c.ws.readyState === 1 && canSee(c.user, row)) { try { c.ws.send(msg); } catch { /* */ } }
  });
  return row;
}

/** Missed events for a reconnecting client. */
export function eventsSince(u: AuthUser, since: number, limit = 500): EventRow[] {
  const rows = all<any>('SELECT * FROM events WHERE id > ? ORDER BY id LIMIT ?', since, 5000).map(toRow).filter((e) => !(u.role === 'driver' && e.type.startsWith('delivery.offer')) && canSee(u, e)); // old offers are never replayed: the driver app asks for the open ones
  return rows.slice(0, limit);
}
const toRow = (r: any): EventRow => ({ id: r.id, type: r.type, partnerId: r.partner_id, orderId: r.order_id, userId: r.user_id, driverId: r.driver_id, actorId: r.actor_id, payload: json(r.payload, {}), at: r.at });
export const lastEventId = () => get<{ m: number | null }>('SELECT MAX(id) AS m FROM events')?.m ?? 0;

export const onlineCounts = () => {
  const by: Record<string, Set<string>> = { admin: new Set(), customer: new Set(), owner: new Set(), driver: new Set() };
  for (const c of clients) by[c.user.role]?.add(c.user.id);
  return { admin: by.admin.size, customer: by.customer.size, owner: by.owner.size, driver: by.driver.size, sockets: clients.size, total: new Set([...clients].map((c) => c.user.id)).size };
};
export const isConnected = (userId: string) => [...clients].some((c) => c.user.id === userId && c.ws.readyState === 1);

export function attachRealtime(server: Server, hooks: { onConnect?: (u: AuthUser) => void; onDisconnect?: (u: AuthUser) => void } = {}) {
  wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  wss.on('connection', (ws, req) => {
    const token = new URL(req.url || '', 'http://x').searchParams.get('token') || '';
    const known = authenticateToken(token); const user = known?.role === 'admin' && !atDesk(req) ? null : known;
    if (!user) { if (spend(`ws:${req.socket.remoteAddress}`, 600, 60_000).wait) { ws.terminate(); return; } ws.send(JSON.stringify({ kind: 'error', code: 'UNAUTHORIZED' })); ws.close(4401); return; }
    const c: Client = { ws, user, alive: true };
    clients.add(c); const mine = [...clients].filter((x) => x.user.id === user.id); if (mine.length > 12) { clients.delete(mine[0]); mine[0].ws.close(4409); } // forgotten tabs, or something opening connections without end
    hooks.onConnect?.(user);
    ws.send(JSON.stringify({ kind: 'hello', lastEventId: lastEventId(), role: user.role }));
    ws.on('pong', () => { c.alive = true; });
    ws.on('message', () => { c.alive = true; try { ws.send('{"kind":"pong"}'); } catch { /* */ } });
    ws.on('close', () => { clients.delete(c); hooks.onDisconnect?.(user); });
    ws.on('error', () => { /* handled by close */ });
  });
  const t = setInterval(() => { for (const c of clients) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; try { c.ws.ping(); } catch { /* */ } } }, 25_000);
  t.unref();
  return wss;
}
export function closeRealtime() { for (const c of clients) { try { c.ws.terminate(); } catch { /* */ } } clients.clear(); wss?.close(); wss = null; }
