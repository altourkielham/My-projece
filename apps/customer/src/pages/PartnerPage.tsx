import { ArrowRight, Clock, Heart, MapPin, Phone, ShoppingBag, Star, Timer, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ProductImage, ProductModal } from '@shared/components/ProductModal';
import { RestCover } from '../components/RestCard';
import { Empty, Logo, QueryState, Stars, useMoney } from '@shared/components/ui';
import { useQuery, useText } from '@shared/client';
import { brandStyle } from '@shared/theme';
import type { Category, Offer, Partner, Product } from '@shared/types';
import { DAYS, basePrice, closedText, lineUnit, oldBasePrice, timeAgo } from '@shared/utils';
import { C, useCart } from '../cart';
import { useFavorites } from '../data';
import { OfferCard } from './Lists';

interface Page { partner: Partner; categories: Category[]; products: Product[]; offers: Offer[]; reviews: { customerName: string; stars: number; text: string; at: number }[]; branches: { id: string; name: string; address: string }[] }
const OTHER = '-';
export default function PartnerPage() {
  const { id } = useParams(); const money = useMoney(); const nav = useNavigate(); const cart = useCart(); const { has, toggle } = useFavorites(); const text = useText();
  const [sp, setSp] = useSearchParams(); const [sel, setSel] = useState<Product | null>(null); const [cat, setCat] = useState('');
  const q = useQuery<Page>(`/api/partners/${id}`, { on: ['public.catalog'] }); const opened = useRef(false);
  useEffect(() => { const pid = sp.get('p'); if (pid && q.data && !opened.current) { opened.current = true; const x = q.data.products.find((y) => y.id === pid); if (x) setSel(x); } }, [q.data]); // eslint-disable-line
  if (!q.data) return q.error?.status === 404 ? <Empty text="هذا المتجر غير متاح حالياً"><Link className="btn" to="/restaurants">تصفّح غيره</Link></Empty> : <QueryState q={q} skeleton={5} />;
  const { partner: r, categories: cats, products, offers, reviews, branches } = q.data; const open = r.isOpen; const fav = has(r.id); const today = r.hours[new Date().getDay()];
  const inCart = cart.partnerId === r.id ? cart.lines.reduce((s, l) => s + l.qty, 0) : 0; const sum = cart.lines.reduce((s, l) => s + lineUnit(l.snapshot, l).unit * l.qty, 0);
  const add = (l: Parameters<typeof C.add>[1]) => {
    for (let i = 0; i < 3 && C.add(r.id, l) !== 'ok'; i++) { // at most two questions: end "add to order", then replace the normal cart
      if (i === 2 || !window.confirm(C.adding() ? 'أنت تضيف أصنافاً إلى طلب من متجر آخر. إلغاء الإضافة؟' : 'سلتك تحتوي على منتجات من متجر آخر. هل تريد إفراغها والبدء بطلب جديد؟')) return false; C.clear();
    }
    return true;
  };
  // goods whose section was deleted still have a place; goods of a hidden section stay hidden with it
  const shown = [...cats, { id: OTHER, name: products.some((p) => p.categoryId) ? 'أصناف أخرى' : 'المنتجات' }].filter((c) => products.some((p) => (p.categoryId ?? OTHER) === c.id));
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
                <button className="icon-btn" aria-label="المفضلة" onClick={() => toggle(r.id)}><Heart size={20} color={fav ? 'var(--bad)' : undefined} fill={fav ? 'var(--bad)' : 'none'} /></button></div>
              <p className="muted" style={{ margin: '4px 0' }}>{r.description}</p>
              <div className="row wrap"><span className={`badge ${open ? 'ok' : 'bad'}`}>{open ? 'مفتوح الآن' : closedText(r)}</span><Stars value={r.rating} count={r.ratingCount} /></div>
            </div>
          </div>
          <div className="info-grid">
            <div><Timer size={18} color="var(--brand)" />تجهيز ~ {r.prepMinutes} دقيقة</div>
            <div><Clock size={18} color="var(--brand)" />{today?.open ? `اليوم ${today.from} – ${today.to}` : 'مغلق اليوم'}</div>
            <div><MapPin size={18} color="var(--brand)" />{r.address || 'العنوان غير محدد'}</div>
            {r.phone && <div><Phone size={18} color="var(--brand)" /><a href={`tel:${r.phone}`} dir="ltr">{r.phone}</a></div>}
            <div><ShoppingBag size={18} color="var(--brand)" />توصيل: {r.zones.length ? `حسب المنطقة (${money(Math.min(...r.zones.map((z) => z.fee)))}+)` : r.deliveryFee ? money(r.deliveryFee) : 'مجاني'}{r.minOrder ? ` • حد أدنى ${money(r.minOrder)}` : ''}</div>
            {r.freeFrom > 0 && <div data-free><Zap size={18} color="var(--brand)" />توصيل مجاني للطلب من {money(r.freeFrom)}</div>}
          </div>
          <details style={{ marginTop: 10 }}><summary className="small muted" style={{ cursor: 'pointer' }}>أوقات العمل الأسبوعية</summary>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 4, marginTop: 8 }}>{r.hours.map((h, i) => <div key={i} className="small row between"><b>{DAYS[i]}</b><span>{h.open ? `${h.from} – ${h.to}` : 'مغلق'}</span></div>)}</div>
          </details>
        </div>

        {offers.length > 0 && <><div className="section-title"><h2>العروض الخاصة</h2></div><div className="chips" style={{ gap: 12 }}>{offers.map((o) => <div key={o.id} style={{ width: 260, flex: 'none' }}><OfferCard o={{ ...o, partnerId: null }} /></div>)}</div></>}

        <div className="cat-nav"><div className="chips">{shown.map((c) => <button key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => goCat(c.id)}>{c.name}</button>)}</div></div>
        {shown.map((c) => {
          const list = products.filter((p) => (p.categoryId ?? OTHER) === c.id);
          return (
            <section key={c.id} id={`cat-${c.id}`} style={{ scrollMarginTop: 120 }}>
              <div className="section-title"><h2>{c.name}</h2></div>
              {list.length ? <div className="grid g2">{list.map((p) => {
                const old = oldBasePrice(p); const off = !p.available || (p.stock != null && p.stock <= 0);
                return (
                  <button key={p.id} className={`prod ${off ? 'off' : ''}`} onClick={() => setSel(p)}>
                    <ProductImage p={p} />
                    <div className="grow col" style={{ gap: 2 }}>
                      <b>{p.name}</b><div className="muted small" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{p.description || p.ingredients}</div>
                      <div style={{ marginTop: 'auto' }}>{old && <span className="old">{money(old)} </span>}{p.sizes.length > 0 && <span className="muted small">ابتداءً من </span>}<span className="price">{money(basePrice(p))}</span>{off && <span className="badge bad" style={{ marginInlineStart: 6 }}>غير متوفر</span>}</div>
                    </div>
                  </button>
                );
              })}</div> : <div className="muted small">لا توجد منتجات في هذا القسم بعد.</div>}
            </section>
          );
        })}
        {!products.length && <Empty text="لم تُضف المنتجات بعد" />}

        {branches.length > 0 && <><div className="section-title"><h2>الفروع</h2></div><div className="col">{branches.map((b) => <Link key={b.id} to={`/r/${b.id}`} className="card flat row between"><b>{b.name}</b><span className="muted small">{b.address}</span></Link>)}</div></>}
        <div className="section-title"><h2>{text('customer.reviewsTitle', 'التقييمات')}</h2></div>
        {reviews.length ? <div className="col">{reviews.map((v) => <div key={v.at} className="card flat"><div className="row between"><b>{v.customerName}</b><span className="stars">{Array.from({ length: v.stars }).map((_, i) => <Star key={i} size={14} fill="currentColor" />)}</span></div><div>{v.text}</div><div className="hint">{timeAgo(v.at)}</div></div>)}</div> : <div className="muted small">لا توجد تقييمات بعد.</div>}
      </div>

      {inCart > 0 && <div className="cartbar"><Link to="/cart" className="btn block" style={{ justifyContent: 'space-between' }}><span>{cart.appendTo ? 'إضافة إلى طلبك' : 'عرض السلة'} ({inCart})</span><span>{money(sum)}</span></Link></div>}
      {sel && <ProductModal p={sel} kind={r.kind} onAdd={add} disabled={!open || !sel.available || (sel.stock != null && sel.stock <= 0)} onClose={() => { setSel(null); if (sp.get('p')) setSp({}, { replace: true }); }} />}
    </div>
  );
}
