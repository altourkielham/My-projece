import { Chat } from '@shared/components/Chat';
import { SalesReport, Statement } from '@shared/components/Reports';
import { useDB } from '@shared/store';
import { useOwnerRestaurant } from './OwnerLayout';

export function OwnerStats() {
  const db = useDB(); const r = useOwnerRestaurant()!;
  return <><h2 style={{ marginBottom: 12 }}>الإحصائيات والتقارير</h2><SalesReport orders={db.orders.filter((o) => o.restaurantId === r.id && o.status !== 'pending_admin')} /></>;
}
export function OwnerFinance() {
  const r = useOwnerRestaurant()!;
  return <><h2 style={{ marginBottom: 12 }}>الأرباح والعمولات والمستحقات</h2><Statement restaurantId={r.id} /></>;
}
export function OwnerSupport() {
  const r = useOwnerRestaurant()!;
  return <div style={{ maxWidth: 640 }}><h2 style={{ marginBottom: 12 }}>التواصل مع المدير العام</h2><div className="card"><Chat thread={`rest:${r.id}`} me="restaurant" /></div></div>;
}
