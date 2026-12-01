import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ProductImage } from './ProductModal';
import { ConfirmButton, Empty, Field, ImageUpload, Modal, Toggle, useMoney, useToast } from './ui';
import { A, useDB } from '../store';
import type { Category, OptionGroup, Product, ProductImage as PImg, SizeOpt } from '../types';
import { KIND_TEXT, basePrice, fileToDataUrl, kindOf, uid } from '../utils';

const num = (v: string) => (v === '' ? 0 : Math.max(0, Number(v) || 0));

function ProductForm({ initial, rid, onClose }: { initial: Product | null; rid: string; onClose: () => void }) {
  const db = useDB(); const toast = useToast();
  const cats = db.categories.filter((c) => c.restaurantId === rid).sort((a, b) => a.order - b.order);
  const kt = KIND_TEXT[kindOf(db.restaurants.find((x) => x.id === rid)!)];
  const [p, setP] = useState<Product>(initial || {
    id: uid('prod'), restaurantId: rid, categoryId: cats[0]?.id || '', name: '', image: '', description: '', ingredients: '', price: 0, discountPrice: null,
    sizes: [], optionGroups: [], stock: null, available: true, hidden: false, order: db.products.length,
  });
  const set = <K extends keyof Product>(k: K, v: Product[K]) => setP((x) => ({ ...x, [k]: v }));
  const setSize = (i: number, patch: Partial<SizeOpt>) => set('sizes', p.sizes.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const setGroup = (i: number, patch: Partial<OptionGroup>) => set('optionGroups', p.optionGroups.map((g, k) => (k === i ? { ...g, ...patch } : g)));
  const save = () => {
    if (!p.name.trim()) return toast('اسم المنتج مطلوب', 'bad');
    if (!p.categoryId) return toast('اختر القسم (أضف أقساماً أولاً)', 'bad');
    if (!p.sizes.length && p.price <= 0) return toast('أدخل السعر الأساسي', 'bad');
    if (p.sizes.some((s) => !s.name.trim() || s.price <= 0)) return toast('أكمل أسماء وأسعار الخيارات', 'bad');
    if (p.sizes.some((s) => s.salePrice != null && s.salePrice >= s.price)) return toast('سعر الخصم للحجم يجب أن يكون أقل من سعره', 'bad');
    if (p.discountPrice != null && p.discountPrice >= (p.sizes.length ? p.price || Math.min(...p.sizes.map((s) => s.price)) : p.price)) return toast('سعر الخصم يجب أن يكون أقل من السعر الأساسي', 'bad');
    const price = p.sizes.length && !p.price ? Math.min(...p.sizes.map((s) => s.price)) : p.price;
    A.upsert('products', { ...p, price, name: p.name.trim() }, 'منتج');
    toast('تم الحفظ', 'ok'); onClose();
  };
  return (
    <Modal title={initial ? 'تعديل منتج' : 'إضافة منتج'} onClose={onClose} wide>
      <Field label="اسم المنتج"><input className="input" value={p.name} onChange={(e) => set('name', e.target.value)} placeholder="مثال: منتج جديد" /></Field>
      <Field label="صورة المنتج" hint="ارفع صورة عالية الدقة (تُضغط تلقائياً حتى 1000px)"><ImageUpload value={p.image} onChange={(v) => set('image', v)} ratio="16/9" enhance /></Field>
      <div className="card flat" style={{ marginBottom: 12 }}>
        <div className="row between"><b>صور إضافية للمنتج ({(p.gallery || []).length})</b>
          <label className="btn sm ghost" style={{ cursor: 'pointer' }}><Plus size={14} />إضافة صور<input type="file" accept="image/*" multiple hidden onChange={async (e) => { const files = [...(e.target.files || [])]; e.target.value = ''; const add: PImg[] = []; for (const f of files) { try { add.push({ id: uid('img'), src: await fileToDataUrl(f), label: '' }); } catch { toast('تعذّر قراءة صورة', 'bad'); } } set('gallery', [...(p.gallery || []), ...add]); }} /></label></div>
        <div className="hint">يراها العميل بالسحب داخل صفحة المنتج. مناسبة للواجهة العربية والإنكليزية للدواء، أو أكثر من زاوية للمنتج.</div>
        {(p.gallery || []).map((g, i) => (
          <div key={g.id} className="row" style={{ marginTop: 8, alignItems: 'flex-start' }}>
            <div style={{ width: 84, flex: 'none' }}><ImageUpload value={g.src} onChange={(v) => set('gallery', (p.gallery || []).map((x, k) => (k === i ? { ...x, src: v } : x)).filter((x) => x.src))} ratio="1/1" enhance /></div>
            <div className="grow"><input className="input" list="img-labels" placeholder="وصف الصورة (مثال: الواجهة العربية)" value={g.label} onChange={(e) => set('gallery', (p.gallery || []).map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} /></div>
            <div className="col" style={{ gap: 4 }}>
              <button className="icon-btn" aria-label="أعلى" onClick={() => { const a = [...(p.gallery || [])]; if (i > 0) { [a[i - 1], a[i]] = [a[i], a[i - 1]]; set('gallery', a); } }}><ArrowUp size={14} /></button>
              <button className="icon-btn" aria-label="حذف" onClick={() => set('gallery', (p.gallery || []).filter((_, k) => k !== i))}><Trash2 size={14} /></button>
            </div>
          </div>))}
        <datalist id="img-labels"><option value="الواجهة العربية" /><option value="الواجهة الإنكليزية" /><option value="الخلف" /><option value="المكونات" /><option value="من الداخل" /></datalist>
      </div>

      <Field label="القسم"><select className="input" value={p.categoryId} onChange={(e) => set('categoryId', e.target.value)}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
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
        {p.sizes.map((s, i) => <div key={s.id} className="row" style={{ marginTop: 8 }}><input className="input" placeholder={`اسم ${kt.size}`} value={s.name} onChange={(e) => setSize(i, { name: e.target.value })} /><input className="input" style={{ maxWidth: 120 }} type="number" min={0} placeholder="السعر" value={s.price || ''} onChange={(e) => setSize(i, { price: num(e.target.value) })} /><input className="input" style={{ maxWidth: 120 }} type="number" min={0} placeholder="بعد الخصم" value={s.salePrice ?? ''} onChange={(e) => setSize(i, { salePrice: e.target.value === '' ? null : num(e.target.value) })} /><button className="icon-btn" onClick={() => set('sizes', p.sizes.filter((_, k) => k !== i))} aria-label="حذف"><Trash2 size={16} /></button></div>)}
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
            {g.options.map((o, oi) => <div key={o.id} className="row" style={{ marginBottom: 6 }}>
              <input className="input" placeholder="اسم الخيار" value={o.name} onChange={(e) => setGroup(gi, { options: g.options.map((x, k) => (k === oi ? { ...x, name: e.target.value } : x)) })} />
              <input className="input" style={{ maxWidth: 130 }} type="number" min={0} placeholder="0 = مجاني" value={o.price || ''} onChange={(e) => setGroup(gi, { options: g.options.map((x, k) => (k === oi ? { ...x, price: num(e.target.value) } : x)) })} />
              <button className="icon-btn" onClick={() => setGroup(gi, { options: g.options.filter((_, k) => k !== oi) })} aria-label="حذف الخيار"><Trash2 size={14} /></button></div>)}
            <button className="btn sm line" onClick={() => setGroup(gi, { options: [...g.options, { id: uid('o'), name: '', price: 0 }] })}><Plus size={14} />خيار</button>
          </div>
        ))}
      </div>

      <div className="row between" style={{ marginBottom: 8 }}><span>متوفرة للطلب</span><Toggle on={p.available} onChange={(v) => set('available', v)} label="متوفرة" /></div>
      <div className="row between" style={{ marginBottom: 14 }}><span>إخفاء مؤقت عن العملاء</span><Toggle on={p.hidden} onChange={(v) => set('hidden', v)} label="مخفية" /></div>
      <button className="btn block" onClick={save}>حفظ المنتج</button>
    </Modal>
  );
}

export function ProductsManager({ rid }: { rid: string }) {
  const db = useDB(); const r = db.restaurants.find((x) => x.id === rid)!; const money = useMoney(); const toast = useToast();
  const [edit, setEdit] = useState<Product | 'new' | null>(null);
  const [cat, setCat] = useState('all');
  const cats = db.categories.filter((c) => c.restaurantId === r.id).sort((a, b) => a.order - b.order);
  const all = db.products.filter((p) => p.restaurantId === r.id).sort((a, b) => a.order - b.order);
  const list = all.filter((p) => cat === 'all' || p.categoryId === cat);
  const move = (p: Product, dir: -1 | 1) => {
    const same = all.filter((x) => x.categoryId === p.categoryId); const i = same.findIndex((x) => x.id === p.id); const o = same[i + dir]; if (!o) return;
    A.upsert('products', { ...p, order: o.order }, 'ترتيب'); A.upsert('products', { ...o, order: p.order }, 'ترتيب');
  };
  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 12 }}><h2>إدارة المنتجات ({all.length})</h2>
        <div className="row"><button className="btn" onClick={() => setEdit('new')}><Plus size={18} />إضافة منتج</button>
          {r.id === 'rest_maestro' ? <button className="btn line" onClick={() => { const n = A.restoreMaestroMenu(); toast(n ? `أُعيد ${n} منتج` : 'القائمة الأصلية موجودة كاملة', n ? 'ok' : undefined); }}>استعادة قائمة مايسترو الأصلية</button> : all.length === 0 && <button className="btn line" onClick={() => A.loadSampleProducts(r.id)}>تحميل بيانات تجريبية</button>}</div></div>
      <div className="chips"><button className={`chip ${cat === 'all' ? 'on' : ''}`} onClick={() => setCat('all')}>الكل</button>{cats.map((c) => <button key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>{c.name}</button>)}</div>
      {list.length ? <div className="col">{list.map((p) => (
        <div key={p.id} className="card flat row" style={{ opacity: p.hidden ? .6 : 1 }}>
          <ProductImage p={p} /><style>{`.card>.img{width:72px;height:72px;border-radius:12px;object-fit:cover;flex:none}`}</style>
          <div className="grow"><b>{p.name}</b> {p.hidden && <span className="badge">مخفية</span>} {!p.available && <span className="badge bad">غير متوفرة</span>} {(p.gallery || []).length > 0 && <span className="badge info">{1 + (p.gallery || []).length} صور</span>}
            <div className="muted small">{cats.find((c) => c.id === p.categoryId)?.name} • {p.sizes.length ? `${p.sizes.length} خيارات • ` : ''}{p.stock != null ? `الكمية ${p.stock}` : 'كمية مفتوحة'}</div>
            <div className="price">{money(basePrice(p))}</div></div>
          <div className="row wrap" style={{ justifyContent: 'flex-end' }}>
            <button className="icon-btn" onClick={() => move(p, -1)} aria-label="أعلى"><ArrowUp size={16} /></button><button className="icon-btn" onClick={() => move(p, 1)} aria-label="أسفل"><ArrowDown size={16} /></button>
            <button className="icon-btn" title="إخفاء/إظهار" onClick={() => A.upsert('products', { ...p, hidden: !p.hidden }, 'منتج')} aria-label="إخفاء">{p.hidden ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            <button className="icon-btn" onClick={() => setEdit(p)} aria-label="تعديل"><Pencil size={16} /></button>
            <ConfirmButton className="icon-btn" message={`حذف «${p.name}»؟`} onConfirm={() => A.remove('products', p.id, 'منتج')}><Trash2 size={16} /></ConfirmButton>
          </div>
        </div>))}</div> : <Empty text="لم تُضف منتجات بعد. ابدأ بإضافة أول منتج!"><button className="btn" onClick={() => setEdit('new')}>إضافة منتج</button></Empty>}
      {edit && <ProductForm initial={edit === 'new' ? null : edit} rid={r.id} onClose={() => setEdit(null)} />}
    </>
  );
}

export function CategoriesManager({ rid }: { rid: string }) {
  const db = useDB(); const r = db.restaurants.find((x) => x.id === rid)!; const toast = useToast();
  const [name, setName] = useState(''); const [editing, setEditing] = useState<Category | null>(null);
  const cats = db.categories.filter((c) => c.restaurantId === r.id).sort((a, b) => a.order - b.order);
  const move = (c: Category, d: -1 | 1) => { const o = cats[cats.indexOf(c) + d]; if (!o) return; A.upsert('categories', { ...c, order: o.order }, 'ترتيب قسم'); A.upsert('categories', { ...o, order: c.order }, 'ترتيب قسم'); };
  return (
    <>
            <div className="row" style={{ marginBottom: 14 }}><input className="input" placeholder="اسم قسم جديد" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && document.getElementById('addcat')?.click()} />
        <button id="addcat" className="btn" onClick={() => { if (!name.trim()) return; A.upsert('categories', { id: uid('cat'), restaurantId: r.id, name: name.trim(), order: (cats.at(-1)?.order ?? -1) + 1, visible: true }, 'قسم'); setName(''); }}><Plus size={18} />إضافة</button></div>
      <div className="col">{cats.map((c) => (
        <div key={c.id} className="card flat row">
          {editing?.id === c.id ? <input className="input grow" autoFocus value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} onBlur={() => { if (editing.name.trim()) A.upsert('categories', editing, 'قسم'); setEditing(null); }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /> : <b className="grow">{c.name} <span className="muted small">({db.products.filter((p) => p.categoryId === c.id).length} منتج)</span></b>}
          <Toggle on={c.visible} onChange={(v) => A.upsert('categories', { ...c, visible: v }, 'قسم')} label="ظاهر" />
          <button className="icon-btn" onClick={() => move(c, -1)} aria-label="أعلى"><ArrowUp size={16} /></button><button className="icon-btn" onClick={() => move(c, 1)} aria-label="أسفل"><ArrowDown size={16} /></button>
          <button className="icon-btn" onClick={() => setEditing(c)} aria-label="تعديل"><Pencil size={16} /></button>
          <ConfirmButton className="icon-btn" message="حذف القسم؟ ستبقى وجباته مخفية عن العملاء حتى تنقلها." onConfirm={() => { if (db.products.some((p) => p.categoryId === c.id)) toast('نُقلت وجبات القسم إلى «بدون قسم» (مخفية)'); A.remove('categories', c.id, 'قسم'); }}><Trash2 size={16} /></ConfirmButton>
        </div>))}
        {!cats.length && <Empty text="لا توجد أقسام" />}
      </div>
    </>
  );
}
