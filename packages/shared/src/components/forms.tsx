import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { api, useQuery } from '../client';
import type { Coupon, DayHours, Offer, Partner } from '../types';
import { DAYS, KINDS } from '../utils';
import { ConfirmButton, Empty, Field, ImageUpload, Modal, QueryState, Toggle, useAction, useMoney } from './ui';

export type SavePartner = (patch: Partial<Partner>) => Promise<unknown>;
const int = (v: string) => Math.max(0, Math.round(Number(v) || 0));

function OfferForm({ initial, save, onClose }: { initial: Offer | null; save: (o: Partial<Offer>) => Promise<unknown>; onClose: () => void }) {
  const [o, setO] = useState({ title: initial?.title ?? '', description: initial?.description ?? '', image: initial?.image ?? '', active: initial?.active ?? true, endsAt: initial?.endsAt ?? '' }); const { run, busy } = useAction();
  return <Modal title={initial ? 'تعديل عرض' : 'عرض جديد'} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); run(async () => { await save(o); onClose(); }, 'تم الحفظ'); }}>
    <Field label="العنوان"><input id="offer-title" className="input" required maxLength={80} value={o.title} onChange={(e) => setO({ ...o, title: e.target.value })} /></Field><Field label="الوصف"><textarea className="input" maxLength={300} value={o.description} onChange={(e) => setO({ ...o, description: e.target.value })} /></Field>
    <Field label="الصورة"><ImageUpload value={o.image} onChange={(v) => setO({ ...o, image: v })} ratio="16/9" /></Field><Field label="ينتهي في (اختياري)"><input className="input" type="date" value={o.endsAt} onChange={(e) => setO({ ...o, endsAt: e.target.value })} /></Field>
    <div className="row between" style={{ marginBottom: 12 }}><span>مفعّل</span><Toggle on={o.active} onChange={(v) => setO({ ...o, active: v })} label="مفعّل" /></div><button className="btn block" disabled={busy}>حفظ</button></form></Modal>;
}
function CouponForm({ initial, save, onClose }: { initial: Coupon | null; save: (c: object) => Promise<unknown>; onClose: () => void }) {
  const [c, setC] = useState({ code: initial?.code ?? '', type: initial?.type ?? 'percent', value: String(initial?.value ?? 10), minOrder: String(initial?.minOrder ?? 0), active: initial?.active ?? true }); const { run, busy } = useAction();
  return <Modal title={initial ? 'تعديل كوبون' : 'كوبون جديد'} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); run(async () => { await save({ ...c, value: int(c.value), minOrder: int(c.minOrder) }); onClose(); }, 'تم الحفظ'); }}>
    <Field label="الرمز"><input id="coupon-code" className="input" dir="ltr" required value={c.code} onChange={(e) => setC({ ...c, code: e.target.value.trim() })} /></Field>
    <div className="grid g2"><Field label="النوع"><select className="input" value={c.type} onChange={(e) => setC({ ...c, type: e.target.value as 'percent' })}><option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت</option></select></Field><Field label="القيمة"><input className="input" type="number" min={1} max={c.type === 'percent' ? 100 : undefined} required value={c.value} onChange={(e) => setC({ ...c, value: e.target.value })} /></Field></div>
    <Field label="الحد الأدنى للطلب"><input className="input" type="number" min={0} value={c.minOrder} onChange={(e) => setC({ ...c, minOrder: e.target.value })} /></Field><div className="row between" style={{ marginBottom: 12 }}><span>مفعّل</span><Toggle on={c.active} onChange={(v) => setC({ ...c, active: v })} label="مفعّل" /></div><button className="btn block" disabled={busy}>حفظ</button></form></Modal>;
}
/** Offers and coupons. `base` = '/api/partner' or '/api/admin'; `partnerId` null = platform-wide. */
export function OffersManager({ base, partnerId, canDelete = true }: { base: string; partnerId?: string | null; canDelete?: boolean }) {
  const qs = partnerId ? `?partnerId=${partnerId}` : ''; const q = useQuery<{ offers: Offer[]; coupons: Coupon[] }>(`${base}/offers${qs}`, { on: ['public.catalog'] }); const money = useMoney(); const { run } = useAction(); const [eo, setEo] = useState<Offer | 'new' | null>(null); const [ec, setEc] = useState<Coupon | 'new' | null>(null);
  if (!q.data) return <QueryState q={q} />; const { offers, coupons } = q.data; const act = (fn: () => Promise<unknown>, ok?: string) => run(async () => { await fn(); await q.refetch(); }, ok);
  const send = async (kind: string, cur: { id: string } | 'new' | null, d: object) => { await api(cur === 'new' || !cur ? 'POST' : 'PUT', `${base}/${kind}${cur && cur !== 'new' ? `/${cur.id}` : ''}${qs}`, d); await q.refetch(); };
  return (<>
    <div className="row between"><h3>العروض</h3><button className="btn sm" onClick={() => setEo('new')}><Plus size={14} />عرض</button></div>
    <div className="col" style={{ margin: '10px 0 22px' }}>{offers.map((o) => <div key={o.id} className="card flat row"><b className="grow">{o.title}</b><Toggle on={!!o.active} label={`تفعيل ${o.title}`} onChange={(v) => act(() => api('PUT', `${base}/offers/${o.id}`, { title: o.title, description: o.description, image: o.image, endsAt: o.endsAt, active: v }))} /><button className="icon-btn" aria-label="تعديل" onClick={() => setEo(o)}><Pencil size={16} /></button>{canDelete && <ConfirmButton className="icon-btn" label="حذف" onConfirm={() => act(() => api('DELETE', `${base}/offers/${o.id}`), 'حُذف')}><Trash2 size={16} /></ConfirmButton>}</div>)}{!offers.length && <Empty text="لا توجد عروض" />}</div>
    <div className="row between"><h3>كوبونات الخصم</h3><button className="btn sm" onClick={() => setEc('new')}><Plus size={14} />كوبون</button></div>
    <div className="col" style={{ marginTop: 10 }}>{coupons.map((c) => <div key={c.id} className="card flat row wrap"><b dir="ltr">{c.code}</b><span className="grow muted small">{c.type === 'percent' ? `${c.value}%` : money(c.value)} • حد أدنى {money(c.minOrder)} • استُخدم {c.uses}</span><Toggle on={c.active} label={`تفعيل ${c.code}`} onChange={(v) => act(() => api('PUT', `${base}/coupons/${c.id}`, { code: c.code, type: c.type, value: c.value, minOrder: c.minOrder, active: v }))} /><button className="icon-btn" aria-label="تعديل" onClick={() => setEc(c)}><Pencil size={16} /></button>{canDelete && <ConfirmButton className="icon-btn" label="حذف" onConfirm={() => act(() => api('DELETE', `${base}/coupons/${c.id}`), 'حُذف')}><Trash2 size={16} /></ConfirmButton>}</div>)}{!coupons.length && <Empty text="لا توجد كوبونات" />}</div>
    {eo && <OfferForm initial={eo === 'new' ? null : eo} save={(d) => send('offers', eo, d)} onClose={() => setEo(null)} />}{ec && <CouponForm initial={ec === 'new' ? null : ec} save={(d) => send('coupons', ec, d)} onClose={() => setEc(null)} />}
  </>);
}

/** Opening state, weekly hours, holidays and preparation time. */
export function HoursEditor({ partner: r, save }: { partner: Partner; save: SavePartner }) {
  const [hours, setHours] = useState<DayHours[]>(r.hours.length === 7 ? r.hours : DAYS.map(() => ({ open: true, from: '09:00', to: '23:59' }))); const [prep, setPrep] = useState(String(r.prepMinutes)); const [hol, setHol] = useState(r.holidays); const [day, setDay] = useState(''); const { run, busy } = useAction();
  const set = (i: number, p: Partial<DayHours>) => setHours(hours.map((h, k) => (k === i ? { ...h, ...p } : h)));
  return (
    <div className="col" style={{ maxWidth: 640 }}>
      <div className="card row between"><div><b>{r.manualOpen ? 'مفتوح' : 'مغلق مؤقتاً'}</b><div className="hint">الإغلاق اليدوي يتجاوز جدول الدوام</div></div><Toggle on={r.manualOpen} onChange={(v) => run(() => save({ manualOpen: v }))} label="فتح/إغلاق" /></div>
      <div className="card row between"><div><b>استقبال الطلبات</b><div className="hint">أوقفه عند الضغط مع بقاء المتجر ظاهراً</div></div><Toggle on={r.acceptingOrders} onChange={(v) => run(() => save({ acceptingOrders: v }))} label="استقبال الطلبات" /></div>
      <div className="card"><Field label="مدة التجهيز المتوقعة (دقيقة)"><input id="prep" className="input" type="number" min={1} max={600} value={prep} onChange={(e) => setPrep(e.target.value)} /></Field>
        <b>أوقات الدوام الأسبوعية</b>{hours.map((h, i) => <div key={i} className="row wrap" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><span style={{ width: 70, fontWeight: 700 }}>{DAYS[i]}</span><Toggle on={h.open} onChange={(v) => set(i, { open: v })} label={DAYS[i]} />{h.open ? <><input className="input time" type="time" aria-label={`${DAYS[i]} من`} value={h.from} onChange={(e) => e.target.value && set(i, { from: e.target.value })} /><span>إلى</span><input className="input time" type="time" aria-label={`${DAYS[i]} إلى`} value={h.to} onChange={(e) => e.target.value && set(i, { to: e.target.value })} /></> : <span className="muted">مغلق</span>}</div>)}
        <button type="button" className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setHours(hours.map(() => ({ ...hours[0] })))}>نسخ دوام الأحد لكل الأيام</button></div>
      <div className="card"><b>أيام العطل</b><div className="row" style={{ marginTop: 8 }}><input className="input" type="date" aria-label="يوم عطلة" value={day} onChange={(e) => setDay(e.target.value)} /><button type="button" className="btn ghost" onClick={() => { if (day && !hol.includes(day)) setHol([...hol, day].sort()); setDay(''); }}>إضافة</button></div><div className="pill-row" style={{ marginTop: 8 }}>{hol.map((d) => <button type="button" key={d} className="chip" onClick={() => setHol(hol.filter((x) => x !== d))}>{d} <X size={12} /></button>)}</div></div>
      <button className="btn block" disabled={busy} onClick={() => run(() => save({ hours, holidays: hol, prepMinutes: Math.max(1, int(prep)) }), 'تم الحفظ')}>حفظ الدوام</button>
    </div>
  );
}

/** Partner profile; `admin` adds the fields only the platform may change. */
export function PartnerProfileForm({ partner: r, save, admin, partners = [] }: { partner: Partner; save: SavePartner; admin?: boolean; partners?: Partner[] }) {
  const [f, setF] = useState({ kind: r.kind, name: r.name, description: r.description, logo: r.logo, cover: r.cover, color: r.color, color2: r.color2, phone: r.phone, address: r.address, lat: r.lat == null ? '' : String(r.lat), lng: r.lng == null ? '' : String(r.lng), deliveryFee: String(r.deliveryFee), minOrder: String(r.minOrder), zones: r.zones, commissionRate: r.commissionRate == null ? '' : String(r.commissionRate), parentId: r.parentId ?? '' }); const { run, busy } = useAction();
  const t = (k: keyof typeof f) => ({ className: 'input', id: `p-${k}`, value: f[k] as string, onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const submit = (e: React.FormEvent) => { e.preventDefault(); const { kind, commissionRate, parentId, lat, lng, ...d } = f; const coord = (v: string) => (v.trim() === '' ? null : Number(v)); run(() => save({ ...d, lat: coord(lat), lng: coord(lng), deliveryFee: int(f.deliveryFee), minOrder: int(f.minOrder), zones: f.zones.filter((z) => z.name.trim()), ...(admin ? { kind, commissionRate: commissionRate === '' ? null : Number(commissionRate), parentId: parentId || null } : {}) }), 'تم الحفظ'); };
  const locate = () => navigator.geolocation?.getCurrentPosition((p) => setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })));
  return (
    <form className="card" style={{ maxWidth: 720 }} onSubmit={submit}>
      <div className="grid g2"><Field label="الشعار"><ImageUpload value={f.logo} onChange={(v) => setF((x) => ({ ...x, logo: v }))} ratio="1/1" max={600} /></Field><Field label="صورة الغلاف"><ImageUpload value={f.cover} onChange={(v) => setF((x) => ({ ...x, cover: v }))} ratio="16/9" max={1400} /></Field></div>
      {admin && <Field label="نوع النشاط"><select {...t('kind')}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.one}</option>)}</select></Field>}
      <Field label="الاسم"><input {...t('name')} required maxLength={80} /></Field><Field label="الوصف"><textarea {...t('description')} maxLength={600} /></Field><Field label="رقم التواصل"><input {...t('phone')} dir="ltr" /></Field><Field label="العنوان"><input {...t('address')} /></Field>
      <Field label="الموقع على الخريطة" hint="خط العرض ثم خط الطول"><div className="row"><input {...t('lat')} dir="ltr" inputMode="decimal" aria-label="خط العرض" placeholder="33.5138" /><input {...t('lng')} dir="ltr" inputMode="decimal" aria-label="خط الطول" placeholder="36.2765" /><button type="button" className="btn ghost" onClick={locate}>موقعي</button></div></Field>
      <div className="grid g2"><Field label="اللون الرئيسي"><input {...t('color')} type="color" /></Field><Field label="اللون الداكن"><input {...t('color2')} type="color" /></Field><Field label="أجور التوصيل" hint={f.zones.length ? 'تُستخدم أجرة المنطقة بدلاً منها' : undefined}><input {...t('deliveryFee')} type="number" min={0} /></Field><Field label="الحد الأدنى للطلب"><input {...t('minOrder')} type="number" min={0} /></Field></div>
      <Field label="مناطق التوصيل وأجورها" hint="عند إضافتها يختار الزبون منطقته، ولا يُقبل طلب خارجها">{f.zones.map((z, i) => <div key={i} className="row"><input className="input" placeholder="اسم المنطقة" aria-label="اسم المنطقة" value={z.name} onChange={(e) => setF({ ...f, zones: f.zones.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })} /><input className="input" style={{ maxWidth: 130 }} type="number" min={0} aria-label="أجرة المنطقة" value={z.fee} onChange={(e) => setF({ ...f, zones: f.zones.map((x, k) => (k === i ? { ...x, fee: int(e.target.value) } : x)) })} /><button type="button" className="icon-btn" aria-label="حذف المنطقة" onClick={() => setF({ ...f, zones: f.zones.filter((_, k) => k !== i) })}><Trash2 size={15} /></button></div>)}<button type="button" className="btn ghost sm" onClick={() => setF({ ...f, zones: [...f.zones, { name: '', fee: 0 }] })}><Plus size={14} />منطقة</button></Field>
      {admin && <div className="grid g2"><Field label="عمولة خاصة %" hint="فارغة = العمولة الافتراضية"><input {...t('commissionRate')} type="number" min={0} max={100} step="0.5" /></Field><Field label="فرع تابع لـ"><select {...t('parentId')}><option value="">متجر مستقل</option>{partners.filter((p) => p.id !== r.id && !p.parentId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field></div>}
      <button className="btn block" disabled={busy}>حفظ التغييرات</button>
    </form>
  );
}
