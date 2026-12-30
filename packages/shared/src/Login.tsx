import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { api, currentUser, markMerged, setSession, token, useConfig } from './client';
import type { User } from './types';
import { Field, Logo, useAction, useToast } from './components/ui';
import { phoneApp } from './utils';

type Mode = 'login' | 'register' | 'otp' | 'forgot' | 'reset' | 'apply';
interface Session { token: string; user: User; notice?: string }
export interface LoginProps { app: 'customer' | 'partner' | 'driver' | 'admin'; subtitle: string }

/** Test installations only: shows the code that a real SMS/e-mail gateway would have delivered. */
export async function testCode(to: string, re: RegExp) { try { const r = await api('GET', `/api/dev/outbox?to=${encodeURIComponent(to)}`); return re.exec(r.items[0]?.body ?? '')?.[1] ?? ''; } catch { return ''; } }

export default function Login({ app, subtitle }: LoginProps) {
  const nav = useNavigate(); const [sp] = useSearchParams(); const toast = useToast(); const { settings: s } = useConfig(); const { run, busy } = useAction(); const customer = app === 'customer';
  const [mode, setMode] = useState<Mode>('login'); const [f, setF] = useState({ id: '', pass: '', name: '', email: '', phone: '', code: '', totp: '', vehicle: '', token: '' }); const [sent, setSent] = useState(false); const [need2fa, setNeed2fa] = useState(false); const [test, setTest] = useState(''); const [via, setVia] = useState(''); const [show, setShow] = useState(false);
  const on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const guestToken = () => (currentUser()?.isGuest ? token() : undefined);
  const enter = (r: Session, to?: string) => { const g = currentUser(); if (g?.isGuest && g.id !== r.user.id) markMerged(g.id, r.user.id); setSession(r.token, r.user); if (r.notice) toast(r.notice); try { if (customer && !r.user.isGuest) sessionStorage.setItem('mrp.welcome', r.user.name || 'أهلاً'); } catch { /* */ } const next = to || sp.get('next') || '/'; nav(/^\/(?![/\\])/.test(next) ? next : '/', { replace: true }); };
  const go = (m: Mode) => { setMode(m); setSent(false); setTest(''); setNeed2fa(false); };

  const sendCode = async () => { const r = await api('POST', '/api/auth/otp/request', { phone: f.phone }); setSent(true); setVia(r.delivery); if (r.delivery === 'dev-outbox') setTest(await testCode(r.phone, /(\d{6})/)); };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mode === 'login') { try { enter(await api<Session>('POST', '/api/auth/login', { identifier: f.id.trim(), password: f.pass, app, totp: f.totp || undefined, guestToken: guestToken() })); } catch (x: any) { if (x.code === 'TOTP_REQUIRED') { setNeed2fa(true); return; } throw x; } }
      if (mode === 'register') { if (f.pass.length < 8) throw new Error('كلمة المرور 8 أحرف على الأقل'); enter(await api<Session>('POST', '/api/auth/register', { email: f.email, password: f.pass, name: f.name, phone: f.phone || undefined, guestToken: guestToken() })); }
      if (mode === 'otp' && !sent) return sendCode();
      if (mode === 'otp') enter(await api<Session>('POST', '/api/auth/otp/verify', { phone: f.phone, code: f.code, name: f.name || undefined, app, guestToken: guestToken() }));
      if (mode === 'forgot') { await api('POST', '/api/auth/forgot', { email: f.email, app }); go('reset'); if (s.auth.test) setTest(await testCode(f.email.trim().toLowerCase(), /: (\S+)$/)); toast('إن كان البريد مسجلاً فقد أُرسل إليه رمز', 'ok'); }
      if (mode === 'reset') { await api('POST', '/api/auth/reset', { token: f.token.trim(), password: f.pass }); toast('تغيّرت كلمة المرور، سجّل الدخول', 'ok'); go('login'); }
      if (mode === 'apply' && s.auth.sms && !sent) return sendCode();
      if (mode === 'apply') { await api('POST', '/api/driver/apply', { name: f.name, phone: f.phone, password: f.pass, vehicle: f.vehicle, code: f.code || undefined }); toast('وصل طلبك، ننتظر موافقة الإدارة', 'ok'); go('login'); }
    });
  };
  // Back from the browser: the ticket works only together with the secret this app kept.
  const ticket = customer ? sp.get('ticket') : null; const taken = useRef(false);
  useEffect(() => { if (!ticket || taken.current) return; taken.current = true; const k = googleSecret(); run(async () => { if (!k) throw new Error('اضغط زر Google مرة أخرى'); enter(await api<Session>('POST', '/api/auth/google/app', { ticket, secret: k.secret, guestToken: guestToken() }), k.next); }); }, [ticket]); // eslint-disable-line
  const forApp = customer && /^[0-9a-f]{64}$/.test(sp.get('phone') ?? '') ? sp.get('phone')! : ''; const [back, setBack] = useState('');
  if (forApp) return <div className="login-wrap"><div className="card login-card page" data-for-app><div className="col" style={{ alignItems: 'center', marginBottom: 16 }}><Logo src={s.platformLogo} name={s.platformName} size="lg" /><h2>{s.platformName}</h2><span className="muted small">اختر حسابك في Google، ثم تعود إلى التطبيق</span></div>
    {back ? <a className="btn block" data-back href={back}>العودة إلى التطبيق</a> : s.auth.google ? <GoogleButton clientId={s.auth.google} onToken={(idToken) => run(async () => { const r = await api('POST', '/api/auth/google', { idToken, phoneApp: forApp }); const url = `app.buraq.customer://google?ticket=${r.ticket}`; setBack(url); location.href = url; })} /> : <p className="muted">الدخول عبر Google غير مفعّل</p>}</div></div>;
  const phone = <Field label="رقم الهاتف" hint="سوري: 09xxxxxxxx أو ‎+9639xxxxxxxx"><input id="phone" className="input" type="tel" autoComplete="tel" dir="ltr" value={f.phone} onChange={on('phone')} placeholder="09xxxxxxxx" required={mode !== 'register'} /></Field>;
  const pass = (label = 'كلمة المرور', auto = 'new-password') => <Field label={label}><span className="pass-box"><input id="password" className="input" type={show ? 'text' : 'password'} dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete={auto} value={f.pass} onChange={on('pass')} minLength={mode === 'login' ? 1 : 8} required /><button type="button" className="pass-eye" aria-label={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'} aria-pressed={show} onClick={() => setShow(!show)}>{show ? <EyeOff size={20} /> : <Eye size={20} />}</button></span></Field>;
  const email = <Field label="البريد الإلكتروني"><input id="email" className="input" type="email" autoComplete="email" dir="ltr" value={f.email} onChange={on('email')} required /></Field>;
  return (
    <div className="login-wrap">
      <form className="card login-card page" onSubmit={submit}>
        <div className="col" style={{ alignItems: 'center', marginBottom: 16 }}><Logo src={s.platformLogo} name={s.platformName} size="lg" /><h2>{s.platformName}</h2><span className="muted small">{subtitle}</span></div>
        {customer && ['login', 'otp', 'register'].includes(mode) && <div className="tabs" style={{ justifyContent: 'center' }}>{([['login', 'دخول'], ...(s.auth.sms ? [['otp', 'رمز الهاتف']] : []), ['register', 'حساب جديد']] as [Mode, string][]).map(([m, l]) => <button type="button" key={m} className={`tab ${mode === m ? 'on' : ''}`} onClick={() => go(m)}>{l}</button>)}</div>}
        {mode === 'login' && <><Field label={app === 'admin' ? 'البريد الإلكتروني' : 'البريد أو رقم الهاتف'}><input id="identifier" className="input" dir="ltr" type={app === 'admin' ? 'email' : 'text'} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" value={f.id} onChange={on('id')} required /></Field>{pass('كلمة المرور', 'current-password')}{need2fa && <Field label="رمز المصادقة الثنائية"><input id="totp" className="input" dir="ltr" inputMode="numeric" autoFocus value={f.totp} onChange={on('totp')} required /></Field>}</>}
        {mode === 'register' && <><Field label="الاسم"><input id="name" className="input" autoComplete="name" value={f.name} onChange={on('name')} required /></Field>{email}{phone}{pass()}</>}
        {mode === 'otp' && <>{phone}{sent && <><Field label="رمز التحقق"><input id="code" className="input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" autoFocus value={f.code} onChange={on('code')} required /></Field><Field label="الاسم (للحساب الجديد)"><input id="name" className="input" value={f.name} onChange={on('name')} /></Field></>}</>}
        {mode === 'forgot' && email}
        {mode === 'reset' && <><Field label="الرمز المرسل إلى بريدك"><input id="reset" className="input" dir="ltr" value={f.token} onChange={on('token')} required /></Field>{pass('كلمة المرور الجديدة')}</>}
        {mode === 'apply' && <><Field label="الاسم الكامل"><input id="name" className="input" value={f.name} onChange={on('name')} required /></Field>{phone}<Field label="المركبة"><input id="vehicle" className="input" value={f.vehicle} onChange={on('vehicle')} placeholder="دراجة نارية" /></Field>{pass()}{sent && <Field label="رمز التحقق المرسل إلى هاتفك"><input id="code" className="input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" autoFocus value={f.code} onChange={on('code')} required /></Field>}</>}
        {sent && via === 'telegram' && ['otp', 'apply'].includes(mode) && <div className="card flat small" style={{ marginBottom: 10 }}>أرسلنا الرمز إلى رقمك في <b>تيليغرام</b>. افتحه لتقرأ الرمز.</div>}
        {test && <div className="card flat small" style={{ marginBottom: 10, background: 'var(--surface2)' }}><b>بيئة اختبار — لم تُرسل رسالة حقيقية.</b><br />الرمز: <b dir="ltr" data-testcode>{test}</b></div>}
        <button className="btn block" type="submit" disabled={busy}>{busy ? 'لحظة…' : { login: 'دخول', register: 'إنشاء الحساب', otp: sent ? 'تأكيد الرمز' : 'أرسل الرمز', forgot: 'أرسل رمز الاستعادة', reset: 'حفظ كلمة المرور', apply: s.auth.sms && !sent ? 'أرسل رمز التحقق' : 'إرسال طلب الانضمام' }[mode]}</button>
        {sent && ['otp', 'apply'].includes(mode) && <button type="button" className="link-btn" disabled={busy} onClick={() => run(sendCode, 'أُرسل رمز جديد')}>لم يصلك الرمز؟ أرسله مجدداً</button>}
        {mode === 'reset' && <button type="button" className="link-btn" onClick={() => go('forgot')}>لم يصلك الرمز؟ اطلب رمزاً جديداً</button>}
        {mode === 'login' && s.auth.email && app !== 'driver' && <button type="button" className="link-btn" onClick={() => go('forgot')}>نسيت كلمة المرور؟</button>}
        {mode === 'login' && app === 'driver' && <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => go('apply')}>انضم كسائق</button>}
        {['forgot', 'reset', 'apply'].includes(mode) && <button type="button" className="link-btn" onClick={() => go('login')}>العودة للدخول</button>}
        {customer && s.auth.google && phoneApp?.google && window.isSecureContext && <button type="button" className="btn line block" style={{ marginTop: 10 }} data-google-app disabled={busy} onClick={() => run(async () => phoneApp!.google!(await askGoogle(sp.get('next') || '/')))}>المتابعة عبر Google</button>}
        {customer && s.auth.google && !phoneApp && <GoogleButton clientId={s.auth.google} onToken={(idToken) => run(async () => enter(await api<Session>('POST', '/api/auth/google', { idToken, guestToken: guestToken() })))} />}
        {customer && !currentUser() && <button type="button" className="btn line block" style={{ marginTop: 8 }} disabled={busy} onClick={() => run(async () => enter(await api<Session>('POST', '/api/auth/guest')))}>المتابعة كضيف</button>}
        {customer && <button type="button" className="link-btn" onClick={() => nav('/')}>تصفّح دون تسجيل</button>}
      </form>
    </div>
  );
}

/** The secret stays in the app; the browser carries only its fingerprint. */
const GKEY = 'buraq.google';
async function askGoogle(next: string) { const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); const secret = hex(crypto.getRandomValues(new Uint8Array(32))); localStorage.setItem(GKEY, JSON.stringify({ secret, next })); return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)))); }
function googleSecret(): { secret: string; next: string } | null { try { const v = JSON.parse(localStorage.getItem(GKEY) || 'null'); localStorage.removeItem(GKEY); return v; } catch { return null; } }

/** Google's own button; appears only when the server has a Google client id. The token is verified on the server. */
function GoogleButton({ clientId, onToken }: { clientId: string; onToken: (t: string) => void }) {
  const ref = useRef<HTMLDivElement>(null); const cb = useRef(onToken); cb.current = onToken;
  useEffect(() => { const init = () => { const g = (window as any).google?.accounts?.id; if (!g || !ref.current) return; g.initialize({ client_id: clientId, callback: (r: any) => cb.current(r.credential) }); g.renderButton(ref.current, { theme: 'outline', size: 'large', text: 'continue_with', locale: 'ar', width: 300 }); }; if ((window as any).google) return init(); const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = init; document.head.append(s); }, [clientId]);
  return <div ref={ref} style={{ marginTop: 10, display: 'grid', placeItems: 'center', minHeight: 44 }} />;
}
