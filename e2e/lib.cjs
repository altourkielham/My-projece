// Shared helpers: four real browser sessions against the isolated TEST server (npm run demo).
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const URL_ = process.env.BURAQ_URL || 'http://localhost:4000'; const OUT = process.env.OUT || path.join(__dirname, '../test-output'); fs.mkdirSync(OUT, { recursive: true });
const PASS = { admin: 'Admin-2026', store: 'Store-2026', driver: 'Driver-2026', customer: 'Zaboun-2026' };
const results = []; const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info: String(info) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info !== '' ? ` — ${info}` : ''}`); };
const problems = [];
async function open(browser, app, opt = {}) {
  const phone = opt.phone ?? app !== 'admin'; const ctx = await browser.newContext({ viewport: opt.viewport ?? (phone ? { width: 390, height: 844 } : { width: 1366, height: 860 }), deviceScaleFactor: opt.dpr ?? 1, locale: 'ar', isMobile: phone, hasTouch: phone, serviceWorkers: opt.sw ? 'allow' : 'block', geolocation: { latitude: 33.51, longitude: 36.28 }, permissions: ['geolocation'] });
  const p = await ctx.newPage(); p.setDefaultTimeout(12000); p.base = app === 'customer' ? URL_ : `${URL_}/${app}`; p.on('dialog', (d) => d.accept());
  p.on('pageerror', (e) => problems.push(`${app}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|fonts\.g|ERR_/.test(m.text())) problems.push(`${app}: ${m.text().slice(0, 300)}`); }); p.on('response', (r) => { if (r.status() >= 500 && r.url().startsWith(URL_)) problems.push(`${app}: HTTP ${r.status()} ${r.url()}`); });
  p.to = (u) => p.goto(p.base + u, { waitUntil: 'domcontentloaded' }); p.shot = async (n) => { await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 1500))])).catch(() => {}); return p.screenshot({ path: path.join(OUT, `${n}.png`) }); }; /* after entrance animations end */ p.toast = (t) => p.locator('.toast', { hasText: t }).first().waitFor({ timeout: 8000 });
  if (app === 'customer' && !opt.splash) await p.addInitScript(() => { try { sessionStorage.setItem('mrp.splash', '1'); } catch {} });
  return p;
}
const ID = { admin: 'admin@buraq.test', partner: '0933000001', driver: '0933000002', customer: 'zaboun@buraq.test' };
async function login(p, app, id = ID[app], pass = PASS[app === 'partner' ? 'store' : app]) { await p.to('/login'); await p.fill('#identifier', id); await p.fill('#password', pass); await p.click('form button[type=submit]'); await p.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 10000 }); }
/** Sideways scrolling means a broken phone layout. */
const overflow = (p) => p.evaluate(() => { const d = document.documentElement; return d.scrollWidth - d.clientWidth; });
const api = async (m, u, b, t, h = {}) => { const r = await fetch(URL_ + u, { method: m, headers: { ...(b ? { 'content-type': 'application/json' } : {}), ...(t ? { authorization: `Bearer ${t}` } : {}), ...h }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json() }; };
const finish = (name) => { const f = results.filter((r) => !r.ok); fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ at: new Date().toISOString(), results, problems }, null, 1)); console.log(`\n${name}: ${results.length - f.length}/${results.length}`); if (problems.length) console.log('PAGE PROBLEMS:', [...new Set(problems)].slice(0, 15)); process.exitCode = f.length || problems.length ? 1 : 0; };
module.exports = { chromium, open, login, check, finish, overflow, api, PASS, ID, URL_, OUT, problems };
