import { Camera, Download, ImagePlus, Sparkles, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { EnhanceModal } from '@shared/components/Enhancer';
import { Empty, useToast } from '@shared/components/ui';
import { DEFAULT_ENHANCE, enhanceImage } from '@shared/imageEnhance';
import { api, errText, uploadImage } from '@shared/client';
import { fileToDataUrl, uid } from '@shared/utils';
import { useMe } from '../ctx';

interface Item { id: string; original: string; result: string; busy: boolean; productId: string; as: 'main' | 'extra'; label: string }

/** Photo studio: take or pick many photos, clean them automatically (white background, sharper, higher resolution) and attach them to products. */
export default function Studio() {
  const { me, q: mq } = useMe(); const toast = useToast(); const [saving, setSaving] = useState('');
  const products = me.products;
  const [items, setItems] = useState<Item[]>([]);
  const [fix, setFix] = useState<string | null>(null);
  const q = useRef(Promise.resolve());
  const patch = (id: string, p: Partial<Item>) => setItems((a) => a.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const add = async (files: File[]) => {
    for (const f of files) {
      const id = uid('st'); let original: string; try { original = await fileToDataUrl(f, 1600, .9); } catch { toast(`تعذّر فتح «${f.name}»، تابعنا بقية الصور`, 'bad'); continue; }
      setItems((a) => [{ id, original, result: '', busy: true, productId: '', as: 'main', label: '' }, ...a]);
      // process one at a time so the phone stays responsive
      q.current = q.current.then(() => enhanceImage(original, DEFAULT_ENHANCE).then((result) => patch(id, { result, busy: false })).catch(() => { patch(id, { busy: false }); toast('تعذّرت معالجة صورة', 'bad'); }));
    }
  };
  const save = async (it: Item) => {
    const p = products.find((x) => x.id === it.productId); if (!p) return toast('اختر المنتج أولاً', 'bad');
    setSaving(it.id);
    try { const src = await uploadImage(it.result || it.original); await api('PUT', `/api/partner/products/${p.id}`, it.as === 'main' ? { image: src } : { gallery: [...p.gallery, { id: uid('img'), src, label: it.label.trim() }] }); await mq.refetch(); toast(it.as === 'main' ? 'عُيّنت كصورة رئيسية' : 'أُضيفت للمنتج', 'ok'); setItems((a) => a.filter((x) => x.id !== it.id)); } catch (e) { toast(errText(e), 'bad'); }
    setSaving('');
  };
  const fixing = items.find((x) => x.id === fix);
  return (
    <>
      <h2 style={{ marginBottom: 4 }}>استوديو الصور</h2>
      <p className="muted small" style={{ marginTop: 0 }}>صوّر المنتجات بالجوال أو اختر صوراً، والاستوديو ينظّفها تلقائياً: خلفية بيضاء، ألوان أوضح، دقة أعلى. ثم اربطها بالمنتج، وأضف أكثر من صورة (مثل الواجهة العربية والإنكليزية للدواء).</p>
      <div className="row wrap" style={{ marginBottom: 14 }}>
        <label className="btn" style={{ cursor: 'pointer' }}><Camera size={18} />التقاط بالكاميرا<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} /></label>
        <label className="btn ghost" style={{ cursor: 'pointer' }}><ImagePlus size={18} />اختيار صور<input type="file" accept="image/*" multiple hidden onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} /></label>
      </div>
      {items.length === 0 && <Empty icon={<Sparkles size={36} />} text="لم تُضف صوراً بعد. صوّر منتجاً على سطح سادة وبإضاءة جيدة للحصول على أفضل نتيجة." />}
      <div className="grid g2">{items.map((it) => (
        <div key={it.id} className="card col">
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div><div className="hint">قبل</div><img src={it.original} alt="" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 12 }} /></div>
            <div><div className="hint">بعد</div><div style={{ aspectRatio: '1', borderRadius: 12, background: '#fff', border: '1px solid var(--border)', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>{it.result ? <img src={it.result} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <span className="muted small">{it.busy ? 'جارٍ المعالجة…' : '—'}</span>}</div></div>
          </div>
          <select className="input" value={it.productId} onChange={(e) => patch(it.id, { productId: e.target.value })}><option value="">اربط بمنتج…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <div className="row"><label className="row small"><input type="radio" checked={it.as === 'main'} onChange={() => patch(it.id, { as: 'main' })} />صورة رئيسية</label><label className="row small"><input type="radio" checked={it.as === 'extra'} onChange={() => patch(it.id, { as: 'extra' })} />صورة إضافية</label></div>
          {it.as === 'extra' && <input className="input" list="st-labels" placeholder="وصف الصورة (مثال: الواجهة العربية)" value={it.label} onChange={(e) => patch(it.id, { label: e.target.value })} />}
          <div className="row wrap">
            <button className="btn grow" disabled={it.busy || !!saving} onClick={() => save(it)}>{saving === it.id ? 'جارٍ الرفع…' : 'حفظ في المنتج'}</button>
            <button className="btn ghost sm" onClick={() => setFix(it.id)}><Sparkles size={14} />خيارات</button>
            {it.result && <a className="btn ghost sm" href={it.result} download="photo.jpg"><Download size={14} /></a>}
            <button className="icon-btn" disabled={saving === it.id} onClick={() => setItems((a) => a.filter((x) => x.id !== it.id))} aria-label="حذف"><Trash2 size={16} /></button>
          </div>
        </div>))}</div>
      <datalist id="st-labels"><option value="الواجهة العربية" /><option value="الواجهة الإنكليزية" /><option value="الخلف" /><option value="المكونات" /></datalist>
      {fixing && <EnhanceModal src={fixing.original} onApply={(u) => patch(fixing.id, { result: u })} onClose={() => setFix(null)} />}
    </>
  );
}
