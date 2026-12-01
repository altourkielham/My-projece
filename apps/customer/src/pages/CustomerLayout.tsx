import { Bell, MapPin, Moon, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AddressModal, useAddress } from '../components/Address';
import { Logo } from '@shared/components/ui';
import { Welcome } from '../components/Welcome';
import { useCart, useDB, useSessionUser, visibleNotifications } from '@shared/store';

/** Quick lightning streak across the screen on every page change. */
function BoltSweep() {
  const { pathname } = useLocation(); const [k, setK] = useState(0); const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } setK((x) => x + 1); }, [pathname]);
  return k ? <div key={k} className="bolt-sweep" aria-hidden="true" /> : null;
}

/** Bottom-nav icon from the brand icon set (alpha masks, recoloured by CSS). */
const NavIcon = ({ n }: { n: string }) => <i className="nav-ico" style={{ WebkitMaskImage: `url(${import.meta.env.BASE_URL}icons/${n}.png)`, maskImage: `url(${import.meta.env.BASE_URL}icons/${n}.png)` }} />;

export default function CustomerLayout({ theme }: { theme: { theme: string; toggle: () => void } }) {
  const db = useDB();
  const user = useSessionUser();
  const cart = useCart();
  const nav = useNavigate();
  const loc = useLocation();
  const address = useAddress();
  const [addrOpen, setAddrOpen] = useState(false);
  const unread = user ? visibleNotifications(db, user).filter((n) => !n.readBy.includes(user.id)).length : 0;
  const cnt = cart.lines.reduce((s, l) => s + l.qty, 0);
  const item = (to: string, icon: React.ReactNode, label: string, end = false, badge = 0) => (
    <NavLink to={to} end={end} {...(to === '/cart' ? { 'data-cart-target': '' } : {})} className={({ isActive }) => (isActive ? 'active' : '')}>{icon}<span>{label}</span>{badge > 0 && <i key={badge} className="cnt" style={{ fontStyle: 'normal' }}>{badge}</i>}</NavLink>
  );
  return (
    <div className="shell">
      <header className="topbar"><div className="in">
        <NavLink to="/" className="brand"><Logo src={db.settings.platformLogo} name={db.settings.platformName} /><span className="hide-sm">{db.settings.platformName}</span></NavLink>
        <button className="addr-chip grow" style={{ flex: '0 1 auto' }} onClick={() => setAddrOpen(true)}><MapPin size={16} color="var(--brand)" /><span>{address || 'حدّد عنوانك'}</span></button>
        <div className="grow" />
        <button className="icon-btn" onClick={theme.toggle} aria-label="تبديل الوضع">{theme.theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button>
        <button className="icon-btn" onClick={() => nav(user ? '/notifications' : '/login')} aria-label="الإشعارات"><Bell size={20} />{unread > 0 && <span className="dot">{unread}</span>}</button>
      </div></header>
      <main className="container page" key={loc.pathname}><Outlet /></main>
      <nav className="bottom-nav" aria-label="التنقل">
        {item('/', <NavIcon n="home" />, 'الرئيسية', true)}
        {item('/restaurants', <NavIcon n="browse" />, 'تصفّح')}
        {item('/cart', <NavIcon n="cart" />, 'السلة', false, cnt)}
        {item('/orders', <NavIcon n="orders" />, 'طلباتي')}
        {item(user ? '/profile' : '/login', <NavIcon n="profile" />, user ? 'حسابي' : 'دخول')}
      </nav>
      <BoltSweep />
      <Welcome />
      {addrOpen && <AddressModal onClose={() => setAddrOpen(false)} />}
      <style>{`@media (max-width:520px){.hide-sm{display:none}}`}</style>
    </div>
  );
}
