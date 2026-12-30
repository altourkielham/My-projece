import { get, run } from '../db.ts';
import { json, now } from '../util.ts';

/** Every incentive in one place. A value of 0 switches that one off. */
export interface Rewards {
  on: boolean; /** Goods worth this much give one point. */ earnPer: number; /** What one point is worth when it is spent. */ pointValue: number; /** Smallest balance that can be spent. */ minRedeem: number; /** Share of the goods that points may pay. */ maxRedeemPercent: number;
  /** Orders below this give points for the purchase but no gift, stamp or invitation reward. */ minGoods: number;
  welcome: number; /** For whoever invited. */ invite: number; /** For the invited friend, on top of the first-order gift. */ inviteFriend: number; /** Invitations rewarded per person in 30 days. */ inviteMax: number;
  stampOrders: number; stampPoints: number; review: number; /** Points end after this many days without earning or spending; 0 = never. */ expireDays: number;
  /** Completed orders in the last 90 days, and the share of points each level earns (100 = normal). */ tiers: { name: string; orders: number; percent: number }[];
  /** Deliveries in one day that earn a driver the bonus. */ driverGoal: number; driverBonus: number;
}
export const DEFAULT_REWARDS: Rewards = {
  on: true, earnPer: 1000, pointValue: 10, minRedeem: 100, maxRedeemPercent: 50, minGoods: 25_000, welcome: 300, invite: 300, inviteFriend: 200, inviteMax: 10, stampOrders: 5, stampPoints: 300, review: 10, expireDays: 180,
  tiers: [{ name: 'برونزي', orders: 0, percent: 100 }, { name: 'فضي', orders: 5, percent: 125 }, { name: 'ذهبي', orders: 15, percent: 150 }, { name: 'ماسي', orders: 30, percent: 200 }], driverGoal: 0, driverBonus: 0,
};
export interface Settings {
  rewards: Rewards; /** Who the cash of an order delivered by a driver belongs to. */ driverCash: 'store' | 'platform';
  platformName: string; platformLogo: string; tagline: string; brandColor: string;
  currencyCode: string; currencySymbol: string; defaultCommission: number; autoSendOrders: boolean;
  supportPhone: string; supportEmail: string; defaultDeliveryFee: number;
  cancelWindowMinutes: number; editWindowMinutes: number; cancelAfterAccept: boolean;
  ordersPaused: boolean; pauseMessage: string; dispatchMode: 'broadcast' | 'manual';
  maxOrderItems: number; /** Minutes to send a transfer before an unpaid order is cancelled; 0 = never. */ payMinutes: number; /** Hours after delivery in which a customer may report a bad item; 0 = off. */ returnHours: number; /** Empty: the built-in text below. */ privacyText: string;
}
export const DEFAULT_SETTINGS: Settings = {
  rewards: DEFAULT_REWARDS, driverCash: 'store',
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
• نقاط المكافآت، ومن دعاك إن كتبت رمز دعوة. لا يرى أي منكما طلبات الآخر.
• إن دفعت بتحويل: رقم العملية وصورة الإيصال إن أرفقتها. تُحذف الصورة بعد ثلاثة أشهر من انتهاء الطلب، ولا نطلب أبداً كلمة سر محفظتك.
• الأجهزة التي دخلت منها ووقت الدخول، لحماية حسابك.

من يرى بياناتك
• المتجر الذي طلبت منه والسائق الذي يوصل طلبك يريان اسمك ورقمك والعنوان، ليصلك الطلب.
• إدارة المنصة، لمتابعة الطلبات وحل المشاكل.
• لا نبيع بياناتك.

موقع السائق
يُسجَّل موقع السائق أثناء دوامه فقط، ويُمحى عند إنهاء الدوام.

حذف حسابك
من التطبيق: «حسابي» ثم «حذف الحساب». يُحذف اسمك ورقمك وبريدك وعناوينك ورسائلك ونقاطك فوراً. يبقى من الطلبات المكتملة المبلغ والأصناف دون اسمك، لأن حسابات المتاجر تعتمد عليها، ويبقى سجل العمليات لأغراض الأمان، وبصمة مشفّرة لرقمك لا يُقرأ منها الرقم، كي لا تُمنح هدية أول طلب مرتين.`;
let cached: Settings | null = null;
export function getSettings(): Settings {
  if (cached) return cached;
  const r = get<{ value: string }>("SELECT value FROM settings WHERE key = 'platform'");
  const saved = json<Partial<Settings>>(r?.value, {}); cached = { ...DEFAULT_SETTINGS, ...saved, rewards: { ...DEFAULT_REWARDS, ...saved.rewards } };
  return cached;
}
export function saveSettings(patch: Partial<Settings>, by: string | null) {
  const next = { ...getSettings(), ...patch };
  run("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('platform', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by", JSON.stringify(next), now(), by);
  cached = next; return next;
}
export const resetSettingsCache = () => { cached = null; };
