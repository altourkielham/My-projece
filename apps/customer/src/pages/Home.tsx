import { Search, Store } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useConfig, useQuery, useText } from '@shared/client';
import { ProductImage } from '@shared/components/ProductModal';
import { Empty, QueryState, useMoney } from '@shared/components/ui';
import type { Offer, Partner, Product } from '@shared/types';
import { basePrice } from '@shared/utils';
import { AdCarousel } from '../components/AdCarousel';
import { RestCard } from '../components/RestCard';
import { Services } from '../components/Services';
import { OfferCard } from './Lists';

export default function Home() {
  const { settings, config, preview } = useConfig(); const text = useText(); const nav = useNavigate(); const money = useMoney(); const [q, setQ] = useState('');
  const pq = useQuery<{ partners: Partner[] }>('/api/partners?limit=100', { on: ['public.'] }); const oq = useQuery<{ offers: Offer[] }>('/api/offers', { on: ['public.catalog'] });
  const pv = preview ? `?preview=${new URLSearchParams(location.search).get('preview')}` : ''; const fq = useQuery<{ partners: Partner[]; products: Product[] }>(config.featuredPartnerIds.length || config.featuredProductIds.length ? `/api/featured${pv}` : null, { on: ['public.'] });
  const partners = pq.data?.partners ?? []; const tops = config.sections.filter((s) => !s.parentId && !s.comingSoon); const kinds = [...new Map(tops.map((s) => [s.link.kind || s.kind, s])).entries()];
  const groups = kinds.map(([kind, s]) => ({ s, kind, list: partners.filter((p) => p.kind === kind && !p.parentId).slice(0, 6) })).filter((g) => g.list.length); const more = (to: string) => <Link to={to} className="small more">الكل</Link>;
  return (
    <>
      <form className="search-bar" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`); }}><Search size={20} color="var(--muted)" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={text('customer.searchPlaceholder', 'ابحث عن أي شيء…')} aria-label="بحث" /></form>
      {settings.ordersPaused && <div className="card notice" role="status">⏸️ {settings.pauseMessage}</div>}
      <AdCarousel />
      {config.sections.length > 0 && <><div className="section-title"><h2>{text('customer.homeTitle', 'الأقسام')}</h2></div><Services /></>}
      {!!fq.data?.partners.length && <><div className="section-title"><h2>{text('customer.featuredTitle', 'متاجر مميزة')}</h2></div><div className="grid list">{fq.data.partners.map((r) => <RestCard key={r.id} r={r} />)}</div></>}
      {!!fq.data?.products.length && <><div className="section-title"><h2>{text('customer.featuredProductsTitle', 'اخترنا لك')}</h2></div><div className="chips" style={{ gap: 12 }}>{fq.data.products.map((p) => <Link key={p.id} to={`/r/${p.partnerId}?p=${p.id}`} className="card flat pick"><ProductImage p={p} /><b className="ellipsis">{p.name}</b><span className="muted small ellipsis">{p.partnerName}</span><span className="price">{money(basePrice(p))}</span></Link>)}</div></>}
      {!!oq.data?.offers.length && <><div className="section-title"><h2>{text('customer.offersTitle', 'العروض والخصومات')}</h2>{more('/offers')}</div><div className="chips" style={{ gap: 12 }}>{oq.data.offers.slice(0, 6).map((o) => <div key={o.id} style={{ width: 280, flex: 'none' }}><OfferCard o={o} /></div>)}</div></>}
      {groups.map(({ s, kind, list }) => <section key={kind}><div className="section-title"><h2>{s.name}</h2>{more(`/restaurants?kind=${kind}`)}</div><div className="grid list">{list.map((r) => <RestCard key={r.id} r={r} />)}</div></section>)}
      <QueryState q={pq} />{pq.data && !groups.length && <Empty icon={<Store size={36} />} text="لا توجد متاجر متاحة حالياً" />}
    </>
  );
}
