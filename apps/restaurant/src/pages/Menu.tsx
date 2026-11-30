import { CategoriesManager, ProductsManager } from '@shared/components/menu';
import { useOwnerRestaurant } from './OwnerLayout';

export function OwnerProducts() { const r = useOwnerRestaurant()!; return <ProductsManager rid={r.id} />; }
export function OwnerCategories() { const r = useOwnerRestaurant()!; return <><h2 style={{ marginBottom: 12 }}>أقسام القائمة</h2><CategoriesManager rid={r.id} /></>; }
