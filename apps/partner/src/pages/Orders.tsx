import { Check, ChefHat, PackageCheck, Receipt, ShoppingBag, TrendingUp, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useQuery } from '@shared/client';
import { Rank } from '@shared/components/Reports';
import { Empty, Modal, QueryState, Stat, StatusBadge, Tabs, Toggle, useAction, useMoney, useToast, useToday } from '@shared/components/ui';
import { PushCard } from '@shared/push';
import { CashCard } from '@shared/components/Cash';
import type { CashGroup, Order } from '@shared/types';
import { PAY_LABEL, timeAgo } from '@shared/utils';
import { useMe, useSave } from '../ctx';

const REASONS = ['ضغط كبير حالياً', 'الصنف غير متوفر', 'خارج نطاق التوصيل', 'سبب آخر']; const ON = ['order.', 'delivery.'];
export function OrderCard({ o, refresh }: { o: Order; refresh: () => Promise<void> }) {
  const money = useMoney(); const toast = useToast(); const { me } = useMe(); const { run, busy } = useAction(); const [m, setM] = useState<'acc' | 'rej' | null>(null); const [mins, setMins] = useState(me.partner.prepMinutes); const [reason, setReason] = useState(REASONS[0]); const [other, setOther] = useState('');
  const go = (to: string, extra: object = {}, ok?: string) => run(async () => { try { await api('POST', `/api/partner/orders/${o.id}/status`, { to, ...extra }); setM(null); } finally { await refresh(); } }, ok);
  const next = { accepted: ['preparing', 'بدء التجهيز', <ChefHat size={16} />], preparing: ['ready', 'الطلب جاهز', <PackageCheck size={16} />], ready: o.driverId ? null : ['completed', 'سلّمته بنفسي', <Check size={16} />] }[o.status as string] as [string, string, React.ReactNode] | null | undefined;
  return (
    <div className={`card order-card ${o.status === 'new' ? 'new' : ''}`} data-order={o.number}>
      <div className="row between"><b style={{ fontSize: '1.1rem' }}>{o.number}</b><StatusBadge s={o.status} /></div><div className="muted small">{o.customerName} • <a href={`tel:${o.customerPhone}`} dir="ltr">{o.customerPhone}</a> • {timeAgo(o.createdAt)}</div>
      <div style={{ margin: '8px 0' }}>{o.items.map((i, k) => <div key={k}><b>{i.qty}× {i.name}</b> <span className="muted small">{[i.sizeName, ...i.options.map((x) => x.name)].filter(Boolean).join(' • ')}</span>{i.note && <div className="small" style={{ color: 'var(--warn)' }}>📝 {i.note}</div>}</div>)}</div>
      {o.note && <div className="small">ملاحظة الطلب: {o.note}</div>}<div className="small muted">{o.address}{o.zone && ` (${o.zone})`}</div><div className="row between" style={{ marginTop: 8 }}><span className="small">{o.paymentName} • {o.paymentKind !== 'cash' && o.paymentStatus === 'paid' ? <span className="badge ok">مدفوع للمنصة، لا تستلم مالاً</span> : PAY_LABEL[o.paymentStatus]}</span><b className="price">{money(o.total)}</b></div>{o.pointsValue + (o.discountPlatform ?? 0) > 0 && <div className="small muted">خصم {money(o.pointsValue + (o.discountPlatform ?? 0))} تدفعه لك المنصة</div>}
      {(o.rejectReason || o.cancelReason) && <div className="small" style={{ color: 'var(--bad)' }}>السبب: {o.rejectReason || o.cancelReason}</div>}{o.status === 'ready' && <div className="small">{o.driverName ? `السائق: ${o.driverName} — بانتظار الاستلام` : 'بانتظار سائق'}</div>}{o.status === 'out_for_delivery' && <div className="small">مع السائق {o.driverName}</div>}
      {o.status === 'new' && <div className="row" style={{ marginTop: 10 }}><button className="btn ok grow" disabled={busy} onClick={() => setM('acc')}><Check size={18} />قبول</button><button className="btn danger" disabled={busy} onClick={() => setM('rej')}><X size={18} />رفض</button></div>}
      {next && <div className="row" style={{ marginTop: 10 }}><button className="btn grow" disabled={busy} onClick={() => go(next[0])}>{next[2]}{next[1]}</button>{['accepted', 'preparing'].includes(o.status) && <button className="btn line" disabled={busy} onClick={() => setM('rej')}>إلغاء</button>}</div>}
      {m === 'acc' && <Modal title={`قبول ${o.number}`} onClose={() => setM(null)}><div className="field"><label htmlFor={`m${o.id}`}>مدة التجهيز (بالدقائق)</label><input id={`m${o.id}`} className="input" type="number" min={1} max={600} value={mins} onChange={(e) => setMins(+e.target.value)} /></div><div className="pill-row" style={{ marginBottom: 12 }}>{[10, 20, 30, 45, 60].map((x) => <button key={x} className={`chip ${mins === x ? 'on' : ''}`} onClick={() => setMins(x)}>{x}</button>)}</div><button className="btn ok block" disabled={busy} onClick={() => go('accepted', { prepMinutes: Math.min(600, Math.max(1, Math.round(mins) || 30)) }, 'قُبل الطلب')}>تأكيد القبول</button></Modal>}
      {m === 'rej' && <Modal title={`${o.status === 'new' ? 'رفض' : 'إلغاء'} ${o.number}`} onClose={() => setM(null)}>{REASONS.map((x) => <label key={x} className={`opt ${reason === x ? 'on' : ''}`}><input type="radio" name="r" checked={reason === x} onChange={() => setReason(x)} />{x}</label>)}{reason === 'سبب آخر' && <input className="input" placeholder="اكتب السبب" aria-label="السبب" maxLength={200} value={other} onChange={(e) => setOther(e.target.value)} />}<button className="btn danger block" style={{ marginTop: 12 }} disabled={busy} onClick={() => { const t = reason === 'سبب آخر' ? other.trim() : reason; if (!t) return toast('اكتب السبب', 'bad'); go(o.status === 'new' ? 'rejected' : 'cancelled', { reason: t }); }}>تأكيد</button></Modal>}
    </div>
  );
}
const TABS = [['new', 'جديدة'], ['accepted', 'مقبولة'], ['preparing', 'قيد التجهيز'], ['ready', 'جاهزة'], ['out_for_delivery', 'مع السائق'], ['completed', 'مكتملة'], ['cancelled,rejected', 'ملغاة/مرفوضة']] as const;
export function OwnerOrders() {
  const [tab, setTab] = useState<string>('new'); const [n, setN] = useState(30); const q = useQuery<{ orders: Order[]; counts: Record<string, number> }>(`/api/partner/orders?status=${tab}&limit=${n}`, { on: ON, poll: 30_000 }); const c = q.data?.counts ?? {};
  return <><h2 style={{ marginBottom: 12 }}>الطلبات</h2><Tabs value={tab} onChange={(t) => { setTab(t); setN(30); }} tabs={TABS.map(([id, label]) => ({ id: id as string, label, n: id.includes('completed') || id.includes('cancelled') ? 0 : c[id] ?? 0 }))} /><QueryState q={q} />{q.data && (q.data.orders.length ? <div className="grid g2">{q.data.orders.map((o) => <OrderCard key={o.id} o={o} refresh={q.refetch} />)}</div> : <Empty text="لا توجد طلبات في هذا القسم" />)}{q.data?.orders.length === n && n < 200 && <button className="btn ghost block" style={{ marginTop: 12 }} onClick={() => setN(Math.min(200, n + 50))}>عرض المزيد</button>}<p className="hint">جميع الطلبات محفوظة في السجل المركزي ولا يمكن حذفها.</p></>;
}
/** Cash that drivers collected for this store and have not brought yet. */
export function DriverCash() {
  const q = useQuery<{ drivers: CashGroup[] }>('/api/partner/driver-cash', { on: ['order.status', 'driver.cash'] }); if (!q.data?.drivers.length) return null;
  return <><div className="section-title"><h2>نقودك مع السائقين</h2></div><div className="col">{q.data.drivers.map((g) => <CashCard key={g.driverId} g={g} title={g.driverName} receive={async (orders) => { await api('POST', `/api/partner/driver-cash/${g.driverId}`, { orders }); await q.refetch(); }} />)}</div></>;
}
export function OwnerDashboard() {
  const { me } = useMe(); const save = useSave(); const { queue } = useAction(); const money = useMoney(); const from = useToday(); const s = useQuery<{ stats: any; topProducts: { name: string; qty: number }[] }>(`/api/partner/stats?from=${from}`, { on: ON }); const all = useQuery<{ topProducts: { name: string; qty: number }[] }>('/api/partner/stats', { on: ['order.'] }); const w = useQuery<{ orders: Order[] }>('/api/partner/orders?status=new&limit=4', { on: ON }); const r = me.partner;
  return (<>
    <div className="row between wrap" style={{ marginBottom: 14 }}><h2>مرحباً، {r.name}</h2><div className="row card flat" style={{ padding: '8px 14px' }}><b>{r.manualOpen ? 'مفتوح لاستقبال الطلبات' : 'مغلق مؤقتاً'}</b><Toggle on={r.manualOpen} onChange={(v) => queue(() => save({ manualOpen: v }))} label="فتح/إغلاق" /></div></div>
    <PushCard prompt text="فعّلها ليصلك الطلب الجديد والتطبيق مغلق أو الشاشة مطفأة." />
    {!me.products.length && <div className="card notice"><b>ابدأ بإضافة أول منتج</b><div className="small">بعدها يظهر متجرك جاهزاً للزبائن.</div><Link className="btn sm" style={{ marginTop: 8 }} to="/products">إضافة منتج</Link></div>}
    <div className="grid g3"><Stat icon={<Receipt size={22} />} label="طلبات اليوم" value={s.data?.stats.total ?? '…'} /><Stat icon={<ShoppingBag size={22} />} label="قيد التنفيذ" value={s.data?.stats.active ?? '…'} /><Stat icon={<TrendingUp size={22} />} label="مبيعات اليوم (مكتملة)" value={s.data ? money(s.data.stats.revenue) : '…'} /><Stat icon={<Check size={22} />} label="مكتملة اليوم" value={s.data?.stats.completed ?? '…'} /></div>
    {!!w.data?.orders.length && <><div className="section-title"><h2>طلبات تنتظر قبولك</h2><Link to="/orders" className="small more">كل الطلبات</Link></div><div className="grid g2">{w.data.orders.map((o) => <OrderCard key={o.id} o={o} refresh={w.refetch} />)}</div></>}
    <DriverCash />
    <div className="section-title"><h2>الأكثر طلباً (30 يوماً)</h2></div><div className="card"><Rank rows={(all.data?.topProducts ?? []).slice(0, 5).map((x) => ({ name: x.name, value: x.qty }))} empty="ستظهر هنا بعد أول طلبات." /></div>
  </>);
}
