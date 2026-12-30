/** Incentives for customers: points on every completed order, a first-order gift, invitations, a stamp card and levels.
 *  Everything is decided here, on the server. A point is worth money, so each one is a line in the `points` table with a unique key: nothing is ever given twice,
 *  and whatever an order gave is taken back if that order is undone. The platform pays for points; a store always receives its full share. */
import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { audit, type Actor } from '../audit.ts';
import { messenger, type AuthUser } from '../auth.ts';
import { all, changes, get, run, tx } from '../db.ts';
import { emit } from '../realtime.ts';
import { bad, conflict, latinDigits, notFound, now, points as pts } from '../util.ts';
import { addNotice } from './notices.ts';
import { pushUser } from './push.ts';
import { getSettings, type Rewards } from './settings.ts';

const DAY = 86_400_000;
export type PointKind = 'earn' | 'welcome' | 'friend' | 'invite' | 'card' | 'review' | 'spend' | 'return' | 'reverse' | 'gift' | 'expire' | 'warn';
export const rewards = (): Rewards => getSettings().rewards;
export const balanceOf = (userId: string): number => get<any>('SELECT COALESCE(SUM(amount), 0) AS b FROM points WHERE user_id = ?', userId)!.b;

/** Adds one line. The same key a second time changes nothing and returns 0. */
function add(userId: string, amount: number, kind: PointKind, key: string, o: { orderId?: string | null; note?: string; by?: string | null } = {}): number {
  if (!amount && kind !== 'warn') return 0;
  const r = run('INSERT OR IGNORE INTO points (user_id, amount, kind, order_id, key, note, by_id, at) VALUES (?,?,?,?,?,?,?,?)', userId, amount, kind, o.orderId ?? null, key, o.note ?? '', o.by ?? null, now());
  return changes(r) ? Number(r.lastInsertRowid) : 0;
}
const once = () => randomBytes(6).toString('hex');
const changed = (userId: string) => emit({ type: 'rewards.points', userId, payload: {} });

// ======================= spending =======================
export interface Usable { balance: number; /** What this order may use, and what it takes off the price. */ points: number; value: number; why: '' | 'guest' | 'few' }
export function usable(u: { id: string; role: string; isGuest: boolean } | null, goods: number): Usable | null {
  const r = rewards(); if (!r.on || !u || u.role !== 'customer') return null;
  const balance = Math.max(0, balanceOf(u.id)); if (u.isGuest) return { balance, points: 0, value: 0, why: 'guest' }; if (balance < Math.max(1, r.minRedeem)) return { balance, points: 0, value: 0, why: 'few' };
  const points = Math.max(0, Math.min(balance, Math.floor(goods * r.maxRedeemPercent / 100 / r.pointValue))); return { balance, points, value: points * r.pointValue, why: '' };
}
export const spend = (userId: string, orderId: string, points: number, note: string) => { if (points > 0) { add(userId, -points, 'spend', `spend:${orderId}`, { orderId, note }); changed(userId); } };
/** Points this order is holding now, read from the lines themselves. */
const held = (orderId: string): number => -get<any>("SELECT COALESCE(SUM(amount), 0) AS s FROM points WHERE order_id = ? AND kind IN ('spend','return')", orderId)!.s;
/** The order will not happen (or became smaller): what it no longer needs goes back to the customer. */
export function giveBackPoints(o: any, keep = 0) { const n = held(o.id) - keep; if (n > 0) { add(o.customer_id, n, 'return', `ret:${o.id}:${once()}`, { orderId: o.id, note: o.number }); changed(o.customer_id); } }
/** A manager reopened a cancelled order: its price counts on the points again. */
export function takePointsAgain(o: any) { const n = o.points_used - held(o.id); if (o.points_used > 0 && n > 0) { add(o.customer_id, -n, 'spend', `spend:${o.id}:${once()}`, { orderId: o.id, note: o.number }); changed(o.customer_id); } }
/** Points an order can still carry once its goods cost less. */
export function fitPoints(o: any, goods: number): { used: number; value: number } {
  if (!o.points_used) return { used: 0, value: 0 }; const each = o.points_value / o.points_used; const used = Math.min(o.points_used, Math.floor(goods / each)); return { used, value: Math.round(used * each) };
}

// ======================= earning =======================
/** A level looks at the last 90 days, so it is kept by ordering. */
export function levelOf(userId: string) {
  const orders = get<any>("SELECT COUNT(*) AS c FROM orders WHERE customer_id = ? AND +status = 'completed' AND delivered_at >= ?", userId, now() - 90 * DAY)!.c as number; const T = [...rewards().tiers].sort((a, b) => a.orders - b.orders); const i = Math.max(0, T.filter((t) => orders >= t.orders).length - 1); const next = T[i + 1];
  return { index: i, name: T[i]?.name ?? '', percent: T[i]?.percent ?? 100, orders, next: next ? { name: next.name, percent: next.percent, left: next.orders - orders } : null };
}
/** Points for paying `paid` for goods at this customer's level. */
export const earnFor = (paid: number, percent: number) => { const r = rewards(); return r.earnPer > 0 ? Math.floor(paid / r.earnPer * percent / 100) : 0; };

/** Called once an order is completed. Returns what the customer received, for the message that tells them. */
export function rewardOrder(o: any): number {
  const r = rewards(); if (!r.on) return 0; const u = get<any>('SELECT * FROM users WHERE id = ?', o.customer_id); if (!u || u.deleted_at) return 0; const before = balanceOf(u.id); const goods = o.subtotal - o.discount;
  add(u.id, earnFor(goods - o.points_value, levelOf(u.id).percent), 'earn', `earn:${o.id}`, { orderId: o.id, note: o.number });
  if (goods >= r.minGoods && r.stampOrders > 0 && r.stampPoints > 0) { run('INSERT OR IGNORE INTO stamps (order_id, user_id, at) VALUES (?,?,?)', o.id, u.id, now()); fillCard(u.id, o.id); }
  firstOrderGift(u.id); changed(u.id); return Math.max(0, balanceOf(u.id) - before);
}
/** A full card turns into points, and a new card starts. */
function fillCard(userId: string, orderId: string) {
  const r = rewards(); const open = all<any>('SELECT order_id FROM stamps WHERE user_id = ? AND gift IS NULL ORDER BY at, rowid', userId); if (!r.stampOrders || open.length < r.stampOrders) return;
  const gift = add(userId, r.stampPoints, 'card', `card:${orderId}`, { orderId, note: `${r.stampOrders} طلبات` }); if (gift) for (const s of open.slice(0, r.stampOrders)) run('UPDATE stamps SET gift = ? WHERE order_id = ?', gift, s.order_id);
}

/** Phone numbers are remembered only as a keyed fingerprint, so a deleted account leaves no number behind. */
function print(phone: string) {
  const read = () => get<{ value: string }>("SELECT value FROM secrets WHERE key = 'phoneprint'")?.value; let k = read(); if (!k) { run("INSERT OR IGNORE INTO secrets (key, value) VALUES ('phoneprint', ?)", randomBytes(32).toString('hex')); k = read()!; }
  return createHmac('sha256', k).update(phone).digest('hex').slice(0, 40);
}
/** The first real order of a real account: one gift per phone number, ever. It may become due later than the order itself, when a guest registers or a number is confirmed. */
export function firstOrderGift(userId: string): number {
  const r = rewards(); if (!r.on || (!r.welcome && !r.invite && !r.inviteFriend)) return 0; const u = get<any>('SELECT * FROM users WHERE id = ?', userId); if (!u || u.role !== 'customer' || u.is_guest || u.deleted_at || u.status !== 'active' || !u.phone || (messenger.available().sms && !u.phone_verified)) return 0;
  if (get("SELECT 1 FROM points WHERE user_id = ? AND kind IN ('welcome','friend') AND undone = 0 AND amount > 0", userId)) return 0;
  const o = get<any>("SELECT id, number FROM orders WHERE customer_id = ? AND +status = 'completed' AND subtotal - discount >= ? ORDER BY delivered_at LIMIT 1", userId, r.minGoods); if (!o) return 0;
  return tx(() => {
    if (!changes(run('INSERT OR IGNORE INTO gift_phones (print, order_id, at) VALUES (?,?,?)', print(u.phone), o.id, now()))) return 0; let got = 0;
    if (add(userId, r.welcome, 'welcome', `welcome:${o.id}`, { orderId: o.id })) got += r.welcome;
    const host = u.invited_by ? get<any>("SELECT id FROM users WHERE id = ? AND role = 'customer' AND status = 'active' AND is_guest = 0 AND deleted_at IS NULL", u.invited_by) : null;
    if (host) {
      if (add(userId, r.inviteFriend, 'friend', `friend:${o.id}`, { orderId: o.id })) got += r.inviteFriend;
      if (get<any>("SELECT COUNT(*) AS c FROM points WHERE user_id = ? AND kind = 'invite' AND undone = 0 AND at > ?", host.id, now() - 30 * DAY)!.c < r.inviteMax && add(host.id, r.invite, 'invite', `invite:${o.id}`, { orderId: o.id })) { tell(host.id, `ربحت ${pts(r.invite)}`, 'صديق دعوته استلم أول طلب له'); changed(host.id); }
    }
    return got;
  });
}
const tell = (userId: string, title: string, body: string) => { addNotice({ userId, title, body, url: '/rewards' }); pushUser(userId, { title, body, tag: 'rewards', url: '/rewards' }); };
/** After a sign-in, a registration or a confirmed number: hand over whatever was waiting for it. */
export function settleGifts(userId: string) { const n = firstOrderGift(userId); if (n) { tell(userId, `ربحت ${pts(n)}`, 'هدية أول طلب لك'); changed(userId); } }

/** The order is no longer completed: everything it gave, to anybody, is taken back and can be earned again. */
export function undoRewards(o: any) {
  const undo = (p: any) => { run("UPDATE points SET undone = 1, key = key || '#' || id WHERE id = ?", p.id); add(p.user_id, -p.amount, 'reverse', `rev:${p.id}`, { orderId: o.id, note: o.number }); changed(p.user_id); };
  for (const p of all<any>("SELECT * FROM points WHERE order_id = ? AND undone = 0 AND kind IN ('earn','welcome','friend','invite')", o.id)) undo(p);
  run('DELETE FROM gift_phones WHERE order_id = ?', o.id); const s = get<any>('SELECT gift FROM stamps WHERE order_id = ?', o.id); if (!s) return;
  run('DELETE FROM stamps WHERE order_id = ?', o.id); if (s.gift) { const p = get<any>('SELECT * FROM points WHERE id = ? AND undone = 0', s.gift); run('UPDATE stamps SET gift = NULL WHERE gift = ?', s.gift); if (p) undo(p); }
}
export const rewardReview = (o: any) => { const r = rewards(); const n = r.on && r.review && add(o.customer_id, r.review, 'review', `review:${o.id}`, { orderId: o.id, note: o.number }) ? r.review : 0; if (n) changed(o.customer_id); return n; };

// ======================= invitations =======================
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0, 1: read over the phone without mistakes
export function inviteCode(userId: string): string {
  for (let i = 0; i < 20; i++) { const c = get<any>('SELECT invite_code AS c FROM users WHERE id = ?', userId)?.c; if (c) return c; run('UPDATE OR IGNORE users SET invite_code = ? WHERE id = ? AND invite_code IS NULL', Array.from({ length: 6 }, () => ABC[randomInt(ABC.length)]).join(''), userId); }
  throw new Error('invite code');
}
const canEnter = (u: any) => !u.invited_by && !get("SELECT 1 FROM orders WHERE customer_id = ? AND +status = 'completed'", u.id);
export function useInvite(user: AuthUser, input: string) {
  const code = latinDigits(input).replace(/[\s-]/g, '').toUpperCase(); if (!rewards().on) throw bad('REWARDS_OFF', 'المكافآت متوقفة حالياً');
  const u = get<any>('SELECT * FROM users WHERE id = ?', user.id); const host = get<any>("SELECT id, invited_by FROM users WHERE invite_code = ? AND role = 'customer' AND status = 'active' AND deleted_at IS NULL", code); if (!host) throw notFoundCode(); if (host.id === u.id) throw bad('OWN_CODE', 'هذا رمزك أنت. أرسله إلى أصدقائك');
  if (u.invited_by === host.id) return; if (u.invited_by) throw conflict('ALREADY_INVITED', 'سبق أن أدخلت رمز دعوة'); if (!canEnter(u)) throw conflict('NOT_NEW', 'رمز الدعوة لمن لم يكمل طلباً بعد'); if (host.invited_by === u.id) throw conflict('EACH_OTHER', 'أنت من دعا صاحب هذا الرمز');
  run('UPDATE users SET invited_by = ? WHERE id = ?', host.id, u.id); audit({ id: u.id, name: u.name, role: 'customer' }, { action: 'rewards.invited', entity: 'user', entityId: u.id, after: { by: host.id } });
}
const notFoundCode = () => { const e = notFound('BAD_INVITE'); e.message = 'رمز الدعوة غير صحيح'; return e; };

// ======================= the customer's page =======================
const lines = (userId: string, limit = 60) => all<any>("SELECT id, amount, kind, order_id AS orderId, note, at FROM points WHERE user_id = ? AND kind != 'warn' ORDER BY id DESC LIMIT ?", userId, limit);
const lastUse = (userId: string) => get<any>("SELECT MAX(at) AS t FROM points WHERE user_id = ? AND kind != 'warn'", userId)?.t as number | null;
export function myRewards(user: AuthUser) {
  const r = rewards(); if (!r.on) return { on: false }; const u = get<any>('SELECT * FROM users WHERE id = ?', user.id); const balance = balanceOf(user.id); const t = lastUse(user.id); const inv = get<any>("SELECT COUNT(*) AS c, COALESCE(SUM(amount), 0) AS s FROM points WHERE user_id = ? AND kind = 'invite' AND undone = 0", user.id)!;
  return {
    on: true, balance, value: Math.max(0, balance) * r.pointValue, guest: user.isGuest, level: levelOf(user.id), history: lines(user.id), expiresAt: r.expireDays && balance > 0 && t ? t + r.expireDays * DAY : null,
    card: r.stampOrders && r.stampPoints ? { have: Math.min(r.stampOrders, get<any>('SELECT COUNT(*) AS c FROM stamps WHERE user_id = ? AND gift IS NULL', user.id)!.c), need: r.stampOrders, points: r.stampPoints } : null,
    invite: r.invite || r.inviteFriend ? { code: user.isGuest ? '' : inviteCode(user.id), count: inv.c, points: inv.s } : null, canEnterCode: !!(r.invite || r.inviteFriend) && canEnter(u), invited: !!u.invited_by,
    welcome: r.welcome && !get("SELECT 1 FROM points WHERE user_id = ? AND kind = 'welcome' AND undone = 0", user.id) && (!u.phone || !get('SELECT 1 FROM gift_phones WHERE print = ?', print(u.phone))) ? { points: r.welcome, needsPhone: messenger.available().sms && !u.phone_verified && !user.isGuest } : null,
  };
}
/** What visitors and customers may know about the rules. */
export const publicRewards = () => { const { on, driverGoal, driverBonus, inviteMax, ...r } = rewards(); void driverGoal; void driverBonus; void inviteMax; return on ? r : null; };

// ======================= the manager =======================
export function giftPoints(actor: Actor, userId: string, amount: number, reason: string) {
  return tx(() => {
    const u = get<any>("SELECT id, name, is_guest FROM users WHERE id = ? AND role = 'customer' AND deleted_at IS NULL", userId); if (!u) throw notFound('CUSTOMER_NOT_FOUND'); const have = balanceOf(userId); if (amount < 0 && have + amount < 0) throw bad('NOT_ENOUGH', `رصيد الزبون ${pts(Math.max(0, have))} فقط`);
    add(userId, amount, 'gift', `gift:${once()}`, { note: reason, by: actor.id }); changed(userId); if (amount > 0) tell(userId, `ربحت ${pts(amount)}`, reason); audit(actor, { action: 'rewards.gift', entity: 'user', entityId: userId, before: { points: have }, after: { points: have + amount, reason } }); return balanceOf(userId);
  });
}
export const customerPoints = (userId: string) => ({ balance: balanceOf(userId), history: lines(userId, 30) });
/** What the incentives cost, from the lines and the orders themselves. */
export function rewardStats(from: number, to: number) {
  const r = rewards(); const own = get<any>('SELECT COALESCE(SUM(b), 0) AS points, COUNT(*) AS people FROM (SELECT SUM(amount) AS b FROM points GROUP BY user_id HAVING b > 0)')!; const paid = get<any>("SELECT COUNT(*) AS orders, COALESCE(SUM(points_value), 0) AS value, COALESCE(SUM(points_used), 0) AS points FROM orders WHERE status = 'completed' AND points_used > 0 AND created_at >= ? AND created_at < ?", from, to)!;
  return {
    held: { points: own.points, value: own.points * r.pointValue, people: own.people }, spent: paid, coupons: get<any>("SELECT COALESCE(SUM(discount_platform), 0) AS s FROM orders WHERE status = 'completed' AND created_at >= ? AND created_at < ?", from, to)!.s, commission: get<any>("SELECT COALESCE(SUM(commission_amount), 0) AS c FROM orders WHERE status = 'completed' AND created_at >= ? AND created_at < ?", from, to)!.c,
    given: Object.fromEntries(all<any>("SELECT kind, SUM(amount) AS n FROM points WHERE undone = 0 AND kind IN ('earn','welcome','friend','invite','card','review','gift') AND at >= ? AND at < ? GROUP BY kind", from, to).map((x) => [x.kind, x.n])),
    hosts: all<any>("SELECT u.id, u.name, u.phone, COUNT(*) AS friends, SUM(p.amount) AS points FROM points p JOIN users u ON u.id = p.user_id WHERE p.kind = 'invite' AND p.undone = 0 AND p.at >= ? AND p.at < ? GROUP BY u.id ORDER BY friends DESC LIMIT 10", from, to),
  };
}

// ======================= points that nobody uses =======================
/** Points of somebody who left end after the days set by the manager, with a warning two weeks before. */
export function expirePoints() {
  const r = rewards(); if (!r.on || !r.expireDays) return; const t = now(); const warnAt = Math.max(r.expireDays - 14, Math.floor(r.expireDays / 2)) * DAY;
  for (const p of all<any>("SELECT user_id AS id, SUM(amount) AS b, MAX(CASE WHEN kind != 'warn' THEN at END) AS last FROM points GROUP BY user_id HAVING b > 0 AND last < ?", t - warnAt)) tx(() => {
    if (p.last < t - r.expireDays * DAY) { add(p.id, -p.b, 'expire', `expire:${p.id}:${p.last}`); changed(p.id); }
    else if (add(p.id, 0, 'warn', `warn:${p.id}:${p.last}`)) tell(p.id, `لديك ${pts(p.b)} تنتهي قريباً`, `قيمتها ${(p.b * r.pointValue).toLocaleString('en-US')} ${getSettings().currencySymbol}. اطلب لتستعملها`);
  });
}
/** A guest's points and stamps follow them into their account. */
export function mergeRewards(guestId: string, targetId: string) {
  run('UPDATE points SET user_id = ? WHERE user_id = ?', targetId, guestId); run('UPDATE stamps SET user_id = ? WHERE user_id = ?', targetId, guestId); const g = get<any>('SELECT invited_by FROM users WHERE id = ?', guestId);
  if (g?.invited_by && g.invited_by !== targetId) { const u = get<any>('SELECT * FROM users WHERE id = ?', targetId); if (!u.invited_by && !get("SELECT 1 FROM points WHERE user_id = ? AND kind IN ('welcome','friend')", targetId)) run('UPDATE users SET invited_by = ? WHERE id = ?', g.invited_by, targetId); }
  const last = get<any>('SELECT order_id FROM stamps WHERE user_id = ? AND gift IS NULL ORDER BY at DESC, rowid DESC LIMIT 1', targetId); if (last) fillCard(targetId, last.order_id);
}
export const forgetRewards = (userId: string) => { run('DELETE FROM points WHERE user_id = ?', userId); run('DELETE FROM stamps WHERE user_id = ?', userId); run('UPDATE users SET invite_code = NULL, invited_by = NULL WHERE id = ?', userId); };
