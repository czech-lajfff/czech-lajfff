// Střechy bez stěn (building=roof v OSM): přístřešky zastávek, nástupiště, čerpací stanice, markýzy. Obrys a výška jsou
// z dlaždic, krytina ze zaměření IPR nebo z OSM. Podpěry jsou obecná herní geometrie, ne zaměření skutečné stavby.
import { Color, ShapeUtils, Vector2 } from 'three';
import { pointInRing, ringArea } from '../core/util';
import type { RoadRec } from '../data/types';
import { FOOT_ROADS } from '../city/pedLogic';
import type { HeightFn } from './cityWalls';
import { inRailYard, RAIL_YARDS, RAMP } from '../roads/railYards';

export type CanopyRoad = Pick<RoadRec, 'p' | 't' | 'tunnel' | 'bridge'> & { w?: number };
type Roof = { p: ArrayLike<number>; holes?: ArrayLike<number>[]; h?: number };
/** Od téhle šířky (4 · plocha / obvod, m) jde o halu se stěnami, ne o střechu na sloupcích. */
const HALL_WIDTH = 48;
/** Šikmá střecha nad touto výškou je v OSM horní hmota domu (building:part=roof), ne přístřešek. */
const LOW_ROOF = 7;
const SHED_SHAPES = new Set(['', 'flat', 'round', 'skillion']);

const width = (p: ArrayLike<number>): number => {
  let around = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    around += Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1]);
  }
  return around ? 4 * Math.abs(ringArea(p)) / around : 0;
};
/** Menší střecha (m²) stojí na rozích a může být zároveň v mobiliáři. */
const SMALL = 60;
/** Od téhle plochy (m²) mají sloupky delší rozteč, jako u nástupišť. */
const LONG_SPAN = 300;
/** Stříška nad vchodem (m²) visí na zdi domu, sloupky nemá. */
const AWNING = 12;
/** Pod tak malou deskou (m²) nikdo nestojí: je to kryt na zdi nebo komín. */
const LEDGE = 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Podle IPR má okap 1 m nad nejvyšším terénem, neprojde se pod ní: zůstává se stěnami. */
const WALLED = new Set([1227757265]);
/** V lod.bin je z členitého obrysu opsaný obdélník se šířkou těsně nad mezí haly; rozhoduje obrys z dlaždice. */
const OPEN = new Set([1053839775]);

/** Střecha bez stěn. Části zvednuté nad zem (`minH`) mají vlastní spodní hranu a kreslí se dál jako dosud. */
export function isOpenCanopy(b: { id?: number; t?: string; h: number; p: ArrayLike<number>; minH?: number; roof?: string }): boolean {
  if (b.t !== 'roof' || b.minH || b.p.length < 6 || WALLED.has(b.id ?? 0)) return false;
  return OPEN.has(b.id ?? 0) || ((b.h <= LOW_ROOF || SHED_SHAPES.has(b.roof ?? '')) && width(b.p) < HALL_WIDTH);
}

/** Tloušťka desky: zastávka 13 cm, nástupiště a velké střechy 32 cm. */
export const canopySlab = (p: ArrayLike<number>): number => clamp(0.1 + 0.012 * Math.sqrt(Math.abs(ringArea(p))), 0.12, 0.32);

/** Náhodná výška, kterou pipeline dává střeše bez údaje v OSM (buildingHeight v tools/build-world.mjs, stejná aritmetika). */
function guessedHeight(id: number): number {
  let x = id | 0;
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  return 4 + 2 * ((((x >>> 16) ^ x) >>> 0) / 4294967295);
}
/** Výška odvozená jen z jednoho podlaží (3,3 + 1 m). */
const ONE_LEVEL = 4.3;
const APEX = new Set(['pyramidal', 'dome', 'onion', 'spire', 'cone', 'round']);

/** Výška (m) z rastru Absolutní výšky budov (IPR Praha, CC BY 4.0) tam, kde ji OSM udává špatně: první má v OSM 18 m, druhá 10 m, ale stojí ve svahu a nad
 * nejvyšším terénem má jen 9,4 m. Poslední v rastru chybí: 6 m je odhad,
 * 11 m z OSM je výška domu, u kterého visí. */
const MEASURED: Readonly<Record<number, number>> = { 610881065: 12.4, 1105573429: 9.4, 642572577: 6,
  // Přístřešek zastávky Chaplinovo náměstí pod lávkou: plochá deska od horní paty by lávkou prošla (herní úprava, ne zaměření).
  1157170470: 2.8 };

/** Světlá výška podle plochy, lomená čára bez skoků: LOD má obrys zjednodušený a na skoku by střecha při přepnutí poskočila. */
const CLEAR: readonly (readonly [area: number, h: number])[] = [[30, 2.6], [60, 3.6], [250, 3.7], [400, 4.5]];
function clearHeight(area: number): number {
  const k = CLEAR.findIndex(([a]) => area < a);
  if (k <= 0) return k ? CLEAR[CLEAR.length - 1][1] : CLEAR[0][1];
  const [a0, h0] = CLEAR[k - 1], [a1, h1] = CLEAR[k];
  return h0 + (h1 - h0) * (area - a0) / (a1 - a0);
}

/**
 * Střecha bez stěn, u které OSM výšku neuvádí, dostane světlou výšku podle plochy: do 30 m² 2,6–3 m, kolem 60 m² 3,6–4,1 m,
 * od 400 m² 4,5–5,2 m, mezi tím roste plynule. Uvedená výška (haly, čerpací stanice) ani kóta IPR (`fixedTop`) se nemění. Závisí jen na ID a obrysu,
 * takže vyjde stejně v dlaždici, v LOD i při opakování.
 */
export function setCanopyHeights(buildings: { id: number; t?: string; h: number; p: ArrayLike<number>; minH?: number; roof?: string; fixedTop?: true }[]): number {
  let changed = 0;
  for (const b of buildings) {
    if (b.fixedTop || !isOpenCanopy(b)) continue;
    const measured = MEASURED[b.id];
    if (measured) { if (b.h !== measured) { b.h = measured; changed++; } continue; }
    if (Math.abs(b.h - ONE_LEVEL) > 0.01 && Math.abs(b.h - guessedHeight(b.id)) > 0.051) continue;
    const area = Math.abs(ringArea(b.p));
    const vary = guessedHeight(b.id) / 2 - 2; // 0–1; uvnitř pásma podle ID, ne podle plochy: LOD má obrys zjednodušený
    const clear = clearHeight(area) + (0.4 + 0.3 * clamp(area / 300, 0, 1)) * vary;
    const eave = clear + canopySlab(b.p);
    // jehlan altánu stojí na okapu: přidej jeho výšku (facadeRoofHeight)
    b.h = Math.round((APEX.has(b.roof ?? '') ? Math.max(eave + 1.5, eave / 0.68) : eave) * 10) / 10;
    changed++;
  }
  return changed;
}

/** Poloviční strana sloupku: podle plochy, kterou nese, a nad 6 m i podle výšky. */
const halfPost = ({ p, h = 0 }: Roof): number =>
  clamp(0.04 + 0.006 * Math.sqrt(Math.abs(ringArea(p))), 0.05, 0.14) + Math.max(0, h - 6) * 0.008;

/** Sloupek nástupiště stojí aspoň tak daleko od hrany (m): metr končí vodicí čára, zbytek je rezerva na oblouk. */
const PLATFORM_EDGE = 1.15;
/** Zářivky visí v ose nástupiště: osamělý sloupek od nich drží odstup (m). */
const LAMP_GAP = 1.5;
/**
 * Zastřešení nástupiště: dvojice sloupků po 16 m kolmo na osu, mimo rampy, vodicí čáry i zářivky. Úzké nástupiště má jeden
 * sloupek v ose. `null` = střecha nástupiště nekryje (aspoň z poloviny), stojí jako ostatní.
 */
export function platformPosts(roof: Roof, covered: (x: number, z: number) => boolean = () => false): number[][] | null {
  const { p } = roof, half = halfPost(roof), first: [number, number] = [p[0], p[1]];
  if (!inRailYard(...first)) return null;
  const out: number[][] = [];
  let under = 0;
  for (const { rows, lamps } of RAIL_YARDS.flatMap((y) => y.platforms)) {
    const at = [0];
    for (let i = 1; i < rows.length; i++) at.push(at[i - 1] + Math.hypot(rows[i][0] + rows[i][2] - rows[i - 1][0] - rows[i - 1][2], rows[i][1] + rows[i][3] - rows[i - 1][1] - rows[i - 1][3]) / 2);
    const end = at[at.length - 1];
    const cross = (s: number): number[] => {
      const i = Math.max(1, at.findIndex((v) => v >= s)), t = (s - at[i - 1]) / (at[i] - at[i - 1]);
      return rows[i].map((v, k) => rows[i - 1][k] + (v - rows[i - 1][k]) * t);
    };
    const roofed = (s: number): boolean => { const [lx, lz, rx, rz] = cross(s); return pointInRing((lx + rx) / 2, (lz + rz) / 2, p); };
    for (let from = 0; from < end; from++) {
      if (!roofed(from)) continue;
      let to = from;
      while (to + 1 <= end && roofed(to + 1)) to++;
      for (let s = from; s <= to; s++) { const [lx, lz, rx, rz] = cross(s); under += Math.hypot(rx - lx, rz - lz); }
      const a = Math.max(from + 1, RAMP + 1), b = Math.min(to - 1, end - RAMP - 1), n = Math.max(2, Math.ceil((b - a) / 16));
      for (let j = 0; j < n && b - a > 4; j++) {
        const [lx, lz, rx, rz] = cross(a + (j + 0.5) * (b - a) / n);
        const w = Math.hypot(rx - lx, rz - lz), ux = (rx - lx) / w, uz = (rz - lz) / w;
        let x = (lx + rx) / 2, z = (lz + rz) / 2;
        // nejdál od osy, kde sloupek ještě stojí celý pod střechou
        const reach = (side: number): number => {
          let d = w / 2 - PLATFORM_EDGE - half;
          while (d > 0 && !pointInRing(x + ux * side * (d + half + 0.15), z + uz * side * (d + half + 0.15), p)) d -= 0.1;
          return d;
        };
        const left = reach(-1), right = reach(1), pair = left > 1 && right > 1;
        if (!pair) for (const [qx, qz] of lamps) {
          const along = (x - qx) * -uz + (z - qz) * ux;
          if (Math.abs(along) < LAMP_GAP && Math.hypot(x - qx, z - qz) < 4) { const move = Math.sign(along || 1) * LAMP_GAP - along; x -= uz * move; z += ux * move; }
        }
        for (const d of pair ? [-left, right] : [0]) {
          const cx = x + ux * d, cz = z + uz * d;
          if (!covered(cx, cz)) out.push([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => [cx + half * (u * -uz + v * ux), cz + half * (u * ux + v * uz)]));
        }
      }
      from = to;
    }
  }
  return under > Math.abs(ringArea(p)) * 0.5 && out.length > 1 ? out : null;
}

/**
 * Čtvercové sloupky po delších hranách. `covered` říká, zda bod stojí v jiném domě: tam střechu nese zeď a sloupek chybí.
 * Osy cest a kolejí zůstávají volné.
 */
export function canopyPosts(roof: Roof, roads: readonly CanopyRoad[] = [], covered: (x: number, z: number) => boolean = () => false): number[][] {
  const station = platformPosts(roof, covered);
  if (station) return station;
  const { p, holes = [] } = roof;
  const edges = Array.from({ length: p.length / 2 }, (_, i) => {
    const j = (i * 2 + 2) % p.length;
    return [p[i * 2], p[i * 2 + 1], p[j] - p[i * 2], p[j + 1] - p[i * 2 + 1]];
  });
  const minLen = Math.max(...edges.map(([, , dx, dz]) => Math.hypot(dx, dz))) * 0.4;
  const sign = ringArea(p) > 0 ? 1 : -1, area = Math.abs(ringArea(p)), half = halfPost(roof);
  const edgeInset = clamp(width(p) * 0.1, 0.15, 0.65), gap = clamp(Math.sqrt(area) * 0.4, 0.6, 2.5);
  if (area < LEDGE) return [];
  // podíl obvodu, který leží u zdi
  let around = 0, wall = 0;
  for (const [ax, az, dx, dz] of edges) {
    const len = Math.hypot(dx, dz);
    around += len;
    if (len && covered(ax + dx / 2 + dz / len * sign * 0.5, az + dz / 2 - dx / len * sign * 0.5)) wall += len;
  }
  if (area < AWNING && wall >= around / 4) return [];
  const ways = roads.filter((r) => !r.tunnel && !r.bridge);
  const place = (footway: number, shortest = minLen, corners = area < SMALL): number[][] => {
    const posts: number[][] = [];
    for (const [ax, az, dx, dz] of edges) {
      const len = Math.hypot(dx, dz);
      if (len < shortest || len < 0.01) continue;
      const ux = dx / len, uz = dz / len;
      const nx = -uz * sign, nz = ux * sign;
      // malá střecha stojí na rozích, větší na středech polí po 8 m, nástupiště po 16 m
      const first = Math.min(edgeInset, len / 2);
      const bays = corners ? Math.max(1, Math.ceil((len - 2 * first) / (area < LONG_SPAN ? 8 : 16))) + 1 : Math.ceil(len / (area < LONG_SPAN ? 8 : 16));
      for (let j = 0; j < bays; j++) {
        const along = corners ? first + (len - 2 * first) * j / (bays - 1) : (j + 0.5) * len / bays;
        if (covered(ax + along * ux - nx * 0.5, az + along * uz - nz * 0.5)) continue;
        // Kde jde chodník podél okraje desky (nástupiště), zkus posun dovnitř.
        for (const inset of [edgeInset, 2.8, 3.6]) {
          const x = ax + along * ux + nx * inset, z = az + along * uz + nz * inset;
          if (covered(x, z)) break;
          if (ways.some((r) => nearWay(x, z, r.p, FOOT_ROADS.has(r.t) ? footway : r.t === 'service' ? 1.6 : (r.w ?? 3) / 2 + 0.4))) continue;
          // nárožní sloupek větší střechy těsně u zdi je zbytečný, tam ji nese dům
          if (corners && area >= SMALL && [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].some(([dx, dz]) => covered(x + dx, z + dz))) continue;
          if (posts.some((q) => Math.hypot((q[0] + q[4]) / 2 - x, (q[1] + q[5]) / 2 - z) < gap)) continue;
          const square = [-1, 1, 1, -1].flatMap((u, k) => {
            const v = k < 2 ? -1 : 1;
            return [x + half * (u * ux + v * nx), z + half * (u * uz + v * nz)];
          });
          if ([0, 2, 4, 6].every((k) => pointInRing(square[k], square[k + 1], p) &&
              !holes.some((h) => pointInRing(square[k], square[k + 1], h)))) {
            posts.push(square);
            break;
          }
        }
      }
    }
    return posts;
  };
  // Odsazení chůze bez dodatečné kolize do 0,9 m + poloměr chodce 0,35 m + půlúhlopříčka sloupku. Úzký přístřešek přímo
  // na chodníku by zůstal viset ve vzduchu, tam stačí volná osa.
  const posts = place(1.5);
  if (posts.length >= 4) return posts;
  const close = place(0.6);
  const best = close.length > posts.length ? close : posts;
  // Větší střecha bez opory ve zdech (průjezd na dlouhé straně) stojí i na rozích kratších stran.
  if (best.length >= 4 || area < SMALL || wall >= around / 2) return best;
  const spare = place(0.6, 4, true);
  return spare.length > best.length ? spare : best;
}

function nearWay(x: number, z: number, p: ArrayLike<number>, clearance: number): boolean {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    if ((x - (ax + dx * t)) ** 2 + (z - (az + dz * t)) ** 2 < clearance ** 2) return true;
  }
  return false;
}

/** Stejný přístřešek je v datech podruhé jako mobiliář: střecha do 60 m² a bod v ní nebo do 2 m od ní. */
export const standsUnder = (p: ArrayLike<number>, x: number, z: number): boolean =>
  Math.abs(ringArea(p)) < SMALL && (pointInRing(x, z, p) || nearWay(x, z, [...Array.from(p), p[0], p[1]], 2));

/** Pata sleduje terén. Konec se schová do desky, která sama nemá kolizi s chodcem. */
export function canopyColumns(roof: Roof, top: number, height: HeightFn, posts: readonly number[][] = canopyPosts(roof)) {
  return posts.map((p) => ({
    p, base: height((p[0] + p[4]) / 2, (p[1] + p[5]) / 2) - 0.2, top: top - canopySlab(roof.p) + 0.01,
  })).filter((post) => post.top > post.base);
}

interface CanopyBuilder {
  setColor(c: Color): void;
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, e0: number, e1: number, e2: number): number;
  tri(a: number, b: number, c: number): void;
}
const slabColor = new Color('#696765'), glassColor = new Color('#a3abae');
const postColor = new Color('#575652');
const GLASS = new Set(['glass', 'acrylic_glass', 'plastic']);
export const canopyColor = (b: { rm?: string }): Color => GLASS.has(b.rm ?? '') ? glassColor : slabColor;

/**
 * Boky desky pod okapem `top`, zblízka i podhled a sloupky; krytinu kreslí společný kód střech. Vzdálené bloky (`tile`)
 * mají jen boky bez oken, takže střecha nestojí víc trojúhelníků než dřívější plný dům.
 */
export function addOpenCanopy(g: CanopyBuilder, roof: Roof & { rm?: string }, top: number, ex: [number, number],
  columns?: ReturnType<typeof canopyColumns>): void {
  const blind = columns ? 0 : 1;
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number) =>
    g.vert(x, y, z, nx, ny, nz, ex[0], ex[1], blind);
  const sides = (p: ArrayLike<number>, low: number, high: number, hole = false) => {
    const outward = (ringArea(p) > 0) !== hole;
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, ax = p[i], az = p[i + 1], bx = p[j], bz = p[j + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.001) continue;
      const sign = outward ? 1 : -1, nx = sign * (bz - az) / len, nz = sign * (ax - bx) / len;
      const a = vert(ax, low, az, nx, 0, nz), b = vert(bx, low, bz, nx, 0, nz);
      const c = vert(bx, high, bz, nx, 0, nz), d = vert(ax, high, az, nx, 0, nz);
      if (outward) { g.tri(a, c, b); g.tri(a, d, c); }
      else { g.tri(a, b, c); g.tri(a, c, d); }
    }
  };
  const soffit = top - canopySlab(roof.p);
  const { p, holes = [] } = roof;
  g.setColor(canopyColor(roof));
  sides(p, soffit, top);
  for (const h of holes) sides(h, soffit, top, true);
  if (!columns) return;
  const ring = (r: ArrayLike<number>) => Array.from({ length: r.length / 2 }, (_, i) => new Vector2(r[2 * i], r[2 * i + 1]));
  const outer = ring(p), inner = holes.map(ring);
  const points = [outer, ...inner].flat();
  const triangles = ShapeUtils.triangulateShape(outer, inner);
  const verts = points.map(({ x, y: z }) => vert(x, soffit, z, 0, -1, 0));
  for (const [i, j, k] of triangles) {
    const a = points[i], b = points[j], c = points[k];
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (cross > 0) g.tri(verts[i], verts[j], verts[k]);
    else g.tri(verts[i], verts[k], verts[j]);
  }
  g.setColor(postColor);
  for (const post of columns) sides(post.p, post.base, post.top);
}
