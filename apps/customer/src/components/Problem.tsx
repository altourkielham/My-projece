import { useState } from 'react';
import { api } from '@shared/client';
import { Field, Modal, useAction } from '@shared/components/ui';
import type { Order } from '@shared/types';

const WHY = { damaged: 'تالف', wrong: 'خاطئ', missing: 'ناقص', expired: 'منتهي الصلاحية' };
/** Return or exchange of an item, open for a limited time after delivery. */
export function ProblemModal({ o, onClose, done }: { o: Order; onClose: () => void; done: () => Promise<void> }) {
  const [why, setWhy] = useState<keyof typeof WHY>('damaged'); const [on, setOn] = useState<number[]>(o.items.length === 1 ? [0] : []); const [body, setBody] = useState(''); const { run, busy } = useAction();
  return <Modal title="استرجاع أو استبدال" onClose={onClose} guard><form onSubmit={(e) => { e.preventDefault(); run(async () => { await api('POST', `/api/orders/${o.id}/problem`, { reason: why, items: on, body }); await done(); onClose(); }, 'وصلنا طلبك وسنتواصل معك'); }}>
    <b>ما المشكلة؟</b><div className="pill-row" style={{ margin: '8px 0 14px' }}>{Object.entries(WHY).map(([k, v]) => <button type="button" key={k} className={`chip ${why === k ? 'on' : ''}`} onClick={() => setWhy(k as keyof typeof WHY)}>{v}</button>)}</div>
    <b>أي صنف؟</b><div style={{ margin: '8px 0' }}>{o.items.map((i, k) => <label key={k} className={`opt ${on.includes(k) ? 'on' : ''}`}><input type="checkbox" checked={on.includes(k)} onChange={(e) => setOn(e.target.checked ? [...on, k] : on.filter((x) => x !== k))} /><span className="grow">{i.qty}× {i.name}</span><span className="muted small">{i.sizeName}</span></label>)}</div>
    <Field label="تفاصيل (اختياري)"><textarea id="pr-body" className="input" maxLength={600} value={body} onChange={(e) => setBody(e.target.value)} /></Field><button className="btn block" disabled={busy || !on.length}>إرسال</button></form></Modal>;
}
