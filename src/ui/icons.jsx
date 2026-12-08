import React from 'react';

// Schlichte Sport-Symbole (Linien, 24×24, runde Enden) statt Emojis – einheitlich und in jeder Farbe darstellbar.
const P = {
  run: (
    <>
      <circle cx="15.5" cy="3.8" r="2.2" />
      <path d="M14.5 7.5 10.8 14.2M13.2 9.4 7.8 10.8M13.9 8.6l4.1 3M10.8 14.2l4.2 3-1.6 4.8M10.8 14.2 6.8 18.5H3" />
    </>
  ),
  skate: (
    <>
      <circle cx="13" cy="3.8" r="2" />
      <path d="M12.3 7 10 13M11.3 8.6 7.5 12M11.8 8.4l3.4 3.4M10 13l3.3 3.6.7 3.4M10 13l-2.4 3.8L7 20M7.5 12 4.5 20.5M15.2 11.8l1.8 8.2M2.5 21.5 10 20M12 21l9-1.8" />
    </>
  ),
  classic: (
    <>
      <circle cx="12" cy="3.8" r="2" />
      <path d="M11.4 7 9.5 13M10.6 8.6 6.5 11.5M11 8.4l4 2.6M9.5 13l3.5 3-1 4M9.5 13l-2.3 3.6L5.5 20M6.5 11.5 5 20.5M15 11l1 9.5M2.5 21h19" />
    </>
  ),
  roller: (
    <>
      <circle cx="12" cy="3.8" r="2" />
      <path d="M11.4 7 9.5 13M10.6 8.6 6.5 11.5M11 8.4l4 2.6M9.5 13l3.5 3-1 3M9.5 13l-2.3 3.6-.7 2.4M6.5 11.5 5 19.5M15 11l1 8.5M3.5 19.5h16" />
      <circle cx="5" cy="21.2" r="1.3" />
      <circle cx="18" cy="21.2" r="1.3" />
    </>
  ),
  skierg: (
    <>
      <path d="M18 2.5v18.5M15 21h6M18 4.5l-6.5 4" />
      <circle cx="8.5" cy="5" r="2" />
      <path d="M8.5 8 7.5 14M8.3 9.2l3.2-.7M7.5 14l1.5 7M7.5 14 5.5 21" />
    </>
  ),
  bike: (
    <>
      <circle cx="5.5" cy="16.5" r="3.8" />
      <circle cx="18.5" cy="16.5" r="3.8" />
      <path d="M5.5 16.5 9.5 9h6l3 7.5M9.5 9l3 7.5h-7M15.5 9l-1-3h2.5M8 7.5h3" />
    </>
  ),
  swim: (
    <>
      <circle cx="16.5" cy="6.5" r="2" />
      <path d="M4 12.5 9 9l4.5 3 2.5-1.5M2 17c1.7-1.3 3.3-1.3 5 0s3.3 1.3 5 0 3.3-1.3 5 0 3.3 1.3 5 0M2 21c1.7-1.3 3.3-1.3 5 0s3.3 1.3 5 0 3.3-1.3 5 0 3.3 1.3 5 0" />
    </>
  ),
  strength: <path d="M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11" />,
  hike: (
    <>
      <path d="m2 20 7-12 4 6.5 3-4 6 9.5Z" />
      <path d="M9 8V3.5l3 1.5-3 1.5" />
    </>
  ),
  row: (
    <>
      <path d="M2.5 16.5c5 3.5 14 3.5 19 0M5 5.5l14 12" />
      <circle cx="10.5" cy="8" r="1.8" />
      <path d="M10 10.2 9 14.5h4" />
    </>
  ),
  bikeerg: (
    <>
      <circle cx="9" cy="12" r="5" />
      <path d="M9 12h6.5l2-4h2.5M15.5 12l1.5 8M4 20.5h16M9 17v3.5" />
    </>
  ),
  mobility: (
    <>
      <circle cx="12" cy="4.5" r="2" />
      <path d="M4.5 10h15M12 7.5v6.5M12 14l-4.5 6.5M12 14l4.5 6.5" />
    </>
  ),
  race: <path d="M5 21V3.5M5 4h12l-2.5 4L17 12H5" />,
  rest: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />,
  other: <path d="M2.5 12h4l3-7 5 14 3-7h4" />,
};
const KEY = {
  run: 'run', xc_skate: 'skate', xc_classic: 'classic', rollerski_skate: 'roller', rollerski_classic: 'roller', rollerski: 'roller',
  skierg: 'skierg', bike: 'bike', swim: 'swim', strength: 'strength', hike: 'hike', row: 'row', bikeerg: 'bikeerg', mobility: 'mobility',
  race: 'race', rest: 'rest',
};

export function SportIcon({ sport, size = 22, stroke = 1.9, className = '', title }) {
  const k = KEY[sport] || 'other';
  return (
    <svg className={`sport-ico ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {P[k]}
    </svg>
  );
}

// Art der Einheit für die farbige Kachel: Zone, lange Einheit, Kraft, Rennen, Ruhe.
export function tileKind(item = {}) {
  if (item.kind === 'race' || /^Rennen:/.test(item.title || '')) return 'race';
  if (item.sport === 'strength' || item.zone === 'Kraft') return 'strength';
  if (item.kind === 'long' || /lang/i.test(item.title || '') && (item.zone === 'I1' || !item.zone)) return 'long';
  const z = item.zone || item.mainZone;
  return /^I[1-5]$/.test(z) ? z.toLowerCase() : 'i1';
}

// Farbige Kachel mit weißem Sport-Symbol (Farbe = Art der Einheit).
export function SessionTile({ item = {}, size = 44, done = false }) {
  const kind = tileKind(item);
  return (
    <span className={`tile tile-${kind}${done ? ' tile-done' : ''}`} style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}>
      <SportIcon sport={kind === 'race' && !item.sport ? 'race' : item.sport} size={Math.round(size * 0.55)} stroke={size < 34 ? 2.1 : 1.9} />
    </span>
  );
}
export const TILE_LABEL = { i1: 'Locker', i2: 'Zügig', i3: 'Schwelle', i4: 'Intervalle', i5: 'Sehr hart', long: 'Lang', strength: 'Kraft', race: 'Rennen' };
