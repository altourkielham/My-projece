import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { errText, useConnection } from '@shared/client';
import { useToast } from '@shared/components/ui';
import { dropPending, flush, isStale, usePending } from '../cart';

/** Keeps re-sending an unconfirmed order and tells the customer the truth: it is NOT placed until the server says so. */
export function OutboxRunner() {
  const p = usePending(); const c = useConnection(); const nav = useNavigate(); const toast = useToast(); const stale = !!p && isStale(p);
  const go = () => flush().then((o) => { if (o) { toast(`تم تأكيد طلبك ${o.number}`, 'ok'); nav(`/orders/${o.id}`); } }).catch((e) => toast(errText(e), 'bad'));
  useEffect(() => { if (!p || p.state !== 'waiting' || stale) return; const t = setTimeout(go, c === 'online' ? 1500 : 6000); const on = () => go(); window.addEventListener('online', on); return () => { clearTimeout(t); window.removeEventListener('online', on); }; }, [p, c, stale]); // eslint-disable-line
  useEffect(() => { if (p?.state === 'sending' && !stale) { const t = setTimeout(go, 300); return () => clearTimeout(t); } }, []); // eslint-disable-line — app reopened in the middle of sending
  if (!p || p.state !== 'waiting') return null;
  return <div className="outbox card" role="alert"><b>طلبك لم يتأكد بعد</b><div className="small">{stale ? 'مضى وقت على محاولة الإرسال. هل ما زلت تريد إرساله؟' : 'الاتصال ضعيف. نعيد الإرسال تلقائياً، ولن يتكرر الطلب.'}</div><div className="row" style={{ marginTop: 8 }}><button className="btn sm" onClick={go}>إرسال الآن</button><button className="btn sm line" onClick={() => { if (window.confirm('إيقاف المحاولة؟ تحقق من «طلباتي» عند عودة الإنترنت.')) dropPending(); }}>إيقاف</button></div></div>;
}
