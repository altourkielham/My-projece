import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { Modal } from './ui';
import type { Product } from '../types';
import { img } from '../client';

export type Pic = { src: string; label: string };
export const picsOf = (p: Product): Pic[] => [...(p.image ? [{ src: img(p.image), label: '' }] : []), ...(p.gallery || []).filter((g) => g.src).map((g) => ({ src: img(g.src), label: g.label }))];

/** Swipeable photo gallery (RTL-aware) with dots, caption label and full-screen view. */
export function Gallery({ pics, height = 230 }: { pics: Pic[]; height?: number }) {
  const [i, setI] = useState(0); const [drag, setDrag] = useState(0); const [full, setFull] = useState(false);
  const start = useRef<number | null>(null); const moved = useRef(false);
  const n = pics.length;
  if (!n) return <div className="ph" style={{ height, borderRadius: 18 }}><span style={{ fontSize: '2rem' }}>🍽️</span></div>;
  const go = (k: number) => setI(Math.max(0, Math.min(n - 1, k)));
  const up = () => { if (start.current == null) return; if (drag > 40) go(i + 1); else if (drag < -40) go(i - 1); start.current = null; setDrag(0); }; // RTL: next is on the left
  return (
    <div>
      <div style={{ position: 'relative', borderRadius: 18, overflow: 'hidden', background: '#fff', height, touchAction: 'pan-y', userSelect: 'none' }}
        onPointerDown={(e) => { start.current = e.clientX; moved.current = false; }} onPointerMove={(e) => { if (start.current == null) return; const dx = e.clientX - start.current; if (Math.abs(dx) > 6) moved.current = true; setDrag(dx); }}
        onPointerUp={up} onPointerCancel={up} onPointerLeave={up} onClick={() => { if (!moved.current) setFull(true); }}>
        <div style={{ display: 'flex', direction: 'rtl', height: '100%', transform: `translateX(calc(${i * 100}% + ${drag}px))`, transition: drag ? 'none' : 'transform .4s cubic-bezier(.2,.8,.2,1)' }}>
          {pics.map((p, k) => <div key={k} style={{ flex: '0 0 100%', height: '100%' }}><img src={p.src} alt={p.label} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }} /></div>)}
        </div>
        {pics[i].label && <span className="badge" style={{ position: 'absolute', top: 10, insetInlineStart: 10, background: 'rgba(0,0,0,.6)', color: '#fff' }}>{pics[i].label}</span>}
        {n > 1 && <span className="badge" style={{ position: 'absolute', top: 10, insetInlineEnd: 10, background: 'rgba(0,0,0,.6)', color: '#fff' }}>{i + 1}/{n}</span>}
        {n > 1 && <div className="ad-dots">{pics.map((_, k) => <button key={k} className={k === i ? 'on' : ''} style={{ background: k === i ? 'var(--brand)' : 'rgba(0,0,0,.25)' }} aria-label={`صورة ${k + 1}`} onClick={(e) => { e.stopPropagation(); go(k); }} />)}</div>}
      </div>
      {full && <Modal title={pics[i].label || 'الصورة'} onClose={() => setFull(false)} wide>
        <div style={{ background: '#fff', borderRadius: 14, position: 'relative' }}>
          <img src={pics[i].src} alt="" style={{ width: '100%', maxHeight: '70vh', objectFit: 'contain' }} />
          {n > 1 && <><button className="icon-btn" style={{ position: 'absolute', top: '45%', insetInlineStart: 6 }} onClick={() => go(i + 1)} aria-label="التالية"><ChevronLeft /></button><button className="icon-btn" style={{ position: 'absolute', top: '45%', insetInlineEnd: 6 }} onClick={() => go(i - 1)} aria-label="السابقة"><ChevronRight /></button></>}
        </div>
      </Modal>}
    </div>
  );
}
