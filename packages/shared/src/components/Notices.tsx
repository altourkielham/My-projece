import { Bell } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, refresh, useQuery } from '../client';
import { pushOn } from '../push';
import { notify, phoneApp, timeAgo } from '../utils';
import { Empty, QueryState, useAction, useToast } from './ui';

export interface Notice { id: string; title: string; body: string; url: string; at: number; read: boolean }
const ON = ['order.', 'delivery.', 'public.notice', 'complaint.', 'support.', 'driver.'];
const useList = (on: boolean) => useQuery<{ notifications: Notice[]; unread: number }>(on ? '/api/me/notifications' : null, { on: ON });
/** Once per app, in its layout: the number on the bell, and each new notice raised on the screen or, in the background, on the phone. `loud` leaves out what the app already announces by itself. */
export function useNotices({ enabled = true, loud = () => true, screen = true }: { enabled?: boolean; loud?: (n: Notice) => boolean; screen?: boolean } = {}) {
  const q = useList(enabled); const toast = useToast(); const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!q.data) return; const list = q.data.notifications; const fresh = seen.current ? list.filter((n) => !n.read && !seen.current!.has(n.id) && loud(n)) : []; seen.current = new Set(list.map((n) => n.id)); // the first list only tells what is already known
    if (!fresh[0]) return; if (phoneApp?.tryAlert && !document.hidden) notify(fresh[0].title, fresh[0].body); /* the phone shows it only if nobody is looking */ if (document.hidden) { if (phoneApp || !pushOn()) notify(fresh[0].title, fresh[0].body); } else if (screen) toast(fresh[0].body ? `${fresh[0].title}: ${fresh[0].body}` : fresh[0].title);
  }, [q.data]); // eslint-disable-line
  return enabled ? q.data?.unread ?? 0 : 0;
}
export function NoticesPage() {
  const nav = useNavigate(); const { run } = useAction(); const q = useList(true); const list = q.data?.notifications ?? []; const wide = { border: 0, width: '100%', textAlign: 'start', font: 'inherit', color: 'inherit' } as const;
  return <div data-notices><div className="row between" style={{ marginBottom: 12 }}><h2>الإشعارات</h2>{!!q.data?.unread && <button className="btn sm ghost" onClick={() => run(async () => { await api('POST', '/api/me/notifications/read'); await refresh('/api/me/notifications'); })}>تحديد الكل كمقروء</button>}</div><QueryState q={q} />
    {q.data && (list.length ? <div className="col">{list.map((n) => { const inner = <><div className="row between" style={{ alignItems: 'flex-start' }}><b>{n.title}</b>{!n.read && <span className="badge info">جديد</span>}</div><div className="small" style={{ whiteSpace: 'pre-wrap' }}>{n.body}</div><div className="hint">{timeAgo(n.at)}</div></>; const tint = n.read ? undefined : 'color-mix(in srgb, var(--brand) 8%, var(--surface))';
      return n.url ? <button key={n.id} className="card flat" style={{ ...wide, ...(tint ? { background: tint } : {}) }} onClick={() => nav(n.url)}>{inner}</button> : <div key={n.id} className="card flat" style={{ background: tint }}>{inner}</div>; })}</div> : <Empty icon={<Bell size={36} />} text="لا توجد إشعارات" />)}</div>;
}
