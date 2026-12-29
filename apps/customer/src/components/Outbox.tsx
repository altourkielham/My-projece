import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { errText, useConnection, useUser } from '@shared/client';
import { useToast } from '@shared/components/ui';
import { dropPending, flush, isStale, owner, usePending } from '../cart';

/** Keeps re-sending an unconfirmed order and tells the customer the truth: it is NOT placed until the server says so. */
export function OutboxRunner() {
  const p = usePending(); const c = useConnection(); const nav = useNavigate(); const toast = useToast(); const stale = !!p && isStale(p); const u = useUser(); const whose = p ? owner(p) : 'mine';
  const go = () => flush().then((o) => { if (o) { toast(`تم تأكيد طلبك ${o.number}`, 'ok'); nav(`/orders/${o.id}`, { state: { fresh: true } }); } }).catch((e) => toast(errText(e), 'bad'));
  useEffect(() => { if (!p || p.state !== 'waiting' || stale || whose !== 'mine') return; const t = setTimeout(go, c === 'online' ? 1500 : 6000); const on = () => go(); window.addEventListener('online', on); return () => { clearTimeout(t); window.removeEventListener('online', on); }; }, [p, c, stale, whose]); // eslint-disable-line
  useEffect(() => { if (p && whose === 'other') { dropPending(); toast('طلب لم يتأكد يخص حساباً آخر، ولن يُرسل من هذا الحساب', 'bad'); } }, [p, whose, u?.id]); // eslint-disable-line
  if (!p || p.state !== 'waiting') return null;
  return <div className="outbox card" role="alert"><b>طلبك لم يتأكد بعد</b><div className="small">{whose === 'later' ? 'سجّل الدخول بالحساب نفسه لنكمل إرساله.' : stale ? 'مضى وقت على محاولة الإرسال. هل ما زلت تريد إرساله؟' : 'الاتصال ضعيف. نعيد الإرسال تلقائياً، ولن يتكرر الطلب.'}</div><div className="row" style={{ marginTop: 8 }}>{whose === 'later' ? <button className="btn sm" onClick={() => nav('/login?next=/cart')}>دخول</button> : <button className="btn sm" onClick={go}>إرسال الآن</button>}<button className="btn sm line" onClick={() => { if (window.confirm('إيقاف المحاولة؟ تحقق من «طلباتي» عند عودة الإنترنت.')) dropPending(); }}>إيقاف</button></div></div>;
}
