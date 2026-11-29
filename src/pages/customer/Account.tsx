import { Bell, Headphones, LogOut, MapPin, Moon, Shield, Sun } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AddressModal } from '../../components/Address';
import { Chat } from '../../components/Chat';
import { Empty, Field, useToast } from '../../components/ui';
import { A, useDB, useSessionUser, visibleNotifications } from '../../store';
import { timeAgo } from '../../utils';

export function NotificationsPage() {
  const db = useDB(); const u = useSessionUser();
  if (!u) return <Empty icon={<Bell size={40} />} text="سجّل الدخول لعرض الإشعارات"><Link className="btn" to="/login">دخول</Link></Empty>;
  const list = visibleNotifications(db, u);
  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}><h2>الإشعارات</h2>{list.some((n) => !n.readBy.includes(u.id)) && <button className="btn sm ghost" onClick={() => A.markNotificationsRead(u.id)}>تحديد الكل كمقروء</button>}</div>
      {list.length ? <div className="col">{list.map((n) => <div key={n.id} className="card flat" style={{ borderInlineStart: n.readBy.includes(u.id) ? undefined : '4px solid var(--brand)' }}><b>{n.title}</b><div className="small">{n.body}</div><div className="hint">{timeAgo(n.at)}</div></div>)}</div> : <Empty icon={<Bell size={36} />} text="لا توجد إشعارات" />}
    </>
  );
}

export function ProfilePage({ theme }: { theme: { theme: string; toggle: () => void } }) {
  const u = useSessionUser(); const nav = useNavigate(); const toast = useToast();
  const [name, setName] = useState(u?.name || ''); const [phone, setPhone] = useState(u?.phone || '');
  const [addr, setAddr] = useState(false);
  if (!u) return <Empty text="لم تسجل الدخول"><Link className="btn" to="/login">دخول / إنشاء حساب</Link></Empty>;
  return (
    <div className="col" style={{ maxWidth: 560, margin: 'auto' }}>
      <h2>حسابي</h2>
      <div className="card">
        <Field label="الاسم"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="رقم الهاتف"><input className="input" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <button className="btn" onClick={() => { const r = A.updateProfile(name, phone); toast(r.ok ? 'تم الحفظ' : r.error, r.ok ? 'ok' : 'bad'); }}>حفظ</button>
      </div>
      <div className="card col">
        <Link to="/favorites" className="row">❤️ المفضلة</Link><Link to="/offers" className="row">🏷️ العروض والخصومات</Link><Link to="/support" className="row"><Headphones size={18} />التواصل مع الدعم</Link>
        <button className="row" style={{ border: 0, background: 'none', padding: 0 }} onClick={() => setAddr(true)}><MapPin size={18} />عناويني ({u.addresses.length})</button>
        <button className="row" style={{ border: 0, background: 'none', padding: 0 }} onClick={theme.toggle}>{theme.theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}الوضع {theme.theme === 'dark' ? 'النهاري' : 'الليلي'}</button>
        {u.role !== 'customer' && <Link to={u.role === 'admin' ? '/admin' : '/owner'} className="row"><Shield size={18} />لوحة التحكم</Link>}
      </div>
      <button className="btn danger" onClick={() => { A.logout(); nav('/'); }}><LogOut size={18} />تسجيل الخروج</button>
      {addr && <AddressModal onClose={() => setAddr(false)} />}
    </div>
  );
}

export function SupportPage() {
  const db = useDB(); const u = useSessionUser(); const toast = useToast(); const [sp] = useSearchParams();
  const [c, setC] = useState({ subject: '', body: '', orderNumber: sp.get('order') || '', restaurantId: '' });
  if (!u) return <Empty icon={<Headphones size={40} />} text="سجّل الدخول للتواصل مع الدعم"><Link className="btn" to="/login?next=/support">دخول</Link></Empty>;
  const mine = db.complaints.filter((x) => x.customerId === u.id);
  return (
    <div className="col" style={{ maxWidth: 620, margin: 'auto' }}>
      <h2>الدعم والمساعدة</h2>
      {(db.settings.supportPhone || db.settings.supportEmail) && <div className="card flat small">{db.settings.supportPhone && <div>📞 <span dir="ltr">{db.settings.supportPhone}</span></div>}{db.settings.supportEmail && <div>✉️ {db.settings.supportEmail}</div>}</div>}
      <div className="card"><h3 style={{ marginBottom: 8 }}>محادثة مع الإدارة</h3><Chat thread={`cust:${u.id}`} me="customer" /></div>
      <div className="card">
        <h3 style={{ marginBottom: 8 }}>تقديم شكوى</h3>
        <Field label="الموضوع"><input className="input" value={c.subject} onChange={(e) => setC({ ...c, subject: e.target.value })} /></Field>
        <Field label="رقم الطلب (اختياري)"><input className="input" dir="ltr" value={c.orderNumber} onChange={(e) => setC({ ...c, orderNumber: e.target.value })} /></Field>
        <Field label="التفاصيل"><textarea className="input" value={c.body} onChange={(e) => setC({ ...c, body: e.target.value })} /></Field>
        <button className="btn" onClick={() => { if (!c.subject.trim() || !c.body.trim()) return toast('أكمل الحقول', 'bad'); const o = db.orders.find((x) => x.number === c.orderNumber); A.fileComplaint({ subject: c.subject, body: c.body, orderNumber: c.orderNumber, restaurantId: o?.restaurantId || null }); setC({ subject: '', body: '', orderNumber: '', restaurantId: '' }); toast('تم إرسال الشكوى', 'ok'); }}>إرسال</button>
      </div>
      {mine.map((x) => <div key={x.id} className="card flat"><div className="row between"><b>{x.subject}</b><span className={`badge ${x.status === 'resolved' ? 'ok' : 'warn'}`}>{{ open: 'مفتوحة', in_progress: 'قيد المعالجة', resolved: 'تم الحل' }[x.status]}</span></div>{x.reply && <div className="small" style={{ marginTop: 6 }}>رد الإدارة: {x.reply}</div>}</div>)}
    </div>
  );
}
