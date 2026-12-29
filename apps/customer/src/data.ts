import { useEffect, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errText, refresh, storage, useUser } from '@shared/client';
import { useToast } from '@shared/components/ui';

// One list for the whole app: every store card reads it, and none of them asks the server for it again.
let ids: string[] = []; let owner = ''; const subs = new Set<() => void>(); const put = (v: string[]) => { ids = v; if (owner) storage.set('favs', { owner, ids }); subs.forEach((f) => f()); };
async function load(user: string) { owner = user; const old = storage.get<{ owner: string; ids: string[] } | null>('favs', null); put(old?.owner === user ? old.ids : []); try { const r = await api<{ ids: string[] }>('GET', '/api/me/favorites?only=ids'); if (owner === user) put(r.ids); } catch { if (owner === user) owner = ''; } }

export function useFavorites() {
  const u = useUser(); const nav = useNavigate(); const toast = useToast(); const list = useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, () => ids);
  useEffect(() => { if (u && owner !== u.id) void load(u.id); else if (!u && owner) { owner = ''; storage.del('favs'); put([]); } }, [u?.id]); // eslint-disable-line
  return { ids: list, has: (id: string) => list.includes(id), toggle: async (id: string) => { if (!u) return nav('/login'); try { const r = await api('POST', `/api/me/favorites/${id}`); put(r.favorite ? [id, ...ids.filter((x) => x !== id)] : ids.filter((x) => x !== id)); toast(r.favorite ? 'أُضيف إلى المفضلة' : 'أُزيل من المفضلة', 'ok'); void refresh('/api/me/favorites'); } catch (e) { toast(errText(e), 'bad'); } } };
}
