import { get, run } from '../db.ts';
import { json, now } from '../util.ts';

export interface Settings {
  platformName: string; platformLogo: string; tagline: string; brandColor: string;
  currencyCode: string; currencySymbol: string; defaultCommission: number; autoSendOrders: boolean;
  supportPhone: string; supportEmail: string; defaultDeliveryFee: number;
  cancelWindowMinutes: number; editWindowMinutes: number; cancelAfterAccept: boolean;
  ordersPaused: boolean; pauseMessage: string; dispatchMode: 'broadcast' | 'manual';
  maxOrderItems: number; /** Minutes to send a transfer before an unpaid order is cancelled; 0 = never. */ payMinutes: number; /** Hours after delivery in which a customer may report a bad item; 0 = off. */ returnHours: number; /** Empty: the built-in text below. */ privacyText: string;
}
export const DEFAULT_SETTINGS: Settings = {
  platformName: 'براق', platformLogo: 'brand/logo.jpg', tagline: 'اطلب أي شيء… يصلك كالبرق', brandColor: '#F26A1B',
  currencyCode: 'SYP', currencySymbol: 'ل.س', defaultCommission: 10, autoSendOrders: true,
  supportPhone: '', supportEmail: '', defaultDeliveryFee: 0,
  cancelWindowMinutes: 3, editWindowMinutes: 3, cancelAfterAccept: false,
  ordersPaused: false, pauseMessage: 'الطلبات متوقفة مؤقتاً، نعود قريباً.', dispatchMode: 'broadcast', maxOrderItems: 60, payMinutes: 30, returnHours: 24, privacyText: '',
};
/** What the platform really stores and shows, in plain words. The owner can replace it from the settings. */
export const PRIVACY = `ما الذي نحفظه
• حسابك: الاسم ورقم الهاتف والبريد إن أدخلته، وكلمة المرور مشفّرة لا يستطيع أحد قراءتها.
• عناوينك التي تحفظها، وموقعك على الخريطة إن اخترت إضافته.
• طلباتك وتقييماتك ورسائلك للدعم.
• إن دفعت بتحويل: رقم العملية وصورة الإيصال إن أرفقتها. تُحذف الصورة بعد ثلاثة أشهر من انتهاء الطلب، ولا نطلب أبداً كلمة سر محفظتك.
• الأجهزة التي دخلت منها ووقت الدخول، لحماية حسابك.

من يرى بياناتك
• المتجر الذي طلبت منه والسائق الذي يوصل طلبك يريان اسمك ورقمك والعنوان، ليصلك الطلب.
• إدارة المنصة، لمتابعة الطلبات وحل المشاكل.
• لا نبيع بياناتك.

موقع السائق
يُسجَّل موقع السائق أثناء دوامه فقط، ويُمحى عند إنهاء الدوام.

حذف حسابك
من التطبيق: «حسابي» ثم «حذف الحساب». يُحذف اسمك ورقمك وبريدك وعناوينك ورسائلك فوراً. يبقى من الطلبات المكتملة المبلغ والأصناف دون اسمك، لأن حسابات المتاجر تعتمد عليها، ويبقى سجل العمليات لأغراض الأمان.`;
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
