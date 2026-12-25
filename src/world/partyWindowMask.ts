// Jednotkou rozhodnutí je celý otvor, ne fragment. Vodorovná souřadnice s
// roste od prvního vrcholu hrany, y je absolutní výška ve světě (metry).
import type { GeoArrays } from './buildingGeometry';
import { pointInRing, ringArea } from '../core/util';
import { bayCount, floorCount, FLOOR_H, MIN_WINDOW_WALL, STYLE_FLAG } from './facade';

type Point = readonly [number, number];
type Ring = ArrayLike<number>;
type Footprint = { p: Ring; holes?: readonly Ring[] };
type Triangle = readonly [Point, Point, Point];

export interface PartyEdge {
  ring: number; // 0 = vnější, 1… = dvory
  index: number;
  length: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  nx: number;
  nz: number;
}

export interface PartyWall {
  edge: PartyEdge;
  /** Skutečné svislé plochy souseda na této hraně. Ne obálka až po hřeben! */
  faces: readonly Triangle[];
}

export interface PartyOpening<Key> {
  /** Stejný klíč pro všechny části jedné buňky (osa, patro, případně měřítko). */
  key: Key;
  kind: 'procedural' | 'documented' | 'street' | 'shop' | 'entrance';
  /** Bez příznaku: skutečný otvor s rámem. Doplňkové průniky jen pro
   * osiřelé ostění, pokud celý otvor potlačil chodník ve svahu. */
  part?: 'nominal' | 'trim';
  faces: readonly Triangle[];
}

const EPS = 1e-7; // shoda obrysů, nikoli hledání nejbližší zdi
const FIT = .0005; // tolerance projekce a průniku sítě Float32 (m)
const cross = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function touch(a: Point, b: Point, c: Point, d: Point): boolean {
  for (const k of [0, 1]) {
    if (Math.max(a[k], b[k]) < Math.min(c[k], d[k]) || Math.max(c[k], d[k]) < Math.min(a[k], b[k])) return false;
  }
  return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}

/** Jen jednoduché prstence, disjunktní díry uvnitř. Směr vinutí není
 * dokladem vnitřku: u dvora míří vnější normála do díry. */
export function partyEdges({ p, holes = [] }: Footprint): PartyEdge[] {
  const edges: PartyEdge[] = [], segments: [Point, Point][] = [];
  const rings = [p, ...holes];
  for (const [ring, r] of rings.entries()) {
    if (r.length < 6 || r.length % 2 || !Array.from(r).every(Number.isFinite)) return [];
    const area = ringArea(r);
    if (!Number.isFinite(area) || Math.abs(area) < EPS) return [];
    const sign = Math.sign(area) * (ring ? -1 : 1);
    const n = r.length / 2;
    const point = (i: number): Point => [r[2 * (i % n)], r[2 * (i % n) + 1]];
    const start = segments.length;
    for (let index = 0; index < n; index++) {
      const a = point(index), b = point(index + 1), c = point(index + 2);
      const [x, z] = a, length = Math.hypot(b[0] - x, b[1] - z);
      if (length < FIT) return [];
      const dx = (b[0] - x) / length, dz = (b[1] - z) / length;
      if (Math.abs(cross(a, b, c)) < EPS && dx * (c[0] - b[0]) + dz * (c[1] - b[1]) < 0) return [];
      for (let j = 0; j < segments.length; j++) {
        if (j >= start && (j === segments.length - 1 || (j === start && index === n - 1))) continue;
        if (touch(a, b, ...segments[j])) return [];
      }
      segments.push([a, b]);
      edges.push({ ring, index, length, x, z, dx, dz, nx: sign * dz, nz: -sign * dx });
    }
  }
  for (const h of holes) {
    if (!pointInRing(h[0], h[1], p) || holes.some(q => q !== h && pointInRing(h[0], h[1], q))) return [];
  }
  return edges;
}

function valid(t: Triangle, length: number): boolean {
  return t.every(([s, y]) => s >= -FIT && s <= length + FIT && Number.isFinite(y)) && Math.abs(cross(...t)) > EPS;
}

/** Skutečné líce příslušné hrany, bez střech, říms a vnitřních
 * přepážek. Kontrolujeme i vinutí indexů, ne jen normálu pro osvětlení.
 * Vstupem je síť domu; případné sousedy hledá volající mimo tento krok. */
export function partyTriangles(edge: PartyEdge, mesh: Pick<GeoArrays, 'position' | 'normal' | 'index' | 'detail'>) {
  const { position: p, normal: n, index } = mesh;
  const { x, z, dx, dz, nx, nz, length } = edge;
  const result: { ids: [number, number, number]; face: Triangle }[] = [];
  const along = (i: number) => (p[3*i] - x) * dx + (p[3*i+2] - z) * dz;
  const on = (i: number) => Math.abs(n[3*i] * nx + n[3*i+2] * nz - 1) < 1e-6 &&
    Math.abs(n[3*i+1]) < EPS && Math.abs((p[3*i] - x) * nx + (p[3*i+2] - z) * nz) <= FIT;
  const project = (i: number): Point => [along(i), p[3*i+1]];
  const end = mesh.detail?.start ?? index.length;
  for (let k = 0; k < end; k += 3) {
    const a = index[k], b = index[k+1], c = index[k+2];
    if (!on(a) || !on(b) || !on(c)) continue;
    const face: Triangle = [project(a), project(b), project(c)];
    if (valid(face, length) && cross(...face) * (dx * nz - dz * nx) > 0) result.push({ ids: [a, b, c], face });
  }
  return result;
}

// Věta o oddělující ose pro dva trojúhelníky. Dotyk hrany nebo
// vrcholu není průnik ploch. Osy normalizujeme kvůli toleranci v metrech.
function intersects(a: Triangle, b: Triangle): boolean {
  for (const t of [a, b]) {
    for (let i = 0; i < 3; i++) {
      const p = t[i], q = t[(i + 1) % 3];
      const u = a.map(v => cross(p, q, v)), v = b.map(w => cross(p, q, w));
      const overlap = Math.min(Math.max(...u), Math.max(...v)) - Math.max(Math.min(...u), Math.min(...v));
      if (overlap <= FIT * Math.hypot(p[0] - q[0], p[1] - q[1])) return false;
    }
  }
  return true;
}

function oppositeFaces(edge: PartyEdge, neighbours: readonly PartyWall[]): Triangle[] {
  const solids: Triangle[] = [];
  for (const { edge: e, faces } of neighbours) {
    const x = e.x - edge.x, z = e.z - edge.z;
    const offset = x * edge.nx + z * edge.nz;
    const drift = e.dx * edge.nx + e.dz * edge.nz;
    if (edge.nx * e.nx + edge.nz * e.nz > -1 + EPS ||
        Math.abs(offset) > EPS || Math.abs(offset + drift * e.length) > EPS) continue;
    const s = x * edge.dx + z * edge.dz, dir = edge.dx * e.dx + edge.dz * e.dz;
    const end = s + dir * e.length;
    if (Math.min(edge.length, Math.max(s, end)) - Math.max(0, Math.min(s, end)) <= FIT) continue;
    const project = ([u, y]: Point): Point => [s + dir * u, y];
    for (const t of faces) if (valid(t, e.length)) solids.push([project(t[0]), project(t[1]), project(t[2])]);
  }
  return solids;
}

/** Výsledek patří právě jednomu snímku dat a jednomu průčelí. Při
 * výměně sítě či souseda (i přes hranici dlaždice) počítat znovu;
 * nepřítomný soused není důkaz. Volající předává jen ověřené hrany
 * z partyEdges a části ze stejné soustavy jako příslušná hrana. */
export function partyWindowMask<Key>(
  run: readonly { edge: PartyEdge; openings: readonly PartyOpening<Key>[] }[],
  neighbours: readonly PartyWall[],
): Set<Key> {
  const hidden = new Set<Key>(), protectedKeys = new Set<Key>();
  const panes = new Set<Key>(), nominal = new Set<Key>(), trim = new Set<Key>();
  for (const { edge, openings } of run) {
    const solids = oppositeFaces(edge, neighbours);
    for (const { key, kind, faces, part } of openings) {
      if (kind !== 'procedural' || !faces.every(t => valid(t, edge.length))) {
        protectedKeys.add(key);
        continue;
      }
      if (!part && faces.length) panes.add(key);
      if (!faces.some(t => solids.some(s => intersects(t, s)))) continue;
      if (part === 'nominal') nominal.add(key);
      else if (part === 'trim') trim.add(key);
      else hidden.add(key);
    }
  }
  // Ve svahu může zůstat jen okraj širšího ostění. Nezakrýt
  // neporušené okno, ani když jeho dekorace protíná souseda.
  for (const key of trim) if (!panes.has(key) && nominal.has(key)) hidden.add(key);
  // Buňka může přesahovat i na další hranu wallRun. Doložený díl
  // kdekoliv má přednost před průnikem se sousedem jinde.
  for (const key of protectedKeys) hidden.delete(key);
  return hidden;
}

/** Vstup z jednoho skutečného trojúhelníku: s, y a interpolované veličiny
 * shaderu. V LOD0 po dekódování aFac, v LOD1 u = x*nz − z*nx, v = y.
 * Volající vybírá jen běžný plášť, nikoli profil, štít či doložené otvory. */
type Vertex = readonly [s: number, y: number, u: number, v: number, street: number];
type Grid = { lod: 0; length: number; height: number; shop: boolean; plainTrim?: boolean } | { lod: 1; level: number };
export interface PartyCell extends PartyOpening<string> {
  column: number;
  row: number;
}

function clip(poly: Vertex[], distance: (v: Vertex) => number): Vertex[] {
  const out: Vertex[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], x = distance(a), y = distance(b);
    if (x >= 0) out.push(a);
    if (x * y < 0) {
      const mix = (k: number) => a[k] + (b[k] - a[k]) * x / (x - y);
      out.push([mix(0), mix(1), mix(2), mix(3), mix(4)]);
    }
  }
  return out;
}

/** Bez vyhlazení: dotyk půlpixelového okraje s okapem není průnik okna.
 * Klíče slučovat jen v rámci jednoho wallRun a jedné mřížky. */
export function partyCells(face: readonly [Vertex, Vertex, Vertex], grid: Grid): PartyCell[] {
  const cells: PartyCell[] = [];
  if (!face.every(p => p.every(Number.isFinite))) return cells;
  function pane(column: number, row: number, center: number, half: number, bottom: number, top: number,
                sidewalk = false, maxStreet = Infinity, part?: PartyOpening<string>['part']): void {
    let poly = clip([...face], p => p[2] - center + half);
    poly = clip(poly, p => center + half - p[2]);
    poly = clip(poly, p => p[3] - (sidewalk ? p[4] : 0) - bottom);
    poly = clip(poly, p => top - p[3] + (sidewalk ? p[4] : 0));
    if (maxStreet !== Infinity) poly = clip(poly, p => maxStreet - p[4]);
    // Spodní část parapetu může ležet ještě v přízemní větvi shaderu.
    if (part === 'trim') poly = clip(poly, p => p[3] - p[4] - 3.6);
    const pts = poly.map(([s, y]): Point => [s, y]);
    const faces: Triangle[] = [];
    for (let i = 2; i < pts.length; i++) {
      const t: Triangle = [pts[0], pts[i - 1], pts[i]];
      if (Math.abs(cross(...t)) > EPS) faces.push(t);
    }
    if (faces.length) cells.push({ key: column + '/' + row, column, row, kind: 'procedural', faces, part });
  }
  if (grid.lod === 1) {
    if (!Number.isInteger(grid.level) || grid.level < 0) return cells;
    const w = 3.1 * 2 ** grid.level, h = 3.4 * 2 ** grid.level;
    const u = face.map(p => Math.floor(p[2] / w)), v = face.map(p => Math.floor(p[3] / h));
    // Ani konečná poškozená souřadnice nesmí zablokovat worker
    // (nad bezpečným rozsahem celých čísel nemusí i++ postupovat).
    if (![...u, ...v].every(Number.isSafeInteger) || !Number.isFinite(h) ||
        (1 + Math.max(...u) - Math.min(...u)) * (1 + Math.max(...v) - Math.min(...v)) > 65536) return cells;
    for (let i = Math.min(...u); i <= Math.max(...u); i++) {
      for (let j = Math.min(...v); j <= Math.max(...v); j++) {
        pane(i, j, (i + .5) * w, .2 * w, (j + .21) * h, (j + .79) * h);
      }
    }
  } else {
    const { length, height } = grid;
    if (!(length >= MIN_WINDOW_WALL && length < 2000 && height > 0 && height < STYLE_FLAG)) return cells;
    const count = bayCount(length), bay = length / count, floors = floorCount(height);
    const fh = (height - FLOOR_H) / floors, scale = Math.min(fh, 3.9) / FLOOR_H;
    for (let i = 0; i < count; i++) {
      const center = (i + .5) * bay, group = i - i % 5;
      const door = i - group === Math.floor(Math.min(5, count - group) / 2);
      if (!grid.shop && !door) pane(i, 0, center, .5, 1.2, 2.7, true);
      if (fh < 1.4) continue;
      for (let j = 1; j <= floors; j++) {
        const base = FLOOR_H + (j - 1) * fh;
        const street = base + .70 * scale - 3.6;
        pane(i, j, center, .59, base + .85 * scale, base + 2.75 * scale, false, street);
        if (grid.plainTrim) {
          pane(i, j, center, .59, base + .85 * scale, base + 2.75 * scale, false, Infinity, 'nominal');
          pane(i, j, center, .74, base + .70 * scale, base + 2.90 * scale, false, street, 'trim');
          pane(i, j, center, Math.min(.88, .45 * bay), base + .48 * scale, base + .77 * scale, false, street, 'trim');
        }
      }
    }
  }
  return cells;
}
