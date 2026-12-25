// Hustota chodců podle místa (#213): Královská cesta a rušné ulice centra, vstupy do metra a zastávky MHD.
// Čistá logika: násobek váhy zdroje tras chodců (ulice, náměstí) podle jména ulice a blízkosti míst, kde lidé
// přestupují. Pedestrians podle váhy vybírá, kde chodec vznikne, a ze součtu vah v okolí odvozuje jejich počet.
import type { MetroStation, TransitRoute } from '../data/types';
import type { CrowdOrigin } from '../people/generator';

/**
 * Královská cesta (korunovační cesta českých králů): Prašná brána, Celetná, Staroměstské a Malé náměstí, Karlova,
 * Křižovnické náměstí, Karlův most, Mostecká, Malostranské náměstí, Nerudova, Ke Hradu a Hradčanské náměstí.
 */
export const ROYAL_ROUTE = [
  'Celetná', 'Staroměstské náměstí', 'Malé náměstí', 'Karlova', 'Křižovnické náměstí', 'Karlův most', 'Mostecká',
  'Malostranské náměstí', 'Nerudova', 'Ke Hradu', 'Hradčanské náměstí',
];
/** další pěší osy centra: Můstek, Na Příkopě, spojky ke Staroměstskému náměstí, Národní a 28. října, Pařížská */
export const BUSY_STREETS = [
  'Na Příkopě', 'Na Můstku', 'Melantrichova', 'Železná', '28. října', 'Národní', 'Pařížská', 'Václavské náměstí',
];
// V husté síti Starého Města byl násobek 3 příliš slabý proti váze okolních náměstí a spojek.
export const ROYAL_BOOST = 5;
export const BUSY_BOOST = 2;
/** Expand shopfronts only where the pedestrian activity weight shows meaningful footfall. */
export const SHOP_FRONTAGE_WEIGHT = 1.2;

/** místo, kolem kterého je víc lidí: boost = násobek váhy u středu, r = dosah (m) */
export interface CrowdSpot { x: number; z: number; boost: number; r: number }
/** vstup do metra: lidé přicházejí a odcházejí ze všech stran */
export const METRO_SPOT = { boost: 2.2, r: 50 };
/** zastávka tramvaje a autobusu: méně než metro */
export const TRAM_SPOT = { boost: 1.5, r: 35 };
export const BUS_SPOT = { boost: 1.25, r: 30 };

/** násobek podle jména ulice (jen v historickém jádru: jména ulic se mimo centrum mohou opakovat) */
export function nameBoost(name: string | undefined, core: boolean): number {
  if (!name || !core) return 1;
  if (ROYAL_ROUTE.includes(name)) return ROYAL_BOOST;
  if (BUSY_STREETS.includes(name)) return BUSY_BOOST;
  return 1;
}

/** kdo tudy chodí: na Královské cestě s Karlovým mostem a hlavními náměstími hlavně hosté města, jinde místní */
export function crowdOrigin(name: string | undefined, core: boolean): CrowdOrigin {
  return core && name !== undefined && ROYAL_ROUTE.includes(name) ? 'centre' : 'local';
}

/** Reuse the pedestrian system's street-name and nearby transport-stop weights. */
export function roadCrowdWeight(name: string | undefined, core: boolean, points: ArrayLike<number>, places: Pick<CrowdPlaces, 'along'>): number {
  return Math.max(nameBoost(name, core), places.along(points));
}

/** násobek od jednoho místa ve vzdálenosti d: u středu boost, k okraji dosahu lineárně k 1 */
export function spotBoost(s: CrowdSpot, d: number): number {
  return d >= s.r ? 1 : 1 + (s.boost - 1) * (1 - d / s.r);
}

/** místa ze vstupů do metra a zastávek povrchové MHD (každá zastávka jednou, i když jí projíždí víc linek) */
export function crowdSpots(stations: MetroStation[], routes: TransitRoute[]): CrowdSpot[] {
  const out: CrowdSpot[] = [];
  for (const st of stations) for (const e of st.entrances) out.push({ x: e.x, z: e.z, ...METRO_SPOT });
  const seen = new Set<string>();
  for (const r of routes) {
    const spot = r.mode === 'tram' ? TRAM_SPOT : r.mode === 'bus' || r.mode === 'trolleybus' ? BUS_SPOT : null;
    if (!spot) continue;
    for (const v of r.variants) for (const s of v.stops) {
      const k = `${Math.round(s.x / 5)},${Math.round(s.z / 5)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ x: s.x, z: s.z, ...spot });
    }
  }
  return out;
}

/** místa v mřížce: dotaz na největší násobek v bodě nebo podél lomené čáry */
export class CrowdPlaces {
  private cells = new Map<number, CrowdSpot[]>();
  private static readonly CELL = 100;

  constructor(spots: CrowdSpot[]) {
    const c = CrowdPlaces.CELL;
    for (const s of spots) {
      for (let iz = Math.floor((s.z - s.r) / c); iz <= Math.floor((s.z + s.r) / c); iz++) {
        for (let ix = Math.floor((s.x - s.r) / c); ix <= Math.floor((s.x + s.r) / c); ix++) {
          const k = (ix + 32768) * 65536 + (iz + 32768);
          let a = this.cells.get(k);
          if (!a) { a = []; this.cells.set(k, a); }
          a.push(s);
        }
      }
    }
  }

  /** největší násobek v bodě */
  at(x: number, z: number): number {
    const c = CrowdPlaces.CELL;
    const a = this.cells.get((Math.floor(x / c) + 32768) * 65536 + (Math.floor(z / c) + 32768));
    if (!a) return 1;
    let b = 1;
    for (const s of a) b = Math.max(b, spotBoost(s, Math.hypot(x - s.x, z - s.z)));
    return b;
  }

  /** největší násobek podél lomené čáry [x0, z0, x1, z1, …] (nejbližší bod každého úseku k místu) */
  along(p: ArrayLike<number>): number {
    if (p.length < 4) return p.length >= 2 ? this.at(p[0], p[1]) : 1;
    const c = CrowdPlaces.CELL;
    let b = 1;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
      // místa jsou vložená do všech buněk svého dosahu: stačí buňky, kterými úsek prochází
      for (let iz = Math.floor(Math.min(az, bz) / c); iz <= Math.floor(Math.max(az, bz) / c); iz++) {
        for (let ix = Math.floor(Math.min(ax, bx) / c); ix <= Math.floor(Math.max(ax, bx) / c); ix++) {
          const a = this.cells.get((ix + 32768) * 65536 + (iz + 32768));
          if (!a) continue;
          for (const s of a) {
            const t = Math.max(0, Math.min(1, ((s.x - ax) * ex + (s.z - az) * ez) / l2));
            b = Math.max(b, spotBoost(s, Math.hypot(ax + ex * t - s.x, az + ez * t - s.z)));
          }
        }
      }
    }
    return b;
  }
}
