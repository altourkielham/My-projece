import { ChevronLeft, Gift } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useConfig, useQuery, useUser } from '@shared/client';
import { useMoney } from '@shared/components/ui';
import type { MyRewards } from '@shared/types';
import { ordersN, pts } from '@shared/utils';
import { waitingInvite } from '../invite';

export const useRewards = () => { const u = useUser(); const on = !!useConfig().settings.rewards; return useQuery<MyRewards>(u && on ? '/api/me/rewards' : null, { on: ['rewards.', 'order.status'] }); };
/** One slim line on the home page: what I have, and what the next step gives. */
export function RewardStrip() {
  const u = useUser(); const r = useConfig().settings.rewards; const money = useMoney(); const d = useRewards().data; if (!r || (u && !d?.on)) return null; const left = d?.card ? d.card.need - d.card.have : 0;
  const next = !d ? '' : d.welcome ? `هدية أول طلب: ${pts(d.welcome.points)}` : d.card ? `بقي ${ordersN(left)} لتربح ${pts(d.card.points)}` : d.level.next ? `بقي ${ordersN(d.level.next.left)} لمستوى ${d.level.next.name}` : 'شاهد كيف تربح أكثر';
  const friend = !u && r.inviteFriend && waitingInvite() ? r.inviteFriend : 0; const first = r.welcome + friend;
  return <Link to="/rewards" className="rw-strip" data-reward-strip><span className="rw-ic"><Gift size={22} /></span><span className="grow"><b>{d ? (d.balance > 0 ? <>{pts(d.balance)} <span className="muted small">= {money(d.value)}</span></> : 'اطلب واربح نقاطاً') : first ? `${pts(first)} هدية مع أول طلب` : 'اطلب واربح نقاطاً'}</b><span className="hint">{d ? next : friend ? 'لديك دعوة من صديق' : `كل ${pts(100)} = خصم ${money(100 * r.pointValue)}`}</span></span>{d?.card && <span className="rw-mini" aria-hidden="true">{Array.from({ length: Math.min(10, d.card.need) }, (_, i) => <i key={i} className={i < d.card!.have ? 'on' : ''} />)}</span>}<ChevronLeft size={18} className="muted" /></Link>;
}
