/** Admin permission keys (the 12 switches of the multi-admin system). */
export const ADMIN_PERMS = ['stores', 'products', 'drivers', 'customers', 'orders', 'layouts', 'offers', 'stats', 'add_admins', 'delete_data', 'settings', 'audit'] as const;
export type AdminPerm = (typeof ADMIN_PERMS)[number];
export const PERM_LABELS: Record<AdminPerm, string> = {
  stores: 'إدارة المتاجر', products: 'إدارة المنتجات', drivers: 'إدارة السائقين', customers: 'إدارة الزبائن', orders: 'إدارة الطلبات', layouts: 'إدارة الواجهات',
  offers: 'إدارة العروض', stats: 'الاطلاع على الإحصائيات', add_admins: 'إضافة مديرين', delete_data: 'حذف البيانات', settings: 'تعديل إعدادات النظام', audit: 'الاطلاع على سجل العمليات',
};
/** Ready-made roles; the owner can still tweak every switch individually. */
export const PERM_PRESETS: Record<string, AdminPerm[]> = {
  monitor: ['stats', 'audit', 'orders'].filter((k) => k !== 'orders') as AdminPerm[], // read-only: stats + audit
  orders: ['orders'],
  stores: ['stores', 'products', 'offers'],
  wide: ['stores', 'products', 'drivers', 'customers', 'orders', 'layouts', 'offers', 'stats', 'audit'],
};
export const OWNER_PERMS = ['products', 'offers', 'finance', 'hours'] as const;

export function cleanPerms(input: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (input && typeof input === 'object') for (const k of ADMIN_PERMS) if ((input as any)[k] === true) out[k] = true;
  return out;
}
