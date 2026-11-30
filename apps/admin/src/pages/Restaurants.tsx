import { Pencil, Plus, Store } from 'lucide-react';
import { useState } from 'react';
import { Empty, Field, Logo, Modal, Tabs, Toggle, useMoney, useToast } from '@shared/components/ui';
import { A, restaurantStatement, useDB } from '@shared/store';
import type { Restaurant, VendorKind } from '@shared/types';
import { KINDS, kindOf, uid } from '@shared/utils';
import { HoursEditor, OffersManager, RestaurantProfileForm } from '@shared/components/forms';
import { CategoriesManager, ProductsManager } from '@shared/components/menu';
import { Chat } from '@shared/components/Chat';

function NewRestaurant({ onClose }: { onClose: () => void }) {
  const toast = useToast(); const db = useDB();
  const [f, setF] = useState({ name: '', kind: 'restaurant' as VendorKind, ownerName: '', phone: '', password: '', color: '#F26A1B' });
  const submit = () => {
    if (!f.name.trim() || !f.phone.trim() || f.password.length < 4) return toast('أكمل الاسم ورقم المالك وكلمة مرور (4+)', 'bad');
    const id = uid('rest');
    const r: Restaurant = { id, kind: f.kind, name: f.name.trim(), description: '', logo: '', cover: '', color: f.color, color2: '#1d1511', address: '', phone: '', hours: Array.from({ length: 7 }, () => ({ open: true, from: '10:00', to: '23:00' })), manualOpen: true, prepMinutes: 30, commissionRate: null, deliveryFee: 0, minOrder: 0, active: true, paymentMethodIds: db.paymentMethods.filter((m) => m.active).map((m) => m.id), ownerId: null, createdAt: Date.now() };
    A.addRestaurant(r);
    const res = A.createOwner(id, f.ownerName || `صاحب ${f.name}`, f.phone, f.password);
    if (!res.ok) { toast(`أُضيف المطعم لكن: ${res.error}`, 'bad'); } else toast('تم إنشاء المطعم وحساب صاحبه', 'ok');
    onClose();
  };
  return (
    <Modal title="إضافة شريك جديد" onClose={onClose}>
      <Field label="نوع النشاط"><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as VendorKind })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.one}</option>)}</select></Field>
      <Field label="الاسم"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="لون المطعم"><input className="input" type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></Field>
      <hr /><b>حساب صاحب المطعم</b>
      <Field label="الاسم"><input className="input" value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} /></Field>
      <Field label="رقم الهاتف (اسم الدخول)"><input className="input" dir="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      <Field label="كلمة المرور المؤقتة"><input className="input" dir="ltr" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      <button className="btn block" onClick={submit}>إنشاء</button>
    </Modal>
  );
}

function RestaurantEditor({ rid, onClose }: { rid: string; onClose: () => void }) {
  const db = useDB(); const toast = useToast();
  const [tab, setTab] = useState<'info' | 'menu' | 'cats' | 'hours' | 'owner' | 'money' | 'offers' | 'chat'>('info');
  const r = db.restaurants.find((x) => x.id === rid)!;
  const owner = db.users.find((u) => u.id === r.ownerId);
  const [o, setO] = useState({ name: owner?.name || '', phone: owner?.phone || '', password: '' });
  const [rate, setRate] = useState(r.commissionRate == null ? '' : String(r.commissionRate));
  return (
    <Modal title={`إدارة: ${r.name}`} onClose={onClose} wide>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'info', label: 'البيانات' }, { id: 'menu', label: 'الوجبات' }, { id: 'cats', label: 'الأقسام' }, { id: 'hours', label: 'الدوام' }, { id: 'owner', label: 'المالك والصلاحيات' }, { id: 'money', label: 'العمولة' }, { id: 'offers', label: 'العروض' }, { id: 'chat', label: 'محادثة' }]} />
      {tab === 'info' && <RestaurantProfileForm rid={rid} admin />}
      {tab === 'menu' && <ProductsManager rid={rid} />}
      {tab === 'cats' && <CategoriesManager rid={rid} />}
      {tab === 'hours' && <HoursEditor rid={rid} />}
      {tab === 'offers' && <OffersManager restaurantId={rid} />}
      {tab === 'chat' && <Chat thread={`rest:${rid}`} me="admin" />}
      {tab === 'money' && <div style={{ maxWidth: 420 }}>
        <Field label="نسبة العمولة الخاصة (%)" hint={`اتركه فارغاً لاستخدام العمولة الافتراضية (${db.settings.defaultCommission}%)`}><input className="input" type="number" min={0} max={100} value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        <button className="btn" onClick={() => { A.upsert('restaurants', { ...r, commissionRate: rate === '' ? null : Math.min(100, Math.max(0, +rate)) }, 'عمولة مطعم'); toast('تم الحفظ', 'ok'); }}>حفظ</button></div>}
      {tab === 'owner' && <div style={{ maxWidth: 480 }}>
        {owner ? <>
          <Field label="الاسم"><input className="input" value={o.name} onChange={(e) => setO({ ...o, name: e.target.value })} /></Field>
          <Field label="رقم الهاتف"><input className="input" dir="ltr" value={o.phone} onChange={(e) => setO({ ...o, phone: e.target.value })} /></Field>
          <Field label="كلمة مرور جديدة (اختياري)"><input className="input" dir="ltr" value={o.password} onChange={(e) => setO({ ...o, password: e.target.value })} /></Field>
          <b>الصلاحيات</b>
          {([['products', 'إدارة الوجبات والأقسام'], ['offers', 'العروض والكوبونات'], ['finance', 'عرض الأرباح والمستحقات'], ['hours', 'تعديل أوقات العمل']] as const).map(([k, l]) => <div key={k} className="row between" style={{ padding: '6px 0' }}><span>{l}</span><Toggle on={owner.permissions[k]} onChange={(v) => A.upsert('users', { ...owner, permissions: { ...owner.permissions, [k]: v } }, 'صلاحيات مالك')} /></div>)}
          <div className="row between" style={{ padding: '6px 0' }}><span>حساب المالك مفعّل</span><Toggle on={owner.active} onChange={(v) => A.upsert('users', { ...owner, active: v }, 'حساب مالك')} /></div>
          <button className="btn" style={{ marginTop: 8 }} onClick={() => { A.upsert('users', { ...owner, name: o.name, phone: o.phone, password: o.password || owner.password }, 'حساب مالك'); toast('تم الحفظ', 'ok'); }}>حفظ</button>
        </> : <div><Empty text="لا يوجد حساب مالك" /><Field label="الاسم"><input className="input" value={o.name} onChange={(e) => setO({ ...o, name: e.target.value })} /></Field><Field label="الهاتف"><input className="input" dir="ltr" value={o.phone} onChange={(e) => setO({ ...o, phone: e.target.value })} /></Field><Field label="كلمة المرور"><input className="input" value={o.password} onChange={(e) => setO({ ...o, password: e.target.value })} /></Field><button className="btn" onClick={() => { const x = A.createOwner(rid, o.name, o.phone, o.password); toast(x.ok ? 'تم الإنشاء' : x.error, x.ok ? 'ok' : 'bad'); }}>إنشاء حساب</button></div>}
      </div>}
    </Modal>
  );
}

export function AdminRestaurants() {
  const db = useDB(); const money = useMoney();
  const [add, setAdd] = useState(false); const [edit, setEdit] = useState<string | null>(null);
  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}><h2>الشركاء ({db.restaurants.length})</h2><button className="btn" onClick={() => setAdd(true)}><Plus size={18} />إضافة مطعم / متجر / صيدلية</button></div>
      <div className="grid g2">{db.restaurants.map((r) => {
        const s = restaurantStatement(db, r.id); const owner = db.users.find((u) => u.id === r.ownerId);
        return (
          <div key={r.id} className="card">
            <div className="row"><Logo src={r.logo} name={r.name} color={r.color} /><div className="grow"><b>{r.name}</b> <span className="badge">{KINDS[kindOf(r)].one}</span><div className="muted small">المالك: {owner?.name || '—'} • عمولة {r.commissionRate ?? db.settings.defaultCommission}%</div></div><Toggle on={r.active} onChange={(v) => A.upsert('restaurants', { ...r, active: v }, v ? 'تفعيل مطعم' : 'تعطيل مطعم')} label="تفعيل" /></div>
            <div className="row between small" style={{ margin: '10px 0' }}><span>{s.count} طلب مكتمل</span><span>المستحق: <b>{money(s.due)}</b></span></div>
            <div className="row"><span className={`badge ${r.active ? 'ok' : 'bad'}`}>{r.active ? 'مفعّل' : 'معطّل'}</span><div className="grow" /><button className="btn sm ghost" onClick={() => setEdit(r.id)}><Pencil size={14} />إدارة</button></div>
          </div>
        );
      })}</div>
      {!db.restaurants.length && <Empty icon={<Store size={36} />} text="لا توجد مطاعم" />}
      {add && <NewRestaurant onClose={() => setAdd(false)} />}
      {edit && <RestaurantEditor rid={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

export function AdminCustomers() {
  const db = useDB(); const [q, setQ] = useState('');
  const list = db.users.filter((u) => u.role === 'customer' && (u.name.includes(q) || u.phone.includes(q)));
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>العملاء ({list.length})</h2>
      <input className="input" style={{ maxWidth: 320, marginBottom: 12 }} placeholder="بحث بالاسم أو الهاتف" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="tbl-wrap"><table><thead><tr><th>الاسم</th><th>الهاتف</th><th>الطلبات</th><th>تاريخ التسجيل</th><th>مفعّل</th></tr></thead><tbody>
        {list.map((u) => <tr key={u.id}><td>{u.name}</td><td dir="ltr">{u.phone}</td><td>{db.orders.filter((o) => o.customerId === u.id).length}</td><td>{new Date(u.createdAt).toLocaleDateString('ar-SY-u-nu-latn')}</td><td><Toggle on={u.active} onChange={(v) => A.upsert('users', { ...u, active: v }, v ? 'تفعيل عميل' : 'تعطيل عميل')} /></td></tr>)}
        {!list.length && <tr><td colSpan={5} className="muted center">لا يوجد عملاء</td></tr>}
      </tbody></table></div>
    </>
  );
}
