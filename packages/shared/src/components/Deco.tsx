/** Small illustrated food/delivery graphics used by the splash, hero and welcome animations. */
export const Pizza = ({ size = 90 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="46" fill="#E9A23B" /><circle cx="50" cy="50" r="38" fill="#F6C453" />
    <circle cx="50" cy="50" r="38" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="2" strokeDasharray="4 6" />
    {[[36, 34], [62, 38], [44, 60], [66, 62], [30, 56], [54, 24]].map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r="7" fill="#C8382B" /><circle cx={x - 2} cy={y - 2} r="2" fill="#E2584A" /></g>)}
    <path d="M50 12 L50 88 M12 50 L88 50 M23 23 L77 77 M77 23 L23 77" stroke="#E9A23B" strokeWidth="1.5" strokeOpacity=".7" />
    <circle cx="68" cy="44" r="3" fill="#3C8D3F" /><circle cx="40" cy="46" r="3" fill="#3C8D3F" /><circle cx="56" cy="72" r="3" fill="#3C8D3F" />
  </svg>
);
export const Cup = ({ size = 70 }: { size?: number }) => (
  <svg width={size} height={size * 1.4} viewBox="0 0 60 84" aria-hidden="true">
    <rect x="29" y="2" width="4" height="22" rx="2" fill="#fff" transform="rotate(14 31 13)" /><rect x="6" y="22" width="48" height="8" rx="4" fill="#fff" />
    <path d="M10 30 H50 L45 78 Q44.5 82 40 82 H20 Q15.5 82 15 78 Z" fill="#E5382E" /><path d="M12 44 H48 L47 54 H13 Z" fill="#fff" fillOpacity=".9" />
    <circle cx="30" cy="49" r="3.5" fill="#E5382E" />
  </svg>
);
export const Burger = ({ size = 84 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
    <path d="M12 44 Q12 14 50 14 Q88 14 88 44 Z" fill="#E0893A" />{[[34, 26], [50, 22], [66, 27], [44, 34], [60, 36]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="3.5" ry="2" fill="#FBE4B4" />)}
    <path d="M10 50 Q20 58 30 50 T50 50 T70 50 T90 50 V56 H10 Z" fill="#59A64B" /><rect x="12" y="56" width="76" height="12" rx="6" fill="#6B3A22" />
    <path d="M14 68 H86 L80 74 H20 Z" fill="#F3C13A" /><path d="M12 76 H88 Q88 90 50 90 Q12 90 12 76 Z" fill="#E0893A" />
  </svg>
);

/** Delivery scooter with a branded box. Wheels spin via CSS (.wheel). */
export function Scooter({ box = '#fff', accent = '#F26A1B' }: { box?: string; accent?: string }) {
  const wheel = (cx: number) => (
    <g className="wheel" style={{ transformOrigin: `${cx}px 70px` }}>
      <circle cx={cx} cy="70" r="14" fill="#1b110c" /><circle cx={cx} cy="70" r="6" fill="#d9cfc7" />
      <path d={`M${cx - 14} 70 H${cx + 14} M${cx} 56 V84`} stroke="#d9cfc7" strokeWidth="2" />
    </g>
  );
  return (
    <svg viewBox="0 0 170 100" width="170" height="100" aria-hidden="true" style={{ direction: 'ltr', overflow: 'visible' }}>
      <ellipse cx="85" cy="88" rx="64" ry="4" fill="#000" opacity=".18" />
      <g className="rider">
        <rect x="6" y="22" width="46" height="36" rx="7" fill={box} /><rect x="6" y="34" width="46" height="7" fill={accent} /><circle cx="29" cy="50" r="3.5" fill={accent} />
        <path d="M46 62 H112 L120 48 H132 L128 70 H52 Z" fill={accent} /><rect x="52" y="52" width="40" height="8" rx="4" fill="#2b1a12" />
        <path d="M122 70 L112 30" stroke="#2b1a12" strokeWidth="7" strokeLinecap="round" /><path d="M104 28 H122" stroke="#2b1a12" strokeWidth="6" strokeLinecap="round" />
        <path d="M78 52 L70 20" stroke="#2b1a12" strokeWidth="11" strokeLinecap="round" /><circle cx="73" cy="9" r="9" fill="#f2c6a0" /><path d="M64 8 Q73 -4 83 8 Z" fill={accent} />
        <path d="M76 26 L110 30" stroke="#2b1a12" strokeWidth="6" strokeLinecap="round" /><path d="M72 52 L96 64" stroke="#1b110c" strokeWidth="7" strokeLinecap="round" />
      </g>
      {wheel(34)}{wheel(128)}
    </svg>
  );
}
