import { useMemo, useState } from 'react';
import { Minus, Plus, Package } from 'lucide-react';
import { img } from '../client';
import { KIND_TEXT, flyToCart, lineUnit, sizePrice } from '../utils';
import type { CartLine, Product, VendorKind } from '../types';
import { Modal, useMoney, useToast } from './ui';
import { Gallery, picsOf } from './Gallery';

export function ProductImage({ p, className = 'img' }: { p: Product; className?: string }) {
  return p.image ? <img className={className} src={img(p.image)} alt={p.name} loading="lazy" /> : <div className={`${className} ph`}><Package size={28} aria-hidden /></div>;
}

export function ProductModal({ p, kind, onAdd, onClose, edit, disabled }: { p: Product; kind: VendorKind; onAdd: (l: Omit<CartLine, 'key'>) => boolean; onClose: () => void; edit?: CartLine; disabled?: boolean }) {
  const money = useMoney();
  const toast = useToast();
  const kt = KIND_TEXT[kind];
  const [sizeId, setSizeId] = useState<string | null>(edit && (!p.sizes.length || p.sizes.some((s) => s.id === edit.sizeId)) ? (p.sizes.length ? edit.sizeId : null) : p.sizes[0]?.id ?? null);
  const [optionIds, setOptionIds] = useState<string[]>(() => (edit?.optionIds || []).filter((id) => p.optionGroups.some((g) => g.options.some((o) => o.id === id)))); // the store may have removed some since
  const [qty, setQty] = useState(edit?.qty || 1);
  const [note, setNote] = useState(edit?.note || '');
  const maxQty = p.stock ?? 99;
  const { unit } = useMemo(() => lineUnit(p, { sizeId, optionIds }, qty), [p, sizeId, optionIds, qty]);

  const toggleOpt = (gId: string, oId: string, multiple: boolean) => {
    const g = p.optionGroups.find((x) => x.id === gId)!;
    setOptionIds((cur) => {
      const others = cur.filter((id) => !g.options.some((o) => o.id === id));
      if (multiple) return cur.includes(oId) ? cur.filter((x) => x !== oId) : [...cur, oId];
      return cur.includes(oId) ? others : [...others, oId];
    });
  };
  const add = (btn?: Element | null) => {
    for (const g of p.optionGroups) if (g.required && !g.options.some((o) => optionIds.includes(o.id))) return toast(`اختر من «${g.name}»`, 'bad');
    if (!onAdd({ productId: p.id, sizeId, optionIds, qty, note: note.trim(), snapshot: p })) return;
    toast(edit ? 'تم تحديث المنتج' : 'أضيف إلى السلة', 'ok');
    if (!edit) flyToCart(btn ?? null);
    onClose();
  };
  return (
    <Modal title={p.name} onClose={onClose}>
      <div style={{ marginBottom: 12 }}><Gallery pics={picsOf(p)} height={230} /></div>
      {p.description && <p style={{ margin: '0 0 6px' }}>{p.description}</p>}
      {p.ingredients && <p className="muted small" style={{ margin: '0 0 12px' }}>{kt.ingredients}: {p.ingredients}</p>}
      {p.sizes.length > 0 && (
        <>
          <h4 style={{ margin: '10px 0' }}>{kt.size} <span className="badge warn">مطلوب</span></h4>
          {p.sizes.map((s) => (
            <label key={s.id} className={`opt ${sizeId === s.id ? 'on' : ''}`}>
              <input type="radio" name="p-size" checked={sizeId === s.id} onChange={() => setSizeId(s.id)} /><span className="grow">{s.name}{!!s.bulkMin && !!s.bulkPrice && <span className="hint" style={{ display: 'block' }} data-bulk>{s.bulkMin} قطع أو أكثر: {money(s.bulkPrice)} للقطعة</span>}</span><span>{sizePrice(p, s) < s.price && <span className="old">{money(s.price)} </span>}<b className="price">{money(sizePrice(p, s))}</b></span>
            </label>
          ))}
        </>
      )}
      {p.optionGroups.map((g) => (
        <div key={g.id}>
          <h4 style={{ margin: '14px 0 8px' }}>{g.name} {g.required ? <span className="badge warn">مطلوب</span> : <span className="badge">اختياري</span>}</h4>
          {g.options.map((o) => {
            const on = optionIds.includes(o.id);
            return (
              <label key={o.id} className={`opt ${on ? 'on' : ''}`}>
                <input type={g.multiple ? 'checkbox' : 'radio'} name={`p-${g.id}`} readOnly checked={on} onClick={() => toggleOpt(g.id, o.id, g.multiple)} /><span className="grow">{o.name}</span>
                <span className={o.price ? 'price' : 'muted small'}>{o.price ? `+${money(o.price)}` : 'مجاني'}</span>
              </label>
            );
          })}
        </div>
      ))}
      <div className="field" style={{ marginTop: 12 }}><label htmlFor="p-note">ملاحظات خاصة</label><textarea id="p-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: بدون بصل" /></div>
      <div className="sticky-bar row">
        <div className="qty"><button onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="إنقاص"><Minus size={16} /></button><b>{qty}</b><button onClick={() => setQty((q) => Math.min(maxQty, q + 1))} aria-label="زيادة"><Plus size={16} /></button></div>
        <button className="btn grow" onClick={(e) => add(e.currentTarget)} disabled={disabled}>{disabled ? 'غير متاح الآن' : `${edit ? 'تحديث' : 'أضف'} • ${money(unit * qty)}`}</button>
      </div>
    </Modal>
  );
}
