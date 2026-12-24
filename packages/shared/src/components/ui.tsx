import { Children, cloneElement, Component, createContext, isValidElement, useContext, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Camera, ChevronDown, ChevronUp, GripVertical, Star, WifiOff, X } from 'lucide-react';
import { fileToDataUrl, STATUS_LABEL, STATUS_TONE } from '../utils';
import { img, uploadImage, useConfig, useConnection } from '../client';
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
      <div className="toast-wrap">{items.map((i) => <div key={i.id} className={`toast ${i.tone || ''}`}>{i.msg}</div>)}</div>
    </ToastCtx.Provider>
  );
}

export function useMoney() {
  const s = useConfig().settings;
  return (n: number) => `${Math.round(n).toLocaleString('en-US')} ${s.currencySymbol}`;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="إغلاق"><X size={20} /></button></div>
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

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button type="button" className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function ImageUpload({ value, onChange, label = 'ارفع صورة', ratio = 'auto', max = 1000, enhance = false }: { value: string; onChange: (v: string) => void; label?: string; ratio?: string; max?: number; enhance?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [fixing, setFixing] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Shrinks in the browser, then stores the file on the server; the form keeps only its address. */
  const send = async (dataUrl: string) => { setBusy(true); try { onChange(await uploadImage(dataUrl)); } catch (e) { toast((e as Error).message || 'تعذّر رفع الصورة', 'bad'); } setBusy(false); };
  return (
    <>
    <div className="upload" style={{ aspectRatio: value ? undefined : ratio }} onClick={() => ref.current?.click()}>
      {value ? <img src={img(value)} alt="" /> : <div><Camera size={28} /><div className="small">{label}</div></div>}
      {busy && <div className="up-busy">جارٍ الرفع…</div>}
      <input ref={ref} type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        try { await send(await fileToDataUrl(f, max)); } catch { toast('تعذّر قراءة الصورة', 'bad'); }
        e.target.value = '';
      }} />
      {value && <button type="button" className="btn sm danger" style={{ position: 'absolute', top: 8, insetInlineStart: 8 }} onClick={(e) => { e.stopPropagation(); onChange(''); }}>إزالة</button>}
      {value && enhance && <button type="button" className="btn sm" style={{ position: 'absolute', top: 8, insetInlineEnd: 8 }} onClick={(e) => { e.stopPropagation(); setFixing(true); }}>✨ تحسين</button>}
    </div>
    {fixing && <EnhanceModal src={img(value)} onApply={send} onClose={() => setFixing(false)} />}
    </>
  );
}

export function Empty({ icon, text, children }: { icon?: ReactNode; text: string; children?: ReactNode }) {
  return <div className="empty">{icon && <div className="ico">{icon}</div>}<div>{text}</div>{children && <div style={{ marginTop: 12 }}>{children}</div>}</div>;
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
/** Runs a server action once at a time and reports the result. */
export function useAction() {
  const toast = useToast(); const [busy, setBusy] = useState(false); const lock = useRef(false);
  const run = async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => { if (lock.current) return undefined; lock.current = true; setBusy(true); try { const r = await fn(); if (ok) toast(ok, 'ok'); return r; } catch (e) { toast((e as Error).message || 'حدث خطأ', 'bad'); return undefined; } finally { lock.current = false; setBusy(false); } };
  return { run, busy };
}
/** Drag-and-drop list for touch and mouse, with arrow buttons for keyboards. */
export function SortableList<T extends { id: string }>({ items, onChange, render }: { items: T[]; onChange: (next: T[]) => void; render: (item: T) => ReactNode }) {
  const [drag, setDrag] = useState<{ id: string; order: T[] } | null>(null); const box = useRef<HTMLDivElement>(null); const list = drag?.order ?? items;
  const move = (i: number, d: number) => { const n = [...items]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); onChange(n); };
  const onMove = (e: React.PointerEvent) => { if (!drag) return; const rows = [...box.current!.children] as HTMLElement[]; const from = drag.order.findIndex((x) => x.id === drag.id); let to = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; }); if (to < 0) to = rows.length; if (to > from) to--; if (to !== from) { const n = [...drag.order]; const [x] = n.splice(from, 1); n.splice(to, 0, x); setDrag({ ...drag, order: n }); } };
  const end = () => { if (drag) { if (drag.order.some((x, i) => x.id !== items[i]?.id)) onChange(drag.order); setDrag(null); } };
  return <div className="col sortable" ref={box}>{list.map((it, i) => <div key={it.id} className={`card flat row sort-row ${drag?.id === it.id ? 'dragging' : ''}`} data-sort={it.id}>
    <button type="button" className="grip" aria-label="اسحب للترتيب" onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ id: it.id, order: items }); }} onPointerMove={onMove} onPointerUp={end} onPointerCancel={() => setDrag(null)}><GripVertical size={18} /></button>
    <div className="grow">{render(it)}</div>
    <div className="col" style={{ gap: 2 }}><button type="button" className="mini" disabled={i === 0} onClick={() => move(i, -1)} aria-label="أعلى"><ChevronUp size={14} /></button><button type="button" className="mini" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="أسفل"><ChevronDown size={14} /></button></div>
  </div>)}</div>;
}
export function Pager({ total, limit, offset, onChange }: { total: number; limit: number; offset: number; onChange: (o: number) => void }) {
  if (total <= limit) return null;
  return <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}><button className="btn sm ghost" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>السابق</button><span className="small muted">{offset + 1}–{Math.min(total, offset + limit)} من {total}</span><button className="btn sm ghost" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>التالي</button></div>;
}
