import { Banknote, BarChart3, Download, Receipt, Timer } from 'lucide-react';
import { useState } from 'react';
import { download, useQuery, useUser } from '@shared/client';
import { Chat } from '@shared/components/Chat';
import { HoursEditor, OffersManager, PartnerProfileForm } from '@shared/components/forms';
import { CategoriesManager, ProductsManager } from '@shared/components/menu';
import { Columns, PeriodTable, Rank, StatementView, useRange, type StatementData } from '@shared/components/Reports';
import { PasswordCard, SessionsCard } from '@shared/components/Security';
import { PushCard } from '@shared/push';
import { QueryState, Stat, useAction, useMoney } from '@shared/components/ui';
import { fmtDate } from '@shared/utils';
import { useMe, useSave } from '../ctx';
import { DriverCash } from './Orders';

const H = ({ t }: { t: string }) => <h2 style={{ marginBottom: 12 }}>{t}</h2>;
export function OwnerProducts() { const { me, q } = useMe(); return <ProductsManager partner={me.partner} menu={me} refresh={q.refetch} />; }
export function OwnerCategories() { const { me, q } = useMe(); return <><H t="أقسام المنتجات" /><CategoriesManager menu={me} refresh={q.refetch} /></>; }
export function OwnerOffers() { return <><H t="العروض والكوبونات" /><OffersManager base="/api/partner" /></>; }
export function OwnerHours() { const { me } = useMe(); return <><H t="أوقات العمل" /><HoursEditor partner={me.partner} save={useSave()} /></>; }
export function OwnerSettings() { const { me } = useMe(); return <><H t="بيانات النشاط" /><PartnerProfileForm partner={me.partner} save={useSave()} /></>; }
export function OwnerSupport() { return <div style={{ maxWidth: 640 }}><H t="التواصل مع المدير" /><div className="card"><Chat path="/api/partner/support" me="restaurant" /></div></div>; }
const PUSH = 'فعّلها ليصلك الطلب الجديد والتطبيق مغلق أو الشاشة مطفأة.';
export function OwnerSecurity() { const u = useUser(); return <div className="col" style={{ maxWidth: 560 }}><H t="الحساب والأجهزة" /><div className="card"><b>{u?.name}</b><div className="muted small" dir="ltr">{[u?.phone, u?.email].filter(Boolean).join(' • ')}</div></div><PushCard text={PUSH} /><PasswordCard /><SessionsCard /></div>; }
export function OwnerFinance() {
  const q = useQuery<{ statement: StatementData; payouts: { id: string; amount: number; note: string; at: number }[] }>('/api/partner/statement', { on: ['order.'] }); const money = useMoney();
  return <><H t="الأرباح والمستحقات" /><QueryState q={q} />{q.data && <><StatementView s={q.data.statement} /><DriverCash />{q.data.payouts.length > 0 && <><div className="section-title"><h2>التسويات</h2></div><div className="tbl-wrap"><table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>ملاحظة</th></tr></thead><tbody>{q.data.payouts.map((p) => <tr key={p.id}><td>{fmtDate(p.at)}</td><td>{money(p.amount)}</td><td>{p.note}</td></tr>)}</tbody></table></div></>}</>}</>;
}
export function OwnerStats() {
  const { qs, bar } = useRange(); const [by, setBy] = useState<'day' | 'month'>('day'); const { run, busy } = useAction(); const q = useQuery<any>(`/api/partner/stats?${qs}`, { on: ['order.'] }); const rq = useQuery<any>(`/api/partner/report?${qs}&by=${by}`, { on: ['order.'] }); const money = useMoney(); const s = q.data?.stats;
  return <><div className="row between wrap" style={{ marginBottom: 12 }}><h2>الإحصائيات والتقارير</h2><button className="btn ghost" disabled={busy} onClick={() => run(() => download(`/api/partner/report/export?${qs}`, 'report.xlsx'))}><Download size={16} />تصدير Excel</button></div>{bar}<QueryState q={q} />{s && <>
    <div className="grid g3"><Stat icon={<Receipt size={22} />} label="الطلبات" value={s.total} sub={`${s.completed} مكتملة، ${s.cancelled + s.rejected} ملغاة`} /><Stat icon={<Banknote size={22} />} label="المبيعات المكتملة" value={money(s.revenue)} /><Stat icon={<BarChart3 size={22} />} label="نسبة النجاح" value={s.successRate == null ? '—' : `${s.successRate}%`} /><Stat icon={<Timer size={22} />} label="متوسط التجهيز" value={s.avgPrepMinutes == null ? '—' : `${s.avgPrepMinutes} د`} /></div>
    <div className="row between wrap" style={{ margin: '18px 0 8px' }}><h3>تقرير المبيعات</h3><div className="pill-row"><button className={`chip ${by === 'day' ? 'on' : ''}`} onClick={() => setBy('day')}>يومي</button><button className={`chip ${by === 'month' ? 'on' : ''}`} onClick={() => setBy('month')}>شهري</button></div></div><QueryState q={rq} />{rq.data && <PeriodTable rows={rq.data.rows} totals={rq.data.totals} />}
    <div className="grid g2" style={{ marginTop: 14 }}><div className="card"><b>الطلبات حسب اليوم</b><Columns data={q.data.byDay.map((x: any) => ({ label: x.day.slice(5), value: x.orders, tip: money(x.revenue) }))} /></div><div className="card"><b>أوقات الذروة (الساعة)</b><Columns data={Array.from({ length: 24 }, (_, h) => ({ label: String(h), value: q.data.byHour.find((x: any) => x.hour === h)?.orders ?? 0 }))} /></div></div><div className="card" style={{ marginTop: 14 }}><b>المنتجات الأكثر طلباً</b><div style={{ height: 8 }} /><Rank rows={q.data.topProducts.map((x: any) => ({ name: x.name, value: x.qty, note: money(x.value) }))} /></div></>}</>;
}
