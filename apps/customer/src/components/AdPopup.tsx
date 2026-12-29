import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useConfig } from '@shared/client';
import { AdBody, useAds } from './AdCarousel';

const KEY = 'mrp.ad-popup'; const seen = (): string[] => { try { return JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { return []; } };
/** One advert over the home screen, once each time the app is opened. Never over the cart or an order. */
export function AdPopup() {
  const ads = useAds('popup'); const preview = useConfig().preview; const [gone, setGone] = useState<string[]>(() => (preview ? [] : seen())); const [ready, setReady] = useState(false); const ad = ads.find((a) => !gone.includes(a.id));
  useEffect(() => { let t = 0; const wait = () => { t = window.setTimeout(() => (document.querySelector('.splash, .welcome') ? wait() : setReady(true)), 900); }; wait(); return () => clearTimeout(t); }, []);
  if (!ad || !ready) return null; const close = () => { const all = ads.map((a) => a.id); setGone(all); try { sessionStorage.setItem(KEY, JSON.stringify(all)); } catch { /* */ } };
  return <div className="ad-pop" role="dialog" aria-label={ad.title || 'إعلان'} onClick={close}><div className="ad-pop-in" onClick={(e) => { if ((e.target as Element).closest('a')) close(); else e.stopPropagation(); }}><AdBody ad={ad} play /><button className="icon-btn ad-pop-x" aria-label="إغلاق الإعلان" onClick={close}><X size={20} /></button></div></div>;
}
