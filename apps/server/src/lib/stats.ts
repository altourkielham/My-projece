import { statSync } from 'node:fs';
import { all, get } from '../db.ts';
import { config } from '../config.ts';
import { localParts, now } from '../util.ts';
import { onlineCounts } from '../realtime.ts';
import { openState } from './hours.ts';

const DAY = 86_400_000;
/** Start of the current local day in the platform time zone. */
export const startOfDay = (ts = now()) => ts - localParts(ts, config.timezone).minutes * 60_000 - (ts % 60_000);

/** All figures are computed from the database on request; nothing here is hard-coded. */
export function orderStats(from: number, to: number, partnerId?: string) {
  const w = `created_at >= ? AND created_at < ?${partnerId ? ' AND partner_id = ?' : ''}`; const p: any[] = partnerId ? [from, to, partnerId] : [from, to];
  const s = get<any>(`SELECT COUNT(*) AS total,
      SUM(status = 'completed') AS completed, SUM(status = 'cancelled') AS cancelled, SUM(status = 'rejected') AS rejected,
      SUM(status NOT IN ('completed','cancelled','rejected')) AS active,
      COALESCE(SUM(CASE WHEN status = 'completed' THEN total END), 0) AS revenue,
      COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','rejected') THEN total END), 0) AS orderValue,
      COALESCE(SUM(CASE WHEN status = 'completed' THEN commission_amount END), 0) AS commission,
      AVG(CASE WHEN ready_at IS NOT NULL AND accepted_at IS NOT NULL THEN ready_at - accepted_at END) AS prepMs,
      AVG(CASE WHEN delivered_at IS NOT NULL AND picked_at IS NOT NULL THEN delivered_at - picked_at END) AS deliveryMs
    FROM orders WHERE ${w}`, ...p)!;
  const closed = (s.completed ?? 0) + (s.cancelled ?? 0) + (s.rejected ?? 0);
  return {
    total: s.total, completed: s.completed ?? 0, cancelled: s.cancelled ?? 0, rejected: s.rejected ?? 0, active: s.active ?? 0, revenue: s.revenue, orderValue: s.orderValue, commission: s.commission,
    avgPrepMinutes: s.prepMs == null ? null : Math.round(s.prepMs / 6000) / 10, avgDeliveryMinutes: s.deliveryMs == null ? null : Math.round(s.deliveryMs / 6000) / 10,
    successRate: closed ? Math.round(((s.completed ?? 0) / closed) * 1000) / 10 : null, cancelRate: closed ? Math.round((((s.cancelled ?? 0) + (s.rejected ?? 0)) / closed) * 1000) / 10 : null,
  };
}
export function breakdowns(from: number, to: number, partnerId?: string) {
  const w = `o.created_at >= ? AND o.created_at < ?${partnerId ? ' AND o.partner_id = ?' : ''}`; const p: any[] = partnerId ? [from, to, partnerId] : [from, to];
  const topPartners = partnerId ? [] : all<any>(`SELECT o.partner_id AS id, pa.name, COUNT(*) AS orders, SUM(o.total) AS value FROM orders o JOIN partners pa ON pa.id = o.partner_id WHERE ${w} AND o.status NOT IN ('cancelled','rejected') GROUP BY o.partner_id ORDER BY orders DESC LIMIT 10`, ...p);
  const topProducts = all<any>(`SELECT json_extract(j.value,'$.productId') AS id, json_extract(j.value,'$.name') AS name, SUM(json_extract(j.value,'$.qty')) AS qty, SUM(json_extract(j.value,'$.qty') * json_extract(j.value,'$.unitPrice')) AS value FROM orders o, json_each(o.items) j WHERE ${w} AND o.status NOT IN ('cancelled','rejected') GROUP BY 1 ORDER BY qty DESC LIMIT 10`, ...p);
  const offset = localOffset();
  const byHour = all<any>(`SELECT CAST(((o.created_at + ${offset}) / 3600000) % 24 AS INTEGER) AS hour, COUNT(*) AS orders FROM orders o WHERE ${w} GROUP BY hour ORDER BY hour`, ...p);
  const byDay = all<any>(`SELECT date((o.created_at + ${offset}) / 1000, 'unixepoch') AS day, COUNT(*) AS orders, SUM(o.status = 'completed') AS completed, SUM(o.status IN ('cancelled','rejected')) AS cancelled, COALESCE(SUM(CASE WHEN o.status = 'completed' THEN o.total END),0) AS revenue FROM orders o WHERE ${w} GROUP BY day ORDER BY day`, ...p);
  return { topPartners, topProducts, byHour, byDay };
}
function localOffset() { const t = now(); const p = localParts(t, config.timezone); const utc = new Date(t); let diff = p.minutes - (utc.getUTCHours() * 60 + utc.getUTCMinutes()); if (diff < -720) diff += 1440; if (diff > 720) diff -= 1440; return diff * 60_000; }

export function dashboard(from: number, to: number) {
  const day = startOfDay();
  const partners = all<any>('SELECT status, is_open, accepting_orders, hours, holidays FROM partners');
  const open = partners.filter((p) => openState(p, now()).open).length;
  const users = Object.fromEntries(all<any>('SELECT role, COUNT(*) AS c FROM users WHERE is_guest = 0 GROUP BY role').map((r) => [r.role, r.c]));
  const drivers = get<any>("SELECT SUM(online = 1 AND busy = 0) AS available, SUM(online = 1 AND busy = 1) AS busy, SUM(online = 0) AS offline, COUNT(*) AS total FROM drivers WHERE approval = 'approved'")!;
  return {
    users: { ...users, guests: get<any>('SELECT COUNT(*) AS c FROM users WHERE is_guest = 1')!.c, total: Object.values(users).reduce((a: number, b) => a + Number(b), 0) }, online: onlineCounts(),
    partners: { total: partners.length, open, closed: partners.length - open, suspended: partners.filter((p) => p.status === 'suspended').length },
    drivers: { available: drivers.available ?? 0, busy: drivers.busy ?? 0, offline: drivers.offline ?? 0, total: drivers.total ?? 0 },
    today: orderStats(day, now() + 1), week: orderStats(day - 6 * DAY, now() + 1), month: orderStats(day - 29 * DAY, now() + 1), range: orderStats(from, to), ...breakdowns(from, to), generatedAt: now(),
  };
}

let lag = 0; let last = performance.now(); let cpu = process.cpuUsage(); let cpuAt = performance.now(); let cpuPct = 0;
setInterval(() => { const t = performance.now(); lag = Math.max(0, t - last - 500); last = t; const u = process.cpuUsage(cpu); cpuPct = Math.round((u.user + u.system) / 10 / (t - cpuAt) * 10) / 10; cpu = process.cpuUsage(); cpuAt = t; }, 500).unref();
export function systemHealth() {
  const t = performance.now(); let dbOk = true; try { get('SELECT 1'); } catch { dbOk = false; } const dbMs = performance.now() - t; const m = process.memoryUsage();
  const size = (f: string) => { try { return statSync(f).size; } catch { return 0; } };
  return { uptimeSec: Math.round(process.uptime()), cpuPercent: cpuPct, rssMb: Math.round(m.rss / 1048576), heapMb: Math.round(m.heapUsed / 1048576), eventLoopLagMs: Math.round(lag * 10) / 10, db: { ok: dbOk, pingMs: Math.round(dbMs * 1000) / 1000, sizeMb: Math.round(size(config.dbPath) / 104857.6) / 10, walMb: Math.round(size(config.dbPath + '-wal') / 104857.6) / 10 }, node: process.version };
}
export function statement(partnerId: string) {
  // cash orders: the partner collected the money and owes the commission; other methods: the platform collected and owes the net
  const r = get<any>(`SELECT COUNT(*) AS count, COALESCE(SUM(subtotal - discount),0) AS gross, COALESCE(SUM(commission_amount),0) AS commission, COALESCE(SUM(delivery_fee),0) AS delivery, COALESCE(SUM(partner_net),0) AS net,
    COALESCE(SUM(CASE WHEN payment_method_id = 'pm_cash' THEN commission_amount END),0) AS owedByPartner, COALESCE(SUM(CASE WHEN payment_method_id != 'pm_cash' THEN partner_net END),0) AS owedToPartner,
    COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total END),0) AS collected, COALESCE(SUM(CASE WHEN payment_status != 'paid' THEN total END),0) AS unpaid FROM orders WHERE partner_id = ? AND status = 'completed'`, partnerId)!;
  const settled = get<any>('SELECT COALESCE(SUM(amount),0) AS s FROM payouts WHERE partner_id = ?', partnerId)!.s; // + paid to partner, - received from partner
  return { ...r, settled, balance: r.owedToPartner - r.owedByPartner - settled };
}
