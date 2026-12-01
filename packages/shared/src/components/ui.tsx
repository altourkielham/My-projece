import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, Star, X } from 'lucide-react';
import { fileToDataUrl, STATUS_LABEL, STATUS_TONE } from '../utils';
import { useDB } from '../store';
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
  const s = useDB().settings;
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
  return <div className="field"><label>{label}</label>{children}{hint && <span className="hint">{hint}</span>}</div>;
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button type="button" className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function ImageUpload({ value, onChange, label = 'ارفع صورة', ratio = 'auto', max = 1600, enhance = false }: { value: string; onChange: (v: string) => void; label?: string; ratio?: string; max?: number; enhance?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [fixing, setFixing] = useState(false);
  return (
    <>
    <div className="upload" style={{ aspectRatio: value ? undefined : ratio }} onClick={() => ref.current?.click()}>
      {value ? <img src={value} alt="" /> : <div><Camera size={28} /><div className="small">{label}</div></div>}
      <input ref={ref} type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        try { onChange(await fileToDataUrl(f, max)); } catch { toast('تعذّر قراءة الصورة', 'bad'); }
        e.target.value = '';
      }} />
      {value && <button type="button" className="btn sm danger" style={{ position: 'absolute', top: 8, insetInlineStart: 8 }} onClick={(e) => { e.stopPropagation(); onChange(''); }}>إزالة</button>}
      {value && enhance && <button type="button" className="btn sm" style={{ position: 'absolute', top: 8, insetInlineEnd: 8 }} onClick={(e) => { e.stopPropagation(); setFixing(true); }}>✨ تحسين</button>}
    </div>
    {fixing && <EnhanceModal src={value} onApply={onChange} onClose={() => setFixing(false)} />}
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
  return <div className={`logo ${size || ''}`} style={color ? { background: color } : undefined}>{src ? <img src={src} alt={name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : name.trim().charAt(0)}</div>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; n?: number }[]; value: T; onChange: (v: T) => void }) {
  return <div className="tabs">{tabs.map((t) => <button key={t.id} className={`tab ${value === t.id ? 'on' : ''}`} onClick={() => onChange(t.id)}>{t.label}{t.n ? <span className="n">{t.n}</span> : null}</button>)}</div>;
}

export function ConfirmButton({ children, onConfirm, message = 'هل أنت متأكد؟', className = 'btn sm danger' }: { children: ReactNode; onConfirm: () => void; message?: string; className?: string }) {
  return <button className={className} onClick={() => window.confirm(message) && onConfirm()}>{children}</button>;
}
