// Lodě a hausbóty zakotvené u břehu podle obrysů z OSM (building=ship|houseboat|boat). Data jim dávají výšku domu,
// proto se místo budovy skládá trup, paluby s okny, zábradlí a lávka na břeh. Čistá geometrie bez three.js.
import { hash01 } from '../core/util';

const MOORED = new Set(['ship', 'houseboat', 'boat']);
/** hausbót 102685324 na Janáčkově nábřeží leží v mapě za obrysem řeky a na břehu až 2,9 m nad hladinou: zůstává nízkou stavbou */
const ASHORE = 102685324;
/** stavba z OSM, která ve skutečnosti plave: místo domu ji kreslí MooredShips */
export const isMooredShip = (b: { id?: number; t?: string }): boolean => b.t !== undefined && MOORED.has(b.t) && b.id !== ASHORE;

type P = [number, number, number];
type XZ = [number, number];
type RGB = readonly [number, number, number];

export interface ShipShape {
  position: number[]; color: number[];
  /** podíl vrcholu na svícení oken (0 = nesvítí) */
  lit: number[];
  index: number[];
  /** počet indexů bez zábradlí a rámů, které z dálky nejsou vidět */
  coarse: number;
  /** nejvyšší bod nad hladinou (m) */
  height: number;
  decks: number;
  /** obrys trupu po směru, kde venek leží vpravo od hrany */
  hull: XZ[];
}
export interface Gangway { from: XZ; to: XZ; y0: number; y1: number }

/** strana paluby nad hladinou a výška jedné paluby (m) */
export const FREEBOARD = 1.1, DECK = 2.5;
const RAIL = 1;

/** obrys bez opakovaných bodů a s venkem vpravo od směru hran */
export function shipOutline(p: ArrayLike<number>): XZ[] {
  const out: XZ[] = [];
  for (let i = 0; i < p.length; i += 2) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(last[0] - p[i], last[1] - p[i + 1]) > 0.2) out.push([p[i], p[i + 1]]);
  }
  while (out.length > 3 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 0.2) out.pop();
  return ringArea(out) < 0 ? out.reverse() : out;
}
function ringArea(r: readonly XZ[]): number {
  let a = 0;
  r.forEach(([x, z], i) => { const [u, w] = r[(i + 1) % r.length]; a += x * w - u * z; });
  return a / 2;
}
/** vnější normála hrany i */
const outward = (r: readonly XZ[], i: number): XZ => {
  const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], l = Math.hypot(bx - ax, bz - az) || 1;
  return [(bz - az) / l, -(bx - ax) / l];
};
/** obrys posunutý dovnitř o d; null, když by se zhroutil */
export function shrink(r: readonly XZ[], d: number): XZ[] | null {
  const n = r.length, out = r.map(([x, z], i): XZ => {
    const a = outward(r, (i + n - 1) % n), b = outward(r, i), sx = a[0] + b[0], sz = a[1] + b[1], k = Math.max(0.5, (sx * sx + sz * sz) / 2);
    return [x - sx / k * d, z - sz / k * d];
  });
  // žádná hrana se nesmí otočit
  for (let i = 0; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n], u = out[i], v = out[(i + 1) % n];
    if ((q[0] - p[0]) * (v[0] - u[0]) + (q[1] - p[1]) * (v[1] - u[1]) <= 0) return null;
  }
  return ringArea(out) > 4 ? out : null;
}

/** 1 až 3 paluby podle délky a šířky; výška z dat (až 21 m) je odhad pro domy a neplatí */
export function deckCount(outline: readonly XZ[]): number {
  let length = 0;
  for (const a of outline) for (const b of outline) length = Math.max(length, Math.hypot(a[0] - b[0], a[1] - b[1]));
  const width = Math.abs(ringArea(outline)) / Math.max(1, length);
  return Math.max(1, Math.min(length > 45 ? 3 : length > 20 ? 2 : 1, Math.floor(width / 2.2)));
}

const HULLS: readonly RGB[] = [[0.035, 0.055, 0.085], [0.03, 0.035, 0.04], [0.04, 0.09, 0.075], [0.16, 0.045, 0.035]];
const CABINS: readonly RGB[] = [[0.72, 0.71, 0.66], [0.66, 0.61, 0.49], [0.36, 0.23, 0.13], [0.55, 0.6, 0.6]];
const TRIM: RGB = [0.62, 0.61, 0.57], PLANK: RGB = [0.26, 0.19, 0.13], ROOF: RGB = [0.33, 0.34, 0.34], GLASS: RGB = [0.035, 0.05, 0.06], IRON: RGB = [0.5, 0.51, 0.5];

/**
 * @param triangulate rozdělení mnohoúhelníku na trojúhelníky (THREE.ShapeUtils)
 * @param gangway lávka na břeh, když břeh leží na dosah
 */
export function shipShape(id: number, outline: XZ[], level: number, triangulate: (r: XZ[]) => number[][], gangway: Gangway | null): ShipShape {
  const position: number[] = [], color: number[] = [], lit: number[] = [], main: number[] = [], fine: number[] = [];
  const add = (p: readonly P[], c: RGB, index: number[], glow = 0) => {
    const i = position.length / 3;
    for (const v of p) { position.push(...v); color.push(...c); lit.push(glow); }
    if (p.length === 4) index.push(i, i + 1, i + 2, i, i + 2, i + 3); else index.push(i, i + 1, i + 2);
  };
  const edges = (r: readonly XZ[], fn: (a: XZ, b: XZ, n: XZ, i: number) => void) => r.forEach((a, i) => fn(a, r[(i + 1) % r.length], outward(r, i), i));
  /** svislý (nebo skloněný) pás mezi dvěma obrysy */
  const band = (r0: readonly XZ[], y0: number, r1: readonly XZ[], y1: number, c: RGB) => r0.forEach(([ax, az], i) => {
    const j = (i + 1) % r0.length, [bx, bz] = r0[j];
    add([[bx, y0, bz], [ax, y0, az], [r1[i][0], y1, r1[i][1]], [r1[j][0], y1, r1[j][1]]], c, main);
  });
  const lid = (r: XZ[], y: number, c: RGB) => { for (const t of triangulate(r)) add([r[t[0]], r[t[2]], r[t[1]]].map(([x, z]): P => [x, y, z]), c, main); };
  const rail = (r: readonly XZ[], y: number) => edges(r, (a, b) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / 1.8)), dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    for (const h of [0.5, RAIL]) add([[a[0], y + h - 0.05, a[1]], [b[0], y + h - 0.05, b[1]], [b[0], y + h, b[1]], [a[0], y + h, a[1]]], IRON, fine);
    for (let k = 0; k < n; k++) {
      const x = a[0] + dx * len * k / n, z = a[1] + dz * len * k / n;
      add([[x, y, z], [x + dx * 0.05, y, z + dz * 0.05], [x + dx * 0.05, y + RAIL, z + dz * 0.05], [x, y + RAIL, z]], IRON, fine);
    }
  });

  const hullColor = HULLS[Math.floor(hash01(id) * HULLS.length)], cabin = CABINS[Math.floor(hash01(id + 7) * CABINS.length)];
  // trup: k čáře ponoru se zužuje, pod palubou světlý pás
  const keel = shrink(outline, 0.35) ?? outline, deckY = level + FREEBOARD;
  band(keel, level - 0.8, outline, level + 0.75, hullColor);
  band(outline, level + 0.75, outline, deckY, TRIM);
  lid(outline, deckY, PLANK);
  const decks = deckCount(outline);
  let y = deckY, built = 0, step = shrink(outline, 0.12) ?? outline;
  rail(step, y);
  for (let k = 0; k < decks; k++) {
    const walls = shrink(outline, 0.75 + k * 0.9) ?? (k ? null : shrink(outline, 0.35));
    if (!walls) break;
    const top = y + DECK;
    band(walls, y, walls, top, cabin);
    edges(walls, (a, b, [nx, nz], i) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor((len - 0.5) / 1.9);
      for (let w = 0; w < n; w++) {
        const mid = (w + 0.5) * len / n, at = (s: number, h: number, d: number): P =>
          [a[0] + (b[0] - a[0]) * s / len + nx * d, y + h, a[1] + (b[1] - a[1]) * s / len + nz * d];
        const pane = (half: number, h0: number, h1: number, d: number): P[] => [at(mid + half, h0, d), at(mid - half, h0, d), at(mid - half, h1, d), at(mid + half, h1, d)];
        add(pane(0.74, 0.76, 2.09, 0.03), TRIM, fine);
        add(pane(0.66, 0.84, 2.01, 0.05), GLASS, main, hash01(id + k * 977 + i * 131 + w * 17) < 0.6 ? 1 : -1);
      }
    });
    // střecha paluby s přesahem je zároveň podlahou další
    const eave = shrink(outline, 0.45 + k * 0.9) ?? walls;
    band(eave, top, eave, top + 0.14, TRIM);
    lid(eave, top, TRIM);
    lid(eave, top + 0.14, k === decks - 1 ? ROOF : PLANK);
    y = top + 0.14; built++; step = shrink(eave, 0.1) ?? eave;
    if (k < decks - 1 || decks > 1) rail(step, y);
  }
  if (gangway) {
    const { from, to, y0, y1 } = gangway, l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1, sx = -(to[1] - from[1]) / l * 0.65, sz = (to[0] - from[0]) / l * 0.65;
    const c = (p: XZ, h: number, s: number): P => [p[0] + sx * s, h, p[1] + sz * s];
    add([c(from, y0, 1), c(to, y1, 1), c(to, y1, -1), c(from, y0, -1)], PLANK, main);
    for (const s of [1, -1]) {
      add([c(from, y0 - 0.18, s), c(to, y1 - 0.18, s), c(to, y1, s), c(from, y0, s)], TRIM, main);
      for (const h of [0.5, RAIL]) add([c(from, y0 + h - 0.05, s), c(to, y1 + h - 0.05, s), c(to, y1 + h, s), c(from, y0 + h, s)], IRON, fine);
    }
  }
  const top = y + (built > 1 ? RAIL : 0);
  return { position, color, lit, index: main.concat(fine), coarse: main.length, height: top - level, decks: built, hull: outline };
}

/** nejkratší lávka z boku lodi na souš do 16 m; null, když břeh není na dosah */
export function findGangway(outline: readonly XZ[], isWater: (x: number, z: number) => boolean, groundY: (x: number, z: number) => number, level: number): Gangway | null {
  let best: Gangway | null = null, least = 16;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]), [nx, nz] = outward(outline, i);
    if (len < 3) return;
    for (const t of [0.5, 0.3, 0.7]) {
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      if (!isWater(x + nx * 0.5, z + nz * 0.5) && groundY(x + nx * 0.5, z + nz * 0.5) > level + 4) continue;
      for (let d = 1; d < least; d += 0.5) {
        const px = x + nx * d, pz = z + nz * d, y = groundY(px, pz);
        if (isWater(px, pz) || y < level + 0.3) continue;
        if (y < level + 5) { least = d; best = { from: [x, z], to: [px + nx * 0.6, pz + nz * 0.6], y0: level + FREEBOARD, y1: groundY(px + nx * 0.6, pz + nz * 0.6) + 0.08 }; }
        break;
      }
    }
  });
  return best;
}
