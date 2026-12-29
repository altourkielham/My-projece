import { useEffect, useState } from 'react';
import { useConfig } from '@shared/client';
import { brandStyle } from '@shared/theme';

/** Lightning strike and a tick, right after an order is placed. Tap to skip. */
export function OrderBolt({ title, text }: { title: string; text: string }) {
  const color = useConfig().settings.brandColor; const [on, setOn] = useState(true); useEffect(() => { const t = setTimeout(() => setOn(false), 2300); return () => clearTimeout(t); }, []);
  if (!on) return null;
  return <div className="welcome order-bolt" style={brandStyle(color)} onClick={() => setOn(false)} role="status"><svg className="sp-bolt" viewBox="0 0 120 200" aria-hidden="true"><path d="M70 0 L18 112 H58 L38 200 L104 74 H64 Z" fill="#fff" /></svg><div className="sp-flash" /><div style={{ position: 'relative', zIndex: 5 }}><div className="ck"><svg width="60" height="60" viewBox="0 0 60 60"><path d="M14 31 L26 43 L47 18" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" /></svg></div><h2>{title}</h2><p>{text}</p></div></div>;
}
