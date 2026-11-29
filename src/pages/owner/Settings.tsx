import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ConfirmButton, Empty, Field, ImageUpload, Modal, Toggle, useMoney, useToast } from '../../components/ui';
import { A, getDB, useDB } from '../../store';
import type { Coupon, Offer } from '../../types';
import { DAYS, uid } from '../../utils';
import { useOwnerRestaurant } from './OwnerLayout';

export function OfferForm({ initial, restaurantId, onClose }: { initial: Offer | null; restaurantId: string | null; onClose: () => void }) {
  const [o, setO] = useState<Offer>(initial || { id: uid('offer'), restaurantId, title: '', description: '', image: '', active: true, endsAt: '' });
  const toast = useToast();
  return (
    <Modal title={initial ? 'تعديل عرض' : 'عرض جديد'} onClose={onClose}>
      <Field label="العنوان"><input className="input" value={o.title} onChange={(e) => setO({ ...o, title: e.target.value })} /></Field>
      <Field label="الوصف"><textarea className="input" value={o.description} onChange={(e) => setO({ ...o, description: e.target.value })} /></Field>
      <Field label="صورة العرض"><ImageUpload value={o.image} onChange={(v) => setO({ ...o, image: v })} ratio="16/9" /></Field>
      <Field label="تاريخ الانتهاء (اختياري)"><input className="input" type="date" value={o.endsAt} onChange={(e) => setO({ ...o, endsAt: e.target.value })} /></Field>
      <div className="row between" style={{ marginBottom: 12 }}><span>مفعّل</span><Toggle on={o.active} onChange={(v) => setO({ ...o, active: v })} /></div>
      <button className="btn block" onClick={() => { if (!o.title.trim()) return toast('العنوان مطلوب', 'bad'); A.upsert('offers', o, 'عرض'); onClose(); }}>حفظ</button>
    </Modal>
  );
}

export function CouponForm({ initial, restaurantId, onClose }: { initial: Coupon | null; restaurantId: string | null; onClose: () => void }) {
  const [c, setC] = useState<Coupon>(initial || { id: uid('cp'), code: '', restaurantId, type: 'percent', value: 10, minOrder: 0, active: true, uses: 0 });
  const toast = useToast(); const db = useDB();
  return (
    <Modal title={initial ? 'تعديل كوبون' : 'كوبون جديد'} onClose={onClose}>
      <Field label="الرمز"><input className="input" dir="ltr" value={c.code} onChange={(e) => setC({ ...c, code: e.target.value.trim() })} /></Field>
      <div className="grid g2">
        <Field label="النوع"><select className="input" value={c.type} onChange={(e) => setC({ ...c, type: e.target.value as Coupon['type'] })}><option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت</option></select></Field>
        <Field label="القيمة"><input className="input" type="number" min={0} value={c.value} onChange={(e) => setC({ ...c, value: +e.target.value })} /></Field>
      </div>
      <Field label="الحد الأدنى للطلب"><input className="input" type="number" min={0} value={c.minOrder} onChange={(e) => setC({ ...c, minOrder: +e.target.value })} /></Field>
      <div className="row between" style={{ marginBottom: 12 }}><span>مفعّل</span><Toggle on={c.active} onChange={(v) => setC({ ...c, active: v })} /></div>
      <button className="btn block" onClick={() => { if (!c.code) return toast('الرمز مطلوب', 'bad'); if (db.coupons.some((x) => x.id !== c.id && x.code.toLowerCase() === c.code.toLowerCase())) return toast('الرمز مستخدم', 'bad'); A.upsert('coupons', c, 'كوبون'); onClose(); }}>حفظ</button>
    </Modal>
  );
}

export function OffersManager({ restaurantId }: { restaurantId: string | null }) {
  const db = useDB(); const money = useMoney();
  const [eo, setEo] = useState<Offer | 'new' | null>(null); const [ec, setEc] = useState<Coupon | 'new' | null>(null);
  const offers = db.offers.filter((o) => o.restaurantId === restaurantId);
  const coupons = db.coupons.filter((c) => c.restaurantId === restaurantId);
  return (
    <>
      <div className="row between"><h3>العروض</h3><button className="btn sm" onClick={() => setEo('new')}><Plus size={14} />عرض</button></div>
      <div className="col" style={{ margin: '10px 0 22px' }}>{offers.map((o) => <div key={o.id} className="card flat row"><b className="grow">{o.title}</b><span className={`badge ${o.active ? 'ok' : ''}`}>{o.active ? 'مفعّل' : 'متوقف'}</span><button className="icon-btn" onClick={() => setEo(o)}><Pencil size={16} /></button><ConfirmButton className="icon-btn" onConfirm={() => A.remove('offers', o.id, 'عرض')}><Trash2 size={16} /></ConfirmButton></div>)}{!offers.length && <Empty text="لا توجد عروض" />}</div>
      <div className="row between"><h3>كوبونات الخصم</h3><button className="btn sm" onClick={() => setEc('new')}><Plus size={14} />كوبون</button></div>
      <div className="col" style={{ marginTop: 10 }}>{coupons.map((c) => <div key={c.id} className="card flat row"><b dir="ltr">{c.code}</b><span className="grow muted small">{c.type === 'percent' ? `${c.value}%` : money(c.value)} • حد أدنى {money(c.minOrder)} • استُخدم {c.uses}</span><Toggle on={c.active} onChange={(v) => A.upsert('coupons', { ...c, active: v }, 'كوبون')} /><button className="icon-btn" onClick={() => setEc(c)}><Pencil size={16} /></button><ConfirmButton className="icon-btn" onConfirm={() => A.remove('coupons', c.id, 'كوبون')}><Trash2 size={16} /></ConfirmButton></div>)}{!coupons.length && <Empty text="لا توجد كوبونات" />}</div>
      {eo && <OfferForm initial={eo === 'new' ? null : eo} restaurantId={restaurantId} onClose={() => setEo(null)} />}
      {ec && <CouponForm initial={ec === 'new' ? null : ec} restaurantId={restaurantId} onClose={() => setEc(null)} />}
    </>
  );
}

export function OwnerOffers() {
  const r = useOwnerRestaurant()!;
  return <><h2 style={{ marginBottom: 12 }}>العروض والخصومات</h2><OffersManager restaurantId={r.id} /></>;
}

export function HoursEditor({ rid }: { rid: string }) {
  const db = useDB(); const toast = useToast();
  const r = db.restaurants.find((x) => x.id === rid)!;
  const save = (patch: Partial<typeof r>) => A.upsert('restaurants', { ...r, ...patch }, 'بيانات مطعم');
  return (
    <div className="col" style={{ maxWidth: 640 }}>
      <div className="card row between"><div><b>حالة المطعم الآن</b><div className="hint">الإغلاق اليدوي يتجاوز جدول الدوام</div></div><Toggle on={r.manualOpen} onChange={(v) => A.setRestaurantOpen(r.id, v)} label="فتح/إغلاق" /></div>
      <div className="card"><Field label="مدة تجهيز الطلب المتوقعة (دقيقة)"><input className="input" type="number" min={1} value={r.prepMinutes} onChange={(e) => save({ prepMinutes: +e.target.value })} /></Field></div>
      <div className="card">
        <b>أوقات الدوام الأسبوعية</b>
        {r.hours.map((h, i) => (
          <div key={i} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
            <span style={{ width: 80, fontWeight: 700 }}>{DAYS[i]}</span><Toggle on={h.open} onChange={(v) => save({ hours: r.hours.map((x, k) => (k === i ? { ...x, open: v } : x)) })} label={DAYS[i]} />
            {h.open ? <><input className="input" type="time" value={h.from} onChange={(e) => save({ hours: r.hours.map((x, k) => (k === i ? { ...x, from: e.target.value } : x)) })} /><span>إلى</span><input className="input" type="time" value={h.to} onChange={(e) => save({ hours: r.hours.map((x, k) => (k === i ? { ...x, to: e.target.value } : x)) })} /></> : <span className="muted">مغلق</span>}
          </div>
        ))}
        <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => { const h = r.hours[0]; save({ hours: r.hours.map(() => ({ ...h })) }); toast('طُبّق على كل الأيام', 'ok'); }}>تطبيق دوام الأحد على كل الأيام</button>
      </div>
    </div>
  );
}
export function OwnerHours() { const r = useOwnerRestaurant()!; return <><h2 style={{ marginBottom: 12 }}>أوقات العمل</h2><HoursEditor rid={r.id} /></>; }

export function RestaurantProfileForm({ rid, admin }: { rid: string; admin?: boolean }) {
  const db = useDB(); const toast = useToast();
  const base = db.restaurants.find((x) => x.id === rid)!;
  const [r, setR] = useState(base);
  const set = <K extends keyof typeof r>(k: K, v: (typeof r)[K]) => setR((x) => ({ ...x, [k]: v }));
  return (
    <div className="col" style={{ maxWidth: 720 }}>
      <div className="card">
        <div className="grid g2"><Field label="الشعار"><ImageUpload value={r.logo} onChange={(v) => set('logo', v)} ratio="1/1" max={600} /></Field><Field label="صورة الغلاف"><ImageUpload value={r.cover} onChange={(v) => set('cover', v)} ratio="16/9" /></Field></div>
        <Field label="اسم المطعم"><input className="input" value={r.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="الوصف"><textarea className="input" value={r.description} onChange={(e) => set('description', e.target.value)} /></Field>
        <Field label="العنوان"><input className="input" value={r.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="هاتف المطعم"><input className="input" dir="ltr" value={r.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <div className="grid g2"><Field label="اللون الرئيسي"><input className="input" type="color" value={r.color} onChange={(e) => set('color', e.target.value)} /></Field><Field label="اللون الداكن"><input className="input" type="color" value={r.color2} onChange={(e) => set('color2', e.target.value)} /></Field></div>
        <div className="grid g2"><Field label="أجور التوصيل"><input className="input" type="number" min={0} value={r.deliveryFee} onChange={(e) => set('deliveryFee', +e.target.value)} /></Field><Field label="الحد الأدنى للطلب"><input className="input" type="number" min={0} value={r.minOrder} onChange={(e) => set('minOrder', +e.target.value)} /></Field></div>
        {admin && <Field label="طرق الدفع المتاحة لهذا المطعم"><div className="pill-row">{db.paymentMethods.map((m) => <label key={m.id} className="chip row" style={{ gap: 6 }}><input type="checkbox" checked={r.paymentMethodIds.includes(m.id)} onChange={(e) => set('paymentMethodIds', e.target.checked ? [...r.paymentMethodIds, m.id] : r.paymentMethodIds.filter((x) => x !== m.id))} />{m.name}</label>)}</div></Field>}
        <button className="btn block" onClick={() => { if (!r.name.trim()) return toast('الاسم مطلوب', 'bad'); const cur = getDB().restaurants.find((x) => x.id === rid)!; /* merge only editable profile fields so admin-controlled fields (commission, active) are never overwritten */
          const { name, description, address, phone, logo, cover, color, color2, deliveryFee, minOrder, paymentMethodIds } = r;
          A.upsert('restaurants', { ...cur, name, description, address, phone, logo, cover, color, color2, deliveryFee, minOrder, ...(admin ? { paymentMethodIds } : {}) }, 'بيانات مطعم'); toast('تم الحفظ', 'ok'); }}>حفظ التغييرات</button>
      </div>
    </div>
  );
}
export function OwnerSettings() { const r = useOwnerRestaurant()!; return <><h2 style={{ marginBottom: 12 }}>بيانات المطعم</h2><RestaurantProfileForm rid={r.id} /></>; }
