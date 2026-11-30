import { ArrowRight, Clock, Heart, MapPin, Phone, ShoppingBag, Star, Timer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ProductImage, ProductModal } from '@shared/components/ProductModal';
import { RestCover } from '../components/RestCard';
import { Empty, Logo, Stars, useMoney, useToast } from '@shared/components/ui';
import { A, priceCart, ratingOf, useCart, useDB, useSessionUser } from '@shared/store';
import { brandStyle } from '@shared/theme';
import type { Product } from '@shared/types';
import { DAYS, basePrice, closedReason, isOpenNow, oldBasePrice, timeAgo } from '@shared/utils';
import { OfferCard } from './Lists';

export default function RestaurantPage() {
  const { id } = useParams();
  const db = useDB(); const money = useMoney(); const nav = useNavigate(); const toast = useToast();
  const user = useSessionUser(); const cart = useCart();
  const [sp, setSp] = useSearchParams();
  const [sel, setSel] = useState<Product | null>(null);
  const [cat, setCat] = useState('');
  const r = db.restaurants.find((x) => x.id === id);
  const cats = db.categories.filter((c) => c.restaurantId === id && c.visible).sort((a, b) => a.order - b.order);
  const products = db.products.filter((p) => p.restaurantId === id && !p.hidden).sort((a, b) => a.order - b.order);

  useEffect(() => { const pid = sp.get('p'); if (pid) { const p = products.find((x) => x.id === pid); if (p) setSel(p); } }, []); // eslint-disable-line
  if (!r || (!r.active)) return <Empty text="المطعم غير متاح"><Link className="btn" to="/restaurants">كل المطاعم</Link></Empty>;

  const open = isOpenNow(r);
  const rt = ratingOf(db, r.id);
  const reviews = db.reviews.filter((x) => x.restaurantId === r.id).slice(0, 5);
  const offers = db.offers.filter((o) => o.active && (o.restaurantId === r.id));
  const fav = !!user?.favorites.includes(r.id);
  const today = r.hours[new Date().getDay()];
  const inCart = cart.restaurantId === r.id ? cart.lines.reduce((s, l) => s + l.qty, 0) : 0;
  const pr = priceCart(db, cart);
  const goCat = (cid: string) => { setCat(cid); document.getElementById(`cat-${cid}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  return (
    <div style={{ ...brandStyle(r.color, r.color2), margin: '-16px', paddingBottom: 90 }}>
      <div className="rest-hero">
        <button className="icon-btn back" onClick={() => nav(-1)} aria-label="رجوع"><ArrowRight size={20} /></button>
        <RestCover r={r} className="cv" />
        <style>{`.rest-hero .cv{height:220px}`}</style>
      </div>
      <div className="rest-info">
        <div className="card">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Logo src={r.logo} name={r.name} size="lg" color={r.color} />
            <div className="grow">
              <div className="row between"><h1 style={{ fontSize: '1.5rem' }}>{r.name}</h1>
                <button className="icon-btn" aria-label="المفضلة" onClick={() => { if (user?.role !== 'customer') return toast('سجّل الدخول كعميل', 'bad'); A.toggleFavorite(r.id); }}><Heart size={20} color={fav ? 'var(--bad)' : undefined} fill={fav ? 'var(--bad)' : 'none'} /></button></div>
              <p className="muted" style={{ margin: '4px 0' }}>{r.description}</p>
              <div className="row wrap"><span className={`badge ${open ? 'ok' : 'bad'}`}>{open ? 'مفتوح الآن' : closedReason(r)}</span><Stars value={rt.avg} count={rt.count} /></div>
            </div>
          </div>
          <div className="info-grid">
            <div><Timer size={18} color="var(--brand)" />تجهيز ~ {r.prepMinutes} دقيقة</div>
            <div><Clock size={18} color="var(--brand)" />{today?.open ? `اليوم ${today.from} – ${today.to}` : 'مغلق اليوم'}</div>
            <div><MapPin size={18} color="var(--brand)" />{r.address || 'العنوان غير محدد'}</div>
            {r.phone && <div><Phone size={18} color="var(--brand)" /><a href={`tel:${r.phone}`} dir="ltr">{r.phone}</a></div>}
            <div><ShoppingBag size={18} color="var(--brand)" />توصيل: {r.deliveryFee ? money(r.deliveryFee) : 'مجاني'}{r.minOrder ? ` • حد أدنى ${money(r.minOrder)}` : ''}</div>
          </div>
          <details style={{ marginTop: 10 }}><summary className="small muted" style={{ cursor: 'pointer' }}>أوقات العمل الأسبوعية</summary>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 4, marginTop: 8 }}>{r.hours.map((h, i) => <div key={i} className="small row between"><b>{DAYS[i]}</b><span>{h.open ? `${h.from} – ${h.to}` : 'مغلق'}</span></div>)}</div>
          </details>
        </div>

        {offers.length > 0 && <><div className="section-title"><h2>العروض الخاصة</h2></div><div className="chips" style={{ gap: 12 }}>{offers.map((o) => <div key={o.id} style={{ width: 260, flex: 'none' }}><OfferCard o={{ ...o, restaurantId: null }} /></div>)}</div></>}

        <div className="cat-nav"><div className="chips">{cats.map((c) => <button key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => goCat(c.id)}>{c.name}</button>)}</div></div>
        {cats.map((c) => {
          const list = products.filter((p) => p.categoryId === c.id);
          return (
            <section key={c.id} id={`cat-${c.id}`} style={{ scrollMarginTop: 120 }}>
              <div className="section-title"><h2>{c.name}</h2></div>
              {list.length ? <div className="grid g2">{list.map((p) => {
                const old = oldBasePrice(p); const off = !p.available || (p.stock != null && p.stock <= 0);
                return (
                  <button key={p.id} className={`prod ${off ? 'off' : ''}`} onClick={() => setSel(p)}>
                    <ProductImage p={p} />
                    <div className="grow col" style={{ gap: 2 }}>
                      <b>{p.name}</b><div className="muted small" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{p.description}</div>
                      <div style={{ marginTop: 'auto' }}>{old && <span className="old">{money(old)} </span>}<span className="price">{p.sizes.length ? 'ابتداءً من ' : ''}{money(basePrice(p))}</span>{off && <span className="badge bad" style={{ marginInlineStart: 6 }}>غير متوفر</span>}</div>
                    </div>
                  </button>
                );
              })}</div> : <div className="muted small">لا توجد وجبات في هذا القسم بعد.</div>}
            </section>
          );
        })}
        {!cats.length && <Empty text="لم تتم إضافة قائمة الطعام بعد" />}

        <div className="section-title"><h2>التقييمات</h2></div>
        {reviews.length ? <div className="col">{reviews.map((v) => <div key={v.id} className="card flat"><div className="row between"><b>{v.customerName}</b><span className="stars">{Array.from({ length: v.stars }).map((_, i) => <Star key={i} size={14} fill="currentColor" />)}</span></div><div>{v.text}</div><div className="hint">{timeAgo(v.at)}</div></div>)}</div> : <div className="muted small">لا توجد تقييمات بعد.</div>}
      </div>

      {inCart > 0 && <div className="cartbar"><Link to="/cart" className="btn block" style={{ justifyContent: 'space-between' }}><span>عرض السلة ({inCart})</span><span>{money(pr.subtotal)}</span></Link></div>}
      {sel && <ProductModal p={sel} disabled={!open || !sel.available || (sel.stock != null && sel.stock <= 0)} onClose={() => { setSel(null); if (sp.get('p')) setSp({}, { replace: true }); }} />}
    </div>
  );
}
