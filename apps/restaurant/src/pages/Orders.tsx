import { Check, ChefHat, PackageCheck, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, Modal, Stat, StatusBadge, Tabs, Toggle, useMoney, useToast } from '@shared/components/ui';
import { A, useDB } from '@shared/store';
import type { Order, OrderStatus } from '@shared/types';
import { fmtDate, timeAgo } from '@shared/utils';
import { useOwnerRestaurant } from './OwnerLayout';
import { Receipt, ShoppingBag, TrendingUp, Wallet } from 'lucide-react';

const REJECT_REASONS = ['المطعم مزدحم حالياً', 'الصنف غير متوفر', 'خارج نطاق التوصيل', 'سبب آخر'];

export function OrderCard({ o, canAct = true }: { o: Order; canAct?: boolean }) {
  const money = useMoney(); const toast = useToast();
  const db = useDB();
  const r = db.restaurants.find((x) => x.id === o.restaurantId)!;
  const [acc, setAcc] = useState(false); const [rej, setRej] = useState(false);
  const [mins, setMins] = useState(r.prepMinutes); const [reason, setReason] = useState(REJECT_REASONS[0]); const [other, setOther] = useState('');
  const next: Partial<Record<OrderStatus, { to: OrderStatus; label: string; icon: React.ReactNode }>> = {
    accepted: { to: 'preparing', label: 'بدء التجهيز', icon: <ChefHat size={16} /> },
    preparing: { to: 'ready', label: 'الطلب جاهز', icon: <PackageCheck size={16} /> },
    ready: { to: 'completed', label: 'تم التسليم / اكتمل', icon: <Check size={16} /> },
  };
  const n = next[o.status];
  return (
    <div className={`card order-card ${o.status === 'new' ? 'new' : ''}`}>
      <div className="row between"><b style={{ fontSize: '1.1rem' }}>{o.number}</b><StatusBadge s={o.status} /></div>
      <div className="muted small">{o.customerName} • <span dir="ltr">{o.customerPhone}</span> • {timeAgo(o.createdAt)}</div>
      <div style={{ margin: '8px 0' }}>{o.items.map((i, k) => <div key={k}><b>{i.qty}× {i.name}</b> <span className="muted small">{[i.sizeName, ...i.options.map((x) => x.name)].filter(Boolean).join(' • ')}</span>{i.note && <div className="small" style={{ color: 'var(--warn)' }}>📝 {i.note}</div>}</div>)}</div>
      {o.note && <div className="small">ملاحظة الطلب: {o.note}</div>}
      <div className="small muted">📍 {o.address}</div>
      <div className="row between" style={{ marginTop: 8 }}><span className="small">{db.paymentMethods.find((p) => p.id === o.paymentMethodId)?.name} • {o.paymentStatus === 'paid' ? 'مدفوع' : 'غير مدفوع'}</span><b className="price">{money(o.total)}</b></div>
      {o.status === 'rejected' && <div className="small" style={{ color: 'var(--bad)' }}>سبب الرفض: {o.rejectReason}</div>}
      {canAct && o.status === 'new' && <div className="row" style={{ marginTop: 10 }}><button className="btn ok grow" onClick={() => setAcc(true)}><Check size={18} />قبول</button><button className="btn danger" onClick={() => setRej(true)}><X size={18} />رفض</button></div>}
      {canAct && n && <div className="row" style={{ marginTop: 10 }}><button className="btn grow" onClick={() => A.setStatus(o.id, n.to)}>{n.icon}{n.label}</button>{o.status === 'accepted' && <button className="btn line" onClick={() => setRej(true)}>إلغاء/رفض</button>}</div>}
      {acc && <Modal title={`قبول ${o.number}`} onClose={() => setAcc(false)}>
        <div className="field"><label>مدة التجهيز (بالدقائق)</label><input className="input" type="number" min={1} value={mins} onChange={(e) => setMins(+e.target.value)} /></div>
        <div className="pill-row" style={{ marginBottom: 12 }}>{[10, 20, 30, 45, 60].map((m) => <button key={m} className={`chip ${mins === m ? 'on' : ''}`} onClick={() => setMins(m)}>{m}</button>)}</div>
        <button className="btn ok block" onClick={() => { A.accept(o.id, mins || 30); setAcc(false); toast('تم قبول الطلب', 'ok'); }}>تأكيد القبول</button>
      </Modal>}
      {rej && <Modal title={`رفض ${o.number}`} onClose={() => setRej(false)}>
        {REJECT_REASONS.map((x) => <div key={x} className={`opt ${reason === x ? 'on' : ''}`} onClick={() => setReason(x)}><input type="radio" readOnly checked={reason === x} />{x}</div>)}
        {reason === 'سبب آخر' && <input className="input" placeholder="اكتب السبب" value={other} onChange={(e) => setOther(e.target.value)} />}
        <button className="btn danger block" style={{ marginTop: 12 }} onClick={() => { const t = reason === 'سبب آخر' ? other.trim() : reason; if (!t) return toast('اكتب السبب', 'bad'); A.reject(o.id, t); setRej(false); }}>تأكيد الرفض</button>
      </Modal>}
    </div>
  );
}

const TABS: { id: string; label: string; st: OrderStatus[] }[] = [
  { id: 'new', label: 'جديدة', st: ['new'] }, { id: 'accepted', label: 'مقبولة', st: ['accepted'] }, { id: 'preparing', label: 'قيد التجهيز', st: ['preparing'] },
  { id: 'ready', label: 'جاهزة', st: ['ready'] }, { id: 'completed', label: 'مكتملة', st: ['completed'] }, { id: 'cancelled', label: 'ملغاة/مرفوضة', st: ['cancelled', 'rejected'] },
];

export function OwnerOrders() {
  const db = useDB(); const r = useOwnerRestaurant()!;
  const [tab, setTab] = useState('new');
  const mine = db.orders.filter((o) => o.restaurantId === r.id && o.status !== 'pending_admin');
  const t = TABS.find((x) => x.id === tab)!;
  const list = mine.filter((o) => t.st.includes(o.status));
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>الطلبات</h2>
      <Tabs value={tab} onChange={setTab} tabs={TABS.map((x) => ({ id: x.id, label: x.label, n: x.id === 'completed' || x.id === 'cancelled' ? 0 : mine.filter((o) => x.st.includes(o.status)).length }))} />
      {list.length ? <div className="grid g2">{list.map((o) => <OrderCard key={o.id} o={o} />)}</div> : <Empty text="لا توجد طلبات في هذا القسم" />}
      <p className="hint">لا يمكن حذف الطلبات؛ جميعها محفوظة في السجل المركزي للمنصة.</p>
    </>
  );
}

export function OwnerDashboard() {
  const db = useDB(); const r = useOwnerRestaurant()!; const money = useMoney();
  const mine = db.orders.filter((o) => o.restaurantId === r.id && o.status !== 'pending_admin');
  const startDay = new Date(); startDay.setHours(0, 0, 0, 0);
  const today = mine.filter((o) => o.createdAt >= startDay.getTime());
  const done = today.filter((o) => o.status === 'completed');
  const sales = done.reduce((s, o) => s + o.subtotal - o.discount, 0);
  const waiting = mine.filter((o) => o.status === 'new');
  const sold: Record<string, number> = {};
  mine.filter((o) => o.status === 'completed').forEach((o) => o.items.forEach((i) => (sold[i.name] = (sold[i.name] || 0) + i.qty)));
  const top = Object.entries(sold).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 14 }}>
        <h2>مرحباً، {r.name}</h2>
        <label className="row card flat" style={{ padding: '8px 14px' }}><b>{r.manualOpen ? 'مفتوح لاستقبال الطلبات' : 'مغلق مؤقتاً'}</b><Toggle on={r.manualOpen} onChange={(v) => A.setRestaurantOpen(r.id, v)} label="فتح/إغلاق" /></label>
      </div>
      {!r.active && <div className="card" style={{ borderColor: 'var(--bad)', marginBottom: 12 }}>⚠️ مطعمك معطّل من قبل الإدارة ولا يظهر للعملاء.</div>}
      <div className="grid g3">
        <Stat icon={<Receipt size={22} />} label="طلبات اليوم" value={today.length} />
        <Stat icon={<ShoppingBag size={22} />} label="بانتظار الرد" value={waiting.length} />
        <Stat icon={<TrendingUp size={22} />} label="مبيعات اليوم (مكتملة)" value={money(sales)} />
        <Stat icon={<Wallet size={22} />} label="مكتملة اليوم" value={done.length} />
      </div>
      {waiting.length > 0 && <><div className="section-title"><h2>طلبات تنتظر قبولك</h2><Link to="/orders" className="small" style={{ color: 'var(--brand)' }}>كل الطلبات</Link></div><div className="grid g2">{waiting.slice(0, 4).map((o) => <OrderCard key={o.id} o={o} />)}</div></>}
      {mine.length === 0 && <div className="card" style={{ marginTop: 14 }}><b>لا توجد طلبات بعد</b><div className="muted small">للمعاينة فقط يمكنك تحميل طلبات تجريبية.</div><button className="btn sm ghost" style={{ marginTop: 8 }} onClick={() => A.loadSampleOrders()}>تحميل طلبات تجريبية</button></div>}
      <div className="section-title"><h2>الأكثر طلباً</h2></div>
      <div className="card">{top.length ? top.map(([n, c]) => <div key={n} className="row between" style={{ padding: '4px 0' }}><span>{n}</span><b>{c}</b></div>) : <span className="muted">ستظهر هنا بعد اكتمال الطلبات.</span>}</div>
      <p className="hint" style={{ marginTop: 12 }}>آخر طلب: {mine[0] ? fmtDate(mine[0].createdAt) : '—'}</p>
    </>
  );
}
