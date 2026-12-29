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
import { seedInitial } from './seed.ts';
import { now } from './util.ts';

export async function start(port = config.port) {
  openDb(); seedInitial(); anchorAudit(); openPush();
  const app = await buildApp();
  await app.listen({ port, host: config.host });
  // partner/driver presence for the monitoring screen; short grace period so a flaky link doesn't spam the feed
  const away = new Map<string, NodeJS.Timeout>();
  attachRealtime(app.server, {
    onConnect: (u) => { run('UPDATE users SET last_seen_at = ? WHERE id = ?', now(), u.id); const t = away.get(u.id); if (t) { clearTimeout(t); away.delete(u.id); return; } if (u.role === 'owner' || u.role === 'driver') emit({ type: 'presence.online', partnerId: u.partnerId, actorId: u.id, payload: { role: u.role, name: u.name } }); },
    onDisconnect: (u) => { if ((u.role !== 'owner' && u.role !== 'driver') || isConnected(u.id)) return; const t = setTimeout(() => { away.delete(u.id); if (!isConnected(u.id)) emit({ type: 'presence.offline', partnerId: u.partnerId, actorId: u.id, payload: { role: u.role, name: u.name } }); }, 10_000); t.unref(); away.set(u.id, t); },
  });
  const copy = () => { try { backupIfDue(); } catch (e) { console.error('backup failed', e); } }; const firstCopy = setTimeout(copy, 60_000); firstCopy.unref(); const daily = setInterval(copy, 3_600_000); daily.unref();
  const purge = setInterval(() => { const old = now() - 30 * 86_400_000; run('DELETE FROM events WHERE at < ?', old); run('DELETE FROM request_keys WHERE at < ?', old); run('DELETE FROM otp_codes WHERE created_at < ?', old); run('DELETE FROM sessions WHERE expires_at < ?', old); run('DELETE FROM notifications WHERE at < ?', now() - 90 * 86_400_000); purgePush(); purgeReceipts(); }, 6 * 3_600_000); purge.unref();
  const mark = setInterval(() => anchorAudit(), 5 * 60_000); mark.unref();
  const remind = setInterval(() => { for (const job of [remindWaiting, watchOrders, endForgottenShifts, dropUnpaid]) try { job(); } catch (e) { console.error(job.name, e); } }, 60_000); remind.unref();
  const stop = async () => { clearInterval(remind); clearTimeout(firstCopy); closePush(); clearInterval(daily); clearInterval(purge); clearInterval(mark); closeRealtime(); await app.close(); anchorAudit(); closeDb(); };
  return { app, stop };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const s = await start();
  console.log(`BURAQ server on http://localhost:${config.port} — db: ${config.dbPath}${config.devOutbox ? ' — DEV OUTBOX ON (test only)' : ''}`);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { s.stop().then(() => process.exit(0)); });
}
