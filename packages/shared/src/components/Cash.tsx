import { Banknote, Check } from 'lucide-react';
import { useState } from 'react';
import type { CashGroup } from '../types';
import { fmtDate, ordersN } from '../utils';
import { Modal, useAction, useMoney } from './ui';

/** Order cash a driver still carries. Whoever receives it ticks the orders and confirms, so the sum is never typed by hand. */
export function CashCard({ g, title, note, receive }: { g: CashGroup; title: string; note?: string; receive: (orders: string[]) => Promise<unknown> }) {
  const money = useMoney(); const { run, busy } = useAction(); const [off, setOff] = useState<string[] | null>(null); const picked = g.orders.filter((o) => !off?.includes(o.id)); const sum = picked.reduce((n, o) => n + o.total, 0);
  return <div className="card flat row wrap" data-cash={g.amount}><span className="push-ic"><Banknote size={20} /></span><div className="grow" style={{ flexBasis: 170 }}><b>{title}</b><div className="small muted">{ordersN(g.orders.length)}{note && ` • ${note}`}</div></div><b className="price" style={{ marginInlineEnd: 'auto' }}>{money(g.amount)}</b><button className="btn sm ok" onClick={() => setOff([])}><Check size={15} />استلمت المبلغ</button>
    {off && <Modal title={`نقود ${g.driverName}`} onClose={() => setOff(null)}><p className="small muted" style={{ marginTop: 0 }}>أزل علامة أي طلب لم تستلم نقوده بعد.</p>{g.orders.map((o) => <label key={o.id} className={`opt ${off.includes(o.id) ? '' : 'on'}`}><input type="checkbox" checked={!off.includes(o.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== o.id) : [...off, o.id])} /><span className="grow"><b>{o.number}</b><span className="hint" style={{ display: 'block' }}>{fmtDate(o.at)}</span></span><b>{money(o.total)}</b></label>)}
      <div className="row between" style={{ padding: '10px 0', fontWeight: 800 }}><span>المجموع</span><span className="price">{money(sum)}</span></div><button className="btn ok block" data-cash-ok disabled={busy || !picked.length} onClick={() => run(async () => { await receive(picked.map((o) => o.id)); setOff(null); }, 'سُجّل الاستلام')}>استلمت {money(sum)}</button></Modal>}</div>;
}
