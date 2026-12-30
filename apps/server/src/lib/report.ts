/** Money reports over a period: by day, by month or by store. Everything is computed from the orders themselves. */
import { all, get } from '../db.ts';
import { getSettings } from './settings.ts';
import { localOffset } from './stats.ts';
import { STATUS_AR, when, type Sheet } from './xlsx.ts';

/** Cash stays with the store (or the driver who pays it); every other method is collected by the platform. */
export const CASH = "payment_method_id IN (SELECT id FROM payment_methods WHERE kind = 'cash')";
const SUMS = `COUNT(*) AS orders, SUM(status = 'completed') AS completed, SUM(status IN ('cancelled','rejected')) AS cancelled,
  COALESCE(SUM(CASE WHEN status = 'completed' THEN subtotal END),0) AS subtotal, COALESCE(SUM(CASE WHEN status = 'completed' THEN discount END),0) AS discount, COALESCE(SUM(CASE WHEN status = 'completed' THEN points_value END),0) AS points, COALESCE(SUM(CASE WHEN status = 'completed' THEN discount_platform END),0) AS promo, COALESCE(SUM(CASE WHEN status = 'completed' THEN delivery_fee END),0) AS delivery,
  COALESCE(SUM(CASE WHEN status = 'completed' THEN total END),0) AS total, COALESCE(SUM(CASE WHEN status = 'completed' THEN commission_amount END),0) AS commission, COALESCE(SUM(CASE WHEN status = 'completed' THEN partner_net END),0) AS net,
  COALESCE(SUM(CASE WHEN status = 'completed' AND payment_status = 'paid' THEN total END),0) AS collected, COALESCE(SUM(CASE WHEN status = 'completed' AND payment_status != 'paid' THEN total END),0) AS unpaid`;
export interface Sums { orders: number; completed: number; cancelled: number; subtotal: number; discount: number; /** Paid with points: borne by the platform. */ points: number; /** The part of `discount` borne by the platform: its own coupons. */ promo: number; delivery: number; total: number; commission: number; net: number; collected: number; unpaid: number }
export type PeriodRow = Sums & { period: string };
const scope = (from: number, to: number, partnerId?: string) => ({ w: `created_at >= ? AND created_at < ?${partnerId ? ' AND partner_id = ?' : ''}`, p: partnerId ? [from, to, partnerId] : [from, to] });

export function periods(from: number, to: number, by: 'day' | 'month', partnerId?: string): PeriodRow[] {
  const { w, p } = scope(from, to, partnerId); return all<any>(`SELECT strftime('${by === 'day' ? '%Y-%m-%d' : '%Y-%m'}', (created_at + ${localOffset()}) / 1000, 'unixepoch') AS period, ${SUMS} FROM orders WHERE ${w} GROUP BY period ORDER BY period DESC`, ...p);
}
export function totals(from: number, to: number, partnerId?: string): Sums { const { w, p } = scope(from, to, partnerId); const r = get<any>(`SELECT ${SUMS} FROM orders WHERE ${w}`, ...p)!; return { ...r, completed: r.completed ?? 0, cancelled: r.cancelled ?? 0 }; }

/** Cash the store itself holds: it owes the commission, and is owed whatever the platform paid for the customer (points, platform coupons). Everything else is with the platform, which owes the store its share. */
const AT_STORE = `(${CASH} AND cash_to = '')`;
const LEDGER = `COUNT(*) AS count, COALESCE(SUM(subtotal - discount + discount_platform),0) AS gross, COALESCE(SUM(commission_amount),0) AS commission, COALESCE(SUM(delivery_fee),0) AS delivery, COALESCE(SUM(partner_net),0) AS net,
  COALESCE(SUM(points_value + discount_platform),0) AS borne, COALESCE(SUM(CASE WHEN ${AT_STORE} THEN commission_amount END),0) AS owedByPartner, COALESCE(SUM(CASE WHEN ${AT_STORE} THEN points_value + discount_platform ELSE partner_net END),0) AS owedToPartner,
  COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total END),0) AS collected, COALESCE(SUM(CASE WHEN payment_status != 'paid' THEN total END),0) AS unpaid`;
const ZERO = { count: 0, gross: 0, commission: 0, delivery: 0, net: 0, borne: 0, owedByPartner: 0, owedToPartner: 0, collected: 0, unpaid: 0 };
const balance = (r: any, settled: number) => ({ ...r, settled, balance: r.owedToPartner - r.owedByPartner - settled }); // settled: + paid to the store, - received from it
export function statement(partnerId: string) {
  return balance(get<any>(`SELECT ${LEDGER} FROM orders WHERE partner_id = ? AND status = 'completed'`, partnerId)!, get<any>('SELECT COALESCE(SUM(amount),0) AS s FROM payouts WHERE partner_id = ?', partnerId)!.s);
}
/** Every store at once: the running balance, and the figures of the chosen period. */
export function financeTable(from: number, to: number) {
  const led = new Map(all<any>(`SELECT partner_id, ${LEDGER} FROM orders WHERE status = 'completed' GROUP BY partner_id`).map(({ partner_id, ...r }) => [partner_id, r])); const paid = new Map(all<any>('SELECT partner_id, SUM(amount) AS s FROM payouts GROUP BY partner_id').map((r) => [r.partner_id, r.s]));
  const per = new Map(all<any>(`SELECT partner_id, ${SUMS} FROM orders WHERE created_at >= ? AND created_at < ? GROUP BY partner_id`, from, to).map(({ partner_id, ...r }) => [partner_id, r])); const none: Sums = { orders: 0, completed: 0, cancelled: 0, subtotal: 0, discount: 0, points: 0, promo: 0, delivery: 0, total: 0, commission: 0, net: 0, collected: 0, unpaid: 0 };
  return all<any>('SELECT id, name, kind, commission_rate FROM partners ORDER BY name').map((p) => ({ id: p.id, name: p.name, kind: p.kind, commissionRate: p.commission_rate ?? getSettings().defaultCommission, ...balance(led.get(p.id) ?? ZERO, paid.get(p.id) ?? 0), period: per.get(p.id) ?? none }));
}

const HEAD = ['الطلبات', 'المكتملة', 'الملغاة والمرفوضة', 'المبيعات', 'الخصومات', 'منها على المنصة', 'خصم النقاط (على المنصة)', 'التوصيل', 'الإجمالي', 'المحصّل', 'غير المسدد']; const MONEY = ['العمولة', 'صافي المتجر'];
const line = (r: Sums, money: boolean) => [r.orders, r.completed, r.cancelled, r.subtotal, r.discount, r.promo, r.points, r.delivery, r.total, r.collected, r.unpaid, ...(money ? [r.commission, r.net] : [])];
export const periodSheet = (name: string, rows: PeriodRow[], money: boolean): Sheet => ({ name, head: ['الفترة', ...HEAD, ...(money ? MONEY : [])], rows: rows.map((r) => [r.period, ...line(r, money)]) });
export const financeSheet = (rows: ReturnType<typeof financeTable>): Sheet => ({ name: 'المتاجر', head: ['المتجر', ...HEAD, ...MONEY, 'نسبة العمولة %', 'التسويات (كل المدة)', 'الرصيد الحالي'], rows: rows.map((r) => [r.name, ...line(r.period, true), r.commissionRate, r.settled, r.balance]) });
/** One line per order: the statement a store can check against its own books. */
export function ordersSheet(from: number, to: number, partnerId: string, money: boolean): Sheet {
  return { name: 'الطلبات', head: ['الرقم', 'التاريخ', 'الحالة', 'المبيعات', 'الخصم', 'منه على المنصة', 'خصم النقاط (على المنصة)', 'التوصيل', 'الإجمالي', 'طريقة الدفع', 'حالة الدفع', ...(money ? ['نسبة العمولة %', ...MONEY] : [])], rows: all<any>('SELECT o.*, m.name AS method FROM orders o LEFT JOIN payment_methods m ON m.id = o.payment_method_id WHERE o.created_at >= ? AND o.created_at < ? AND o.partner_id = ? AND o.status != \'pending_admin\' ORDER BY o.created_at DESC LIMIT 50000', from, to, partnerId).map((o) => [o.number, when(o.created_at), STATUS_AR[o.status] ?? o.status, o.subtotal, o.discount, o.discount_platform, o.points_value, o.delivery_fee, o.total, o.method ?? '', o.payment_status === 'paid' ? 'مدفوع' : 'غير مدفوع', ...(money ? [o.commission_rate, o.status === 'completed' ? o.commission_amount : 0, o.status === 'completed' ? o.partner_net : 0] : [])]) };
}
export const settlementsSheet = (partnerId: string): Sheet => ({ name: 'التسويات', head: ['التاريخ', 'المبلغ (سالب: دفعه المتجر)', 'ملاحظة'], rows: all<any>('SELECT at, amount, note FROM payouts WHERE partner_id = ? ORDER BY at DESC', partnerId).map((p) => [when(p.at), p.amount, p.note]) });
