import { useState } from 'react';
import { api, currentUser, logout, patchUser, setSession, useQuery, useUser } from '../client';
import { timeAgo } from '../utils';
import { Field, QueryState, useAction } from './ui';

export function PasswordCard({ fresh }: { fresh?: boolean }) {
  const known = useUser()?.hasPassword !== false; const has = known && !fresh; const label = known ? 'تغيير كلمة المرور' : 'تعيين كلمة مرور';
  const [f, setF] = useState({ current: '', password: '' }); const { run, busy } = useAction(); const [open, setOpen] = useState(false); if (!open) return <button className="btn ghost" onClick={() => setOpen(true)}>{label}</button>;
  return <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('POST', '/api/auth/change-password', f); patchUser({ ...currentUser()!, hasPassword: true }); setOpen(false); setF({ current: '', password: '' }); }, 'تغيّرت كلمة المرور وخرجت بقية الأجهزة'); }}>{has && <Field label="كلمة المرور الحالية"><input className="input" type="password" autoComplete="current-password" required value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>}<Field label="كلمة المرور الجديدة"><input className="input" type="password" autoComplete="new-password" minLength={8} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field><button className="btn" disabled={busy}>حفظ</button></form>;
}
/** Asked for by the app stores: the account can be deleted from inside the app. */
export function DeleteAccountCard({ warn }: { warn: string }) {
  const u = useUser(); const [open, setOpen] = useState(false); const [password, setPassword] = useState(''); const { run, busy } = useAction(); if (!u) return null; if (!open) return <button className="link-btn" style={{ color: 'var(--bad)' }} onClick={() => setOpen(true)}>حذف الحساب</button>;
  return <form className="card" data-delete-account onSubmit={(e) => { e.preventDefault(); if (window.confirm('حذف الحساب نهائياً؟ لا يمكن التراجع عن ذلك.')) run(async () => { await api('POST', '/api/auth/delete-account', { password: password || undefined }); setSession('', null); }, 'حُذف حسابك'); }}><b>حذف الحساب</b><p className="small muted">{warn}</p>{u.hasPassword && !u.isGuest && <Field label="كلمة المرور"><input id="del-pass" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}<div className="row"><button className="btn danger" disabled={busy}>احذف حسابي</button><button type="button" className="btn line" onClick={() => setOpen(false)}>تراجع</button></div></form>;
}
const browser = (ua: string) => (/iPhone|iPad/.test(ua) ? 'آيفون/آيباد' : /Android/.test(ua) ? 'أندرويد' : /Windows/.test(ua) ? 'ويندوز' : /Mac/.test(ua) ? 'ماك' : /Linux/.test(ua) ? 'لينكس' : 'جهاز');
export function SessionsCard() {
  const q = useQuery<{ sessions: { id: string; device: string; ip: string; lastSeenAt: number; current: boolean }[] }>('/api/auth/sessions'); const { run } = useAction();
  return <div className="card"><div className="row between"><b>الأجهزة المتصلة بحسابك</b><button className="btn sm line" onClick={() => window.confirm('تسجيل الخروج من جميع الأجهزة، ومنها هذا؟') && logout(true)}>خروج من الكل</button></div><QueryState q={q} skeleton={1} />{q.data?.sessions.map((s) => <div key={s.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><div><b>{browser(s.device)}</b> {s.current && <span className="badge ok">هذا الجهاز</span>}<div className="muted small" dir="ltr">{s.ip} • {timeAgo(s.lastSeenAt)}</div></div>{!s.current && <button className="btn sm ghost" onClick={() => run(async () => { await api('DELETE', `/api/auth/sessions/${s.id}`); await q.refetch(); }, 'أُنهيت الجلسة')}>إنهاء</button>}</div>)}</div>;
}
