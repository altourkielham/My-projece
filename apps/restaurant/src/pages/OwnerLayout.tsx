import { Sparkles, BarChart3, Bell, Clock, FolderTree, LayoutDashboard, LogOut, Menu, MessageCircle, Moon, Package, Receipt, Settings, Sun, Tag, Volume2, VolumeX, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Logo } from '@shared/components/ui';
import { A, useDB, useSessionUser, visibleNotifications } from '@shared/store';
import { brandStyle } from '@shared/theme';
import { playAlert, unlockAudio } from '@shared/utils';

export function useOwnerRestaurant() {
  const db = useDB(); const u = useSessionUser();
  return db.restaurants.find((r) => r.id === u?.restaurantId) || null;
}

export default function OwnerLayout({ theme }: { theme: { theme: string; toggle: () => void } }) {
  const db = useDB(); const u = useSessionUser()!; const r = useOwnerRestaurant(); const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [sound, setSound] = useState(() => localStorage.getItem('mrp.sound') !== '0');
  const [banner, setBanner] = useState(false);
  const rid = r?.id;
  const newCount = db.orders.filter((o) => o.restaurantId === rid && o.status === 'new').length;
  const prev = useRef(newCount);

  useEffect(() => { const h = () => unlockAudio(); window.addEventListener('pointerdown', h, { once: true }); return () => window.removeEventListener('pointerdown', h); }, []);
  useEffect(() => {
    if (newCount > prev.current) {
      setBanner(true);
      if (sound) playAlert(3);
      if ('Notification' in window && Notification.permission === 'granted') new Notification('طلب جديد', { body: `لديك ${newCount} طلب بانتظار الرد` });
    }
    if (newCount === 0) setBanner(false);
    prev.current = newCount;
  }, [newCount, sound]);
  // keep ringing every 12s while orders wait for a reply
  useEffect(() => { if (!newCount || !sound) return; const t = setInterval(() => playAlert(2), 12000); return () => clearInterval(t); }, [newCount, sound]);

  if (!r) return <div className="login-wrap"><div className="card">لا يوجد مطعم مرتبط بحسابك. تواصل مع المدير العام.<br /><button className="btn" onClick={() => { A.logout(); nav('/login'); }}>خروج</button></div></div>;
  const p = u.permissions;
  const unread = visibleNotifications(db, u).filter((n) => !n.readBy.includes(u.id)).length;
  const L = (to: string, icon: React.ReactNode, label: string, badge = 0, end = false) => (
    <NavLink to={to} end={end} onClick={() => setOpen(false)} className={({ isActive }) => (isActive ? 'active' : '')}>{icon}<span>{label}</span>{badge > 0 && <span className="badge">{badge}</span>}</NavLink>
  );
  return (
    <div className="panel" style={brandStyle(r.color, r.color2)}>
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="brand"><Logo src={r.logo} name={r.name} color={r.color} /><div><div>{r.name}</div><div className="small" style={{ opacity: .6, fontWeight: 500 }}>لوحة الشريك</div></div></div>
        {L('/', <LayoutDashboard size={18} />, 'نظرة عامة', 0, true)}
        {L('/orders', <Receipt size={18} />, 'الطلبات', newCount)}
        <div className="sec">القائمة</div>
        {p.products && <>{L('/studio', <Sparkles size={18} />, 'استوديو الصور')}{L('/products', <Package size={18} />, 'المنتجات')}{L('/categories', <FolderTree size={18} />, 'الأقسام')}</>}
        {p.offers && L('/offers', <Tag size={18} />, 'العروض والكوبونات')}
        <div className="sec">النشاط</div>
        {p.hours && L('/hours', <Clock size={18} />, 'أوقات العمل والفتح')}
        {L('/settings', <Settings size={18} />, 'بيانات النشاط')}
        <div className="sec">التقارير</div>
        {L('/stats', <BarChart3 size={18} />, 'الإحصائيات والتقارير')}
        {p.finance && L('/finance', <Wallet size={18} />, 'الأرباح والمستحقات')}
        {L('/support', <MessageCircle size={18} />, 'التواصل مع المدير')}
        <div className="grow" />
        <a href="#" onClick={(e) => { e.preventDefault(); A.logout(); nav('/login'); }}><LogOut size={18} />خروج</a>
      </aside>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
      <div className="pmain">
        <div className="ptop">
          <button className="icon-btn burger" onClick={() => setOpen(true)} aria-label="القائمة"><Menu size={20} /></button>
          <b className="grow">{r.name}</b>
          <span className={`badge ${r.manualOpen ? 'ok' : 'bad'}`}>{r.manualOpen ? 'مفتوح' : 'مغلق'}</span>
          <button className="icon-btn" title="صوت التنبيه" onClick={() => { const v = !sound; setSound(v); localStorage.setItem('mrp.sound', v ? '1' : '0'); if (v) { unlockAudio(); playAlert(1); if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } }} aria-label="صوت التنبيه">{sound ? <Volume2 size={20} /> : <VolumeX size={20} />}</button>
          <button className="icon-btn" onClick={theme.toggle} aria-label="الوضع">{theme.theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button>
          <button className="icon-btn" onClick={() => { A.markNotificationsRead(u.id); nav('/orders'); }} aria-label="الإشعارات"><Bell size={20} />{unread > 0 && <span className="dot">{unread}</span>}</button>
        </div>
        <div className="pbody page"><Outlet /></div>
      </div>
      {banner && newCount > 0 && <div className="alert-banner" onClick={() => { setBanner(false); nav('/orders'); }}><Bell size={24} />طلب جديد بانتظار قبولك ({newCount}) — اضغط للعرض</div>}
    </div>
  );
}
