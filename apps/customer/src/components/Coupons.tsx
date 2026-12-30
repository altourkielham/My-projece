import { Tag } from 'lucide-react';
import { useQuery } from '@shared/client';
import { useMoney } from '@shared/components/ui';
import type { OpenCoupon } from '@shared/types';
import { couponText } from '@shared/utils';

export const useCoupons = (partnerId?: string) => useQuery<{ coupons: OpenCoupon[] }>(`/api/coupons${partnerId ? `?partnerId=${encodeURIComponent(partnerId)}` : ''}`, { on: ['public.catalog'] }).data?.coupons ?? [];
/** Coupons this customer can use here, one tap to apply. */
export function Coupons({ partnerId, using, goods, use }: { partnerId: string; using: string; goods: number; use: (code: string) => void }) {
  const money = useMoney(); const list = useCoupons(partnerId).filter((c) => c.code.toUpperCase() !== using.toUpperCase()); if (!list.length) return null;
  return <div className="cps">{list.map((c) => { const left = c.minOrder - goods; return <button type="button" key={c.code} className="cp" data-coupon={c.code} disabled={left > 0} onClick={() => use(c.code)}><Tag size={16} /><span className="grow"><b>{couponText(c, money)}</b><span className="hint">{left > 0 ? `أضف بقيمة ${money(left)} لتستعمله` : c.newOnly ? 'لأول طلب' : c.partnerName ?? 'لكل المتاجر'}</span></span><span className="cp-code" dir="ltr">{c.code}</span></button>; })}</div>;
}
