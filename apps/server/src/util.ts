import { createHash, randomBytes, randomUUID } from 'node:crypto';

export const now = () => Date.now();
export const uid = (p = '') => (p ? p + '_' : '') + randomBytes(9).toString('base64url');
export const uuid = () => randomUUID();
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const json = <T>(v: unknown, fallback: T): T => { if (typeof v !== 'string') return fallback; try { return JSON.parse(v) as T; } catch { return fallback; } };

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string, public extra?: Record<string, unknown>) { super(message || code); }
}
export const bad = (code: string, msg?: string, extra?: Record<string, unknown>) => new HttpError(400, code, msg, extra);
export const forbidden = (code = 'FORBIDDEN', msg?: string) => new HttpError(403, code, msg);
export const notFound = (what = 'NOT_FOUND') => new HttpError(404, what);
export const conflict = (code: string, msg?: string, extra?: Record<string, unknown>) => new HttpError(409, code, msg, extra);

/** Normalises Syrian numbers to E.164 (+9639XXXXXXXX). Accepts 09…, 9…, +963…, 00963… */
/** ٠-٩ and ۰-۹ (Arabic keyboards) to 0-9. */
export const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
/** A typed code: any digits, spaces ignored. */
export const cleanCode = (s: unknown) => latinDigits(String(s ?? '')).replace(/[\s\u200e\u200f-]/g, '');
export function normalizePhone(input: string): string | null {
  let s = latinDigits(String(input || '')).replace(/[\s\-()\u200e\u200f]/g, '');
  if (s.startsWith('+963')) s = s.slice(4); else if (s.startsWith('00963')) s = s.slice(5); else if (s.startsWith('963')) s = s.slice(3); else if (s.startsWith('0')) s = s.slice(1);
  return /^9\d{8}$/.test(s) ? `+963${s}` : null;
}
/** What people paste or type without seeing it: direction marks and other invisible characters, spaces at the ends, Arabic digits. */
export const cleanTyped = (s: string) => latinDigits(s.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u061c]/g, '')).trim();
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);

/** Keys that must never reach the audit log or API responses. */
const SECRET_KEYS = /pass|token|otp|secret|code|hash|totp|key|authorization|cookie/i;
export function redact(v: unknown, depth = 0): unknown {
  if (v == null || depth > 6) return v;
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, SECRET_KEYS.test(k) ? '[محجوب]' : redact(x, depth + 1)]));
  if (typeof v === 'string' && v.startsWith('data:') && v.length > 200) return '[صورة]';
  return v;
}

/** Local wall-clock parts in the platform time zone. */
const fmts = new Map<string, Intl.DateTimeFormat>(); const partsMemo = new Map<string, { date: string; minutes: number; dow: number }>();
/** Local date/minute/weekday. Building an Intl formatter is expensive, so it is kept, and results are remembered per minute. */
export function localParts(ts: number, tz: string) {
  const key = `${tz}|${Math.floor(ts / 60_000)}`; const hit = partsMemo.get(key); if (hit) return hit;
  let f = fmts.get(tz); if (!f) fmts.set(tz, f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }));
  const p = Object.fromEntries(f.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  const r = { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute), dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
  if (partsMemo.size > 500) partsMemo.clear(); partsMemo.set(key, r); return r;
}

/** Arabic counting: one, two, 3-10, then the singular again. */
const counted = (one: string, two: string, few: string, many: string) => (n: number) => { const r = Math.abs(n) % 100; return n === 1 ? one : n === 2 ? two : `${n.toLocaleString('en-US')} ${r >= 3 && r <= 10 ? few : many}`; };
export const points = counted('نقطة واحدة', 'نقطتين', 'نقاط', 'نقطة');
export const trips = counted('توصيلة واحدة', 'توصيلتان', 'توصيلات', 'توصيلة');
