import { useNavigate } from 'react-router-dom';
import { api, errText, useQuery, useUser } from '@shared/client';
import { useToast } from '@shared/components/ui';

export function useFavorites() {
  const u = useUser(); const nav = useNavigate(); const toast = useToast(); const q = useQuery<{ ids: string[] }>(u ? '/api/me/favorites' : null); const ids = q.data?.ids ?? [];
  return { ids, q, has: (id: string) => ids.includes(id), toggle: async (id: string) => { if (!u) return nav('/login'); try { const r = await api('POST', `/api/me/favorites/${id}`); toast(r.favorite ? 'أُضيف إلى المفضلة' : 'أُزيل من المفضلة', 'ok'); q.refetch(); } catch (e) { toast(errText(e), 'bad'); } } };
}
