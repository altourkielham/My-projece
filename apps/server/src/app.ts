import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import compress from '@fastify/compress';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { config } from './config.ts';
import { audit } from './audit.ts';
import { actorOf, authenticateToken, type AuthUser } from './auth.ts';
import { APKS, atDesk, notHere, notHerePage } from './desk.ts';
import { HttpError, forbidden } from './util.ts';
import { shield, spend } from './shield.ts';
import { registerAuth } from './routes/auth.ts';
import { registerPublic } from './routes/public.ts';
import { registerCustomer } from './routes/customer.ts';
import { registerPartner } from './routes/partner.ts';
import { registerAdmin } from './routes/admin.ts';
import { registerAdminOps } from './routes/adminOps.ts';
import { registerDriver } from './routes/driver.ts';
import { registerPush } from './routes/push.ts';

declare module 'fastify' { interface FastifyRequest { user: AuthUser | null } }

export async function buildApp() {
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024, requestTimeout: 300_000, trustProxy: process.env.TRUST_PROXY || 'loopback' });
  await app.register(cors, { origin: !config.corsOrigins.length ? false : config.corsOrigins.includes('*') ? true : config.corsOrigins, allowedHeaders: ['content-type', 'authorization', 'idempotency-key', 'x-preview-token', 'x-app'], methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] });
  await app.register(compress, { encodings: ['gzip'], threshold: 1024, zlibOptions: { level: 5 } }); // matters on 2G/3G
  await app.register(fastifyStatic, { root: config.uploadsDir, prefix: '/uploads/', decorateReply: false, maxAge: '7d', immutable: true });

  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    const h = req.headers.authorization;
    req.user = h?.startsWith('Bearer ') ? authenticateToken(h.slice(7)) : null;
  });
  shield(app);
  app.addHook('onRequest', async (req, reply) => { // everything of the admin app, with or without a valid session
    let path = req.url.split('?')[0]; try { path = decodeURIComponent(path); } catch { /* not a real address: no route matches it either */ } const page = /^\/+admin(\/|$)/i.test(path);
    if ((!page && req.user?.role !== 'admin' && !/^\/+api\/+admin(\/|$)/i.test(path)) || atDesk(req.raw)) return;
    if (page) return reply.status(403).header('cache-control', 'no-store').type('text/html; charset=utf-8').send(notHerePage());
    const who = req.user; req.user = null; if (spend(`desk:${req.ip}`, 1, 10 * 60_000).first) audit(actorOf(who, req.ip), { action: 'access.denied', entity: 'route', entityId: `${req.method} ${path}`, result: 'denied', detail: 'لوحة المدير من جهاز آخر' }); throw notHere();
  });

  app.setErrorHandler((err: any, req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof HttpError) {
      if (err.status === 403 && req.user) audit(actorOf(req.user, req.ip), { action: 'access.denied', entity: 'route', entityId: `${req.method} ${req.url.split('?')[0]}`, result: 'denied', detail: err.code });
      return reply.status(err.status).send({ ok: false, code: err.code, message: err.message, ...(err.extra ?? {}) });
    }
    if (err instanceof ZodError) return reply.status(400).send({ ok: false, code: 'VALIDATION', message: 'بيانات غير صالحة', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    if (/UNIQUE constraint failed/.test(err?.message ?? '')) { // two identical requests at the same instant: the second gets a clear answer, not a server error
      const [code, message] = /users\.email/.test(err.message) ? ['EMAIL_EXISTS', 'البريد مسجل مسبقاً'] : /users\.phone/.test(err.message) ? ['PHONE_EXISTS', 'الرقم مسجل مسبقاً'] : ['ALREADY_EXISTS', 'مسجل مسبقاً'];
      return reply.status(409).send({ ok: false, code, message });
    }
    if (err.statusCode === 413) return reply.status(413).send({ ok: false, code: 'TOO_LARGE', message: 'الملف كبير جداً' });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ ok: false, code: err.code || 'BAD_REQUEST', message: err.message });
    console.error('[server error]', req.method, req.url, err);
    audit(actorOf(req.user, req.ip), { action: 'system.error', entity: 'route', entityId: `${req.method} ${req.url.split('?')[0]}`, result: 'error', detail: String(err?.message ?? err).slice(0, 200) });
    return reply.status(500).send({ ok: false, code: 'INTERNAL', message: 'حدث خطأ في الخادم' });
  });
  await hostApps(app);
  app.get('/apk/:file', async (req, reply) => { // a phone scans the code in the admin app and gets its app from this computer
    const f = String((req.params as any).file); if (!APKS.some((a) => f === `buraq-${a}.apk`) || !existsSync(join(config.apkDir, f))) throw new HttpError(404, 'NOT_FOUND', 'غير موجود');
    return reply.header('content-type', 'application/vnd.android.package-archive').header('content-disposition', `attachment; filename="${f}"`).header('content-length', statSync(join(config.apkDir, f)).size).send(createReadStream(join(config.apkDir, f)));
  });

  registerAuth(app); registerPublic(app); registerCustomer(app); registerPartner(app); registerAdmin(app); registerAdminOps(app); registerDriver(app); registerPush(app);
  return app;
}

/** Serves the built apps from the same port: / (customer), /partner/, /driver/, /admin/. Unknown page addresses fall back to that app's index.html. */
async function hostApps(app: any) {
  const pages: [string, () => string][] = [];
  for (const name of ['partner', 'driver', 'admin', 'customer']) {
    const root = join(config.appsDir, name, 'dist'); if (!existsSync(join(root, 'index.html'))) continue; const prefix = name === 'customer' ? '/' : `/${name}/`;
    await app.register(fastifyStatic, { root, prefix, decorateReply: false, index: false, preCompressed: true, setHeaders: (reply: any, path: string) => { reply.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'); } });
    const file = join(root, 'index.html'); let at = 0, html = ''; // re-read after a rebuild: a new release needs no restart
    pages.push([prefix, () => { try { const m = statSync(file).mtimeMs; if (m !== at) { html = readFileSync(file, 'utf8'); at = m; } } catch { /* mid-build: keep the last good page */ } return html; }]);
    app.get(prefix, (_: FastifyRequest, reply: FastifyReply) => reply.header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(pages.find(([p]) => p === prefix)![1]()));
  }
  app.setNotFoundHandler((req: FastifyRequest, reply: FastifyReply) => {
    const path = req.url.split('?')[0]; const page = req.method === 'GET' && !/^\/(api|uploads|ws)(\/|$)/.test(path) && !/\.[a-z0-9]{2,12}$/i.test(path) ? pages.find(([p]) => `${path}/`.startsWith(p)) : undefined;
    if (!page) return reply.status(404).send({ ok: false, code: 'NOT_FOUND', message: 'غير موجود' });
    if (`${path}/` === page[0]) return reply.redirect(page[0] + req.url.slice(path.length), 302); // "/partner" is outside the app's own scope
    return reply.header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(page[1]());
  });
}

// ---- guards ----
export const needAuth = (...roles: AuthUser['role'][]) => async (req: FastifyRequest) => {
  if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'سجّل الدخول أولاً');
  if (roles.length && !roles.includes(req.user.role)) throw forbidden('WRONG_ROLE');
};
/** Server-side permission gate: super admin passes; every other admin needs the explicit switch. */
export const needPerm = (...keys: string[]) => async (req: FastifyRequest) => {
  if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'سجّل الدخول أولاً');
  if (req.user.role !== 'admin') throw forbidden('WRONG_ROLE');
  if (req.user.isSuper) return;
  if (!keys.some((k) => req.user!.permissions[k])) throw forbidden('PERMISSION_DENIED', 'ليست لديك صلاحية لهذا الإجراء');
};
export const ip = (req: FastifyRequest) => req.ip;
