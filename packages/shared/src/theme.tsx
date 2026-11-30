import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import { useDB } from './store';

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

/** MemoryRouter for sandboxed previews (VITE_ROUTER=memory), BrowserRouter otherwise. */
export function AppRouter({ children }: { children: ReactNode }) {
  return import.meta.env.VITE_ROUTER === 'memory' ? <MemoryRouter>{children}</MemoryRouter> : <BrowserRouter>{children}</BrowserRouter>;
}

/** Applies RTL, platform brand colour, document title and light/dark theme. */
export function useAppBoot(titleSuffix = '') {
  const { theme, toggle } = useTheme();
  const s = useDB().settings;
  useEffect(() => { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; }, []);
  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty('--brand', s.brandColor); r.setProperty('--brand-ink', inkFor(s.brandColor));
    document.title = s.platformName + titleSuffix;
  }, [s.brandColor, s.platformName, titleSuffix]);
  return { theme, toggle };
}
