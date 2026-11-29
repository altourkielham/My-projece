import { Banknote, Bell, Building2, CreditCard, FileClock, Home, LayoutDashboard, LogOut, Megaphone, Menu, MessageSquare, Moon, Percent, Receipt, Settings, ShieldAlert, Sun, Tag, Users, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Logo } from '../../components/ui';
import { A, useDB } from '../../store';
import { playAlert, unlockAudio } from '../../utils';

export default function AdminLayout({ theme }: { theme: { theme: string; toggle: () => void } }) {
  const db = useDB(); const nav = useNavigate(); const [open, setOpen] = useState(false);
  const pending = db.orders.filter((o) => o.status === 'pending_admin').length;
  const complaints = db.complaints.filter((c) => c.status === 'open').length;
  const total = db.orders.length; const prev = useRef(total);
  useEffect(() => { const h = () => unlockAudio(); window.addEventListener('pointerdown', h, { once: true }); return () => window.removeEventListener('pointerdown', h); }, []);
  useEffect(() => { if (total > prev.current) playAlert(2); prev.current = total; }, [total]);
  const L = (to: string, icon: React.ReactNode, label: string, badge = 0, end = false) => (
    <NavLink to={to} end={end} onClick={() => setOpen(false)} className={({ isActive }) => (isActive ? 'active' : '')}>{icon}<span>{label}</span>{badge > 0 && <span className="badge">{badge}</span>}</NavLink>
  );
  return (
    <div className="panel">
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="brand"><Logo src={db.settings.platformLogo} name={db.settings.platformName} /><div><div>{db.settings.platformName}</div><div className="small" style={{ opacity: .6, fontWeight: 500 }}>المدير العام</div></div></div>
        {L('/admin', <LayoutDashboard size={18} />, 'نظرة عامة', 0, true)}
        {L('/admin/orders', <Receipt size={18} />, 'الطلبات المباشرة', pending)}
        <div className="sec">الإدارة</div>
        {L('/admin/restaurants', <Building2 size={18} />, 'المطاعم وأصحابها')}
        {L('/admin/customers', <Users size={18} />, 'العملاء')}
        {L('/admin/offers', <Tag size={18} />, 'العروض والكوبونات العامة')}
        <div className="sec">المالية</div>
        {L('/admin/commissions', <Percent size={18} />, 'العمولات')}
        {L('/admin/finance', <Wallet size={18} />, 'المستحقات والتقارير')}
        {L('/admin/payment-methods', <CreditCard size={18} />, 'طرق الدفع')}
        <div className="sec">التواصل</div>
        {L('/admin/notifications', <Megaphone size={18} />, 'إرسال إشعارات')}
        {L('/admin/complaints', <ShieldAlert size={18} />, 'الشكاوى', complaints)}
        {L('/admin/messages', <MessageSquare size={18} />, 'المحادثات')}
        <div className="sec">النظام</div>
        {L('/admin/audit', <FileClock size={18} />, 'سجل العمليات')}
        {L('/admin/settings', <Settings size={18} />, 'إعدادات المنصة')}
        <div className="grow" />
        <NavLink to="/" onClick={() => setOpen(false)}><Home size={18} />واجهة العملاء</NavLink>
        <a href="#" onClick={(e) => { e.preventDefault(); A.logout(); nav('/login'); }}><LogOut size={18} />خروج</a>
      </aside>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
      <div className="pmain">
        <div className="ptop"><button className="icon-btn burger" onClick={() => setOpen(true)} aria-label="القائمة"><Menu size={20} /></button><b className="grow">لوحة تحكم المدير العام</b>
          <span className="badge info"><Banknote size={12} />{db.settings.currencyCode}</span>
          <button className="icon-btn" onClick={theme.toggle} aria-label="الوضع">{theme.theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button>
          <button className="icon-btn" onClick={() => nav('/admin/orders')} aria-label="الطلبات"><Bell size={20} />{pending > 0 && <span className="dot">{pending}</span>}</button></div>
        <div className="pbody page"><Outlet /></div>
      </div>
    </div>
  );
}
