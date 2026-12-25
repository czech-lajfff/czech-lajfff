// Kdy a kde se noční sraz koná (#1144). Nic se neukládá: stejná noc dá vždy stejná místa. Čistá logika.
import { mulberry32 } from '../core/util';

export interface MeetSite {
  id: string;
  x: number;
  z: number;
  /** směr uličky mezi oběma řadami aut */
  h: number;
  /** ulice, podle které se místo popisuje */
  street: string;
}

/**
 * Velká povrchová parkoviště z OSM (ODbL) u víceproudých tříd a stranou od domů, `id` = OSM cesta. Bod a směr jsou místo
 * v obrysu plochy, kde se vejde obdélník aspoň 31 × 32 m bez budov. Jsou to místa simulace, ne tvrzení, že se na nich
 * srazy skutečně konají.
 */
export const MEET_SITES: readonly MeetSite[] = [
  { id: 'w25549310', x: 3069.5, z: 5280.5, h: 0.524, street: '5. května' },
  { id: 'w1112086284', x: 1536.2, z: -2079.4, h: 1.571, street: 'Argentinská' },
  { id: 'w59248404', x: 4317.9, z: -4528.1, h: 0.262, street: 'Vysočanská' },
  { id: 'w683352770', x: 3498, z: 2267.8, h: 1.571, street: 'U Slavie' },
  { id: 'w364337362', x: -4624.3, z: 2112.4, h: 0.262, street: 'Plzeňská' },
  { id: 'w367289443', x: -4347.2, z: 4206, h: 1.309, street: 'Radlická' },
];

export const MEET_HOURS = { from: 22, to: 4 } as const;

/** hodina noci od 22 h (0–6), nebo null mimo dobu srazů */
export function nightHour(hours: number): number | null {
  const h = ((hours % 24) + 24) % 24;
  if (h >= MEET_HOURS.from) return h - MEET_HOURS.from;
  return h < MEET_HOURS.to ? h + 24 - MEET_HOURS.from : null;
}

export interface MeetNow {
  /** pořadové číslo pražského dne a den v týdnu (0 = neděle) podle hodin simulace */
  day: number;
  wd: number;
  hours: number;
  /** mokro a sníh 0–1 */
  wet: number;
  snow: number;
}

export interface Meet {
  site: MeetSite;
  /** začátek a konec v hodinách od 22 h */
  from: number;
  to: number;
  /** počet aut na místě */
  cars: number;
  seed: number;
}

/** podíl míst, na kterých se za sucha něco děje: v noci na sobotu a na neděli víc */
const chance = (nightWd: number): number => (nightWd === 5 || nightWd === 6 ? 0.55 : nightWd === 4 ? 0.25 : 0.12);

/** na mokru přijede méně lidí, na sněhu skoro nikdo */
export const weatherTurnout = (wet: number, snow: number): number =>
  (1 - 0.6 * Math.min(1, Math.max(0, wet))) * (1 - 0.85 * Math.min(1, Math.max(0, snow)));

/** Srazy, které právě probíhají. Po půlnoci platí stále noc, která začala předchozí den. */
export function meetsNow(o: MeetNow, sites: readonly MeetSite[] = MEET_SITES): Meet[] {
  const at = nightHour(o.hours);
  if (at === null) return [];
  const late = at >= 2, night = late ? o.day - 1 : o.day, wd = late ? (o.wd + 6) % 7 : o.wd;
  const p = chance(wd) * weatherTurnout(o.wet, o.snow);
  const out: Meet[] = [];
  sites.forEach((s, i) => {
    const seed = (Math.imul(night, 7919) + i * 104729) >>> 0, rnd = mulberry32(seed);
    const u = rnd(), from = rnd() * 1.5, to = Math.min(6, from + 2 + rnd() * 2.5), cars = 6 + Math.floor(rnd() * 5);
    if (u < p && at >= from && at < to) out.push({ site: s, from, to, cars, seed });
  });
  return out;
}
