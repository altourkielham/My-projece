import { useEffect, useState } from 'react';
import { brandStyle } from '@shared/theme';
import { useConfig } from '@shared/client';

const COLORS = ['#fff', '#FFD25E', '#2B1A12', '#FF8A5B', '#9BE3A0'];

/** One-time greeting shown right after signing in (flag set by the login screen). */
export function Welcome() {
  const color = useConfig().settings.brandColor;
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    try { const n = sessionStorage.getItem('mrp.welcome'); if (n) { sessionStorage.removeItem('mrp.welcome'); setName(n); setTimeout(() => setName(null), 2500); } } catch { /* */ }
  }, []);
  if (!name) return null;
  return (
    <div className="welcome" style={brandStyle(color)}>
      <div className="confetti">{Array.from({ length: 28 }).map((_, i) => { const a = (i / 28) * Math.PI * 2; const d = 140 + (i % 5) * 45; return <i key={i} style={{ ['--tx' as string]: `${Math.cos(a) * d}px`, ['--ty' as string]: `${Math.sin(a) * d}px`, ['--rot' as string]: `${i * 47}deg`, ['--c' as string]: COLORS[i % COLORS.length] } as React.CSSProperties} />; })}</div>
      <div style={{ position: 'relative' }}>
        <div className="ck"><svg width="60" height="60" viewBox="0 0 60 60"><path d="M14 31 L26 43 L47 18" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
        <h2>أهلاً بك يا {name}</h2><p>جاهزون لطلبك القادم</p>
      </div>
    </div>
  );
}
