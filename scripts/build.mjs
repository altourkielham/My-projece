// Builds the four apps in parallel.
import { spawn } from 'node:child_process';
const r = await Promise.all(['customer', 'partner', 'driver', 'admin'].map((a) => new Promise((ok) => { const p = spawn('npm', ['run', 'build', '-w', `@mrp/${a}`], { shell: true }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d)); p.on('close', (c) => { console.log(`${c ? 'FAILED' : 'ok'} ${a}`); if (c) console.log(o); ok(c); }); })));
process.exit(r.some(Boolean) ? 1 : 0);
