import { useSyncExternalStore } from 'react';
import type { Cart, CartLine, DB, Order, OrderItem, OrderStatus, Product, Restaurant, Role, User, AuditEntry } from './types';
import { KINDS, basePrice, sizePrice, isOpenNow, closedReason, uid } from './utils';
import { MAESTRO_PRODUCTS } from './maestroMenu';

const KEY = 'mrp.db.v1';
const SESSION_KEY = 'mrp.session.v1';
const CART_KEY = 'mrp.cart.v1';

/** First ad: Maestro Pizza photo with a link to the restaurant. The super admin can edit or delete it. */
const sampleAds = (): DB['ads'] => [{ id: 'ad_maestro', title: 'مايسترو بيتزا', subtitle: 'بيتزا طازجة تصلك ساخنة', mediaType: 'image', media: import.meta.env.BASE_URL + 'menu/PZ02.jpg', showText: true, link: { type: 'vendor', vendorId: 'rest_maestro', url: '' }, active: true, startsAt: '', endsAt: '', order: 0 }];

const section = (f: string) => `${import.meta.env.BASE_URL}sections/${f}.jpg`;
const MAESTRO_LOGO = () => `${import.meta.env.BASE_URL}menu/maestro-logo.jpg`;

const MENU_VERSION = 2; // bump to re-add missing items of the imported Maestro menu once
const MAESTRO_CATS = ['البيتزا', 'المناقيش', 'الوجبات', 'المشروبات', 'الإضافات', 'العروض'];
/** Adds the imported Maestro products that are missing (matched by id); never touches existing/edited ones. */
const withMaestroMenu = (products: Product[]) => [...products, ...MAESTRO_PRODUCTS.filter((m) => !products.some((p) => p.id === m.id))];
const withMaestroCategories = (cats: DB['categories']) => [...cats, ...MAESTRO_CATS.map((name, i) => ({ id: `cat_maestro_${i}`, restaurantId: 'rest_maestro', name, order: i, visible: true })).filter((c) => !cats.some((x) => x.id === c.id))];

const emptyHours = () => Array.from({ length: 7 }, () => ({ open: true, from: '10:00', to: '23:00' }));

function seed(): DB {
  const now = Date.now();
  const rid = 'rest_maestro';
  return {
    settings: {
      services: [
        { id: 'svc_restaurants', name: 'مطاعم', kind: 'restaurant', icon: 'restaurants', active: true, image: section('restaurants') },
        { id: 'svc_stores', name: 'متاجر', kind: 'store', icon: 'stores', active: true, image: section('store') },
        { id: 'svc_clothes', name: 'ملابس', kind: 'clothes', icon: 'clothes', active: true, image: section('clothes') },
        { id: 'svc_pharmacy', name: 'صيدليات', kind: 'pharmacy', icon: 'pharmacy', active: true, image: section('pharmacy') },
        { id: 'svc_beauty', name: 'جمال وصحة', kind: 'beauty', icon: 'beauty', active: true, image: section('beauty') },
      ],
      platformName: 'براق', tagline: 'اطلب أي شيء… يصلك كالبرق', platformLogo: `${import.meta.env.BASE_URL}brand/logo.jpg`, brandColor: '#F26A1B',
      cancelWindowMinutes: 3, editWindowMinutes: 3, cancelAfterAccept: false, ordersPaused: false, pauseMessage: 'الطلبات متوقفة مؤقتاً، نعود قريباً.',
      currencyCode: 'SYP', currencySymbol: 'ل.س', defaultCommission: 10, autoSendOrders: true,
      supportPhone: '', supportEmail: '', defaultDeliveryFee: 0,
    },
    restaurants: [{
      id: rid, name: 'مايسترو بيتزا', description: 'أشهى البيتزا والمناقيش والوجبات السريعة بطابع عصري فاخر.',
      logo: MAESTRO_LOGO(), cover: '', color: '#F26A1B', color2: '#2B1A12', address: '', phone: '',
      hours: emptyHours(), manualOpen: true, prepMinutes: 30, commissionRate: null, deliveryFee: 0, minOrder: 0,
      active: true, paymentMethodIds: ['pm_cash'], ownerId: 'user_owner_maestro', createdAt: now,
    }],
    categories: ['البيتزا', 'المناقيش', 'الوجبات', 'المشروبات', 'الإضافات', 'العروض'].map((name, i) => ({
      id: `cat_maestro_${i}`, restaurantId: rid, name, order: i, visible: true,
    })),
    products: MAESTRO_PRODUCTS, offers: [], ads: sampleAds(), coupons: [],
    paymentMethods: [
      { id: 'pm_cash', name: 'الدفع عند الاستلام', kind: 'cash', active: true, details: 'نقداً عند وصول الطلب' },
      { id: 'pm_wallet', name: 'محفظة إلكترونية', kind: 'wallet', active: false, details: 'يُفعَّل عند ربط بوابة الدفع' },
    ],
    orders: [],
    users: [
      { id: 'user_admin', role: 'admin', name: 'المدير العام', phone: '0900000000', password: 'admin123', active: true, restaurantId: null, permissions: { products: true, offers: true, finance: true, hours: true }, addresses: [], favorites: [], createdAt: now },
      { id: 'user_owner_maestro', role: 'owner', name: 'صاحب مايسترو بيتزا', phone: '0911111111', password: 'owner123', active: true, restaurantId: rid, permissions: { products: true, offers: true, finance: true, hours: true }, addresses: [], favorites: [], createdAt: now },
    ],
    notifications: [], complaints: [], messages: [], audit: [], reviews: [], payouts: [], orderSeq: 0, menuSeeded: true, menuVersion: MENU_VERSION,
  };
}

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      // one-time migration: give existing local data the imported Maestro menu if it has none (never re-adds after the owner edits/deletes)
      saved.menuSeeded = true;
      if (saved.menuVersion !== MENU_VERSION) { saved.products = withMaestroMenu(saved.products || []); saved.categories = withMaestroCategories(saved.categories || []); saved.menuVersion = MENU_VERSION; } // one-time: bring back any missing Maestro menu items
      if (!saved.ads) saved.ads = sampleAds();
      saved.settings = { ...seed().settings, ...saved.settings };
      if (!saved.settings.platformLogo) saved.settings.platformLogo = seed().settings.platformLogo; // default brand logo
      if (!saved.settings.services.some((x: { kind?: string }) => x.kind === 'beauty')) saved.settings.services = [...saved.settings.services, seed().settings.services.find((x) => x.kind === 'beauty')!];
      saved.settings.services = saved.settings.services.map((x: { id: string; kind: string; name: string }) => (x.id === 'svc_grocery' && x.kind === 'grocery' && x.name === 'بقاليات' ? seed().settings.services.find((y) => y.kind === 'clothes')! : x)); // «بقاليات» replaced by «ملابس»
      saved.settings.services = saved.settings.services.map((x: { kind: string; image?: string }) => (x.image ? x : { ...x, image: seed().settings.services.find((y) => y.kind === x.kind)?.image })); // default section pictures
      saved.restaurants = (saved.restaurants || []).map((r: Restaurant) => (r.id === 'rest_maestro' && !r.logo ? { ...r, logo: MAESTRO_LOGO() } : r));
      if (saved.settings.services.some((x: { kind?: string }) => !x.kind)) saved.settings.services = seed().settings.services; // older tiles had no business type // pick up newly added settings (e.g. services)
      if (saved.settings?.platformName === 'سُفرة') saved.settings.platformName = 'براق'; // renamed default
      return { ...seed(), ...saved };
    }
  } catch { /* ignore */ }
  return seed();
}

let db: DB = load();
try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* storage unavailable */ } // persist migrations right away
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
function persist() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { alert('مساحة التخزين ممتلئة: استخدم صوراً أصغر.'); } }
function commit(next: DB) { db = next; persist(); emit(); }
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

// Cross-tab "realtime": other tabs (owner / admin / customer) see changes instantly.
window.addEventListener('storage', (e) => {
  if (e.key === KEY && e.newValue) { db = { ...seed(), ...JSON.parse(e.newValue) }; emit(); }
  if (e.key === SESSION_KEY) { session = readSession(); emit(); }
  if (e.key === CART_KEY) { cart = readCart(); emit(); }
});

export const useDB = () => useSyncExternalStore(subscribe, () => db);
export const getDB = () => db;

// ---------- session ----------
function readSession(): string | null { try { return localStorage.getItem(SESSION_KEY); } catch { return null; } }
let session: string | null = readSession();
export function useSessionUser(): User | null {
  const d = useDB();
  useSyncExternalStore(subscribe, () => session);
  return d.users.find((u) => u.id === session && u.active) || null;
}
export function getSessionUser() { return db.users.find((u) => u.id === session) || null; }

// ---------- cart ----------
function readCart(): Cart { try { return JSON.parse(localStorage.getItem(CART_KEY) || '') as Cart; } catch { return { restaurantId: null, lines: [], couponCode: '' }; } }
let cart: Cart = readCart();
const setCart = (c: Cart) => { cart = c; try { localStorage.setItem(CART_KEY, JSON.stringify(c)); } catch { /* */ } emit(); };
export const useCart = () => useSyncExternalStore(subscribe, () => cart);

// ---------- helpers ----------
function actor() {
  const u = getSessionUser();
  return { name: u?.name || 'النظام', role: (u?.role || 'system') as AuditEntry['role'] };
}
function auditEntry(action: string, target: string, details = ''): AuditEntry {
  const a = actor();
  return { id: uid('log'), at: Date.now(), actor: a.name, role: a.role, action, target, details };
}
const withLog = (d: DB, action: string, target: string, details = ''): DB => ({ ...d, audit: [auditEntry(action, target, details), ...d.audit].slice(0, 2000) });

export function commissionRateOf(d: DB, restaurantId: string) {
  const r = d.restaurants.find((x) => x.id === restaurantId);
  return r?.commissionRate ?? d.settings.defaultCommission;
}

export function lineUnit(p: Product, line: Pick<CartLine, 'sizeId' | 'optionIds'>) {
  const size = p.sizes.find((s) => s.id === line.sizeId);
  let unit = size ? sizePrice(p, size) : basePrice(p);
  const opts: { name: string; price: number }[] = [];
  for (const g of p.optionGroups) for (const o of g.options) if (line.optionIds.includes(o.id)) { unit += o.price; opts.push({ name: o.name, price: o.price }); }
  return { unit, sizeName: size?.name || '', opts };
}

export function priceCart(d: DB, c: Cart, restaurantId = c.restaurantId) {
  const items: OrderItem[] = [];
  for (const l of c.lines) {
    const p = d.products.find((x) => x.id === l.productId);
    if (!p) continue;
    const { unit, sizeName, opts } = lineUnit(p, l);
    items.push({ productId: p.id, name: p.name, sizeName, options: opts, qty: l.qty, unitPrice: unit, note: l.note });
  }
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
  const r = d.restaurants.find((x) => x.id === restaurantId);
  const coupon = d.coupons.find((x) => x.active && x.code.toLowerCase() === c.couponCode.trim().toLowerCase() && (!x.restaurantId || x.restaurantId === restaurantId));
  let discount = 0;
  let couponError = '';
  if (c.couponCode.trim()) {
    if (!coupon) couponError = 'كوبون غير صالح';
    else if (subtotal < coupon.minOrder) couponError = `الحد الأدنى لاستخدام الكوبون ${coupon.minOrder}`;
    else discount = Math.min(subtotal, coupon.type === 'percent' ? Math.round(subtotal * coupon.value / 100) : coupon.value);
  }
  const deliveryFee = r ? (r.deliveryFee || d.settings.defaultDeliveryFee || 0) : 0;
  return { items, subtotal, discount, couponError, deliveryFee, total: subtotal - discount + deliveryFee };
}

const notif = (d: DB, n: Partial<DB['notifications'][number]> & { title: string; body: string }): DB => ({
  ...d, notifications: [{ id: uid('n'), toRole: 'all' as Role | 'all', toUserId: null, toRestaurantId: null, at: Date.now(), readBy: [], ...n } as DB['notifications'][number], ...d.notifications].slice(0, 1000),
});

// ---------- actions ----------
type Res = { ok: true; id?: string } | { ok: false; error: string };
const fail = (error: string): Res => ({ ok: false, error });

export const A = {
  // auth
  login(phone: string, password: string): Res {
    if (!phone.trim() || !password) return fail('أدخل رقم الهاتف وكلمة المرور');
    const u = db.users.find((x) => x.phone === phone.trim() && x.password === password);
    if (!u) return fail('رقم الهاتف أو كلمة المرور غير صحيحة');
    if (!u.active) return fail('هذا الحساب معطّل، تواصل مع الإدارة');
    session = u.id; localStorage.setItem(SESSION_KEY, u.id); commit(withLog(db, 'تسجيل دخول', u.name));
    return { ok: true, id: u.id };
  },
  register(name: string, phone: string, password: string): Res {
    if (!/^[0-9+]{8,15}$/.test(phone.trim())) return fail('رقم الهاتف غير صالح');
    if (password.length < 4) return fail('كلمة المرور قصيرة (4 أحرف على الأقل)');
    if (db.users.some((u) => u.phone === phone.trim())) return fail('الرقم مسجل مسبقاً');
    const u: User = { id: uid('user'), role: 'customer', name: name.trim() || 'عميل', phone: phone.trim(), password, active: true, restaurantId: null, permissions: { products: false, offers: false, finance: false, hours: false }, addresses: [], favorites: [], createdAt: Date.now() };
    commit({ ...db, users: [...db.users, u] });
    session = u.id; localStorage.setItem(SESSION_KEY, u.id); emit();
    return { ok: true, id: u.id };
  },
  /** Google sign-in. DEMO: asks for name/email locally; production replaces this with Google's verified ID token. */
  loginGoogle(email: string, name: string): Res {
    const e = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(e)) return fail('بريد إلكتروني غير صالح');
    let u = db.users.find((x) => x.email === e);
    if (u && u.role !== 'customer') return fail('هذا الحساب غير مخصص للعملاء');
    if (u && !u.active) return fail('هذا الحساب معطّل، تواصل مع الإدارة');
    if (!u) {
      u = { id: uid('user'), role: 'customer', name: name.trim() || e.split('@')[0], phone: '', email: e, provider: 'google', password: '', active: true, restaurantId: null, permissions: { products: false, offers: false, finance: false, hours: false }, addresses: [], favorites: [], createdAt: Date.now() };
      commit({ ...db, users: [...db.users, u] });
    }
    session = u.id; localStorage.setItem(SESSION_KEY, u.id); emit();
    return { ok: true, id: u.id };
  },
  logout() { session = null; localStorage.removeItem(SESSION_KEY); emit(); },

  // generic updates
  updateSettings(patch: Partial<DB['settings']>) { commit(withLog({ ...db, settings: { ...db.settings, ...patch } }, 'تعديل إعدادات المنصة', 'الإعدادات', Object.keys(patch).join('، '))); },
  upsert<K extends 'categories' | 'products' | 'offers' | 'ads' | 'coupons' | 'paymentMethods' | 'restaurants' | 'users'>(key: K, item: DB[K][number], label = '') {
    const arr = db[key] as { id: string }[];
    const exists = arr.some((x) => x.id === item.id);
    const next = exists ? arr.map((x) => (x.id === item.id ? item : x)) : [...arr, item];
    commit(withLog({ ...db, [key]: next } as DB, exists ? 'تعديل' : 'إضافة', label || key, (item as any).name || (item as any).title || (item as any).code || ''));
  },
  remove<K extends 'categories' | 'products' | 'offers' | 'ads' | 'coupons' | 'paymentMethods'>(key: K, id: string, label = '') {
    const item = (db[key] as any[]).find((x) => x.id === id);
    commit(withLog({ ...db, [key]: (db[key] as any[]).filter((x) => x.id !== id) } as DB, 'حذف', label || key, item?.name || item?.title || item?.code || id));
  },
  toggleFavorite(restaurantId: string) {
    const u = getSessionUser(); if (!u) return;
    const fav = u.favorites.includes(restaurantId) ? u.favorites.filter((x) => x !== restaurantId) : [...u.favorites, restaurantId];
    commit({ ...db, users: db.users.map((x) => (x.id === u.id ? { ...x, favorites: fav } : x)) });
  },
  setRestaurantOpen(id: string, open: boolean) {
    commit(withLog({ ...db, restaurants: db.restaurants.map((r) => (r.id === id ? { ...r, manualOpen: open } : r)) }, open ? 'فتح المطعم' : 'إغلاق المطعم', id));
  },
  markNotificationsRead(userId: string) {
    commit({ ...db, notifications: db.notifications.map((n) => (n.readBy.includes(userId) ? n : { ...n, readBy: [...n.readBy, userId] })) });
  },
  sendNotification(title: string, body: string, toRole: Role | 'all', toRestaurantId: string | null = null) {
    commit(withLog(notif(db, { title, body, toRole, toRestaurantId }), 'إرسال إشعار', title, toRole));
  },
  createOwner(restaurantId: string, name: string, phone: string, password: string): Res {
    if (db.users.some((u) => u.phone === phone.trim())) return fail('الرقم مستخدم مسبقاً');
    const u: User = { id: uid('user'), role: 'owner', name, phone: phone.trim(), password, active: true, restaurantId, permissions: { products: true, offers: true, finance: true, hours: true }, addresses: [], favorites: [], createdAt: Date.now() };
    commit(withLog({ ...db, users: [...db.users, u], restaurants: db.restaurants.map((r) => (r.id === restaurantId ? { ...r, ownerId: u.id } : r)) }, 'إنشاء حساب صاحب مطعم', name, restaurantId));
    return { ok: true, id: u.id };
  },
  addRestaurant(r: Restaurant) {
    const cats = KINDS[r.kind || 'restaurant'].categories.map((name, i) => ({ id: uid('cat'), restaurantId: r.id, name, order: i, visible: true }));
    commit(withLog({ ...db, restaurants: [...db.restaurants, r], categories: [...db.categories, ...cats] }, 'إضافة مطعم', r.name));
  },

  // cart
  addToCart(restaurantId: string, line: Omit<CartLine, 'key'>): Res {
    if (cart.restaurantId && cart.restaurantId !== restaurantId && cart.lines.length) return fail('mixed');
    const key = `${line.productId}|${line.sizeId}|${[...line.optionIds].sort().join(',')}|${line.note}`;
    const ex = cart.lines.find((l) => l.key === key);
    const lines = ex ? cart.lines.map((l) => (l.key === key ? { ...l, qty: l.qty + line.qty } : l)) : [...cart.lines, { ...line, key }];
    setCart({ ...cart, restaurantId, lines });
    return { ok: true };
  },
  clearCartAndAdd(restaurantId: string, line: Omit<CartLine, 'key'>) { setCart({ restaurantId, lines: [], couponCode: '' }); return A.addToCart(restaurantId, line); },
  setLineQty(key: string, qty: number) { const lines = qty <= 0 ? cart.lines.filter((l) => l.key !== key) : cart.lines.map((l) => (l.key === key ? { ...l, qty } : l)); setCart({ ...cart, lines, restaurantId: lines.length ? cart.restaurantId : null }); },
  updateLine(key: string, patch: Partial<CartLine>) { setCart({ ...cart, lines: cart.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }); },
  setCoupon(code: string) { setCart({ ...cart, couponCode: code }); },
  clearCart() { setCart({ restaurantId: null, lines: [], couponCode: '' }); },

  // addresses
  saveAddress(label: string, text: string) {
    const u = getSessionUser(); if (!u) return;
    commit({ ...db, users: db.users.map((x) => (x.id === u.id ? { ...x, addresses: [...x.addresses, { id: uid('addr'), label, text }] } : x)) });
  },
  removeAddress(id: string) {
    const u = getSessionUser(); if (!u) return;
    commit({ ...db, users: db.users.map((x) => (x.id === u.id ? { ...x, addresses: x.addresses.filter((a) => a.id !== id) } : x)) });
  },
  updateProfile(name: string, phone: string): Res {
    const u = getSessionUser(); if (!u) return fail('غير مسجل');
    if (phone.trim() && db.users.some((x) => x.id !== u.id && x.phone === phone.trim())) return fail('الرقم مستخدم مسبقاً');
    commit({ ...db, users: db.users.map((x) => (x.id === u.id ? { ...x, name, phone: phone.trim() } : x)) });
    return { ok: true };
  },

  // ----- the central order pipeline -----
  /** Step 1: the order is ALWAYS written to the central DB first; only then is it routed to the restaurant. */
  placeOrder(input: { address: string; paymentMethodId: string; note: string }): Res {
    const u = getSessionUser();
    if (!u || u.role !== 'customer') return fail('سجّل الدخول لإتمام الطلب');
    if (!u.phone) return fail('أضف رقم هاتفك للتواصل أثناء التوصيل');
    if (db.settings.ordersPaused) return fail(db.settings.pauseMessage || 'الطلبات متوقفة مؤقتاً');
    if (cart.appendTo) return fail('أكمل إضافة الأصناف إلى الطلب الحالي أولاً');
    const rid = cart.restaurantId; const r = db.restaurants.find((x) => x.id === rid);
    if (!r || !cart.lines.length) return fail('السلة فارغة');
    if (!isOpenNow(r)) return fail(closedReason(r) || 'المطعم مغلق');
    if (!input.address.trim()) return fail('حدّد عنوان الاستلام/التوصيل');
    const pm = db.paymentMethods.find((p) => p.id === input.paymentMethodId && p.active);
    if (!pm) return fail('اختر طريقة دفع متاحة');
    const pr = priceCart(db, cart);
    if (pr.couponError) return fail(pr.couponError);
    if (pr.subtotal < r.minOrder) return fail(`الحد الأدنى للطلب ${r.minOrder}`);
    for (const l of cart.lines) {
      const p = db.products.find((x) => x.id === l.productId);
      if (!p || !p.available || p.hidden) return fail(`«${p?.name || 'منتج'}» غير متوفر حالياً`);
      if (p.stock != null && p.stock < l.qty) return fail(`الكمية المتاحة من «${p.name}» هي ${p.stock}`);
    }
    const seq = db.orderSeq + 1;
    const rate = commissionRateOf(db, r.id);
    const commissionAmount = Math.round((pr.subtotal - pr.discount) * rate / 100);
    const auto = db.settings.autoSendOrders;
    const now = Date.now();
    const order: Order = {
      id: uid('order'), number: `ORD-${100000 + seq}`, customerId: u.id, customerName: u.name, customerPhone: u.phone,
      restaurantId: r.id, items: pr.items, subtotal: pr.subtotal, discount: pr.discount, couponCode: cart.couponCode.trim(),
      deliveryFee: pr.deliveryFee, total: pr.total, commissionRate: rate, commissionAmount,
      restaurantNet: pr.subtotal - pr.discount - commissionAmount, paymentMethodId: pm.id, paymentStatus: 'unpaid',
      address: input.address.trim(), note: input.note, status: auto ? 'new' : 'pending_admin', prepMinutes: null, rejectReason: '',
      timeline: [{ status: 'pending_admin', at: now, by: u.name, note: 'تم تسجيل الطلب في النظام المركزي' }, ...(auto ? [{ status: 'new' as const, at: now, by: 'النظام', note: 'أُرسل تلقائياً إلى المطعم' }] : [])],
      createdAt: now, rated: false,
    };
    let next: DB = {
      ...db, orderSeq: seq, orders: [order, ...db.orders],
      products: db.products.map((p) => { const q = cart.lines.filter((l) => l.productId === p.id).reduce((s, l) => s + l.qty, 0); return q && p.stock != null ? { ...p, stock: p.stock - q, available: p.stock - q > 0 ? p.available : false } : p; }),
      coupons: db.coupons.map((c) => (cart.couponCode.trim() && c.code.toLowerCase() === cart.couponCode.trim().toLowerCase() ? { ...c, uses: c.uses + 1 } : c)),
    };
    next = notif(next, { toRole: 'admin', title: `طلب جديد ${order.number}`, body: `${r.name} — ${u.name}` });
    if (auto) next = notif(next, { toRole: 'owner', toRestaurantId: r.id, title: `طلب جديد ${order.number}`, body: `${pr.items.length} صنف — ${u.name}` });
    next = notif(next, { toRole: 'customer', toUserId: u.id, title: 'تم استلام طلبك', body: `رقم الطلب ${order.number}` });
    commit(withLog(next, 'تسجيل طلب', order.number, `${r.name} · ${auto ? 'إرسال تلقائي' : 'بانتظار موافقة المدير'}`));
    setCart({ restaurantId: null, lines: [], couponCode: '' });
    return { ok: true, id: order.id };
  },

  adminApprove(orderId: string) {
    patchOrder(orderId, (o) => ({ ...o, status: 'new', timeline: [...o.timeline, { status: 'new', at: Date.now(), by: actor().name, note: 'وافق المدير وأُرسل للمطعم' }] }), 'موافقة المدير على الطلب', (d, o) => notif(d, { toRole: 'owner', toRestaurantId: o.restaurantId, title: `طلب جديد ${o.number}`, body: `${o.items.length} صنف` }));
  },
  accept(orderId: string, prepMinutes: number) {
    patchOrder(orderId, (o) => ({ ...o, status: 'accepted', prepMinutes, timeline: [...o.timeline, { status: 'accepted', at: Date.now(), by: actor().name, note: `مدة التجهيز ${prepMinutes} دقيقة` }] }), 'قبول الطلب', (d, o) => notif(d, { toRole: 'customer', toUserId: o.customerId, title: `تم قبول طلبك ${o.number}`, body: `مدة التجهيز المتوقعة ${prepMinutes} دقيقة` }));
  },
  setStatus(orderId: string, status: OrderStatus, note = '') {
    patchOrder(orderId, (o) => {
      const paid = status === 'completed' && o.paymentStatus === 'unpaid' && db.paymentMethods.find((p) => p.id === o.paymentMethodId)?.kind === 'cash';
      return { ...o, status, paymentStatus: paid ? 'paid' : o.paymentStatus, timeline: [...o.timeline, { status, at: Date.now(), by: actor().name, note }] };
    }, `تحديث حالة الطلب → ${status}`, (d, o) => notif(d, { toRole: 'customer', toUserId: o.customerId, title: `طلبك ${o.number}`, body: `الحالة: ${({ preparing: 'قيد التجهيز', ready: 'جاهز', completed: 'مكتمل', cancelled: 'ملغي' } as Record<string, string>)[status] || status}` }));
  },
  reject(orderId: string, reason: string) {
    patchOrder(orderId, (o) => ({ ...o, status: 'rejected', rejectReason: reason, timeline: [...o.timeline, { status: 'rejected', at: Date.now(), by: actor().name, note: reason }] }), 'رفض الطلب', (d, o) => notif(restoreStock(d, o), { toRole: 'customer', toUserId: o.customerId, title: `تعذّر تنفيذ طلبك ${o.number}`, body: `السبب: ${reason}` }));
  },
  cancelOrder(orderId: string, note = 'ألغاه العميل'): Res {
    const o = db.orders.find((x) => x.id === orderId); if (!o) return fail('الطلب غير موجود');
    const u = getSessionUser();
    if (u?.role === 'customer' && !cancelInfo(db, o).can) return fail('انتهت مهلة إلغاء الطلب');
    patchOrder(orderId, (x) => ({ ...x, status: 'cancelled', timeline: [...x.timeline, { status: 'cancelled', at: Date.now(), by: actor().name, note }] }), 'إلغاء الطلب', (d, x) => notif(restoreStock(d, x), { toRole: 'owner', toRestaurantId: x.restaurantId, title: `أُلغي الطلب ${x.number}`, body: note }));
    return { ok: true };
  },
  /** Start adding items to an existing order (allowed inside the edit window). */
  beginAppend(orderId: string): Res {
    const o = db.orders.find((x) => x.id === orderId && x.customerId === getSessionUser()?.id); if (!o) return fail('الطلب غير موجود');
    if (!editInfo(db, o).can) return fail('انتهت مهلة إضافة الأصناف');
    setCart({ restaurantId: o.restaurantId, lines: [], couponCode: '', appendTo: orderId });
    return { ok: true, id: o.restaurantId };
  },
  appendToOrder(): Res {
    const o = db.orders.find((x) => x.id === cart.appendTo && x.customerId === getSessionUser()?.id);
    if (!o) return fail('الطلب غير موجود');
    if (!editInfo(db, o).can) { setCart({ restaurantId: null, lines: [], couponCode: '' }); return fail('انتهت مهلة إضافة الأصناف'); }
    if (!cart.lines.length) return fail('لم تضف أصنافاً');
    for (const l of cart.lines) { const p = db.products.find((x) => x.id === l.productId); if (!p || !p.available || p.hidden) return fail(`«${p?.name || 'منتج'}» غير متوفر حالياً`); if (p.stock != null && p.stock < l.qty) return fail(`الكمية المتاحة من «${p.name}» هي ${p.stock}`); }
    const pr = priceCart(db, { ...cart, couponCode: '' });
    const subtotal = o.subtotal + pr.subtotal; const comm = Math.round((subtotal - o.discount) * o.commissionRate / 100);
    const no: Order = { ...o, items: [...o.items, ...pr.items], subtotal, total: subtotal - o.discount + o.deliveryFee, commissionAmount: comm, restaurantNet: subtotal - o.discount - comm, timeline: [...o.timeline, { status: 'edited', at: Date.now(), by: o.customerName, note: `أضاف العميل ${pr.items.length} صنف` }] };
    let next: DB = { ...db, orders: db.orders.map((x) => (x.id === o.id ? no : x)), products: db.products.map((p) => { const q = cart.lines.filter((l) => l.productId === p.id).reduce((n, l) => n + l.qty, 0); return q && p.stock != null ? { ...p, stock: p.stock - q, available: p.stock - q > 0 ? p.available : false } : p; }) };
    if (o.status === 'new') next = notif(next, { toRole: 'owner', toRestaurantId: o.restaurantId, title: `تعديل على الطلب ${o.number}`, body: 'أضاف العميل أصنافاً جديدة' });
    commit(withLog(next, 'إضافة أصناف لطلب', o.number, `${pr.items.length} صنف`));
    setCart({ restaurantId: null, lines: [], couponCode: '' });
    return { ok: true, id: o.id };
  },
  /** Admin-only correction; always timeline + audit logged. Orders can never be deleted. */
  adminEditOrder(orderId: string, patch: { address: string; note: string; deliveryFee: number; discount: number; paymentStatus: Order['paymentStatus'] }, reason: string) {
    patchOrder(orderId, (o) => {
      const total = o.subtotal - patch.discount + patch.deliveryFee;
      const commissionAmount = Math.round((o.subtotal - patch.discount) * o.commissionRate / 100);
      return { ...o, ...patch, total, commissionAmount, restaurantNet: o.subtotal - patch.discount - commissionAmount, timeline: [...o.timeline, { status: 'edited', at: Date.now(), by: actor().name, note: reason }] };
    }, 'تعديل طلب', undefined, reason);
  },
  rateOrder(orderId: string, stars: number, text: string) {
    const o = db.orders.find((x) => x.id === orderId); if (!o) return;
    commit({ ...db, orders: db.orders.map((x) => (x.id === orderId ? { ...x, rated: true } : x)), reviews: [{ id: uid('rev'), restaurantId: o.restaurantId, customerName: o.customerName, stars, text, at: Date.now() }, ...db.reviews] });
  },

  // finance
  addPayout(restaurantId: string, amount: number, note: string) {
    commit(withLog({ ...db, payouts: [{ id: uid('pay'), restaurantId, amount, note, at: Date.now() }, ...db.payouts] }, 'تسجيل دفعة مستحقات', restaurantId, String(amount)));
  },

  // support
  sendMessage(thread: string, from: 'admin' | 'restaurant' | 'customer', text: string) {
    commit({ ...db, messages: [...db.messages, { id: uid('m'), thread, from, text, at: Date.now() }] });
  },
  fileComplaint(c: { restaurantId: string | null; orderNumber: string; subject: string; body: string }) {
    const u = getSessionUser(); if (!u) return;
    commit(notif({ ...db, complaints: [{ id: uid('c'), customerId: u.id, customerName: u.name, ...c, status: 'open', reply: '', at: Date.now() }, ...db.complaints] }, { toRole: 'admin', title: 'شكوى جديدة', body: c.subject }));
  },
  updateComplaint(id: string, status: DB['complaints'][number]['status'], reply: string) {
    commit(withLog({ ...db, complaints: db.complaints.map((c) => (c.id === id ? { ...c, status, reply } : c)) }, 'معالجة شكوى', id, status));
  },

  /** DEV helper: load clearly-labelled sample dishes so the flow can be tested. */
  loadSampleProducts(restaurantId: string) {
    const cats = db.categories.filter((c) => c.restaurantId === restaurantId);
    const find = (n: string) => cats.find((c) => c.name === n)?.id || cats[0]?.id || '';
    const mk = (name: string, cat: string, price: number, extra: Partial<Product> = {}): Product => ({
      id: uid('prod'), restaurantId, categoryId: find(cat), name: `${name} (تجريبي)`, image: '', description: 'وصف تجريبي — عدّله من لوحة التحكم.', ingredients: 'مكونات تجريبية',
      price, discountPrice: null, sizes: [], optionGroups: [], stock: null, available: true, hidden: false, order: db.products.length, ...extra,
    });
    const g = (id: string, n: string, p: number) => ({ id: uid(id), name: n, price: p });
    const items: Product[] = [
      mk('بيتزا خضار', 'البيتزا', 20000, { discountPrice: 18000, sizes: [g('s', 'وسط', 20000), g('s', 'وسط محشي أطراف', 26000), g('s', 'كبير', 32000), g('s', 'عائلي', 45000)], optionGroups: [{ id: uid('g'), name: 'إضافات', required: false, multiple: true, options: [g('o', 'جبنة إضافية', 3000), g('o', 'زيتون', 0), g('o', 'فطر', 2500)] }] }),
      mk('مناقيش زعتر', 'المناقيش', 6000),
      mk('وجبة تجريبية', 'الوجبات', 25000),
      mk('مشروب غازي', 'المشروبات', 3000),
    ];
    commit(withLog({ ...db, products: [...db.products, ...items] }, 'تحميل بيانات تجريبية', restaurantId));
  },

  /** DEV helper: demo customer + orders in several statuses so owner/admin screens are not empty. */
  loadSampleOrders() {
    const r = db.restaurants.find((x) => x.active); if (!r) return;
    if (!db.products.some((p) => p.restaurantId === r.id)) A.loadSampleProducts(r.id);
    let d = db;
    let cust = d.users.find((u) => u.phone === '0944444444');
    if (!cust) { cust = { id: uid('user'), role: 'customer', name: 'عميل تجريبي', phone: '0944444444', password: '1234', active: true, restaurantId: null, permissions: { products: false, offers: false, finance: false, hours: false }, addresses: [], favorites: [], createdAt: Date.now() }; d = { ...d, users: [...d.users, cust] }; }
    const prods = d.products.filter((p) => p.restaurantId === r.id && !p.hidden);
    const rate = commissionRateOf(d, r.id);
    const plan: { st: OrderStatus; ago: number }[] = [{ st: 'new', ago: 2 }, { st: 'new', ago: 7 }, { st: 'accepted', ago: 15 }, { st: 'preparing', ago: 30 }, { st: 'completed', ago: 300 }, { st: 'completed', ago: 1500 }, { st: 'completed', ago: 2900 }, { st: 'rejected', ago: 600 }];
    let seq = d.orderSeq; const orders: Order[] = [];
    plan.forEach((pl, i) => {
      const p = prods[i % prods.length]; const qty = 1 + (i % 3); const { unit, sizeName } = lineUnit(p, { sizeId: p.sizes[i % Math.max(1, p.sizes.length)]?.id ?? null, optionIds: [] });
      const subtotal = unit * qty; const comm = Math.round(subtotal * rate / 100); const at = Date.now() - pl.ago * 60000; seq += 1;
      orders.push({ id: uid('order'), number: `ORD-${100000 + seq}`, customerId: cust!.id, customerName: cust!.name, customerPhone: cust!.phone, restaurantId: r.id,
        items: [{ productId: p.id, name: p.name, sizeName, options: [], qty, unitPrice: unit, note: i === 0 ? 'بدون فلفل' : '' }], subtotal, discount: 0, couponCode: '', deliveryFee: r.deliveryFee, total: subtotal + r.deliveryFee,
        commissionRate: rate, commissionAmount: comm, restaurantNet: subtotal - comm, paymentMethodId: 'pm_cash', paymentStatus: pl.st === 'completed' ? 'paid' : 'unpaid', address: 'دمشق، المزة (عنوان تجريبي)', note: '',
        status: pl.st, prepMinutes: pl.st === 'new' ? null : 25, rejectReason: pl.st === 'rejected' ? 'الصنف غير متوفر' : '',
        timeline: [{ status: 'new', at, by: 'النظام', note: 'طلب تجريبي' }, ...(pl.st !== 'new' ? [{ status: pl.st, at: at + 60000, by: 'النظام' }] : [])], createdAt: at, rated: false });
    });
    commit(withLog({ ...d, orders: [...orders.reverse(), ...d.orders], orderSeq: seq }, 'تحميل طلبات تجريبية', r.name));
  },

  /** DEV helper: one clearly-labelled sample partner of each non-restaurant kind, with a few sample products. */
  loadSampleVendors() {
    const defs: { kind: Restaurant['kind']; name: string; color: string; items: [string, number][] }[] = [
      { kind: 'store', name: 'متجر تجريبي', color: '#2C79D6', items: [['منتج أول', 30000], ['منتج ثانٍ', 45000], ['منتج ثالث', 15000]] },
      { kind: 'clothes', name: 'متجر ملابس تجريبي', color: '#5E35B1', items: [['قميص', 65000], ['بنطال', 85000], ['حذاء رياضي', 150000]] },
      { kind: 'pharmacy', name: 'صيدلية تجريبية', color: '#00897B', items: [['فيتامين C', 25000], ['كمامات علبة', 9000], ['مسكن', 7000]] },
      { kind: 'beauty', name: 'متجر جمال تجريبي', color: '#C2185B', items: [['كريم مرطب', 35000], ['أحمر شفاه', 22000], ['عطر نسائي', 90000]] },
    ];
    let d = db;
    for (const v of defs) {
      if (d.restaurants.some((r) => r.name === v.name)) continue;
      const id = uid('rest');
      const r: Restaurant = { id, kind: v.kind, name: v.name, description: 'شريك تجريبي — عدّل بياناته من لوحة المدير.', logo: '', cover: '', color: v.color, color2: '#1d1511', address: '', phone: '', hours: emptyHours(), manualOpen: true, prepMinutes: 25, commissionRate: null, deliveryFee: 0, minOrder: 0, active: true, paymentMethodIds: ['pm_cash'], ownerId: null, createdAt: Date.now() };
      const cats = KINDS[v.kind || 'restaurant'].categories.map((name, i) => ({ id: uid('cat'), restaurantId: id, name, order: i, visible: true }));
      const prods: Product[] = v.items.map(([name, price], i) => ({ id: uid('prod'), restaurantId: id, categoryId: cats[0].id, name: `${name} (تجريبي)`, image: '', description: '', ingredients: '', price, discountPrice: null, sizes: [], optionGroups: [], stock: null, available: true, hidden: false, order: i }));
      d = { ...d, restaurants: [...d.restaurants, r], categories: [...d.categories, ...cats], products: [...d.products, ...prods] };
    }
    commit(withLog(d, 'تحميل شركاء تجريبيين', 'متجر/بقالة/صيدلية'));
  },
  /** Re-adds the original Maestro menu items (pizzas + drinks) that are missing; existing items are untouched. */
  restoreMaestroMenu() {
    const before = db.products.length;
    const next = { ...db, products: withMaestroMenu(db.products), categories: withMaestroCategories(db.categories) };
    commit(withLog(next, 'استعادة قائمة مايسترو الأصلية', 'مايسترو بيتزا', `${next.products.length - before} منتج`));
    return next.products.length - before;
  },
  resetAll() { localStorage.removeItem(KEY); localStorage.removeItem(CART_KEY); localStorage.removeItem(SESSION_KEY); session = null; cart = readCart(); db = seed(); persist(); emit(); },
};

function patchOrder(id: string, fn: (o: Order) => Order, action: string, extra?: (d: DB, o: Order) => DB, details = '') {
  const o = db.orders.find((x) => x.id === id); if (!o) return;
  const u = getSessionUser();
  // role isolation: owners may only touch their own restaurant's orders
  if (u?.role === 'owner' && u.restaurantId !== o.restaurantId) return;
  if (u?.role === 'customer' && u.id !== o.customerId) return;
  const no = fn(o);
  let next: DB = { ...db, orders: db.orders.map((x) => (x.id === id ? no : x)) };
  if (extra) next = extra(next, no);
  commit(withLog(next, action, o.number, details));
}

// ---------- selectors ----------
export function ratingOf(d: DB, restaurantId: string) {
  const rs = d.reviews.filter((r) => r.restaurantId === restaurantId);
  return { avg: rs.length ? rs.reduce((s, r) => s + r.stars, 0) / rs.length : 0, count: rs.length };
}
export function visibleNotifications(d: DB, u: User | null) {
  if (!u) return [];
  return d.notifications.filter((n) => (n.toUserId ? n.toUserId === u.id : (n.toRole === 'all' || n.toRole === u.role) && (!n.toRestaurantId || n.toRestaurantId === u.restaurantId)));
}
export function restaurantStatement(d: DB, restaurantId: string) {
  const done = d.orders.filter((o) => o.restaurantId === restaurantId && o.status === 'completed');
  const gross = done.reduce((s, o) => s + o.subtotal - o.discount, 0);
  const commission = done.reduce((s, o) => s + o.commissionAmount, 0);
  const delivery = done.reduce((s, o) => s + o.deliveryFee, 0);
  const net = done.reduce((s, o) => s + o.restaurantNet, 0);
  const collected = done.filter((o) => o.paymentStatus === 'paid').reduce((s, o) => s + o.total, 0);
  const unpaid = done.filter((o) => o.paymentStatus !== 'paid').reduce((s, o) => s + o.total, 0);
  const paidOut = d.payouts.filter((p) => p.restaurantId === restaurantId).reduce((s, p) => s + p.amount, 0);
  return { count: done.length, gross, commission, delivery, net, collected, unpaid, paidOut, due: net - paidOut };
}
export type { Restaurant };

const ACTIVE_EARLY: OrderStatus[] = ['pending_admin', 'new'];
/** Customer self-service rules, driven by admin settings (see Settings → قواعد الطلبات). */
export function cancelInfo(d: DB, o: Order, now = Date.now()) {
  const s = d.settings; const left = o.createdAt + s.cancelWindowMinutes * 60000 - now;
  const okStatus = ACTIVE_EARLY.includes(o.status) || (o.status === 'accepted' && s.cancelAfterAccept);
  return { can: s.cancelWindowMinutes > 0 && okStatus && left > 0, left };
}
export function editInfo(d: DB, o: Order, now = Date.now()) {
  const s = d.settings; const left = o.createdAt + s.editWindowMinutes * 60000 - now;
  return { can: s.editWindowMinutes > 0 && ACTIVE_EARLY.includes(o.status) && left > 0, left };
}
function restoreStock(d: DB, o: Order): DB {
  return { ...d, products: d.products.map((p) => { const q = o.items.filter((i) => i.productId === p.id).reduce((n, i) => n + i.qty, 0); return q && p.stock != null ? { ...p, stock: p.stock + q } : p; }) };
}
