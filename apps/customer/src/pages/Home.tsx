import { Search, Tag } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RestCard } from '../components/RestCard';
import { Empty } from '@shared/components/ui';
import { Burger, Cup, Pizza, Scooter } from '@shared/components/Deco';
import { useDB } from '@shared/store';
import { isOpenNow } from '@shared/utils';
import { OfferCard } from './Lists';
import { Services } from '../components/Services';

export default function Home() {
  const db = useDB();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const active = db.restaurants.filter((r) => r.active);
  const open = active.filter(isOpenNow);
  const closed = active.filter((r) => !isOpenNow(r));
  const offers = db.offers.filter((o) => o.active);
  return (
    <>
      <section className="hero">
        <div className="deco" aria-hidden="true"><span className="d1"><Pizza /></span><span className="d2"><Cup /></span><span className="d3"><Burger /></span></div>
        <h1>ماذا تشتهي اليوم؟</h1>
        <p>اطلب من أفضل المطاعم واستلم طلبك بسرعة.</p>
        <form className="search" onSubmit={(e) => { e.preventDefault(); nav(`/search?q=${encodeURIComponent(q)}`); }}>
          <Search size={20} color="var(--muted)" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن مطعم أو وجبة…" aria-label="بحث" />
        </form>
        <div className="road" aria-hidden="true"><div className="rider-wrap"><Scooter accent="#fff" box="#fff" /></div></div>
      </section>

      <div className="section-title"><h2>الأقسام</h2></div>
      <Services />

      {offers.length > 0 && <>
        <div className="section-title"><h2>العروض والخصومات</h2><Link to="/offers" className="small" style={{ color: 'var(--brand)', fontWeight: 700 }}>عرض الكل</Link></div>
        <div className="chips" style={{ gap: 12 }}>{offers.slice(0, 6).map((o) => <div key={o.id} style={{ width: 280, flex: 'none' }}><OfferCard o={o} /></div>)}</div>
      </>}

      <div className="section-title"><h2>المطاعم المفتوحة الآن</h2><Link to="/restaurants" className="small" style={{ color: 'var(--brand)', fontWeight: 700 }}>الكل</Link></div>
      {open.length ? <div className="grid list">{open.map((r) => <RestCard key={r.id} r={r} />)}</div> : <Empty icon={<Tag size={36} />} text="لا توجد مطاعم مفتوحة حالياً" />}

      {closed.length > 0 && <>
        <div className="section-title"><h2>مغلقة حالياً</h2></div>
        <div className="grid list">{closed.map((r) => <RestCard key={r.id} r={r} />)}</div>
      </>}
    </>
  );
}
