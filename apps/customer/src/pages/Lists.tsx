import { Heart, Search, Store, Tag } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RestCard } from '../components/RestCard';
import { ProductImage } from '@shared/components/ProductModal';
import { Empty, Tabs, useMoney } from '@shared/components/ui';
import { useDB, useSessionUser } from '@shared/store';
import type { Offer, VendorKind } from '@shared/types';
import { KINDS, basePrice, isOpenNow, kindOf } from '@shared/utils';

export function OfferCard({ o }: { o: Offer }) {
  const db = useDB();
  const r = db.restaurants.find((x) => x.id === o.restaurantId);
  const inner = (
    <div className="card" style={{ padding: 0, overflow: 'hidden', height: '100%' }}>
      {o.image ? <img src={o.image} alt="" style={{ height: 120, width: '100%', objectFit: 'cover' }} /> : <div className="ph" style={{ height: 120 }}><Tag size={34} /></div>}
      <div style={{ padding: 12 }}><b>{o.title}</b><div className="muted small">{o.description}</div>{r && <span className="badge" style={{ marginTop: 6 }}>{r.name}</span>}{o.endsAt && <div className="hint">ينتهي {o.endsAt}</div>}</div>
    </div>
  );
  return r ? <Link to={`/r/${r.id}`}>{inner}</Link> : inner;
}

export function Restaurants() {
  const db = useDB();
  const [sp, setSp] = useSearchParams();
  const kind = (sp.get('kind') || 'all') as VendorKind | 'all';
  const [f, setF] = useState<'all' | 'open' | 'closed'>('all');
  const [q, setQ] = useState('');
  const list = db.restaurants.filter((r) => r.active && (kind === 'all' || kindOf(r) === kind) && (f === 'all' || (f === 'open') === isOpenNow(r)) && r.name.includes(q));
  const title = kind === 'all' ? 'تصفّح' : KINDS[kind].many;
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>{title}</h2>
      <div className="chips">
        <button className={`chip ${kind === 'all' ? 'on' : ''}`} onClick={() => setSp({}, { replace: true })}>الكل</button>
        {db.settings.services.filter((t) => t.active).map((t) => <button key={t.id} className={`chip ${kind === t.kind ? 'on' : ''}`} onClick={() => setSp({ kind: t.kind }, { replace: true })}>{t.name}</button>)}
      </div>
      <div className="search card flat" style={{ margin: '4px 0 10px' }}><Search size={18} color="var(--muted)" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم" aria-label="بحث" /></div>
      <Tabs value={f} onChange={setF} tabs={[{ id: 'all', label: 'الكل' }, { id: 'open', label: 'مفتوح' }, { id: 'closed', label: 'مغلق' }]} />
      {list.length ? <div className="grid list">{list.map((r) => <RestCard key={r.id} r={r} />)}</div> : <Empty icon={<Store size={36} />} text={kind === 'all' ? 'لا توجد نتائج' : `لا توجد ${KINDS[kind].many} حالياً — ستُضاف قريباً`} />}
    </>
  );
}

export function Favorites() {
  const db = useDB(); const u = useSessionUser();
  if (!u) return <Empty icon={<Heart size={36} />} text="سجّل الدخول لعرض مفضلتك"><Link className="btn" to="/login">دخول</Link></Empty>;
  const list = db.restaurants.filter((r) => r.active && u.favorites.includes(r.id));
  return <><h2 style={{ marginBottom: 12 }}>المفضلة</h2>{list.length ? <div className="grid list">{list.map((r) => <RestCard key={r.id} r={r} />)}</div> : <Empty icon={<Heart size={36} />} text="لم تضف أي مطعم للمفضلة بعد" />}</>;
}

export function Offers() {
  const db = useDB();
  const offers = db.offers.filter((o) => o.active);
  return <><h2 style={{ marginBottom: 12 }}>العروض والخصومات</h2>{offers.length ? <div className="grid g2">{offers.map((o) => <OfferCard key={o.id} o={o} />)}</div> : <Empty icon={<Tag size={36} />} text="لا توجد عروض حالياً" />}</>;
}

export function SearchPage() {
  const db = useDB(); const money = useMoney();
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '';
  const rs = q ? db.restaurants.filter((r) => r.active && (r.name.includes(q) || r.description.includes(q))) : [];
  const ps = q ? db.products.filter((p) => !p.hidden && (p.name.includes(q) || p.description.includes(q) || p.ingredients.includes(q)) && db.restaurants.find((r) => r.id === p.restaurantId)?.active) : [];
  return (
    <>
      <div className="search card flat"><Search size={18} color="var(--muted)" /><input autoFocus value={q} onChange={(e) => setSp({ q: e.target.value }, { replace: true })} placeholder="ابحث عن مطعم أو متجر أو منتج…" aria-label="بحث" /></div>
      {!q && <Empty icon={<Search size={36} />} text="اكتب اسم مطعم أو وجبة" />}
      {q && !rs.length && !ps.length && <Empty text="لا توجد نتائج مطابقة" />}
      {rs.length > 0 && <><div className="section-title"><h2>المطاعم</h2></div><div className="grid list">{rs.map((r) => <RestCard key={r.id} r={r} />)}</div></>}
      {ps.length > 0 && <><div className="section-title"><h2>الوجبات</h2></div><div className="grid g2">{ps.map((p) => { const r = db.restaurants.find((x) => x.id === p.restaurantId)!; return (
        <Link key={p.id} to={`/r/${r.id}?p=${p.id}`} className="prod"><ProductImage p={p} /><div className="grow"><b>{p.name}</b><div className="muted small">{r.name}</div><div className="price">{money(basePrice(p))}</div></div></Link>
      ); })}</div></>}
    </>
  );
}
