import { Copy, Eye, EyeOff, Pencil, Percent, Plus, Trash2, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import { api, trackUpload, uploadImage } from '../client';
import type { Category, OptionGroup, Partner, Product, ProductImage as PImg, SizeOpt, VendorKind } from '../types';
import { KIND_TEXT, basePrice, fileToDataUrl, uid } from '../utils';
import { ProductImage } from './ProductModal';
import { ConfirmButton, Empty, Field, ImageUpload, Modal, SaveButton, SortableList, Toggle, useAction, useMoney, useToast } from './ui';

const num = (v: string) => (v === '' ? 0 : Math.max(0, Math.round(Number(v) || 0)));

/** Endpoints for one partner's catalogue: the partner's own API, or the admin API for any partner. */
export const catalogApi = (adminPartnerId?: string) => { const a = adminPartnerId; const root = a ? '/api/admin' : '/api/partner'; const under = a ? `/api/admin/partners/${a}` : '/api/partner'; return {
  create: (d: unknown) => api('POST', `${under}/products`, d), update: (id: string, d: object, v?: number) => api('PUT', `${root}/products/${id}`, { ...d, expectedUpdatedAt: v }), remove: (id: string) => api('DELETE', `${root}/products/${id}`), clone: (id: string) => api('POST', `${root}/products/${id}/clone`),
  bulk: (d: object) => api('POST', `${root}/products/bulk-price`, a ? { ...d, partnerId: a } : d), reorder: (ids: string[]) => api('POST', `${root}/products/reorder`, { ids }), reorderCats: (ids: string[]) => api('POST', `${root}/categories/reorder`, { ids }), addCat: (name: string) => api('POST', `${under}/categories`, { name }), setCat: (id: string, d: object) => api('PUT', `${root}/categories/${id}`, d), delCat: (id: string) => api('DELETE', `${root}/categories/${id}`),
}; };

export function ProductEditor({ initial, partner, categories, onSave, onClose }: { initial: Product | null; partner: { id: string; kind: VendorKind }; categories: Category[]; onSave: (d: Record<string, unknown>, expectedUpdatedAt?: number) => Promise<unknown>; onClose: () => void }) {
  const toast = useToast(); const { run, busy } = useAction();
  const cats = [...categories].sort((a, b) => a.order - b.order);
  const kt = KIND_TEXT[partner.kind];
  const [p, setP] = useState<Product>(initial || { id: '', partnerId: partner.id, categoryId: cats[0]?.id || null, name: '', image: '', gallery: [], description: '', ingredients: '', price: 0, discountPrice: null, sizes: [], optionGroups: [], stock: null, available: true, hidden: false, featured: false, order: 0 });
  const set = <K extends keyof Product>(k: K, v: Product[K]) => setP((x) => ({ ...x, [k]: v }));
  const setGallery = (f: (g: PImg[]) => PImg[]) => setP((x) => ({ ...x, gallery: f(x.gallery || []) })); const [adding, setAdding] = useState('');
  const addPhotos = (files: File[]) => trackUpload(async () => { for (const [i, f] of files.entries()) { setAdding(`جارٍ رفع ${i + 1} من ${files.length}…`); try { const src = await uploadImage(await fileToDataUrl(f)); setGallery((g) => [...g, { id: uid('img'), src, label: '' }]); } catch { toast(`تعذّر رفع «${f.name}»`, 'bad'); } } setAdding(''); });
  const setSize = (i: number, patch: Partial<SizeOpt>) => set('sizes', p.sizes.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const setGroup = (i: number, patch: Partial<OptionGroup>) => set('optionGroups', p.optionGroups.map((g, k) => (k === i ? { ...g, ...patch } : g)));
  const save = () => {
    if (!p.name.trim()) return toast('اسم المنتج مطلوب', 'bad');
    if (!p.categoryId) return toast('اختر القسم (أضف أقساماً أولاً)', 'bad');
    if (!p.sizes.length && p.price <= 0) return toast('أدخل السعر الأساسي', 'bad');
    if (p.sizes.some((s) => !s.name.trim() || s.price <= 0)) return toast('أكمل أسماء وأسعار الخيارات', 'bad');
    if (p.sizes.some((s) => s.salePrice != null && s.salePrice >= s.price)) return toast('سعر الخصم للحجم يجب أن يكون أقل من سعره', 'bad');
    if (p.sizes.some((s) => !!s.bulkMin !== !!s.bulkPrice || (s.bulkPrice && (s.bulkPrice >= (s.salePrice ?? s.price) || s.bulkMin! < 2)))) return toast('سعر الكمية: اكتب العدد (2 أو أكثر) والسعر معاً، والسعر أقل من سعر القطعة', 'bad');
    if (p.discountPrice != null && p.discountPrice >= (p.sizes.length ? p.price || Math.min(...p.sizes.map((s) => s.price)) : p.price)) return toast('سعر الخصم يجب أن يكون أقل من السعر الأساسي', 'bad');
    const price = p.sizes.length && !p.price ? Math.min(...p.sizes.map((s) => s.price)) : p.price;
    if (p.optionGroups.some((g) => !g.name.trim() || !g.options.length || g.options.some((o) => !o.name.trim()))) return toast('أكمل أسماء الإضافات وخياراتها', 'bad');
    const { id: _id, partnerId: _p, order, updatedAt, partnerName: _n, categoryName: _c, featured, ...data } = p; void _id; void _p; void _n; void _c; void order; void featured;
    // only what was really changed: a field left alone (such as the quantity, which orders lower meanwhile) must not be written back
    const next: Record<string, unknown> = { ...data, price, name: p.name.trim() }; const patch = initial ? Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((initial as unknown as Record<string, unknown>)[k]))) : next;
    run(async () => { if (Object.keys(patch).length) await onSave(patch, updatedAt); onClose(); }, 'تم الحفظ');
  };
  return (
    <Modal title={initial ? 'تعديل منتج' : 'إضافة منتج'} onClose={onClose} wide guard>
      <Field label="اسم المنتج"><input className="input" value={p.name} onChange={(e) => set('name', e.target.value)} placeholder="مثال: منتج جديد" /></Field>
      <Field label="صورة المنتج" hint="ارفع صورة عالية الدقة (تُضغط تلقائياً حتى 1000px)"><ImageUpload value={p.image} onChange={(v) => set('image', v)} ratio="16/9" enhance /></Field>
      <div className="card flat" style={{ marginBottom: 12 }}>
        <div className="row between"><b>صور إضافية للمنتج ({(p.gallery || []).length})</b>
          <label className="btn sm ghost" style={{ cursor: 'pointer' }}><Plus size={14} />إضافة صور<input type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...(e.target.files || [])]; e.target.value = ''; addPhotos(files); }} /></label></div>
        {adding && <div className="small" role="status">{adding}</div>}
        <div className="hint">يراها العميل بالسحب داخل صفحة المنتج. مناسبة للواجهة العربية والإنكليزية للدواء، أو أكثر من زاوية للمنتج.</div>
        {(p.gallery || []).map((g, i) => (
          <div key={g.id} className="row" style={{ marginTop: 8, alignItems: 'flex-start' }}>
            <div style={{ width: 84, flex: 'none' }}><ImageUpload value={g.src} onChange={(v) => setGallery((a) => a.map((x) => (x.id === g.id ? { ...x, src: v } : x)).filter((x) => x.src))} ratio="1/1" enhance /></div>
            <div className="grow"><input className="input" list="img-labels" placeholder="وصف الصورة (مثال: الواجهة العربية)" value={g.label} onChange={(e) => setGallery((a) => a.map((x) => (x.id === g.id ? { ...x, label: e.target.value } : x)))} /></div>
            <div className="col" style={{ gap: 4 }}>
              <button className="icon-btn" aria-label="أعلى" onClick={() => { if (i > 0) setGallery((g) => { const a = [...g]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; return a; }); }}><ArrowUp size={14} /></button>
              <button className="icon-btn" aria-label="حذف" onClick={() => setGallery((a) => a.filter((x) => x.id !== g.id))}><Trash2 size={14} /></button>
            </div>
          </div>))}
        <datalist id="img-labels"><option value="الواجهة العربية" /><option value="الواجهة الإنكليزية" /><option value="الخلف" /><option value="المكونات" /><option value="من الداخل" /></datalist>
      </div>

      <Field label="القسم"><select className="input" value={p.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value)}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="الوصف"><textarea className="input" value={p.description} onChange={(e) => set('description', e.target.value)} /></Field>
      <Field label={kt.ingredients}><input className="input" value={p.ingredients} onChange={(e) => set('ingredients', e.target.value)} placeholder={kt.ingredientsHint} /></Field>
      <div className="grid g3">
        <Field label="السعر الأساسي" hint={p.sizes.length ? 'اختياري عند وجود خيارات' : undefined}><input className="input" type="number" min={0} value={p.price || ''} onChange={(e) => set('price', num(e.target.value))} /></Field>
        <Field label="السعر بعد الخصم" hint="يُطبَّق بنفس النسبة على الخيارات"><input className="input" type="number" min={0} value={p.discountPrice ?? ''} onChange={(e) => set('discountPrice', e.target.value === '' ? null : num(e.target.value))} /></Field>
        <Field label="الكمية المتاحة" hint="اتركه فارغاً = غير محدود"><input className="input" type="number" min={0} value={p.stock ?? ''} onChange={(e) => set('stock', e.target.value === '' ? null : num(e.target.value))} /></Field>
      </div>

      <div className="card flat" style={{ marginBottom: 12 }}>
        <div className="row between"><b>{kt.sizes}</b><button className="btn sm ghost" onClick={() => set('sizes', [...p.sizes, { id: uid('s'), name: '', price: 0 }])}><Plus size={14} />حجم</button></div>
        {p.sizes.length === 0 && <div className="hint">بدون خيارات: يُستخدم السعر الأساسي. {kt.sizeHint}.</div>}
        {p.sizes.map((s, i) => <div key={s.id}><div className="row edit-row" style={{ marginTop: 8 }}><input className="input" placeholder={`اسم ${kt.size}`} value={s.name} onChange={(e) => setSize(i, { name: e.target.value })} /><input className="input" style={{ maxWidth: 120 }} type="number" min={0} placeholder="السعر" value={s.price || ''} onChange={(e) => setSize(i, { price: num(e.target.value) })} /><input className="input" style={{ maxWidth: 120 }} type="number" min={0} placeholder="بعد الخصم" value={s.salePrice ?? ''} onChange={(e) => setSize(i, { salePrice: e.target.value === '' ? null : num(e.target.value) })} /><button className="icon-btn" onClick={() => set('sizes', p.sizes.filter((_, k) => k !== i))} aria-label="حذف"><Trash2 size={16} /></button></div>
          <div className="row small" style={{ marginTop: 6 }} data-bulk-row><span className="muted grow">سعر الكمية (اختياري)</span><input className="input" style={{ maxWidth: 96 }} type="number" min={2} max={99} placeholder="من عدد" aria-label={`سعر الكمية من عدد، ${s.name}`} value={s.bulkMin ?? ''} onChange={(e) => setSize(i, { bulkMin: e.target.value === '' ? null : num(e.target.value) })} /><input className="input" style={{ maxWidth: 120 }} type="number" min={0} placeholder="سعر القطعة" aria-label={`سعر القطعة عند الكمية، ${s.name}`} value={s.bulkPrice ?? ''} onChange={(e) => setSize(i, { bulkPrice: e.target.value === '' ? null : num(e.target.value) })} /></div></div>)}
        {p.sizes.length > 0 && <div className="hint">سعر الكمية: يُحسب من مجموع القطع بالحجم نفسه في القسم كله. مثال: 3 بيتزا وسط من أي نوع.</div>}
      </div>

      <div className="card flat" style={{ marginBottom: 12 }}>
        <div className="row between"><b>الخيارات والإضافات</b><button className="btn sm ghost" onClick={() => set('optionGroups', [...p.optionGroups, { id: uid('g'), name: '', required: false, multiple: true, options: [] }])}><Plus size={14} />مجموعة</button></div>
        {p.optionGroups.length === 0 && <div className="hint">{kt.optionsHint}.</div>}
        {p.optionGroups.map((g, gi) => (
          <div key={g.id} className="card flat" style={{ marginTop: 8, background: 'var(--surface2)' }}>
            <div className="row"><input className="input" placeholder="اسم المجموعة" value={g.name} onChange={(e) => setGroup(gi, { name: e.target.value })} /><button className="icon-btn" onClick={() => set('optionGroups', p.optionGroups.filter((_, k) => k !== gi))} aria-label="حذف المجموعة"><Trash2 size={16} /></button></div>
            <div className="row wrap small" style={{ margin: '8px 0' }}>
              <label className="row"><input type="checkbox" checked={g.required} onChange={(e) => setGroup(gi, { required: e.target.checked })} />إلزامي</label>
              <label className="row"><input type="checkbox" checked={g.multiple} onChange={(e) => setGroup(gi, { multiple: e.target.checked })} />اختيار متعدد</label>
            </div>
            {g.options.map((o, oi) => <div key={o.id} className="row edit-row" style={{ marginBottom: 6 }}>
              <input className="input" placeholder="اسم الخيار" value={o.name} onChange={(e) => setGroup(gi, { options: g.options.map((x, k) => (k === oi ? { ...x, name: e.target.value } : x)) })} />
              <input className="input" style={{ maxWidth: 130 }} type="number" min={0} placeholder="0 = مجاني" value={o.price || ''} onChange={(e) => setGroup(gi, { options: g.options.map((x, k) => (k === oi ? { ...x, price: num(e.target.value) } : x)) })} />
              <button className="icon-btn" onClick={() => setGroup(gi, { options: g.options.filter((_, k) => k !== oi) })} aria-label="حذف الخيار"><Trash2 size={14} /></button></div>)}
            <button className="btn sm line" onClick={() => setGroup(gi, { options: [...g.options, { id: uid('o'), name: '', price: 0 }] })}><Plus size={14} />خيار</button>
          </div>
        ))}
      </div>

      <div className="row between" style={{ marginBottom: 8 }}><span>متوفرة للطلب</span><Toggle on={p.available} onChange={(v) => set('available', v)} label="متوفرة" /></div>
      <div className="row between" style={{ marginBottom: 14 }}><span>إخفاء مؤقت عن العملاء</span><Toggle on={p.hidden} onChange={(v) => set('hidden', v)} label="مخفية" /></div>
      <SaveButton busy={busy} onClick={save}>حفظ المنتج</SaveButton>
    </Modal>
  );
}


export function BulkPrice({ apply, categories, onClose }: { apply: (d: object) => Promise<any>; categories: Category[]; onClose: () => void }) {
  const [f, setF] = useState({ categoryId: '', mode: 'percent', value: '', round: '500' }); const { run, busy } = useAction(); const toast = useToast();
  return <Modal title="تعديل الأسعار جماعياً" onClose={onClose}>
    <Field label="النطاق"><select className="input" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}><option value="">كل المنتجات</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
    <div className="grid g2"><Field label="الطريقة"><select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="percent">نسبة %</option><option value="amount">مبلغ ثابت</option></select></Field><Field label="القيمة" hint="موجبة للرفع وسالبة للتخفيض"><input id="bulk-value" className="input" type="number" dir="ltr" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field></div>
    <Field label="تقريب لأقرب"><select className="input" value={f.round} onChange={(e) => setF({ ...f, round: e.target.value })}>{['1', '100', '500', '1000'].map((r) => <option key={r}>{r}</option>)}</select></Field>
    <button className="btn block" disabled={busy} onClick={() => { const v = Number(f.value); if (!v) return toast('أدخل قيمة', 'bad'); run(async () => { const r = await apply({ categoryId: f.categoryId || undefined, mode: f.mode, value: v, round: Number(f.round) }); toast(`تغيّر سعر ${r.updated} منتج`, 'ok'); onClose(); }); }}>تطبيق</button>
  </Modal>;
}

/** Products of one partner: add, edit, copy, hide, move, reorder, bulk prices, delete. */
export function ProductsManager({ partner, menu, adminId, refresh, canDelete = true }: { partner: Partner; menu: { categories: Category[]; products: Product[] }; adminId?: string; refresh: () => unknown; canDelete?: boolean }) {
  const c = catalogApi(adminId); const money = useMoney(); const { run, queue } = useAction(); const [edit, setEdit] = useState<Product | 'new' | null>(null); const [cat, setCat] = useState('all'); const [q, setQ] = useState(''); const [bulk, setBulk] = useState(false);
  const cats = menu.categories; const all = menu.products; const list = all.filter((p) => (cat === 'all' || (cat === 'none' ? !p.categoryId : p.categoryId === cat)) && (!q || p.name.includes(q)));
  const act = (fn: () => Promise<unknown>, ok?: string) => run(async () => { await fn(); refresh(); }, ok);
  const flip = (fn: () => Promise<unknown>) => queue(async () => { await fn(); await refresh(); }); // switches and ordering: quick taps are all carried out
  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 12 }}><h2>المنتجات ({all.length})</h2><div className="row wrap"><button className="btn ghost" onClick={() => setBulk(true)} disabled={!all.length}><Percent size={16} />أسعار جماعية</button><button className="btn" onClick={() => setEdit('new')}><Plus size={18} />إضافة منتج</button></div></div>
      <input className="input" style={{ marginBottom: 8 }} placeholder="ابحث في منتجاتك" aria-label="بحث في المنتجات" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips"><button className={`chip ${cat === 'all' ? 'on' : ''}`} onClick={() => setCat('all')}>الكل</button>{cats.map((x) => <button key={x.id} className={`chip ${cat === x.id ? 'on' : ''}`} onClick={() => setCat(x.id)}>{x.name}</button>)}{all.some((p) => !p.categoryId) && <button className={`chip ${cat === 'none' ? 'on' : ''}`} onClick={() => setCat('none')}>بلا قسم</button>}</div>
      {!list.length ? <Empty text={all.length ? 'لا نتائج' : 'لم تُضف منتجات بعد.'}><button className="btn" onClick={() => setEdit('new')}>إضافة منتج</button></Empty> :
        <SortableList items={list} onChange={(n) => { const ids = new Set(n.map((x) => x.id)); let i = 0; return flip(() => c.reorder(all.map((x) => (ids.has(x.id) ? n[i++].id : x.id)))); }} render={(p) => (
          <div className="row wrap prod-row" style={{ opacity: p.hidden ? .6 : 1 }} data-product={p.id}>
            <ProductImage p={p} className="thumb" />
            <div className="grow" style={{ minWidth: 130 }}><b>{p.name}</b> {p.hidden && <span className="badge">مخفي</span>} {!p.available && <span className="badge bad">غير متوفر</span>} {p.gallery.length > 0 && <span className="badge info">{1 + p.gallery.length} صور</span>}
              <div className="muted small">{cats.find((x) => x.id === p.categoryId)?.name ?? 'بلا قسم'} • {p.sizes.length ? `${p.sizes.length} خيارات • ` : ''}{p.stock != null ? `الكمية ${p.stock}` : 'كمية مفتوحة'}</div><div className="price">{money(basePrice(p))}</div></div>
            <div className="row wrap" style={{ gap: 6 }}>
              <Toggle on={p.available} onChange={(v) => flip(() => c.update(p.id, { available: v }))} label={`توفر ${p.name}`} />
              <button className="icon-btn" onClick={() => flip(() => c.update(p.id, { hidden: !p.hidden }))} aria-label={p.hidden ? 'إظهار' : 'إخفاء'}>{p.hidden ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              <button className="icon-btn" onClick={() => act(() => c.clone(p.id), 'نُسخ المنتج (مخفي)')} aria-label="نسخ"><Copy size={16} /></button>
              <button className="icon-btn" onClick={() => setEdit(p)} aria-label="تعديل"><Pencil size={16} /></button>
              {canDelete && <ConfirmButton className="icon-btn" label="حذف" message={`حذف «${p.name}»؟`} onConfirm={() => act(() => c.remove(p.id), 'حُذف المنتج')}><Trash2 size={16} /></ConfirmButton>}
            </div>
          </div>)} />}
      {edit && <ProductEditor initial={edit === 'new' ? null : edit} partner={partner} categories={cats} onClose={() => setEdit(null)} onSave={async (d, v) => { if (edit === 'new') await c.create(d); else await c.update(edit.id, d, v); refresh(); }} />}
      {bulk && <BulkPrice categories={cats} onClose={() => setBulk(false)} apply={async (d) => { const r = await c.bulk(adminId || (d as any).categoryId ? d : { ...d, partnerId: partner.id }); refresh(); return r; }} />}
    </>
  );
}

export function CategoriesManager({ menu, adminId, refresh, canDelete = true }: { menu: { categories: Category[]; products: Product[] }; adminId?: string; refresh: () => unknown; canDelete?: boolean }) {
  const c = catalogApi(adminId); const { run, queue, busy } = useAction(); const [name, setName] = useState(''); const [ed, setEd] = useState<{ id: string; name: string } | null>(null);
  const act = (fn: () => Promise<unknown>, ok?: string) => run(async () => { await fn(); refresh(); }, ok);
  const flip = (fn: () => Promise<unknown>) => queue(async () => { await fn(); await refresh(); });
  return (
    <>
      <form className="row" style={{ marginBottom: 14 }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) act(() => c.addCat(name.trim()), 'أُضيف القسم').then(() => setName('')); }}><input id="new-cat" className="input" placeholder="اسم قسم جديد" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn" disabled={busy}><Plus size={18} />إضافة</button></form>
      {!menu.categories.length && <Empty text="لا توجد أقسام" />}
      <SortableList items={menu.categories} onChange={(n) => flip(() => c.reorderCats(n.map((x) => x.id)))} render={(x) => (
        <div className="row">{ed?.id === x.id ? <form className="grow" onSubmit={(e) => { e.preventDefault(); if (ed.name.trim()) act(() => c.setCat(x.id, { name: ed.name.trim() })).then(() => setEd(null)); }}><input className="input" autoFocus value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} aria-label="اسم القسم" /></form> : <b className="grow">{x.name} <span className="muted small" style={{ whiteSpace: 'nowrap' }}>({menu.products.filter((p) => p.categoryId === x.id).length} منتج)</span></b>}
          <Toggle on={x.visible} onChange={(v) => flip(() => c.setCat(x.id, { visible: v }))} label={`إظهار ${x.name}`} /><button className="icon-btn" onClick={() => setEd({ id: x.id, name: x.name })} aria-label="تعديل"><Pencil size={16} /></button>
          {canDelete && <ConfirmButton className="icon-btn" label="حذف" message="حذف القسم؟ تبقى منتجاته «بلا قسم» حتى تنقلها." onConfirm={() => act(() => c.delCat(x.id), 'حُذف القسم')}><Trash2 size={16} /></ConfirmButton>}</div>)} />
    </>
  );
}
