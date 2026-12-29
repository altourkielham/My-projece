import { Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { KINDS } from '@shared/utils';
import type { PartnerName } from '@shared/types';

/** Finds a store by name among thousands without drawing them all. */
export function StorePick({ stores, skip, onPick, label = 'ابحث عن متجر لإضافته' }: { stores: PartnerName[]; skip: string[]; onPick: (id: string) => void; label?: string }) {
  const [q, setQ] = useState(''); const left = useMemo(() => { const no = new Set(skip); return stores.filter((p) => !no.has(p.id) && p.name.includes(q.trim())); }, [stores, skip, q]);
  return <div data-store-pick><div className="search-bar" style={{ margin: '12px 0 8px' }}><Search size={18} color="var(--muted)" /><input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} placeholder={label} aria-label={label} /></div>
    {left.slice(0, 8).map((p) => <button type="button" key={p.id} className="opt" style={{ width: '100%' }} onClick={() => onPick(p.id)}><Plus size={16} /><span className="grow" style={{ textAlign: 'start' }}>{p.name}</span><span className="small muted">{KINDS[p.kind]?.one}</span></button>)}{left.length > 8 && <div className="small muted">و{(left.length - 8).toLocaleString('en-US')} غيرها. اكتب جزءاً من الاسم.</div>}{!left.length && <div className="small muted">لا متجر بهذا الاسم خارج القائمة</div>}</div>;
}
