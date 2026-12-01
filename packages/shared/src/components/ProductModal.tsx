import { useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { A, lineUnit, useDB } from '../store';
import { KIND_TEXT, flyToCart, kindOf, sizePrice } from '../utils';
import type { CartLine, Product } from '../types';
import { Modal, useMoney, useToast } from './ui';
import { Gallery, picsOf } from './Gallery';

export function ProductImage({ p, className = 'img' }: { p: Product; className?: string }) {
  return p.image ? <img className={className} src={p.image} alt={p.name} loading="lazy" /> : <div className={`${className} ph`}><span style={{ fontSize: '1.6rem' }}>🍽️</span></div>;
}

export function ProductModal({ p, onClose, edit, disabled }: { p: Product; onClose: () => void; edit?: CartLine; disabled?: boolean }) {
  const money = useMoney();
  const toast = useToast();
  const kt = KIND_TEXT[kindOf(useDB().restaurants.find((x) => x.id === p.restaurantId) || ({} as never))];
  const [sizeId, setSizeId] = useState<string | null>(edit ? edit.sizeId : p.sizes[0]?.id ?? null);
  const [optionIds, setOptionIds] = useState<string[]>(edit?.optionIds || []);
  const [qty, setQty] = useState(edit?.qty || 1);
  const [note, setNote] = useState(edit?.note || '');
  const maxQty = p.stock ?? 99;
  const { unit } = useMemo(() => lineUnit(p, { sizeId, optionIds }), [p, sizeId, optionIds]);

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
    if (edit) A.setLineQty(edit.key, 0);
    const line = { productId: p.id, sizeId, optionIds, qty, note: note.trim() };
    const r = A.addToCart(p.restaurantId, line);
    if (!r.ok) {
      if (!window.confirm('سلتك تحتوي على طلبات من جهة أخرى. هل تريد إفراغها والبدء بطلب جديد؟')) return;
      A.clearCartAndAdd(p.restaurantId, line);
    }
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
            <div key={s.id} className={`opt ${sizeId === s.id ? 'on' : ''}`} onClick={() => setSizeId(s.id)}>
              <input type="radio" readOnly checked={sizeId === s.id} /><span className="grow">{s.name}</span><span>{sizePrice(p, s) < s.price && <span className="old">{money(s.price)} </span>}<b className="price">{money(sizePrice(p, s))}</b></span>
            </div>
          ))}
        </>
      )}
      {p.optionGroups.map((g) => (
        <div key={g.id}>
          <h4 style={{ margin: '14px 0 8px' }}>{g.name} {g.required ? <span className="badge warn">مطلوب</span> : <span className="badge">اختياري</span>}</h4>
          {g.options.map((o) => {
            const on = optionIds.includes(o.id);
            return (
              <div key={o.id} className={`opt ${on ? 'on' : ''}`} onClick={() => toggleOpt(g.id, o.id, g.multiple)}>
                <input type={g.multiple ? 'checkbox' : 'radio'} readOnly checked={on} /><span className="grow">{o.name}</span>
                <span className={o.price ? 'price' : 'muted small'}>{o.price ? `+${money(o.price)}` : 'مجاني'}</span>
              </div>
            );
          })}
        </div>
      ))}
      <div className="field" style={{ marginTop: 12 }}><label>ملاحظات خاصة</label><textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: بدون بصل" /></div>
      <div className="sticky-bar row">
        <div className="qty"><button onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="إنقاص"><Minus size={16} /></button><b>{qty}</b><button onClick={() => setQty((q) => Math.min(maxQty, q + 1))} aria-label="زيادة"><Plus size={16} /></button></div>
        <button className="btn grow" onClick={(e) => add(e.currentTarget)} disabled={disabled}>{disabled ? 'غير متاح الآن' : `${edit ? 'تحديث' : 'أضف'} • ${money(unit * qty)}`}</button>
      </div>
    </Modal>
  );
}
