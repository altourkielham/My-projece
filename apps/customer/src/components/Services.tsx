import { useNavigate } from 'react-router-dom';
import { SectionIcon } from '@shared/components/icons';
import { useToast } from '@shared/components/ui';
import { img, useConfig } from '@shared/client';
import type { Section } from '@shared/types';

/** Page that lists the stores of a section. */
export const listOf = (t: Section) => (t.link.type === 'partners' ? `/section/${t.id}` : `/restaurants?kind=${t.link.kind || t.kind}`);
export function useOpenSection() {
  const nav = useNavigate(); const toast = useToast(); const all = useConfig().config.sections;
  return (t: Section) => {
    if (t.comingSoon) return toast(`قسم «${t.name}» قريباً`);
    if (all.some((x) => x.parentId === t.id)) return nav(`/section/${t.id}`);
    if (t.link.type === 'partner' && t.link.partnerId) return nav(`/r/${t.link.partnerId}`);
    if (t.link.type === 'url' && t.link.url) return window.open(t.link.url, '_blank', 'noopener');
    nav(listOf(t));
  };
}
/** Section tiles exactly as arranged by the admin. */
export function Services({ parentId = null }: { parentId?: string | null }) {
  const tiles = useConfig().config.sections.filter((t) => t.parentId === parentId); const open = useOpenSection(); if (!tiles.length) return null;
  return (
    <div className="services" style={{ gridTemplateColumns: `repeat(${tiles.length <= 5 ? Math.max(tiles.length, 3) : 4}, 1fr)` }}>
      {tiles.map((t) => <button key={t.id} className={`svc ${t.comingSoon ? 'soon' : ''}`} onClick={() => open(t)}><span className="tile">{t.image ? <img src={img(t.image)} alt="" loading="lazy" draggable={false} /> : <SectionIcon name={t.icon} />}{t.comingSoon && <em>قريباً</em>}</span><b>{t.name}</b></button>)}
    </div>
  );
}
