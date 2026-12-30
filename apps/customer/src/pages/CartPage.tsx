import { Banknote, Gift, Minus, Pencil, Plus, ShoppingBag, Smartphone, Tag, Trash2, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, api, patchUser, storage, useConfig, useLive, useQuery, useUser } from '@shared/client';
import { Coupons } from '../components/Coupons';
import { ProductImage, ProductModal } from '@shared/components/ProductModal';
import { Empty, Field, Modal, QueryState, Toggle, useAction, useMoney, useToast } from '@shared/components/ui';
import { brandStyle } from '@shared/theme';
import type { CartLine, Category, Partner, Product } from '@shared/types';
import { closedText, lineUnit, pts, together } from '@shared/utils';
import { AddressModal, useAddress } from '../components/Address';
import { C, submit, toLines, useCart, usePending } from '../cart';

interface Quote { subtotal: number; discount: number; couponError: string; points: { balance: number; points: number; value: number; why: '' | 'guest' | 'few' } | null; pointsOff: number; earn: number; deliveryFee: number; total: number; minOrder: number; freeFrom: number }
/** How far the cart is from free delivery. */
function FreeBar({ goods, from }: { goods: number; from: number }) { const money = useMoney(); const left = from - goods; return <div className={`free-bar ${left <= 0 ? 'done' : ''}`} data-free-bar><div className="small"><Zap size={15} />{left > 0 ? <>أضف بقيمة <b>{money(left)}</b> ليصبح التوصيل مجانياً</> : <b>التوصيل مجاني لهذا الطلب</b>}</div><div className="free-line"><i style={{ width: `${Math.min(100, Math.max(4, (goods / from) * 100))}%` }} /></div></div>; }
/** Points as money off this order. The server says how many may be used. */
function PointsRow({ q }: { q: Quote }) {
  const cart = useCart(); const money = useMoney(); const rules = useConfig().settings.rewards; const p = q.points; if (!p || !rules || !p.balance) return null;
  if (p.why || !p.points) return <div className="pts-row off"><Gift size={20} /><div className="grow small">لديك <b>{pts(p.balance)}</b>. {p.why === 'guest' ? <>أنشئ حساباً من <Link to="/profile" className="more">حسابي</Link> لتستعملها</> : p.why === 'few' ? `تستعملها عندما يصل رصيدك إلى ${pts(rules.minRedeem)}` : 'قيمة هذه السلة لا تكفي لاستعمالها'}</div></div>;
  return <div className={`pts-row ${cart.points ? 'on' : ''}`} data-points><Gift size={20} /><div className="grow"><b>استعمل نقاطي</b><div className="small">وفّر {money(p.value)} بـ {pts(p.points)}{p.points < p.balance && <span className="muted"> من {p.balance.toLocaleString('en-US')}</span>}</div></div><Toggle on={!!cart.points} onChange={(v) => C.points(v)} label="استعمل نقاطي" /></div>;
}
export default function CartPage() {
  const cart = useCart(); const pending = usePending(); const user = useUser(); const cfg = useConfig(); const money = useMoney(); const toast = useToast(); const nav = useNavigate(); const address = useAddress(); const { run, busy } = useAction();
  const [addr, setAddr] = useState(false); const [edit, setEdit] = useState<CartLine | null>(null); const [code, setCode] = useState(cart.coupon); const [note, setNote] = useState(''); const [pm, setPm] = useState(''); const [zone, setZoneS] = useState(() => storage.get('zone', '')); const [gate, setGate] = useState(false); const [name, setName] = useState(''); const [phone, setPhone] = useState('');
  const setZone = (z: string) => { setZoneS(z); storage.set('zone', z); };
  const pq = useQuery<{ partner: Partner; categories: Category[]; products: Product[] }>(cart.partnerId ? `/api/partners/${cart.partnerId}` : null, { on: ['public.catalog'] }); const r = pq.data?.partner;
  const [quote, setQuote] = useState<Quote | null>(null); const [pricedFor, setPricedFor] = useState(''); const [qErr, setQErr] = useState(''); const [tick, setTick] = useState(0); useLive((e) => { if (e.type.startsWith('public.')) setTick((x) => x + 1); });
  const zoneOk = !r?.zones.length || r.zones.some((z) => z.name === zone); const body = JSON.stringify({ partnerId: cart.partnerId, lines: toLines(cart), zone: zoneOk && r?.zones.length ? zone : undefined, couponCode: cart.coupon || undefined, usePoints: cart.points || undefined });
  // the server prices the cart; what is shown is exactly what will be charged
  useEffect(() => { if (!cart.lines.length) return; let on = true; let t = setTimeout(() => api<Quote>('POST', '/api/orders/quote', JSON.parse(body), { retries: 2 }).then((q) => { if (on) { setQuote(q); setPricedFor(body); setQErr(''); } }).catch((e: ApiError) => { if (!on) return; if (e.offline) t = setTimeout(() => setTick((x) => x + 1), 3000); else { setQuote(null); setQErr(e.message); } }), 250); return () => { on = false; clearTimeout(t); }; }, [body, tick]); // eslint-disable-line

  if (cart.appendTo && !cart.lines.length) return <Empty icon={<ShoppingBag size={40} />} text="اختر ما تريد إضافته إلى طلبك"><Link to={`/r/${cart.partnerId}`} className="btn">اختيار المنتجات</Link> <button className="btn line" onClick={() => C.clear()}>إلغاء الإضافة</button></Empty>;
  if (!cart.lines.length) return <Empty icon={<ShoppingBag size={40} />} text="سلتك فارغة"><Link to="/restaurants" className="btn">تصفّح المتاجر</Link></Empty>;
  if (!r) return pq.error?.status === 404 ? <Empty text="هذا المتجر لم يعد متاحاً"><button className="btn" onClick={() => C.clear()}>إفراغ السلة</button></Empty> : <QueryState q={pq} />;

  const local = cart.lines.reduce((s, l) => s + lineUnit(l.snapshot, l, together(cart.lines, l)).unit * l.qty, 0); const changed = quote && pricedFor === body && quote.subtotal !== local; const fresh = (l: CartLine) => pq.data!.products.find((p) => p.id === l.productId) ?? l.snapshot;
  const methods = cfg.paymentMethods.filter((m) => r.paymentMethodIds.includes(m.id)); const chosen = methods.some((m) => m.id === pm) ? pm : methods[0]?.id ?? ''; const transfer = (methods.find((m) => m.id === chosen)?.kind ?? 'cash') !== 'cash'; const needContact = !!user && (!user.phone || !user.name || user.name === 'ضيف');
  const syncSnapshots = () => cart.lines.forEach((l) => { const f = fresh(l); if (f !== l.snapshot) C.add(r.id, { ...l, snapshot: f }, l.key); });

  // confirming needs the price of exactly this cart: an early tap would be refused and lost
  const pricing = !!user && !cart.appendTo && !qErr && (!quote || pricedFor !== body);
  const confirm = () => run(async () => {
    if (!user) return setGate(true);
    if (cart.appendTo) { const o = await submit(`/api/orders/${cart.appendTo}/items`, { lines: toLines(cart) }); if (o) { toast('أُضيفت المنتجات إلى طلبك', 'ok'); nav(`/orders/${o.id}`, { replace: true }); } return; }
    if (needContact) { if (!name.trim() && (!user.name || user.name === 'ضيف')) throw new Error('اكتب اسمك'); const u = await api('PATCH', '/api/auth/profile', { name: name.trim() || user.name, phone: user.phone ? undefined : phone }); patchUser(u.user); }
    if (!address?.text) { setAddr(true); return; } if (!zoneOk) throw new Error('اختر منطقة التوصيل'); if (!quote) throw new Error('ننتظر تأكيد السعر من الخادم، تحقق من الاتصال');
    try { const o = await submit('/api/orders', { ...JSON.parse(body), address: address.text, addressLat: address.lat ?? null, addressLng: address.lng ?? null, paymentMethodId: chosen, note: note.trim() || undefined, expectedTotal: quote.total }); if (o) nav(`/orders/${o.id}`, { replace: true, state: { fresh: true } }); }
    catch (e) { const x = e as ApiError; if (x.code === 'PRICE_CHANGED' || x.code === 'OUT_OF_STOCK' || x.code === 'UNAVAILABLE') { setTick((t) => t + 1); pq.refetch(); } if (x.code === 'PHONE_REQUIRED') patchUser({ ...user, phone: null }); throw e; }
  });
  return (
    <div style={brandStyle(r.color, r.color2)}>
      <h2 style={{ marginBottom: 4 }}>{cart.appendTo ? 'إضافة إلى طلبك' : 'سلة المشتريات'}</h2><div className="muted" style={{ marginBottom: 12 }}>من <Link to={`/r/${r.id}`} style={{ color: 'var(--brand)', fontWeight: 700 }}>{r.name}</Link></div>
      {!r.isOpen && <div className="card notice" role="alert">{r.name}: {closedText(r)}. سلتك محفوظة حتى يفتح.</div>}
      {changed && <div className="card notice" role="alert">تغيّرت الأسعار منذ إضافتك للمنتجات. المجموع الحالي {money(quote!.subtotal)}. <button className="link-btn" style={{ display: 'inline', margin: 0 }} onClick={syncSnapshots}>موافق</button></div>}{qErr && <div className="card notice" role="alert">{qErr}</div>}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))', alignItems: 'start' }}>
        <div className="col">{cart.lines.map((l) => { const { unit, sizeName, opts, bulk } = lineUnit(l.snapshot, l, together(cart.lines, l)); const p = l.snapshot; return <div key={l.key} className="card flat row cart-line" style={{ alignItems: 'flex-start' }}><ProductImage p={p} /><div className="grow"><b>{p.name}</b><div className="muted small">{[sizeName, ...opts.map((o) => o.name)].filter(Boolean).join(' • ')}</div>{l.note && <div className="small">📝 {l.note}</div>}{bulk && <div className="small" style={{ color: 'var(--ok)', fontWeight: 700 }} data-bulk-hint>أضف {bulk.missing} {sizeName} لتصبح القطعة بـ {money(bulk.price)}</div>}<div className="row between wrap" style={{ marginTop: 8 }}><div className="qty"><button onClick={() => C.qty(l.key, l.qty - 1)} aria-label="إنقاص"><Minus size={14} /></button><b>{l.qty}</b><button onClick={() => C.qty(l.key, Math.min(p.stock ?? 99, l.qty + 1))} aria-label="زيادة"><Plus size={14} /></button></div><b className="price">{money(unit * l.qty)}</b></div></div><div className="col" style={{ gap: 6 }}><button className="icon-btn" onClick={() => setEdit(l)} aria-label="تعديل"><Pencil size={16} /></button><button className="icon-btn" onClick={() => C.qty(l.key, 0)} aria-label="حذف"><Trash2 size={16} /></button></div></div>; })}<Link to={`/r/${r.id}`} className="btn ghost">+ إضافة المزيد من {r.name}</Link></div>
        <div className="card col">
          {!cart.appendTo && <>
            <div><b>عنوان التوصيل</b><div className="row" style={{ marginTop: 6 }}><span className="grow small">{address?.text || <span className="muted">لم يُحدَّد بعد</span>}</span><button className="btn sm ghost" onClick={() => setAddr(true)}>{address ? 'تغيير' : 'تحديد'}</button></div></div>
            {r.zones.length > 0 && <Field label="منطقة التوصيل"><select id="zone" className="input" value={zoneOk ? zone : ''} onChange={(e) => setZone(e.target.value)}><option value="">اختر المنطقة…</option>{r.zones.map((z) => <option key={z.name} value={z.name}>{z.name} — {z.fee ? money(z.fee) : 'مجاني'}</option>)}</select></Field>}
            {needContact && <div className="card flat"><b>معلومات التواصل</b>{(!user.name || user.name === 'ضيف') && <Field label="الاسم"><input id="contact-name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>}{!user.phone && <Field label="رقم الهاتف"><input id="contact-phone" className="input" dir="ltr" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xxxxxxxx" /></Field>}</div>}
            <div><b>كوبون خصم</b><div className="row" style={{ marginTop: 6 }}><input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="أدخل الكوبون" aria-label="كوبون" dir="ltr" /><button className="btn ghost" onClick={() => C.coupon(code.trim())}><Tag size={16} />تطبيق</button></div>{cart.coupon && quote && (quote.couponError ? <div className="small" style={{ color: 'var(--bad)' }}>{quote.couponError}</div> : <div className="small" style={{ color: 'var(--ok)' }}>طُبّق الكوبون ✓</div>)}<Coupons partnerId={r.id} using={cart.coupon} goods={quote?.subtotal ?? local} use={(c) => { setCode(c); C.coupon(c); }} /></div>
            {quote && <PointsRow q={quote} />}
            <div><b>طريقة الدفع</b><div style={{ marginTop: 6 }}>{methods.map((m) => <label key={m.id} className={`opt ${chosen === m.id ? 'on' : ''}`}><input type="radio" name="pm" checked={chosen === m.id} onChange={() => setPm(m.id)} /><span className="pm-ic">{m.kind === 'cash' ? <Banknote size={20} /> : <Smartphone size={20} />}</span><div><b>{m.name}</b><div className="hint">{m.details}</div></div></label>)}{!methods.length && <div className="small" style={{ color: 'var(--bad)' }}>لا توجد طريقة دفع متاحة</div>}</div></div>
            <Field label="ملاحظات للطلب"><textarea className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="أي تعليمات إضافية…" /></Field></>}
          {!cart.appendTo && quote && quote.freeFrom > 0 && <FreeBar goods={quote.subtotal - quote.discount} from={quote.freeFrom} />}
          <div className="col" style={{ gap: 4 }}><div className="row between"><span>المجموع</span><span>{money(quote?.subtotal ?? local)}</span></div>{!cart.appendTo && <>{!!quote?.discount && <div className="row between" style={{ color: 'var(--ok)' }}><span>الخصم</span><span>- {money(quote.discount)}</span></div>}{!!quote?.pointsOff && <div className="row between" style={{ color: 'var(--ok)' }} data-points-off><span>خصم النقاط</span><span>- {money(quote.pointsOff)}</span></div>}<div className="row between"><span>أجور التوصيل</span><span>{quote ? (zoneOk ? quote.deliveryFee ? money(quote.deliveryFee) : 'مجاني' : 'اختر المنطقة') : '…'}</span></div><div className="row between" style={{ fontSize: '1.15rem', fontWeight: 800 }}><span>الإجمالي</span><span className="price">{quote ? money(quote.total) : '…'}</span></div>{!!quote?.earn && <div className="earn" data-earn><Zap size={15} />ستربح <b>{pts(quote.earn)}</b> عند استلام الطلب</div>}</>}</div>
          {quote && !cart.appendTo && quote.subtotal < quote.minOrder && <div className="small" style={{ color: 'var(--bad)' }}>الحد الأدنى للطلب {money(quote.minOrder)}</div>}
          <button className="btn block" data-confirm onClick={confirm} disabled={busy || !!pending || pricing || (!cart.appendTo && (!methods.length || !r.isOpen || cfg.settings.ordersPaused || !!qErr || (!!quote && quote.subtotal < quote.minOrder)))}>{busy || pending ? 'ننتظر تأكيد الخادم…' : pricing ? 'نحسب السعر…' : cart.appendTo ? 'تأكيد الإضافة' : user ? (transfer ? 'تأكيد الطلب والدفع' : 'تأكيد الطلب') : 'سجّل الدخول لإتمام الطلب'}</button>{cfg.settings.ordersPaused && <div className="small center">{cfg.settings.pauseMessage}</div>}
          <button className="btn line block" onClick={() => window.confirm(cart.appendTo ? 'إلغاء الإضافة؟' : 'إفراغ السلة؟') && C.clear()}>{cart.appendTo ? 'إلغاء الإضافة' : 'إفراغ السلة'}</button>{cart.appendTo && <button className="btn ghost block" onClick={() => { const p = cart.parked; if (!p?.lines.length || p.partnerId === cart.partnerId || window.confirm('ستُستبدل سلتك السابقة من المتجر الآخر. متابعة؟')) C.detach(); }}>اطلبها كطلب جديد</button>}
        </div>
      </div>
      {gate && <Modal title="خطوة أخيرة لإتمام الطلب" onClose={() => setGate(false)}><p className="muted" style={{ marginTop: 0 }}>سلتك محفوظة وستجدها كما هي.</p><Link className="btn block" to="/login?next=/cart">الدخول أو إنشاء حساب أو المتابعة كضيف</Link></Modal>}
      {addr && <AddressModal onClose={() => setAddr(false)} />}{edit && <ProductModal p={fresh(edit)} kind={r.kind} edit={edit} onAdd={(l) => C.add(r.id, l, edit.key) === 'ok'} onClose={() => setEdit(null)} />}
    </div>
  );
}
