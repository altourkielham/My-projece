import { Banknote, Gift, Percent, Receipt } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useMoney, Stat, Tabs, useToday } from './ui';

const DAY = 86_400_000; const start = (iso: string) => new Date(`${iso}T00:00:00`).getTime();
/** Period filter shared by every report: ready periods or two dates. `qs` goes straight into the request. */
export function useRange(first: '1' | '7' | '30' | '90' | '365' = '30') {
  const [d, setD] = useState<string>(first); const day = useToday(); const today = new Date().toLocaleDateString('en-CA'); const [r, setR] = useState({ from: today, to: today });
  const qs = useMemo(() => (d === 'c' ? `from=${start(r.from)}&to=${start(r.to) + DAY}` : `from=${day - (Number(d) - 1) * DAY}`), [d, r, day]);
  const bar = <><Tabs value={d} onChange={setD} tabs={[{ id: '1', label: 'اليوم' }, { id: '7', label: '7 أيام' }, { id: '30', label: '30 يوماً' }, { id: '90', label: '90 يوماً' }, { id: '365', label: 'سنة' }, { id: 'c', label: 'فترة محددة' }]} />{d === 'c' && <div className="row" style={{ marginBottom: 12 }}><input className="input" type="date" aria-label="من" value={r.from} max={r.to} onChange={(e) => e.target.value && setR({ ...r, from: e.target.value })} /><input className="input" type="date" aria-label="إلى" value={r.to} min={r.from} onChange={(e) => e.target.value && setR({ ...r, to: e.target.value })} /></div>}</>;
  return { qs, bar };
}
export interface Sums { orders: number; completed: number; cancelled: number; subtotal: number; discount: number; points: number; promo: number; delivery: number; total: number; commission?: number; net?: number; collected: number; unpaid: number }
/** One line per day or month. The commission columns appear only when the server sends them. */
export function PeriodTable({ rows, totals }: { rows: (Sums & { period: string })[]; totals: Sums }) {
  const money = useMoney(); const fin = totals.net != null; const gifts = totals.points + totals.promo > 0; if (!rows.length) return <div className="muted small center" style={{ padding: 24 }}>لا طلبات في هذه الفترة</div>;
  const line = (r: Sums) => <><td>{r.orders}</td><td>{r.completed}</td><td>{r.cancelled}</td><td>{money(r.subtotal)}</td><td>{money(r.discount)}</td>{gifts && <td>{money(r.points)}</td>}<td>{money(r.delivery)}</td><td>{money(r.total)}</td>{gifts && <td>{money(r.points + r.promo)}</td>}{fin && <><td>{money(r.commission ?? 0)}</td><td>{money(r.net ?? 0)}</td></>}</>;
  return <div className="tbl-wrap" data-report><table><thead><tr><th>الفترة</th><th>الطلبات</th><th>مكتملة</th><th>ملغاة</th><th>المبيعات</th><th>الخصومات</th>{gifts && <th>خصم النقاط</th>}<th>التوصيل</th><th>الإجمالي</th>{gifts && <th>تتحمّله المنصة</th>}{fin && <><th>العمولة</th><th>الصافي لك</th></>}</tr></thead><tbody>{rows.map((r) => <tr key={r.period}><td dir="ltr" style={{ textAlign: 'start' }}>{r.period}</td>{line(r)}</tr>)}<tr style={{ fontWeight: 800 }}><td>المجموع</td>{line(totals)}</tr></tbody></table></div>;
}

export interface StatementData { count: number; gross: number; commission: number; net: number; /** Discounts the platform pays: points and its own coupons. */ borne: number; collected: number; unpaid: number; owedByPartner: number; owedToPartner: number; settled: number; balance: number }
/** Cash orders leave the money with the partner (who owes the commission); other methods leave it with the platform. */
export function StatementView({ s, admin }: { s: StatementData; admin?: boolean }) {
  const money = useMoney(); const due = s.balance;
  return <div className="grid g3">
    <Stat icon={<Receipt size={22} />} label="مبيعات (بعد الخصم)" value={money(s.gross)} sub={`${s.count} طلب مكتمل`} /><Stat icon={<Percent size={22} />} label="عمولة المنصة" value={money(s.commission)} /><Stat icon={<Banknote size={22} />} label="صافي الشريك" value={money(s.net)} />
    <Stat icon={<Banknote size={22} />} label={due < 0 ? (admin ? 'على الشريك للمنصة' : 'عليك للمنصة') : (admin ? 'للشريك على المنصة' : 'لك على المنصة')} value={money(Math.abs(due))} sub={due < 0 ? 'عمولة الطلبات المدفوعة نقداً' : undefined} /><Stat icon={<Banknote size={22} />} label="التسويات المسجلة" value={money(s.settled)} />{s.borne > 0 && <Stat icon={<Gift size={22} />} label="خصومات تتحمّلها المنصة" value={money(s.borne)} sub={admin ? 'محسوبة للمتجر كأنه قبضها' : 'محسوبة لك كأنك قبضتها'} />}
  </div>;
}
/** One-series column chart drawn to scale, values on hover/focus and in the accessible label. */
export function Columns({ data, unit = '', height = 170 }: { data: { label: string; value: number; tip?: string }[]; unit?: string; height?: number }) {
  if (!data.length || data.every((d) => !d.value)) return <div className="muted small center" style={{ padding: 30 }}>لا بيانات في هذه الفترة</div>;
  const max = Math.max(...data.map((d) => d.value)); const step = Math.max(1, Math.ceil(data.length / 10));
  return <div className="cols" style={{ height }} role="img" aria-label={data.map((d) => `${d.label}: ${d.value}`).join('، ')}><span className="cols-max">{max.toLocaleString('en-US')} {unit}</span>{data.map((d, i) => <div key={d.label} className="cols-c" title={`${d.label}: ${d.value.toLocaleString('en-US')} ${unit}${d.tip ? ` — ${d.tip}` : ''}`}><i style={{ height: `${(d.value / max) * 100}%` }} /><span>{i % step === 0 ? d.label : ''}</span></div>)}</div>;
}
export function Rank({ rows, empty = 'لا بيانات بعد' }: { rows: { name: string; value: number; note?: string }[]; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value)); if (!rows.length) return <div className="muted small">{empty}</div>;
  return <div className="col" style={{ gap: 8 }}>{rows.map((r) => <div key={r.name}><div className="row between small"><span className="ellipsis">{r.name}</span><b>{r.value.toLocaleString('en-US')}{r.note && <span className="muted" style={{ fontWeight: 500 }}> • {r.note}</span>}</b></div><div className="rank"><i style={{ width: `${(r.value / max) * 100}%` }} /></div></div>)}</div>;
}
