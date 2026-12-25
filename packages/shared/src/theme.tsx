import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { useConfig, useConfigSync } from './client';
import { latin } from './utils';

export function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try { const t = localStorage.getItem('mrp.theme'); if (t === 'dark' || t === 'light') return t; } catch { /* */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('mrp.theme', theme); } catch { /* */ }
  }, [theme]);
  return { theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) };
}

/** Black or white text depending on brand colour luminance. */
export function inkFor(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return '#fff';
  const n = parseInt(m[1], 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 170 ? '#1b110c' : '#ffffff';
}
export const brandStyle = (color: string, dark?: string) => ({ ['--brand' as string]: color, ['--brand-ink' as string]: inkFor(color), ...(dark ? { ['--dark' as string]: dark } : {}) }) as React.CSSProperties;

/** The router writes an app's home as "/partner"; the service worker covers "/partner/" only, so without the slash the home page would lose offline opening and alerts. */
function HomeSlash() { const l = useLocation(); useEffect(() => { const b = import.meta.env.BASE_URL; if (`${window.location.pathname}/` === b) window.history.replaceState(window.history.state, '', b + window.location.search + window.location.hash); }, [l]); return null; }
export function AppRouter({ children }: { children: ReactNode }) { return <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}><HomeSlash />{children}</BrowserRouter>; }

/** Applies RTL, platform brand colour, document title and light/dark theme. */
export function useAppBoot(titleSuffix = '') {
  const { theme, toggle } = useTheme();
  useConfigSync();
  const s = useConfig().settings;
  useEffect(() => { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; }, []);
  useEffect(() => { // an Arabic keyboard types ٥٠٠; number, phone and code fields need 500, and browsers silently refuse the former
    const h = (e: InputEvent) => { const t = e.target as HTMLInputElement; if (!e.data || !/[٠-٩۰-۹٫]/.test(e.data) || t.tagName !== 'INPUT' || !(t.type === 'number' || t.type === 'tel' || /numeric|decimal/.test(t.inputMode)) || !e.cancelable) return; e.preventDefault(); document.execCommand('insertText', false, latin(e.data)); };
    document.addEventListener('beforeinput', h); return () => document.removeEventListener('beforeinput', h);
  }, []);
  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty('--brand', s.brandColor); r.setProperty('--brand-ink', inkFor(s.brandColor));
    document.title = s.platformName + titleSuffix;
  }, [s.brandColor, s.platformName, titleSuffix]);
  return { theme, toggle };
}
