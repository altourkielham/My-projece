/** node e2e/engine.cjs <path to an old Chrome> <folder for screenshots>  — the four apps on the page engine of an older phone */
const { chromium } = require('playwright');
const B = process.env.BURAQ_URL, exe = process.argv[2], out = process.argv[3];
(async () => {
  const b = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--headless'] }); console.log('المحرّك', b.version());
  const go = async (app, path, id, pw, pages) => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ar', isMobile: true, hasTouch: true }); const p = await c.newPage(); const bad = []; let crash = 0;
    p.on('crash', () => { crash = 1; }); p.on('pageerror', (e) => bad.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/401|Failed to load/.test(m.text())) bad.push(m.text().slice(0, 160)); });
    try {
      const r = await (await c.request.post(B + '/api/auth/login', { data: { identifier: id, password: pw, app } })).json(); if (!r.ok) throw new Error('login ' + r.code);
      await p.goto(B + path); await p.waitForTimeout(3500); await p.screenshot({ path: `${out}/c101-${app}-0.png` });
      const inp = p.locator('input'); if (app !== 'customer') { await inp.nth(0).fill(id); await inp.nth(1).fill(pw); await p.locator('button[type=submit], form button').first().click(); await p.waitForTimeout(3000); }
      for (const x of pages) { await p.goto(B + x); await p.waitForTimeout(1500); const t = (await p.locator('body').innerText()).trim().length; if (t < 30) bad.push('فارغة ' + x); }
      await p.goto(B + pages[0]); await p.waitForTimeout(2000); await p.screenshot({ path: `${out}/c101-${app}-1.png` });
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); console.log(!crash && !bad.length && wide <= 0 ? 'PASS' : 'FAIL', app, 'صفحات', pages.length + 1, 'انهيار', crash, 'عرض', wide, bad.slice(0, 4));
    } catch (e) { console.log('FAIL', app, 'انهيار', crash, e.message.split('\n')[0], bad.slice(0, 3)); }
    await c.close();
  };
  await go('customer', '/', 'zaboun@buraq.test', 'Zaboun-2026', ['/r/rest_maestro', '/restaurants', '/offers', '/cart', '/orders', '/rewards', '/login']);
  await go('partner', '/partner/', '0933000001', 'Store-2026', ['/partner/', '/partner/products', '/partner/hours']);
  await go('driver', '/driver/', '0933000002', 'Driver-2026', ['/driver/']);
  await go('admin', '/admin/', 'admin@buraq.test', 'Admin-2026', ['/admin/', '/admin/orders', '/admin/layout', '/admin/partners', '/admin/settings']);
  await b.close();
})();
