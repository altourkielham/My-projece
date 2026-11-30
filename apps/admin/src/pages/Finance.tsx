import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { SalesReport, Statement } from '@shared/components/Reports';
import { ConfirmButton, Field, Modal, Tabs, Toggle, useMoney, useToast } from '@shared/components/ui';
import { A, restaurantStatement, useDB } from '@shared/store';
import type { PaymentMethod } from '@shared/types';
import { uid } from '@shared/utils';

export function AdminCommissions() {
  const db = useDB(); const toast = useToast();
  const [def, setDef] = useState(String(db.settings.defaultCommission));
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>إدارة العمولات</h2>
      <div className="card row wrap" style={{ marginBottom: 14 }}><Field label="العمولة الافتراضية للمنصة (%)"><input className="input" type="number" min={0} max={100} value={def} onChange={(e) => setDef(e.target.value)} /></Field><button className="btn" onClick={() => { A.updateSettings({ defaultCommission: Math.min(100, Math.max(0, +def)) }); toast('تم الحفظ', 'ok'); }}>حفظ</button><span className="hint">تُطبَّق على الطلبات الجديدة فقط؛ الطلبات السابقة تحتفظ بنسبتها وقت الطلب.</span></div>
      <div className="tbl-wrap"><table><thead><tr><th>المطعم</th><th>العمولة الخاصة %</th><th>الفعلية</th></tr></thead><tbody>
        {db.restaurants.map((r) => <tr key={r.id}><td>{r.name}</td><td><input className="input" style={{ maxWidth: 110 }} type="number" min={0} max={100} placeholder="افتراضي" defaultValue={r.commissionRate ?? ''} onBlur={(e) => { const v = e.target.value === '' ? null : Math.min(100, Math.max(0, +e.target.value)); if (v !== r.commissionRate) A.upsert('restaurants', { ...r, commissionRate: v }, 'عمولة مطعم'); }} /></td><td>{r.commissionRate ?? db.settings.defaultCommission}%</td></tr>)}
      </tbody></table></div>
    </>
  );
}

export function AdminFinance() {
  const db = useDB(); const money = useMoney(); const toast = useToast();
  const [tab, setTab] = useState<'dues' | 'statement' | 'reports'>('dues');
  const [rid, setRid] = useState(db.restaurants[0]?.id || '');
  const [pay, setPay] = useState<string | null>(null); const [amt, setAmt] = useState(''); const [note, setNote] = useState('');
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>المدفوعات والمستحقات والتقارير المالية</h2>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'dues', label: 'مستحقات المطاعم' }, { id: 'statement', label: 'كشف حساب مطعم' }, { id: 'reports', label: 'التقارير المالية' }]} />
      {tab === 'dues' && <div className="tbl-wrap"><table><thead><tr><th>المطعم</th><th>طلبات</th><th>المبيعات</th><th>العمولة</th><th>صافي المطعم</th><th>المسدَّد</th><th>المتبقي</th><th /></tr></thead><tbody>
        {db.restaurants.map((r) => { const s = restaurantStatement(db, r.id); return <tr key={r.id}><td>{r.name}</td><td>{s.count}</td><td>{money(s.gross)}</td><td>{money(s.commission)}</td><td>{money(s.net)}</td><td>{money(s.paidOut)}</td><td><b>{money(s.due)}</b></td><td><button className="btn sm" onClick={() => { setPay(r.id); setAmt(String(Math.max(0, s.due))); }}>تسجيل دفعة</button></td></tr>; })}
      </tbody></table></div>}
      {tab === 'statement' && <><select className="input" style={{ maxWidth: 260, marginBottom: 14 }} value={rid} onChange={(e) => setRid(e.target.value)}>{db.restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>{rid && <Statement restaurantId={rid} />}</>}
      {tab === 'reports' && <SalesReport orders={db.orders.filter((o) => o.status !== 'pending_admin')} title="كل المنصة" />}
      {pay && <Modal title="تسجيل دفعة للمطعم" onClose={() => setPay(null)}>
        <Field label="المبلغ"><input className="input" type="number" value={amt} onChange={(e) => setAmt(e.target.value)} /></Field><Field label="ملاحظة"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <button className="btn block" onClick={() => { if (!(+amt > 0)) return toast('أدخل مبلغاً صحيحاً', 'bad'); A.addPayout(pay, +amt, note); setPay(null); setNote(''); toast('سُجّلت الدفعة', 'ok'); }}>حفظ</button></Modal>}
    </>
  );
}

export function AdminPaymentMethods() {
  const db = useDB(); const toast = useToast();
  const [m, setM] = useState<PaymentMethod | null>(null);
  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}><h2>طرق الدفع</h2><button className="btn" onClick={() => setM({ id: uid('pm'), name: '', kind: 'other', active: true, details: '' })}><Plus size={18} />طريقة جديدة</button></div>
      <div className="col">{db.paymentMethods.map((p) => <div key={p.id} className="card flat row"><div className="grow"><b>{p.name}</b><div className="muted small">{p.details}</div></div><Toggle on={p.active} onChange={(v) => A.upsert('paymentMethods', { ...p, active: v }, 'طريقة دفع')} /><button className="icon-btn" onClick={() => setM(p)}><Pencil size={16} /></button>{p.id !== 'pm_cash' && <ConfirmButton className="icon-btn" onConfirm={() => A.remove('paymentMethods', p.id, 'طريقة دفع')}><Trash2 size={16} /></ConfirmButton>}</div>)}</div>
      <p className="hint">طرق الدفع الإلكترونية تتطلب ربط بوابة دفع حقيقية في النسخة التشغيلية؛ هنا تُدار الإعدادات فقط.</p>
      {m && <Modal title="طريقة دفع" onClose={() => setM(null)}>
        <Field label="الاسم"><input className="input" value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} /></Field>
        <Field label="النوع"><select className="input" value={m.kind} onChange={(e) => setM({ ...m, kind: e.target.value as PaymentMethod['kind'] })}><option value="cash">نقدي</option><option value="online">بطاقة/إلكتروني</option><option value="wallet">محفظة</option><option value="other">أخرى</option></select></Field>
        <Field label="تفاصيل / تعليمات للعميل"><textarea className="input" value={m.details} onChange={(e) => setM({ ...m, details: e.target.value })} /></Field>
        <button className="btn block" onClick={() => { if (!m.name.trim()) return toast('الاسم مطلوب', 'bad'); A.upsert('paymentMethods', m, 'طريقة دفع'); setM(null); }}>حفظ</button></Modal>}
    </>
  );
}
