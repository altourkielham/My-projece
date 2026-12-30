// Builds the four apps in parallel. Vite is started directly, without npm or a shell in between, and "ok" is printed only when the page was really written.
import { spawn } from 'node:child_process';
import { rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)); const started = Date.now();
const written = (a) => { try { return statSync(at(`apps/${a}/dist/index.html`)).mtimeMs >= started - 2000; } catch { return false; } };
const build = (a) => new Promise((ok) => { let o = ''; const p = spawn(process.execPath, [at('node_modules/vite/bin/vite.js'), 'build'], { cwd: at(`apps/${a}`) }); p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d)); p.on('error', (e) => { o += e.message; ok(false); }); p.on('close', (c) => { const good = c === 0 && written(a); console.log(`${good ? 'ok' : 'FAILED'} ${a}`); if (!good) { console.log(o); if (c) rmSync(at(`apps/${a}/dist/index.html`), { force: true }); } ok(good); }); });
process.exit((await Promise.all(['customer', 'partner', 'driver', 'admin'].map(build))).every(Boolean) ? 0 : 1);
