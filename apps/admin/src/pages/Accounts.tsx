import { Bike, Building2, ChevronLeft, Copy, ShoppingBag, Smartphone, UserCog, Users, WifiOff } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@shared/client';
import { Empty, Logo, QueryState, useToast } from '@shared/components/ui';
import type { Partner } from '@shared/types';
import { useCan } from '../perms';

/** One place to start from; each choice opens the form of its own page. */
export function AccountsPage() {
  const can = useCan(); const q = useQuery<{ partners: Partner[] }>(can('stores') ? '/api/admin/partners?limit=500' : null, { on: ['public.catalog'] }); const bare = q.data?.partners.filter((p) => !p.owner && p.status !== 'suspended') ?? [];
  const kinds = [can('stores') && { to: '/partners?new=1', icon: <Building2 size={26} />, t: 'متجر وصاحبه', s: 'المتجر وحساب صاحبه معاً. يدخل من تطبيق المتجر في هاتفه.' }, can('drivers') && { to: '/drivers?new=1', icon: <Bike size={26} />, t: 'سائق', s: 'يدخل برقم هاتفه من تطبيق السائق.' }, can('customers') && { to: '/customers?new=1', icon: <Users size={26} />, t: 'زبون', s: 'لمن يطلب منك تسجيله. غيره يسجّل نفسه من التطبيق.' }, can('add_admins') && { to: '/admins?new=1', icon: <UserCog size={26} />, t: 'مدير مساعد', s: 'تختار ما يحق له، ويدخل من هذا اللابتوب.' }].filter(Boolean) as { to: string; icon: React.ReactNode; t: string; s: string }[];
  return <><h2 style={{ marginBottom: 4 }}>إضافة حساب</h2><p className="muted small" style={{ marginBottom: 14 }}>اختر النوع. الحسابات كلها تُنشأ وتُعدّل من هنا.</p>
    <div className="grid g2">{kinds.map((k) => <Link key={k.to} to={k.to} className="card row acc-kind" data-new={k.to}><span className="push-ic">{k.icon}</span><span className="grow"><b>{k.t}</b><span className="small muted" style={{ display: 'block' }}>{k.s}</span></span><ChevronLeft size={20} /></Link>)}</div>
    {bare.length > 0 && <><h3 style={{ margin: '22px 0 10px' }}>متاجر بلا حساب لصاحبها</h3><div className="grid g2">{bare.map((p) => <Link key={p.id} to={`/partners/${p.id}?tab=owner`} className="card flat row" data-bare={p.name}><Logo src={p.logo} name={p.name} color={p.color} /><b className="grow">{p.name}</b><span className="btn sm">إنشاء حساب</span></Link>)}</div></>}</>;
}

function Qr({ text }: { text: string }) {
  const d = useMemo(() => { const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let p = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) p += `M${x + 4} ${y + 4}h1v1h-1z`; return { n: n + 8, p }; }, [text]);
  return <svg className="qr" viewBox={`0 0 ${d.n} ${d.n}`} role="img" aria-label="رمز للمسح بكاميرا الهاتف" shapeRendering="crispEdges"><rect width={d.n} height={d.n} fill="#fff" /><path d={d.p} fill="#000" /></svg>;
}
const PHONE = { customer: { t: 'تطبيق الزبون', s: 'لكل من يطلب', path: '/', icon: <ShoppingBag size={20} /> }, partner: { t: 'تطبيق المتجر', s: 'لصاحب المتجر', path: '/partner/', icon: <Building2 size={20} /> }, driver: { t: 'تطبيق السائق', s: 'لمن يوصّل', path: '/driver/', icon: <Bike size={20} /> } } as const;
export function PhonesPage() {
  const q = useQuery<{ here: boolean; addresses: string[]; apps: { id: keyof typeof PHONE; url: string; size: number }[] }>('/api/admin/phones', { poll: 20_000 }); const [pick, setPick] = useState(''); const [apple, setApple] = useState(false); const toast = useToast();
  if (!q.data) return <QueryState q={q} />; const { addresses, apps, here } = q.data; const at = addresses.includes(pick) ? pick : addresses[0]; const list = apple ? (Object.keys(PHONE) as (keyof typeof PHONE)[]).map((id) => ({ id, url: PHONE[id].path, size: 0 })) : apps;
  return <><h2 style={{ marginBottom: 4 }}>تطبيقات الهاتف</h2><p className="muted small" style={{ marginBottom: 14 }}>الزبون والمتجر والسائق من الهاتف. لوحة المدير من هذا اللابتوب فقط.</p>
    {!at ? <Empty icon={<WifiOff size={36} />} text="اللابتوب غير متصل بشبكة. صِله بالـ Wi-Fi ثم انتظر لحظة." /> : <>
      <div className="card" style={{ marginBottom: 14 }}><ol className="steps"><li>صِل الهاتف بشبكة الـ Wi-Fi نفسها التي عليها اللابتوب، وأبقِ اللابتوب مفتوحاً.</li><li>افتح كاميرا الهاتف ووجّهها إلى رمز التطبيق، ثم افتح الرابط.</li>{apple ? <li>يفتح التطبيق في Safari. من زر المشاركة اختر «إضافة إلى الشاشة الرئيسية».</li> : <><li>ثبّت الملف الذي نزل، واسمح بالتثبيت إن سألك الهاتف.</li><li>افتح التطبيق واضغط «ابحث عن الخادم».</li></>}</ol>
        <div className="row wrap" style={{ marginTop: 12 }}><button className={`chip ${apple ? '' : 'on'}`} onClick={() => setApple(false)}>أندرويد</button><button className={`chip ${apple ? 'on' : ''}`} onClick={() => setApple(true)}>آيفون</button><span className="grow" /><span className="small muted">عنوان الخادم</span><b dir="ltr" data-address>{at}</b><button className="icon-btn" aria-label="نسخ العنوان" onClick={() => navigator.clipboard?.writeText(at).then(() => toast('نُسخ العنوان', 'ok'), () => toast('تعذّر النسخ'))}><Copy size={16} /></button></div>
        {here && <p className="small muted" style={{ marginTop: 10 }}>إن لم يفتح الرابط على الهاتف: حين يسألك ويندوز عن السماح لبرنامج Node.js بالشبكة اختر «السماح».</p>}
        {addresses.length > 1 && <div className="row wrap" style={{ marginTop: 10 }}><span className="small muted">أو جرّب عنواناً آخر:</span>{addresses.map((a) => <button key={a} className={`chip ${a === at ? 'on' : ''}`} dir="ltr" onClick={() => setPick(a)}>{a.replace('http://', '')}</button>)}</div>}</div>
      {list.length ? <div className="grid g3">{list.map((a) => <div key={a.id} className="card qr-card" data-app={a.id}><div className="row"><span className="push-ic">{PHONE[a.id].icon}</span><div><b>{PHONE[a.id].t}</b><div className="small muted">{PHONE[a.id].s}</div></div></div><Qr text={at + a.url} />{a.size > 0 && <div className="small muted">الحجم {(a.size / 1048576).toFixed(1)} ميغابايت</div>}</div>)}</div> : <Empty icon={<Smartphone size={36} />} text="ملفات التطبيقات غير موجودة على هذا الخادم" />}</>}</>;
}
