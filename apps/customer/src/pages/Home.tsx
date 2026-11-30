import { Search, Tag } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RestCard } from '../components/RestCard';
import { Empty } from '@shared/components/ui';
import { Burger, Cup, Pizza, Scooter } from '@shared/components/Deco';
import { useDB } from '@shared/store';
import { isOpenNow, kindOf } from '@shared/utils';
import { OfferCard } from './Lists';
import { Services } from '../components/Services';

export default function Home() {
  const db = useDB();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const active = db.restaurants.filter((r) => r.active);
  const groups = db.settings.services.filter((t) => t.active).map((tile) => ({ tile, list: active.filter((r) => kindOf(r) === tile.kind).sort((a, b) => Number(isOpenNow(b)) - Number(isOpenNow(a))) })).filter((g) => g.list.length);
  const offers = db.offers.filter((o) => o.active);
  return (
    <>
      <section className="hero">
        <div className="deco" aria-hidden="true"><span className="d1"><Pizza /></span><span className="d2"><Cup /></span><span className="d3"><Burger /></span></div>
        <h1>ماذا تحتاج اليوم؟</h1>
        <p>مطاعم، متاجر، بقاليات وصيدليات، وطلبك يصلك بسرعة.</p>
        <form className="search" onSubmit={(e) => { e.preventDefault(); nav(`/search?q=${encodeURIComponent(q)}`); }}>
          <Search size={20} color="var(--muted)" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن مطعم أو متجر أو منتج…" aria-label="بحث" />
        </form>
        <div className="road" aria-hidden="true"><div className="rider-wrap"><Scooter accent="#fff" box="#fff" /></div></div>
      </section>

      <div className="section-title"><h2>الأقسام</h2></div>
      <Services />

      {offers.length > 0 && <>
        <div className="section-title"><h2>العروض والخصومات</h2><Link to="/offers" className="small" style={{ color: 'var(--brand)', fontWeight: 700 }}>عرض الكل</Link></div>
        <div className="chips" style={{ gap: 12 }}>{offers.slice(0, 6).map((o) => <div key={o.id} style={{ width: 280, flex: 'none' }}><OfferCard o={o} /></div>)}</div>
      </>}

      {groups.map(({ tile, list }) => (
        <section key={tile.id}>
          <div className="section-title"><h2>{tile.name}</h2><Link to={`/restaurants?kind=${tile.kind}`} className="small" style={{ color: 'var(--brand)', fontWeight: 700 }}>الكل</Link></div>
          <div className="grid list">{list.map((r) => <RestCard key={r.id} r={r} />)}</div>
        </section>
      ))}
      {!groups.length && <Empty icon={<Tag size={36} />} text="لا توجد جهات متاحة حالياً" />}
    </>
  );
}
