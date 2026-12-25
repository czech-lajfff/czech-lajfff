// Lidé v interiérech (C2c #66), čistá logika bez three.js: obsazenost podle druhu podniku a hodiny a výběr postav
// z míst, která interiér nabízí (obsluha, sedadla, stání u exponátů a ve frontě, trasy návštěvníků). Interiér místa
// popíše při stavbě (`InteriorCast`), `InteriorCrowd` z výběru vytvoří postavy ve vlastním vykreslovači.
import { mulberry32 } from '../core/util';

/** druh obsazenosti (podniky podle typu interiéru, terminál letiště) */
export type OccupancyKind = 'pub' | 'restaurant' | 'cafe' | 'fast_food' | 'shop' | 'museum' | 'church' | 'theatre' | 'office' | 'terminal' | 'market';

/** místo, kde postava stojí (x, z v interiéru; natočení 0 = obličej na +z) */
export interface CastSpot { x: number; z: number; heading: number }
/** sedadlo: horní plocha sedáku ve výšce `top` (postava sedí pánví nad bodem, stehna míří ve směru natočení) */
export interface CastSeat extends CastSpot { top: number }

type Waypoint = { x: number; z: number };
/** Obsluha v hospodě a restauraci obejde pult za jeho koncem a vrací se stejnou uličkou. */
export function serviceRoute(home: Waypoint, tables: readonly Waypoint[]): Waypoint[] {
  const right = tables.filter(table => table.x > 0);
  if (!right.length) return [];
  const x = Math.max(...right.map(table => table.x)) + 1.65;
  const corner = { x, z: home.z };
  return [corner, ...right.map(table => ({ x, z: table.z })), corner, { x: home.x, z: home.z }];
}

export interface InteriorCast {
  kind: OccupancyKind;
  /** obsluha, personál (vždy, nejvýš `staffMax`) */
  staff: (CastSpot & { route?: Waypoint[] })[];
  /** sedící hosté a diváci */
  seats: CastSeat[];
  /** stojící (u exponátů, u regálů, ve frontě) */
  stands: CastSpot[];
  /** chodící návštěvníci: trasy (smyčky bodů) */
  routes: { x: number; z: number }[][];
  /** barva oblečení obsluhy (jednotná) */
  uniform?: number;
}

export type CastRole = 'staff' | 'seat' | 'stand' | 'walk';
export interface CastPerson { role: CastRole; seed: number; x: number; z: number; heading: number; top?: number; route?: { x: number; z: number }[] }

/**
 * Obsazenost 0–1 podle hodiny (lineárně mezi hodnotami po 3 h: 0, 3, 6, …, 21 h). Hospoda večer, kavárna dopoledne
 * a odpoledne, rychlé občerstvení v poledne a večer, obchody přes den, muzea 10–18 h, divadlo při večerním
 * představení, terminál od rána do večera (první odlety kolem 6. hodiny).
 */
const OCC: Record<OccupancyKind, readonly number[]> = {
  //          0     3     6     9     12    15    18    21
  pub:        [0.35, 0.05, 0.05, 0.1, 0.45, 0.5, 0.9, 1],
  restaurant: [0.1, 0.02, 0.05, 0.15, 0.85, 0.4, 0.9, 0.7],
  cafe:       [0.05, 0.02, 0.2, 0.75, 0.7, 0.85, 0.5, 0.25],
  fast_food:  [0.25, 0.1, 0.2, 0.4, 0.9, 0.6, 0.85, 0.55],
  shop:       [0.02, 0.02, 0.25, 0.6, 0.7, 0.75, 0.7, 0.2],
  museum:     [0.02, 0.02, 0.02, 0.45, 0.8, 0.85, 0.4, 0.05],
  church:     [0.02, 0.02, 0.15, 0.3, 0.25, 0.25, 0.35, 0.1],
  theatre:    [0.05, 0.02, 0.02, 0.1, 0.15, 0.2, 0.75, 0.9],
  office:     [0.05, 0.05, 0.2, 0.7, 0.6, 0.65, 0.35, 0.1],
  terminal:   [0.15, 0.1, 0.85, 0.7, 0.65, 0.8, 0.75, 0.45],
  market:     [0.02, 0.02, 0.3, 0.8, 0.75, 0.55, 0.05, 0.02],
};

export function occupancy(kind: OccupancyKind, hours: number): number {
  const v = OCC[kind], x = ((((hours % 24) + 24) % 24) / 3), i = Math.floor(x), f = x - i;
  return v[i % 8] + (v[(i + 1) % 8] - v[i % 8]) * f;
}

/** nejvýš tolik postav v interiéru (jeden vykreslovač, LOD0 do 24) */
export const INTERIOR_MAX = 40;
/** počet obsluhy podle druhu */
const STAFF: Record<OccupancyKind, number> = { pub: 2, restaurant: 2, cafe: 1, fast_food: 2, shop: 1, museum: 1, church: 0, theatre: 1, office: 1, terminal: 6, market: 10 };

/** deterministické promíchání (Fisher–Yates) */
function shuffled<T>(a: readonly T[], r: () => number): T[] {
  const o = a.slice();
  for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
  return o;
}

/**
 * Výběr postav: obsluha vždy (i v noci, interiér je otevřený), hosté podle obsazenosti na náhodně vybraných
 * sedadlech a místech ke stání, chodci po trasách. Stejný `seed` a hodina dávají stejný výběr.
 */
export function castPeople(cast: InteriorCast, hours: number, seed: number, max = INTERIOR_MAX): CastPerson[] {
  const r = mulberry32(seed ^ 0x1c2c);
  r();
  const occ = occupancy(cast.kind, hours);
  const out: CastPerson[] = [];
  const nextSeed = () => (seed * 31 + out.length * 7919 + 1) | 0;
  for (const s of cast.staff.slice(0, STAFF[cast.kind])) out.push({ role: 'staff', seed: nextSeed(), ...s });
  const take = (n: number) => Math.min(n, Math.max(0, max - out.length));
  const nSeat = take(Math.round(cast.seats.length * occ * (0.8 + r() * 0.4)));
  for (const s of shuffled(cast.seats, r).slice(0, nSeat)) out.push({ role: 'seat', seed: nextSeed(), ...s });
  const nStand = take(Math.round(cast.stands.length * occ * (0.7 + r() * 0.5)));
  for (const s of shuffled(cast.stands, r).slice(0, nStand)) out.push({ role: 'stand', seed: nextSeed(), ...s });
  const nWalk = take(Math.round(cast.routes.length * Math.min(1, occ * 1.3)));
  for (const route of shuffled(cast.routes, r).slice(0, nWalk)) {
    // začátek na náhodném bodu trasy (trasa se otočí, aby první cíl byl další bod)
    const k = Math.floor(r() * route.length), rot = route.slice(k).concat(route.slice(0, k));
    out.push({ role: 'walk', seed: nextSeed(), x: rot[0].x, z: rot[0].z, heading: 0, route: rot.slice(1).concat(rot[0]) });
  }
  return out;
}

