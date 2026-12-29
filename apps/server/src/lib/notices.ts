/** Notices kept in the database and shown inside the four apps (the bell). Phones are alerted separately by lib/push.ts. */
import { get, run } from '../db.ts';
import type { AuthUser } from '../auth.ts';
import { now, uid } from '../util.ts';
import { pushAdmins } from './push.ts';

export interface NoticeInput { userId?: string | null; role?: string | null; partnerId?: string | null; topic?: string | null; title: string; body?: string; url?: string; /** The person it speaks of: it goes away with their account. */ about?: string | null }
export const addNotice = (n: NoticeInput) => { run('INSERT INTO notifications (id, user_id, role, partner_id, title, body, at, topic, url, about) VALUES (?,?,?,?,?,?,?,?,?,?)', uid('n'), n.userId ?? null, n.role ?? null, n.partnerId ?? null, n.title, n.body ?? '', now(), n.topic ?? null, n.url ?? '', n.about ?? null); };

const TOPICS = ['orders', 'customers', 'stores', 'drivers'];
/** Rows this person may read: their own, their store's, their role's (sent since they joined). A manager reads only the areas they are allowed to manage, older ones included. */
export function noticeFilter(u: AuthUser): { where: string; params: any[] } {
  const topics = u.role !== 'admin' ? [] : TOPICS.filter((k) => u.isSuper || u.permissions[k]); const since = get<any>('SELECT created_at FROM users WHERE id = ?', u.id)?.created_at ?? 0;
  return { where: `(topic IS NULL OR topic IN (${topics.map(() => '?').join(',') || 'NULL'})) AND (user_id = ? OR (user_id IS NULL AND (at >= ? OR topic IS NOT NULL) AND ((role = ? AND (partner_id IS NULL OR partner_id = ?)) OR (role IS NULL AND partner_id IS NULL))))`, params: [...topics, u.id, since, u.role, u.partnerId ?? ''] };
}
/** A line in every responsible manager's list plus an alert on their phones. */
export function alertAdmins(topic: 'orders' | 'customers' | 'stores' | 'drivers', n: { title: string; body?: string; url: string; tag: string; urgent?: boolean; about?: string }, list = true) {
  if (list) addNotice({ role: 'admin', topic, title: n.title, body: n.body, url: n.url, about: n.about }); pushAdmins(topic, n);
}
/** True when the other side wrote last, so a run of messages makes one notice and not ten. */
export const startsRun = (thread: string, from: string) => get<any>('SELECT from_role FROM messages WHERE thread = ? ORDER BY at DESC, rowid DESC LIMIT 1', thread)?.from_role !== from;
