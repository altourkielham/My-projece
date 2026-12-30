/** Coupons: one set of rules for the price shown in the cart and for the order itself. */
import { all, get } from '../db.ts';
import { config } from '../config.ts';
import { bad, localParts, now } from '../util.ts';
import { getSettings } from './settings.ts';

/** The calendar day where the platform works, wherever the server stands: an offer ends at midnight there. */
export const today = () => localParts(now(), config.timezone).date;
const LIVE = "+status NOT IN ('cancelled','rejected')"; /** The same person is the same account or the same phone number: a new guest account does not make somebody new. */ const SAME = "(customer_id = ? OR (customer_phone = ? AND customer_phone != ''))";
const who = (userId: string) => [userId, get<any>('SELECT phone FROM users WHERE id = ?', userId)?.phone ?? ''];
const used = (code: string, userId?: string): number => get<any>(`SELECT COUNT(*) AS c FROM orders WHERE coupon_code = ? AND ${LIVE}${userId ? ` AND ${SAME}` : ''}`, code, ...(userId ? who(userId) : []))!.c;
const hasOrdered = (userId: string) => !!get(`SELECT 1 FROM orders WHERE ${SAME} AND ${LIVE} LIMIT 1`, ...who(userId));
/** Why this customer cannot use it, or ''. Without a customer (a visitor looking at prices) the personal limits are left for later. */
function refusal(c: any, partnerId: string, userId: string | null): string {
  if (!c || !c.active || (c.partner_id && c.partner_id !== partnerId)) return 'كوبون غير صالح'; if (c.ends_at && c.ends_at < today()) return 'انتهت مدة هذا الكوبون';
  if (c.max_uses && used(c.code) >= c.max_uses) return 'انتهى عدد مرات استعمال هذا الكوبون'; if (!userId) return '';
  if (c.new_only && hasOrdered(userId)) return 'هذا الكوبون لأول طلب فقط'; if (c.per_user && used(c.code, userId) >= c.per_user) return c.per_user === 1 ? 'سبق أن استعملت هذا الكوبون' : `يُستعمل هذا الكوبون ${c.per_user} مرات فقط`; return '';
}
export function applyCoupon(code: string, partnerId: string, subtotal: number, userId: string | null) {
  if (!code.trim()) return { discount: 0, platform: 0, code: '' }; const c = get<any>('SELECT * FROM coupons WHERE code = ?', code.trim()); const no = refusal(c, partnerId, userId); if (no) throw bad('COUPON_INVALID', no);
  if (subtotal < c.min_order) throw bad('COUPON_MIN', `هذا الكوبون للطلبات من ${c.min_order.toLocaleString('en-US')} ${getSettings().currencySymbol} وأكثر`);
  const discount = Math.min(subtotal, c.type === 'percent' ? Math.round(subtotal * c.value / 100) : c.value); return { discount, /** The platform pays for its own coupons, a store for its own. */ platform: c.partner_id ? 0 : discount, code: c.code as string };
}
/** Coupons the owner chose to show, that still work for this person. */
export const openCoupons = (partnerId: string | null, userId: string | null) => all<any>(`SELECT c.*, p.name AS partner_name FROM coupons c LEFT JOIN partners p ON p.id = c.partner_id WHERE c.active = 1 AND c.shown = 1 AND ${partnerId ? '(c.partner_id IS NULL OR c.partner_id = ?)' : "(c.partner_id IS NULL OR p.status = 'active')"} ORDER BY c.partner_id IS NULL, c.min_order LIMIT 40`, ...(partnerId ? [partnerId] : []))
  .filter((c) => !refusal(c, partnerId ?? c.partner_id, userId)).map((c) => ({ code: c.code, type: c.type, value: c.value, minOrder: c.min_order, endsAt: c.ends_at, newOnly: !!c.new_only, partnerId: c.partner_id, partnerName: c.partner_name }));
