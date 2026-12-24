import { config } from '../config.ts';
import { json, localParts } from '../util.ts';

export interface DayHours { open: boolean; from: string; to: string }
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };

/** Is the partner inside its weekly schedule (supports overnight ranges) and not on a holiday? */
export function inSchedule(hours: DayHours[], holidays: string[], ts: number, tz = config.timezone) {
  const { dow, minutes, date } = localParts(ts, tz);
  const prevDate = localParts(ts - 86_400_000, tz).date;
  const ok = (h: DayHours | undefined, today: boolean) => {
    if (!h?.open) return false;
    const a = toMin(h.from); let b = toMin(h.to); if (b === 1439) b = 1440; // 23:59 means until midnight
    if (a <= b) return today && minutes >= a && minutes < b;
    return today ? minutes >= a : minutes < b; // overnight: today's evening / yesterday's tail
  };
  if (ok(hours[dow], true) && !holidays.includes(date)) return true;
  return ok(hours[(dow + 6) % 7], false) && !holidays.includes(prevDate);
}

export function openState(p: { status: string; is_open: number; accepting_orders: number; hours: string; holidays: string }, ts: number): { open: boolean; reason: string } {
  if (p.status !== 'active') return { open: false, reason: 'SUSPENDED' };
  if (!p.is_open) return { open: false, reason: 'CLOSED_MANUAL' };
  if (!p.accepting_orders) return { open: false, reason: 'NOT_ACCEPTING' };
  if (!inSchedule(json<DayHours[]>(p.hours, []), json<string[]>(p.holidays, []), ts)) return { open: false, reason: 'OUTSIDE_HOURS' };
  return { open: true, reason: '' };
}
export const defaultHours = (): DayHours[] => Array.from({ length: 7 }, () => ({ open: true, from: '09:00', to: '23:59' }));
