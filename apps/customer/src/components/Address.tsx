import { useState, useSyncExternalStore } from 'react';
import { MapPin, Pencil, Trash2 } from 'lucide-react';
import { api, mergedInto, onSession, storage, useQuery, useUser } from '@shared/client';
import { Field, Modal, useAction, useToast } from '@shared/components/ui';
import { geo } from '@shared/utils';

export interface Addr { text: string; lat?: number | null; lng?: number | null }
let cur: Addr | null | undefined; const subs = new Set<() => void>(); const get = () => (cur === undefined ? (cur = storage.get<Addr | null>('address', null)) : cur);
export const setAddress = (a: Addr | null) => { cur = a; storage.set('address', a); subs.forEach((s) => s()); };
onSession((before, after) => { if (before && before.id !== after?.id && !(after && mergedInto(before.id) === after.id)) { setAddress(null); storage.del('zone'); } }); // the next person on this phone must not see it
export const useAddress = () => useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, get);

export function AddressModal({ onClose }: { onClose: () => void }) {
  const user = useUser(); const current = useAddress(); const toast = useToast(); const { run, busy } = useAction(); const q = useQuery<{ addresses: (Addr & { id: string; label: string })[] }>(user ? '/api/me/addresses' : null);
  const [text, setText] = useState(''); const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null); const [label, setLabel] = useState('المنزل'); const [save, setSave] = useState(true); const [edit, setEdit] = useState<(Addr & { id: string }) | null>(null);
  const start = (a: Addr & { id: string; label: string }) => { setEdit(a); setText(a.text); setLabel(a.label); setPos(a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : null); document.getElementById('address-text')?.focus(); }; const stop = () => { setEdit(null); setText(''); setLabel('المنزل'); setPos(null); };
  const useIt = (a: Addr) => { setAddress(a); onClose(); };
  const locate = () => geo ? geo.getCurrentPosition((p) => { setPos({ lat: p.coords.latitude, lng: p.coords.longitude }); toast('حُدّد موقعك، أكمل وصف العنوان', 'ok'); }, () => toast('لم نتمكن من تحديد الموقع. اكتب العنوان يدوياً.', 'bad'), { timeout: 10_000 }) : toast('المتصفح لا يدعم تحديد الموقع', 'bad');
  return (
    <Modal title="عنوان التوصيل" onClose={onClose}>
      {q.data?.addresses.map((a) => <div key={a.id} className={`opt ${current?.text === a.text ? 'on' : ''}`} role="button" tabIndex={0} aria-label={`${a.label}: ${a.text}`} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); useIt({ text: a.text, lat: a.lat, lng: a.lng }); } }} onClick={() => useIt({ text: a.text, lat: a.lat, lng: a.lng })}><MapPin size={18} /><div className="grow"><b>{a.label}</b><div className="small muted">{a.text}</div></div><button className="icon-btn" onClick={(e) => { e.stopPropagation(); start(a); }} aria-label={`تعديل ${a.label}`}><Pencil size={16} /></button><button className="icon-btn" onClick={(e) => { e.stopPropagation(); run(async () => { await api('DELETE', `/api/me/addresses/${a.id}`); if (edit?.id === a.id) stop(); await q.refetch(); }); }} aria-label={`حذف ${a.label}`}><Trash2 size={16} /></button></div>)}
      <Field label={edit ? 'تعديل العنوان' : 'عنوان جديد'} hint="المحافظة، المنطقة، الشارع، البناء، أقرب معلم"><textarea id="address-text" className="input" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} placeholder="اكتب العنوان بالتفصيل" /></Field>
      <button className="btn ghost sm" onClick={locate} style={{ marginBottom: 12 }}><MapPin size={16} />{pos ? 'حُدّد الموقع ✓' : 'أضف موقعي على الخريطة'}</button>
      {user && <div className="row" style={{ marginBottom: 12 }}><input className="input" style={{ maxWidth: 140 }} value={label} aria-label="تسمية العنوان" onChange={(e) => setLabel(e.target.value)} />{!edit && <label className="row small"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />حفظ في عناويني</label>}</div>}
      {edit && <div className="row"><button className="btn grow" disabled={text.trim().length < 3 || busy} onClick={() => run(async () => { const a = { text: text.trim(), lat: pos?.lat ?? null, lng: pos?.lng ?? null }; await api('PUT', `/api/me/addresses/${edit.id}`, { label: label.trim() || 'عنوان', ...a }); if (current?.text === edit.text) setAddress(a); stop(); await q.refetch(); }, 'عُدّل العنوان')}>حفظ التعديل</button><button className="btn line" onClick={stop}>تراجع</button></div>}
      {!edit && <button className="btn block" disabled={text.trim().length < 3 || busy} onClick={() => run(async () => { const a = { text: text.trim(), ...pos }; if (user && save) await api('POST', '/api/me/addresses', { label: label || 'عنوان', ...a }).catch(() => { /* still usable for this order */ }); useIt(a); })}>اعتماد العنوان</button>}
    </Modal>
  );
}
