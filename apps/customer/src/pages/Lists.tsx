import { Heart, Search, Store, Tag } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { img, useConfig, useQuery, useUser, withPreview } from '@shared/client';
import { ProductImage } from '@shared/components/ProductModal';
import { Empty, QueryState, Tabs, useMoney, useToast } from '@shared/components/ui';
import type { Offer, Partner, Product, VendorKind } from '@shared/types';
import { KINDS, basePrice, bestDeal, copyText, couponText } from '@shared/utils';
import { AdCarousel } from '../components/AdCarousel';
import { useCoupons } from '../components/Coupons';
import { RestCard } from '../components/RestCard';
import { Services } from '../components/Services';

export function OfferCard({ o }: { o: Offer }) {
  const inner = <div className="card" style={{ padding: 0, overflow: 'hidden', height: '100%' }}>{o.image ? <img src={img(o.image)} alt="" style={{ height: 120, width: '100%', objectFit: 'cover' }} /> : <div className="ph" style={{ height: 120 }}><Tag size={34} /></div>}<div style={{ padding: 12 }}><b>{o.title}</b><div className="muted small">{o.description}</div>{o.partnerName && <span className="badge" style={{ marginTop: 6 }}>{o.partnerName}</span>}{o.endsAt && <div className="hint">ينتهي {o.endsAt}</div>}</div></div>;
  return o.partnerId ? <Link to={`/r/${o.partnerId}`}>{inner}</Link> : inner;
}
const Cards = ({ list }: { list: Partner[] }) => <div className="grid list">{list.map((r) => <RestCard key={r.id} r={r} />)}</div>;

const PAGE = 30;
/** One page of stores with its own request, so a longer list never reloads what is already shown. */
function CardsPage({ path, page, onTotal }: { path: string; page: number; onTotal: (n: number) => void }) {
  const q = useQuery<{ partners: Partner[]; total: number }>(withPreview(`${path}&limit=${PAGE}&offset=${page * PAGE}`), { on: ['public.'] }); useEffect(() => { if (q.data) onTotal(q.data.total); }, [q.data]); // eslint-disable-line
  return <><QueryState q={q} />{q.data?.partners.map((r) => <RestCard key={r.id} r={r} />)}</>;
}
function Results({ path }: { path: string }) {
  const [n, setN] = useState(1); const [total, setTotal] = useState<number | null>(null); const left = (total ?? 0) - n * PAGE;
  return <><div className="grid list">{Array.from({ length: n }, (_, i) => <CardsPage key={i} path={path} page={i} onTotal={setTotal} />)}</div>{total === 0 && <Empty icon={<Store size={36} />} text="لا توجد نتائج" />}{left > 0 && <button className="btn ghost block" style={{ marginTop: 12 }} onClick={() => setN(n + 1)}>عرض المزيد ({left.toLocaleString('en-US')})</button>}</>;
}
/** `of`: kind=… or section=…, or nothing for every store. The list has no upper limit. */
function PartnerList({ of, title }: { of: string; title?: React.ReactNode }) {
  const [f, setF] = useState<'all' | 'open' | 'closed'>('all'); const [text, setText] = useState(''); const [q, setQ] = useState(''); useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const path = `/api/partners?${of}${f === 'all' ? '' : `&open=${f === 'open' ? 1 : 0}`}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  return <>{title}<div className="search-bar"><Search size={18} color="var(--muted)" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="ابحث بالاسم" aria-label="بحث بالاسم" /></div><Tabs value={f} onChange={setF} tabs={[{ id: 'all', label: 'الكل' }, { id: 'open', label: 'مفتوح' }, { id: 'closed', label: 'مغلق' }]} /><Results key={path} path={path} /></>;
}
export function PartnersPage() {
  const [sp, setSp] = useSearchParams(); const all = useConfig().config.sections; const kind = sp.get('kind') || ''; const nav = useNavigate();
  const secs = [...new Map(all.filter((s) => !s.parentId && !s.comingSoon && ['kind', 'none', 'partners'].includes(s.link.type)).map((s) => [s.link.type === 'partners' ? s.id : s.link.kind || s.kind, s])).entries()];
  return <PartnerList of={kind ? `kind=${kind}` : ''} title={<><h2 style={{ marginBottom: 12 }}>{kind ? secs.find(([k]) => k === kind)?.[1].name ?? KINDS[kind as VendorKind]?.many ?? 'تصفّح' : 'تصفّح'}</h2><div className="chips"><button className={`chip ${!kind ? 'on' : ''}`} onClick={() => setSp({}, { replace: true })}>الكل</button>{secs.map(([k, s]) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => (s.link.type === 'partners' ? nav(`/section/${s.id}`) : setSp({ kind: k }, { replace: true }))}>{s.name}</button>)}</div><AdCarousel place="lists" /></>} />;
}
export function SectionPage() { const { id } = useParams(); const s = useConfig().config.sections.find((x) => x.id === id); if (!s) return <Empty text="القسم غير موجود"><Link className="btn" to="/">الرئيسية</Link></Empty>; return <><h2 style={{ marginBottom: 12 }}>{s.name}</h2><Services parentId={s.id} /><div style={{ height: 18 }} /><AdCarousel place="lists" /><PartnerList key={s.id} of={`section=${encodeURIComponent(s.id)}`} /></>; }
export function Favorites() {
  const u = useUser(); const q = useQuery<{ partners: Partner[] }>(u ? '/api/me/favorites' : null, { on: ['public.'] }); if (!u) return <Empty icon={<Heart size={36} />} text="سجّل الدخول لعرض مفضلتك"><Link className="btn" to="/login?next=/favorites">دخول</Link></Empty>;
  return <><h2 style={{ marginBottom: 12 }}>المفضلة</h2><QueryState q={q} />{q.data?.partners && (q.data.partners.length ? <Cards list={q.data.partners} /> : <Empty icon={<Heart size={36} />} text="لم تضف أي متجر للمفضلة بعد" />)}</>;
}
/** Coupons anybody may use, with the code ready to copy. */
function CouponList() {
  const money = useMoney(); const toast = useToast(); const list = useCoupons(); if (!list.length) return null;
  return <><div className="section-title"><h2>كوبونات</h2></div><div className="grid g2">{list.map((c) => <div key={c.code} className="card flat coupon-card" data-open-coupon={c.code}><div className="grow"><b className="price">{couponText(c, money)}</b><div className="small">{c.partnerId ? <Link to={`/r/${c.partnerId}`} className="more">{c.partnerName}</Link> : 'لكل المتاجر'}{c.newOnly && ' • لأول طلب'}</div><div className="hint">{[c.minOrder ? `للطلبات من ${money(c.minOrder)}` : '', c.endsAt ? `حتى ${c.endsAt}` : ''].filter(Boolean).join(' • ')}</div></div><button type="button" className="cp-code" dir="ltr" onClick={async () => { await copyText(c.code); toast('نُسخ الكوبون. الصقه في السلة', 'ok'); }}>{c.code}</button></div>)}</div></>;
}
export function Offers() {
  const money = useMoney(); const q = useQuery<{ offers: Offer[]; products?: Product[] }>('/api/offers', { on: ['public.catalog'] }); const off = q.data?.products ?? []; const has = useCoupons().length > 0;
  return <><h2 style={{ marginBottom: 12 }}>العروض والخصومات</h2><AdCarousel place="lists" /><CouponList /><QueryState q={q} />{q.data && !q.data.offers.length && !off.length && !has && <Empty icon={<Tag size={36} />} text="لا توجد عروض حالياً" />}{!!q.data?.offers.length && <div className="grid g2">{q.data.offers.map((o) => <OfferCard key={o.id} o={o} />)}</div>}
    {!!off.length && <><div className="section-title"><h2>منتجات مخفّضة</h2></div><div className="grid g2">{off.map((p) => { const d = bestDeal(p); return <Link key={p.id} to={`/r/${p.partnerId}?p=${p.id}`} className="prod" data-deal={p.id}><ProductImage p={p} /><div className="grow"><div className="row between" style={{ gap: 6 }}><b>{p.name}</b>{d.percent > 0 && <span className="badge ok">خصم {d.percent}%</span>}</div><div className="muted small">{[p.partnerName, d.size].filter(Boolean).join(' • ')}</div><div><span className="price">{money(d.now)}</span> {d.percent > 0 && <s className="muted small nowrap">{money(d.was)}</s>}</div></div></Link>; })}</div></>}</>;
}
export function SearchPage() {
  const money = useMoney(); const [sp, setSp] = useSearchParams(); const [text, setText] = useState(sp.get('q') || ''); const q = sp.get('q') || '';
  useEffect(() => { const t = setTimeout(() => { if (text.trim() !== q) setSp(text.trim() ? { q: text.trim() } : {}, { replace: true }); }, 350); return () => clearTimeout(t); }, [text]); // eslint-disable-line
  const r = useQuery<{ partners: Partner[]; products: (Product & { from: number })[] }>(q ? `/api/search?q=${encodeURIComponent(q)}` : null);
  return <><div className="search-bar"><Search size={18} color="var(--muted)" /><input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="ابحث عن أي شيء…" aria-label="بحث" /></div>{!q ? <Empty icon={<Search size={36} />} text="اكتب اسم متجر أو منتج" /> : <QueryState q={r} />}
    {q && r.data && !r.data.partners.length && !r.data.products.length && <Empty text="لا توجد نتائج مطابقة" />}{q && !!r.data?.partners.length && <><div className="section-title"><h2>المتاجر</h2></div><Cards list={r.data.partners} /></>}
    {q && !!r.data?.products.length && <><div className="section-title"><h2>المنتجات</h2></div><div className="grid g2">{r.data.products.map((p) => <Link key={p.id} to={`/r/${p.partnerId}?p=${p.id}`} className="prod"><ProductImage p={p} /><div className="grow"><b>{p.name}</b><div className="muted small">{p.partnerName}</div><div className="price">{money(basePrice(p))}</div></div></Link>)}</div></>}</>;
}
