/** The admin app belongs to one computer: the one Buraq runs on. Phones and every other device are refused by the server itself, whatever they send.
 *  On a rented server (production) there is no such computer in front of anybody, so there any computer may be used and only phones are turned away. */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { config } from './config.ts';
import { HttpError, now } from './util.ts';

const LOOP = /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/;
/** Set by tunnels and proxies: the call only looks local. */
const PASSED_ON = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'cf-ray', 'true-client-ip'];
type Req = Pick<IncomingMessage, 'headers' | 'socket'>;
/** Typed on this very computer. The host name matters too: a web page elsewhere can point its own name at 127.0.0.1. */
export function local(req: Req) {
  const host = String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
  return LOOP.test(req.socket.remoteAddress ?? '') && ['localhost', '127.0.0.1', '[::1]'].includes(host) && !PASSED_ON.some((h) => req.headers[h]);
}
const phone = (req: Req) => /Android|iPhone|iPad|iPod|Mobile/i.test(String(req.headers['user-agent'] ?? '')) || req.headers['sec-ch-ua-mobile'] === '?1';
export const atDesk = (req: Req) => (config.adminFrom === 'computers' ? !phone(req) : local(req));
export const notHere = () => new HttpError(403, 'ADMIN_DESKTOP_ONLY', config.adminFrom === 'computers' ? 'لوحة المدير تعمل من الكمبيوتر فقط' : 'لوحة المدير تعمل من اللابتوب فقط، من أيقونة «مدير براق» على سطح المكتب');
export const notHerePage = () => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>براق</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#120d0a;color:#fff;font-family:Cairo,Tahoma,sans-serif;text-align:center;padding:24px;box-sizing:border-box}h1{font-size:1.4rem;margin:0 0 10px}p{color:#cbb9ad;margin:0;line-height:1.8}</style></head><body><main data-desktop-only><h1>${config.adminFrom === 'computers' ? 'لوحة المدير تعمل من الكمبيوتر فقط' : 'لوحة المدير تعمل من اللابتوب فقط'}</h1><p>${config.adminFrom === 'computers' ? 'افتحها من متصفح الكمبيوتر.' : 'افتحها من أيقونة «مدير براق» على سطح مكتب اللابتوب.'}<br>تطبيقات الزبون والمتجر والسائق تعمل من الهاتف كالمعتاد.</p></main></body></html>`;

// ---------- the desktop icon ----------
/** Whoever can read this file already owns the data beside it, so opening the icon may sign the owner in. New at every start; tickets made from it work once, within a minute, on this computer. */
const keyFile = join(dirname(config.dbPath), 'desk.key'); let key = '';
export function openDesk() { key = randomBytes(32).toString('hex'); writeFileSync(keyFile, key, { mode: 0o600 }); }
const mac = (k: string, body: string) => createHmac('sha256', k).update(`desk:${body}`).digest('hex');
/** Made by the icon, which may be a different process from the running server. */
export function deskTicket() { const body = `${now()}-${randomBytes(12).toString('hex')}`; return `${body}-${mac(readFileSync(keyFile, 'utf8').trim(), body)}`; }
const used = new Map<string, number>();
export function takeTicket(t: string) {
  const m = /^((\d{13})-[0-9a-f]{24})-([0-9a-f]{64})$/.exec(t); if (!m || !key) return false;
  if (!timingSafeEqual(Buffer.from(m[3]), Buffer.from(mac(key, m[1]))) || Math.abs(now() - Number(m[2])) > 60_000) return false;
  for (const [k, until] of used) if (until < now()) used.delete(k); if (used.has(m[1])) return false; used.set(m[1], now() + 120_000); return true;
}

/** Addresses the phones on the same Wi-Fi can use, the likeliest first. */
export const lanUrls = (port = config.port) => Object.entries(networkInterfaces()).filter(([n]) => !/docker|veth|br-|vEthernet|VirtualBox|VMware|utun|tailscale|zerotier|wsl/i.test(n)).flatMap(([, a]) => a ?? []).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address).sort((a, b) => rank(a) - rank(b)).map((a) => `http://${a}:${port}`);
const rank = (a: string) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : 2);
/** The admin app is not among them. */
export const APKS = ['customer', 'partner', 'driver'];
