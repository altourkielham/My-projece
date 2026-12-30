import { RotateCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '@shared/client';
import { useAction, useToast } from '@shared/components/ui';
import type { CartLine, Category, Order, Partner, Product } from '@shared/types';
import { C } from '../cart';

/** Matches an old order against today's menu: same product, size and extras by name, at today's prices. */
export function match(o: Order, menu: Product[], cats: Category[]) {
  const lines: Omit<CartLine, 'key'>[] = []; const missing: string[] = [];
  for (const i of o.items) {
    const p = menu.find((x) => x.id === i.productId && (!x.categoryId || cats.some((c) => c.id === x.categoryId))); const size = p?.sizes.find((s) => s.name === i.sizeName); const all = p?.optionGroups.flatMap((g) => g.options) ?? []; const picks = i.options.map((x) => all.find((y) => y.name === x.name)?.id);
    const ok = p && p.available && p.stock !== 0 && (p.sizes.length ? !!size : !i.sizeName) && !picks.includes(undefined) && p.optionGroups.every((g) => !g.required || g.options.some((x) => picks.includes(x.id)));
    if (ok) lines.push({ productId: p.id, sizeId: size?.id ?? null, optionIds: picks as string[], qty: Math.min(i.qty, p.stock ?? 99, 99), note: i.note, snapshot: p }); else missing.push([i.name, i.sizeName].filter(Boolean).join(' '));
  }
  return { lines, missing };
}
export function Reorder({ o, className = 'btn' }: { o: Order; className?: string }) {
  const nav = useNavigate(); const toast = useToast(); const { run, busy } = useAction();
  const again = () => run(async () => {
    const r = await api<{ partner: Partner; categories: Category[]; products: Product[] }>('GET', `/api/partners/${o.partnerId}`).catch((e) => { throw e.status === 404 ? new Error('هذا المتجر لم يعد متاحاً') : e; }); const { lines, missing } = match(o, r.products, r.categories);
    if (!lines.length) throw new Error('أصناف هذا الطلب غير متوفرة الآن'); if (C.busy() && !window.confirm('ستحل أصناف هذا الطلب محل ما في سلتك. متابعة؟')) return;
    C.replace(o.partnerId, lines); if (missing.length) toast(`غير متوفر الآن: ${missing.join('، ')}`, 'bad'); nav('/cart');
  });
  return <button type="button" className={className} data-reorder={o.id} disabled={busy} onClick={again}><RotateCw size={16} />اطلب مرة أخرى</button>;
}
