import { Banknote, Bell, Bike, Check, Clock, LogOut, MapPin, Moon, Navigation, PackageCheck, Phone, Sun, Target, User as UserIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { api, logout, useConfig, useQuery, useText, useUser } from '@shared/client';
import { ConnectionBar, Empty, ErrorBoundary, Logo, QueryState, Stat, StatusBadge, ToastProvider, Toggle, useAction, useMoney } from '@shared/components/ui';
import { NoticesPage, useNotices } from '@shared/components/Notices';
import { PrivacyPage } from '@shared/components/Privacy';
import { DeleteAccountCard, PasswordCard, SessionsCard } from '@shared/components/Security';
import Login from '@shared/Login';
import { PushCard, pushOn, usePush } from '@shared/push';
import { useAppBoot } from '@shared/theme';
import type { CashGroup, Driver, Order } from '@shared/types';
import { counted, fmtDate, geo, mapsUrl, notify, playAlert, timeAgo, unlockAudio } from '@shared/utils';

interface OfferRow { id: string; number: string; partnerName: string; partnerAddress: string; address: string; zone: string; total: number; deliveryFee: number; items: number; readyAt: number }
interface Day { done: number; goal: number; bonus: number; due: number }
const ON = ['delivery.', 'order.', 'driver.']; const PUSH = 'فعّلها ليصلك الطلب الجاهز والتطبيق مغلق أو الشاشة مطفأة.';
const Guard = () => (useUser()?.role === 'driver' ? <Outlet /> : <Navigate to="/login" replace />);

/** Sends the location only while on duty; stops as soon as the driver goes off duty or closes the app. */
function useLocationSharing(on: boolean) {
  const [state, setState] = useState<'off' | 'ok' | 'denied'>('off'); const last = useRef(0);
  useEffect(() => {
    if (!on || !geo) { setState('off'); return; }
    const id = geo.watchPosition((p) => { setState('ok'); if (Date.now() - last.current < 15_000) return; last.current = Date.now(); api('POST', '/api/driver/location', { lat: p.coords.latitude, lng: p.coords.longitude }).catch(() => { last.current = 0; }); }, (e) => { if (e.code === 1) setState('denied'); }, { enableHighAccuracy: false, maximumAge: 15_000, timeout: 30_000 });
    return () => geo.clearWatch(id);
  }, [on]);
  return state;
}

function Layout({ theme }: { theme: { theme: string; toggle: () => void } }) {
  const s = useConfig().settings; const notice = useText()('driver.notice', ''); const nav = useNavigate(); const unread = useNotices();
  useEffect(() => { const h = () => unlockAudio(); window.addEventListener('pointerdown', h, { once: true }); return () => window.removeEventListener('pointerdown', h); }, []);
  const L = (to: string, icon: React.ReactNode, label: string) => <NavLink to={to} end className={({ isActive }) => (isActive ? 'active' : '')}>{icon}<span>{label}</span></NavLink>;
  return <div className="shell"><header className="topbar"><div className="in"><div className="brand"><Logo src={s.platformLogo} name={s.platformName} /><span>{s.platformName} للسائقين</span></div><div className="grow" /><button className="icon-btn" onClick={() => nav('/notifications')} aria-label="الإشعارات"><Bell size={20} />{unread > 0 && <span className="dot">{unread}</span>}</button><button className="icon-btn" onClick={theme.toggle} aria-label="تبديل الوضع">{theme.theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button></div></header>
    <main className="container page">{notice && <div className="card notice">{notice}</div>}<Outlet /></main>
    <nav className="bottom-nav" aria-label="التنقل" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}>{L('/', <Bike size={22} />, 'التوصيل')}{L('/history', <Clock size={22} />, 'السجل')}{L('/account', <UserIcon size={22} />, 'حسابي')}</nav></div>;
}

function Delivery({ o, refresh }: { o: Order; refresh: () => void }) {
  const money = useMoney(); const { run, busy } = useAction(); const picked = o.deliveryStatus === 'picked_up'; const cash = o.paymentStatus !== 'paid';
  const step = (s: 'pickup' | 'deliver', ok: string) => run(async () => { try { await api('POST', `/api/driver/deliveries/${o.id}/${s}`); } finally { refresh(); } }, ok);
  const Place = ({ title, text, phone, lat, lng, on }: { title: string; text: string; phone?: string; lat?: number | null; lng?: number | null; on: boolean }) => <div className="card flat" style={{ opacity: on ? 1 : .6, marginTop: 8 }}><div className="muted small">{title}</div>{text ? <b>{text}</b> : <span className="small">لم يُكتب العنوان{phone ? '، اتصل لمعرفته' : ''}</span>}<div className="row wrap" style={{ marginTop: 8 }}>{(!!text || lat != null) && <a className="btn sm ghost" target="_blank" rel="noreferrer" href={mapsUrl(lat, lng, text)}><Navigation size={15} />الخريطة</a>}{phone && <a className="btn sm ghost" href={`tel:${phone}`}><Phone size={15} />اتصال</a>}</div></div>;
  return <div className="card order-card" data-delivery={o.number}><div className="row between"><b style={{ fontSize: '1.15rem' }}>{o.number}</b><StatusBadge s={o.status} /></div>
    <Place title={`الاستلام من ${o.partnerName}`} text={o.partnerAddress ?? ''} phone={o.partnerPhone} lat={o.partnerLat} lng={o.partnerLng} on={!picked} />
    <Place title={`التسليم إلى ${o.customerName}`} text={`${o.address}${o.zone ? ` (${o.zone})` : ''}`} phone={o.customerPhone} lat={o.addressLat} lng={o.addressLng} on={picked} />
    <div style={{ margin: '10px 0' }}>{o.items.map((i, k) => <div key={k} className="small"><b>{i.qty}×</b> {i.name} <span className="muted">{i.sizeName}</span></div>)}{o.note && <div className="small">📝 {o.note}</div>}</div>
    <div className="row between card flat"><span>{cash ? 'حصّل من الزبون' : `مدفوع مسبقاً${o.paymentName && o.paymentKind !== 'cash' ? ` عبر ${o.paymentName}` : ''}، لا تأخذ مالاً`}</span>{cash && <b className="price" style={{ fontSize: '1.2rem' }}>{money(o.total)}</b>}</div>
    {picked ? <button className="btn ok block" style={{ marginTop: 12 }} disabled={busy} onClick={() => window.confirm(cash ? `هل سلّمت الطلب وحصّلت ${money(o.total)}؟` : 'هل سلّمت الطلب؟') && step('deliver', 'تم التسليم')}><Check size={18} />سلّمت الطلب</button> : <button className="btn block" style={{ marginTop: 12 }} disabled={busy} onClick={() => step('pickup', 'استلمت الطلب')}><PackageCheck size={18} />استلمت الطلب من المتجر</button>}</div>;
}

/** Today's goal and the bonus for reaching it. */
function DayGoal({ day }: { day: Day }) {
  const money = useMoney(); if (!day.goal) return day.due > 0 ? <div className="card flat row between" data-due={day.due}><span>مكافآت لك عند الإدارة</span><b className="price">{money(day.due)}</b></div> : null; const left = day.goal - day.done; const ok = left <= 0;
  return <div className={`card free-bar ${ok ? 'done' : ''}`} data-goal={day.done}><div className="row between"><b className="row" style={{ gap: 8 }}><Target size={20} />هدف اليوم</b><b>{day.done} من {day.goal}</b></div><div className="free-line" style={{ marginTop: 10 }}><i style={{ width: `${Math.min(100, Math.max(4, day.done / day.goal * 100))}%` }} /></div><div className="small" style={{ marginTop: 8 }}>{ok ? <b>بلغت الهدف وربحت {money(day.bonus)}</b> : <>بقي {counted(left, 'توصيلة واحدة', 'توصيلتان', 'توصيلات', 'توصيلة')} لتربح <b>{money(day.bonus)}</b></>}</div>{day.due > 0 && <div className="hint">مكافآت لم تُدفع لك بعد: {money(day.due)}</div>}</div>;
}
/** Order cash still in the driver's pocket, and who it belongs to. */
function MyCash({ cash }: { cash: CashGroup[] }) {
  const money = useMoney(); const [open, setOpen] = useState(false); if (!cash.length) return null; const sum = cash.reduce((n, g) => n + g.amount, 0);
  return <div className="card" data-cash={sum}><button className="row between plain" onClick={() => setOpen(!open)} aria-expanded={open}><span className="row"><span className="push-ic"><Banknote size={20} /></span><span><b>نقود معك</b><span className="hint" style={{ display: 'block' }}>{open ? 'تُحذف من هنا بعد أن يؤكد المستلم' : 'اضغط لترى لمن تسلّمها'}</span></span></span><b className="price" style={{ fontSize: '1.15rem' }}>{money(sum)}</b></button>
    {open && cash.map((g) => <div key={g.to + g.partnerId} style={{ marginTop: 12 }}><div className="row between"><b>{g.to === 'platform' ? 'سلّمها للإدارة' : `سلّمها إلى ${g.name}`}</b><b className="nowrap">{money(g.amount)}</b></div>{g.orders.map((o) => <div key={o.id} className="row between small muted" style={{ padding: '3px 0' }}><span>{o.number} • {timeAgo(o.at)}</span><span>{money(o.total)}</span></div>)}</div>)}</div>;
}
function Work() {
  const money = useMoney(); const { run, busy } = useAction(); const me = useQuery<{ driver: Driver; dispatchMode: string; cash: CashGroup[]; day: Day }>('/api/driver/me', { on: ON }); const d = me.data?.driver;
  const off = useQuery<{ offers: OfferRow[] }>(d?.online ? '/api/driver/offers' : null, { on: ON, poll: 20_000 }); const act = useQuery<{ deliveries: Order[] }>('/api/driver/deliveries?active=1', { on: ON, poll: 30_000 }); const loc = useLocationSharing(!!d?.online);
  const offers = d?.online ? off.data?.offers ?? [] : []; const active = act.data?.deliveries ?? []; const seen = useRef(new Set<string>());
  useEffect(() => { const fresh = [...offers, ...active].filter((o) => !seen.current.has(o.id)); fresh.forEach((o) => seen.current.add(o.id)); if (!fresh.length) return; playAlert(3); if (!pushOn()) notify('طلب توصيل', fresh.length > 1 ? `${fresh.length} طلبات` : fresh[0].number); }, [offers, active]); // eslint-disable-line
  const all = () => { me.refetch(); off.refetch(); act.refetch(); };
  if (!d) return me.error?.code === 'DRIVER_NOT_APPROVED' ? <Empty icon={<Clock size={36} />} text={me.error.message} /> : <QueryState q={me} />;
  return <div className="col">
    <div className={`card row between duty ${d.online ? 'on' : ''}`}><div><b style={{ fontSize: '1.1rem' }}>{d.online ? 'أنت متاح للتوصيل' : 'أنت خارج الدوام'}</b><div className="small muted">{!d.online ? 'لا يُسجَّل موقعك خارج الدوام' : loc === 'ok' ? 'يُشارك موقعك مع الإدارة أثناء الدوام' : loc === 'denied' ? (isSecureContext ? 'اسمح بالوصول إلى الموقع ليراك المدير' : 'لا يُرسَل موقعك في نسخة التجربة، ويعمل على الخادم الحقيقي') : 'ننتظر تحديد الموقع…'}</div></div><Toggle on={d.online} label="متاح" onChange={(v) => run(async () => { await api('POST', '/api/driver/online', { online: v }); all(); })} /></div>
    <PushCard prompt text={PUSH} />
    {active.map((o) => <Delivery key={o.id} o={o} refresh={all} />)}
    <DayGoal day={me.data!.day} /><MyCash cash={me.data!.cash} />
    {d.online && !active.length && <><h3>طلبات جاهزة للتوصيل</h3>{offers.map((o) => <div key={o.id} className="card" data-offer={o.number}><div className="row between"><b>{o.number}</b><span className="muted small">{timeAgo(o.readyAt)}</span></div><div className="row" style={{ marginTop: 6 }}><MapPin size={16} color="var(--brand)" /><span>{o.partnerName}<span className="muted small"> {o.partnerAddress}</span></span></div><div className="row"><Navigation size={16} color="var(--ok)" /><span>{o.address}{o.zone && ` (${o.zone})`}</span></div><div className="row between" style={{ marginTop: 8 }}><span className="small">{o.items} صنف • أجرة التوصيل {money(o.deliveryFee)}</span><b className="price">{money(o.total)}</b></div><button className="btn ok block" style={{ marginTop: 10 }} disabled={busy} onClick={() => run(async () => { try { await api('POST', `/api/driver/offers/${o.id}/accept`); } finally { all(); } }, 'الطلب لك')}>قبول التوصيل</button></div>)}{off.data && !offers.length && <Empty icon={<Bike size={36} />} text={me.data?.dispatchMode === 'manual' ? 'بانتظار أن يسند إليك المدير طلباً' : 'لا توجد طلبات جاهزة الآن. سيصلك تنبيه.'} />}</>}
  </div>;
}
function History() {
  const money = useMoney(); const me = useQuery<{ driver: Driver }>('/api/driver/me', { on: ON }); const q = useQuery<{ deliveries: Order[] }>('/api/driver/deliveries?active=0', { on: ON });
  return <><h2 style={{ marginBottom: 12 }}>سجل التوصيل</h2>{me.data && <div className="grid g2"><Stat icon={<Check size={22} />} label="توصيلات مكتملة" value={me.data.driver.completed} /><Stat icon={<Clock size={22} />} label="ملغاة" value={me.data.driver.cancelled} /></div>}<div style={{ height: 12 }} /><QueryState q={q} />{q.data && (q.data.deliveries.length ? <div className="col">{q.data.deliveries.map((o) => <div key={o.id} className="card flat"><div className="row between"><b>{o.number}</b><StatusBadge s={o.status} /></div><div className="muted small">{o.partnerName} ← {o.address}</div><div className="row between small"><span>{fmtDate(o.deliveredAt ?? o.updatedAt)}</span><b>{money(o.total)}</b></div></div>)}</div> : <Empty text="لا توجد توصيلات سابقة" />)}</>;
}
function Account() { const u = useUser(); const nav = useNavigate(); const { run } = useAction(); return <div className="col" style={{ maxWidth: 560, margin: 'auto' }}><h2>حسابي</h2><div className="card"><b>{u?.name}</b><div className="muted small" dir="ltr">{u?.phone}</div></div><PushCard text={PUSH} /><PasswordCard /><SessionsCard /><button className="btn danger" onClick={() => run(async () => { await api('POST', '/api/driver/online', { online: false }, { timeout: 6000 }).catch(() => { /* no internet: still sign out here */ }); await logout(); nav('/login'); })}><LogOut size={18} />إنهاء الدوام والخروج</button><div className="row between wrap"><NavLink className="link-btn" to="/privacy">سياسة الخصوصية</NavLink><DeleteAccountCard warn="يُحذف اسمك ورقمك فوراً ولن تستقبل طلبات بعدها." /></div></div>; }

export default function App() {
  const t = useAppBoot(' للسائقين'); usePush();
  return <ErrorBoundary><ToastProvider><ConnectionBar /><Routes><Route path="login" element={<Login app="driver" subtitle="دخول السائقين" />} /><Route element={<Guard />}><Route element={<Layout theme={t} />}><Route index element={<Work />} /><Route path="history" element={<History />} /><Route path="account" element={<Account />} /><Route path="notifications" element={<NoticesPage />} /><Route path="privacy" element={<PrivacyPage />} /></Route></Route><Route path="*" element={<Navigate to="/" replace />} /></Routes></ToastProvider></ErrorBoundary>;
}
