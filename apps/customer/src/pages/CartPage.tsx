import { Minus, Pencil, Plus, ShoppingBag, Tag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AddressModal, useAddress } from '../components/Address';
import { ProductImage, ProductModal } from '@shared/components/ProductModal';
import { Empty, Field, Modal, useMoney, useToast } from '@shared/components/ui';
import { GoogleMark, GoogleModal } from '@shared/Login';
import { A, lineUnit, priceCart, useCart, useDB, useSessionUser } from '@shared/store';
import type { CartLine } from '@shared/types';
import { brandStyle } from '@shared/theme';

export default function CartPage() {
  const db = useDB(); const cart = useCart(); const user = useSessionUser();
  const money = useMoney(); const toast = useToast(); const nav = useNavigate();
  const address = useAddress();
  const [addrOpen, setAddrOpen] = useState(false);
  const [edit, setEdit] = useState<CartLine | null>(null);
  const [code, setCode] = useState(cart.couponCode);
  const [note, setNote] = useState('');
  const [gate, setGate] = useState(false); const [gModal, setGModal] = useState(false); const [ph, setPh] = useState('');
  const [pm, setPm] = useState('');
  const r = db.restaurants.find((x) => x.id === cart.restaurantId);
  const appendOrder = cart.appendTo ? db.orders.find((o) => o.id === cart.appendTo) : undefined;
  if (appendOrder && r && !cart.lines.length) return <Empty icon={<ShoppingBag size={40} />} text={`لم تضف أصنافاً بعد إلى الطلب ${appendOrder.number}`}><Link to={`/r/${r.id}`} className="btn">اختر الأصناف</Link><button className="btn line" style={{ marginInlineStart: 8 }} onClick={() => A.clearCart()}>إلغاء الإضافة</button></Empty>;
  if (!r || !cart.lines.length) return <Empty icon={<ShoppingBag size={40} />} text="سلتك فارغة"><Link to="/restaurants" className="btn">تصفّح المطاعم</Link></Empty>;

  const pr = priceCart(db, cart);
  const methods = db.paymentMethods.filter((m) => m.active && r.paymentMethodIds.includes(m.id));
  const chosen = pm || methods[0]?.id || '';
  const editProduct = edit && db.products.find((p) => p.id === edit.productId);

  const confirmAppend = () => { const res = A.appendToOrder(); if (!res.ok) return toast(res.error, 'bad'); toast('أُضيفت الأصناف إلى طلبك', 'ok'); nav(`/orders/${res.id}`, { replace: true }); };
  const confirm = () => {
    if (!user) return setGate(true); // checkout needs an account
    const res = A.placeOrder({ address, paymentMethodId: chosen, note });
    if (!res.ok) { if (res.error.includes('عنوان')) setAddrOpen(true); return toast(res.error, 'bad'); }
    toast('تم إرسال طلبك بنجاح', 'ok');
    nav(`/orders/${res.id}`, { replace: true });
  };

  return (
    <div style={brandStyle(r.color, r.color2)}>
      <h2 style={{ marginBottom: 4 }}>سلة المشتريات</h2>
      <div className="muted" style={{ marginBottom: 12 }}>من <Link to={`/r/${r.id}`} style={{ color: 'var(--brand)', fontWeight: 700 }}>{r.name}</Link></div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', alignItems: 'start' }}>
        <div className="col">
          {cart.lines.map((l) => {
            const p = db.products.find((x) => x.id === l.productId); if (!p) return null;
            const { unit, sizeName, opts } = lineUnit(p, l);
            return (
              <div key={l.key} className="card flat row" style={{ alignItems: 'flex-start' }}>
                <ProductImage p={p} className="img" /><style>{`.card .img{width:72px;height:72px;border-radius:12px;object-fit:cover;flex:none}`}</style>
                <div className="grow">
                  <b>{p.name}</b>
                  <div className="muted small">{[sizeName, ...opts.map((o) => o.name)].filter(Boolean).join(' • ')}</div>
                  {l.note && <div className="small">📝 {l.note}</div>}
                  <div className="row between" style={{ marginTop: 8 }}>
                    <div className="qty"><button onClick={() => A.setLineQty(l.key, l.qty - 1)} aria-label="إنقاص"><Minus size={14} /></button><b>{l.qty}</b><button onClick={() => A.setLineQty(l.key, Math.min(p.stock ?? 99, l.qty + 1))} aria-label="زيادة"><Plus size={14} /></button></div>
                    <b className="price">{money(unit * l.qty)}</b>
                  </div>
                </div>
                <div className="col" style={{ gap: 6 }}>
                  <button className="icon-btn" onClick={() => setEdit(l)} aria-label="تعديل"><Pencil size={16} /></button>
                  <button className="icon-btn" onClick={() => A.setLineQty(l.key, 0)} aria-label="حذف"><Trash2 size={16} /></button>
                </div>
              </div>
            );
          })}
          <Link to={`/r/${r.id}`} className="btn ghost">+ إضافة المزيد من {r.name}</Link>
        </div>

        {appendOrder ? (
          <div className="card col">
            <b>إضافة إلى الطلب {appendOrder.number}</b>
            <div className="muted small">ستُضاف هذه الأصناف إلى طلبك الحالي بنفس العنوان وطريقة الدفع.</div>
            <div className="row between"><span>قيمة الإضافة</span><b className="price">{money(pr.subtotal)}</b></div>
            <button className="btn block" onClick={confirmAppend}>تأكيد الإضافة</button>
            <button className="btn line block" onClick={() => { A.clearCart(); nav(`/orders/${appendOrder.id}`); }}>إلغاء الإضافة</button>
          </div>
        ) : (
        <div className="card col">
          <div><b>عنوان التوصيل</b><div className="row" style={{ marginTop: 6 }}><span className="grow small">{address || <span className="muted">لم يُحدَّد بعد</span>}</span><button className="btn sm ghost" onClick={() => setAddrOpen(true)}>{address ? 'تغيير' : 'تحديد'}</button></div></div>
          <hr style={{ margin: 0 }} />
          <div><b>كوبون خصم</b>
            <div className="row" style={{ marginTop: 6 }}><input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="أدخل الكوبون" dir="ltr" /><button className="btn ghost" onClick={() => A.setCoupon(code)}><Tag size={16} />تطبيق</button></div>
            {cart.couponCode && (pr.couponError ? <div className="small" style={{ color: 'var(--bad)' }}>{pr.couponError}</div> : <div className="small" style={{ color: 'var(--ok)' }}>تم تطبيق الكوبون ✓</div>)}
          </div>
          <hr style={{ margin: 0 }} />
          <div><b>طريقة الدفع</b>
            <div style={{ marginTop: 6 }}>{methods.length ? methods.map((m) => <div key={m.id} className={`opt ${chosen === m.id ? 'on' : ''}`} onClick={() => setPm(m.id)}><input type="radio" readOnly checked={chosen === m.id} /><div><b>{m.name}</b><div className="hint">{m.details}</div></div></div>) : <div className="small" style={{ color: 'var(--bad)' }}>لا توجد طرق دفع متاحة لهذا المطعم</div>}</div>
          </div>
          <div className="field" style={{ margin: 0 }}><label>ملاحظات للطلب</label><textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="أي تعليمات إضافية…" /></div>
          <hr style={{ margin: 0 }} />
          <div className="col" style={{ gap: 4 }}>
            <div className="row between"><span>المجموع</span><span>{money(pr.subtotal)}</span></div>
            {pr.discount > 0 && <div className="row between" style={{ color: 'var(--ok)' }}><span>الخصم</span><span>- {money(pr.discount)}</span></div>}
            <div className="row between"><span>أجور التوصيل</span><span>{pr.deliveryFee ? money(pr.deliveryFee) : 'مجاني'}</span></div>
            <div className="row between" style={{ fontSize: '1.15rem', fontWeight: 800 }}><span>الإجمالي</span><span className="price">{money(pr.total)}</span></div>
          </div>
          {user && !user.phone && <div className="card flat"><Field label="رقم هاتفك للتواصل أثناء التوصيل"><input className="input" dir="ltr" inputMode="tel" value={ph} onChange={(e) => setPh(e.target.value)} placeholder="09xxxxxxxx" /></Field><button className="btn sm" onClick={() => { const r = A.updateProfile(user.name, ph); toast(r.ok ? 'تم حفظ الرقم' : r.error, r.ok ? 'ok' : 'bad'); }}>حفظ الرقم</button></div>}
          <button className="btn block" onClick={confirm} disabled={!methods.length}>{user ? 'تأكيد الطلب' : 'سجّل الدخول لإتمام الطلب'}</button>
          <button className="btn line block" onClick={() => window.confirm('إفراغ السلة؟') && A.clearCart()}>إفراغ السلة</button>
        </div>
        )}
      </div>
      {gate && <Modal title="سجّل الدخول لإتمام الطلب" onClose={() => setGate(false)}>
        <p className="muted" style={{ marginTop: 0 }}>سلتك محفوظة. سجّل دخولك ثم تابع الطلب.</p>
        <div className="col"><button className="btn block" onClick={() => nav('/login?next=/cart')}>الدخول برقم الهاتف</button><button className="btn line block" onClick={() => setGModal(true)}><GoogleMark />المتابعة عبر Google</button></div>
      </Modal>}
      {gModal && <GoogleModal onClose={() => setGModal(false)} onDone={() => { setGModal(false); setGate(false); toast('تم تسجيل الدخول', 'ok'); }} />}
      {addrOpen && <AddressModal onClose={() => setAddrOpen(false)} />}
      {edit && editProduct && <ProductModal p={editProduct} edit={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
