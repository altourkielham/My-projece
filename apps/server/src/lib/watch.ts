/** Once a minute: orders nobody is dealing with, and drivers who left without ending their shift. */
import { audit } from '../audit.ts';
import { all, changes, run, tx } from '../db.ts';
import { emit, isConnected } from '../realtime.ts';
import { now } from '../util.ts';
import { alertAdmins } from './notices.ts';

const min = 60_000; export const LATE_AFTER = 5 * min; export const AWAY_AFTER = 12 * 60 * min;
const once = (key: string) => changes(run('INSERT OR IGNORE INTO request_keys (key, at) VALUES (?,?)', key, now())) > 0;

export function watchOrders() {
  const t = now(); const tell = (o: any, key: string, title: string, why: string) => tx(() => { if (!once(key)) return; alertAdmins('orders', { title, body: `${o.number} — ${o.name}`, url: `/orders/${o.id}`, tag: `late-${o.id}`, urgent: true }); emit({ type: 'order.late', partnerId: o.partner_id, orderId: o.id, payload: { number: o.number, name: why } }); });
  for (const o of all<any>("SELECT o.id, o.number, o.partner_id, o.updated_at, p.name FROM orders o JOIN partners p ON p.id = o.partner_id WHERE o.status = 'new' AND o.updated_at BETWEEN ? AND ?", t - 24 * 60 * min, t - LATE_AFTER)) tell(o, `late-store:${o.id}:${o.updated_at}`, 'المتجر لم يردّ على الطلب', 'المتجر لم يردّ');
  for (const o of all<any>("SELECT o.id, o.number, o.partner_id, d.offered_at, p.name FROM deliveries d JOIN orders o ON o.id = d.order_id JOIN partners p ON p.id = o.partner_id WHERE d.status = 'searching' AND o.status = 'ready' AND d.offered_at BETWEEN ? AND ?", t - 24 * 60 * min, t - LATE_AFTER)) tell(o, `late-driver:${o.id}:${o.offered_at}`, 'طلب جاهز بلا سائق', 'لم يأخذه سائق');
}
/** A driver who closed the app without ending the shift would stay "available" for ever and spoil the numbers. */
export function endForgottenShifts() {
  for (const d of all<any>('SELECT d.user_id, u.name FROM drivers d JOIN users u ON u.id = d.user_id WHERE d.online = 1 AND d.busy = 0 AND COALESCE(u.last_seen_at, 0) < ? AND COALESCE(d.last_location_at, 0) < ?', now() - AWAY_AFTER, now() - AWAY_AFTER)) {
    if (isConnected(d.user_id)) continue;
    run('UPDATE drivers SET online = 0, lat = NULL, lng = NULL WHERE user_id = ?', d.user_id); audit({ id: null, name: 'النظام', role: 'system' }, { action: 'driver.offline', entity: 'driver', entityId: d.user_id, detail: 'لا إشارة من التطبيق منذ 12 ساعة' }); emit({ type: 'driver.offline', driverId: d.user_id, actorId: d.user_id, payload: { name: d.name } });
  }
}
