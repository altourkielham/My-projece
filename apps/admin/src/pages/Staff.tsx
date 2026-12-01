import { useState } from 'react';
import { Field, Toggle, useToast } from '@shared/components/ui';
import { A, getSessionUser, useDB } from '@shared/store';
import { uid } from '@shared/utils';

/** Additional super-admin (staff) accounts. */
export function AdminStaff() {
  const db = useDB(); const toast = useToast(); const me = getSessionUser();
  const [f, setF] = useState({ name: '', phone: '', password: '' });
  const staff = db.users.filter((u) => u.role === 'admin');
  const add = () => {
    if (!f.name.trim() || f.password.length < 6) return toast('أدخل الاسم وكلمة مرور (6 أحرف على الأقل)', 'bad');
    if (db.users.some((u) => u.phone === f.phone.trim())) return toast('الرقم مستخدم مسبقاً', 'bad');
    A.upsert('users', { id: uid('user'), role: 'admin', name: f.name.trim(), phone: f.phone.trim(), password: f.password, active: true, restaurantId: null, permissions: { products: true, offers: true, finance: true, hours: true }, addresses: [], favorites: [], createdAt: Date.now() }, 'مشرف');
    setF({ name: '', phone: '', password: '' }); toast('أُضيف المشرف', 'ok');
  };
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>المشرفون</h2>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', alignItems: 'start' }}>
        <div className="card"><h3 style={{ marginBottom: 8 }}>إضافة مشرف</h3>
          <Field label="الاسم"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="رقم الهاتف"><input className="input" dir="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="كلمة المرور"><input className="input" dir="ltr" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <button className="btn block" onClick={add}>إضافة</button></div>
        <div className="col">{staff.map((u) => <div key={u.id} className="card flat row"><div className="grow"><b>{u.name}</b> {u.id === me?.id && <span className="badge info">أنت</span>}<div className="muted small" dir="ltr">{u.phone}</div></div>{u.id !== me?.id && <Toggle on={u.active} onChange={(v) => A.upsert('users', { ...u, active: v }, v ? 'تفعيل مشرف' : 'تعطيل مشرف')} label="مفعّل" />}</div>)}</div>
      </div>
    </>
  );
}
