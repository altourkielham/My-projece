import { Building2, Check, Receipt, ShoppingBag, TrendingUp, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Empty, Field, Stat, StatusBadge, Tabs, useMoney, useToast } from '../../components/ui';
import { A, useDB } from '../../store';
import type { OrderStatus } from '../../types';
import { fmtDate, STATUS_LABEL, timeAgo } from '../../utils';
import { Bars } from '../../components/ui';

export function AdminOverview() {
  const db = useDB(); const money = useMoney();
  const startDay = new Date(); startDay.setHours(0, 0, 0, 0);
  const today = db.orders.filter((o) => o.createdAt >= startDay.getTime());
  const live = db.orders.filter((o) => ['pending_admin', 'new', 'accepted', 'preparing', 'ready'].includes(o.status));
  const done = db.orders.filter((o) => o.status === 'completed');
  const pending = db.orders.filter((o) => o.status === 'pending_admin');
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); d.setHours(0, 0, 0, 0); return d; });
  const bars = days.map((d) => ({ label: String(d.getDate()), value: db.orders.filter((o) => o.createdAt >= d.getTime() && o.createdAt < d.getTime() + 864e5).length }));
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>نظرة عامة على المنصة</h2>
      <div className="grid g3">
        <Stat icon={<Building2 size={22} />} label="المطاعم" value={db.restaurants.length} sub={`${db.restaurants.filter((r) => r.active).length} مفعّل`} />
        <Stat icon={<Users size={22} />} label="العملاء" value={db.users.filter((u) => u.role === 'customer').length} />
        <Stat icon={<Receipt size={22} />} label="طلبات اليوم" value={today.length} sub={`${live.length} قيد المتابعة`} />
        <Stat icon={<TrendingUp size={22} />} label="إجمالي المبيعات" value={money(done.reduce((s, o) => s + o.subtotal - o.discount, 0))} />
        <Stat icon={<Wallet size={22} />} label="عمولات المنصة" value={money(done.reduce((s, o) => s + o.commissionAmount, 0))} />
        <Stat icon={<ShoppingBag size={22} />} label="طلبات مرفوضة/ملغاة" value={db.orders.filter((o) => ['rejected', 'cancelled'].includes(o.status)).length} />
      </div>
      {pending.length > 0 && <div className="card" style={{ marginTop: 14, borderColor: 'var(--warn)' }}><b>بانتظار موافقتك ({pending.length})</b>{pending.map((o) => <div key={o.id} className="row between" style={{ padding: '6px 0' }}><Link to={`/admin/orders/${o.id}`}>{o.number} — {db.restaurants.find((r) => r.id === o.restaurantId)?.name}</Link><button className="btn sm ok" onClick={() => A.adminApprove(o.id)}><Check size={14} />موافقة وإرسال</button></div>)}</div>}
      <div className="card" style={{ marginTop: 14 }}><b>الطلبات آخر 7 أيام</b><Bars data={bars} /></div>
      <div className="section-title"><h2>آخر الطلبات</h2><Link to="/admin/orders" style={{ color: 'var(--brand)' }} className="small">عرض الكل</Link></div>
      <OrdersTable orders={db.orders.slice(0, 8)} />
    </>
  );
}

function OrdersTable({ orders }: { orders: ReturnType<typeof useDB>['orders'] }) {
  const db = useDB(); const money = useMoney(); const nav = useNavigate();
  if (!orders.length) return <Empty text="لا توجد طلبات بعد" />;
  return <div className="tbl-wrap"><table><thead><tr><th>الرقم</th><th>المطعم</th><th>العميل</th><th>الإجمالي</th><th>الحالة</th><th>الوقت</th></tr></thead><tbody>
    {orders.map((o) => <tr key={o.id} className="click" onClick={() => nav(`/admin/orders/${o.id}`)}><td><b>{o.number}</b></td><td>{db.restaurants.find((r) => r.id === o.restaurantId)?.name}</td><td>{o.customerName}</td><td>{money(o.total)}</td><td><StatusBadge s={o.status} /></td><td>{timeAgo(o.createdAt)}</td></tr>)}
  </tbody></table></div>;
}

export function AdminOrders() {
  const db = useDB();
  const [st, setSt] = useState<'all' | 'live' | 'pending_admin' | 'completed' | 'bad'>('all');
  const [rid, setRid] = useState(''); const [q, setQ] = useState('');
  const live = ['pending_admin', 'new', 'accepted', 'preparing', 'ready'];
  let list = db.orders.filter((o) => (!rid || o.restaurantId === rid) && (!q || o.number.includes(q) || o.customerName.includes(q) || o.customerPhone.includes(q)));
  list = list.filter((o) => st === 'all' || (st === 'live' && live.includes(o.status)) || (st === 'bad' && ['rejected', 'cancelled'].includes(o.status)) || o.status === st);
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>جميع الطلبات (لحظياً)</h2>
      <Tabs value={st} onChange={setSt} tabs={[{ id: 'all', label: 'الكل' }, { id: 'pending_admin', label: 'بانتظار الموافقة', n: db.orders.filter((o) => o.status === 'pending_admin').length }, { id: 'live', label: 'جارية' }, { id: 'completed', label: 'مكتملة' }, { id: 'bad', label: 'مرفوضة/ملغاة' }]} />
      <div className="row wrap" style={{ marginBottom: 12 }}><input className="input" style={{ maxWidth: 260 }} placeholder="بحث: رقم الطلب / عميل / هاتف" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ maxWidth: 220 }} value={rid} onChange={(e) => setRid(e.target.value)}><option value="">كل المطاعم</option>{db.restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      <OrdersTable orders={list} />
    </>
  );
}

export function AdminOrderDetail() {
  const { id } = useParams(); const db = useDB(); const money = useMoney(); const toast = useToast();
  const o = db.orders.find((x) => x.id === id);
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ address: o?.address || '', note: o?.note || '', deliveryFee: o?.deliveryFee || 0, discount: o?.discount || 0, paymentStatus: o?.paymentStatus || 'unpaid' as 'paid' | 'unpaid' });
  const [reason, setReason] = useState(''); const [newSt, setNewSt] = useState<OrderStatus>('new');
  if (!o) return <Empty text="الطلب غير موجود"><Link to="/admin/orders" className="btn">رجوع</Link></Empty>;
  const r = db.restaurants.find((x) => x.id === o.restaurantId);
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', alignItems: 'start' }}>
      <div className="col">
        <div className="card">
          <div className="row between"><h2>{o.number}</h2><StatusBadge s={o.status} /></div>
          <div className="muted small">{fmtDate(o.createdAt)}</div><hr />
          <div><b>المطعم المستلم:</b> {r?.name} <span className="badge">{o.status === 'pending_admin' ? 'لم يُرسل بعد' : 'أُرسل للمطعم'}</span></div>
          <div><b>العميل:</b> {o.customerName} — <span dir="ltr">{o.customerPhone}</span></div>
          <div><b>العنوان:</b> {o.address}</div>{o.note && <div><b>ملاحظة:</b> {o.note}</div>}
          <div><b>الدفع:</b> {db.paymentMethods.find((p) => p.id === o.paymentMethodId)?.name} — {o.paymentStatus === 'paid' ? 'مدفوع' : 'غير مدفوع'}</div>
          {o.prepMinutes && <div><b>مدة التجهيز:</b> {o.prepMinutes} دقيقة</div>}
          {o.rejectReason && <div style={{ color: 'var(--bad)' }}><b>سبب الرفض:</b> {o.rejectReason}</div>}
        </div>
        <div className="card"><h3 style={{ marginBottom: 8 }}>الأصناف</h3>{o.items.map((i, k) => <div key={k} className="row between" style={{ padding: '4px 0' }}><div><b>{i.qty}× {i.name}</b><div className="muted small">{[i.sizeName, ...i.options.map((x) => x.name)].filter(Boolean).join(' • ')}</div></div><span>{money(i.qty * i.unitPrice)}</span></div>)}<hr />
          <div className="row between"><span>المجموع</span><span>{money(o.subtotal)}</span></div><div className="row between"><span>الخصم</span><span>- {money(o.discount)}</span></div><div className="row between"><span>التوصيل</span><span>{money(o.deliveryFee)}</span></div>
          <div className="row between"><b>الإجمالي</b><b className="price">{money(o.total)}</b></div><hr />
          <div className="row between small"><span>عمولة المنصة ({o.commissionRate}%)</span><span>{money(o.commissionAmount)}</span></div><div className="row between small"><span>صافي المطعم</span><span>{money(o.restaurantNet)}</span></div></div>
      </div>
      <div className="col">
        <div className="card col">
          <h3>إجراءات المدير</h3>
          {o.status === 'pending_admin' && <button className="btn ok" onClick={() => A.adminApprove(o.id)}><Check size={16} />موافقة وإرسال للمطعم</button>}
          <div className="row"><select className="input" value={newSt} onChange={(e) => setNewSt(e.target.value as OrderStatus)}>{Object.entries(STATUS_LABEL).filter(([k]) => k !== 'edited').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <button className="btn ghost" onClick={() => { const n = window.prompt('سبب تغيير الحالة (إلزامي):'); if (!n) return; A.setStatus(o.id, newSt, `تعديل المدير: ${n}`); toast('تم', 'ok'); }}>تغيير الحالة</button></div>
          <button className="btn line" onClick={() => setEdit(!edit)}>تعديل بيانات الطلب</button>
          {edit && <div className="col">
            <Field label="العنوان"><input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
            <Field label="ملاحظة"><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
            <div className="grid g2"><Field label="التوصيل"><input className="input" type="number" value={f.deliveryFee} onChange={(e) => setF({ ...f, deliveryFee: +e.target.value })} /></Field><Field label="الخصم"><input className="input" type="number" value={f.discount} onChange={(e) => setF({ ...f, discount: +e.target.value })} /></Field></div>
            <Field label="حالة الدفع"><select className="input" value={f.paymentStatus} onChange={(e) => setF({ ...f, paymentStatus: e.target.value as 'paid' | 'unpaid' })}><option value="unpaid">غير مدفوع</option><option value="paid">مدفوع</option></select></Field>
            <Field label="سبب التعديل (يُسجَّل)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <button className="btn" onClick={() => { if (!reason.trim()) return toast('اكتب سبب التعديل', 'bad'); A.adminEditOrder(o.id, f, reason.trim()); setReason(''); setEdit(false); toast('سُجّل التعديل', 'ok'); }}>حفظ التعديل</button></div>}
          <div className="hint">لا يمكن حذف الطلبات من السجل المركزي. كل تعديل يُسجَّل في سجل العمليات.</div>
        </div>
        <div className="card"><h3 style={{ marginBottom: 8 }}>السجل الزمني</h3><div className="timeline">{o.timeline.map((t, i) => <div key={i}><b>{STATUS_LABEL[t.status]}</b> <span className="muted small">— {t.by}</span><div className="muted small">{fmtDate(t.at)}{t.note ? ` — ${t.note}` : ''}</div></div>)}</div></div>
      </div>
    </div>
  );
}
