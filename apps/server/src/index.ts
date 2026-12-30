import { exec } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { anchorAudit } from './audit.ts';
import { config } from './config.ts';
import { closeDb, openDb, run } from './db.ts';
import { attachRealtime, closeRealtime, emit, isConnected } from './realtime.ts';
import { backupIfDue } from './lib/backup.ts';
import { closePush, openPush, purgePush, remindWaiting } from './lib/push.ts';
import { dropUnpaid, purgeReceipts } from './lib/payments.ts';
import { endForgottenShifts, watchOrders } from './lib/watch.ts';
import { expirePoints } from './lib/rewards.ts';
import { seedInitial } from './seed.ts';
import { ensureOwner } from './owner.ts';
import { now } from './util.ts';

export async function start(port = config.port) {
  openDb(); seedInitial(); const owner = await ensureOwner(); anchorAudit(); openPush();
  const app = await buildApp();
  await app.listen({ port, host: config.host });
  // partner/driver presence for the monitoring screen; short grace period so a flaky link doesn't spam the feed
  const away = new Map<string, NodeJS.Timeout>();
  attachRealtime(app.server, {
    onConnect: (u) => { run('UPDATE users SET last_seen_at = ? WHERE id = ?', now(), u.id); const t = away.get(u.id); if (t) { clearTimeout(t); away.delete(u.id); return; } if (u.role === 'owner' || u.role === 'driver') emit({ type: 'presence.online', partnerId: u.partnerId, actorId: u.id, payload: { role: u.role, name: u.name } }); },
    onDisconnect: (u) => { if ((u.role !== 'owner' && u.role !== 'driver') || isConnected(u.id)) return; const t = setTimeout(() => { away.delete(u.id); if (!isConnected(u.id)) emit({ type: 'presence.offline', partnerId: u.partnerId, actorId: u.id, payload: { role: u.role, name: u.name } }); }, 10_000); t.unref(); away.set(u.id, t); },
  });
  const copy = () => { try { backupIfDue(); } catch (e) { console.error('backup failed', e); } }; const firstCopy = setTimeout(copy, 60_000); firstCopy.unref(); const daily = setInterval(copy, 3_600_000); daily.unref();
  const purge = setInterval(() => { const old = now() - 30 * 86_400_000; run('DELETE FROM events WHERE at < ?', old); run('DELETE FROM request_keys WHERE at < ?', old); run('DELETE FROM otp_codes WHERE created_at < ?', old); run('DELETE FROM sessions WHERE expires_at < ?', old); run('DELETE FROM notifications WHERE at < ?', now() - 90 * 86_400_000); purgePush(); purgeReceipts(); expirePoints(); }, 6 * 3_600_000); purge.unref();
  const mark = setInterval(() => anchorAudit(), 5 * 60_000); mark.unref();
  const remind = setInterval(() => { for (const job of [remindWaiting, watchOrders, endForgottenShifts, dropUnpaid]) try { job(); } catch (e) { console.error(job.name, e); } }, 60_000); remind.unref();
  const stop = async () => { clearInterval(remind); clearTimeout(firstCopy); closePush(); clearInterval(daily); clearInterval(purge); clearInterval(mark); closeRealtime(); await app.close(); anchorAudit(); closeDb(); };
  return { app, stop, owner };
}
/** Addresses other devices on the same Wi-Fi can use. */
export const lanUrls = (port = config.port) => Object.entries(networkInterfaces()).filter(([n]) => !/docker|veth|br-|vEthernet|VirtualBox|VMware|utun/i.test(n)).flatMap(([, a]) => a ?? []).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => `http://${a.address}:${port}`);
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.umask(0o077); // the database, photos of transfers and backups are readable by this account only
  const s = await start().catch((e) => { if (e?.code === 'EADDRINUSE') { console.error(`\n  المنفذ ${config.port} مشغول: براق يعمل في نافذة أخرى. أغلقها ثم أعد المحاولة.\n`); process.exit(1); } throw e; }); const u = `http://localhost:${config.port}`; const lan = config.env === 'production' ? [] : lanUrls();
  console.log(`\n  براق يعمل${config.devOutbox ? ' — DEV OUTBOX ON (test only)' : ''}\n  المدير   ${u}/admin/\n  الزبون   ${u}/\n  المتجر   ${u}/partner/\n  السائق   ${u}/driver/\n${lan.length ? `\n  من الهاتف (على شبكة Wi-Fi نفسها): ${lan.join('  أو  ')}\n` : ''}\n  البيانات محفوظة في: ${config.dbPath}\n${{ exists: '', reset: '  أُعيد ضبط دخول المالك من ملفك الخاص. ادخل الآن ثم احذف الملف.\n', created: '  أُنشئ حساب المالك من ملفك الخاص. احذف الملف الآن، فلم تعد هناك حاجة إليه.\n', missing: '  لا يوجد حساب مالك بعد. ضع ملفك الخاص buraq-owner في هذا المجلد أو في مجلد التنزيلات ثم أعد التشغيل.\n' }[s.owner]}  للإيقاف: Ctrl+C\n`);
  if (process.env.BURAQ_OPEN === '1' && process.platform === 'win32') exec(`start "" ${u}/admin/`);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { s.stop().then(() => process.exit(0)); });
}
