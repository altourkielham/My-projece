/** Server connection shared by the four apps: requests, session, live updates, cached queries. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AppConfig, LiveEvent, User } from './types';
import { phoneApp } from './utils';

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
let APP = 'customer';
const k = (s: string) => `buraq.${APP}.${s}`;
export const storage = {
  get<T>(key: string, fb: T): T { try { const v = localStorage.getItem(k(key)); return v ? (JSON.parse(v) as T) : fb; } catch { return fb; } },
  set(key: string, v: unknown) { try { localStorage.setItem(k(key), JSON.stringify(v)); return true; } catch { return false; } },
  del(key: string) { try { localStorage.removeItem(k(key)); } catch { /* */ } },
};

export class ApiError extends Error { constructor(public status: number, public code: string, message: string, public data: any = {}) { super(message); } get offline() { return this.status === 0; } }
type Listener = () => void;
function store<T>(init: T) { let v = init; const ls = new Set<Listener>(); return { get: () => v, set: (n: T) => { v = n; ls.forEach((l) => l()); }, sub: (l: Listener) => { ls.add(l); return () => { ls.delete(l); }; } }; }

// ---------- session ----------
const session = store<{ token: string; user: User | null }>({ token: '', user: null });
export const useUser = () => useSyncExternalStore(session.sub, () => session.get().user);
export const currentUser = () => session.get().user;
export const token = () => session.get().token;
export function setSession(tok: string, user: User | null) { const before = session.get().user; if (user?.id !== before?.id) { cache.clear(); clearPersisted(); sessionWatchers.forEach((f) => f(before, user)); } session.set({ token: tok, user }); if (tok) storage.set('session', { token: tok, user }); else storage.del('session'); live.restart(); }
export const patchUser = (user: User) => { session.set({ ...session.get(), user }); storage.set('session', session.get()); };
const sessionWatchers = new Set<(before: User | null, after: User | null) => void>();
/** Called when the signed-in person changes, here or in another tab. */
export const onSession = (f: (before: User | null, after: User | null) => void) => { sessionWatchers.add(f); };
/** Another tab changed something this tab keeps in memory. */
export const onStorage = (key: string, f: () => void) => window.addEventListener('storage', (e) => { if (e.key === k(key)) f(); });
/** Takes over the session another tab stored, instead of overwriting or deleting it. */
function adopt() { const s = storage.get<{ token: string; user: User | null }>('session', { token: '', user: null }); const was = session.get(); if (s.token === was.token) { if (s.user) session.set(s); return; } if (s.user?.id !== was.user?.id) { cache.clear(); sessionWatchers.forEach((f) => f(was.user, s.user)); } session.set(s); live.restart(); }
/** The server refused `tok`. Only that session ends: a newer one stored by another tab stays. */
function refused(tok: string) { if (tok !== token()) return; const s = storage.get<{ token: string }>('session', { token: '' }); if (s.token && s.token !== tok) adopt(); else setSession('', null); }
/** A guest who signed in: their orders moved to the account, so an unconfirmed order may follow them there. */
export const markMerged = (guestId: string, userId: string) => storage.set('merged', { from: guestId, to: userId });
export const mergedInto = (guestId: string) => { const m = storage.get<{ from: string; to: string } | null>('merged', null); return m?.from === guestId ? m.to : null; };
export async function logout(all = false) { try { await api('POST', all ? '/api/auth/logout-all' : '/api/auth/logout', undefined, { timeout: 6000 }); } catch { /* local sign-out still happens */ } setSession('', null); }

export function configureApp(app: 'customer' | 'partner' | 'driver' | 'admin') {
  APP = app;
  const s = storage.get<{ token: string; user: User | null }>('session', { token: '', user: null }); session.set(s);
  if (s.token) api<{ user: User }>('GET', '/api/auth/me').then((r) => patchUser(r.user)).catch(() => { /* 401 handled in api() */ });
  if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => { /* needs https or localhost */ });
  onStorage('session', adopt);
  live.start();
}

// ---------- requests ----------
const net = store<'online' | 'reconnecting' | 'offline'>('online');
export const useConnection = () => useSyncExternalStore(net.sub, net.get);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export interface ApiOpts { headers?: Record<string, string>; timeout?: number; retries?: number }
/** GETs retry by themselves on a bad link; writes never do (order submission has its own idempotent outbox). */
export async function api<T = any>(method: string, path: string, body?: unknown, o: ApiOpts = {}): Promise<T> {
  const tries = o.retries ?? (method === 'GET' ? 2 : 0);
  for (let i = 0; ; i++) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), o.timeout ?? (document.readyState === 'complete' ? 25_000 : 60_000)); /* on 2G the first requests wait behind the app's own files */ const tok = token();
    try {
      const r = await fetch(BASE + path, { method, signal: ac.signal, headers: { 'x-app': APP, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...o.headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
      const text = await r.text(); let d: any; try { d = JSON.parse(text); } catch { throw new ApiError(r.status >= 500 || r.ok ? 502 : r.status, 'BAD_RESPONSE', 'رد غير مفهوم من الخادم'); }
      if (net.get() === 'offline') net.set('online');
      if (r.ok) return d as T;
      if (r.status === 401 && d.code === 'UNAUTHORIZED' && tok) refused(tok);
      throw new ApiError(r.status, d.code ?? 'ERROR', d.message ?? 'حدث خطأ', d);
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'NETWORK', 'لا يوجد اتصال بالخادم، تحقق من الإنترنت');
      if (err.status === 0 || err.status === 502) { if (i < tries) { await sleep(400 * 2 ** i + Math.random() * 300); continue; } net.set(navigator.onLine ? 'reconnecting' : 'offline'); }
      throw err;
    } finally { clearTimeout(t); }
  }
}
export const errText = (e: unknown) => (e instanceof Error ? e.message : 'حدث خطأ');
const uploads = store(0);
/** True while any photo is being read or sent, so a form is never saved without it. */
export const useUploading = () => useSyncExternalStore(uploads.sub, uploads.get) > 0;
export async function trackUpload<T>(work: () => Promise<T>): Promise<T> { uploads.set(uploads.get() + 1); try { return await work(); } finally { uploads.set(uploads.get() - 1); } }
export async function uploadImage(dataUrl: string): Promise<string> { if (!dataUrl.startsWith('data:')) return dataUrl; return (await api<{ url: string }>('POST', '/api/uploads', { dataUrl }, { timeout: 90_000 })).url; }
/** Server uploads, bundled pictures and absolute links all resolve here. */
export const img = (src: string) => (!src || /^(data:|blob:|https?:)/.test(src) ? src : src.startsWith('/uploads/') ? BASE + src : import.meta.env.BASE_URL + src.replace(/^\.?\//, ''));
export async function fileUrl(path: string) { const r = await fetch(BASE + path, { headers: { authorization: `Bearer ${token()}` } }); if (!r.ok) throw new ApiError(r.status, 'FILE', 'تعذّر فتح الملف'); return URL.createObjectURL(await r.blob()); }
export async function download(path: string, name: string) { const r = await fetch(BASE + path, { headers: { authorization: `Bearer ${token()}` } }); if (!r.ok) throw new ApiError(r.status, 'EXPORT', 'تعذّر التصدير'); const blob = await r.blob();
  if (phoneApp) { const url = await new Promise<string>((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => no(f.error); f.readAsDataURL(blob); }); return phoneApp.save(name, blob.type || 'application/octet-stream', url.slice(url.indexOf(',') + 1)); } // web views ignore download links
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

// ---------- live updates ----------
const handlers = new Set<(e: LiveEvent) => void>();
const resync = new Set<() => void>();
const live = {
  ws: null as WebSocket | null, tries: 0, last: 0, beat: 0 as any, timer: 0 as any, heard: 0, started: false,
  start() { if (live.started) return; live.started = true; window.addEventListener('online', () => { live.tries = 0; live.restart(); }); window.addEventListener('offline', () => net.set('offline')); document.addEventListener('visibilitychange', () => { if (!document.hidden && (!live.ws || live.ws.readyState > 1 || Date.now() - live.heard > 40_000)) live.restart(); }); live.connect(); },
  restart() { if (!live.started) return; live.close(); live.connect(); },
  close() { clearTimeout(live.timer); clearInterval(live.beat); const w = live.ws; live.ws = null; if (w) { w.onclose = null; w.onmessage = null; w.close(); } },
  connect() {
    const tok = token(); if (!tok) return; // signed-out visitors refresh with normal requests
    const u = new URL(BASE || location.origin); const ws = new WebSocket(`${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}/ws?token=${encodeURIComponent(tok)}`); live.ws = ws; live.heard = Date.now();
    ws.onmessage = (m) => { live.heard = Date.now(); const d = JSON.parse(m.data); if (d.kind === 'hello') { const missed = live.last && d.lastEventId !== live.last; const since = live.last; live.last = d.lastEventId; live.tries = 0; net.set('online'); if (missed) live.catchUp(since); } else if (d.kind === 'event') { live.last = Math.max(live.last, d.event.id); handlers.forEach((h) => h(d.event)); } };
    ws.onclose = (e) => { if (live.ws !== ws) return; live.ws = null; clearInterval(live.beat); if (e.code === 4401) { refused(tok); return; } net.set(navigator.onLine ? 'reconnecting' : 'offline'); live.timer = setTimeout(live.connect, Math.min(15_000, 500 * 2 ** live.tries++) + Math.random() * 500); };
    clearInterval(live.beat); live.beat = setInterval(() => { if (Date.now() - live.heard > 45_000) { ws.close(); live.ws = null; live.restart(); net.set('reconnecting'); } else if (ws.readyState === 1) ws.send('ping'); }, 20_000);
  },
  /** After a gap: replay what we missed, then refresh every open screen. */
  async catchUp(since: number) { try { const r = await api<{ events: LiveEvent[] }>('GET', `/api/events?since=${since}`); r.events.forEach((e) => handlers.forEach((h) => h(e))); } catch { /* the refetch below covers it */ } resync.forEach((f) => f()); },
};
export function useLive(handler: (e: LiveEvent) => void) { const ref = useRef(handler); ref.current = handler; useEffect(() => { const h = (e: LiveEvent) => ref.current(e); handlers.add(h); return () => { handlers.delete(h); }; }, []); }

// ---------- cached queries ----------
interface Entry { data: any; at: number }
const cache = new Map<string, Entry>();
const PERSIST = /^\/api\/(config|home|offers|partners|orders|partner\/(me|orders)|driver\/(me|deliveries)|me\/)/; // small lists that keep the app usable offline
const clearPersisted = () => { try { for (const key of Object.keys(localStorage)) if (key.startsWith(k('q:'))) localStorage.removeItem(key); } catch { /* */ } };
const mounted = new Map<string, Set<() => Promise<void>>>();
/** Reloads one address wherever it is shown (for example the list and the number on the bell). */
export const refresh = async (path: string) => { await Promise.all([...(mounted.get(path) ?? [])].map((f) => f())); };
export interface Query<T> { data: T | null; error: ApiError | null; loading: boolean; stale: boolean; refetch: () => Promise<void> }
/** Shows the last known data immediately, then refreshes. `on` = live-event prefixes that trigger a refresh. */
export function useQuery<T = any>(path: string | null, o: { on?: string[]; poll?: number } = {}): Query<T> {
  const [st, set] = useState<{ path: string | null; data: T | null; error: ApiError | null; loading: boolean; stale: boolean }>(() => init(path));
  function init(p: string | null) { const c = p ? cache.get(p)?.data ?? (PERSIST.test(p) ? storage.get<any>(`q:${p}`, null) : null) : null; return { path: p, data: c as T | null, error: null, loading: !!p && !c, stale: !!c }; }
  const seq = useRef(0); const alive = useRef(true);
  const refetch = useCallback(async () => {
    if (!path) return; const id = ++seq.current;
    try { const d = await api<T>('GET', path); cache.set(path, { data: d, at: Date.now() }); if (cache.size > 120) cache.delete(cache.keys().next().value!); if (PERSIST.test(path)) storage.set(`q:${path}`, d); if (alive.current && id === seq.current) set({ path, data: d, error: null, loading: false, stale: false }); }
    catch (e) { const gone = [403, 404, 410].includes((e as ApiError).status); if (gone) { cache.delete(path); storage.del(`q:${path}`); } /* removed or no longer allowed: the old copy must not stay on screen */ if (alive.current && id === seq.current) set((s) => ({ ...s, path, data: gone ? null : s.data, error: e as ApiError, loading: false, stale: !gone && !!s.data })); }
  }, [path]);
  useEffect(() => { alive.current = true; if (st.path !== path) set(init(path)); refetch(); resync.add(refetch); const key = path ?? ''; (mounted.get(key) ?? mounted.set(key, new Set()).get(key)!).add(refetch); return () => { alive.current = false; resync.delete(refetch); const m = mounted.get(key); m?.delete(refetch); if (!m?.size) mounted.delete(key); }; }, [path]); // eslint-disable-line
  const t = useRef<any>(0); const on = o.on;
  useLive((e) => { if (on?.some((p) => e.type.startsWith(p))) { clearTimeout(t.current); t.current = setTimeout(refetch, 150 + Math.random() * 250); } }); // bursts collapse into one request
  useEffect(() => { if (!o.poll) return; const i = setInterval(() => { if (!document.hidden) refetch(); }, o.poll); return () => clearInterval(i); }, [o.poll, refetch]);
  const cur = st.path === path ? st : init(path);
  return { ...cur, refetch };
}

// ---------- platform config ----------
const FALLBACK: AppConfig = { settings: { platformName: 'براق', platformLogo: 'brand/logo.jpg', tagline: 'اطلب أي شيء… يصلك كالبرق', brandColor: '#F26A1B', currencyCode: 'SYP', currencySymbol: 'ل.س', supportPhone: '', supportEmail: '', ordersPaused: false, pauseMessage: '', cancelWindowMinutes: 3, editWindowMinutes: 3, cancelAfterAccept: false, payMinutes: 30, returnHours: 24, rewards: null, auth: { sms: false, email: false, test: false, google: '' } }, config: { sections: [], banners: [], featuredPartnerIds: [], featuredProductIds: [], partnerOrder: {}, hiddenPartnerIds: [], texts: {} }, version: 0, preview: false, paymentMethods: [] };
const cfg = store<AppConfig>(FALLBACK);
/** Added to layout-dependent requests, so a preview shows the draft everywhere. */
export const withPreview = (path: string) => (PV ? `${path}${path.includes('?') ? '&' : '?'}preview=${encodeURIComponent(PV)}` : path);
const previewToken = () => { try { return new URLSearchParams(location.search).get('preview') || ''; } catch { return ''; } };
const PV = previewToken();
export async function loadConfig() { try { const d = await api<AppConfig>('GET', `/api/config${PV ? `?preview=${encodeURIComponent(PV)}` : ''}`); cfg.set(d); if (!d.preview) storage.set('config', d); } catch { /* keep the last known layout */ } }
export function useConfig() {
  const v = useSyncExternalStore(cfg.sub, cfg.get);
  return v;
}
/** Mounted once per app. */
export function useConfigSync() {
  useEffect(() => { const c = storage.get<AppConfig | null>('config', null); if (c && !PV) cfg.set(c); loadConfig(); resync.add(loadConfig); const i = setInterval(() => { if (!document.hidden) loadConfig(); }, 60_000); return () => { resync.delete(loadConfig); clearInterval(i); }; }, []);
  useLive((e) => { if (e.type === 'public.config') loadConfig(); });
}
/** Admin-editable wording with a built-in default. */
export const useText = () => { const t = useConfig().config.texts; return (key: string, fb: string) => t[key] || fb; };
