/** Money sent before the order is prepared (Sham Cash and any other transfer): the customer sends it to the platform's account, gives the transaction number,
 *  a manager checks that it arrived, and only then does the store receive the order. Nothing here moves money: no bank or wallet is ever contacted. */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit, type Actor } from '../audit.ts';
import { checkLocked, recordFail, type AuthUser } from '../auth.ts';
import { config } from '../config.ts';
import { all, get, run, tx } from '../db.ts';
import { emit } from '../realtime.ts';
import { HttpError, bad, conflict, latinDigits, notFound, now } from '../util.ts';
import { addNotice, alertAdmins } from './notices.ts';
import { ACTIVE, customerPays, orderView, transition } from './orders.ts';
import { pushUser } from './push.ts';
import { getSettings } from './settings.ts';

const row = (id: string) => { const o = get<any>('SELECT * FROM orders WHERE id = ?', id); if (!o) throw notFound('ORDER_NOT_FOUND'); if (!customerPays(o)) throw bad('NOT_A_TRANSFER', 'هذا الطلب يُدفع نقداً عند الاستلام'); return o; };
const note = (id: string, by: Actor, text: string) => run('INSERT INTO order_events (order_id, status, by_id, by_name, note, at) VALUES (?,?,?,?,?,?)', id, 'payment', by.id, by.name, text, now());
const tell = (o: any, title: string, body: string) => { addNotice({ userId: o.customer_id, title, body, url: `/orders/${o.id}` }); pushUser(o.customer_id, { title, body, tag: `order-${o.id}`, url: `/orders/${o.id}` }); };
const changed = (o: any, by: Actor, change: string) => emit({ type: 'order.updated', partnerId: o.status === 'pending_admin' ? null : o.partner_id, orderId: o.id, userId: o.customer_id, actorId: by.id, payload: { number: o.number, change } });

/** "٠٩١٢-34 " and "091234" are the same number: digits in one script, no spaces or dashes. */
export const cleanRef = (v: string) => latinDigits(v).replace(/[\s\-_.#/\\]+/g, '').toUpperCase();
const TYPES: [string, string, (b: Buffer) => boolean][] = [['jpg', 'image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff], ['png', 'image/png', (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))], ['webp', 'image/webp', (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP']];
const NAME = /^[a-f0-9]{32}\.(jpg|png|webp)$/; const fileOf = (name: string) => join(config.receiptsDir, name); const drop = (name: string) => { if (NAME.test(name)) rmSync(fileOf(name), { force: true }); };

export function submitProof(customer: AuthUser, orderId: string, input: { ref: string; image?: string }) {
  const ref = cleanRef(input.ref); if (!/^[A-Z0-9]{4,40}$/.test(ref)) throw bad('BAD_REF', 'اكتب رقم العملية كما يظهر في إشعار التحويل');
  const lock = `ref:${customer.id}`; checkLocked(lock); let buf: Buffer | null = null, ext = '';
  if (input.image) { const m = /^data:image\/[\w+.-]+;base64,(.+)$/s.exec(input.image); buf = m ? Buffer.from(m[1], 'base64') : null; const t = buf && TYPES.find((x) => x[2](buf!)); if (!buf || !t) throw bad('BAD_FILE_TYPE', 'أرفق صورة الإيصال بصيغة JPG أو PNG'); if (buf.length > 3_000_000) throw new HttpError(413, 'TOO_LARGE', 'صورة الإيصال كبيرة جداً'); ext = t[0]; }
  const file = buf ? `${randomBytes(16).toString('hex')}.${ext}` : '';
  // one transfer pays one order, whoever sends the number again
  const used = get<any>('SELECT id, customer_id FROM orders WHERE payment_ref = ? AND id != ?', ref, orderId); if (used) { recordFail(lock); audit({ id: customer.id, name: customer.name, role: 'customer' }, { action: 'payment.ref_reused', entity: 'order', entityId: orderId, result: 'denied', detail: ref }); throw conflict('REF_USED', 'رقم العملية هذا مستخدم في طلب آخر. تأكد من الرقم'); }
  if (buf) writeFileSync(fileOf(file), buf);
  try {
    return tx(() => {
      const o = row(orderId); if (o.customer_id !== customer.id) throw notFound('ORDER_NOT_FOUND'); if (o.payment_status === 'paid') throw conflict('ALREADY_PAID', 'وصلنا المبلغ وتأكد الدفع'); if (!ACTIVE.includes(o.status)) throw conflict('ORDER_CLOSED', 'انتهى هذا الطلب. إن كنت قد حوّلت المبلغ فتواصل مع الدعم');
      if (o.payment_status === 'review' && o.payment_ref === ref && !buf) return orderView(orderId, { pay: true });
      if (buf && o.payment_proof) drop(o.payment_proof); const me: Actor = { id: customer.id, name: customer.name, role: 'customer' };
      run("UPDATE orders SET payment_status = 'review', payment_ref = ?, payment_proof = CASE WHEN ? = '' THEN payment_proof ELSE ? END, payment_note = '', payment_at = ? WHERE id = ?", ref, file, file, now(), orderId);
      note(orderId, me, 'أرسل الزبون رقم عملية التحويل'); audit(me, { action: 'payment.submitted', entity: 'order', entityId: orderId, partnerId: o.partner_id, after: { ref, receipt: !!buf, total: o.total } });
      alertAdmins('orders', { title: `تحويل بانتظار تأكيدك ${o.number}`, body: `${o.total.toLocaleString('en-US')} ${getSettings().currencySymbol} — ${o.customer_name}`, url: `/orders/${orderId}`, tag: `pay-${orderId}`, urgent: true, about: o.customer_id }); changed(o, me, 'payment'); return orderView(orderId, { pay: true });
    });
  } catch (e) { if (file) drop(file); throw e; }
}

/** The manager saw the money in the account: the order goes to the store at once. */
export function confirmPayment(actor: Actor, orderId: string, amount?: number) {
  return tx(() => {
    const o = row(orderId); if (o.payment_status === 'paid') return; if (['refund', 'refunded'].includes(o.payment_status) || !(ACTIVE.includes(o.status) || o.status === 'completed')) throw conflict('ORDER_CLOSED', 'أُلغي هذا الطلب. إن وصل المبلغ فأعده إلى الزبون');
    const got = amount ?? o.total; if (got < o.total) throw bad('SHORT_PAYMENT', `المبلغ أقل من إجمالي الطلب (${o.total})`);
    run("UPDATE orders SET payment_status = 'paid', paid_amount = ?, payment_at = ?, payment_note = '' WHERE id = ?", got, now(), orderId); note(orderId, actor, 'تأكد وصول المبلغ'); audit(actor, { action: 'payment.confirmed', entity: 'order', entityId: orderId, partnerId: o.partner_id, before: { status: o.payment_status }, after: { ref: o.payment_ref, amount: got } });
    tell(o, 'وصلنا مبلغ التحويل', o.status === 'pending_admin' ? `${o.number} — أُرسل طلبك إلى المتجر` : o.number); if (o.status === 'pending_admin') transition(orderId, 'new', actor, { note: 'تأكد الدفع' }); else changed(o, actor, 'payment');
  });
}
export function rejectPayment(actor: Actor, orderId: string, reason: string) {
  return tx(() => {
    const o = row(orderId); if (o.payment_status !== 'review') throw conflict('NOTHING_TO_REVIEW', 'لا يوجد تحويل بانتظار التأكيد');
    run("UPDATE orders SET payment_status = 'unpaid', payment_ref = NULL, payment_note = ?, payment_at = ? WHERE id = ?", reason, now(), orderId); note(orderId, actor, `لم يتأكد التحويل: ${reason}`); audit(actor, { action: 'payment.rejected', entity: 'order', entityId: orderId, partnerId: o.partner_id, before: { ref: o.payment_ref }, after: { reason } });
    tell(o, 'لم نجد تحويلك', `${o.number} — ${reason}`); changed(o, actor, 'payment');
  });
}
/** Cancelled while the transfer was still being checked, and nothing had arrived: there is nothing to give back. */
export function nothingArrived(actor: Actor, orderId: string) {
  return tx(() => { const o = row(orderId); if (o.payment_status !== 'refund' || o.paid_amount) throw conflict('NOTHING_TO_REFUND', 'لا يوجد تحويل بانتظار التحقق'); run("UPDATE orders SET payment_status = 'unpaid', payment_note = 'لم يصل المبلغ', payment_at = ? WHERE id = ?", now(), orderId); note(orderId, actor, 'لم يصل أي مبلغ لهذا الطلب'); audit(actor, { action: 'payment.rejected', entity: 'order', entityId: orderId, partnerId: o.partner_id, before: { ref: o.payment_ref }, after: { reason: 'لم يصل المبلغ' } }); tell(o, 'لم نجد تحويلك', `${o.number} — لم يصلنا أي مبلغ لهذا الطلب الملغى`); changed(o, actor, 'payment'); });
}
export function refundDone(actor: Actor, orderId: string, how: string) {
  return tx(() => { const o = row(orderId); if (o.payment_status !== 'refund') throw conflict('NOTHING_TO_REFUND', 'لا يوجد مبلغ لإعادته'); run("UPDATE orders SET payment_status = 'refunded', payment_note = ?, payment_at = ? WHERE id = ?", how, now(), orderId); note(orderId, actor, `أُعيد المبلغ: ${how}`); audit(actor, { action: 'payment.refunded', entity: 'order', entityId: orderId, partnerId: o.partner_id, after: { amount: o.paid_amount || o.total, how } }); tell(o, 'أُعيد إليك المبلغ', `${o.number} — ${how}`); changed(o, actor, 'payment'); });
}

/** The receipt photo is personal: read through the API by its customer and by managers of orders, never through a public address. */
export function receipt(orderId: string, customerId?: string) {
  const o = get<any>('SELECT payment_proof, customer_id FROM orders WHERE id = ?', orderId); if (!o || (customerId && o.customer_id !== customerId) || !NAME.test(o.payment_proof) || !existsSync(fileOf(o.payment_proof))) throw notFound('NO_RECEIPT');
  return { type: TYPES.find((t) => o.payment_proof.endsWith(t[0]))![1], data: readFileSync(fileOf(o.payment_proof)) };
}

const system: Actor = { id: null, name: 'النظام', role: 'system' };
/** Each minute: an order nobody paid for stops holding the goods. A transfer already sent is never cancelled by the clock. */
export function dropUnpaid() {
  const wait = getSettings().payMinutes * 60_000; if (!wait) return;
  for (const o of all<any>("SELECT o.id FROM orders o JOIN payment_methods m ON m.id = o.payment_method_id WHERE o.status = 'pending_admin' AND o.payment_status = 'unpaid' AND m.kind != 'cash' AND MAX(o.created_at, COALESCE(o.payment_at, 0)) < ?", now() - wait)) transition(o.id, 'cancelled', system, { reason: 'لم يصلنا التحويل في الوقت المحدد' });
}
/** Receipts are kept three months after the order ended, then erased. */
export const forgetReceipts = (customerId: string) => { for (const o of all<any>("SELECT payment_proof FROM orders WHERE customer_id = ? AND payment_proof != ''", customerId)) drop(o.payment_proof); run("UPDATE orders SET payment_proof = '' WHERE customer_id = ?", customerId); };
export function purgeReceipts() { for (const o of all<any>("SELECT id, payment_proof FROM orders WHERE payment_proof != '' AND status IN ('completed','cancelled','rejected') AND payment_status NOT IN ('refund','review') AND updated_at < ?", now() - 90 * 86_400_000)) { drop(o.payment_proof); run("UPDATE orders SET payment_proof = '' WHERE id = ?", o.id); } }
