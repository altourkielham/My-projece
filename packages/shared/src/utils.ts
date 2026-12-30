import type { Order, Partner, Product, SizeOpt, VendorKind } from './types';

export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function fmtMoney(n: number, symbol: string) {
  const v = Math.round(n);
  return `${v.toLocaleString('en-US')} ${symbol}`;
}
export function fmtDate(ts: number) {
  return new Date(ts).toLocaleString('ar-SY-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
}
export function fmtTime(ts: number) {
  return new Date(ts).toLocaleTimeString('ar-SY-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
}
export function timeAgo(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'الآن';
  if (s < 3600) return `منذ ${Math.floor(s / 60)} دقيقة`;
  if (s < 86400) return `منذ ${Math.floor(s / 3600)} ساعة`;
  return `منذ ${Math.floor(s / 86400)} يوم`;
}
export const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const CLOSED: Record<string, string> = { SUSPENDED: 'غير متاح حالياً', CLOSED_MANUAL: 'مغلق مؤقتاً', NOT_ACCEPTING: 'لا يستقبل طلبات الآن', OUTSIDE_HOURS: 'خارج ساعات العمل' };
export const closedText = (p: { closedReason: string }) => CLOSED[p.closedReason] || 'مغلق';

/** Discount ratio of a product (applied proportionally to sizes). */
export function discountRatio(p: Product) {
  return p.discountPrice != null && p.price > 0 && p.discountPrice < p.price ? p.discountPrice / p.price : 1;
}
export function sizePrice(p: Product, s: SizeOpt) { return s.salePrice != null && s.salePrice < s.price ? s.salePrice : Math.round(s.price * discountRatio(p)); }
export function basePrice(p: Product) {
  if (p.sizes.length) return Math.min(...p.sizes.map((s) => sizePrice(p, s)));
  return p.discountPrice != null && p.discountPrice < p.price ? p.discountPrice : p.price;
}
/** The biggest reduction on a product, whichever size carries it. */
export function bestDeal(p: Product) {
  const rows = p.sizes.length ? p.sizes.map((s) => ({ size: s.name, was: s.price, now: sizePrice(p, s) })) : [{ size: '', was: p.price, now: basePrice(p) }];
  const top = rows.reduce((a, b) => (1 - b.now / (b.was || 1) > 1 - a.now / (a.was || 1) ? b : a)); return { ...top, percent: top.was > top.now ? Math.round((1 - top.now / top.was) * 100) : 0 };
}
export function oldBasePrice(p: Product) {
  if (p.sizes.length) { const cheapest = p.sizes.reduce((a, b) => (sizePrice(p, b) < sizePrice(p, a) ? b : a)); return sizePrice(p, cheapest) < cheapest.price ? cheapest.price : null; }
  return p.discountPrice != null && p.discountPrice < p.price ? p.price : null;
}

export const rawDataUrl = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(f); });
/** Resize + compress an uploaded image to a data URL (keeps high resolution but bounded). */
export function fileToDataUrl(file: File, maxSide = 1000, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(fr.error);
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('bad image'));
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', quality));
      };
      img.src = fr.result as string;
    };
    fr.readAsDataURL(file);
  });
}

let audioCtx: AudioContext | null = null;
/** Audible new-order alert (Web Audio, no asset needed). */
export function playAlert(times = 3) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || (window as any).webkitAudioContext)();
    const ctx = audioCtx;
    if (ctx.state === 'suspended') ctx.resume();
    for (let i = 0; i < times * 2; i++) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = i % 2 ? 880 : 1175;
      const t = ctx.currentTime + i * 0.22;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.21);
    }
  } catch { /* ignore */ }
}

export const STATUS_LABEL: Record<string, string> = {
  pending_admin: 'بانتظار موافقة المدير', new: 'طلب جديد', accepted: 'مقبول', preparing: 'قيد التجهيز',
  ready: 'جاهز', out_for_delivery: 'في الطريق', completed: 'مكتمل', rejected: 'مرفوض', cancelled: 'ملغي', edited: 'تعديل', payment: 'الدفع',
};
export const STATUS_TONE: Record<string, string> = {
  pending_admin: 'warn', new: 'info', accepted: 'info', preparing: 'warn', ready: 'ok', out_for_delivery: 'info', completed: 'ok', rejected: 'bad', cancelled: 'bad',
};

export const PAY_LABEL: Record<string, string> = { unpaid: 'غير مدفوع', review: 'بانتظار تأكيد التحويل', paid: 'مدفوع', refund: 'سيُعاد المبلغ', refunded: 'أُعيد المبلغ' };
/** An order waiting for a transfer is not "waiting for the manager's approval": say what it is waiting for. */
export function orderState(o: Pick<Order, 'status' | 'paymentKind' | 'paymentStatus'>): [string, string] {
  if (o.status === 'pending_admin' && o.paymentKind && o.paymentKind !== 'cash') return o.paymentStatus === 'review' ? ['نتأكد من التحويل', 'info'] : ['بانتظار الدفع', 'warn'];
  return [STATUS_LABEL[o.status] || o.status, STATUS_TONE[o.status] || ''];
}
/** Works on plain http too (trial over Wi-Fi), where the clipboard interface does not exist. */
export async function copyText(v: string) {
  try { await navigator.clipboard.writeText(v); return true; } catch { /* older way below */ }
  const t = document.createElement('textarea'); t.value = v; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* */ } t.remove(); return ok;
}

/** Browsers block audio until a user gesture; call once on first interaction. */
export function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || (window as any).webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* ignore */ }
}

/** Animates a dot from `from` to the cart icon (marked data-cart-target) and bumps it. */
export function flyToCart(from: Element | null) {
  const target = document.querySelector('[data-cart-target]');
  if (!from || !target || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const a = from.getBoundingClientRect(); const b = target.getBoundingClientRect();
  const dot = document.createElement('div'); dot.className = 'fly'; document.body.appendChild(dot);
  const x0 = a.left + a.width / 2 - 13, y0 = a.top + a.height / 2 - 13, x1 = b.left + b.width / 2 - 13, y1 = b.top + b.height / 2 - 13;
  const anim = dot.animate([
    { transform: `translate(${x0}px, ${y0}px) scale(1)`, opacity: 1 },
    { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 90}px) scale(.9)`, opacity: 1, offset: .5 },
    { transform: `translate(${x1}px, ${y1}px) scale(.3)`, opacity: .8 },
  ], { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)' });
  dot.style.left = '0'; dot.style.top = '0';
  anim.onfinish = () => { dot.remove(); target.classList.remove('bump'); void (target as HTMLElement).offsetWidth; target.classList.add('bump'); };
}

/** Business types served by the platform. Same engine for all: vendor page, catalogue, cart, orders, finance. */
export const KINDS: Record<VendorKind, { one: string; many: string; categories: string[] }> = {
  restaurant: { one: 'مطعم', many: 'مطاعم', categories: ['البيتزا', 'الوجبات', 'المشروبات'] },
  store: { one: 'متجر', many: 'متاجر', categories: ['الأكثر مبيعاً', 'جديد', 'عروض'] },
  grocery: { one: 'بقالة', many: 'بقاليات', categories: ['خضار وفواكه', 'ألبان وأجبان', 'معلبات', 'مشروبات', 'منظفات'] },
  pharmacy: { one: 'صيدلية', many: 'صيدليات', categories: ['أدوية', 'مستلزمات طبية', 'عناية شخصية', 'فيتامينات', 'الأم والطفل'] },
  clothes: { one: 'متجر ملابس', many: 'ملابس', categories: ['رجالي', 'نسائي', 'أطفال', 'أحذية', 'إكسسوارات'] },
  beauty: { one: 'متجر جمال', many: 'جمال وصحة', categories: ['مكياج', 'العناية بالبشرة', 'كريمات ودهون', 'العناية بالشعر', 'عطور', 'صحة المرأة'] },
};
export const kindOf = (r?: Pick<Partner, 'kind'> | null): VendorKind => r?.kind || 'restaurant';


/** Wording that adapts to the business type, so the same partner app suits a restaurant, pharmacy or clothes store. */
export const KIND_TEXT: Record<VendorKind, { ingredients: string; ingredientsHint: string; size: string; sizes: string; sizeHint: string; optionsHint: string }> = {
  restaurant: { ingredients: 'المكونات', ingredientsHint: 'جبنة، فطر، زيتون…', size: 'الحجم', sizes: 'الأحجام وأسعارها', sizeHint: 'مثال: وسط، وسط محشي أطراف، كبير، عائلي', optionsHint: 'مثال: «إضافات» (جبنة +3000، زيتون مجاني)' },
  store: { ingredients: 'المواصفات', ingredientsHint: 'الماركة، الخامة، الضمان…', size: 'الخيار', sizes: 'الخيارات وأسعارها', sizeHint: 'مثال: اللون أو السعة أو الموديل', optionsHint: 'مثال: «ضمان إضافي» (+5000)' },
  grocery: { ingredients: 'التفاصيل', ingredientsHint: 'المنشأ، الوزن، تاريخ الصلاحية…', size: 'العبوة', sizes: 'العبوات وأسعارها', sizeHint: 'مثال: 1 كغ، 5 كغ', optionsHint: 'مثال: «التقطيع»: عادي، ناعم' },
  pharmacy: { ingredients: 'المادة الفعالة / طريقة الاستعمال', ingredientsHint: 'مثال: باراسيتامول 500 مغ، حبة كل 8 ساعات', size: 'العبوة', sizes: 'العبوات وأسعارها', sizeHint: 'مثال: علبة 10 حبات، علبة 30 حبة', optionsHint: 'مثال: «أضف شريط حرارة» (+3000)' },
  beauty: { ingredients: 'المكونات والاستخدام', ingredientsHint: 'المكونات الرئيسية وطريقة الاستخدام', size: 'الحجم', sizes: 'الأحجام وأسعارها', sizeHint: 'مثال: 50 مل، 100 مل', optionsHint: 'مثال: «اللون / الدرجة»: بيج، وردي (مجاني)' },
  clothes: { ingredients: 'الخامة والتفاصيل', ingredientsHint: 'قطن 100%، غسيل على 30°…', size: 'المقاس', sizes: 'المقاسات وأسعارها', sizeHint: 'مثال: S، M، L، XL', optionsHint: 'مثال: «اللون»: أسود، أبيض، كحلي (مجاني)' },
};

type Picked = { snapshot: Product; sizeId: string | null; qty: number };
/** Pieces of the same size in the same category count together towards a quantity price. */
export const together = (lines: Picked[], l: Picked) => { const of = (x: Picked) => { const s = x.snapshot.sizes.find((z) => z.id === x.sizeId); return s ? `${x.snapshot.categoryId}|${s.name}` : ''; }; const k = of(l); return k ? lines.reduce((n, x) => n + (of(x) === k ? x.qty : 0), 0) : 0; };
/** Unit price of a configured product (mirrors the server, which always has the final word). */
export function lineUnit(p: Product, l: { sizeId: string | null; optionIds: string[] }, pieces = 0) {
  const size = p.sizes.find((s) => s.id === l.sizeId); let unit = size ? sizePrice(p, size) : basePrice(p); const missing = size?.bulkMin && size.bulkPrice && size.bulkPrice < unit ? size.bulkMin - pieces : 0; if (size?.bulkPrice && missing <= 0 && size.bulkMin && pieces >= size.bulkMin) unit = Math.min(unit, size.bulkPrice); const opts: { name: string; price: number }[] = [];
  for (const g of p.optionGroups) for (const o of g.options) if (l.optionIds.includes(o.id)) { unit += o.price; opts.push({ name: o.name, price: o.price }); }
  return { unit, sizeName: size?.name || '', opts, bulk: missing > 0 ? { missing, price: size!.bulkPrice!, min: size!.bulkMin! } : null };
}
export const mapsUrl = (lat: number | null | undefined, lng: number | null | undefined, text = '') => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lat != null && lng != null ? `${lat},${lng}` : text)}`;

/** ٠-٩ and ۰-۹ to 0-9, the Arabic decimal sign and a comma to a point. */
export const latin = (v: string) => v.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٫,،]/g, '.');
/** Present only inside the Android app (android/): what the phone does for the pages. */
export const phoneApp = (window as unknown as { BuraqApp?: { notify(title: string, body: string): void; alertsAllowed(): boolean; background(): boolean; save(name: string, type: string, base64: string): void; /** Since 0.4 */ track?(on: boolean): void; tryAlert?(title: string, body: string): void; google?(challenge: string): void } }).BuraqApp;

type Spot = { coords: { latitude: number; longitude: number } }; type Watch = { ok: (p: Spot) => void; bad?: (e: { code: number }) => void; once?: boolean };
const watches = new Map<number, Watch>(); let lastWatch = 0;
const unwatch = (id: number) => { if (watches.delete(id) && !watches.size) phoneApp!.track!(false); };
const watch = (w: Watch) => { watches.set(++lastWatch, w); phoneApp!.track!(true); return lastWatch; };
(window as unknown as { buraqPlace: (lat: number | null, lng: number | null, code?: number) => void }).buraqPlace = (lat, lng, code = 2) => { for (const [id, w] of [...watches]) { if (w.once) unwatch(id); if (lat == null || lng == null) w.bad?.({ code }); else w.ok({ coords: { latitude: lat, longitude: lng } }); } };
/** Where this device is. In the Android app the phone reads it itself, so it goes on with the screen off and on a trial address without https. */
export const geo = phoneApp?.track ? { watchPosition: (ok: Watch['ok'], bad?: Watch['bad'], _o?: object) => watch({ ok, bad }), clearWatch: unwatch, getCurrentPosition: (ok: Watch['ok'], bad?: Watch['bad'], _o?: object) => { const id = watch({ ok, bad, once: true }); setTimeout(() => { if (watches.has(id)) { unwatch(id); bad?.({ code: 3 }); } }, 30_000); } } : navigator.geolocation;
/** System notification. Android only allows it through the service worker, and a refusal must never break the screen. */
export async function notify(title: string, body: string) {
  try {
    if (phoneApp) { if (phoneApp.tryAlert || document.hidden) phoneApp.notify(title, body); return; } // from 0.4 on the phone itself knows whether anyone is looking
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration(import.meta.env.BASE_URL); if (reg?.active) return void (await reg.showNotification(title, { body, tag: 'buraq', dir: 'rtl', lang: 'ar' }));
    new Notification(title, { body, dir: 'rtl', lang: 'ar' });
  } catch { /* the sound and the on-screen banner still work */ }
}

/** Arabic counting: 1, 2, 3-10, and everything else. */
export const counted = (n: number, one: string, two: string, few: string, many: string) => { const r = Math.abs(n) % 100; return n === 1 ? one : n === 2 ? two : `${n.toLocaleString('en-US')} ${r >= 3 && r <= 10 ? few : many}`; };
export const pts = (n: number) => counted(n, 'نقطة واحدة', 'نقطتان', 'نقاط', 'نقطة');
export const ordersN = (n: number) => counted(n, 'طلب واحد', 'طلبان', 'طلبات', 'طلباً');
export const couponText = (c: { type: 'percent' | 'fixed'; value: number }, money: (n: number) => string) => (c.type === 'percent' ? `خصم ${c.value}%` : `خصم ${money(c.value)}`);
