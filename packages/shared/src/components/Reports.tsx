import { Banknote, Percent, Receipt } from 'lucide-react';
import { useMoney, Stat } from './ui';

export interface StatementData { count: number; gross: number; commission: number; net: number; collected: number; unpaid: number; owedByPartner: number; owedToPartner: number; settled: number; balance: number }
/** Cash orders leave the money with the partner (who owes the commission); other methods leave it with the platform. */
export function StatementView({ s, admin }: { s: StatementData; admin?: boolean }) {
  const money = useMoney(); const due = s.balance;
  return <div className="grid g3">
    <Stat icon={<Receipt size={22} />} label="مبيعات (بعد الخصم)" value={money(s.gross)} sub={`${s.count} طلب مكتمل`} /><Stat icon={<Percent size={22} />} label="عمولة المنصة" value={money(s.commission)} /><Stat icon={<Banknote size={22} />} label="صافي الشريك" value={money(s.net)} />
    <Stat icon={<Banknote size={22} />} label={due < 0 ? (admin ? 'على الشريك للمنصة' : 'عليك للمنصة') : (admin ? 'للشريك على المنصة' : 'لك على المنصة')} value={money(Math.abs(due))} sub={due < 0 ? 'عمولة الطلبات المدفوعة نقداً' : undefined} /><Stat icon={<Banknote size={22} />} label="التسويات المسجلة" value={money(s.settled)} />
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
