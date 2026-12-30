/** Cash that drivers collect at the door. Every completed cash order brought by a driver stays on that driver's account until whoever should receive the money
 *  (the store, or the platform, as set by the manager) confirms it. Counted order by order, so nobody has to add anything up. */
import { audit, type Actor } from '../audit.ts';
import { all, changes, get, run, tx } from '../db.ts';
import { emit } from '../realtime.ts';
import { trips, conflict, localParts, now } from '../util.ts';
import { config } from '../config.ts';
import { addNotice } from './notices.ts';
import { pushUser } from './push.ts';
import { CASH } from './report.ts';
import { getSettings } from './settings.ts';

const OPEN = `FROM orders o JOIN deliveries d ON d.order_id = o.id JOIN partners p ON p.id = o.partner_id JOIN users u ON u.id = d.driver_id WHERE o.status = 'completed' AND o.cash_in_at IS NULL AND o.${CASH}`;
export interface CashGroup { driverId: string; driverName: string; to: 'store' | 'platform'; partnerId: string | null; name: string; amount: number; orders: { id: string; number: string; total: number; at: number }[] }
function groups(where: string, ...p: any[]): CashGroup[] {
  const out = new Map<string, CashGroup>();
  for (const r of all<any>(`SELECT o.id, o.number, o.total, o.delivered_at, o.cash_to, o.partner_id, p.name AS store, d.driver_id, u.name AS driver ${OPEN} AND ${where} ORDER BY o.delivered_at LIMIT 5000`, ...p)) {
    const own = r.cash_to === 'platform'; const k = `${r.driver_id}|${own ? '' : r.partner_id}`; let g = out.get(k);
    if (!g) out.set(k, g = { driverId: r.driver_id, driverName: r.driver, to: own ? 'platform' : 'store', partnerId: own ? null : r.partner_id, name: own ? 'الإدارة' : r.store, amount: 0, orders: [] });
    g.amount += r.total; g.orders.push({ id: r.id, number: r.number, total: r.total, at: r.delivered_at });
  }
  return [...out.values()];
}
export const driverCash = (driverId: string) => groups('d.driver_id = ?', driverId);
export const storeCash = (partnerId: string) => groups("o.partner_id = ? AND o.cash_to = ''", partnerId);
export const cashByDriver = () => new Map(all<any>(`SELECT d.driver_id AS id, SUM(o.total) AS s ${OPEN} GROUP BY d.driver_id`).map((r) => [r.id as string, r.s as number]));
export const holdsCash = (driverId: string) => !!get(`SELECT 1 ${OPEN} AND d.driver_id = ?`, driverId);

/** The money of these orders was received. Only orders still open on this driver count, so a second press or a delivery that came in meanwhile changes nothing. A store may confirm its own money only. */
export function receiveCash(actor: Actor, driverId: string, orderIds: string[], partnerId?: string) {
  return tx(() => {
    let amount = 0, count = 0; const stores = new Set<string>();
    for (const id of new Set(orderIds)) { const o = get<any>(`SELECT o.id, o.total, o.partner_id ${OPEN} AND d.driver_id = ? AND o.id = ?${partnerId ? " AND o.partner_id = ? AND o.cash_to = ''" : ''}`, driverId, id, ...(partnerId ? [partnerId] : [])); if (o && changes(run('UPDATE orders SET cash_in_at = ? WHERE id = ? AND cash_in_at IS NULL', now(), id))) { amount += o.total; count++; stores.add(o.partner_id); } }
    if (!count) throw conflict('NOTHING_OPEN', 'سُجّل استلام هذا المبلغ من قبل');
    const by = partnerId ? get<any>('SELECT name FROM partners WHERE id = ?', partnerId)!.name : 'الإدارة'; const title = 'سُجّل تسليم النقود'; const body = `${by} استلم منك ${amount.toLocaleString('en-US')} ${getSettings().currencySymbol} عن ${count} ${count > 2 && count < 11 ? 'طلبات' : 'طلب'}`;
    addNotice({ userId: driverId, title, body, url: '/' }); pushUser(driverId, { title, body, tag: 'cash', url: '/' }); audit(actor, { action: 'driver.cash_in', entity: 'driver', entityId: driverId, partnerId: partnerId ?? null, after: { amount, orders: count } }); for (const s of stores) emit({ type: 'driver.cash', driverId, partnerId: s, actorId: actor.id, payload: { amount, orders: count } }); return { amount, orders: count };
  });
}

// ======================= the goal of the day =======================
const today = () => localParts(now(), config.timezone); const dayStart = () => now() - today().minutes * 60_000 - (now() % 60_000);
export function driverDay(driverId: string) {
  const { driverGoal: goal, driverBonus: bonus } = getSettings().rewards; const done = get<any>("SELECT COUNT(*) AS c FROM deliveries WHERE driver_id = ? AND status = 'delivered' AND delivered_at >= ?", driverId, dayStart())!.c as number;
  return { done, goal: goal && bonus ? goal : 0, bonus, due: get<any>('SELECT COALESCE(SUM(amount), 0) AS s FROM driver_bonus WHERE driver_id = ? AND paid_at IS NULL', driverId)!.s as number };
}
/** After every change of a delivery: the bonus of today follows the real count, up or down, until it has been paid. */
export function syncGoal(driverId: string | null) {
  const { driverGoal: goal, driverBonus: bonus } = getSettings().rewards; if (!driverId || !goal || !bonus) return; const d = driverDay(driverId); const day = today().date;
  if (d.done < goal) { run('DELETE FROM driver_bonus WHERE driver_id = ? AND day = ? AND paid_at IS NULL', driverId, day); return; }
  if (changes(run('INSERT OR IGNORE INTO driver_bonus (driver_id, day, amount, at) VALUES (?,?,?,?)', driverId, day, bonus, now()))) { const m = { title: 'أنجزت هدف اليوم', body: `${trips(goal)}، ومكافأتك ${bonus.toLocaleString('en-US')} ${getSettings().currencySymbol}` }; addNotice({ userId: driverId, ...m, url: '/' }); pushUser(driverId, { ...m, tag: 'goal', url: '/' }); }
}
export const openBonuses = (driverId: string) => all<any>('SELECT id, day, amount FROM driver_bonus WHERE driver_id = ? AND paid_at IS NULL ORDER BY day', driverId);
export function payBonuses(actor: Actor, driverId: string, ids: number[]) {
  return tx(() => { let amount = 0; for (const id of new Set(ids)) { const b = get<any>('SELECT amount FROM driver_bonus WHERE id = ? AND driver_id = ? AND paid_at IS NULL', id, driverId); if (b) { run('UPDATE driver_bonus SET paid_at = ? WHERE id = ?', now(), id); amount += b.amount; } } if (!amount) throw conflict('NOTHING_OPEN', 'سُجّل دفع هذه المكافأة من قبل'); addNotice({ userId: driverId, title: 'دُفعت مكافأتك', body: `${amount.toLocaleString('en-US')} ${getSettings().currencySymbol}`, url: '/' }); audit(actor, { action: 'driver.bonus_paid', entity: 'driver', entityId: driverId, after: { amount } }); emit({ type: 'driver.cash', driverId, actorId: actor.id, payload: { bonus: amount } }); return { amount }; });
}
