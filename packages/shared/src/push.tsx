/** Alerts while the app is closed. The browser keeps one address per device; the server sends to it as long as this login is valid. */
import { BellOff, BellRing } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, onSession, storage, token } from './client';
import { useAction } from './components/ui';
import { notify, phoneApp } from './utils';

export type PushState = 'loading' | 'on' | 'off' | 'denied' | 'ios' | 'insecure' | 'unsupported';
let state: PushState = 'loading'; const ls = new Set<() => void>(); const set = (s: PushState) => { state = s; ls.forEach((l) => l()); };
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); const installed = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
async function ready() { for (let i = 0; i < 40; i++) { const r = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL); if (r?.active) return r; await new Promise((ok) => setTimeout(ok, 250)); } throw new Error('التطبيق لم يكتمل تحميله بعد. أعد فتحه وحاول مجدداً'); }
const raw = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => { if (!a) return true; const x = new Uint8Array(a); return x.length === b.length && x.every((v, i) => v === b[i]); };

function limits(): PushState | null {
  if (!window.isSecureContext) return 'insecure'; if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios() && !installed() ? 'ios' : 'unsupported';
  return Notification.permission === 'denied' ? 'denied' : null;
}
/** Gives the server this device's address. Made again when the server's key changed (for example a fresh test database). */
async function register() {
  const reg = await ready(); const key = raw((await api<{ key: string }>('GET', '/api/push/key')).key); let s = await reg.pushManager.getSubscription(); if (s && !same(s.options?.applicationServerKey, key)) { await s.unsubscribe(); s = null; }
  s ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); const j = s.toJSON(); await api('POST', '/api/push/subscribe', { endpoint: j.endpoint, keys: j.keys });
}
let syncing = false;
/** On every start and every sign-in: browsers replace the address now and then, and a new login must take the device over. */
export async function syncPush() {
  const l = limits(); if (l) return set(l); if (!storage.get('push', false) || Notification.permission !== 'granted') return set('off'); if (!token() || syncing) return; syncing = true;
  try { await register(); set('on'); } catch (e: any) { set(e?.offline || e?.status >= 500 ? 'on' : 'off'); } finally { syncing = false; } // no internet right now: the address saved earlier still works
}
async function enable() {
  const l = limits(); if (l) { set(l); return; } const p = await Notification.requestPermission(); if (p !== 'granted') { set(p === 'denied' ? 'denied' : 'off'); throw new Error('لم يُسمح بالإشعارات'); } // asked first: browsers want it straight from the tap
  try { await register(); } catch (e: any) { if (e?.name === 'AbortError' || e?.name === 'NotAllowedError') throw new Error('خدمة التنبيهات غير متاحة في هذا المتصفح الآن. تحقق من الإنترنت أو جرّب Chrome'); throw e; } storage.set('push', true); set('on');
}
async function disable() { storage.set('push', false); set('off'); const s = await (await ready()).pushManager.getSubscription(); if (!s) return; await api('POST', '/api/push/unsubscribe', { endpoint: s.endpoint }).finally(() => s.unsubscribe()); }
const usePushState = () => useSyncExternalStore((l) => { ls.add(l); return () => { ls.delete(l); }; }, () => state);

let wired = false;
/** Once per app: keeps the address fresh and opens the page of a touched alert without reloading. */
export function usePush() {
  const nav = useNavigate();
  useEffect(() => {
    void syncPush(); if (!wired) { wired = true; onSession(() => { setTimeout(() => void syncPush(), 0); }); } const h = (e: MessageEvent) => { if (e.data?.kind === 'open' && typeof e.data.url === 'string') nav(e.data.url); };
    navigator.serviceWorker?.addEventListener('message', h); return () => navigator.serviceWorker?.removeEventListener('message', h);
  }, []); // eslint-disable-line
}

const WHY: Partial<Record<PushState, string>> = {
  denied: 'الإشعارات محظورة لهذا التطبيق. افتح إعدادات الموقع في المتصفح واسمح بالإشعارات، ثم أعد فتح التطبيق.',
  ios: 'على iPhone: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»، وافتح التطبيق من أيقونته لتفعيل التنبيهات.',
  insecure: 'التنبيهات تحتاج عنواناً آمناً (https).', unsupported: 'هذا المتصفح لا يدعم التنبيهات والتطبيق مغلق. استخدم Chrome أو Edge أو Firefox.',
};
/** `prompt`: shown on the work screen only until it is switched on. Without it: the settings card, always there. */
export function PushCard({ text, prompt }: { text: string; prompt?: boolean }) {
  if (phoneApp) return prompt ? null : <PhoneAlerts />; const s = usePushState(); const { run, busy } = useAction(); const [later, setLater] = useState(() => { try { return sessionStorage.getItem('push-later') === '1'; } catch { return false; } });
  if (s === 'loading' || (prompt && (s === 'on' || later))) return null; const hide = () => { try { sessionStorage.setItem('push-later', '1'); } catch { /* */ } setLater(true); };
  return <div className="card push-card" data-push={s}><div className="row" style={{ alignItems: 'flex-start' }}><span className={`push-ic ${s === 'on' ? 'on' : ''}`}>{s === 'on' ? <BellRing size={20} /> : <BellOff size={20} />}</span><div className="grow"><b>{s === 'on' ? 'التنبيهات مفعّلة على هذا الجهاز' : 'التنبيهات متوقفة على هذا الجهاز'}</b><div className="small muted">{s === 'on' ? 'تصلك والتطبيق مغلق أو الشاشة مطفأة، ما دمت مسجّل الدخول.' : WHY[s] ?? text}</div></div></div>
    {(s === 'off' || s === 'on' || prompt) && <div className="row wrap" style={{ marginTop: 10 }}>{s === 'off' && <button className="btn sm" disabled={busy} onClick={() => run(enable, 'فُعّلت التنبيهات')}>تفعيل التنبيهات</button>}{s === 'on' && <><button className="btn sm ghost" disabled={busy} onClick={() => run(() => api('POST', '/api/push/test'), 'أُرسل تنبيه تجريبي')}>جرّب التنبيه</button><button className="btn sm line" disabled={busy} onClick={() => run(disable, 'أُوقفت التنبيهات')}>إيقاف</button></>}{prompt && <button className="btn sm line" onClick={hide}>لاحقاً</button>}</div>}</div>;
}
/** In the Android app the phone itself raises the alert while the app stays open in the background. */
function PhoneAlerts() {
  const allowed = phoneApp!.alertsAllowed(), stays = phoneApp!.background();
  return <div className="card push-card"><div className="row" style={{ alignItems: 'flex-start' }}><span className={`push-ic ${allowed ? 'on' : ''}`}>{allowed ? <BellRing size={20} /> : <BellOff size={20} />}</span><div className="grow"><b>{allowed ? 'تنبيهات الهاتف مسموحة' : 'تنبيهات الهاتف محظورة'}</b><div className="small muted">{!allowed ? 'افتح إعدادات الهاتف ← التطبيقات ← هذا التطبيق ← الإشعارات، واسمح بها.' : stays ? 'يصلك الطلب والشاشة مطفأة ما دام التطبيق يعمل في الخلفية. لا تمسحه من قائمة التطبيقات المفتوحة.' : 'تصلك الأخبار ما دام التطبيق مفتوحاً في الخلفية، وقد يوقفه الهاتف بعد مدة.'}</div></div></div>
    {allowed && <button className="btn sm ghost" style={{ marginTop: 10 }} onClick={() => (phoneApp!.tryAlert ?? phoneApp!.notify).call(phoneApp, 'تنبيه تجريبي', 'تنبيهات هذا الهاتف تعمل')}>جرّب التنبيه</button>}</div>;
}
/** True when the server already alerts this device, so the page need not raise a second notification. */
export const pushOn = () => state === 'on';
