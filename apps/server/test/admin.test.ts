import assert from 'node:assert/strict'; import { after, before, test } from 'node:test'; import ExcelJS from 'exceljs';
import { D, api, boot, customer, driver, order, partner, product, shutdown, superAdmin } from './helper.ts';
const { ADMIN_PERMS } = await import('../src/perms.ts'); const { verifyAuditChain } = await import('../src/audit.ts');
let admin = ''; before(async () => { await boot(); admin = await superAdmin(); }); after(shutdown);
let k = 0; const sub = async (permissions: any) => { const email = `s${++k}@x.com`; const r = await api('POST', '/api/admin/admins', { name: 'فرعي', email, password: 'Admin-1234', permissions }, admin); return { id: r.body.admin.id, token: (await api('POST', '/api/auth/login', { identifier: email, password: 'Admin-1234', app: 'admin' })).body.token }; };

test('كل صلاحية تفتح مجالها فقط (الخادم يفرضها)', async () => {
  const probe: Record<string, [string, string, any?]> = { stores: ['POST', '/api/admin/partners/reorder', { ids: [] }], products: ['GET', '/api/admin/products'], drivers: ['GET', '/api/admin/drivers/none'], customers: ['GET', '/api/admin/customers'], orders: ['GET', '/api/admin/orders'], layouts: ['GET', '/api/admin/config'], offers: ['GET', '/api/admin/offers'], stats: ['GET', '/api/admin/stats'], add_admins: ['GET', '/api/admin/admins'], settings: ['PATCH', '/api/admin/settings', {}], audit: ['GET', '/api/admin/audit'] };
  for (const p of ADMIN_PERMS) { const a = await sub({ [p]: true }); for (const [key, [m, u, b]] of Object.entries(probe)) { const st = (await api(m, u, b, a.token)).status; if (key === p) assert.ok(st !== 403 && st < 500, `${p} should open ${u}: ${st}`); else assert.equal(st, 403, `${p} must not open ${u}`); } }
});
test('الحذف يحتاج صلاحية الحذف أيضاً', async () => { const p = await partner(admin); const pr = await product(admin, p.id); const a = await sub({ products: true }); assert.equal((await api('DELETE', `/api/admin/products/${pr.id}`, undefined, a.token)).status, 403); const b = await sub({ products: true, delete_data: true }); assert.equal((await api('DELETE', `/api/admin/products/${pr.id}`, undefined, b.token)).status, 200); });
test('لا تصعيد للصلاحيات ولا مساس بالمالك', async () => {
  const a = await sub({ add_admins: true, orders: true, delete_data: true });
  assert.equal((await api('PATCH', `/api/admin/admins/${a.id}`, { permissions: { settings: true } }, a.token)).body.code, 'SELF_EDIT');
  assert.equal((await api('POST', '/api/admin/admins', { name: 'xx', email: 'z@x.com', password: 'Admin-1234', permissions: { settings: true } }, a.token)).body.code, 'CANNOT_GRANT');
  assert.equal((await api('DELETE', '/api/admin/admins/adm_super', undefined, a.token)).body.code, 'OWNER_PROTECTED'); assert.equal((await api('PATCH', '/api/admin/admins/adm_super', { status: 'suspended' }, a.token)).body.code, 'OWNER_PROTECTED');
  const hi = await sub({ settings: true }); assert.equal((await api('PATCH', `/api/admin/admins/${hi.id}`, { password: 'Stolen-123' }, a.token)).body.code, 'HIGHER_ADMIN');
  assert.equal((await api('POST', '/api/admin/admins', { name: 'مسموح', email: 'ok@x.com', password: 'Admin-1234', permissions: { orders: true } }, a.token)).status, 200);
});
test('عزل الأدوار الأخرى عن لوحة المدير وعن بعضها', async () => {
  const p = await partner(admin), q = await partner(admin), d = await driver(admin), c = await customer(); const pr = await product(admin, q.id);
  for (const t of [p.token, d.token, c]) assert.equal((await api('GET', '/api/admin/partners', undefined, t)).status, 403); assert.equal((await api('GET', '/api/admin/partners')).status, 401);
  assert.equal((await api('PUT', `/api/partner/products/${pr.id}`, { price: 1 }, p.token)).status, 404); const o = (await order(c, q.id, pr)).body.order; assert.equal((await api('GET', `/api/partner/orders/${o.id}`, undefined, p.token)).status, 404); assert.equal((await api('POST', `/api/partner/orders/${o.id}/status`, { to: 'accepted' }, p.token)).status, 404);
  assert.equal((await api('GET', `/api/orders/${o.id}`, undefined, await customer())).status, 404); assert.equal((await api('PATCH', '/api/partner/me', { commissionRate: 0 }, p.token)).status, 400);
});
test('إنشاء متجر كامل ثم تعديله وتعليقه وفروعه', async () => {
  const p = await partner(admin, { zones: [{ name: 'المزة', fee: 3000 }], holidays: ['2030-01-01'], minOrder: 5000, lat: 33.5, lng: 36.2 }); await product(admin, p.id, { sizes: [{ id: 's', name: 'وسط', price: 9000 }], optionGroups: [{ id: 'g', name: 'إضافات', required: false, multiple: true, options: [{ id: 'o', name: 'جبنة', price: 1000 }] }] });
  const pub = (await api('GET', `/api/partners/${p.id}`)).body; assert.equal(pub.products.length, 1); assert.equal(pub.partner.isOpen, true); assert.equal(pub.partner.commissionRate, undefined);
  await partner(admin, { parentId: p.id, name: 'فرع' }); assert.equal((await api('GET', `/api/partners/${p.id}`)).body.branches.length, 1);
  await api('PATCH', `/api/admin/partners/${p.id}`, { status: 'suspended' }, admin); assert.equal((await api('GET', `/api/partners/${p.id}`)).status, 404);
});
test('المنتجات: تعديل وتعارض ونسخ ونقل وسعر جماعي', async () => {
  const p = await partner(admin); const a = await product(admin, p.id, { price: 10000, sizes: [{ id: 's', name: 'كبير', price: 20000, salePrice: 18000 }] });
  const u = `/api/admin/products/${a.id}`; const r1 = await api('PUT', u, { name: 'أول', expectedUpdatedAt: a.updatedAt }, admin); assert.equal(r1.status, 200); await new Promise((r) => setTimeout(r, 3)); const r2 = await api('PUT', u, { name: 'ثانٍ', expectedUpdatedAt: a.updatedAt - 1 }, admin); assert.equal(r2.body.code, 'EDIT_CONFLICT');
  const cl = (await api('POST', `${u}/clone`, undefined, admin)).body.product; assert.equal(cl.hidden, true); const cat = (await api('POST', `/api/admin/partners/${p.id}/categories`, { name: 'جديد' }, admin)).body.category; assert.equal((await api('PUT', u, { categoryId: cat.id }, admin)).body.product.categoryId, cat.id);
  assert.equal((await api('POST', '/api/admin/products/bulk-price', { partnerId: p.id, mode: 'percent', value: 10, round: 500 }, admin)).body.updated, 2); const m = (await api('GET', `/api/partners/${p.id}`)).body.products[0]; assert.equal(m.price, 11000); assert.equal(m.sizes[0].price, 22000); assert.equal(m.sizes[0].salePrice, 20000);
  assert.equal((await api('PUT', u, { discountPrice: 99999 }, admin)).body.code, 'BAD_DISCOUNT'); assert.equal((await api('PUT', u, { image: 'data:image/png;base64,AAAA' }, admin)).status, 400);
});
test('رفع الصور يفحص المحتوى', async () => { const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; const r = await api('POST', '/api/uploads', { dataUrl: `data:image/png;base64,${png}` }, admin); assert.match(r.body.url, /\.png$/); assert.equal((await api('GET', r.body.url)).status, 200); assert.equal((await api('POST', '/api/uploads', { dataUrl: `data:image/png;base64,${Buffer.from('<script>').toString('base64')}` }, admin)).body.code, 'BAD_FILE_TYPE'); });
test('الواجهة: مسودة ← معاينة ← نشر ← استعادة', async () => {
  const c = (await api('GET', '/api/admin/config', undefined, admin)).body.config; const first = (await api('GET', '/api/config')).body; c.sections[0].name = 'أكل'; c.sections[1].visible = false; c.sections.push({ id: 'sub1', name: 'فطور', kind: 'restaurant', parentId: c.sections[0].id, order: 9 });
  assert.equal((await api('PUT', '/api/admin/config/draft', { config: c }, admin)).status, 200); assert.equal((await api('GET', '/api/config')).body.config.sections[0].name, 'مطاعم');
  const t = (await api('POST', '/api/admin/config/preview-token', undefined, admin)).body.token; const pv = (await api('GET', `/api/config?preview=${t}`)).body; assert.equal(pv.preview, true); assert.equal(pv.config.sections[0].name, 'أكل');
  await api('POST', '/api/admin/config/publish', { note: 'تجربة' }, admin); const pub = (await api('GET', '/api/config')).body; assert.equal(pub.config.sections[0].name, 'أكل'); assert.ok(!pub.config.sections.some((s: any) => s.id === c.sections[1].id));
  await api('POST', `/api/admin/config/restore/${first.version}`, undefined, admin); await api('POST', '/api/admin/config/publish', {}, admin); assert.equal((await api('GET', '/api/config')).body.config.sections[0].name, 'مطاعم');
});
test('وضع الصيانة يوقف الطلبات', async () => { const p = await partner(admin); const pr = await product(admin, p.id); const c = await customer(); await api('PATCH', '/api/admin/settings', { ordersPaused: true, pauseMessage: 'صيانة' }, admin); const r = await order(c, p.id, pr); assert.equal(r.status, 503); assert.equal(r.body.message, 'صيانة'); await api('PATCH', '/api/admin/settings', { ordersPaused: false }, admin); assert.equal((await order(c, p.id, pr)).status, 201); });
test('سجل العمليات: قبل/بعد وبحث وتصدير وحماية', async () => {
  const p = await partner(admin); const pr = await product(admin, p.id, { price: 5000 }); await api('PUT', `/api/admin/products/${pr.id}`, { price: 7000 }, admin);
  const r = (await api('GET', `/api/admin/audit?partnerId=${p.id}&action=product.price`, undefined, admin)).body.items[0]; assert.equal(r.before.price, 5000); assert.equal(r.after.price, 7000); assert.match(r.ref, /^AUD-\d{8}$/); assert.equal(r.actorName, 'المالك');
  assert.throws(() => D.run('DELETE FROM audit_log WHERE seq = 1'), /append-only/); assert.throws(() => D.run("UPDATE audit_log SET actor_name = 'x' WHERE seq = 1"), /append-only/); assert.equal(verifyAuditChain().ok, true);
  const x = await api('GET', '/api/admin/audit/export', undefined, admin); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body); assert.ok(wb.worksheets[0].rowCount > 5);
  D.db.exec('DROP TRIGGER audit_no_update'); const orig = D.get<any>('SELECT actor_name, action FROM audit_log WHERE seq = 3'); D.run("UPDATE audit_log SET action = 'forged' WHERE seq = 3"); assert.equal(verifyAuditChain().brokenAt, 3); D.run('UPDATE audit_log SET action = ? WHERE seq = 3', orig!.action); assert.equal(verifyAuditChain().ok, true);
});
test('السلسلة سليمة بعد عملية تراجعت', async () => { const r = await api('POST', '/api/admin/partners', { kind: 'store', name: 'يفشل', categories: ['ok'], sortOrder: 1, parentId: 'nope' }, admin); assert.equal(r.status, 400); await partner(admin); assert.equal(verifyAuditChain().ok, true); });
test('الإحصائيات من القاعدة', async () => { const p = await partner(admin); const pr = await product(admin, p.id); const c = await customer(); const b = (await api('GET', '/api/admin/stats', undefined, admin)).body.stats.today.total; await order(c, p.id, pr); const s = (await api('GET', '/api/admin/stats', undefined, admin)).body; assert.equal(s.stats.today.total, b + 1); assert.equal(s.system.db.ok, true); assert.ok(s.stats.byDay.length >= 1); });
test('الزبائن: بحث وتعليق', async () => { const t = await customer('سمر الخاص'); const l = (await api('GET', `/api/admin/customers?q=${encodeURIComponent('سمر')}`, undefined, admin)).body.customers; assert.equal(l.length, 1); await api('PATCH', `/api/admin/customers/${l[0].id}`, { status: 'suspended' }, admin); assert.equal((await api('GET', '/api/auth/me', undefined, t)).status, 401); });
test('نسخة احتياطية قابلة للفتح', async () => { const r = (await api('POST', '/api/admin/backups', undefined, admin)).body; const { DatabaseSync } = await import('node:sqlite'); const b = new DatabaseSync(`${process.env.BURAQ_BACKUPS}/${r.file}`, { readOnly: true }); assert.ok((b.prepare('SELECT COUNT(*) AS c FROM partners').get() as any).c > 1); b.close(); });
