import { Activity, Bell, Bike, Building2, FileClock, Gift, LayoutDashboard, LayoutTemplate, LogOut, Megaphone, Menu, MessageSquare, Moon, Package, Receipt, Settings, Shield, ShieldAlert, Smartphone, Sun, Tag, UserCog, UserPlus, Users, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { logout, useConfig, useLive, useQuery, useText, useUser } from '@shared/client';
import { useNotices } from '@shared/components/Notices';
import { Logo } from '@shared/components/ui';
import { playAlert, unlockAudio } from '@shared/utils';
import { useCan } from '../perms';

export default function AdminLayout({ theme }: { theme: { theme: string; toggle: () => void } }) {
  const s = useConfig().settings; const u = useUser(); const can = useCan(); const nav = useNavigate(); const notice = useText()('admin.notice', ''); const [open, setOpen] = useState(false);
  const oq = useQuery<{ waiting: number }>(can('orders') ? '/api/admin/orders?limit=1' : null, { on: ['order.', 'admin.order'] }); const cq = useQuery<{ complaints: { status: string }[] }>(can('customers') ? '/api/admin/complaints' : null, { on: ['complaint.'] }); const dq = useQuery<{ total: number }>(can('drivers') ? '/api/admin/drivers?state=pending&limit=1' : null, { on: ['driver.'] });
  const mq = useQuery<{ threads: { waiting: boolean }[] }>(can('customers', 'stores') ? '/api/admin/support' : null, { on: ['support.'] }); const waiting = mq.data?.threads.filter((t) => t.waiting).length ?? 0; const unread = useNotices({ loud: (n) => !n.title.startsWith('طلب جديد') });
  const pending = oq.data?.waiting ?? 0; const open2 = cq.data?.complaints.filter((c) => c.status === 'open').length ?? 0;
  useEffect(() => { const h = () => unlockAudio(); window.addEventListener('pointerdown', h, { once: true }); return () => window.removeEventListener('pointerdown', h); }, []);
  useLive((e) => { if (e.type === 'order.created' || e.type === 'admin.order_pending') { playAlert(1); } });
  const L = (k: string, to: string, icon: React.ReactNode, label: string, badge = 0) => ((!k || can(...k.split(' '))) ? <NavLink to={to} end={to === '/'} onClick={() => setOpen(false)} className={({ isActive }) => (isActive ? 'active' : '')}>{icon}<span>{label}</span>{badge > 0 && <span className="badge">{badge}</span>}</NavLink> : null);
  return (
    <div className="panel">
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="brand"><Logo src={s.platformLogo} name={s.platformName} /><div><div>{s.platformName}</div><div className="small" style={{ opacity: .6, fontWeight: 500 }}>{u?.isSuper ? 'المالك الرئيسي' : u?.name}</div></div></div>
        {L('', '/', <LayoutDashboard size={18} />, 'لوحة الإحصائيات')}{L('orders stats audit', '/monitor', <Activity size={18} />, 'المراقبة المباشرة')}{L('orders', '/orders', <Receipt size={18} />, 'الطلبات', pending)}
        <div className="sec">الإدارة</div>
        {L('stores drivers customers add_admins', '/accounts', <UserPlus size={18} />, 'إضافة حساب')}{L('stores products', '/partners', <Building2 size={18} />, 'المتاجر')}{L('products', '/products', <Package size={18} />, 'كل المنتجات')}{L('drivers', '/drivers', <Bike size={18} />, 'السائقون', dq.data?.total)}{L('customers', '/customers', <Users size={18} />, 'الزبائن')}
        <div className="sec">المحتوى</div>
        {L('layouts', '/layout', <LayoutTemplate size={18} />, 'واجهة التطبيقات')}{L('offers', '/offers', <Tag size={18} />, 'العروض والكوبونات')}{L('offers', '/rewards', <Gift size={18} />, 'المكافآت والتحفيز')}{L('customers stores offers', '/notify', <Megaphone size={18} />, 'إرسال إشعار')}
        <div className="sec">المتابعة</div>
        {L('stats', '/finance', <Wallet size={18} />, 'المالية والتسويات')}{L('customers', '/complaints', <ShieldAlert size={18} />, 'الشكاوى', open2)}{L('customers stores', '/messages', <MessageSquare size={18} />, 'المحادثات', waiting)}
        <div className="sec">النظام</div>
        {L('', '/phones', <Smartphone size={18} />, 'تطبيقات الهاتف')}{L('add_admins', '/admins', <UserCog size={18} />, 'المديرون والصلاحيات')}{L('audit', '/audit', <FileClock size={18} />, 'سجل العمليات')}{L('settings', '/settings', <Settings size={18} />, 'إعدادات المنصة')}{L('', '/security', <Shield size={18} />, 'حسابي والأجهزة')}
        <div className="grow" /><button className="side-btn" onClick={() => logout().then(() => nav('/login'))}><LogOut size={18} />خروج</button>
      </aside>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
      <div className="pmain">
        <div className="ptop"><button className="icon-btn burger" onClick={() => setOpen(true)} aria-label="القائمة"><Menu size={20} /></button><b className="grow ellipsis">إدارة {s.platformName}</b>{s.ordersPaused && <span className="badge bad">الطلبات متوقفة</span>}
          <button className="icon-btn" onClick={theme.toggle} aria-label="تبديل الوضع">{theme.theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button><button className="icon-btn" onClick={() => nav('/notifications')} aria-label="الإشعارات"><Bell size={20} />{unread > 0 && <span className="dot">{unread}</span>}</button></div>
        <div className="pbody page">{notice && <div className="card notice">{notice}</div>}<Outlet /></div>
      </div>
    </div>
  );
}
