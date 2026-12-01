import { Clock, Heart } from 'lucide-react';
import { Link } from 'react-router-dom';
import { A, ratingOf, useDB, useSessionUser } from '@shared/store';
import type { Restaurant } from '@shared/types';
import { closedReason, isOpenNow } from '@shared/utils';
import { brandStyle } from '@shared/theme';
import { Logo, Stars, useToast } from '@shared/components/ui';

export function RestCover({ r, className = 'cv' }: { r: Restaurant; className?: string }) {
  return r.cover
    ? <img className={className} src={r.cover} alt="" loading="lazy" />
    : <div className={`${className} ph`} style={{ background: `linear-gradient(135deg, ${r.color2}, ${r.color})` }}><span style={{ fontSize: '2.4rem', fontWeight: 800, color: '#fff', opacity: .25 }}>{r.name}</span></div>;
}

export function RestCard({ r }: { r: Restaurant }) {
  const db = useDB();
  const user = useSessionUser();
  const toast = useToast();
  const open = isOpenNow(r);
  const rt = ratingOf(db, r.id);
  const fav = !!user?.favorites.includes(r.id);
  return (
    <div style={brandStyle(r.color, r.color2)} className={`rest-card compact ${open ? '' : 'closed'}`}>
      <button className={`fav-btn ${fav ? 'on' : ''}`} aria-label="المفضلة" onClick={() => { if (!user || user.role !== 'customer') return toast('سجّل الدخول كعميل لإضافة المفضلة', 'bad'); A.toggleFavorite(r.id); }}><Heart size={16} fill={fav ? 'currentColor' : 'none'} /></button>
      <Link to={`/r/${r.id}`}>
        <div className="thumb">{r.cover ? <img src={r.cover} alt="" loading="lazy" /> : r.logo ? <img src={r.logo} alt={r.name} loading="lazy" /> : <div className="ph" style={{ background: `linear-gradient(135deg, ${r.color2}, ${r.color})` }}><Logo src={r.logo} name={r.name} color={r.color} /></div>}</div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row between" style={{ gap: 6 }}><b className="name">{r.name}</b><Stars value={rt.avg} count={rt.count} /></div>
          <div className="muted small ellipsis">{r.description || '—'}</div>
          <div className="row wrap" style={{ marginTop: 4, gap: 6 }}>
            <span className={`badge ${open ? 'ok' : 'bad'}`}>{open ? 'مفتوح' : closedReason(r) || 'مغلق'}</span>
            <span className="badge"><Clock size={12} />{r.prepMinutes} د</span>
            <span className="badge">{r.deliveryFee ? `توصيل ${r.deliveryFee.toLocaleString('en-US')}` : 'توصيل مجاني'}</span>
          </div>
        </div>
      </Link>
    </div>
  );
}
