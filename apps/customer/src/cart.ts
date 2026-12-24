import { useSyncExternalStore } from 'react';
import { ApiError, api, currentUser, storage } from '@shared/client';
import type { CartLine, Order } from '@shared/types';

/** The cart lives on the device, so it survives losing the connection, closing the app and signing in. */
export interface Cart { partnerId: string | null; lines: CartLine[]; coupon: string; appendTo?: string }
const EMPTY: Cart = { partnerId: null, lines: [], coupon: '' };
let cart: Cart | null = null; const subs = new Set<() => void>(); const get = () => (cart ??= storage.get<Cart>('cart', EMPTY));
const set = (c: Cart) => { cart = c; storage.set('cart', c); subs.forEach((s) => s()); };
const sub = (l: () => void) => { subs.add(l); return () => { subs.delete(l); }; };
export const useCart = () => useSyncExternalStore(sub, get);
const keyOf = (l: Omit<CartLine, 'key'>) => `${l.productId}|${l.sizeId}|${[...l.optionIds].sort().join(',')}|${l.note}`;
export const C = {
  add(partnerId: string, l: Omit<CartLine, 'key'>, replaceKey?: string): 'ok' | 'other' {
    const c = get(); if (c.partnerId && c.partnerId !== partnerId && c.lines.length) return 'other';
    const lines = c.lines.filter((x) => x.key !== replaceKey); const key = keyOf(l); const ex = lines.find((x) => x.key === key); const cap = Math.min(99, l.snapshot.stock ?? 99);
    set({ ...c, partnerId, lines: ex ? lines.map((x) => (x.key === key ? { ...l, key, qty: Math.min(cap, x.qty + l.qty) } : x)) : [...lines, { ...l, key }] }); return 'ok';
  },
  qty(key: string, q: number) { const c = get(); const lines = q <= 0 ? c.lines.filter((l) => l.key !== key) : c.lines.map((l) => (l.key === key ? { ...l, qty: Math.min(99, q) } : l)); set({ ...c, lines, partnerId: lines.length || c.appendTo ? c.partnerId : null }); },
  coupon(code: string) { set({ ...get(), coupon: code }); }, clear() { set(EMPTY); }, append(orderId: string, partnerId: string) { set({ partnerId, lines: [], coupon: '', appendTo: orderId }); },
};
export const toLines = (c: Cart) => c.lines.map((l) => ({ productId: l.productId, sizeId: l.sizeId, optionIds: l.optionIds, qty: l.qty, note: l.note || undefined }));

/** Order outbox: the same key is re-sent until the server answers, so one tap = one order however bad the link is. */
export interface Pending { key: string; at: number; userId: string; url: string; body: unknown; state: 'sending' | 'waiting' }
let pending: Pending | null | undefined; const getP = () => (pending === undefined ? (pending = storage.get<Pending | null>('pending', null)) : pending); const setP = (p: Pending | null) => { pending = p; if (p) storage.set('pending', p); else storage.del('pending'); subs.forEach((s) => s()); };
export const usePending = () => useSyncExternalStore(sub, getP);
export const isStale = (p: Pending) => Date.now() - p.at > 10 * 60_000;
export const dropPending = () => setP(null);
let busy = false;
/** Resolves with the order once the server confirmed it, null while still waiting for the network. Throws on a real refusal. */
export async function flush(): Promise<Order | null> {
  const p = getP(); if (!p || busy) return null; if (currentUser()?.id !== p.userId) { setP(null); return null; }
  busy = true; setP({ ...p, state: 'sending' });
  try { const r = await api<{ order: Order }>('POST', p.url, p.body, { headers: { 'idempotency-key': p.key }, timeout: 20_000 }); setP(null); C.clear(); return r.order; }
  catch (e) { const err = e as ApiError; if (err.status === 0 || err.status === 502 || err.status === 504) { setP({ ...p, state: 'waiting' }); return null; } setP(null); throw e; } finally { busy = false; }
}
export function submit(url: string, body: unknown) { if (!getP()) setP({ key: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, at: Date.now(), userId: currentUser()!.id, url, body, state: 'sending' }); return flush(); }
