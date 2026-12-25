// Rudolfinum: společný předpis pro běžný model (rudolfinum.ts) i podrobný model Ultra.
// Půdorys, okapy a střechy jsou z 3D modelu budov IPR Praha (CC BY 4.0, list Praha 7-2), osy a výšky řad oken, sloupy,
// schodiště a kandelábry z fotografií (docs/ultra-pamatky-2.md). Rámec landmarkRules `rudolfinum`: +z k náměstí Jana Palacha,
// −x k řece, +x k 17. listopadu, y od paty.
import { frame, outset, type Win, type XZ } from './nationalTheatrePlan';

export const Y = {
  plinth: 1.7, string: 4.3, band: 9.6, floor: 10.2, base: 11.5, order: 17.1, frieze: 18.3, cornice: 19.2, rail: 20.5,
  attic: 23.8, atticTop: 25.4, hall: 27.6, plateau: 30.4, crown: 31.7, crownRail: 33.1, pier: 29.4, mast: 36.6, dome: 28.5, domeTop: 29.4,
  curb: 22.9, glass: 26.3, glassTop: 31.1, porch: 8.9, lamp: 14,
} as const;
/** hlavní římsa (obrys okapů IPR) je o 0,85 m před lícem zdí */
export const EAVE = 0.85;

const half: XZ[] = [
  [5.05, -46.55], [5.05, -44.05], [19.85, -44.05], [19.85, -45.15], [27.55, -45.15], [27.55, -35.95], [26.45, -35.95], [26.45, -4.75], [27.6, -4.75], [27.6, 2.55], [21.35, 2.55], [21.35, 11.15],
  [26.75, 11.15], [26.75, 19.45], [27.8, 19.45], [27.8, 29.4], [26.75, 29.4], [26.75, 37.7], [21.45, 37.7], [21.45, 45.9], [13.1, 45.9], [13.1, 45.01], [7.3, 46.26], [2.45, 46.78],
];
/** celý obrys od středu zadní strany; líc a→b má normálu (v, −u) */
export const PLAN: XZ[] = [...half, ...half.map(([x, z]): XZ => [-x, z]).reverse()];

export const WIN = {
  cellar: { w: 1.2, y: 1.95, h: 1.45 }, ground: { w: 1.4, y: 5.3, h: 2.9, top: 'round' }, piano: { w: 1.5, y: 11.5, h: 3.3, hood: 'tri' }, tall: { w: 1.7, y: 11.3, h: 4.1 },
  arch: { w: 2.05, y: 10.9, h: 5.4, top: 'round' }, bow: { w: 2.45, y: 11, h: 5.7, top: 'round' }, door: { w: 2.1, y: 4.3, h: 4.3, top: 'round' }, blind: { w: 2.6, y: 11.3, h: 5.2 },
} satisfies Record<string, Win>;
export type WinKind = keyof typeof WIN;

export type Part = 'return' | 'rearWing' | 'corner' | 'gallery' | 'link' | 'connector' | 'hallSide' | 'hallPortico' | 'front' | 'bow' | 'rearCentre';
export interface Side { part: Part; a: XZ; b: XZ; len: number; /** ústup patra za líc přízemí (lodžie) */ recess: number; bays: [number, WinKind[]][]; columns: number[]; pilasters: number[] }
const PARTS: Part[] = ['return', 'rearWing', 'return', 'corner', 'corner', 'return', 'gallery', 'return', 'corner', 'link', 'connector', 'link', 'hallSide', 'return', 'hallPortico', 'return', 'hallSide', 'link', 'front', 'front', 'return', 'bow', 'bow'];
const RECESS: Partial<Record<Part, number>> = { gallery: 0.9, hallPortico: 0.9, bow: 0.75 };
const FULL: WinKind[] = ['cellar', 'ground', 'piano'];
const evenly = (n: number, len: number, kinds: WinKind[]): [number, WinKind[]][] => Array.from({ length: n }, (_, i) => [(i + 0.5) / n * len, kinds]);

function side(part: Part, i: number): Side {
  const a = PLAN[i], b = PLAN[(i + 1) % PLAN.length], { len } = frame(a, b), c = len / 2, river = a[0] < 0;
  const s: Side = { part, a, b, len, recess: RECESS[part] ?? 0, bays: [], columns: [], pilasters: [] };
  switch (part) {
    case 'rearWing': s.bays = evenly(3, len, ['cellar', 'ground', 'blind']); s.pilasters = [0.5, len / 3, len * 2 / 3, len - 0.5]; break;
    case 'corner': case 'front': s.bays = [[c, FULL]]; s.pilasters = [0.5, 1.6, len - 1.6, len - 0.5]; break;
    // osm oblouků; na říční straně jsou pod třemi prostředními dveře za portikem
    case 'gallery': s.bays = evenly(8, len, ['cellar', 'ground', 'arch']).map(([t, k], j): [number, WinKind[]] => [t, river && j > 2 && j < 6 ? ['door', 'arch'] : k]); s.columns = Array.from({ length: 9 }, (_, j) => Math.min(len - 0.5, Math.max(0.5, j / 8 * len))); break;
    case 'connector': s.bays = [[c, FULL]]; s.pilasters = [0.5, len - 0.5]; break;
    case 'hallSide': s.bays = evenly(2, len, FULL); s.pilasters = [0.5, c, len - 0.5]; break;
    case 'hallPortico': s.bays = evenly(3, len, river ? ['cellar', 'ground', 'tall'] : ['door', 'tall']); s.columns = [0.6, len / 3, len * 2 / 3, len - 0.6]; break;
    case 'rearCentre': s.bays = evenly(3, len, FULL); s.pilasters = [0.5, len - 0.5]; break;
    // průčelí na oblouku: pole mezi zlomy (krajní pole pokračuje kouskem zdi k rizalitu), sdružené sloupy na zlomech
    case 'bow': { const wide = len > 5.5, open = wide ? 4.87 : len, at = wide && a[0] > 0 ? len - open : 0;
      s.bays = [[at + open / 2, ['door', 'bow']]];
      s.columns = wide ? [at + 0.48, at + open - 0.48, a[0] > 0 ? at - 0.48 : open + 0.48] : [0.48, len - 0.48]; break; }
  }
  return s;
}
/** všechny stěny po obvodu, levá polovina zrcadlí pravou */
export const SIDES: Side[] = [...PARTS, 'bow' as Part, ...[...PARTS].reverse(), 'rearCentre' as Part].map(side);

/** obrys patra: lodžie o svůj ústup za lícem přízemí */
export const PIANO: XZ[] = PLAN.map((q, i) => {
  const p = SIDES[(i + PLAN.length - 1) % PLAN.length], n = SIDES[i], f = frame(p.a, p.b), g = frame(n.a, n.b), d = -p.recess, e = -n.recess, det = f.v * -g.u - g.v * -f.u;
  // průsečík obou odsazených přímek n·(x − q) = d
  return [q[0] + (d * -g.u - e * -f.u) / det, q[1] + (f.v * e - g.v * d) / det];
});
export const EAVES = outset(PLAN, EAVE);

export const box = (x0: number, z0: number, x1: number, z1: number): XZ[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** nástavby nárožních rizalitů galerie se sochami a jehlancovou stříškou */
export const ATTICS: XZ[][] = [box(20.3, -44.8, 26.9, -38), box(20.3, -4.8, 26.9, 2.2)].flatMap((p) => [p, p.map(([x, z]): XZ => [-x, z]).reverse()]);
/** Dvořákova síň: líc zdí nad hlavní římsou, čelo na oblouku o sedmi polích */
const ARC = [16, 13.2, 9.6, 5.9, 2, -2, -5.9, -9.6, -13.2, -16];
export const HALL: XZ[] = [[-16, 11.1], [16, 11.1], ...ARC.map((x): XZ => [x, 41.1 - x * x / 85])];
export const HALL_EAVES = outset(HALL, 0.6);
/** plošina střechy sálu, body odpovídají obrysu HALL */
export const PLATEAU: XZ[] = [[-7.9, 19.4], [7.9, 19.4], ...ARC.map((x): XZ => [x * 7.9 / 16, 31.6 - x * x / 170])];
export const PIERS: XZ[] = [[-15.6, 38.1], [15.6, 38.1]];
export const MASTS: XZ[] = [[-7.4, 30.7], [7.4, 30.7]];

/** střechy galerie: měděný plášť, vnitřní obruba a skleněný jehlan, mansarda zadního rizalitu, spojovací trakt */
export const ROOF = {
  out: box(-25.6, -43.2, 25.6, -4.9), curb: box(-13.9, -34.7, 13.9, -7.6), apex: [0, -21.4] as XZ, glassRidge: 4,
  dome: { p: box(-4.9, -46.1, 4.9, -37.9), top: box(-3.2, -44.5, 3.2, -39.5) }, link: box(-13.5, 0.7, 13.5, 10.9), linkY: 22.8, linkTop: 25, studio: box(-11.5, -7.7, 11.5, 0.7), studioTop: 24.7,
} as const;
/** průběh mansardy: [podíl cesty od paty k plošině, výška] */
export const DOME: [number, number][] = [[0, 19.2], [0.04, 21.5], [0.2, 24.2], [0.5, 26.6], [1, Y.dome]];

/** sochy na atice: [x, z, natočení]; vázy nad sloupy a pilastry se počítají ze stěn */
export const STATUES: [number, number, number][] = [
  ...[-1, 1].flatMap((e): [number, number, number][] => [
    [e * 20.7, 45.2, e * 0.4], [e * 20.9, 43.7, e * 1.2], [e * 14, 45.3, 0],
    ...[0.6, 3.32, 6.63, 9.35].map((t): [number, number, number] => [e * 27.4, 19.45 + t, e * Math.PI / 2]),
    ...[[27, -44.6, 2.4], [20.4, -44.6, Math.PI], [27, -36.6, Math.PI / 2], [27.1, -4.1, Math.PI / 2], [27.1, 2, 0.8]].map(([x, z, a]): [number, number, number] => [e * x, z, e * a]),
  ]),
  ...[-4.5, -1.6, 1.6, 4.5].map((x): [number, number, number] => [x, -46.15, Math.PI]),
];

/** hlavní schodiště: podesta před dveřmi, ramena k náměstí, podstavce sedících soch; kandelábry s géniem */
export const STEPS = { x: 7.6, top: 48.4, end: 53.2, foot: 1.3, plinth: 8.7, plinthZ: [46.3, 51.6] } as const;
export const LAMPS: XZ[] = [[-18.7, 55], [18.7, 55]];
/** říční portik se schody a lvy (−x) a krytý nájezd k 17. listopadu (+x) */
export const RIVER = { x0: -26.45, x1: -29.6, z0: -26.6, z1: -14.1, columns: [-26, -22.3, -18.4, -14.7], step: -32.4, mid: 1.5, lions: [-28.2, -12.5] } as const;
export const COACH = { x0: 27.8, x1: 33.2, z0: 19, z1: 29.85, piers: [19.6, 22.75, 26.1, 29.25] } as const;

/** pochozí výška schodů a podest v místě (x, z) nad patou, mimo ně nic */
export function stepsFloor(x: number, z: number): number | undefined {
  const s = STEPS, r = RIVER, d = Math.abs(x);
  if (d <= s.x && z > 45.6 && z <= s.end) return z <= s.top ? Y.string : Y.string + (s.foot - Y.string) * (z - s.top) / (s.end - s.top);
  if (z > r.z0 && z < r.z1 && x < r.x0 && x >= r.step) return Math.min(Y.string, Y.string * (x - r.step) / (r.x0 - 0.6 - r.step));
  return undefined;
}
export { frame, outset, type Win, type XZ };
