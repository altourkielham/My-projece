import { ArrowDown, ArrowUp, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ConfirmButton, Empty, Field, ImageUpload, Modal, Tabs, Toggle, useToast } from '@shared/components/ui';
import { A, useDB } from '@shared/store';
import type { Ad } from '@shared/types';
import { adActive, uid } from '@shared/utils';

const MAX_VIDEO = 3 * 1024 * 1024; // keeps the demo database small; production uses file storage

function AdForm({ initial, onClose }: { initial: Ad | null; onClose: () => void }) {
  const db = useDB(); const toast = useToast();
  const [a, setA] = useState<Ad>(initial || { id: uid('ad'), title: '', subtitle: '', mediaType: 'image', media: '', showText: true, link: { type: 'none', vendorId: '', url: '' }, active: true, startsAt: '', endsAt: '', order: db.ads.length });
  const set = <K extends keyof Ad>(k: K, v: Ad[K]) => setA((x) => ({ ...x, [k]: v }));
  const pickVideo = (f?: File) => {
    if (!f) return;
    if (f.size > MAX_VIDEO) return toast('الفيديو أكبر من 3MB في النسخة التجريبية. استخدم رابطاً مباشراً (https) أو فيديو أصغر.', 'bad');
    const fr = new FileReader(); fr.onload = () => set('media', fr.result as string); fr.readAsDataURL(f);
  };
  const save = () => {
    if (!a.media && !a.title.trim()) return toast('أضف صورة/فيديو أو عنواناً على الأقل', 'bad');
    if (a.startsAt && a.endsAt && a.endsAt < a.startsAt) return toast('تاريخ الانتهاء قبل البداية', 'bad');
    A.upsert('ads', a, 'إعلان'); toast('تم الحفظ', 'ok'); onClose();
  };
  return (
    <Modal title={initial ? 'تعديل إعلان' : 'إعلان جديد'} onClose={onClose} wide>
      <Tabs value={a.mediaType} onChange={(v) => setA({ ...a, mediaType: v, media: '' })} tabs={[{ id: 'image', label: 'صورة' }, { id: 'video', label: 'فيديو' }]} />
      {a.mediaType === 'image'
        ? <Field label="صورة الإعلان" hint="يفضّل نسبة عريضة 16:7 (مثال 1600×700)"><ImageUpload value={a.media} onChange={(v) => set('media', v)} ratio="16/7" /></Field>
        : <Field label="الفيديو" hint="رابط مباشر https لملف mp4، أو ارفع ملفاً حتى 3MB. يعمل صامتاً وبتكرار.">
            <input className="input" dir="ltr" placeholder="https://…/video.mp4" value={a.media.startsWith('data:') ? '' : a.media} onChange={(e) => set('media', e.target.value.trim())} />
            <input type="file" accept="video/*" style={{ marginTop: 8 }} onChange={(e) => pickVideo(e.target.files?.[0])} />
            {a.media && <video src={a.media} muted loop autoPlay playsInline style={{ width: '100%', borderRadius: 14, marginTop: 8, maxHeight: 220 }} />}
          </Field>}
      <Field label="العنوان (يظهر على الإعلان ويُستخدم للتنظيم)"><input className="input" value={a.title} onChange={(e) => set('title', e.target.value)} /></Field>
      <Field label="نص فرعي"><input className="input" value={a.subtitle} onChange={(e) => set('subtitle', e.target.value)} /></Field>
      <div className="row between" style={{ marginBottom: 12 }}><span>إظهار النص فوق الصورة/الفيديو</span><Toggle on={a.showText} onChange={(v) => set('showText', v)} /></div>
      <Field label="عند الضغط على الإعلان">
        <select className="input" value={a.link.type} onChange={(e) => set('link', { ...a.link, type: e.target.value as Ad['link']['type'] })}>
          <option value="none">لا شيء</option><option value="vendor">فتح مطعم / متجر</option><option value="url">فتح رابط خارجي</option>
        </select>
      </Field>
      {a.link.type === 'vendor' && <Field label="الشريك"><select className="input" value={a.link.vendorId} onChange={(e) => set('link', { ...a.link, vendorId: e.target.value })}><option value="">اختر…</option>{db.restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>}
      {a.link.type === 'url' && <Field label="الرابط"><input className="input" dir="ltr" placeholder="https://" value={a.link.url} onChange={(e) => set('link', { ...a.link, url: e.target.value.trim() })} /></Field>}
      <div className="grid g2"><Field label="يبدأ في (اختياري)"><input className="input" type="date" value={a.startsAt} onChange={(e) => set('startsAt', e.target.value)} /></Field><Field label="ينتهي في (اختياري)"><input className="input" type="date" value={a.endsAt} onChange={(e) => set('endsAt', e.target.value)} /></Field></div>
      <div className="row between" style={{ marginBottom: 14 }}><span>مفعّل</span><Toggle on={a.active} onChange={(v) => set('active', v)} /></div>
      <button className="btn block" onClick={save}>حفظ الإعلان</button>
    </Modal>
  );
}

export function AdminAds() {
  const db = useDB(); const [edit, setEdit] = useState<Ad | 'new' | null>(null);
  const ads = [...db.ads].sort((a, b) => a.order - b.order);
  const move = (a: Ad, d: -1 | 1) => { const o = ads[ads.indexOf(a) + d]; if (!o) return; A.upsert('ads', { ...a, order: o.order }, 'ترتيب إعلان'); A.upsert('ads', { ...o, order: a.order }, 'ترتيب إعلان'); };
  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 12 }}><h2>الإعلانات</h2><button className="btn" onClick={() => setEdit('new')}><Plus size={18} />إعلان جديد</button></div>
      <p className="muted small" style={{ marginTop: 0 }}>تظهر في شريط الإعلانات أعلى الشاشة الرئيسية للعميل بالترتيب أدناه. ضع صورة أو فيديو، وحدّد وجهة الضغط (مطعم، متجر، رابط) وفترة العرض.</p>
      <div className="col">{ads.map((a) => (
        <div key={a.id} className="card flat row">
          <div style={{ width: 120, aspectRatio: '16/7', borderRadius: 10, overflow: 'hidden', background: 'linear-gradient(120deg, var(--dark), var(--brand))', flex: 'none' }}>
            {a.media && (a.mediaType === 'video' ? <video src={a.media} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <img src={a.media} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />)}
          </div>
          <div className="grow"><b>{a.title || '(بدون عنوان)'}</b> <span className="badge">{a.mediaType === 'video' ? 'فيديو' : 'صورة'}</span>
            <div className="muted small">{a.link.type === 'vendor' ? `يفتح: ${db.restaurants.find((r) => r.id === a.link.vendorId)?.name || '—'}` : a.link.type === 'url' ? 'رابط خارجي' : 'بدون رابط'}{(a.startsAt || a.endsAt) && ` • ${a.startsAt || '…'} → ${a.endsAt || '…'}`}</div>
            <span className={`badge ${adActive(a) ? 'ok' : ''}`}>{adActive(a) ? 'ظاهر الآن' : a.active ? 'مجدول' : 'متوقف'}</span></div>
          <Toggle on={a.active} onChange={(v) => A.upsert('ads', { ...a, active: v }, 'إعلان')} />
          <button className="icon-btn" onClick={() => move(a, -1)} aria-label="أعلى"><ArrowUp size={16} /></button><button className="icon-btn" onClick={() => move(a, 1)} aria-label="أسفل"><ArrowDown size={16} /></button>
          <button className="icon-btn" onClick={() => setEdit(a)} aria-label="تعديل"><Pencil size={16} /></button>
          <ConfirmButton className="icon-btn" message="حذف الإعلان؟" onConfirm={() => A.remove('ads', a.id, 'إعلان')}><Trash2 size={16} /></ConfirmButton>
        </div>))}
        {!ads.length && <Empty icon={<Megaphone size={36} />} text="لا توجد إعلانات. أضف أول إعلان ليظهر في الشاشة الرئيسية." />}
      </div>
      {edit && <AdForm initial={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}
