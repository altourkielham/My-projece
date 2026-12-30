import { useSyncExternalStore } from 'react';
import { ApiError, api, currentUser, mergedInto, onSession, onStorage, storage } from '@shared/client';
import type { CartLine, Order } from '@shared/types';

/** The cart lives on the device, so it survives losing the connection, closing the app and signing in.
 *  `appendTo`: adding goods to an order that was already sent; `parked` is the normal cart, put back when that ends. */
export interface Cart { partnerId: string | null; lines: CartLine[]; coupon: string; /** Pay part of it with points. */ points?: boolean; appendTo?: string; parked?: Cart }
const EMPTY: Cart = { partnerId: null, lines: [], coupon: '' };
let cart: Cart | null = null; const subs = new Set<() => void>(); const get = () => (cart ??= storage.get<Cart>('cart', EMPTY));
const set = (c: Cart) => { cart = c; storage.set('cart', c); subs.forEach((s) => s()); };
const sub = (l: () => void) => { subs.add(l); return () => { subs.delete(l); }; };
export const useCart = () => useSyncExternalStore(sub, get);
const keyOf = (l: Omit<CartLine, 'key'>) => `${l.productId}|${l.sizeId}|${[...l.optionIds].sort().join(',')}|${l.note}`;
const normal = (c: Cart): Cart => (c.appendTo ? c.parked ?? EMPTY : c);
export const C = {
  /** 'other': the cart holds goods of another store; ask, then `clear()` and add again. */
  add(partnerId: string, l: Omit<CartLine, 'key'>, replaceKey?: string): 'ok' | 'other' {
    let c = get(); if (c.appendTo && c.partnerId !== partnerId && !c.lines.length) c = normal(c); // shopping elsewhere ends an unused "add to order"
    if (c.partnerId && c.partnerId !== partnerId && c.lines.length) return 'other';
    const lines = c.lines.filter((x) => x.key !== replaceKey); const key = keyOf(l); const ex = lines.find((x) => x.key === key); const cap = Math.min(99, l.snapshot.stock ?? 99);
    set({ ...c, partnerId, lines: ex ? lines.map((x) => (x.key === key ? { ...l, key, qty: Math.min(cap, x.qty + l.qty) } : x)) : [...lines, { ...l, key }] }); return 'ok';
  },
  qty(key: string, q: number) { const c = get(); const lines = q <= 0 ? c.lines.filter((l) => l.key !== key) : c.lines.map((l) => (l.key === key ? { ...l, qty: Math.min(99, q) } : l)); set({ ...c, lines, partnerId: lines.length || c.appendTo ? c.partnerId : null }); },
  points(on: boolean) { set({ ...get(), points: on }); },
  /** The normal cart that a repeated order would replace. */
  busy: () => normal(get()).lines.length > 0 || get().lines.length > 0,
  replace(partnerId: string, lines: Omit<CartLine, 'key'>[]) { set(EMPTY); lines.forEach((l) => C.add(partnerId, l)); },
  coupon(code: string) { set({ ...get(), coupon: code }); },
  /** Empties the cart; while adding to an order it only ends that and brings the normal cart back. */
  clear() { const c = get(); set(c.appendTo ? normal(c) : EMPTY); },
  append(orderId: string, partnerId: string) { const c = get(); if (c.appendTo === orderId) return; set({ partnerId, lines: [], coupon: '', appendTo: orderId, parked: normal(c) }); },
  adding: () => !!get().appendTo,
  /** The time to add to the order ran out: keep the goods and order them on their own. */
  detach() { const c = get(); const p = c.parked; const same = p?.partnerId === c.partnerId ? p.lines : []; const mine = new Set(c.lines.map((l) => l.key)); set({ partnerId: c.partnerId, lines: [...c.lines.map((l) => ({ ...l, qty: Math.min(99, l.qty + (same.find((x) => x.key === l.key)?.qty ?? 0)) })), ...same.filter((l) => !mine.has(l.key))], coupon: '' }); },
  /** Takes out exactly what the confirmed order contained; anything added meanwhile stays. */
  settle(sent: Sent[] | undefined, appended: boolean) {
    const c = get(); if (!sent) return C.clear(); if (!!c.appendTo !== appended) return; const n = new Map(sent.map((x) => [x.key, x.qty]));
    const lines = c.lines.map((l) => ({ ...l, qty: l.qty - (n.get(l.key) ?? 0) })).filter((l) => l.qty > 0);
    if (appended) return set(lines.length ? { ...c, lines } : normal(c)); set(lines.length ? { ...c, lines, coupon: '', points: false } : EMPTY);
  },
};
export const toLines = (c: Cart) => c.lines.map((l) => ({ productId: l.productId, sizeId: l.sizeId, optionIds: l.optionIds, qty: l.qty, note: l.note || undefined }));

/** Order outbox: the same key is re-sent until the server answers, so one tap = one order however bad the link is. */
interface Sent { key: string; qty: number }
export interface Pending { key: string; at: number; userId: string; guest?: boolean; url: string; body: unknown; sent?: Sent[]; state: 'sending' | 'waiting' }
/** Read from the device after a restart, an order "being sent" is really waiting: whatever was sending it is gone. */
const saved = () => { const p = storage.get<Pending | null>('pending', null); return p && { ...p, state: 'waiting' as const }; };
let pending: Pending | null | undefined; const getP = () => (pending === undefined ? (pending = saved()) : pending); const setP = (p: Pending | null) => { pending = p; if (p) storage.set('pending', p); else storage.del('pending'); subs.forEach((s) => s()); };
export const usePending = () => useSyncExternalStore(sub, getP);
export const isStale = (p: Pending) => Date.now() - p.at > 10 * 60_000;
export const dropPending = () => setP(null);
let busy = false;
onSession((before, after) => { if (before && before.id !== after?.id && !(after && mergedInto(before.id) === after.id) && get().appendTo) C.clear(); }); // it belonged to that person's order
onStorage('cart', () => { cart = null; subs.forEach((s) => s()); }); onStorage('pending', () => { if (!busy) { pending = undefined; subs.forEach((s) => s()); } }); // another tab changed them
/** Whose order is waiting: 'mine' can be sent, 'later' needs a sign-in first, 'other' belongs to a different account. */
export function owner(p: Pending): 'mine' | 'later' | 'other' { const u = currentUser(); if (!u) return 'later'; return u.id === p.userId || (p.guest && mergedInto(p.userId) === u.id) ? 'mine' : 'other'; }
/** Resolves with the order once the server confirmed it, null while still waiting for the network. Throws on a real refusal. */
export async function flush(): Promise<Order | null> {
  const p = getP(); if (!p || busy || owner(p) !== 'mine') return null;
  busy = true; setP({ ...p, state: 'sending' });
  try { const r = await api<{ order: Order }>('POST', p.url, p.body, { headers: { 'idempotency-key': p.key }, timeout: 20_000 }); setP(null); C.settle(p.sent, p.url.endsWith('/items')); return r.order; }
  catch (e) { const err = e as ApiError; if (err.status === 0 || err.status === 401 || err.status === 502 || err.status === 504) { setP({ ...p, state: 'waiting' }); if (err.status === 401) throw e; return null; } setP(null); throw e; } finally { busy = false; }
}
export function submit(url: string, body: unknown) { const u = currentUser()!; if (!getP()) setP({ key: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, at: Date.now(), userId: u.id, guest: u.isGuest, url, body, sent: get().lines.map((l) => ({ key: l.key, qty: l.qty })), state: 'sending' }); return flush(); }
