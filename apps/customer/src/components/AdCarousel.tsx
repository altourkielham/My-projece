import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDB } from '@shared/store';
import type { Ad } from '@shared/types';
import { adActive } from '@shared/utils';

function Media({ ad, play }: { ad: Ad; play: boolean }) {
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => { const el = v.current; if (!el) return; if (play) el.play().catch(() => {}); else el.pause(); }, [play]);
  if (ad.mediaType === 'video' && ad.media) return <video ref={v} src={ad.media} muted loop playsInline preload="metadata" className="ad-media" />;
  if (ad.media) return <img src={ad.media} alt={ad.title} className="ad-media" draggable={false} />;
  return <div className="ad-media ad-plain" />;
}

/** Wide advertising carousel (images or videos) managed by the super admin. Swipe, auto-advance, pause on touch. */
export function AdCarousel() {
  const ads = useDB().ads.filter((a) => adActive(a)).sort((a, b) => a.order - b.order);
  const [i, setI] = useState(0);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);
  const paused = useRef(false);
  const moved = useRef(false);
  const n = ads.length;
  useEffect(() => { if (i >= n) setI(0); }, [n, i]);
  useEffect(() => {
    if (n < 2) return;
    const t = setInterval(() => { if (!paused.current) setI((x) => (x + 1) % n); }, 5000);
    return () => clearInterval(t);
  }, [n]);
  if (!n) return null;

  const down = (e: React.PointerEvent) => { start.current = e.clientX; paused.current = true; moved.current = false; };
  const move = (e: React.PointerEvent) => { if (start.current == null) return; const dx = e.clientX - start.current; if (Math.abs(dx) > 6) moved.current = true; setDrag(dx); };
  const up = () => {
    if (start.current == null) return;
    // RTL: the next slide sits on the left, so dragging the content to the right reveals it
    if (drag > 50) setI((x) => Math.min(n - 1, x + 1)); else if (drag < -50) setI((x) => Math.max(0, x - 1));
    start.current = null; setDrag(0); setTimeout(() => { paused.current = false; }, 2500);
  };
  const wrap = (ad: Ad, children: React.ReactNode) => {
    const common = { className: 'ad-slide', draggable: false, onClick: (e: React.MouseEvent) => { if (moved.current) e.preventDefault(); } };
    if (ad.link.type === 'vendor' && ad.link.vendorId) return <Link to={`/r/${ad.link.vendorId}`} {...common}>{children}</Link>;
    if (ad.link.type === 'url' && ad.link.url) return <a href={ad.link.url} target="_blank" rel="noreferrer" {...common}>{children}</a>;
    return <div {...common}>{children}</div>;
  };
  return (
    <div className="ads" aria-roledescription="carousel">
      <div className="ad-track" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
        style={{ transform: `translateX(calc(${i * 100}% + ${drag}px))`, transition: drag ? 'none' : undefined }}>
        {ads.map((ad, k) => (
          <div key={ad.id} className="ad-cell" aria-hidden={k !== i}>
            {wrap(ad, <>
              <Media ad={ad} play={k === i} />
              {ad.showText && (ad.title || ad.subtitle) && <div className="ad-text"><b>{ad.title}</b>{ad.subtitle && <span>{ad.subtitle}</span>}</div>}
            </>)}
          </div>
        ))}
      </div>
      {n > 1 && <div className="ad-dots">{ads.map((a, k) => <button key={a.id} className={k === i ? 'on' : ''} aria-label={`إعلان ${k + 1}`} onClick={() => setI(k)} />)}</div>}
    </div>
  );
}
