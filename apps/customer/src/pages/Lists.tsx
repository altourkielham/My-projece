import { Heart, Search, Store, Tag } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { img, useConfig, useQuery, useUser } from '@shared/client';
import { ProductImage } from '@shared/components/ProductModal';
import { Empty, QueryState, Tabs, useMoney } from '@shared/components/ui';
import type { Offer, Partner, Product, VendorKind } from '@shared/types';
import { KINDS, basePrice } from '@shared/utils';
import { RestCard } from '../components/RestCard';
import { Services } from '../components/Services';
import { useFavorites } from '../data';

export function OfferCard({ o }: { o: Offer }) {
  const inner = <div className="card" style={{ padding: 0, overflow: 'hidden', height: '100%' }}>{o.image ? <img src={img(o.image)} alt="" style={{ height: 120, width: '100%', objectFit: 'cover' }} /> : <div className="ph" style={{ height: 120 }}><Tag size={34} /></div>}<div style={{ padding: 12 }}><b>{o.title}</b><div className="muted small">{o.description}</div>{o.partnerName && <span className="badge" style={{ marginTop: 6 }}>{o.partnerName}</span>}{o.endsAt && <div className="hint">ينتهي {o.endsAt}</div>}</div></div>;
  return o.partnerId ? <Link to={`/r/${o.partnerId}`}>{inner}</Link> : inner;
}
const Cards = ({ list }: { list: Partner[] }) => <div className="grid list">{list.map((r) => <RestCard key={r.id} r={r} />)}</div>;

function PartnerList({ kind, title }: { kind: string; title?: React.ReactNode }) {
  const [f, setF] = useState<'all' | 'open' | 'closed'>('all'); const [text, setText] = useState(''); const [q, setQ] = useState(''); const [n, setN] = useState(30);
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t); }, [text]); useEffect(() => setN(30), [kind, q]);
  const pq = useQuery<{ partners: Partner[]; total: number }>(`/api/partners?limit=100${kind ? `&kind=${kind}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`, { on: ['public.'] }); const list = (pq.data?.partners ?? []).filter((r) => f === 'all' || (f === 'open') === r.isOpen);
  return <>{title}<div className="search-bar"><Search size={18} color="var(--muted)" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="ابحث بالاسم" aria-label="بحث بالاسم" /></div><Tabs value={f} onChange={setF} tabs={[{ id: 'all', label: 'الكل' }, { id: 'open', label: 'مفتوح' }, { id: 'closed', label: 'مغلق' }]} /><QueryState q={pq} />{pq.data && (list.length ? <Cards list={list.slice(0, n)} /> : <Empty icon={<Store size={36} />} text="لا توجد نتائج" />)}{list.length > n && <button className="btn ghost block" style={{ marginTop: 12 }} onClick={() => setN(n + 30)}>عرض المزيد</button>}</>;
}
export function PartnersPage() {
  const [sp, setSp] = useSearchParams(); const kind = sp.get('kind') || ''; const secs = [...new Map(useConfig().config.sections.filter((s) => !s.parentId && !s.comingSoon).map((s) => [s.link.kind || s.kind, s.name])).entries()];
  return <PartnerList kind={kind} title={<><h2 style={{ marginBottom: 12 }}>{kind ? secs.find(([k]) => k === kind)?.[1] ?? KINDS[kind as VendorKind]?.many ?? 'تصفّح' : 'تصفّح'}</h2><div className="chips"><button className={`chip ${!kind ? 'on' : ''}`} onClick={() => setSp({}, { replace: true })}>الكل</button>{secs.map(([k, n]) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setSp({ kind: k }, { replace: true })}>{n}</button>)}</div></>} />;
}
export function SectionPage() { const { id } = useParams(); const s = useConfig().config.sections.find((x) => x.id === id); if (!s) return <Empty text="القسم غير موجود"><Link className="btn" to="/">الرئيسية</Link></Empty>; return <><h2 style={{ marginBottom: 12 }}>{s.name}</h2><Services parentId={s.id} /><div style={{ height: 18 }} /><PartnerList kind={s.link.kind || s.kind} /></>; }
export function Favorites() {
  const u = useUser(); const { ids } = useFavorites(); const pq = useQuery<{ partners: Partner[] }>(u ? '/api/partners?limit=100' : null, { on: ['public.'] }); if (!u) return <Empty icon={<Heart size={36} />} text="سجّل الدخول لعرض مفضلتك"><Link className="btn" to="/login?next=/favorites">دخول</Link></Empty>;
  const list = (pq.data?.partners ?? []).filter((r) => ids.includes(r.id)); return <><h2 style={{ marginBottom: 12 }}>المفضلة</h2><QueryState q={pq} />{pq.data && (list.length ? <Cards list={list} /> : <Empty icon={<Heart size={36} />} text="لم تضف أي متجر للمفضلة بعد" />)}</>;
}
export function Offers() { const q = useQuery<{ offers: Offer[] }>('/api/offers', { on: ['public.catalog'] }); return <><h2 style={{ marginBottom: 12 }}>العروض والخصومات</h2><QueryState q={q} />{q.data && (q.data.offers.length ? <div className="grid g2">{q.data.offers.map((o) => <OfferCard key={o.id} o={o} />)}</div> : <Empty icon={<Tag size={36} />} text="لا توجد عروض حالياً" />)}</>; }
export function SearchPage() {
  const money = useMoney(); const [sp, setSp] = useSearchParams(); const [text, setText] = useState(sp.get('q') || ''); const q = sp.get('q') || '';
  useEffect(() => { const t = setTimeout(() => { if (text.trim() !== q) setSp(text.trim() ? { q: text.trim() } : {}, { replace: true }); }, 350); return () => clearTimeout(t); }, [text]); // eslint-disable-line
  const r = useQuery<{ partners: Partner[]; products: (Product & { from: number })[] }>(q ? `/api/search?q=${encodeURIComponent(q)}` : null);
  return <><div className="search-bar"><Search size={18} color="var(--muted)" /><input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="ابحث عن أي شيء…" aria-label="بحث" /></div>{!q ? <Empty icon={<Search size={36} />} text="اكتب اسم متجر أو منتج" /> : <QueryState q={r} />}
    {q && r.data && !r.data.partners.length && !r.data.products.length && <Empty text="لا توجد نتائج مطابقة" />}{q && !!r.data?.partners.length && <><div className="section-title"><h2>المتاجر</h2></div><Cards list={r.data.partners} /></>}
    {q && !!r.data?.products.length && <><div className="section-title"><h2>المنتجات</h2></div><div className="grid g2">{r.data.products.map((p) => <Link key={p.id} to={`/r/${p.partnerId}?p=${p.id}`} className="prod"><ProductImage p={p} /><div className="grow"><b>{p.name}</b><div className="muted small">{p.partnerName}</div><div className="price">{money(basePrice(p))}</div></div></Link>)}</div></>}</>;
}
