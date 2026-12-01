import { Download } from 'lucide-react';
import { useState } from 'react';
import type { Order } from '../types';
import { restaurantStatement, useDB } from '../store';
import { Bars, Stat, Tabs, useMoney } from './ui';
import { BarChart3, Banknote, Percent, Receipt } from 'lucide-react';

export function downloadCSV(name: string, rows: (string | number)[][]) {
  const csv = '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click();
}

const dayKey = (t: number) => new Date(t).toLocaleDateString('en-CA');
const monthKey = (t: number) => dayKey(t).slice(0, 7);

/** Sales report for any set of orders (restaurant-scoped or platform-wide). */
export function SalesReport({ orders, title = 'التقارير' }: { orders: Order[]; title?: string }) {
  const money = useMoney();
  const [mode, setMode] = useState<'daily' | 'monthly'>('daily');
  const done = orders.filter((o) => o.status === 'completed');
  const net = (o: Order) => o.subtotal - o.discount;
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (13 - i)); return dayKey(d.getTime()); });
  const byDay = days.map((k) => ({ k, label: k.slice(8), value: done.filter((o) => dayKey(o.createdAt) === k).reduce((s, o) => s + net(o), 0) }));
  const months = [...new Set(done.map((o) => monthKey(o.createdAt)))].sort().reverse();
  const rows = (mode === 'daily' ? [...days].reverse() : months).map((k) => {
    const f = done.filter((o) => (mode === 'daily' ? dayKey(o.createdAt) : monthKey(o.createdAt)) === k);
    return { k, n: f.length, sales: f.reduce((s, o) => s + net(o), 0), comm: f.reduce((s, o) => s + o.commissionAmount, 0), netRest: f.reduce((s, o) => s + o.restaurantNet, 0) };
  });
  const sold: Record<string, { q: number; v: number }> = {};
  done.forEach((o) => o.items.forEach((i) => { const e = (sold[i.name] ||= { q: 0, v: 0 }); e.q += i.qty; e.v += i.qty * i.unitPrice; }));
  const top = Object.entries(sold).sort((a, b) => b[1].q - a[1].q).slice(0, 8);
  const cancelled = orders.filter((o) => o.status === 'cancelled' || o.status === 'rejected').length;
  return (
    <>
      <div className="grid g3">
        <Stat icon={<Receipt size={22} />} label="طلبات مكتملة" value={done.length} sub={`${cancelled} ملغاة/مرفوضة`} />
        <Stat icon={<Banknote size={22} />} label="إجمالي المبيعات" value={money(done.reduce((s, o) => s + net(o), 0))} />
        <Stat icon={<Percent size={22} />} label="عمولة المنصة" value={money(done.reduce((s, o) => s + o.commissionAmount, 0))} />
        <Stat icon={<BarChart3 size={22} />} label="متوسط قيمة الطلب" value={money(done.length ? done.reduce((s, o) => s + net(o), 0) / done.length : 0)} />
      </div>
      <div className="card" style={{ marginTop: 14 }}><b>{title} — المبيعات آخر 14 يوماً</b><Bars data={byDay} /></div>
      <div className="section-title"><h2>التقرير التفصيلي</h2>
        <button className="btn sm ghost" onClick={() => downloadCSV(`report-${mode}.csv`, [['الفترة', 'عدد الطلبات', 'المبيعات', 'العمولة', 'صافي الشريك'], ...rows.map((r) => [r.k, r.n, r.sales, r.comm, r.netRest])])}><Download size={14} />CSV</button></div>
      <Tabs value={mode} onChange={setMode} tabs={[{ id: 'daily', label: 'يومي' }, { id: 'monthly', label: 'شهري' }]} />
      <div className="tbl-wrap"><table><thead><tr><th>الفترة</th><th>الطلبات</th><th>المبيعات</th><th>العمولة</th><th>الصافي</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.k}><td>{r.k}</td><td>{r.n}</td><td>{money(r.sales)}</td><td>{money(r.comm)}</td><td>{money(r.netRest)}</td></tr>)}{!rows.length && <tr><td colSpan={5} className="muted center">لا بيانات</td></tr>}</tbody></table></div>
      <div className="section-title"><h2>المنتجات الأكثر طلباً</h2></div>
      <div className="card">{top.length ? top.map(([n, e], i) => <div key={n} className="row between" style={{ padding: '5px 0' }}><span>{i + 1}. {n}</span><span><b>{e.q}</b> <span className="muted small">({money(e.v)})</span></span></div>) : <span className="muted">لا بيانات بعد</span>}</div>
    </>
  );
}

/** Restaurant account statement (كشف حساب). */
export function Statement({ restaurantId }: { restaurantId: string }) {
  const db = useDB(); const money = useMoney();
  const s = restaurantStatement(db, restaurantId);
  const payouts = db.payouts.filter((p) => p.restaurantId === restaurantId);
  const orders = db.orders.filter((o) => o.restaurantId === restaurantId && o.status === 'completed');
  return (
    <>
      <div className="grid g3">
        <Stat icon={<Receipt size={22} />} label="مبيعات (بعد الخصم)" value={money(s.gross)} sub={`${s.count} طلب مكتمل`} />
        <Stat icon={<Percent size={22} />} label="عمولة المنصة" value={money(s.commission)} />
        <Stat icon={<Banknote size={22} />} label="صافي مستحقات الشريك" value={money(s.net)} />
        <Stat icon={<Banknote size={22} />} label="ما تم سداده للشريك" value={money(s.paidOut)} />
        <Stat icon={<Banknote size={22} />} label="المستحق المتبقي" value={money(s.due)} />
        <Stat icon={<Banknote size={22} />} label="محصّل / غير محصّل" value={`${money(s.collected)} / ${money(s.unpaid)}`} />
      </div>
      <div className="section-title"><h2>كشف الحساب</h2><button className="btn sm ghost" onClick={() => downloadCSV('statement.csv', [['الطلب', 'التاريخ', 'الإجمالي', 'الخصم', 'التوصيل', 'العمولة', 'صافي الشريك', 'الدفع'], ...orders.map((o) => [o.number, new Date(o.createdAt).toLocaleString('ar-SY-u-nu-latn'), o.total, o.discount, o.deliveryFee, o.commissionAmount, o.restaurantNet, o.paymentStatus === 'paid' ? 'مدفوع' : 'غير مدفوع'])])}><Download size={14} />CSV</button></div>
      <div className="tbl-wrap"><table><thead><tr><th>الطلب</th><th>الإجمالي</th><th>الخصم</th><th>التوصيل</th><th>نسبة العمولة</th><th>العمولة</th><th>صافي الشريك</th><th>الدفع</th></tr></thead>
        <tbody>{orders.map((o) => <tr key={o.id}><td>{o.number}</td><td>{money(o.total)}</td><td>{money(o.discount)}</td><td>{money(o.deliveryFee)}</td><td>{o.commissionRate}%</td><td>{money(o.commissionAmount)}</td><td>{money(o.restaurantNet)}</td><td>{o.paymentStatus === 'paid' ? 'مدفوع' : 'غير مدفوع'}</td></tr>)}{!orders.length && <tr><td colSpan={8} className="muted center">لا توجد طلبات مكتملة</td></tr>}</tbody></table></div>
      {payouts.length > 0 && <><div className="section-title"><h2>الدفعات المسددة</h2></div><div className="tbl-wrap"><table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>ملاحظة</th></tr></thead><tbody>{payouts.map((p) => <tr key={p.id}><td>{new Date(p.at).toLocaleDateString('ar-SY-u-nu-latn')}</td><td>{money(p.amount)}</td><td>{p.note}</td></tr>)}</tbody></table></div></>}
    </>
  );
}
