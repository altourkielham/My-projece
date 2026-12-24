import { useEffect, useState } from 'react';
import { img, useConfig } from '../client';
import { brandStyle } from '../theme';
import { Logo } from './ui';
import { Scooter } from './Deco';

const FLAG = 'mrp.splash';
const seen = () => { try { return new URLSearchParams(location.search).has('preview') || sessionStorage.getItem(FLAG) === '1'; } catch { return false; } };

/** Branded launch animation: ripples, logo pop, words rise, scooter drives across, then the screen lifts away. Tap to skip. */
export function Splash({ tagline }: { tagline: string }) {
  const { settings: s, config } = useConfig();
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>(() => (seen() ? 'gone' : 'in'));
  useEffect(() => {
    if (phase === 'in') { const t = setTimeout(() => setPhase('out'), 3400); return () => clearTimeout(t); }
    if (phase === 'out') { try { sessionStorage.setItem(FLAG, '1'); } catch { /* */ } const t = setTimeout(() => setPhase('gone'), 750); return () => clearTimeout(t); }
  }, [phase]);
  if (phase === 'gone') return null;
  const words = s.platformName.split(' ');
  const pics = config.sections.filter((t) => !t.parentId && t.image).slice(0, 8).map((t) => img(t.image)); // orbit shows the section photos
  return (
    <div className={`splash ${phase === 'out' ? 'out' : ''}`} style={brandStyle(s.brandColor)} onClick={() => setPhase('out')} role="presentation">
      <div className="sp-bubbles">{Array.from({ length: 9 }).map((_, i) => <i key={i} style={{ ['--x' as string]: `${8 + i * 11}%`, ['--d' as string]: `${i * 0.35}s`, ['--s' as string]: `${10 + (i % 4) * 8}px` } as React.CSSProperties} />)}</div>
      <svg className="sp-bolt" viewBox="0 0 120 200" aria-hidden="true"><path d="M70 0 L18 112 H58 L38 200 L104 74 H64 Z" fill="#fff" /></svg>
      <div className="sp-flash" />
      <div className="sp-center">
        <div className="sp-logo">
          <div className="sp-orbit" aria-hidden="true">{pics.map((src, k) => <span key={k} style={{ ['--a' as string]: `${(k * 360) / pics.length}deg` } as React.CSSProperties}><img src={src} alt="" draggable={false} /></span>)}</div>
          <div className="sp-rings"><i /><i /><i /></div>
          <Logo src={s.platformLogo} name={s.platformName} size="lg" />
        </div>
      </div>
      <div className="sp-brand">
        <h1 className="sp-name">{words.map((w, k) => <span key={k} style={{ animationDelay: `${0.7 + k * 0.15}s` }}>{w}</span>)}</h1>
        <p className="sp-tag">{s.tagline || tagline}</p>
      </div>
      <div className="sp-road"><div className="sp-scooter"><Scooter accent="#2B1A12" /></div></div>
    </div>
  );
}
