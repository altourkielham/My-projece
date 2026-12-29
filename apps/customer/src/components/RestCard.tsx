import { Clock, Heart } from 'lucide-react';
import { Link } from 'react-router-dom';
import { img } from '@shared/client';
import type { Partner } from '@shared/types';
import { closedText, KINDS } from '@shared/utils';
import { useFavorites } from '../data';
import { brandStyle } from '@shared/theme';
import { Logo, Stars } from '@shared/components/ui';

export function RestCover({ r, className = 'cv' }: { r: Partner; className?: string }) {
  return r.cover
    ? <img className={className} src={img(r.cover)} alt="" loading="lazy" />
    : <div className={`${className} ph`} style={{ background: `linear-gradient(135deg, ${r.color2}, ${r.color})` }}><span style={{ fontSize: '2.4rem', fontWeight: 800, color: '#fff', opacity: .25 }}>{r.name}</span></div>;
}

export function RestCard({ r }: { r: Partner }) {
  const { has, toggle } = useFavorites(); const open = r.isOpen; const fav = has(r.id);
  return (
    <div style={brandStyle(r.color, r.color2)} className={`rest-card compact ${open ? '' : 'closed'}`}>
      <button className={`fav-btn ${fav ? 'on' : ''}`} aria-label="المفضلة" onClick={() => toggle(r.id)}><Heart size={16} fill={fav ? 'currentColor' : 'none'} /></button>
      <Link to={`/r/${r.id}`}>
        <div className="thumb">{r.cover ? <img src={img(r.cover)} alt="" loading="lazy" /> : r.logo ? <img src={img(r.logo)} alt={r.name} loading="lazy" /> : <div className="ph" style={{ background: `linear-gradient(135deg, ${r.color2}, ${r.color})` }}><Logo src={r.logo} name={r.name} color={r.color} /></div>}</div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row between" style={{ gap: 6 }}><b className="name">{r.name}</b><Stars value={r.rating} count={r.ratingCount} /></div>
          <div className="muted small ellipsis">{r.description || KINDS[r.kind].one}</div>
          <div className="row wrap" style={{ marginTop: 4, gap: 6 }}>
            <span className={`badge ${open ? 'ok' : 'bad'}`}>{open ? 'مفتوح' : closedText(r)}</span>
            <span className="badge"><Clock size={12} />{r.prepMinutes} د</span>
            <span className="badge">{r.zones.length ? 'توصيل حسب المنطقة' : r.deliveryFee ? `توصيل ${r.deliveryFee.toLocaleString('en-US')}` : 'توصيل مجاني'}</span>
          </div>
        </div>
      </Link>
    </div>
  );
}
