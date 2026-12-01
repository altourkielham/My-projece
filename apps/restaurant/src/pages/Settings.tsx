import { HoursEditor, OffersManager, RestaurantProfileForm } from '@shared/components/forms';
import { useOwnerRestaurant } from './OwnerLayout';

export function OwnerOffers() { const r = useOwnerRestaurant()!; return <><h2 style={{ marginBottom: 12 }}>العروض والخصومات</h2><OffersManager restaurantId={r.id} /></>; }
export function OwnerHours() { const r = useOwnerRestaurant()!; return <><h2 style={{ marginBottom: 12 }}>أوقات العمل</h2><HoursEditor rid={r.id} /></>; }
export function OwnerSettings() { const r = useOwnerRestaurant()!; return <><h2 style={{ marginBottom: 12 }}>بيانات النشاط</h2><RestaurantProfileForm rid={r.id} /></>; }
