import { useEffect, useState } from 'react';
import { api, setSession, token, useConfig } from '@shared/client';
import { PassInput } from '@shared/components/PassInput';
import { Field, Logo, useAction } from '@shared/components/ui';
import type { User } from '@shared/types';

/** The desktop icon opens /admin/#desk=<ticket>. It works once, so it leaves the address at once. */
const ticket = /^#desk=([\w-]{20,200})$/.exec(location.hash)?.[1] ?? ''; if (ticket) history.replaceState(null, '', location.pathname + location.search);
type Entry = { setup?: string }; let entry: Promise<Entry> | null = null;
async function enter(): Promise<Entry> {
  if (token()) { try { await api('GET', '/api/auth/me'); return {}; } catch { if (token()) return {}; /* no answer: the open session stays */ } } // somebody is signed in already
  const r = await api<{ token?: string; user?: User; setup?: string }>('POST', '/api/auth/desk', { ticket }); if (r.token) setSession(r.token, r.user!); return { setup: r.setup };
}
export function DeskGate({ children }: { children: React.ReactNode }) {
  const [e, setE] = useState<Entry | null>(ticket ? null : {});
  useEffect(() => { if (ticket) (entry ??= enter()).then(setE, () => setE({})); /* anything unexpected: the usual sign-in page */ }, []);
  if (!e) return <div className="boot">جارٍ فتح لوحة المدير…</div>; return e.setup ? <Setup code={e.setup} done={() => setE({})} /> : <>{children}</>;
}
function Setup({ code, done }: { code: string; done: () => void }) {
  const s = useConfig().settings; const { run, busy } = useAction(); const [f, setF] = useState({ name: '', email: '', password: '' });
  return <div className="login-wrap"><form className="card login-card page" data-setup onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api<{ token: string; user: User }>('POST', '/api/auth/desk/setup', { setup: code, ...f }); setSession(r.token, r.user); done(); }, 'أُنشئ حساب المدير'); }}>
    <div className="col" style={{ alignItems: 'center', marginBottom: 16 }}><Logo src={s.platformLogo} name={s.platformName} size="lg" /><h2>أهلاً بك في {s.platformName}</h2><span className="muted small" style={{ textAlign: 'center' }}>أنشئ حساب المدير. في المرات القادمة تدخل بضغطتين على أيقونة سطح المكتب.</span></div>
    <Field label="اسمك"><input id="name" className="input" autoComplete="name" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label="البريد الإلكتروني"><input id="email" className="input" type="email" dir="ltr" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
    <Field label="كلمة المرور" hint="8 أحرف على الأقل، فيها حروف وأرقام. اكتبها في ورقة واحفظها."><PassInput value={f.password} onChange={(password) => setF({ ...f, password })} /></Field>
    <button className="btn block" disabled={busy}>{busy ? 'لحظة…' : 'إنشاء الحساب والدخول'}</button></form></div>;
}
