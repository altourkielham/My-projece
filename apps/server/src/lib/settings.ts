import { get, run } from '../db.ts';
import { json, now } from '../util.ts';

export interface Settings {
  platformName: string; platformLogo: string; tagline: string; brandColor: string;
  currencyCode: string; currencySymbol: string; defaultCommission: number; autoSendOrders: boolean;
  supportPhone: string; supportEmail: string; defaultDeliveryFee: number;
  cancelWindowMinutes: number; editWindowMinutes: number; cancelAfterAccept: boolean;
  ordersPaused: boolean; pauseMessage: string; dispatchMode: 'broadcast' | 'manual';
  maxOrderItems: number;
}
export const DEFAULT_SETTINGS: Settings = {
  platformName: 'براق', platformLogo: 'brand/logo.jpg', tagline: 'اطلب أي شيء… يصلك كالبرق', brandColor: '#F26A1B',
  currencyCode: 'SYP', currencySymbol: 'ل.س', defaultCommission: 10, autoSendOrders: true,
  supportPhone: '', supportEmail: '', defaultDeliveryFee: 0,
  cancelWindowMinutes: 3, editWindowMinutes: 3, cancelAfterAccept: false,
  ordersPaused: false, pauseMessage: 'الطلبات متوقفة مؤقتاً، نعود قريباً.', dispatchMode: 'broadcast', maxOrderItems: 60,
};
let cached: Settings | null = null;
export function getSettings(): Settings {
  if (cached) return cached;
  const r = get<{ value: string }>("SELECT value FROM settings WHERE key = 'platform'");
  cached = { ...DEFAULT_SETTINGS, ...json<Partial<Settings>>(r?.value, {}) };
  return cached;
}
export function saveSettings(patch: Partial<Settings>, by: string | null) {
  const next = { ...getSettings(), ...patch };
  run("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('platform', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by", JSON.stringify(next), now(), by);
  cached = next; return next;
}
export const resetSettingsCache = () => { cached = null; };
