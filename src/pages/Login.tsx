import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { A, getSessionUser, useDB } from '../store';
import { Field, Logo, useToast } from '../components/ui';

export default function Login() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const toast = useToast();
  const s = useDB().settings;
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pass, setPass] = useState('');

  const go = () => {
    const u = getSessionUser();
    const next = sp.get('next');
    nav(u?.role === 'admin' ? '/admin' : u?.role === 'owner' ? '/owner' : next || '/', { replace: true });
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = mode === 'login' ? A.login(phone, pass) : A.register(name, phone, pass);
    if (!r.ok) return toast(r.error, 'bad');
    go();
  };
  return (
    <div className="login-wrap">
      <form className="card login-card page" onSubmit={submit}>
        <div className="col" style={{ alignItems: 'center', marginBottom: 16 }}>
          <Logo src={s.platformLogo} name={s.platformName} size="lg" />
          <h2>{s.platformName}</h2>
          <span className="muted small">{mode === 'login' ? 'سجّل الدخول برقم هاتفك' : 'أنشئ حسابك برقم هاتفك'}</span>
        </div>
        {mode === 'register' && <Field label="الاسم"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="اسمك" /></Field>}
        <Field label="رقم الهاتف"><input className="input" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xxxxxxxx" required /></Field>
        <Field label="كلمة المرور"><input className="input" type="password" value={pass} onChange={(e) => setPass(e.target.value)} required /></Field>
        <button className="btn block" type="submit">{mode === 'login' ? 'دخول' : 'إنشاء حساب'}</button>
        <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'ليس لديك حساب؟ سجّل الآن' : 'لدي حساب بالفعل'}
        </button>
        <button type="button" className="btn line block" style={{ marginTop: 8 }} onClick={() => nav('/')}>تصفّح كزائر</button>
        {mode === 'login' && (
          <div className="card flat small" style={{ marginTop: 14, background: 'var(--surface2)' }}>
            <b>حسابات تجريبية (للنسخة التطويرية فقط)</b>
            <div className="row between" style={{ marginTop: 6 }}><span>المدير العام</span><button type="button" className="btn sm ghost" onClick={() => { setPhone('0900000000'); setPass('admin123'); }}>0900000000 / admin123</button></div>
            <div className="row between" style={{ marginTop: 6 }}><span>صاحب مايسترو بيتزا</span><button type="button" className="btn sm ghost" onClick={() => { setPhone('0911111111'); setPass('owner123'); }}>0911111111 / owner123</button></div>
          </div>
        )}
      </form>
    </div>
  );
}
