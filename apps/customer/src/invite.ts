import { useEffect } from 'react';
import { ApiError, api, refresh, storage, useConfig, useUser } from '@shared/client';
import { useToast } from '@shared/components/ui';
import { pts } from '@shared/utils';

/** A friend's link carries their code. It waits on the device until this person signs in. */
export const waitingInvite = () => storage.get<string>('invite', '');
(() => { const u = new URL(window.location.href); const c = u.searchParams.get('invite'); if (c === null) return; if (/^[A-Za-z0-9]{4,12}$/.test(c)) storage.set('invite', c.toUpperCase()); u.searchParams.delete('invite'); window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash); })();
export function InviteRunner() {
  const user = useUser(); const toast = useToast(); const rules = useConfig().settings.rewards; const on = !!rules; const id = user?.id;
  useEffect(() => { const code = waitingInvite(); if (!id || !on || !code) return;
    api('POST', '/api/me/rewards/invite', { code }, { retries: 2 }).then(() => { storage.del('invite'); if (rules!.inviteFriend) toast(`سُجّلت الدعوة: ${pts(rules!.inviteFriend)} مع أول طلب تستلمه`, 'ok'); refresh('/api/me/rewards'); }).catch((e: ApiError) => { if (!e.offline) storage.del('invite'); });
  }, [id, on]); // eslint-disable-line
  return null;
}
