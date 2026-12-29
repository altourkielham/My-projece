import { BarChart3, Bell, Clock, Inbox, FolderTree, LayoutDashboard, LogOut, Menu, MessageCircle, Moon, Package, Receipt, Settings, Shield, Sparkles, Sun, Tag, Volume2, VolumeX, Wallet, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { logout, storage, useQuery, useText } from '@shared/client';
import { useNotices } from '@shared/components/Notices';
import { Logo, QueryState } from '@shared/components/ui';
import { pushOn } from '@shared/push';
import { brandStyle } from '@shared/theme';
import type { Order } from '@shared/types';
import { closedText, notify, playAlert, unlockAudio } from '@shared/utils';
import { MeCtx, type Me } from '../ctx';

export default function OwnerLayout({ theme }: { theme: { theme: string; toggle: () => void } }) {
  const nav = useNavigate(); const notice = useText()('partner.notice', ''); const [open, setOpen] = useState(false); const [sound, setSound] = useState(() => storage.get('sound', true)); const [banner, setBanner] = useState(false);
  const q = useQuery<Me>('/api/partner/me', { on: ['public.catalog'] }); const nq = useQuery<{ orders: Order[] }>('/api/partner/orders?status=new&limit=50', { on: ['order.'], poll: 30_000 });
  const unread = useNotices({ loud: (n) => !n.title.startsWith('طلب جديد') }); // new orders already ring by themselves
  const newCount = nq.data?.orders.length ?? 0; const prev = useRef<number | null>(null);
  useEffect(() => { const h = () => unlockAudio(); window.addEventListener('pointerdown', h, { once: true }); return () => window.removeEventListener('pointerdown', h); }, []);
  useEffect(() => { if (!nq.data) return; if (newCount > (prev.current ?? 0)) { setBanner(true); if (sound) playAlert(3); if (!pushOn()) notify('طلب جديد', newCount === 1 ? 'طلب واحد بانتظار ردك' : newCount === 2 ? 'طلبان بانتظار ردك' : `${newCount} ${newCount <= 10 ? 'طلبات' : 'طلباً'} بانتظار ردك`); } if (!newCount) setBanner(false); prev.current = newCount; }, [newCount, nq.data]); // eslint-disable-line
  useEffect(() => { if (!newCount || !sound) return; const t = setInterval(() => playAlert(2), 12_000); return () => clearInterval(t); }, [newCount, sound]); // keeps ringing while orders wait
  if (!q.data) return <div className="login-wrap"><div className="card login-card"><QueryState q={q} /><button className="btn line block" style={{ marginTop: 12 }} onClick={() => logout()}>خروج</button></div></div>;
  const r = q.data.partner; const p = q.data.permissions; const can = (k: string) => p[k] !== false;
  const L = (to: string, icon: React.ReactNode, label: string, badge = 0) => <NavLink to={to} end={to === '/'} onClick={() => setOpen(false)} className={({ isActive }) => (isActive ? 'active' : '')}>{icon}<span>{label}</span>{badge > 0 && <span className="badge">{badge}</span>}</NavLink>;
  return (
    <MeCtx.Provider value={{ me: q.data, q }}>
      <div className="panel" style={brandStyle(r.color, r.color2)}>
        <aside className={`side ${open ? 'open' : ''}`}>
          <div className="brand"><Logo src={r.logo} name={r.name} color={r.color} /><div><div>{r.name}</div><div className="small" style={{ opacity: .6, fontWeight: 500 }}>لوحة الشريك</div></div></div>
          {L('/', <LayoutDashboard size={18} />, 'نظرة عامة')}{L('/orders', <Receipt size={18} />, 'الطلبات', newCount)}
          {can('products') && <><div className="sec">القائمة</div>{L('/products', <Package size={18} />, 'المنتجات')}{L('/categories', <FolderTree size={18} />, 'الأقسام')}{L('/studio', <Sparkles size={18} />, 'استوديو الصور')}</>}{can('offers') && L('/offers', <Tag size={18} />, 'العروض والكوبونات')}
          <div className="sec">النشاط</div>{can('hours') && L('/hours', <Clock size={18} />, 'أوقات العمل والفتح')}{L('/settings', <Settings size={18} />, 'بيانات النشاط')}
          <div className="sec">التقارير</div>{L('/stats', <BarChart3 size={18} />, 'الإحصائيات والتقارير')}{can('finance') && L('/finance', <Wallet size={18} />, 'الأرباح والمستحقات')}{L('/notifications', <Inbox size={18} />, 'الإشعارات', unread)}{L('/support', <MessageCircle size={18} />, 'التواصل مع المدير')}{L('/security', <Shield size={18} />, 'الحساب والأجهزة')}
          <div className="grow" /><button className="side-btn" onClick={() => logout().then(() => nav('/login'))}><LogOut size={18} />خروج</button>
        </aside>
        <div className={`scrim ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
        <div className="pmain">
          <div className="ptop"><button className="icon-btn burger" onClick={() => setOpen(true)} aria-label="القائمة"><Menu size={20} /></button><b className="grow ellipsis">{r.name}</b><span title={r.isOpen ? 'مفتوح' : closedText(r)} className={`badge state ${r.isOpen ? 'ok' : 'bad'}`}>{r.isOpen ? 'مفتوح' : closedText(r)}</span>
            <button className="icon-btn" onClick={() => { const v = !sound; setSound(v); storage.set('sound', v); if (v) { unlockAudio(); playAlert(1); if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } }} aria-label={sound ? 'كتم صوت التنبيه' : 'تشغيل صوت التنبيه'}>{sound ? <Volume2 size={20} /> : <VolumeX size={20} />}</button>
            <button className="icon-btn" onClick={theme.toggle} aria-label="تبديل الوضع">{theme.theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button>{newCount > 0 && <button className="icon-btn" onClick={() => nav('/orders')} aria-label="الطلبات الجديدة"><Receipt size={20} /><span className="dot">{newCount}</span></button>}<button className="icon-btn" onClick={() => nav('/notifications')} aria-label="الإشعارات"><Bell size={20} />{unread > 0 && <span className="dot">{unread}</span>}</button></div>
          <div className="pbody page">{notice && <div className="card notice">{notice}</div>}{r.status === 'suspended' && <div className="card notice">نشاطك معلّق من الإدارة ولا يظهر للزبائن.</div>}<Outlet /></div>
        </div>
        {banner && newCount > 0 && <div className="alert-banner" role="alert"><button className="go" onClick={() => { setBanner(false); nav('/orders'); }}><Bell size={24} />طلب جديد بانتظار قبولك ({newCount}) — اضغط للعرض</button><button className="hide" aria-label="إخفاء التنبيه" onClick={() => setBanner(false)}><X size={20} /></button></div>}
      </div>
    </MeCtx.Provider>
  );
}
