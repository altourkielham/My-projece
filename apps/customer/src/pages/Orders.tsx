import { ReceiptText, Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Empty, StatusBadge, Tabs, useMoney, useToast } from '@shared/components/ui';
import { A, cancelInfo, editInfo, useDB, useSessionUser } from '@shared/store';
import { fmtDate, STATUS_LABEL } from '@shared/utils';

const ACTIVE = ['pending_admin', 'new', 'accepted', 'preparing', 'ready'];

export function OrdersPage() {
  const db = useDB(); const u = useSessionUser(); const money = useMoney();
  const [tab, setTab] = useState<'now' | 'past'>('now');
  if (!u) return <Empty icon={<ReceiptText size={40} />} text="سجّل الدخول لمتابعة طلباتك"><Link className="btn" to="/login?next=/orders">دخول</Link></Empty>;
  const mine = db.orders.filter((o) => o.customerId === u.id);
  const list = mine.filter((o) => ACTIVE.includes(o.status) === (tab === 'now'));
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>طلباتي</h2>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'now', label: 'الحالية', n: mine.filter((o) => ACTIVE.includes(o.status)).length }, { id: 'past', label: 'السابقة' }]} />
      {list.length ? <div className="col">{list.map((o) => {
        const r = db.restaurants.find((x) => x.id === o.restaurantId);
        return <Link key={o.id} to={`/orders/${o.id}`} className="card flat"><div className="row between"><b>{o.number}</b><StatusBadge s={o.status} /></div><div className="muted small">{r?.name} • {fmtDate(o.createdAt)}</div><div className="row between" style={{ marginTop: 6 }}><span className="small">{o.items.reduce((s, i) => s + i.qty, 0)} صنف</span><b className="price">{money(o.total)}</b></div></Link>;
      })}</div> : <Empty text="لا توجد طلبات" />}
    </>
  );
}

const mmss = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

export function OrderDetail() {
  const { id } = useParams(); const db = useDB(); const u = useSessionUser(); const money = useMoney(); const nav = useNavigate(); const toast = useToast();
  const [stars, setStars] = useState(5); const [text, setText] = useState('');
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const o = db.orders.find((x) => x.id === id && x.customerId === u?.id);
  if (!o) return <Empty text="الطلب غير موجود"><Link className="btn" to="/orders">طلباتي</Link></Empty>;
  const r = db.restaurants.find((x) => x.id === o.restaurantId);
  const pm = db.paymentMethods.find((p) => p.id === o.paymentMethodId);
  const flow = ['pending_admin', 'new', 'accepted', 'preparing', 'ready', 'completed'];
  const idx = flow.indexOf(o.status);
  return (
    <div className="col">
      <div className="card">
        <div className="row between"><div><div className="muted small">رقم الطلب</div><h2>{o.number}</h2></div><StatusBadge s={o.status} /></div>
        <div className="muted small">{r?.name} • {fmtDate(o.createdAt)}</div>
        {idx >= 0 && <div className="row" style={{ marginTop: 12, gap: 4 }}>{flow.map((s, i) => <div key={s} title={STATUS_LABEL[s]} style={{ flex: 1, height: 6, borderRadius: 3, background: i <= idx ? 'var(--brand)' : 'var(--border)', transition: 'background .4s' }} />)}</div>}
        {o.prepMinutes && o.status !== 'completed' && o.status !== 'rejected' && <div className="small" style={{ marginTop: 8 }}>⏱ مدة التجهيز المتوقعة: {o.prepMinutes} دقيقة</div>}
        {o.status === 'rejected' && <div className="small" style={{ color: 'var(--bad)', marginTop: 8 }}>سبب الرفض: {o.rejectReason}</div>}
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 8 }}>الأصناف</h3>
        {o.items.map((i, k) => <div key={k} className="row between" style={{ padding: '6px 0' }}><div><b>{i.qty}× {i.name}</b><div className="muted small">{[i.sizeName, ...i.options.map((x) => x.name)].filter(Boolean).join(' • ')}{i.note ? ` — ${i.note}` : ''}</div></div><span>{money(i.unitPrice * i.qty)}</span></div>)}
        <hr />
        <div className="row between"><span>المجموع</span><span>{money(o.subtotal)}</span></div>
        {o.discount > 0 && <div className="row between"><span>الخصم {o.couponCode && `(${o.couponCode})`}</span><span>- {money(o.discount)}</span></div>}
        <div className="row between"><span>التوصيل</span><span>{money(o.deliveryFee)}</span></div>
        <div className="row between" style={{ fontWeight: 800, fontSize: '1.1rem' }}><span>الإجمالي</span><span className="price">{money(o.total)}</span></div>
        <div className="muted small" style={{ marginTop: 8 }}>الدفع: {pm?.name} — {o.paymentStatus === 'paid' ? 'مدفوع' : 'غير مدفوع'}<br />العنوان: {o.address}</div>
      </div>
      <div className="card"><h3 style={{ marginBottom: 8 }}>سجل الطلب</h3><div className="timeline">{o.timeline.filter((t) => t.status !== 'edited').map((t, i) => <div key={i}><b>{STATUS_LABEL[t.status]}</b><div className="muted small">{fmtDate(t.at)}{t.note ? ` — ${t.note}` : ''}</div></div>)}</div></div>
      {(() => { const c = cancelInfo(db, o); const e = editInfo(db, o); if (!c.can && !e.can) return null; return (
        <div className="card col">
          <b>يمكنك تعديل طلبك خلال مهلة قصيرة</b>
          {e.can && <div className="row between"><span className="small">إضافة أصناف (متبقي {mmss(e.left)})</span><button className="btn sm" onClick={() => { const r = A.beginAppend(o.id); if (!r.ok) return toast(r.error, 'bad'); nav(`/r/${o.restaurantId}`); }}>إضافة أصناف</button></div>}
          {c.can && <div className="row between"><span className="small">إلغاء الطلب (متبقي {mmss(c.left)})</span><button className="btn sm danger" onClick={() => { if (!window.confirm('إلغاء الطلب؟')) return; const r = A.cancelOrder(o.id); toast(r.ok ? 'تم إلغاء الطلب' : r.error, r.ok ? 'ok' : 'bad'); }}>إلغاء الطلب</button></div>}
        </div>); })()}
      {o.status === 'completed' && !o.rated && (
        <div className="card"><h3>قيّم تجربتك</h3><div className="row" style={{ margin: '8px 0' }}>{[1, 2, 3, 4, 5].map((n) => <button key={n} className="icon-btn" onClick={() => setStars(n)} aria-label={`${n} نجوم`}><Star size={22} color="#f5a623" fill={n <= stars ? '#f5a623' : 'none'} /></button>)}</div>
          <textarea className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="رأيك يهمنا…" /><button className="btn" style={{ marginTop: 8 }} onClick={() => { A.rateOrder(o.id, stars, text); toast('شكراً لتقييمك', 'ok'); }}>إرسال التقييم</button></div>
      )}
      <button className="btn ghost" onClick={() => nav(`/support?order=${o.number}`)}>مشكلة في هذا الطلب؟ تواصل مع الدعم</button>
    </div>
  );
}
