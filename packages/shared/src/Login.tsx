import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { A, getDB, useDB } from './store';
import type { Role } from './types';
import { Field, Logo, Modal, useToast } from './components/ui';

export interface LoginProps { role: Role; subtitle?: string; register?: boolean; guest?: boolean; demo?: { label: string; phone: string; pass: string }[] }
export default function Login({ role, subtitle, register = false, guest = false, demo = [] }: LoginProps) {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const toast = useToast();
  const s = useDB().settings;
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pass, setPass] = useState('');
  const [g, setG] = useState(false);

  const go = (name?: string) => { try { if (name) sessionStorage.setItem('mrp.welcome', name); } catch { /* */ } nav(sp.get('next') || '/', { replace: true }); };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = mode === 'login' ? A.login(phone, pass) : A.register(name, phone, pass);
    if (!r.ok) return toast(r.error, 'bad');
    const u = getDB().users.find((x) => x.id === r.id);
    if (u && u.role !== role) { A.logout(); return toast(`هذا الحساب مخصص لتطبيق ${({ customer: 'العملاء', owner: 'المطاعم', admin: 'المدير العام' })[u.role]}`, 'bad'); }
    go(u?.name);
  };
  return (
    <div className="login-wrap">
      <form className="card login-card page" onSubmit={submit}>
        <div className="col" style={{ alignItems: 'center', marginBottom: 16 }}>
          <Logo src={s.platformLogo} name={s.platformName} size="lg" />
          <h2>{s.platformName}</h2>
          <span className="muted small">{subtitle || (mode === 'login' ? 'سجّل الدخول برقم هاتفك' : 'أنشئ حسابك برقم هاتفك')}</span>
        </div>
        {mode === 'register' && <Field label="الاسم"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="اسمك" /></Field>}
        <Field label="رقم الهاتف"><input className="input" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xxxxxxxx" required /></Field>
        <Field label="كلمة المرور"><input className="input" type="password" value={pass} onChange={(e) => setPass(e.target.value)} required /></Field>
        <button className="btn block" type="submit">{mode === 'login' ? 'دخول' : 'إنشاء حساب'}</button>
        {register && <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'ليس لديك حساب؟ سجّل الآن' : 'لدي حساب بالفعل'}</button>}
        {role === 'customer' && <button type="button" className="btn line block" style={{ marginTop: 8 }} onClick={() => setG(true)}><GoogleMark />المتابعة عبر Google</button>}
        {guest && <button type="button" className="btn line block" style={{ marginTop: 8 }} onClick={() => nav('/')}>تصفّح كزائر</button>}
        {mode === 'login' && demo.length > 0 && (
          <div className="card flat small" style={{ marginTop: 14, background: 'var(--surface2)' }}>
            <b>حسابات تجريبية (للنسخة التطويرية فقط)</b>
            {demo.map((d) => <div key={d.phone} className="row between" style={{ marginTop: 6 }}><span>{d.label}</span><button type="button" className="btn sm ghost" onClick={() => { setPhone(d.phone); setPass(d.pass); }}>{d.phone} / {d.pass}</button></div>)}
          </div>
        )}
      </form>
      {g && <GoogleModal onClose={() => setG(false)} onDone={(n) => { setG(false); go(n); }} />}
    </div>
  );
}

export const GoogleMark = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.5-4.1 7-10.2 7-17.6z" /><path fill="#FBBC05" d="M10.5 28.6A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.6l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.9-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.5 42.6 14.6 48 24 48z" /></svg>
);

/** DEMO Google sign-in: asks for a name and email. Production uses Google's official verified sign-in. */
export function GoogleModal({ onClose, onDone }: { onClose: () => void; onDone: (name: string) => void }) {
  const toast = useToast();
  const [email, setEmail] = useState(''); const [name, setName] = useState('');
  const submit = () => { const r = A.loginGoogle(email, name); if (!r.ok) return toast(r.error, 'bad'); onDone(getDB().users.find((u) => u.id === r.id)?.name || ''); };
  return (
    <Modal title="المتابعة عبر Google" onClose={onClose}>
      <Field label="البريد الإلكتروني (Gmail)"><input className="input" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" /></Field>
      <Field label="الاسم"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <button className="btn block" onClick={submit}><GoogleMark />متابعة</button>
      <p className="hint">وضع تجريبي: عند ربط الخادم تظهر نافذة Google الرسمية ويُتحقق من الحساب فعلياً.</p>
    </Modal>
  );
}
