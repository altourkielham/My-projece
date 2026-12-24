import { Bell, Headphones, Heart, LogOut, MapPin, Moon, Sun, Tag } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, logout, patchUser, useConfig, useQuery, useUser } from '@shared/client';
import { Chat } from '@shared/components/Chat';
import { SessionsCard, PasswordCard } from '@shared/components/Security';
import { Empty, Field, QueryState, useAction } from '@shared/components/ui';
import { timeAgo } from '@shared/utils';
import { AddressModal } from '../components/Address';

const Gate = ({ next, text, icon }: { next: string; text: string; icon?: React.ReactNode }) => <Empty icon={icon} text={text}><Link className="btn" to={`/login?next=${next}`}>دخول</Link></Empty>;
export function NotificationsPage() {
  const u = useUser(); const { run } = useAction(); const q = useQuery<{ notifications: { id: string; title: string; body: string; at: number; read: boolean }[] }>(u ? '/api/me/notifications' : null, { on: ['order.', 'delivery.', 'public.notice', 'complaint.'] }); if (!u) return <Gate next="/notifications" icon={<Bell size={40} />} text="سجّل الدخول لعرض الإشعارات" />; const list = q.data?.notifications ?? [];
  return <><div className="row between" style={{ marginBottom: 12 }}><h2>الإشعارات</h2>{list.some((n) => !n.read) && <button className="btn sm ghost" onClick={() => run(async () => { await api('POST', '/api/me/notifications/read'); await q.refetch(); })}>تحديد الكل كمقروء</button>}</div><QueryState q={q} />{q.data && (list.length ? <div className="col">{list.map((n) => <div key={n.id} className="card flat" style={n.read ? undefined : { background: 'color-mix(in srgb, var(--brand) 8%, var(--surface))' }}><b>{n.title}</b><div className="small">{n.body}</div><div className="hint">{timeAgo(n.at)}</div></div>)}</div> : <Empty icon={<Bell size={36} />} text="لا توجد إشعارات" />)}</>;
}
export function ProfilePage({ theme }: { theme: { theme: string; toggle: () => void } }) {
  const u = useUser(); const nav = useNavigate(); const { run, busy } = useAction(); const [f, setF] = useState({ name: u?.name || '', phone: u?.phone || '', email: u?.email || '' }); const [up, setUp] = useState({ email: '', password: '' }); const [addr, setAddr] = useState(false); if (!u) return <Gate next="/profile" text="لم تسجل الدخول" />;
  const row = { border: 0, background: 'none', padding: '6px 0', color: 'inherit', font: 'inherit' };
  return (
    <div className="col" style={{ maxWidth: 560, margin: 'auto' }}><h2>حسابي</h2>
      {u.isGuest && <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => patchUser((await api('POST', '/api/auth/upgrade', { ...up, name: f.name || 'عميل', phone: f.phone || undefined })).user), 'أصبح لديك حساب دائم'); }}><b>احفظ طلباتك وسلتك في حساب دائم</b><Field label="البريد الإلكتروني"><input id="up-email" className="input" type="email" dir="ltr" required value={up.email} onChange={(e) => setUp({ ...up, email: e.target.value })} /></Field><Field label="كلمة المرور"><input id="up-pass" className="input" type="password" minLength={8} required value={up.password} onChange={(e) => setUp({ ...up, password: e.target.value })} /></Field><button className="btn block" disabled={busy}>إنشاء الحساب</button></form>}
      <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => patchUser((await api('PATCH', '/api/auth/profile', { name: f.name, phone: f.phone, email: f.email || undefined })).user), 'تم الحفظ'); }}><Field label="الاسم"><input id="pf-name" className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="رقم الهاتف"><input id="pf-phone" className="input" dir="ltr" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>{!u.isGuest && <Field label="البريد الإلكتروني"><input id="pf-email" className="input" dir="ltr" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>}<button className="btn" disabled={busy}>حفظ</button></form>
      <div className="card col"><Link to="/favorites" className="row"><Heart size={18} />المفضلة</Link><Link to="/offers" className="row"><Tag size={18} />العروض والخصومات</Link><Link to="/support" className="row"><Headphones size={18} />التواصل مع الدعم</Link><button className="row" style={row} onClick={() => setAddr(true)}><MapPin size={18} />عناويني</button><button className="row" style={row} onClick={theme.toggle}>{theme.theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}الوضع {theme.theme === 'dark' ? 'النهاري' : 'الليلي'}</button></div>
      {!u.isGuest && <><PasswordCard /><SessionsCard /></>}
      <button className="btn danger" onClick={() => { if (!u.isGuest || window.confirm('أنت ضيف: بعد الخروج لن تستطيع العودة إلى طلباتك. متابعة؟')) logout().then(() => nav('/')); }}><LogOut size={18} />تسجيل الخروج</button>{addr && <AddressModal onClose={() => setAddr(false)} />}
    </div>
  );
}
export function SupportPage() {
  const u = useUser(); const s = useConfig().settings; const [sp] = useSearchParams(); const { run, busy } = useAction(); const [c, setC] = useState({ subject: '', body: '', orderNumber: sp.get('order') || '' }); const q = useQuery<{ complaints: { id: string; subject: string; status: string; reply: string }[] }>(u ? '/api/me/complaints' : null, { on: ['complaint.'] }); if (!u) return <Gate next="/support" icon={<Headphones size={40} />} text="سجّل الدخول للتواصل مع الدعم" />;
  return (
    <div className="col" style={{ maxWidth: 620, margin: 'auto' }}><h2>الدعم والمساعدة</h2>{(s.supportPhone || s.supportEmail) && <div className="card flat small">{s.supportPhone && <div>هاتف: <a href={`tel:${s.supportPhone}`} dir="ltr">{s.supportPhone}</a></div>}{s.supportEmail && <div>بريد: {s.supportEmail}</div>}</div>}
      <div className="card"><h3 style={{ marginBottom: 8 }}>محادثة مع الإدارة</h3><Chat path="/api/me/support" me="customer" /></div>
      <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('POST', '/api/complaints', c); setC({ subject: '', body: '', orderNumber: '' }); await q.refetch(); }, 'وصلت شكواك'); }}><h3 style={{ marginBottom: 8 }}>تقديم شكوى</h3><Field label="الموضوع"><input id="c-subject" className="input" required minLength={2} maxLength={120} value={c.subject} onChange={(e) => setC({ ...c, subject: e.target.value })} /></Field><Field label="رقم الطلب (اختياري)"><input className="input" dir="ltr" value={c.orderNumber} onChange={(e) => setC({ ...c, orderNumber: e.target.value })} /></Field><Field label="التفاصيل"><textarea id="c-body" className="input" required minLength={2} maxLength={1000} value={c.body} onChange={(e) => setC({ ...c, body: e.target.value })} /></Field><button className="btn" disabled={busy}>إرسال</button></form>
      {q.data?.complaints.map((x) => <div key={x.id} className="card flat"><div className="row between"><b>{x.subject}</b><span className={`badge ${x.status === 'resolved' ? 'ok' : 'warn'}`}>{({ open: 'مفتوحة', in_progress: 'قيد المعالجة', resolved: 'تم الحل' } as Record<string, string>)[x.status]}</span></div>{x.reply && <div className="small" style={{ marginTop: 6 }}>رد الإدارة: {x.reply}</div>}</div>)}
    </div>
  );
}
