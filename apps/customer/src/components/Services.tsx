import { Shirt, Sparkles, Gift, Pill, Store, ShoppingBasket, Utensils, CakeSlice, Coffee } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@shared/components/ui';
import { useDB } from '@shared/store';
import type { ServiceTile } from '@shared/types';

const ICONS: Record<ServiceTile['icon'], typeof Store> = { restaurants: Utensils, stores: Store, market: ShoppingBasket, pharmacy: Pill, beauty: Sparkles, clothes: Shirt, gifts: Gift, sweets: CakeSlice, cafe: Coffee };

/** Main sections of the platform. Only restaurants are live for now; the rest show «قريباً». Editable from the admin app. */
export function Services() {
  const tiles = useDB().settings.services;
  const nav = useNavigate(); const toast = useToast();
  return (
    <div className="services" style={{ gridTemplateColumns: `repeat(${tiles.length <= 5 ? Math.max(tiles.length, 1) : 4}, 1fr)` }}>
      {tiles.map((t) => {
        const Icon = ICONS[t.icon] || Store;
        return (
          <button key={t.id} className={`svc ${t.active ? '' : 'soon'}`} onClick={() => (t.active ? nav(`/restaurants?kind=${t.kind}`) : toast(`قسم «${t.name}» قريباً`))}>
            <span className="tile">{t.image ? <img src={t.image} alt="" loading="lazy" draggable={false} /> : <Icon size={38} strokeWidth={1.6} />}{!t.active && <em>قريباً</em>}</span>
            <b>{t.name}</b>
          </button>
        );
      })}
    </div>
  );
}
