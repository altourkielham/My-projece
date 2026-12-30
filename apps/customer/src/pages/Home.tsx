import { Search, Store } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useConfig, useQuery, useText, withPreview } from '@shared/client';
import { ProductImage } from '@shared/components/ProductModal';
import { Empty, QueryState, useMoney } from '@shared/components/ui';
import type { Offer, Partner, Product } from '@shared/types';
import { basePrice } from '@shared/utils';
import { AdCarousel } from '../components/AdCarousel';
import { AdPopup } from '../components/AdPopup';
import { RestCard } from '../components/RestCard';
import { RewardStrip } from '../components/RewardStrip';
import { listOf, Services } from '../components/Services';
import { OfferCard } from './Lists';

export default function Home() {
  const { settings, config } = useConfig(); const text = useText(); const nav = useNavigate(); const money = useMoney(); const [q, setQ] = useState('');
  const pq = useQuery<{ groups: { sectionId: string; total: number; partners: Partner[] }[] }>(withPreview('/api/home'), { on: ['public.'] }); const oq = useQuery<{ offers: Offer[] }>('/api/offers', { on: ['public.catalog'] });
  const fq = useQuery<{ partners: Partner[]; products: Product[] }>(config.featuredPartnerIds.length || config.featuredProductIds.length ? withPreview('/api/featured') : null, { on: ['public.'] });
  const groups = (pq.data?.groups ?? []).flatMap((g) => { const s = config.sections.find((x) => x.id === g.sectionId); return s ? [{ s, list: g.partners }] : []; }); const more = (to: string) => <Link to={to} className="small more">الكل</Link>;
  return (
    <>
      <form className="search-bar" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`); }}><Search size={20} color="var(--muted)" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={text('customer.searchPlaceholder', 'ابحث عن أي شيء…')} aria-label="بحث" /></form>
      {settings.ordersPaused && <div className="card notice" role="status">⏸️ {settings.pauseMessage}</div>}
      <AdCarousel />
      {config.sections.length > 0 && <><div className="section-title"><h2>{text('customer.homeTitle', 'الأقسام')}</h2></div><Services /></>}
      <RewardStrip />
      {!!fq.data?.partners.length && <><div className="section-title"><h2>{text('customer.featuredTitle', 'متاجر مميزة')}</h2></div><div className="grid list">{fq.data.partners.map((r) => <RestCard key={r.id} r={r} />)}</div></>}
      {!!fq.data?.products.length && <><div className="section-title"><h2>{text('customer.featuredProductsTitle', 'اخترنا لك')}</h2></div><div className="chips" style={{ gap: 12 }}>{fq.data.products.map((p) => <Link key={p.id} to={`/r/${p.partnerId}?p=${p.id}`} className="card flat pick"><ProductImage p={p} /><b className="ellipsis">{p.name}</b><span className="muted small ellipsis">{p.partnerName}</span><span className="price">{money(basePrice(p))}</span></Link>)}</div></>}
      {!!oq.data?.offers.length && <><div className="section-title"><h2>{text('customer.offersTitle', 'العروض والخصومات')}</h2>{more('/offers')}</div><div className="chips" style={{ gap: 12 }}>{oq.data.offers.slice(0, 6).map((o) => <div key={o.id} style={{ width: 280, flex: 'none' }}><OfferCard o={o} /></div>)}</div></>}
      <AdCarousel place="middle" />
      {groups.map(({ s, list }) => <section key={s.id}><div className="section-title"><h2>{s.name}</h2>{more(listOf(s))}</div><div className="grid list">{list.map((r) => <RestCard key={r.id} r={r} />)}</div></section>)}
      <AdPopup /><QueryState q={pq} />{pq.data && !groups.length && <Empty icon={<Store size={36} />} text="لا توجد متاجر متاحة حالياً" />}
    </>
  );
}
