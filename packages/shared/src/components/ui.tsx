import { Children, cloneElement, Component, createContext, isValidElement, useContext, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Camera, ChevronDown, ChevronUp, GripVertical, Star, WifiOff, X } from 'lucide-react';
import type { Order } from '../types';
import { fileToDataUrl, orderState, rawDataUrl, STATUS_LABEL, STATUS_TONE } from '../utils';
import { fileUrl, img, trackUpload, uploadImage, useConfig, useConnection, useUploading } from '../client';
import { EnhanceModal } from './Enhancer';

// ---- toast ----
const ToastCtx = createContext<(msg: string, tone?: 'ok' | 'bad') => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string; tone?: string }[]>([]);
  const push = (msg: string, tone?: 'ok' | 'bad') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, msg, tone }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 2800);
  };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-wrap" role="status" aria-live="polite">{items.map((i) => <div key={i.id} className={`toast ${i.tone || ''}`}>{i.msg}</div>)}</div>
    </ToastCtx.Provider>
  );
}

export function useMoney() {
  const s = useConfig().settings;
  return (n: number) => `${Math.round(n).toLocaleString('en-US')} ${s.currencySymbol}`;
}

const open: object[] = []; // open windows, the last one is on top
/** `guard`: a form. Once something was typed, closing it without saving asks first. */
export function Modal({ title, onClose, children, wide, guard }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; guard?: boolean }) {
  const typed = useRef(false); const close = useRef(() => {}); close.current = () => { if (!guard || !typed.current || window.confirm('إغلاق النافذة دون حفظ ما كتبته؟')) onClose(); };
  useEffect(() => {
    const me = {}; open.push(me);
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && open[open.length - 1] === me) close.current(); };
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); open.splice(open.indexOf(me), 1); if (!open.length) document.body.style.overflow = ''; };
  }, []);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onInput={() => { typed.current = true; }}>
        <div className="modal-head"><h3>{title}</h3><button type="button" className="icon-btn" onClick={() => close.current()} aria-label="إغلاق"><X size={20} /></button></div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const auto = useId(); let id = ''; // the label belongs to the first real input, so tapping it focuses the field and screen readers name it
  const kids = Children.map(children, (c) => { if (id || !isValidElement(c) || !['input', 'select', 'textarea'].includes(c.type as string)) return c; id = (c as ReactElement<any>).props.id || auto; return cloneElement(c as ReactElement<any>, { id }); });
  return <div className="field"><label htmlFor={id || undefined}>{label}</label>{kids}{hint && <span className="hint">{hint}</span>}</div>;
}

/** Shows the new position at once; when `onChange` returns a promise, the real value takes over as soon as it settles. */
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => unknown; label?: string }) {
  const [want, setWant] = useState<boolean | null>(null); const n = useRef(0); const shown = want ?? on;
  const tap = () => { const v = !shown; const r = onChange(v); if (r instanceof Promise) { const id = ++n.current; setWant(v); r.catch(() => {}).then(() => { if (id === n.current) setWant(null); }); } };
  return <button type="button" className={`toggle ${shown ? 'on' : ''}`} role="switch" aria-checked={shown} aria-label={label} onClick={tap} />;
}
/** Form button that waits for photos still being sent. */
export function SaveButton({ busy, children, onClick, className = 'btn block' }: { busy: boolean; children: ReactNode; onClick?: () => void; className?: string }) {
  const up = useUploading(); return <button type={onClick ? 'button' : 'submit'} className={className} disabled={busy || up} onClick={onClick}>{up ? 'ننتظر رفع الصورة…' : busy ? 'جارٍ الحفظ…' : children}</button>;
}
/** Start of the current day; moves on by itself after midnight while the page stays open. */
export function useToday() { const now = () => new Date().setHours(0, 0, 0, 0); const [d, set] = useState(now); useEffect(() => { const t = setInterval(() => set(now()), 20_000); return () => clearInterval(t); }, []); return d; }

export function ImageUpload({ value, onChange, label = 'ارفع صورة', ratio = 'auto', max = 1000, enhance = false, moving = false }: { value: string; onChange: (v: string) => void; label?: string; ratio?: string; max?: number; enhance?: boolean; /** Keep a moving picture (GIF) as it is: resizing would freeze it. */ moving?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [fixing, setFixing] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Shrinks in the browser, then stores the file on the server; the form keeps only its address. */
  const send = (read: () => Promise<string>) => trackUpload(async () => { setBusy(true); try { const data = await read().catch(() => { throw new Error('تعذّر قراءة الصورة'); }); onChange(await uploadImage(data)); } catch (e) { toast((e as Error).message || 'تعذّر رفع الصورة', 'bad'); } setBusy(false); });
  return (
    <>
    <div className="upload" style={{ aspectRatio: value ? undefined : ratio }} onClick={() => ref.current?.click()}>
      {value ? <img src={img(value)} alt="" /> : <div><Camera size={28} /><div className="small">{label}</div></div>}
      {busy && <div className="up-busy">جارٍ الرفع…</div>}
      <input ref={ref} type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; if (moving && f.type === 'image/gif') { if (f.size > 5_000_000) return toast('الصورة المتحركة أكبر من 5MB. استعمل فيديو قصيراً بدلاً منها', 'bad'); return void (await send(() => rawDataUrl(f))); } await send(() => fileToDataUrl(f, max));
      }} />
      {value && <button type="button" className="btn sm danger" style={{ position: 'absolute', top: 8, insetInlineStart: 8 }} onClick={(e) => { e.stopPropagation(); onChange(''); }}>إزالة</button>}
      {value && enhance && <button type="button" className="btn sm" style={{ position: 'absolute', top: 8, insetInlineEnd: 8 }} onClick={(e) => { e.stopPropagation(); setFixing(true); }}>✨ تحسين</button>}
    </div>
    {fixing && <EnhanceModal src={img(value)} onApply={(d) => send(async () => d)} onClose={() => setFixing(false)} />}
    </>
  );
}

export function Empty({ icon, text, children }: { icon?: ReactNode; text: string; children?: ReactNode }) {
  return <div className="empty">{icon && <div className="ico">{icon}</div>}<div>{text}</div>{children && <div style={{ marginTop: 12 }}>{children}</div>}</div>;
}

export const OrderBadge = ({ o }: { o: Order }) => { const [label, tone] = orderState(o); return <span className={`badge ${tone}`}>{label}</span>; };
/** A picture only its owner may see: read with the session, never through a public address. */
export function PrivateImage({ path, alt }: { path: string; alt: string }) {
  const [src, setSrc] = useState(''); const [bad, setBad] = useState(false);
  useEffect(() => { let on = true, url = ''; fileUrl(path).then((u) => { url = u; if (on) setSrc(u); else URL.revokeObjectURL(u); }).catch(() => on && setBad(true)); return () => { on = false; if (url) URL.revokeObjectURL(url); }; }, [path]);
  return bad ? <div className="small muted">تعذّر عرض الصورة</div> : src ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={alt} style={{ maxWidth: '100%', maxHeight: 420, borderRadius: 14, display: 'block' }} /></a> : <div className="skel" />;
}
export const StatusBadge = ({ s }: { s: string }) => <span className={`badge ${STATUS_TONE[s] || ''}`}>{STATUS_LABEL[s] || s}</span>;

export function Stat({ icon, label, value, sub }: { icon: ReactNode; label: string; value: ReactNode; sub?: string }) {
  return <div className="stat"><div className="ic">{icon}</div><div><b>{value}</b><span className="muted small">{label}</span>{sub && <div className="hint">{sub}</div>}</div></div>;
}

export function Stars({ value, count }: { value: number; count?: number }) {
  return <span className="stars"><Star size={15} fill="currentColor" />{value ? value.toFixed(1) : 'جديد'}{count ? <span className="muted small" style={{ fontWeight: 500 }}>({count})</span> : null}</span>;
}

export function Bars({ data }: { data: { label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return <div className="bars">{data.map((d) => <div className="b" key={d.label}><span>{d.value ? Math.round(d.value).toLocaleString('en-US') : ''}</span><i style={{ height: `${(d.value / max) * 100}%` }} /><span>{d.label}</span></div>)}</div>;
}

export function Logo({ src, name, size, color }: { src: string; name: string; size?: 'lg'; color?: string }) {
  return <div className={`logo ${size || ''}`} style={color ? { background: color } : undefined}>{src ? <img src={img(src)} alt={name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : name.trim().charAt(0)}</div>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; n?: number }[]; value: T; onChange: (v: T) => void }) {
  return <div className="tabs">{tabs.map((t) => <button key={t.id} className={`tab ${value === t.id ? 'on' : ''}`} onClick={() => onChange(t.id)}>{t.label}{t.n ? <span className="n">{t.n}</span> : null}</button>)}</div>;
}

export function ConfirmButton({ children, onConfirm, message = 'هل أنت متأكد؟', className = 'btn sm danger', label }: { children: ReactNode; onConfirm: () => void; message?: string; className?: string; label?: string }) {
  return <button type="button" aria-label={label} className={className} onClick={() => window.confirm(message) && onConfirm()}>{children}</button>;
}

/** Always-visible connection state: nothing is shown while everything works. */
export function ConnectionBar() {
  const c = useConnection(); const [show, setShow] = useState(false); const was = useRef(c); const [back, setBack] = useState(false);
  useEffect(() => { if (c === 'online') { setShow(false); if (was.current !== 'online' && show) { setBack(true); const t = setTimeout(() => setBack(false), 2000); was.current = c; return () => clearTimeout(t); } was.current = c; return; } was.current = c; const t = setTimeout(() => setShow(true), 1200); return () => clearTimeout(t); }, [c]); // eslint-disable-line
  if (back) return <div className="conn ok" role="status">عاد الاتصال ✓</div>;
  if (!show) return null;
  return <div className="conn" role="status"><WifiOff size={15} />{c === 'offline' ? 'لا يوجد إنترنت — تُعرض آخر بيانات محفوظة' : 'الاتصال ضعيف، نعيد المحاولة…'}</div>;
}
/** Never a white screen: a crash shows a readable message and a way back. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  render() { return this.state.err ? <div className="login-wrap"><div className="card center"><h3>حدث خطأ غير متوقع</h3><p className="muted small" dir="ltr">{this.state.err.message}</p><button className="btn" onClick={() => location.reload()}>إعادة فتح التطبيق</button></div></div> : this.props.children; }
}
/** Loading / error / empty states for a server query. */
export function QueryState({ q, skeleton = 3 }: { q: { data: unknown; error: { message: string } | null; loading: boolean; refetch: () => void }; skeleton?: number }) {
  if (q.data) return null;
  if (q.error) return <Empty icon={<WifiOff size={34} />} text={q.error.message}><button className="btn sm" onClick={q.refetch}>إعادة المحاولة</button></Empty>;
  return <div className="col" aria-busy="true">{Array.from({ length: skeleton }).map((_, i) => <div key={i} className="skel" />)}</div>;
}
/** `run`: one action at a time (saving a form). `queue`: quick taps on switches and lists, all carried out in order. */
export function useAction() {
  const toast = useToast(); const [busy, setBusy] = useState(false); const lock = useRef(false); const waiting = useRef(0); const tail = useRef<Promise<unknown>>(Promise.resolve());
  const exec = async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => { try { const r = await fn(); if (ok) toast(ok, 'ok'); return r; } catch (e) { toast((e as Error).message || 'حدث خطأ', 'bad'); return undefined; } };
  const run = async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => { if (lock.current) { toast('لحظة، ننهي العملية السابقة'); return undefined; } lock.current = true; setBusy(true); try { await tail.current; return await exec(fn, ok); } finally { lock.current = false; setBusy(waiting.current > 0); } };
  const queue = <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => { waiting.current++; setBusy(true); const p = tail.current.then(() => exec(fn, ok)); tail.current = p.then(() => { waiting.current--; if (!waiting.current && !lock.current) setBusy(false); }); return p; };
  return { run, queue, busy };
}
/** Drag-and-drop list for touch and mouse, with arrow buttons for keyboards. The new order stays on screen until `onChange` finishes. */
export function SortableList<T extends { id: string }>({ items, onChange, render }: { items: T[]; onChange: (next: T[]) => unknown; render: (item: T) => ReactNode }) {
  const [order, setOrder] = useState<string[] | null>(null); const [drag, setDrag] = useState(''); const box = useRef<HTMLDivElement>(null); const n = useRef(0);
  const at = order && new Map(order.map((id, i) => [id, i])); const list = at ? [...items].sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9)) : items; // only the order is held, so live changes to the rows stay visible
  const commit = (next: T[]) => { const id = ++n.current; setOrder(next.map((x) => x.id)); Promise.resolve(onChange(next)).catch(() => {}).then(() => { if (id === n.current && !cur.current.drag) setOrder(null); }); };
  const cur = useRef({ drag, list, items, commit }); cur.current = { drag, list, items, commit };
  const move = (i: number, d: number) => { const x = [...list]; const [m] = x.splice(i, 1); x.splice(i + d, 0, m); commit(x); };
  // listening on the window: the dragged row moves inside the page, and the browser then stops sending its events to the handle
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => { if (!box.current) return; const ids = cur.current.list.map((x) => x.id); const rows = [...box.current.children]; const from = ids.indexOf(drag); let to = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; }); if (to < 0) to = rows.length; if (to > from) to--; if (from >= 0 && to !== from) { ids.splice(from, 1); ids.splice(to, 0, drag); setOrder(ids); } };
    const end = (save: boolean) => { const c = cur.current; c.drag = ''; setDrag(''); if (save && c.list.some((x, i) => x.id !== c.items[i]?.id)) c.commit(c.list); else setOrder(null); };
    const up = () => end(true); const cancel = () => end(false);
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); };
  }, [drag]);
  return <div className="col sortable" ref={box}>{list.map((it, i) => <div key={it.id} className={`card flat row sort-row ${drag === it.id ? 'dragging' : ''}`} data-sort={it.id}>
    <button type="button" className="grip" aria-label="اسحب للترتيب" onPointerDown={(e) => { e.preventDefault(); setDrag(it.id); }}><GripVertical size={18} /></button>
    <div className="grow">{render(it)}</div>
    <div className="col" style={{ gap: 2 }}><button type="button" className="mini" disabled={i === 0} onClick={() => move(i, -1)} aria-label="أعلى"><ChevronUp size={14} /></button><button type="button" className="mini" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="أسفل"><ChevronDown size={14} /></button></div>
  </div>)}</div>;
}
export function Pager({ total, limit, offset, onChange }: { total: number; limit: number; offset: number; onChange: (o: number) => void }) {
  if (total <= limit) return null;
  return <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}><button className="btn sm ghost" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>السابق</button><span className="small muted">{offset + 1}–{Math.min(total, offset + limit)} من {total}</span><button className="btn sm ghost" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>التالي</button></div>;
}
