import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { A, getDB, useDB } from './store';
import type { Role } from './types';
import { Field, Logo, useToast } from './components/ui';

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
        {guest && <button type="button" className="btn line block" style={{ marginTop: 8 }} onClick={() => nav('/')}>تصفّح كزائر</button>}
        {mode === 'login' && demo.length > 0 && (
          <div className="card flat small" style={{ marginTop: 14, background: 'var(--surface2)' }}>
            <b>حسابات تجريبية (للنسخة التطويرية فقط)</b>
            {demo.map((d) => <div key={d.phone} className="row between" style={{ marginTop: 6 }}><span>{d.label}</span><button type="button" className="btn sm ghost" onClick={() => { setPhone(d.phone); setPass(d.pass); }}>{d.phone} / {d.pass}</button></div>)}
          </div>
        )}
      </form>
    </div>
  );
}
