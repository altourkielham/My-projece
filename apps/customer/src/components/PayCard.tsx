import { BadgeCheck, Camera, Copy, Hourglass, RotateCcw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, img } from '@shared/client';
import { Field, useAction, useMoney, useToast } from '@shared/components/ui';
import type { Order } from '@shared/types';
import { copyText, fileToDataUrl, latin } from '@shared/utils';

const mmss = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
function CopyRow({ label, value, copy }: { label: string; value: string; copy: string }) {
  const toast = useToast();
  return <button type="button" className="copy-row" onClick={async () => toast((await copyText(copy)) ? `نُسخ: ${label}` : 'اضغط مطولاً على الرقم لنسخه', 'ok')} aria-label={`نسخ ${label}`}><span className="grow"><span className="muted small">{label}</span><b dir="auto">{value}</b></span><Copy size={18} /></button>;
}
/** Paying an order by transfer: where to send it, the transaction number, and what happens next. No password or wallet login is ever asked for. */
export function PayCard({ o, refresh }: { o: Order; refresh: () => Promise<void> }) {
  const money = useMoney(); const toast = useToast(); const { run, busy } = useAction(); const file = useRef<HTMLInputElement>(null); const [ref, setRef] = useState(''); const [pic, setPic] = useState(''); const [again, setAgain] = useState(false); const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!o.payBefore) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [o.payBefore]);
  if (!o.payTo) return null; const s = o.paymentStatus; const closed = ['cancelled', 'rejected'].includes(o.status);
  if (s === 'paid') return <div className="card row pay-ok"><BadgeCheck size={26} /><div><b>وصلنا المبلغ</b><div className="small muted">دفعت {money(o.paidAmount || o.total)} عبر {o.paymentName}. لا تدفع شيئاً للسائق.</div></div></div>;
  if (s === 'refund') return <div className="card row pay-wait"><RotateCcw size={26} /><div><b>سنعيد إليك المبلغ</b><div className="small muted">أُلغي الطلب، والإدارة تتابع إعادة {money(o.paidAmount || o.total)}. نرسل لك إشعاراً عند الانتهاء.</div></div></div>;
  if (s === 'refunded') return <div className="card row pay-ok"><BadgeCheck size={26} /><div><b>أُعيد إليك المبلغ</b><div className="small muted">{o.paymentNote}</div></div></div>;
  if (closed) return null;
  if (s === 'review' && !again) return <div className="card row pay-wait"><Hourglass size={26} className="turn" /><div className="grow"><b>نتأكد من وصول المبلغ</b><div className="small muted">رقم العملية <b dir="ltr">{o.paymentRef}</b>. {o.status === 'pending_admin' ? 'بعد التأكيد يصل طلبك إلى المتجر مباشرة.' : ''}</div><button className="link-btn" style={{ margin: '4px 0 0' }} onClick={() => { setRef(o.paymentRef ?? ''); setAgain(true); }}>كتبت الرقم خطأ؟ عدّله</button></div></div>;
  const left = o.payBefore ? o.payBefore - now : 0;
  return (
    <form className="card pay-card" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('POST', `/api/orders/${o.id}/payment`, { ref: latin(ref), image: pic || undefined }, { timeout: 60_000 }); setAgain(false); setPic(''); await refresh(); }, 'وصلنا رقم العملية'); }}>
      <div className="row between"><h3>ادفع عبر {o.paymentName}</h3>{!!o.payBefore && <span className={`badge ${left < 300_000 ? 'bad' : 'warn'}`} dir="ltr">{mmss(left)}</span>}</div>
      {o.paymentNote && <div className="notice small" role="alert" style={{ marginTop: 8 }}>لم نجد تحويلك: {o.paymentNote}. تحقق من الرقم وأرسله مجدداً.</div>}
      <ol className="steps"><li><b>حوّل المبلغ كاملاً إلى هذا الحساب</b>
        <CopyRow label="المبلغ" value={money(o.total)} copy={String(o.total)} /><CopyRow label="رقم الحساب" value={o.payTo.account} copy={o.payTo.account.replace(/\s+/g, ' ').trim()} />{o.payTo.holder && <CopyRow label="اسم صاحب الحساب" value={o.payTo.holder} copy={o.payTo.holder} />}
        {o.payTo.qr && <img className="pay-qr" src={img(o.payTo.qr)} alt="رمز QR للحساب" />}{o.payTo.details && <div className="small muted">{o.payTo.details}</div>}</li>
        <li><b>اكتب رقم العملية</b><Field label="رقم العملية (من إشعار التحويل)"><input id="pay-ref" className="input" dir="ltr" required minLength={4} maxLength={60} autoComplete="off" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
          <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) try { setPic(await fileToDataUrl(new File([f], 'r.jpg', { type: 'image/jpeg' }), 1500, .8)); } catch { toast('تعذّر قراءة الصورة', 'bad'); } }} />
          <button type="button" className="btn sm line" onClick={() => (pic ? setPic('') : file.current?.click())}><Camera size={16} />{pic ? 'إزالة صورة الإيصال' : 'أرفق صورة الإيصال (اختياري)'}</button>{pic && <img src={pic} alt="صورة الإيصال" className="pay-pic" />}</li></ol>
      <button className="btn block" disabled={busy}>{busy ? 'جارٍ الإرسال…' : 'حوّلت المبلغ'}</button>
      <div className="small muted center row" style={{ justifyContent: 'center', marginTop: 8 }}><ShieldCheck size={15} />لا نطلب كلمة سر حسابك أبداً</div>
    </form>
  );
}
