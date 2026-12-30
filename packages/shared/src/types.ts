/** Shapes returned by the BURAQ server (see apps/server/src/lib). */
export type Role = 'customer' | 'owner' | 'driver' | 'admin';
export type VendorKind = 'restaurant' | 'store' | 'grocery' | 'pharmacy' | 'beauty' | 'clothes';
export interface User { id: string; role: Role; name: string; email: string | null; phone: string | null; status: string; isSuper: boolean; isGuest: boolean; permissions: Record<string, boolean>; partnerId: string | null; totpEnabled: boolean; phoneVerified: boolean; hasPassword: boolean }
export interface PublicSettings { platformName: string; platformLogo: string; tagline: string; brandColor: string; currencyCode: string; currencySymbol: string; supportPhone: string; supportEmail: string; ordersPaused: boolean; pauseMessage: string; cancelWindowMinutes: number; editWindowMinutes: number; cancelAfterAccept: boolean; payMinutes: number; returnHours: number; rewards: RewardRules | null; auth: { sms: boolean; email: boolean; test: boolean; google: string } }
/** What customers may know about the incentives; null while they are switched off. */
export interface RewardRules { earnPer: number; pointValue: number; minRedeem: number; maxRedeemPercent: number; minGoods: number; welcome: number; invite: number; inviteFriend: number; stampOrders: number; stampPoints: number; review: number; expireDays: number; tiers: { name: string; orders: number; percent: number }[] }
export interface Rewards extends RewardRules { on: boolean; inviteMax: number; driverGoal: number; driverBonus: number }
export interface PointLine { id: number; amount: number; kind: string; orderId: string | null; note: string; at: number }
export interface MyRewards { on: boolean; balance: number; value: number; guest: boolean; level: { index: number; name: string; percent: number; orders: number; next: { name: string; percent: number; left: number } | null }; history: PointLine[]; expiresAt: number | null; card: { have: number; need: number; points: number } | null; invite: { code: string; count: number; points: number } | null; canEnterCode: boolean; invited: boolean; welcome: { points: number; needsPhone: boolean } | null }
export interface OpenCoupon { code: string; type: 'percent' | 'fixed'; value: number; minOrder: number; endsAt: string; newOnly: boolean; partnerId: string | null; partnerName: string | null }
/** Cash of completed orders that a driver still carries, for one receiver. */
export interface CashGroup { driverId: string; driverName: string; to: 'store' | 'platform'; partnerId: string | null; name: string; amount: number; orders: { id: string; number: string; total: number; at: number }[] }
export interface Settings extends PublicSettings { driverCash: 'store' | 'platform'; defaultCommission: number; autoSendOrders: boolean; defaultDeliveryFee: number; dispatchMode: 'broadcast' | 'manual'; privacyText: string }
export interface PartnerName { id: string; name: string; kind: VendorKind; logo: string; color: string; status: string; parentId: string | null }
export interface Section { id: string; name: string; kind: string; icon: string; image: string; visible: boolean; comingSoon: boolean; order: number; parentId: string | null; link: { type: 'none' | 'kind' | 'partner' | 'partners' | 'url'; kind?: string; partnerId?: string; partnerIds?: string[]; url?: string } }
export interface Banner { id: string; title: string; subtitle: string; mediaType: 'image' | 'video'; media: string; showText: boolean; link: { type: 'none' | 'partner' | 'product' | 'url'; partnerId: string; productId: string; productName: string; url: string }; place: 'top' | 'middle' | 'lists' | 'popup'; active: boolean; startsAt: string; endsAt: string; order: number }
export interface HomeConfig { sections: Section[]; banners: Banner[]; featuredPartnerIds: string[]; featuredProductIds: string[]; partnerOrder: Record<string, string[]>; hiddenPartnerIds: string[]; texts: Record<string, string> }
/** cash: paid at the door. Anything else is sent to the platform's account first and confirmed by a manager. */
export interface PaymentMethod { id: string; name: string; kind: string; details: string; active?: boolean; account?: string; holder?: string; qr?: string }
export interface AppConfig { settings: PublicSettings; config: HomeConfig; version: number; preview: boolean; paymentMethods: PaymentMethod[] }
export interface DayHours { open: boolean; from: string; to: string }
export interface Partner {
  id: string; kind: VendorKind; name: string; description: string; logo: string; cover: string; color: string; color2: string; phone: string; address: string; lat: number | null; lng: number | null;
  hours: DayHours[]; holidays: string[]; zones: { name: string; fee: number }[]; deliveryFee: number; minOrder: number; /** Goods worth this much are delivered free; 0 = no such offer. */ freeFrom: number; prepMinutes: number; status: 'active' | 'suspended'; manualOpen: boolean; acceptingOrders: boolean;
  isOpen: boolean; closedReason: string; parentId: string | null; featured: boolean; sortOrder: number; paymentMethodIds: string[]; rating: number; ratingCount: number;
  commissionRate?: number | null; ownerUserId?: string | null; createdAt?: number; lastActivityAt?: number | null; owner?: Owner | null;
}
export interface Owner { id: string; name: string; email: string | null; phone: string | null; status: string; permissions: Record<string, boolean>; lastLoginAt: number | null; lastSeenAt: number | null; connected: boolean }
export interface Category { id: string; partnerId: string; name: string; order: number; visible: boolean }
export interface SizeOpt { id: string; name: string; price: number; salePrice?: number | null; bulkMin?: number | null; bulkPrice?: number | null }
export interface OptionItem { id: string; name: string; price: number }
export interface OptionGroup { id: string; name: string; required: boolean; multiple: boolean; options: OptionItem[] }
export interface ProductImage { id: string; src: string; label: string }
export interface Product { id: string; partnerId: string; categoryId: string | null; name: string; image: string; gallery: ProductImage[]; description: string; ingredients: string; price: number; discountPrice: number | null; sizes: SizeOpt[]; optionGroups: OptionGroup[]; stock: number | null; available: boolean; hidden: boolean; featured: boolean; order: number; updatedAt?: number; partnerName?: string; categoryName?: string | null }
export interface Offer { id: string; partnerId: string | null; title: string; description: string; image: string; active?: boolean; endsAt: string; partnerName?: string | null }
export interface Coupon { id: string; partnerId: string | null; code: string; type: 'percent' | 'fixed'; value: number; minOrder: number; active: boolean; uses: number; maxUses: number; perUser: number; endsAt: string; newOnly: boolean; shown: boolean }
export type OrderStatus = 'pending_admin' | 'new' | 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'completed' | 'rejected' | 'cancelled';
export interface OrderItem { productId: string; name: string; sizeName: string; options: { name: string; price: number }[]; qty: number; unitPrice: number; note: string }
export interface Order {
  id: string; number: string; customerId: string; customerName: string; customerPhone: string; partnerId: string; partnerName: string; status: OrderStatus; items: OrderItem[]; subtotal: number; discount: number; couponCode: string; pointsUsed: number; pointsValue: number; deliveryFee: number; total: number;
  commissionRate?: number; commissionAmount?: number; partnerNet?: number; /** The part of the discount the platform pays (its own coupons). */ discountPlatform?: number; cashTo?: '' | 'platform'; cashWithDriver?: boolean; paymentMethodId: string; paymentStatus: 'unpaid' | 'review' | 'paid' | 'refund' | 'refunded'; paymentKind?: string; paymentName?: string; payTo?: { account: string; holder: string; qr: string; details: string }; paymentRef?: string; paymentNote?: string; hasReceipt?: boolean; paidAmount?: number; payBefore?: number | null; address: string; addressLat: number | null; addressLng: number | null; zone: string; note: string; prepMinutes: number | null; rejectReason: string; cancelReason: string; rated: boolean;
  createdAt: number; updatedAt: number; acceptedAt: number | null; readyAt: number | null; pickedAt: number | null; deliveredAt: number | null; driverId?: string | null; driverName?: string | null; driverPhone?: string | null; deliveryStatus?: string | null;
  timeline?: { status: string; byName: string; note: string; at: number }[]; partnerAddress?: string; partnerPhone?: string; partnerLat?: number | null; partnerLng?: number | null;
}
export interface Driver { id: string; name: string; phone: string | null; email: string | null; status: string; vehicle: string; approval: 'pending' | 'approved' | 'rejected'; online: boolean; busy: boolean; lat: number | null; lng: number | null; lastLocationAt: number | null; completed: number; cancelled: number; createdAt: number; lastSeenAt: number | null; connected?: boolean; avgDeliveryMinutes?: number | null; /** Cash collected and not handed over yet. */ cash?: number }
export interface CartLine { key: string; productId: string; sizeId: string | null; optionIds: string[]; qty: number; note: string; snapshot: Product }
export interface LiveEvent { id: number; type: string; partnerId: string | null; orderId: string | null; userId: string | null; driverId: string | null; actorId: string | null; payload: any; at: number; partnerName?: string; userName?: string }
