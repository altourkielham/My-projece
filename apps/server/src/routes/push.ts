import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { needAuth } from '../app.ts';
import { devicesOf, payload, pushKeys, send, subscribe, unsubscribe, type PushMessage } from '../lib/push.ts';
import { HttpError, conflict, now } from '../util.ts';

/** Alerts that arrive while the app is closed. The same for the four apps: each device follows the account signed in on it. */
export function registerPush(app: FastifyInstance) {
  const auth = { preHandler: needAuth() }; const sid = (r: FastifyRequest) => r.user!.sessionId as string; const lastTest = new Map<string, number>();
  app.get('/api/push/key', auth, async () => ({ ok: true, key: pushKeys().publicKey }));
  app.post('/api/push/subscribe', auth, async (req) => {
    const b = z.object({ endpoint: z.string().max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }).parse(req.body);
    subscribe(req.user!.id, sid(req), { endpoint: b.endpoint, ...b.keys }); return { ok: true };
  });
  app.post('/api/push/unsubscribe', auth, async (req) => { unsubscribe(req.user!.id, z.object({ endpoint: z.string().max(1000) }).parse(req.body).endpoint); return { ok: true }; });
  /** Sends one to this device and says what the push service really answered. */
  app.post('/api/push/test', auth, async (req) => {
    const id = sid(req); const t = now(); if (t - (lastTest.get(id) ?? 0) < 3000) throw new HttpError(429, 'TOO_FAST', 'انتظر لحظات ثم أعد المحاولة'); if (lastTest.size > 5000) lastTest.clear(); lastTest.set(id, t);
    const subs = devicesOf.session(id); if (!subs.length) throw conflict('NO_DEVICE', 'التنبيهات غير مفعّلة على هذا الجهاز');
    const m: PushMessage = { title: 'التنبيهات تعمل', body: 'ستصلك هكذا والتطبيق مغلق', tag: 'test', url: '/', urgent: false, ttl: 60 }; const r = await Promise.all(subs.map((s) => send(s, payload(m), m)));
    if (!r.includes('sent')) throw new HttpError(502, 'PUSH_FAILED', 'لم تستجب خدمة التنبيهات. تحقق من إنترنت الخادم ثم أعد المحاولة'); return { ok: true };
  });
}
