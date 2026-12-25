// Národní muzeum (historická budova): společný předpis pro běžný model (nationalMuseum.ts) i podrobný model Ultra.
// Půdorys, střechy, tambur a báně jsou z 3D modelu budov IPR Praha (CC BY 4.0, list Praha 6-2), osy a výšky řad oken, sloupy
// a rampa z fotografií (docs/ultra-pamatky-2.md). Rámec landmarkRules `nationalMuseum`: +z k Václavskému náměstí, y od paty.
import { frame, outset, type Win, type XZ } from './nationalTheatrePlan';

export const Y = {
  plinth: 1.9, band: 7.5, string: 13.5, floor: 14.3, base: 16.2, neck: 24.2, order: 25.3, frieze: 27.1, cornice: 28.4, rail: 30.6,
  deck: 4.4, landing: 2.9, attic: 32.6, apex: 31.6, towerSill: 37.7, towerOrder: 44, towerCornice: 45.5, towerRail: 47.4,
  drumBand: 31.8, drum: 34, lanternFoot: 56.4, lantern: 58.6, lanternTop: 62.9, top: 66.9, spike: 46.2,
} as const;

/** líc zdí; hlavní římsa (obrys okapů IPR) je o 0,85 m dál */
export const EAVE = 0.85;
const half = (wing: number, portico: number, side: number): XZ[] => [
  [11.95, -39.45], [11.95, -33.75], [39.85, -33.75], [39.85, -36.05], [51.45, -36.05], [51.45, -24.6], [49.55, -24.6], [49.55, -7.05], [side, -7.05], [side, 7.85],
  [49.55, 7.85], [49.55, 25.25], [51.45, 25.25], [51.45, 37.35], [39.85, 37.35], [39.85, wing], [12.45, wing], [12.45, 40.05], [7.85, 40.05], [7.85, portico],
];
/** celý obrys od středu zadní strany po směru ND (líc a→b má normálu (v, −u)); `wing`, `portico`, `side` jsou líce s kolonádou */
const ring = (wing: number, portico: number, side: number): XZ[] => { const h = half(wing, portico, side); return [...h, ...h.map(([x, z]): XZ => [-x, z]).reverse()]; };
export const PLAN = ring(34.45, 41.35, 50.9);
/** patro za sloupy ustupuje na pavlač */
export const PIANO = ring(33.15, 39.35, 49.55);
export const EAVES = outset(PLAN, EAVE);

export const WIN = {
  cellar: { w: 1.45, y: 4.9, h: 1.8 }, ground: { w: 2, y: 8.8, h: 3.3, top: 'round' }, piano: { w: 2.2, y: 15.2, h: 3.8, top: 'round' }, upper: { w: 2.2, y: 21.6, h: 3.4 },
  door: { w: 2.35, y: 4.4, h: 7.8, top: 'round' }, small: { w: 1.6, y: 15.1, h: 2.5, hood: 'flat' }, smallUp: { w: 1.6, y: 21.6, h: 2.4, hood: 'tri' },
  niche: { w: 1.3, y: 15.4, h: 3.1, top: 'round' }, relief: { w: 3, y: 21.9, h: 2.7 }, medal: { w: 1.7, y: 21.5, h: 3 }, tower: { w: 2.45, y: 38.1, h: 4.9, top: 'round' }, side: { w: 1.9, y: 1.4, h: 3.2 },
} satisfies Record<string, Win>;
export type WinKind = keyof typeof WIN;

export type Part = 'pavilion' | 'wing' | 'sideWing' | 'sidePortico' | 'flank' | 'portico' | 'rearWing' | 'rearCentre' | 'return';
export interface Side { part: Part; a: XZ; b: XZ; len: number; /** ústup patra za líc přízemí */ recess: number; bays: [number, WinKind[]][]; columns: number[]; pilasters: number[] }
const PARTS: Part[] = ['return', 'rearWing', 'return', 'pavilion', 'pavilion', 'return', 'sideWing', 'return', 'sidePortico', 'return', 'sideWing', 'return', 'pavilion', 'pavilion', 'return', 'wing', 'return', 'flank', 'return'];
const FULL: WinKind[] = ['cellar', 'ground', 'piano', 'upper'];
const evenly = (n: number, len: number, kinds: WinKind[]): [number, WinKind[]][] => Array.from({ length: n }, (_, i) => [(i + 0.5) / n * len, kinds]);

function side(part: Part, i: number): Side {
  const n = PLAN.length, a = PLAN[i], b = PLAN[(i + 1) % n], { len, u, v } = frame(a, b), c = len / 2, p = PIANO[i], recess = part === 'return' ? 0 : (a[0] - p[0]) * v - (a[1] - p[1]) * u;
  const s: Side = { part, a, b, len, recess, bays: [], columns: [], pilasters: [] }, rear = a[1] < -30 && b[1] < -30;
  const kinds = rear ? FULL.slice(1) : FULL;
  switch (part) {
    case 'pavilion': s.bays = [[c - 3.8, ['niche', 'medal']], [c, kinds], [c + 3.8, ['niche', 'medal']]]; s.pilasters = [c - 5.2, c - 2.3, c + 2.3, c + 5.2]; break;
    case 'wing': s.bays = evenly(7, len, FULL); s.columns = [1, 2, 3, 4, 5, 6].map((k) => k / 7 * len); s.pilasters = [0.45, len - 0.45]; break;
    case 'sideWing': s.bays = evenly(4, len, FULL); break;
    case 'rearWing': s.bays = evenly(7, len, kinds); break;
    case 'sidePortico': s.bays = [[c - 4.5, FULL], [c, ['side', 'ground', 'piano', 'upper']], [c + 4.5, FULL]]; s.columns = [c - 6.75, c - 2.25, c + 2.25, c + 6.75]; break;
    case 'flank': s.bays = [[c, ['small', 'smallUp']]]; s.pilasters = [a[0] > 0 ? 0.55 : len - 0.55]; break;
    case 'portico': s.bays = [-3.95, 0, 3.95].map((x) => [c + x, ['door', 'piano', 'relief']]); s.columns = [-7.4, -5.95, -2, 2, 5.95, 7.4].map((x) => c + x); break;
    case 'rearCentre': s.bays = evenly(5, len, kinds); break;
  }
  return s;
}
/** všechny stěny po obvodu, levá polovina zrcadlí pravou */
export const SIDES: Side[] = [...PARTS, 'portico' as Part, ...[...PARTS].reverse(), 'rearCentre' as Part].map(side);

export const box = (x0: number, z0: number, x1: number, z1: number): XZ[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** podstavec tamburu nad průčelím a tambur (líce), střed báně */
export const ATTIC = box(-11.7, 16, 11.7, 39.7), TOWER = box(-7.75, 20, 7.75, 35.4), DOME_AT: XZ = [0, 27.7], TOWER_BAYS = [-4.25, 0, 4.25];
/** hlavní báň: klášterní klenba nad čtvercem [polovina strany, výška] */
export const DOME: [number, number][] = [[6.45, 46.2], [6.4, 48.4], [6.05, 50.4], [5.3, 52.4], [4.1, 54.3], [2.4, 56.4]];
/** osmiboké nárožní báně [vepsaný poloměr, výška] a jejich středy */
export const CORNER: [number, number][] = [[4.95, 34], [4.75, 35.6], [4.1, 37.2], [2.9, 38.7], [1.35, 39.6]];
export const CORNERS: XZ[] = [[-45.75, 31.7], [45.75, 31.7], [45.9, -30.5], [-45.6, -30.6]];
/** sloupky se zlatou mísou na atikách pavilonů: vnější nároží a nároží přivrácená ke křídlům průčelí */
export const URNS: XZ[] = CORNERS.flatMap(([x, z]): XZ[] => { const e = Math.sign(x), f = Math.sign(z); return [[e * 50.9, f > 0 ? 36.8 : -35.5], [e * 40.4, f > 0 ? 36.8 : -35.5], [e * 50.9, f > 0 ? 25.8 : -25.1]]; });

/** střechy: obvodová křídla s hřebenem, prosklené dvory, příčný trakt a sál Pantheonu */
export const ROOF = {
  out: box(-49.6, -34, 49.6, 34.6), ridge: box(-42.8, -29, 42.8, 27.8), inn: box(-37.2, -21.9, 37.2, 22.8), y0: 28.5, y1: 32, y2: 28.8,
  courts: [-1, 1].map((e) => ({ x: e * 26.1, z0: -21.9, z1: 22.8, hw: 11.1, ridge: 11.8, y0: 29, y1: 31.8 })),
  spine: box(-15, -21.9, 15, 16), spineTop: 30.5, hall: { w: 17.4, z0: -12, z1: 13.4, y0: 32.9, y1: 36.6, ridge: 8 }, rear: { p: box(-11.8, -39.4, 11.8, -12), top: box(-4, -31.2, 4, -18), y0: 30, y1: 33.6 },
} as const;

/** kašna: poloměr, pata, spodek a vršek žulového pásu, okraj */
export const BASINS = [{ R: 9.2, base: -1.5, band: -0.62, rim: 0.38, top: 1 }, { R: 6.1, base: 0.8, band: 1.42, rim: 2.12, top: 2.68 }] as const;
/** rampa před průčelím: plošina, dva nájezdy podél křídel, schodiště kolem kašny */
export const RAMP = { x: 15.3, z: 50.4, notch: 7.6, notchZ: 47.4, end: 41.5, wall: 47, stairX: 18.5, stairZ: 56.4, landX: 8.6, landZ: 57.6, basin: 9.2 } as const;
/** pochozí výška rampy a schodů v místě (x, z) nad patou, mimo ně nic; `foot` je terén u paty nájezdu */
export function rampFloor(x: number, z: number, foot = 0.4): number | undefined {
  const r = RAMP, d = Math.abs(x), mix = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
  if (z < 34.4 || d > r.end) return undefined;
  if (d <= r.x && z <= r.z && !(d < r.notch && z > r.notchZ)) return Y.deck;
  if (d > r.x && z <= r.wall) return mix(Y.deck, foot, (d - r.x) / (r.end - r.x));
  if (d < r.notch && z > r.notchZ && z <= r.z) return mix(Y.deck, Y.landing, (z - r.notchZ) / (r.z - r.notchZ));
  if (z <= r.z || z > r.landZ) return undefined;
  if (d <= r.landX) return Y.landing;
  return d <= r.stairX && z <= r.stairZ ? mix(Y.landing, 0, (d - r.landX) / (r.stairX - r.landX)) : undefined;
}
export { frame, outset, type Win, type XZ };
