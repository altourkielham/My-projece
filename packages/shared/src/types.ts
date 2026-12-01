export type Role = 'customer' | 'owner' | 'admin';

export type VendorKind = 'restaurant' | 'store' | 'grocery' | 'pharmacy' | 'beauty' | 'clothes';
export interface ServiceTile { id: string; name: string; kind: VendorKind; image?: string; icon: 'restaurants' | 'stores' | 'market' | 'pharmacy' | 'beauty' | 'clothes' | 'gifts' | 'sweets' | 'cafe'; active: boolean } // active=false shows «قريباً»

export interface Settings {
  services: ServiceTile[]; // home-screen main sections
  platformName: string;
  tagline: string; // campaign line shown on the splash screen
  platformLogo: string; // data URL or ''
  brandColor: string;
  currencyCode: string;
  currencySymbol: string;
  defaultCommission: number; // %
  cancelWindowMinutes: number; // customer may cancel within N minutes of ordering (0 = disabled)
  editWindowMinutes: number; // customer may add items within N minutes (0 = disabled)
  cancelAfterAccept: boolean; // allow customer cancel even after the restaurant accepted (inside the window)
  ordersPaused: boolean; // temporarily stop new orders platform-wide
  pauseMessage: string;
  autoSendOrders: boolean; // true: send to restaurant automatically, false: admin approval required
  supportPhone: string;
  supportEmail: string;
  defaultDeliveryFee: number;
}

export interface DayHours { open: boolean; from: string; to: string }

export interface Restaurant {
  id: string;
  kind?: VendorKind; // undefined => restaurant (older data)
  name: string;
  description: string;
  logo: string;
  cover: string;
  color: string; // primary
  color2: string; // dark
  address: string;
  phone: string;
  hours: DayHours[]; // 0 = Sunday
  manualOpen: boolean; // owner switch (open/closed)
  prepMinutes: number;
  commissionRate: number | null; // null => platform default
  deliveryFee: number;
  minOrder: number;
  active: boolean; // enabled by super admin
  paymentMethodIds: string[];
  ownerId: string | null;
  createdAt: number;
}

export interface Category { id: string; restaurantId: string; name: string; order: number; visible: boolean }

export interface SizeOpt { id: string; name: string; price: number; salePrice?: number | null } // salePrice = this size's own discounted price
export interface OptionItem { id: string; name: string; price: number } // price 0 => free
export interface OptionGroup { id: string; name: string; required: boolean; multiple: boolean; options: OptionItem[] }

export interface ProductImage { id: string; src: string; label: string } // extra photos, e.g. «الواجهة العربية», «الواجهة الإنكليزية», «الخلف»

export interface Product {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  image: string;
  gallery?: ProductImage[]; // additional photos shown after the main image
  description: string;
  ingredients: string;
  price: number;
  discountPrice: number | null;
  sizes: SizeOpt[];
  optionGroups: OptionGroup[];
  stock: number | null; // null => unlimited
  available: boolean;
  hidden: boolean;
  order: number;
}

/** Platform-wide advertisement shown in the home carousel (managed by the super admin). */
export interface Ad {
  id: string;
  title: string; // also used as the headline overlay
  subtitle: string;
  mediaType: 'image' | 'video';
  media: string; // data URL, file path or https URL ('' => gradient text ad)
  showText: boolean;
  link: { type: 'none' | 'vendor' | 'url'; vendorId: string; url: string };
  active: boolean;
  startsAt: string; // yyyy-mm-dd or ''
  endsAt: string;
  order: number;
}

export interface Offer {
  id: string;
  restaurantId: string | null; // null => platform-wide
  title: string;
  description: string;
  image: string;
  active: boolean;
  endsAt: string; // yyyy-mm-dd or ''
}

export interface Coupon {
  id: string;
  code: string;
  restaurantId: string | null;
  type: 'percent' | 'fixed';
  value: number;
  minOrder: number;
  active: boolean;
  uses: number;
}

export interface PaymentMethod { id: string; name: string; kind: 'cash' | 'online' | 'wallet' | 'other'; active: boolean; details: string }

export type OrderStatus = 'pending_admin' | 'new' | 'accepted' | 'preparing' | 'ready' | 'completed' | 'rejected' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'paid';

export interface OrderItem {
  productId: string;
  name: string;
  sizeName: string;
  options: { name: string; price: number }[];
  qty: number;
  unitPrice: number;
  note: string;
}

export interface TimelineEntry { status: OrderStatus | 'edited'; at: number; by: string; note?: string }

export interface Order {
  id: string;
  number: string; // unique, human friendly
  customerId: string;
  customerName: string;
  customerPhone: string;
  restaurantId: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  couponCode: string;
  deliveryFee: number;
  total: number;
  commissionRate: number;
  commissionAmount: number;
  restaurantNet: number;
  paymentMethodId: string;
  paymentStatus: PaymentStatus;
  address: string;
  note: string;
  status: OrderStatus;
  prepMinutes: number | null;
  rejectReason: string;
  timeline: TimelineEntry[];
  createdAt: number;
  rated: boolean;
}

export interface User {
  id: string;
  role: Role;
  name: string;
  phone: string;
  email?: string; // Google sign-in
  provider?: 'phone' | 'google';
  password: string; // DEMO ONLY - replaced by real auth (hashed) in production
  active: boolean;
  restaurantId: string | null; // owners
  permissions: { products: boolean; offers: boolean; finance: boolean; hours: boolean };
  addresses: { id: string; label: string; text: string }[];
  favorites: string[]; // restaurant ids
  createdAt: number;
}

export interface Notification { id: string; toRole: Role | 'all'; toUserId: string | null; toRestaurantId: string | null; title: string; body: string; at: number; readBy: string[] }
export interface Complaint { id: string; customerId: string; customerName: string; restaurantId: string | null; orderNumber: string; subject: string; body: string; status: 'open' | 'in_progress' | 'resolved'; reply: string; at: number }
export interface Message { id: string; thread: string; from: 'admin' | 'restaurant' | 'customer'; text: string; at: number } // thread: "rest:<id>" | "cust:<id>"
export interface AuditEntry { id: string; at: number; actor: string; role: Role | 'system'; action: string; target: string; details: string }
export interface Review { id: string; restaurantId: string; customerName: string; stars: number; text: string; at: number }
export interface Payout { id: string; restaurantId: string; amount: number; note: string; at: number }

export interface CartLine { key: string; productId: string; sizeId: string | null; optionIds: string[]; qty: number; note: string }
export interface Cart { restaurantId: string | null; lines: CartLine[]; couponCode: string; appendTo?: string } // appendTo: order being extended by the customer

export interface DB {
  settings: Settings;
  restaurants: Restaurant[];
  categories: Category[];
  products: Product[];
  offers: Offer[];
  ads: Ad[];
  coupons: Coupon[];
  paymentMethods: PaymentMethod[];
  orders: Order[];
  users: User[];
  notifications: Notification[];
  complaints: Complaint[];
  messages: Message[];
  audit: AuditEntry[];
  reviews: Review[];
  payouts: Payout[];
  orderSeq: number;
  menuSeeded?: boolean;
  menuVersion?: number;
}
