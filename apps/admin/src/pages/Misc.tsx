import { useState } from 'react';
import { Chat } from '@shared/components/Chat';
import { Empty, Field, ImageUpload, Tabs, Toggle, useToast } from '@shared/components/ui';
import { A, useDB } from '@shared/store';
import type { Complaint, Role } from '@shared/types';
import { fmtDate, timeAgo } from '@shared/utils';
import { OffersManager } from '@shared/components/forms';

export function AdminOffers() {
  return <><h2 style={{ marginBottom: 4 }}>العروض والكوبونات العامة</h2><p className="muted small" style={{ marginTop: 0 }}>تظهر في الصفحة الرئيسية لكل العملاء.</p><OffersManager restaurantId={null} /></>;
}

export function AdminNotifications() {
  const db = useDB(); const toast = useToast();
  const [f, setF] = useState<{ title: string; body: string; to: Role | 'all'; rid: string }>({ title: '', body: '', to: 'customer', rid: '' });
  const sent = db.notifications.filter((n) => n.toUserId === null).slice(0, 30);
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', alignItems: 'start' }}>
      <div className="card"><h3 style={{ marginBottom: 10 }}>إرسال إشعار</h3>
        <Field label="المستلمون"><select className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value as Role | 'all' })}><option value="customer">كل العملاء</option><option value="owner">أصحاب المطاعم</option><option value="all">الجميع</option></select></Field>
        {f.to === 'owner' && <Field label="مطعم محدد (اختياري)"><select className="input" value={f.rid} onChange={(e) => setF({ ...f, rid: e.target.value })}><option value="">كل المطاعم</option>{db.restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>}
        <Field label="العنوان"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="النص"><textarea className="input" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <button className="btn block" onClick={() => { if (!f.title.trim()) return toast('العنوان مطلوب', 'bad'); A.sendNotification(f.title, f.body, f.to, f.to === 'owner' && f.rid ? f.rid : null); setF({ ...f, title: '', body: '' }); toast('تم الإرسال', 'ok'); }}>إرسال</button></div>
      <div className="col"><h3>المرسَلة مؤخراً</h3>{sent.map((n) => <div key={n.id} className="card flat"><b>{n.title}</b><div className="small">{n.body}</div><div className="hint">{timeAgo(n.at)} • {n.toRole}</div></div>)}{!sent.length && <Empty text="لا توجد إشعارات" />}</div>
    </div>
  );
}

export function AdminComplaints() {
  const db = useDB(); const toast = useToast();
  const [sel, setSel] = useState<Complaint | null>(null); const [reply, setReply] = useState('');
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>الشكاوى</h2>
      <div className="col">{db.complaints.map((c) => <div key={c.id} className="card flat">
        <div className="row between"><b>{c.subject}</b><span className={`badge ${c.status === 'resolved' ? 'ok' : c.status === 'open' ? 'bad' : 'warn'}`}>{{ open: 'مفتوحة', in_progress: 'قيد المعالجة', resolved: 'تم الحل' }[c.status]}</span></div>
        <div className="muted small">{c.customerName} • {c.orderNumber || 'بدون طلب'} • {fmtDate(c.at)}</div><p style={{ margin: '6px 0' }}>{c.body}</p>
        {sel?.id === c.id ? <div className="col"><textarea className="input" placeholder="رد الإدارة" value={reply} onChange={(e) => setReply(e.target.value)} /><div className="row wrap"><button className="btn sm" onClick={() => { A.updateComplaint(c.id, 'in_progress', reply); setSel(null); }}>قيد المعالجة</button><button className="btn sm ok" onClick={() => { A.updateComplaint(c.id, 'resolved', reply); setSel(null); toast('تم', 'ok'); }}>تم الحل</button></div></div>
          : <button className="btn sm ghost" onClick={() => { setSel(c); setReply(c.reply); }}>معالجة / رد</button>}
        {c.reply && sel?.id !== c.id && <div className="small" style={{ marginTop: 6 }}>الرد: {c.reply}</div>}
      </div>)}{!db.complaints.length && <Empty text="لا توجد شكاوى" />}</div>
    </>
  );
}

export function AdminMessages() {
  const db = useDB();
  const threads = [...new Set(db.messages.map((m) => m.thread))];
  for (const r of db.restaurants) if (!threads.includes(`rest:${r.id}`)) threads.push(`rest:${r.id}`);
  const [t, setT] = useState(threads[0] || '');
  const label = (th: string) => th.startsWith('rest:') ? `🍽️ ${db.restaurants.find((r) => r.id === th.slice(5))?.name || th}` : `👤 ${db.users.find((u) => u.id === th.slice(5))?.name || th}`;
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>المحادثات</h2>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(180px,260px) 1fr', alignItems: 'start' }}>
        <div className="col">{threads.map((x) => <button key={x} className={`chip ${t === x ? 'on' : ''}`} style={{ textAlign: 'start', borderRadius: 14 }} onClick={() => setT(x)}>{label(x)}</button>)}</div>
        <div className="card">{t ? <Chat thread={t} me="admin" /> : <Empty text="اختر محادثة" />}</div>
      </div>
    </>
  );
}

export function AdminAudit() {
  const db = useDB(); const [q, setQ] = useState('');
  const list = db.audit.filter((a) => !q || [a.actor, a.action, a.target, a.details].some((x) => x.includes(q))).slice(0, 300);
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>سجل العمليات والتعديلات</h2>
      <input className="input" style={{ maxWidth: 320, marginBottom: 12 }} placeholder="بحث في السجل" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="tbl-wrap"><table><thead><tr><th>الوقت</th><th>المنفِّذ</th><th>العملية</th><th>الهدف</th><th>تفاصيل</th></tr></thead><tbody>
        {list.map((a) => <tr key={a.id}><td>{fmtDate(a.at)}</td><td>{a.actor} <span className="badge">{a.role}</span></td><td>{a.action}</td><td>{a.target}</td><td>{a.details}</td></tr>)}
        {!list.length && <tr><td colSpan={5} className="muted center">لا يوجد سجل</td></tr>}
      </tbody></table></div>
    </>
  );
}

export function AdminSettings() {
  const db = useDB(); const toast = useToast(); const s = db.settings;
  const [f, setF] = useState(s);
  const [tab, setTab] = useState<'brand' | 'services' | 'orders' | 'dev'>('brand');
  return (
    <div style={{ maxWidth: 680 }}>
      <h2 style={{ marginBottom: 12 }}>إعدادات المنصة</h2>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'brand', label: 'الهوية والعملة' }, { id: 'services', label: 'الأقسام الرئيسية' }, { id: 'orders', label: 'قواعد الطلبات' }, { id: 'dev', label: 'أدوات التطوير' }]} />
      {tab === 'brand' && <div className="card">
        <Field label="اسم المنصة"><input className="input" value={f.platformName} onChange={(e) => setF({ ...f, platformName: e.target.value })} /></Field>
        <Field label="الجملة الدعائية (تظهر في شاشة البداية)"><input className="input" value={f.tagline} onChange={(e) => setF({ ...f, tagline: e.target.value })} placeholder="اطلب أي شيء… يصلك كالبرق" /></Field>
        <Field label="شعار المنصة"><ImageUpload value={f.platformLogo} onChange={(v) => setF({ ...f, platformLogo: v })} ratio="1/1" max={512} /></Field>
        <Field label="اللون الرئيسي للمنصة"><input className="input" type="color" value={f.brandColor} onChange={(e) => setF({ ...f, brandColor: e.target.value })} /></Field>
        <div className="grid g2"><Field label="رمز العملة (ISO)"><input className="input" dir="ltr" value={f.currencyCode} onChange={(e) => setF({ ...f, currencyCode: e.target.value })} /></Field><Field label="رمز العرض"><input className="input" value={f.currencySymbol} onChange={(e) => setF({ ...f, currencySymbol: e.target.value })} /></Field></div>
        <div className="grid g2"><Field label="هاتف الدعم"><input className="input" dir="ltr" value={f.supportPhone} onChange={(e) => setF({ ...f, supportPhone: e.target.value })} /></Field><Field label="بريد الدعم"><input className="input" dir="ltr" value={f.supportEmail} onChange={(e) => setF({ ...f, supportEmail: e.target.value })} /></Field></div>
        <button className="btn block" onClick={() => { A.updateSettings(f); toast('تم الحفظ', 'ok'); }}>حفظ</button></div>}
      {tab === 'services' && <div className="card col">
        <p className="muted small" style={{ margin: 0 }}>الأقسام التي تظهر في أعلى الواجهة الرئيسية للعميل. القسم غير المفعّل يظهر بشارة «قريباً».</p>
        {s.services.map((t, i) => (
          <div key={t.id} className="row wrap">
            <input className="input grow" value={t.name} onChange={(e) => A.updateSettings({ services: s.services.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })} />
            <select className="input" style={{ maxWidth: 120 }} title="نوع الشركاء" value={t.kind} onChange={(e) => A.updateSettings({ services: s.services.map((x, k) => (k === i ? { ...x, kind: e.target.value as typeof t.kind } : x)) })}>
              {Object.entries({ restaurant: 'مطاعم', store: 'متاجر', grocery: 'بقاليات', pharmacy: 'صيدليات', beauty: 'جمال وصحة', clothes: 'ملابس' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className="input" style={{ maxWidth: 110 }} title="الأيقونة" value={t.icon} onChange={(e) => A.updateSettings({ services: s.services.map((x, k) => (k === i ? { ...x, icon: e.target.value as typeof t.icon } : x)) })}>
              {Object.entries({ restaurants: 'مطعم', stores: 'متجر', market: 'سلة', pharmacy: 'دواء', beauty: 'جمال', clothes: 'ملابس', gifts: 'هدية', sweets: 'حلويات', cafe: 'مقهى' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <div style={{ width: 64 }}><ImageUpload value={t.image || ''} onChange={(v) => A.updateSettings({ services: s.services.map((x, k) => (k === i ? { ...x, image: v } : x)) })} ratio="1/1" max={560} label="صورة" /></div>
            <span className="small">{t.active ? 'مفعّل' : 'قريباً'}</span><Toggle on={t.active} onChange={(v) => A.updateSettings({ services: s.services.map((x, k) => (k === i ? { ...x, active: v } : x)) })} label="تفعيل" />
            <button className="icon-btn" aria-label="حذف" onClick={() => window.confirm('حذف القسم؟') && A.updateSettings({ services: s.services.filter((_, k) => k !== i) })}>✕</button>
          </div>
        ))}
        <button className="btn ghost" onClick={() => A.updateSettings({ services: [...s.services, { id: `svc_${Date.now()}`, name: 'قسم جديد', kind: 'store', icon: 'stores', active: false }] })}>+ إضافة قسم</button>
      </div>}
      {tab === 'orders' && <div className="card col">
        <div className="row between"><div><b>إرسال الطلبات تلقائياً إلى المطعم</b><div className="hint">{s.autoSendOrders ? 'مفعّل: يصل الطلب للمطعم فور تسجيله مركزياً.' : 'معطّل: يبقى الطلب «بانتظار موافقة المدير» حتى تعتمده يدوياً.'}</div></div><Toggle on={s.autoSendOrders} onChange={(v) => A.updateSettings({ autoSendOrders: v })} label="إرسال تلقائي" /></div><hr />
        <div className="grid g2">
          <Field label="مهلة إلغاء العميل للطلب (دقائق)" hint="0 = غير مسموح"><input className="input" type="number" min={0} value={f.cancelWindowMinutes} onChange={(e) => setF({ ...f, cancelWindowMinutes: Math.max(0, +e.target.value) })} /></Field>
          <Field label="مهلة إضافة أصناف للطلب (دقائق)" hint="0 = غير مسموح"><input className="input" type="number" min={0} value={f.editWindowMinutes} onChange={(e) => setF({ ...f, editWindowMinutes: Math.max(0, +e.target.value) })} /></Field>
        </div>
        <div className="row between"><div><b>السماح بالإلغاء بعد قبول المطعم</b><div className="hint">داخل المهلة نفسها. الإضافة تبقى قبل القبول فقط.</div></div><Toggle on={s.cancelAfterAccept} onChange={(v) => A.updateSettings({ cancelAfterAccept: v })} label="إلغاء بعد القبول" /></div><hr />
        <Field label="أجور التوصيل الافتراضية (عند عدم تحديدها للمطعم)"><input className="input" type="number" min={0} value={f.defaultDeliveryFee} onChange={(e) => setF({ ...f, defaultDeliveryFee: +e.target.value })} /></Field>
        <button className="btn" onClick={() => { A.updateSettings({ defaultDeliveryFee: f.defaultDeliveryFee, cancelWindowMinutes: f.cancelWindowMinutes, editWindowMinutes: f.editWindowMinutes }); toast('تم الحفظ', 'ok'); }}>حفظ القواعد</button><hr />
        <div className="row between"><div><b>إيقاف استقبال الطلبات مؤقتاً</b><div className="hint">للصيانة أو الطوارئ: يظهر تنبيه للعملاء ولا يمكنهم إرسال طلبات.</div></div><Toggle on={s.ordersPaused} onChange={(v) => A.updateSettings({ ordersPaused: v })} label="إيقاف الطلبات" /></div>
        <Field label="رسالة الإيقاف"><input className="input" value={f.pauseMessage} onChange={(e) => setF({ ...f, pauseMessage: e.target.value })} onBlur={() => A.updateSettings({ pauseMessage: f.pauseMessage })} /></Field>
        <p className="hint">في كل الحالات يُسجَّل الطلب أولاً في النظام المركزي ويظهر لك فوراً، ولا يستطيع صاحب المطعم حذفه.</p></div>}
      {tab === 'dev' && <div className="card col"><p className="muted small" style={{ margin: 0 }}>هذه الأدوات للنسخة التجريبية فقط. البيانات محفوظة في متصفحك (localStorage) إلى أن يُربط الخادم الحقيقي.</p>
        {db.restaurants.map((r) => <button key={r.id} className="btn ghost" onClick={() => { A.loadSampleProducts(r.id); toast('أُضيفت وجبات تجريبية موسومة «(تجريبي)»', 'ok'); }}>تحميل وجبات تجريبية: {r.name}</button>)}
        <button className="btn ghost" onClick={() => { A.loadSampleOrders(); toast('أُضيفت طلبات تجريبية', 'ok'); }}>تحميل طلبات وعميل تجريبي (يحتاج وجبات تجريبية أو يضيفها تلقائياً)</button>
        <button className="btn ghost" onClick={() => { A.loadSampleVendors(); toast('أُضيف متجر وملابس وصيدلية وجمال تجريبية', 'ok'); }}>تحميل متجر وملابس وصيدلية وجمال تجريبية</button>
        <button className="btn danger" onClick={() => window.confirm('حذف كل البيانات وإعادة التهيئة؟') && A.resetAll()}>إعادة ضبط كل البيانات</button></div>}
    </div>
  );
}
