import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import type { RoadRec } from '../data/types';
import type { DeckSeg } from './bridgeEdges';

/**
 * Lávky pro pěší nad tratí lanovky na Petřín. Trať pod nimi vede v zářezu (`transit/funicularCut.ts`), obecný most by měl
 * desku silnou 1,4 m a plné zábradlí a vozu by překážel. Vzhled lávek doložený není: tenká deska a tyčové zábradlí jsou odhad.
 * Délku a šířku mají z modelu mostů IPR, osu z OSM; výšku spodku má každá domluvenou s tratí.
 */
export interface FootbridgeSpec {
  /** cesta OSM, podle které ji poznají ostatní systémy */
  id: number;
  /** spodek desky domluvený s tratí a horní plocha (m nad hladinou) */
  soffit: number; deck: number;
  /** poloviční šířka (m) */
  hw: number;
  /** posun podél osy na metr šířky: konce desky jsou rovnoběžné s tratí, i když ji cesta nekříží kolmo */
  skew: number;
  /** Staničení od prvního bodu cesty z OSM (m): volná deska nad zářezem, konce nájezdů, vodorovné zábradlí s tyčemi. */
  open: readonly [number, number]; ends: readonly [number, number]; fence: readonly [number, number];
  /** vysoké nájezdy: zábradlí ze tří trubek po nich pokračuje, dokud jsou půl metru nad terénem */
  handrail?: true;
}
/** U Újezdu, objekt IPR 1000446: 8,3 × 3,8 až 4 m, horní obálka 20,5 m. */
export const UJEZD_FOOTBRIDGE: FootbridgeSpec = { id: 25915876, soffit: 19, deck: 19.25, hw: 1.9, skew: 0, open: [1.4, 7.8], ends: [-1.6, 11.1], fence: [0.2, 8.55] };
/**
 * U Hladové zdi, objekt IPR 1000444: 6,5 × 4 m, vrch 126,4 až 126,6 m. Skutečný terén kolem je asi ve stejné výšce, síť DMR
 * po 10 m ho ale se zářezem zahladila o 2 m níž, a na lávku proto vedou nájezdy.
 */
export const WALL_FOOTBRIDGE: FootbridgeSpec = { id: 364013303, soffit: 126.15, deck: 126.4, hw: 2, skew: -0.388, open: [0.5, 7.15], ends: [-18, 29], fence: [0.5, 7.15], handrail: true };
export const FOOTBRIDGES: readonly FootbridgeSpec[] = [UJEZD_FOOTBRIDGE, WALL_FOOTBRIDGE];
/** Újezd: s těmito hodnotami počítá zářez trati */
export const FUNICULAR_FOOTBRIDGE = UJEZD_FOOTBRIDGE.id, FOOTBRIDGE_SOFFIT = UJEZD_FOOTBRIDGE.soffit, FOOTBRIDGE_DECK = UJEZD_FOOTBRIDGE.deck;
const RAIL = 1.1;

type Quad = [Vector3, Vector3, Vector3, Vector3];
type Wall = { ax: number; az: number; bx: number; bz: number; base: number; top: number };

function quads(faces: Quad[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(faces.flat().flatMap((v) => [v.x, v.y, v.z]), 3));
  g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(faces.length * 8), 2));
  g.setIndex(faces.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)));
  g.computeVertexNormals();
  return g;
}

export function funicularFootbridge(spec: FootbridgeSpec, roads: readonly Pick<RoadRec, 'id' | 'p'>[], ground: (x: number, z: number) => number) {
  const way = roads.find((r) => r.id === spec.id);
  if (!way) return null;
  const { soffit: Y, deck: TOP, hw: HW, skew, open: OPEN, ends: ENDS, fence: FENCE } = spec;
  const p = way.p, n = p.length, ax = p[0], az = p[1], length = Math.hypot(p[n - 2] - ax, p[n - 1] - az);
  const ux = (p[n - 2] - ax) / length, uz = (p[n - 1] - az) / length;
  /** bod lávky: s podél osy (na šikmé lávce od čáry rovnoběžné s tratí), u napříč */
  const at = (s: number, u: number, y = 0) => { const t = s + skew * u; return new Vector3(ax + t * ux - u * uz, y, az + t * uz + u * ux); };
  const terrain = (s: number, u: number) => { const q = at(s, u); return ground(q.x, q.z); };

  /** Pochozí plocha: nad zářezem rovná, k oběma cestám klesá a na konci se zanoří těsně pod terén. */
  const surface = (s: number, u: number): number => {
    if (s >= OPEN[0] && s <= OPEN[1]) return TOP;
    const k = s < OPEN[0] ? 0 : 1, left = Math.abs(ENDS[k] - s), foot = terrain(ENDS[k], u) - 0.03;
    const slope = foot + (TOP - foot) * (left / Math.abs(ENDS[k] - OPEN[k]));
    // Svah vedle cesty stoupá a místy by vyčníval nad šikmou plochu.
    return Math.max(slope, terrain(s, u) - 0.03 + 0.07 * Math.min(1, left / 0.5));
  };

  const faces: Quad[] = [], [a, b] = OPEN;
  for (const [from, to] of [[ENDS[0], a], [a, b], [b, ENDS[1]]] as const) {
    const open = from === a, long = to - from > 6;
    // dlouhý nájezd stačí dělit po 1,5 m, jen poslední půlmetr, kde se zanořuje pod terén, má vlastní řadu
    const p0 = long && from === ENDS[0] ? from + 0.5 : from, p1 = long && to === ENDS[1] ? to - 0.5 : to, rows = open ? 1 : Math.ceil((p1 - p0) / (long ? 1.5 : 0.5));
    const cuts = Array.from({ length: rows + 1 }, (_, i) => i < rows ? p0 + ((p1 - p0) * i) / rows : p1);
    if (p0 > from) cuts.unshift(from);
    if (p1 < to) cuts.push(to);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const s0 = cuts[i], s1 = cuts[i + 1];
      for (const [u0, u1] of open ? [[-HW, HW]] : [[-HW, 0], [0, HW]]) {
        faces.push([at(s0, u0, surface(s0, u0)), at(s0, u1, surface(s0, u1)), at(s1, u1, surface(s1, u1)), at(s1, u0, surface(s1, u0))]);
      }
      // boky: nad zářezem jen tloušťka desky, u nájezdů až do země
      for (const u of [-HW, HW]) {
        const low = (s: number) => open ? Y : Math.min(terrain(s, u), surface(s, u)) - 0.3;
        const side: Quad = [at(s0, u, low(s0)), at(s1, u, low(s1)), at(s1, u, surface(s1, u)), at(s0, u, surface(s0, u))];
        faces.push(u > 0 ? side : [side[3], side[2], side[1], side[0]]);
      }
    }
  }
  faces.push([at(b, -HW, Y), at(b, HW, Y), at(a, HW, Y), at(a, -HW, Y)]);
  // čela nájezdů pod deskou, aby z podjezdu nebylo vidět dovnitř
  const foot = (s: number) => Math.min(terrain(s, -HW), terrain(s, HW), Y) - 0.3;
  faces.push([at(a, -HW, foot(a)), at(a, -HW, Y), at(a, HW, Y), at(a, HW, foot(a))], [at(b, HW, foot(b)), at(b, HW, Y), at(b, -HW, Y), at(b, -HW, foot(b))]);

  const [f0, f1] = FENCE;
  /** hranol zábradlí mezi dvěma body podél osy; `y` je jeho střed na obou koncích, konce zůstávají svislé */
  const bar = (out: Quad[], s0: number, s1: number, u: number, y0: number, y1: number, w: number, h: number): void => {
    const c = (s: number, y: number, e: number, k: number) => at(s, u + (e * w) / 2, y + (k * h) / 2);
    const A = (e: number, k: number) => c(s0, y0, e, k), B = (e: number, k: number) => c(s1, y1, e, k);
    out.push([A(-1, 1), A(1, 1), B(1, 1), B(-1, 1)], [B(-1, -1), B(1, -1), A(1, -1), A(-1, -1)], [A(1, -1), B(1, -1), B(1, 1), A(1, 1)],
      [A(-1, 1), B(-1, 1), B(-1, -1), A(-1, -1)], [A(-1, -1), A(1, -1), A(1, 1), A(-1, 1)], [B(-1, 1), B(1, 1), B(1, -1), B(-1, -1)]);
  };
  /** madlo i zdálky, sloupky a tyče jen zblízka */
  const rails: Quad[] = [], detail: Quad[] = [], walls: Wall[] = [], guards: DeckSeg[] = [];
  const post = (s: number, u: number, base: number, top: number) => bar(detail, s - 0.0225, s + 0.0225, u, (base + top) / 2, (base + top) / 2, 0.045, top - base);
  /** kolize a opora rukou podél zábradlí */
  const guard = (s0: number, s1: number, u: number, y0: number, y1: number): void => {
    const [g, h] = [at(s0, u), at(s1, u)], line = { ax: g.x, az: g.z, bx: h.x, bz: h.z };
    walls.push({ ...line, base: Math.min(y0, y1) - 0.2, top: Math.max(y0, y1) + RAIL });
    guards.push({ ...line, ha: y0, hb: y1, hw: 0 });
  };
  const bays = Math.round((f1 - f0) / 1.67), perBay = 14, r = 0.011, low = TOP + 0.1, top = TOP + RAIL;
  for (const side of [-1, 1] as const) {
    const u = side * (HW - 0.06);
    bar(rails, f0, f1, u, top - 0.02, top - 0.02, 0.06, 0.04);
    bar(detail, f0, f1, u, low, low, 0.03, 0.03);
    for (let i = 0; i <= bays * perBay; i++) {
      const s = f0 + ((f1 - f0) * i) / (bays * perBay);
      if (i % perBay === 0) { post(s, u, surface(s, u) - 0.02, top - 0.04); continue; }
      // trojboká tyč o tloušťce asi 2 cm
      const c = [0, 1, 2].map((k) => [s + r * Math.cos((k * 2 * Math.PI) / 3), u + r * Math.sin((k * 2 * Math.PI) / 3)]);
      for (let k = 0; k < 3; k++) {
        const [q, w] = [c[(k + 1) % 3], c[k]];
        detail.push([at(q[0], q[1], low), at(w[0], w[1], low), at(w[0], w[1], top - 0.04), at(q[0], q[1], top - 0.04)]);
      }
    }
    guard(f0, f1, u, TOP, TOP);
    if (spec.handrail) for (const k of [0, 1] as const) {
      const dir = k ? 1 : -1, step = 3 * dir;
      for (let s = OPEN[k]; (ENDS[k] - s - step) * dir > 0 && surface(s, u) - terrain(s, u) > 0.5; s += step) {
        const [s0, s1] = k ? [s, s + step] : [s + step, s], y0 = surface(s0, u), y1 = surface(s1, u);
        bar(rails, s0, s1, u, y0 + RAIL - 0.02, y1 + RAIL - 0.02, 0.06, 0.04);
        for (const h of [0.4, 0.75]) bar(detail, s0, s1, u, y0 + h, y1 + h, 0.03, 0.03);
        post(s + step, u, surface(s + step, u) - 0.02, surface(s + step, u) + RAIL - 0.04);
        guard(s0, s1, u, y0, y1);
      }
    }
  }

  const corners = [at(ENDS[0], -HW), at(ENDS[0], HW), at(ENDS[1], -HW), at(ENDS[1], HW)], xs = corners.map((q) => q.x), zs = corners.map((q) => q.z);
  const bounds: DeckSeg = { ax: Math.min(...xs), az: Math.min(...zs), bx: Math.max(...xs), bz: Math.max(...zs), ha: 0, hb: 0, hw: 0 };
  const floorAt = (x: number, z: number): number | null => {
    const u = (z - az) * ux - (x - ax) * uz, s = (x - ax) * ux + (z - az) * uz - skew * u;
    return s < ENDS[0] || s > ENDS[1] || Math.abs(u) > HW ? null : surface(s, u);
  };
  return { deck: quads(faces), rails: [quads(rails)], detail: [quads(detail)], walls, guards, rail: RAIL, bounds, floorAt };
}
