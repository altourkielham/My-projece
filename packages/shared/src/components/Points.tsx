import { fmtDate } from '../utils';
import type { PointLine } from '../types';

const SAY: Record<string, (n: string) => string> = {
  earn: (n) => `طلب ${n}`, welcome: () => 'هدية أول طلب', friend: () => 'هدية رمز الدعوة', invite: () => 'صديق دعوته استلم أول طلب', card: () => 'اكتملت بطاقة الطلبات', review: (n) => `تقييم الطلب ${n}`,
  spend: (n) => `خصم على الطلب ${n}`, return: (n) => `عادت من الطلب ${n}`, reverse: (n) => `أُلغي الطلب ${n}`, gift: (n) => `من الإدارة: ${n}`, expire: () => 'انتهت مدتها',
};
/** Every line of a customer's points, newest first: what the balance is made of. */
export function PointLines({ lines }: { lines: PointLine[] }) {
  return <div className="pt-lines">{lines.map((l) => <div key={l.id} className="row between"><div className="grow"><div>{(SAY[l.kind] ?? (() => l.note))(l.note).trim()}</div><div className="muted small">{fmtDate(l.at)}</div></div><b dir="ltr" style={{ color: l.amount > 0 ? 'var(--ok)' : 'var(--muted)' }}>{l.amount > 0 ? '+' : ''}{l.amount.toLocaleString('en-US')}</b></div>)}</div>;
}
