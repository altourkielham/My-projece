import { useState, useSyncExternalStore } from 'react';
import { MapPin, Trash2 } from 'lucide-react';
import { A, useSessionUser } from '@shared/store';
import { Field, Modal } from '@shared/components/ui';

const KEY = 'mrp.address';
const subs = new Set<() => void>();
const get = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
export const setAddress = (v: string) => { try { localStorage.setItem(KEY, v); } catch { /* */ } subs.forEach((s) => s()); };
export const useAddress = () => useSyncExternalStore((l) => { subs.add(l); return () => subs.delete(l); }, get);

export function AddressModal({ onClose }: { onClose: () => void }) {
  const user = useSessionUser();
  const current = useAddress();
  const [text, setText] = useState('');
  const [label, setLabel] = useState('المنزل');
  const [save, setSave] = useState(true);
  const useIt = (t: string) => { setAddress(t); onClose(); };
  const locate = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((p) => setText((t) => t || `موقعي الحالي (${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)})`));
  };
  return (
    <Modal title="عنوان التوصيل" onClose={onClose}>
      {user?.addresses.map((a) => (
        <div key={a.id} className={`opt ${current === a.text ? 'on' : ''}`} onClick={() => useIt(a.text)}>
          <MapPin size={18} /><div className="grow"><b>{a.label}</b><div className="small muted">{a.text}</div></div>
          <button className="icon-btn" onClick={(e) => { e.stopPropagation(); A.removeAddress(a.id); }} aria-label="حذف"><Trash2 size={16} /></button>
        </div>
      ))}
      <hr />
      <Field label="عنوان جديد" hint="المحافظة، المنطقة، الشارع، أقرب معلم"><textarea className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="اكتب العنوان بالتفصيل" /></Field>
      <button className="btn ghost sm" onClick={locate} style={{ marginBottom: 12 }}><MapPin size={16} />استخدم موقعي الحالي</button>
      {user && (
        <div className="row" style={{ marginBottom: 12 }}>
          <input className="input" style={{ maxWidth: 140 }} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="تسمية" />
          <label className="row small"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />حفظ في عناويني</label>
        </div>
      )}
      <button className="btn block" disabled={!text.trim()} onClick={() => { if (user && save) A.saveAddress(label || 'عنوان', text.trim()); useIt(text.trim()); }}>اعتماد العنوان</button>
    </Modal>
  );
}
