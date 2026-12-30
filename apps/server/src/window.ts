/** Opens the admin app on this computer in a window of its own, without tabs or an address bar. */
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config } from './config.ts';
import { deskTicket } from './desk.ts';

/** Is Buraq, and not some other program, answering on this port? */
export const running = (port: number) => new Promise<boolean>((ok) => {
  const r = get({ host: '127.0.0.1', port, path: '/api/health', timeout: 2500, agent: false }, (x) => { let t = ''; x.on('data', (c) => { if (t.length < 500) t += c; }); x.on('end', () => { try { const b = JSON.parse(t); ok(b.ok === true && typeof b.time === 'number'); } catch { ok(false); } }); x.on('error', () => ok(false)); });
  r.on('timeout', () => r.destroy()); r.on('error', () => ok(false));
});
/** Edge is part of Windows 10 and 11; Chrome opens the same kind of window. */
function browser() {
  if (process.env.BURAQ_BROWSER) return process.env.BURAQ_BROWSER; if (process.platform !== 'win32') return ''; const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean) as string[];
  return ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].flatMap((p) => roots.map((r) => join(r, p))).find((p) => existsSync(p)) ?? '';
}
const go = (exe: string, args: string[], raw = false) => new Promise<boolean>((ok) => { try { const p = spawn(exe, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: raw }); p.once('error', () => ok(false)); p.once('spawn', () => { p.unref(); ok(true); }); } catch { ok(false); } });
export async function openWindow(url: string) {
  let page = `${url}/admin/`; try { page += `#desk=${deskTicket()}`; } catch { /* started by an older version: the usual sign-in page */ }
  const exe = browser(); if (exe && await go(exe, [`--app=${page}`, '--window-size=1360,860', '--no-first-run', '--no-default-browser-check'])) return true;
  if (process.platform === 'win32') return go('cmd.exe', ['/d', '/s', '/c', `"start "" "${page}""`], true);
  return go(process.platform === 'darwin' ? 'open' : 'xdg-open', [page]);
}
/** The icon pressed again while the first press is still starting: only one of them may start the server. A file left by a crash counts for nothing. */
const lock = join(dirname(config.dbPath), 'starting.lock');
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === 'EPERM'; } };
export function claimStart() {
  mkdirSync(dirname(lock), { recursive: true });
  for (let i = 0; i < 2; i++) try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); return true; } catch { try { if (Date.now() - statSync(lock).mtimeMs < 60_000 && alive(Number(readFileSync(lock, 'utf8')))) return false; } catch { /* just released */ } rmSync(lock, { force: true }); }
  return false;
}
export const startDone = () => rmSync(lock, { force: true });
export const waitRunning = async (port: number, ms = 60_000) => { for (const until = Date.now() + ms; Date.now() < until; await new Promise((r) => setTimeout(r, 300))) if (await running(port)) return true; return false; };
