import { triangulateBuildingShape } from './buildingTriangulation';
import { cutShell } from './iprShell';
import { clipPanel } from './iprClip';
import { divideRidge } from './iprRidge';
import { originalWing } from './buildingGeometry';
import { IPR_LOW_EAVE } from './facade';
import { cutPanels, roofNormal, type WingSurface } from './iprPanelCut';
import { stamp } from './iprLodGroups';
import { shellEnd, stableRoof, sharedPanels, completeDetails } from '../data/iprStable.mjs';
import { Vector2 } from 'three';
import polygon, { type MultiPolygon, type Pair, type Polygon } from 'polygon-clipping';
import type { IprFace, RoofPoint } from '../data/ipr3d';
import type { BuildingRec } from '../data/types';
import { pointInRing, ringArea } from '../core/util';
import { isChurchBuilding, isHiddenBuilding } from './landmarkRules';
import { joinStepFan } from './iprStepJoin';
import { joinStepEdge } from './iprStepEdge';
import { dropTornDetails } from './iprTornDetails';

type Triangle = IprFace['points'];
type Elevation = (x: number, z: number) => number;
type Patch = { shape: MultiPolygon; height: Elevation };
type Plane = Patch & { source: Polygon };
interface Join { exactFill?: true; a: RoofPoint; b: RoofPoint; nx: number; nz: number }
interface Riser extends Join { lowA: number; lowB: number }
export interface IprRoof {
  internalEdge?: number;
  wing?: WingSurface;
  eave: number;
  near: Triangle[];
  far: Triangle[];
  details: Triangle[];
  joins: Join[];
  farJoins: Join[];
  risers: Riser[];
  farRisers: Riser[];
  seamWidth: number;
}

const ring = (p: ArrayLike<number>): Pair[] =>
  Array.from({ length: p.length / 2 + 1 }, (_, i) => [p[i * 2 % p.length], p[(i * 2 + 1) % p.length]]);

const area = (m: MultiPolygon): number => m.reduce((a, p) => a + p.reduce((b, r, i) => {
  let twice = 0;
  for (let j = 1; j < r.length; j++) twice += r[j - 1][0] * r[j][1] - r[j][0] * r[j - 1][1];
  return b + (i ? -1 : 1) * Math.abs(twice) / 2;
}, 0), 0);

export { roofNormal };

function patchOf(points: Triangle, footprint: Polygon): Plane[] {
  const [nx, ny, nz] = roofNormal(points);
  // Nosné líce už ověřil filtr ve fitIprRoof před ořezem.
  const [ax, ay, az] = points[0];
  const height = (x: number, z: number) => ay - (nx * (x - ax) + nz * (z - az)) / ny;
  const projected = points.map(([x, , z]): Pair => [x, z]);
  const source = [[...projected, projected[0]]];
  const shape = clipPanel(footprint, source[0]);
  return shape.length ? [{ shape, height, source }] : [];
}

function triangulate(patches: Patch[]): Triangle[] {
  return patches.flatMap(({ shape, height }) => shape.flatMap(p => {
    const rings = p.map(r => r.slice(0, -1).map(([x, z]) => new Vector2(x, z)));
    const points = rings.flat().map(({ x, y: z }): RoofPoint => [x, height(x, z), z]);
    return triangulateBuildingShape(rings[0], rings.slice(1)).flatMap(([a, b, c]) => {
      const tri: Triangle = [points[a], points[b], points[c]];
      const ny = roofNormal(tri)[1];
      return Math.abs(ny) < 1e-6 ? [] : [ny > 0 ? tri : [tri[0], tri[2], tri[1]] as Triangle];
    });
  }));
}

function outlines(shape: MultiPolygon): [Pair, Pair][] {
  return shape.flat().flatMap(r => r.slice(1).map((b, i) => [r[i], b] as [Pair, Pair]));
}

function nearestEdge(x: number, z: number, edges: [Pair, Pair][]): { x: number; z: number; distance: number } {
  let nx = x, nz = z, distance = Infinity;
  for (const [a, b] of edges) {
    const ax = a[0], az = a[1], dx = b[0] - ax, dz = b[1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const u = ax + dx * t, v = az + dz * t;
    // přepona není kratší než odvěsna, drahý hypot jen pro nadějné hrany
    if (Math.abs(u - x) > distance || Math.abs(v - z) > distance) continue;
    const d = Math.hypot(u - x, v - z);
    if (d < distance) { nx = u; nz = v; distance = d; }
  }
  return { x: nx, z: nz, distance };
}

const EDGE_DISTANCE = 1e-4;
const EDGE_EXTENSION = 1e-5;

// Obal hrany s dvojnásobkem obou tolerancí: bod mimo něj na hraně jistě neleží. Volá se milionkrát při startu.
const beyond = (v: number, a: number, b: number) => {
  const pad = 2 * (EDGE_DISTANCE + EDGE_EXTENSION * Math.abs(b - a));
  return a < b ? v < a - pad || v > b + pad : v < b - pad || v > a + pad;
};

function onEdge(p: Pair, a: Pair, b: Pair): number | null {
  const x = p[0], z = p[1], ax = a[0], az = a[1], bx = b[0], bz = b[1];
  if (beyond(x, ax, bx) || beyond(z, az, bz)) return null;
  const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz;
  if (!length2 || Math.abs((x - ax) * dz - (z - az) * dx) > EDGE_DISTANCE * Math.sqrt(length2)) return null;
  const t = ((x - ax) * dx + (z - az) * dz) / length2;
  return t < -EDGE_EXTENSION || t > 1 + EDGE_EXTENSION ? null : Math.max(0, Math.min(1, t));
}

function contains(x: number, z: number, p: Polygon): boolean {
  const point: Pair = [x, z];
  const inRing = (r: Pair[]) => {
    let inside = false;
    for (let i = 1; i < r.length; i++) {
      const az = r[i - 1][1], bz = r[i][1];
      // Mimo výškové pásmo hrany nemůže bod ležet na ní ani ji protnout paprskem.
      if (beyond(z, az, bz)) continue;
      if (onEdge(point, r[i - 1], r[i]) !== null) return true;
      const ax = r[i - 1][0], bx = r[i][0];
      if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
    }
    return inside;
  };
  return inRing(p[0]) && !p.slice(1).some(inRing);
}

const PLANE_EPS = 1e-6;
/**
 * Krytí obrysu OSM střechou IPR: od 75 % doplní chybějící část výplň ve výšce okraje (spára nejvýš 5 m).
 * D192: od 50 % jen tehdy, je-li výplň úzký pás podél okraje střechy (obrys IPR kreslený o kus vedle OSM),
 * ne chybějící křídlo nebo dvorní trakt; ty jsou širší než 2,5 m a zůstanou původní geometrií.
 */
export const IPR_COVER = 0.75, IPR_BAND_COVER = 0.5, IPR_BAND_SEAM = 2.5;

// Tentýž průsečík dvou samostatných ořezů může mít různé poslední
// bity. V takovém případě měníme pořadí operací, žádné body neslučujeme.
function differentRounding(a: MultiPolygon, b: MultiPolygon) {
  if (a.length !== 1 || b.length !== 1 || a[0].length !== 1 || b[0].length !== 1) return false;
  const close = (u: number, v: number) =>
    Math.abs(u - v) <= 2 * Number.EPSILON * Math.max(Math.abs(u), Math.abs(v));
  const equal = (p: Pair, q: Pair) => p[0] === q[0] && p[1] === q[1];
  const split = (p: Pair, q: Pair) => !equal(p, q) && close(p[0], q[0]) && close(p[1], q[1]);
  const x = a[0][0], y = b[0][0];
  for (let i = 1; i < x.length; i++) {
    for (let j = 1; j < y.length; j++) {
      if ((equal(x[i], y[j - 1]) && split(x[i - 1], y[j])) ||
          (equal(x[i - 1], y[j]) && split(x[i], y[j - 1]))) return true;
    }
  }
  return false;
}

/** Původní přibližné roviny určují dolní mez fasády. Vlastní krytina
 * musí navíc zachovat výšku všech hran, včetně lomů po ořezu a u děr. */
function mergePlanes(patches: Plane[], tolerance: number, retryUnion: (members: Plane[]) => MultiPolygon, order: 'clip' | 'pair' | 'group') {
  const groups: (Patch & { members: Plane[]; movesEdge: boolean })[] = [];
  for (const p of patches) {
    const [x, z] = p.shape[0][0][0];
    const vertices = p.shape.flat(2);
    const samples = [[x + 4, z], [x, z + 4], ...vertices];
    const match = groups.find(g => samples.every(([u, v]) => Math.abs(g.height(u, v) - p.height(u, v)) < tolerance));
    if (match) {
      // Rozdíl dvou rovin je na hraně lineární. Ověřit oba konce ještě
      // před sjednocením obrysů, které může mezilehlý vrchol odstranit.
      match.movesEdge ||= vertices.some(([u, v]) => Math.abs(match.height(u, v) - p.height(u, v)) > PLANE_EPS);
      if (order === 'group') {
        match.members.push(p);
        continue;
      }
      if (order === 'pair' && differentRounding(match.shape, p.shape)) {
        match.shape = retryUnion([...match.members, p]);
      } else {
        try {
          match.shape = polygon.union(match.shape, p.shape);
        } catch {
          match.shape = retryUnion([...match.members, p]);
        }
      }
      match.members.push(p);
    } else groups.push({ ...p, members: [p], movesEdge: false });
  }
  // Jediný ořez celé skupiny zabrání dvojímu zaokrouhlení průsečíku
  // společné úhlopříčky s fasádou. Výšky i kontrola plochy jsou
  // nadále odvozené od jednotlivých původních desek.
  if (order === 'group') {
    for (const g of groups) if (g.members.length > 1) g.shape = retryUnion(g.members);
  }
  return groups;
}

/** Vlastní kopie pro druhou úroveň: pozdější úpravy sítí a kodér zpráv počítají s oddělenými objekty. */
const copyJoin = <T extends Join>(j: T): T => ({ ...j, a: [...j.a] as RoofPoint, b: [...j.b] as RoofPoint });

/** Na každé hraně OSM vybereme skutečný průnik s horní rovinou střechy. Lomy se přenesou i do LOD1. */
function joinsFor(footprint: Polygon, patches: Patch[], shortEdges: boolean | readonly number[] = false, sharedCut = false): Join[] {
  const surfaces = patches.map(p => ({ ...p, original: 'source' in p, edges: outlines(p.shape) }));
  return footprint.flatMap((r, i) => r.slice(1).flatMap((b, j) => {
    const a = r[j], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 0.001) return [];
    const sign = (ringArea(r.flat()) > 0 ? 1 : -1) * (i ? -1 : 1);
    const nx = sign * dz / len, nz = -sign * dx / len;
    const spans: { s: number; t: number; height: Elevation; original: boolean; p: Pair; q: Pair }[] = [];
    for (const { height, edges, original } of surfaces) for (const [p, q] of edges) {
      const s = onEdge(p, a, b);
      if (s === null) continue;
      const t = onEdge(q, a, b);
      if (t === null || Math.abs(s - t) < 1e-6) continue;
      spans.push({ s: Math.min(s, t), t: Math.max(s, t), height, original, p, q });
    }
    const cuts = [0, ...spans.flatMap(({ s, t }) => [s, t]), 1].sort((u, v) => u - v);
    return cuts.slice(1).flatMap((v, k) => {
      const u = cuts[k], m = (u + v) / 2;
      // Na přesných střechách může i celá hrana oříznuté roviny měřit
      // méně než milimetr. Nepropojujeme sousední výšky přes prázdné místo.
      if ((v - u) * len < 0.001) {
        // Dvojí výpočet téhož průsečíku na z = 0 se může lišit
        // o několik posledních bitů. Skutečný kolaps po převodu odmítneme.
        if (shortEdges !== true && (!shortEdges || i !== 0 || !shortEdges.includes(j))) return [];
        const scale = Math.max(1, Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1]));
        if ((v - u) * len <= 4 * Number.EPSILON * scale) return [];
        const f = Math.fround;
        const sx = f(a[0] + dx * v) - f(a[0] + dx * u);
        const sz = f(a[1] + dz * v) - f(a[1] + dz * u);
        // D110. Při ořezu stejné hrany z obou stran může konec jedné
        // desky nepatrně přesáhnout začátek druhé. Jen dvojí pokrytí
        // téhož bodu XYZ v cílové síti, nikdy mezera nebo skutečný úsek.
        if (sharedCut && !sx && !sz && (v - u) * len <= 8 * Number.EPSILON * scale) {
          const both = spans.filter(s => s.s <= u && s.t >= v);
          if (both.length === 2 && both.every(s => s.original)) {
            const left = both.find(s => s.s < u && s.t === v);
            const right = both.find(s => s.s === u && s.t > v);
            if (left && right && f(left.height(a[0] + dx * v, a[1] + dz * v)) ===
                f(right.height(a[0] + dx * u, a[1] + dz * u))) return [];
          }
        }
        if (sx * dx + sz * dz <= 0) throw new Error('Zaniklá nebo obrácená krátká výplň IPR.');
        const covering = spans.filter(({ s, t }) => s <= u && t >= v);
        if (covering.length !== 1 || !covering[0].original) throw new Error('Nejednoznačná krátká výplň IPR.');
        const { p, q } = covering[0];
        // onEdge připouští blízké body. Tady musí oba konce ležet
        // přímo na fasádě, až na zaokrouhlení výpočtu průsečíku.
        for (const [x, z] of [p, q]) {
          if (Math.abs((x - a[0]) * dz - (z - a[1]) * dx) > 1e-10 * len)
            throw new Error('Krátká výplň IPR mimo hranu.');
        }
      }
      const [x, z] = [a[0] + dx * m, a[1] + dz * m];
      const highest = spans.filter(({ s, t }) => m >= s && m <= t)
        .sort((p, q) => q.height(x, z) - p.height(x, z))[0];
      if (!highest) throw new Error('Mezera v napojení střechy IPR na fasádu.');
      const point = (t: number): RoofPoint => {
        const x = a[0] + dx * t, z = a[1] + dz * t;
        return [x, highest.height(x, z), z];
      };
      return [{ a: point(u), b: point(v), nx, nz }];
    });
  }));
}

/** Do `cuts` přidá polohy průsečíků hrany AB s hranou CD. */
function intersectEdge(a: Pair, b: Pair, c: Pair, d: Pair, cuts: number[]): void {
  const ax = a[0], az = a[1], cx = c[0], cz = c[1];
  const ux = b[0] - ax, uz = b[1] - az, vx = d[0] - cx, vz = d[1] - cz;
  const det = ux * vz - uz * vx;
  if (Math.abs(det) < 1e-8) {
    for (const end of [c, d]) {
      const t = onEdge(end, a, b);
      if (t !== null) cuts.push(t);
    }
    return;
  }
  const s = ((cx - ax) * vz - (cz - az) * vx) / det;
  const t = ((cx - ax) * uz - (cz - az) * ux) / det;
  if (s > 0 && s < 1 && t >= 0 && t <= 1) cuts.push(s);
}

const probeDistance = (span: number) => Math.min(0.015, span / 5);

// Před přesným testem vynecháme jen prokazatelně vzdálené hrany a plochy.
// Obal zahrnuje i toleranci onEdge kolmo k hraně a prodloužení na obou koncích.
function probeBounds(points: Pair[]) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of points) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const pad = EDGE_DISTANCE + EDGE_EXTENSION * Math.max(maxX - minX, maxZ - minZ);
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

// Dvě úplné střechy. U společného hřebene může být rozdíl kót
// na jednom konci nulový a uprostřed pod mezí běžné prostorové sondy.
// Na hotové síti hledáme pouze přesné protilehlé hrany v mřížce GPU.
// Každá dvojice patří vyššímu líci, normála míří k nižšímu.
function compoundSteps(triangles: Triangle[]): Riser[] {
  const edges = new Map<string, [RoofPoint, RoofPoint]>();
  const key = ([x, , z]: RoofPoint) => Math.fround(x) + ',' + Math.fround(z);
  for (const t of triangles) for (let i = 0; i < 3; i++) {
    const a = t[i], b = t[(i + 1) % 3];
    const edge = key(a) + '/' + key(b);
    if (key(a) === key(b) || edges.has(edge)) throw new Error('Nejednoznačná hrana dvojice IPR.');
    edges.set(edge, [a, b]);
  }
  const steps: Riser[] = [];
  for (const [a, b] of edges.values()) {
    const opposite = edges.get(key(b) + '/' + key(a));
    if (!opposite) continue;
    const lowA = opposite[1][1], lowB = opposite[0][1];
    const da = Math.fround(a[1]) - Math.fround(lowA);
    const db = Math.fround(b[1]) - Math.fround(lowB);
    if (da * db < 0) throw new Error('Křížení desek dvojice IPR.');
    if (da <= 0 && db <= 0) continue;
    const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
    steps.push({ a, b, lowA, lowB, nx: -dz / length, nz: dx / length });
  }
  return steps;
}

/** Střešní desky v různých patrech se potkají v půdorysu. Jejich svislý styk uzavře líc v barvě fasády. */
function risersFor(patches: Patch[]): Riser[] {
  const edges = patches.flatMap(p => outlines(p.shape)).map(points => ({ points, ...probeBounds(points) }));
  const surfaces = patches.map(p => ({ p, polygons: p.shape.map(shape => ({ shape, ...probeBounds(shape[0]) })) }));
  // Hrany podle levého okraje obalu: sousedy stačí hledat do pravého okraje hrany. Pořadí řezů nevadí, dál se řadí.
  const sorted = [...edges].sort((p, q) => p.minX - q.minX);
  // obaly v jednom poli: porovnávají se každý s každým
  const box = new Float64Array(sorted.length * 4);
  sorted.forEach((e, i) => { box[4 * i] = e.minX; box[4 * i + 1] = e.maxX; box[4 * i + 2] = e.minZ; box[4 * i + 3] = e.maxZ; });
  const seen = new Set<string>();
  const surface = (x: number, z: number) => {
    let result: Patch | undefined, top = -Infinity;
    for (const { p, polygons } of surfaces) {
      if (!polygons.some(s => x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ && contains(x, z, s.shape))) continue;
      const y = p.height(x, z);
      if (y > top) { top = y; result = p; }
    }
    return result;
  };
  const keyOf = ([x, z]: Pair) => `${Math.round(x * 10000)},${Math.round(z * 10000)}`;
  return edges.flatMap(edge => {
    const [a, b] = edge.points;
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 0.05) return [];
    const nx = dz / len, nz = -dx / len;
    const cuts = [0, 1];
    const { minX, maxX, minZ, maxZ } = edge;
    for (let i = 0; i < box.length; i += 4) {
      if (box[i] > maxX) break;
      if (box[i + 1] < minX || box[i + 3] < minZ || box[i + 2] > maxZ) continue;
      const other = sorted[i / 4];
      intersectEdge(a, b, other.points[0], other.points[1], cuts);
    }
    cuts.sort((u, v) => u - v);
    const at = (t: number): Pair => [a[0] + dx * t, a[1] + dz * t];
    return cuts.slice(1).flatMap((t, i) => {
      const s = cuts[i], span = (t - s) * len;
      if (span < 0.03) return [];
      const p = at(s), q = at(t), u = keyOf(p), v = keyOf(q), key = u < v ? u + '/' + v : v + '/' + u;
      if (seen.has(key)) return [];
      seen.add(key);
      const [x, z] = at((s + t) / 2), e = probeDistance(span);
      const plus = surface(x + nx * e, z + nz * e);
      const minus = surface(x - nx * e, z - nz * e);
      if (!plus || !minus || plus === minus) return [];
      const delta = plus.height(x, z) - minus.height(x, z);
      if (Math.abs(delta) < 0.16) return [];
      const [hi, lo] = delta > 0 ? [plus, minus] : [minus, plus];
      return [{
        a: [p[0], hi.height(...p), p[1]], b: [q[0], hi.height(...q), q[1]],
        lowA: Math.min(hi.height(...p), lo.height(...p)), lowB: Math.min(hi.height(...q), lo.height(...q)),
        nx: delta > 0 ? -nx : nx, nz: delta > 0 ? -nz : nz,
      }];
    });
  });
}

function sideEdge(roof: IprRoof, a: RoofPoint, b: RoofPoint) {
  const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
  const along = ([x, , z]: RoofPoint) => ((x - a[0]) * dx + (z - a[2]) * dz) / len;
  const inline = ([x, , z]: RoofPoint) => Math.abs((x - a[0]) * dz - (z - a[2]) * dx) < PLANE_EPS * len;
  const overlaps = (p: RoofPoint, q: RoofPoint) => inline(p) && inline(q) &&
    Math.min(len, Math.max(along(p), along(q))) - Math.max(0, Math.min(along(p), along(q))) > PLANE_EPS;
  const occupied = [...roof.risers, ...roof.farRisers].some(s => overlaps(s.a, s.b)) ||
    roof.details.some(t => t.every(inline) && t.some((p, j) => overlaps(p, t[(j + 1) % 3])));
  return { dx, dz, len, along, inline, overlaps, occupied };
}

// Barycentrické výšky přímo z trojúhelníků orientovaných vzhůru.
// Funkce seam dává vnitřku výplně jinou výšku než vykreslená síť.
function surfaceHeight(mesh: Triangle[], x: number, z: number) {
  const weight = (p: RoofPoint, q: RoofPoint) => (p[2] - z) * (q[0] - x) - (p[0] - x) * (q[2] - z);
  let top = -Infinity;
  for (const [a, b, c] of mesh) {
    const u = weight(b, c), v = weight(c, a), w = weight(a, b);
    if (u >= 0 && v >= 0 && w >= 0) top = Math.max(top, (u * a[1] + v * b[1] + w * c[1]) / (u + v + w));
  }
  return top;
}

/** U úzkého klínu může bok AB vést prakticky po obvodu: za lícem už
 * není místo ani pro sondu stupně. Rozdělíme jen výplň ABC nejkratším
 * řezem z B na okap AC. Na AB pak leží spodní deska, na BC horní;
 * obě kóty B známe ze stupně, kótu řezu určuje stávající okap. */
function seatFillerSide(roof: IprRoof, tri: Triangle, side: Riser, footprint: Polygon): Riser {
  const { a, b, lowB, nx, nz } = side;
  const offset = probeDistance(Math.hypot(b[0] - a[0], b[2] - a[2]));
  if (contains((a[0] + b[0]) / 2 - nx * offset, (a[2] + b[2]) / 2 - nz * offset, [footprint[0]])) return side;

  const c = tri.find(p => p !== a && p !== b)!;
  const same = (p: RoofPoint, q: RoofPoint) => p.every((v, i) =>
    Math.abs(v - q[i]) < PLANE_EPS && Math.fround(v) === Math.fround(q[i]));
  const eave = (joins: Join[]) => joins.find(j => (same(j.a, a) && same(j.b, c)) || (same(j.a, c) && same(j.b, a)));
  const near = eave(roof.joins), far = eave(roof.farJoins);
  if (!near || !far) return side;

  // BC musí mít právě jeden protějšek se stejnými kótami v obou sítích.
  const forward = tri[(tri.indexOf(a) + 1) % 3] === b;
  const [u, v] = forward ? [c, b] : [b, c];
  const bc = sideEdge(roof, b, c);
  const backed = (mesh: Triangle[]) => {
    if (!mesh.includes(tri)) return false;
    let count = 0;
    for (const face of mesh) if (face !== tri) for (let i = 0; i < 3; i++) {
      const p = face[i], q = face[(i + 1) % 3];
      if (!bc.overlaps(p, q)) continue;
      if (!same(p, u) || !same(q, v)) return false;
      count++;
    }
    return count === 1;
  };
  if (!backed(roof.near) || !backed(roof.far)) return side;

  const ex = c[0] - a[0], ez = c[2] - a[2];
  const t = Math.min(1, ((b[0] - a[0]) * ex + (b[2] - a[2]) * ez) / (ex * ex + ez * ez));
  if (!(t > 0)) return side;
  const d: RoofPoint = t === 1 ? c : [a[0] + t * ex, a[1] + t * (c[1] - a[1]), a[2] + t * ez];
  const lower: RoofPoint = [b[0], lowB, b[2]];
  const pieces = [tri.map(p => p === b ? lower : p === c ? d : p) as Triangle];
  if (d !== c) pieces.push(tri.map(p => p === a ? d : p) as Triangle);
  if (pieces.some(p => roofNormal(p.map(q => q.map(Math.fround)) as Triangle)[1] <= 0)) return side;

  const { dx, dz, len, occupied } = sideEdge(roof, d, b);
  if (!len || occupied) return side;
  const sign = forward ? 1 : -1;
  const result = { a: d, b, lowA: d[1], lowB, nx: -sign * dz / len, nz: sign * dx / len };
  const x = (b[0] + d[0]) / 2, z = (b[2] + d[2]) / 2, e = probeDistance(len);
  for (const mesh of [roof.near, roof.far]) {
    const next = [...mesh.filter(face => face !== tri), ...pieces];
    const low = surfaceHeight(next, x + result.nx * e, z + result.nz * e);
    const high = surfaceHeight(next, x - result.nx * e, z - result.nz * e);
    if (!Number.isFinite(low) || !(high > low)) return side;
  }

  // Sdílený řez i pro fasádu, aby po převodu na Float32 nevznikl T-spoj.
  for (const mesh of [roof.near, roof.far]) mesh.splice(mesh.indexOf(tri), 1, ...pieces);
  if (d !== c) {
    for (const [joins, j] of [[roof.joins, near], [roof.farJoins, far]] as const) {
      joins.splice(joins.indexOf(j), 1, { ...j, b: d }, { ...j, a: d });
    }
  }
  return result;
}

function clearTip(surface: Triangle[], strip: Triangle[], stripFace: Triangle, a: RoofPoint, b: RoofPoint, low: number): boolean {
  const f = Math.fround;
  const here = (p: RoofPoint, q: RoofPoint) => f(p[0]) === f(q[0]) && f(p[2]) === f(q[2]);
  const turn = (p: RoofPoint, q: RoofPoint, r: RoofPoint) =>
    (f(q[0]) - f(p[0])) * (f(r[2]) - f(p[2])) - (f(q[2]) - f(p[2])) * (f(r[0]) - f(p[0]));
  let upper = false, opposite = false;
  for (const t of surface) {
    if (t.some(p => here(p, a) && f(p[1]) !== f(a[1]))) return false;
    const atB = t.find(p => here(p, b));
    if (atB && f(atB[1]) !== f(b[1]) && f(atB[1]) !== f(low)) return false;
    // Samotný vodorovný okraj ještě nedokládá dvě ploché desky.
    if (atB && !strip.includes(t)) {
      if (!t.every(p => Math.abs(p[1] - atB[1]) < PLANE_EPS)) return false;
      if (f(atB[1]) === f(b[1])) upper = true;
    }
    if (turn(...t) >= 0) return false;
    if (t === stripFace) continue;
    if (atB && f(atB[1]) === f(low) && t.some(p => here(p, a))) {
      if (opposite) return false;
      opposite = true;
      continue;
    }

    // Otevřený úsek AB nesmí ani zavadit o jiný trojúhelník.
    // Průnik jeho tří polorovin s parametrickou úsečkou (líc vzhůru).
    let start = 0, end = 1;
    for (let i = 0; i < 3; i++) {
      const p = t[i], q = t[(i + 1) % 3];
      const u = turn(p, q, a), v = turn(p, q, b);
      if (u > 0 && v > 0) { start = 1; break; }
      if (u > 0) start = Math.max(start, u / (u - v));
      if (v > 0) end = Math.min(end, u / (u - v));
    }
    if (start <= end && start < 1 && end > 0) return false;
  }
  return upper && opposite;
}

/** Výška výplně je po triangulaci lineární podél hrany. Nový dotaz na nejbližší
 * desku uvnitř hrany by na konci stupně vrátil spodní desku a bok ztratil. */
function fillerSides(roof: IprRoof, strip: Triangle[], footprint: Polygon): Riser[] {
  const { near, far, risers, farRisers } = roof;
  if (!strip.length || !risers.length || !farRisers.length) return [];
  const eps = 1e-6;
  const boundary = (p: RoofPoint, r: Pair[]) => r.some((q, i) => i > 0 && onEdge([p[0], p[2]], r[i - 1], q) !== null);
  const stepEnds = (steps: Riser[]) => steps.flatMap(s => {
    const level = Math.abs(s.a[1] - s.b[1]) < eps && Math.abs(s.lowA - s.lowB) < eps;
    return [{ p: s.a, low: s.lowA, level }, { p: s.b, low: s.lowB, level }];
  });
  const nearEnds = stepEnds(risers), farEnds = stepEnds(farRisers);
  const at = (p: RoofPoint, q: RoofPoint) => Math.hypot(p[0] - q[0], p[2] - q[2]) < eps;
  const stepAt = (b: RoofPoint, candidates: typeof nearEnds) => {
    const ends = candidates.filter(({ p }) => at(p, b));
    return ends.length === 1 && Math.abs(ends[0].p[1] - b[1]) < eps ? ends[0] : null;
  };
  const sides: { tri: Triangle; side: Riser; interior: boolean }[] = [];
  for (const tri of strip) for (let i = 0; i < 3; i++) {
    // A je špička, B horní konec právě jednoho stupně v obou LOD.
    const u = tri[i], v = tri[(i + 1) % 3];
    const outerU = boundary(u, footprint[0]), outerV = boundary(v, footprint[0]);
    const interior = !outerU && !outerV;
    const [a, b] = outerU || (interior && u[1] < v[1]) ? [u, v] : [v, u];
    if (footprint.some(r => boundary(b, r))) continue;
    const end = stepAt(b, nearEnds), farEnd = stepAt(b, farEnds);
    if (!end || !farEnd || Math.abs(end.low - farEnd.low) > eps) continue;
    const lowB = end.low;
    // Bez opory o obrys jen mezi dvěma vodorovnými úrovněmi.
    // Neprodlužovat šikmé či sbíhavé stupně a nespojovat dva konce.
    if (interior && (!end.level || !farEnd.level || Math.abs(a[1] - lowB) > eps ||
        footprint.some(r => boundary(a, r)) || nearEnds.some(({ p }) => at(p, a)) ||
        farEnds.some(({ p }) => at(p, a)))) continue;
    const { dx, dz, len, along, inline, overlaps, occupied } = sideEdge(roof, a, b);
    if (len < 0.05 || (b[1] - lowB) / 2 < 0.16 || occupied) continue;

    // Souřadnice v metrech podél AB. Dolní hranu musí celou a právě jednou
    // doložit protisměrné hrany sousední desky, i když je rozdělená na části.
    const sign = a === u ? 1 : -1;
    const low = (d: number) => a[1] + (lowB - a[1]) * d / len;
    const covered = (surface: Triangle[]) => {
      const spans: Pair[] = [];
      for (const t of surface) {
        if (t === tri) continue;
        for (let j = 0; j < 3; j++) {
          const p = t[j], q = t[(j + 1) % 3];
          // Za špičkou nesmí pokračovat stejná přímka přes mezeru
          // ve spodní hraně. Kratší část by se tvářila jako celý bok.
          if (interior && inline(p) && along(p) < -eps) return false;
          if (!overlaps(p, q)) continue;
          const s = along(p), e = along(q);
          if ((e - s) * sign >= 0 || strip.includes(t) ||
              Math.abs(low(s) - p[1]) > eps || Math.abs(low(e) - q[1]) > eps) return false;
          spans.push([Math.max(0, Math.min(s, e)), Math.min(len, Math.max(s, e))]);
        }
      }
      let end = 0;
      for (const [s, e] of spans.sort((p, q) => p[0] - q[0])) {
        if (Math.abs(s - end) > eps) return false;
        end = e;
      }
      return Math.abs(end - len) < eps;
    };
    // Uvnitř nemáme oporu v obrysu. Vyžadujeme celou protější hranu
    // i po uložení do Float32, bez třetí desky nebo další kóty ve špičce.
    if (interior && (!clearTip(near, strip, tri, a, b, lowB) || !clearTip(far, strip, tri, a, b, lowB))) continue;
    // Ověřit i před sloučením rovin: sjednocení v LOD1 může skrýt překryv.
    if (covered(near) && covered(far)) {
      sides.push({ tri, interior, side: { a, b, lowA: a[1], lowB, nx: -sign * dz / len, nz: sign * dx / len } });
    }
  }
  return sides.map(({ tri, side, interior }) => interior ? side : seatFillerSide(roof, tri, side, footprint));
}

// Jednotlivé prstence detailu mohou mít různý směr. Zachováme jen celý
// plášť nad vlastním půdorysem. Po párových hranách XYZ musí sousedé
// proběhnout opačně, přes vícenásobný styk orientaci nepřenášíme.
// U ověřených otevřených vikýřů určuje vnějšek kladný průmět víka.
function seatedDetails(triangles: Triangle[], inside: (p: RoofPoint) => boolean): Triangle[] {
  const edges = new Map<string, Triangle[]>();
  const sides = (t: Triangle) => t.map((a, i) => {
    const b = t[(i + 1) % 3];
    return { a, key: String(a) < String(b) ? a + '/' + b : b + '/' + a };
  });
  for (const t of triangles) for (const { key } of sides(t)) {
    const list = edges.get(key) ?? [];
    list.push(t);
    edges.set(key, list);
  }
  const done = new Set<Triangle>(), result: Triangle[] = [];
  for (const start of triangles) {
    if (done.has(start)) continue;
    const flips = new Map<Triangle, boolean>([[start, false]]);
    let projection = 0;
    for (const [t, reverse] of flips) {
      done.add(t);
      projection += roofNormal(t)[1] * (reverse ? -1 : 1);
      for (const { a, key } of sides(t)) {
        const pair = edges.get(key)!;
        if (pair.length !== 2) continue;
        const other = pair[0] === t ? pair[1] : pair[0];
        const from = sides(other).find(s => s.key === key)!.a;
        const flip = reverse !== (String(from) === String(a));
        if (flips.has(other) && flips.get(other) !== flip) throw new Error('Neorientovatelný detail.');
        flips.set(other, flip);
      }
    }
    if (![...flips.keys()].every(t => t.every(inside))) continue;
    if (!projection) throw new Error('Chybí orientace pláště.');
    for (const [t, reverse] of flips) {
      result.push(reverse !== (projection < 0) ? [t[0], t[2], t[1]] : t);
    }
  }
  return result;
}

function panelRoof({ mesh, joins, seamWidth, wing }: ReturnType<typeof cutPanels>, base: number, details: Triangle[]): IprRoof {
  const eave = Math.min(...joins.flatMap(({ a, b }) => [a[1], b[1]]));
  if (!Number.isFinite(eave) || eave < base + IPR_LOW_EAVE) throw new Error('Nízký okap.');
  for (const t of mesh) {
    const gpu = t.map(p => p.map(Math.fround)) as Triangle;
    if (!(roofNormal(t)[1] > 0 && roofNormal(gpu)[1] > 0)) throw new Error('Přetočený výřez.');
  }
  // Při společném řezu leží protilehlá hrana přímo v krytině.
  // I pod 1 mm může po Float32 zbýt skutečný klín výplně.
  for (const join of joins as Join[]) {
    const top = Math.max(join.a[1], join.b[1]);
    if (top - eave < .001 && Math.fround(top) > Math.fround(eave)) join.exactFill = true;
  }
  const risers = compoundSteps(mesh);
  return { ...(wing && { wing }), near: mesh, far: mesh, joins, farJoins: joins, risers, farRisers: risers, eave, seamWidth, details };
}

// Obě původní sítě a oba obrysy mají samostatné otisky ve stableRoof.
// Společný řez se nikdy neukládá jako samostatná měřená plocha.
const ridgeIds = [28701196, 28701197];

export function fitRidgeRoofs(records: BuildingRec[], selected: Map<number, IprFace[]>, baseAt: (rec: BuildingRec) => number) {
  if (!selected.has(ridgeIds[0]) || !selected.has(ridgeIds[1])) return;
  try {
    const parts = ridgeIds.map(id => {
      const found = records.filter(b => b.id === id);
      const rec = found[0], faces = selected.get(id)!;
      if (found.length !== 1 || rec.minH || rec.holes?.length || isHiddenBuilding(rec) || isChurchBuilding(rec) ||
          !stableRoof(id, faces, () => stamp(rec))) throw Error('Změněná strana hřebene.');
      const details = faces.filter(f => f.kind === 2).map(f => f.points);
      return { rec, details, panels: faces.filter(f => f.kind === 1).map(f => f.points) };
    });
    const cuts = divideRidge(parts.map(p => ring(p.rec.p)), parts.flatMap(p => p.panels));
    const roofs = new Map<number, IprRoof>();
    for (const [k, { rec, details }] of parts.entries()) {
      const ornaments = seatedDetails(details, ([x, , z]) => pointInRing(x, z, rec.p));
      const roof = panelRoof({ ...cuts[k], wing: undefined }, baseAt(rec), ornaments);
      roof.internalEdge = cuts[k].internalEdge;
      const kept = dropSlivers(roof);
      if (!kept) return;
      roofs.set(rec.id, kept);
    }
    return roofs;
  } catch {
    return;
  }
}

/**
 * Revize 981 F: horní mez kolize budovy se střechou IPR. U 30 z 32 případů revize R03 má OSM jen
 * výchozí výšku 4,3 m a nad ní je vidět dům bez kolize. Vrchol krytiny (bez detailů jako komíny)
 * odpovídá výšce OSM včetně střechy. Jen zvyšuje: opačný směr (OSM výš než IPR) zůstává.
 */
export function iprCollisionTop(roof: IprRoof, osmTop: number): number | undefined {
  let top = -Infinity;
  for (const t of roof.near) for (const p of t) top = Math.max(top, p[1]);
  return top > osmTop + 0.05 ? top : undefined;
}

/**
 * Táž mez z neosazených zaměřených ploch, když se usazení vynechá (nízký detail): vrchol krytiny
 * usazení nezvyšuje, liší se nejvýš o okraj ořízlý mimo obrys OSM.
 */
export function iprSurveyTop(faces: IprFace[], osmTop: number): number | undefined {
  let top = -Infinity;
  for (const f of faces) if (f.kind === 1) for (const p of f.points) top = Math.max(top, p[1]);
  return top > osmTop + 0.05 ? top : undefined;
}

/** Udrží zaměřené plochy uvnitř obrysu OSM. Zbylý pás krytiny dosadí podle nejbližšího okraje. */
export function fitIprRoof(rec: BuildingRec, faces: IprFace[], base: number): IprRoof | null {
  const roof = fitRoof(rec, faces, base);
  return roof && dropSlivers(roof);
}

function fitRoof(rec: BuildingRec, faces: IprFace[], base: number): IprRoof | null {
  if (ridgeIds.includes(rec.id) || isHiddenBuilding(rec) || isChurchBuilding(rec) || rec.minH || rec.p.length < 6) return null;
  try {
    const footprint = [rec.p, ...(rec.holes ?? [])].map(ring);
    const stable = stableRoof(rec.id, faces, () => stamp(rec));
    const roofs = faces.filter(f => f.kind === 1 && (stable || Math.abs(roofNormal(f.points)[1]) >= 0.02));
    const inside = ([x, , z]: RoofPoint) => pointInRing(x, z, rec.p) && !rec.holes?.some(h => pointInRing(x, z, h));
    const end = shellEnd(rec.id);
    if (stable && end) {
      if (footprint.length !== 1) return null;
      const details = seatedDetails(faces.slice(end).map(f => f.points), inside);
      if (details.length !== faces.length - end) return null;
      return cutShell(footprint[0], faces.slice(0, end), details, base, inside);
    }
    const ornaments = faces.filter(f => f.kind === 2 || (!stable && f.kind === 1 && Math.abs(roofNormal(f.points)[1]) < 0.02))
      .map(f => f.points);
    const details = stable && completeDetails(rec.id) ? seatedDetails(ornaments, inside)
      : dropTornDetails(ornaments, ornaments.filter(p => Math.hypot(...roofNormal(p)) >= 0.15 && p.every(inside)), rec.holes);
    if (stable && sharedPanels(rec.id)) {
      return panelRoof(cutPanels(footprint, roofs.map(f => f.points), originalWing(rec, base), rec.id === 28701201), base, details);
    }
    const planes = roofs.flatMap(f => patchOf(f.points, footprint));
    if (!planes.length) return null;
    const projected = roofs.map(({ points }) => {
      const xy = points.map(([x, , z]): Pair => [x, z]);
      return [[...xy, xy[0]]];
    });
    const rawCoverage = polygon.union(projected[0], ...projected.slice(1));
    if (stable) {
      const sum = roofs.reduce((total, f) => total - roofNormal(f.points)[1] / 2, 0);
      if (Math.abs(area(rawCoverage) - sum) >= 1e-8) return null;
    }
    const coverage = polygon.intersection(footprint, rawCoverage);
    const covered = area(coverage) / area([footprint]);
    if (!(covered >= IPR_BAND_COVER)) return null;
    const measured = outlines(coverage);
    const missing = polygon.difference(footprint, rawCoverage);
    let seamWidth = 0;
    const plates = planes.map(p => ({ p, polygons: p.shape.map(shape => ({ shape, ...probeBounds(shape[0]) })) }));
    const seam = (x: number, z: number) => {
      const edge = nearestEdge(x, z, measured);
      seamWidth = Math.max(seamWidth, edge.distance);
      const heights = plates.filter(({ polygons }) => polygons.some(s => edge.x >= s.minX && edge.x <= s.maxX && edge.z >= s.minZ && edge.z <= s.maxZ &&
        contains(edge.x, edge.z, s.shape))).map(({ p }) => p.height(edge.x, edge.z));
      if (!heights.length) throw new Error('Chybí výška na okraji střechy IPR.');
      return Math.max(...heights);
    };
    const filler = missing.length ? [{ shape: missing, height: seam }] : [];
    // Dva ořezy téže hrany mohou dát průsečíky lišící se o poslední bity.
    // Jen u čisté krytiny: (A ∩ F) ∪ (B ∩ F) = (A ∪ B) ∩ F.
    // Zkontrolovat i plochy mimo obrys, aby ořez neskryl skutečný překryv.
    const retryUnion = (members: Plane[]) => {
      let sum = 0;
      for (const f of faces) if (f.kind === 1) {
        const ny = roofNormal(f.points)[1];
        if (!(ny <= -.02 || (stable && ny < 0))) throw new Error('Neplatný sklon desky IPR.');
        sum -= ny / 2;
      }
      if (!(Math.abs(area(rawCoverage) - sum) < 1e-8)) throw new Error('Překryv před ořezem IPR.');
      const [first, ...rest] = members.map(m => m.source);
      const shape = polygon.intersection(footprint, polygon.union(first, ...rest));
      const clipped = members.reduce((a, m) => a + area(m.shape), 0);
      if (!shape.length || !(Math.abs(area(shape) - clipped) < 1e-8)) throw new Error('Jiná plocha po ořezu IPR.');
      return shape;
    };
    // Washingtonova a dům 90661612 v t_9_4: přímé sjednocení ořezů jinak
    // vyčerpá mez událostí polygon-clippingu před stejným ověřeným výpočtem ze zdrojových ploch.
    // Totéž zdržovalo domy 114543333 (t_9_1) a 49732377 (t_2_7) o sekundy. Podle počtu rovin takové domy poznat nejde
    // (mají jich 30 a 17) a společné sjednocení by tisícům jiných domů střechu odmítlo, proto zůstává výčet.
    const order = rec.id === 42743057 || rec.id === 86180 || rec.id === 30808710 || rec.id === 30789603 || rec.id === 90661612 ||
      rec.id === 114543333 || rec.id === 49732377 ? 'group' : rec.id === 31777130 ? 'pair' : 'clip';
    const build = (planes: Plane[], filler: Patch[]): IprRoof | null => {
      const envelope = mergePlanes(planes, 0.075, retryUnion, order);
      // Jen v dotčené skupině znovu slučovat výhradně shodné roviny.
      const merged = envelope.flatMap(g => g.movesEdge ? mergePlanes(g.members, PLANE_EPS, retryUnion, order) : [g]);
      const nearPatches = [...planes, ...filler], farPatches = [...merged, ...filler];
      // Bez sloučené roviny jsou obě úrovně z týchž obrysů: napojení a stupně stačí spočítat jednou.
      const unmerged = merged.length === planes.length && merged.every((g, i) => g.shape === planes[i].shape);
      const strip = triangulate(filler);
      const near = [...triangulate(planes), ...strip], far = [...triangulate(merged), ...strip];
      const sharedCut = rec.id === 86194;
      // Na Petříně jsou krátké úseky původních desek jen na dvou
      // vnějších hranách. Ostatní spáry zůstávají v původním režimu.
      const shortEdges = rec.id === 31616658 ? [1, 3] : stable || sharedCut || rec.id === 390952689 || rec.id === 31773694 || rec.id === 30475796 || rec.id === 559155095 || rec.id === 27820567 || rec.id === 27859076 || rec.id === 37086981 ||
        rec.id === 75095 || rec.id === 2318356 ||
        rec.id === 173673070 || rec.id === 30789603 || rec.id === 585682844 || rec.id === 85310 || rec.id === 27859062 || rec.id === 27859068;
      const joins = joinsFor(footprint, nearPatches, shortEdges, sharedCut);
      const farJoins = unmerged ? joins.map(copyJoin) : joinsFor(footprint, farPatches, shortEdges, sharedCut);
      // Dělení fasády a výplní je společné oběma LOD. Zpřesnění svahů
      // nesmí posunout okap ani změnit mez výšky nad terénem.
      const eaveJoins = envelope.some(g => g.movesEdge) ? joinsFor(footprint, [...envelope, ...filler]) : [];
      const eave = Math.min(...[...joins, ...farJoins, ...eaveJoins].flatMap(({ a, b }) => [a[1], b[1]]));
      if (!near.length || !far.length || !Number.isFinite(eave) || eave < base + IPR_LOW_EAVE ||
        seamWidth > (covered < IPR_COVER ? IPR_BAND_SEAM : 5)) return null;
      const risers = risersFor(nearPatches), farRisers = unmerged ? risers.map(copyJoin) : risersFor(farPatches);
      const roof = { eave, near, far, details, joins, farJoins, risers, farRisers, seamWidth };
      const sides = fillerSides(roof, strip, footprint);
      for (const side of sides) supportStep(roof, strip, side);
      risers.push(...sides);
      farRisers.push(...sides);
      for (const side of sides) joinStepFan(roof, strip, side);
      for (const side of sides) joinStepEdge(roof, strip, side);
      if (stable) {
        // Po ořezu a sloučení kontrolujeme i malé zbytky a výplně.
        // Záporný nebo nulový průmět na GPU znamená návrat celého domu.
        const target = area([footprint]);
        for (const mesh of [near, far]) {
          let sum = 0;
          for (const t of mesh) {
            const rounded = t.map(p => p.map(Math.fround)) as Triangle;
            if (!(roofNormal(rounded)[1] > 0)) return null;
            sum += roofNormal(t)[1] / 2;
          }
          if (Math.abs(sum - target) >= 1e-8) return null;
        }
      }
      // Újezd má na stejném styku stupně od několika milimetrů po 35 cm.
      // Za V Templu se horní deska na jednom konci klínu dotýká nižší
      // krytiny. Tenký průmět horní desky prostorová sonda přehlédne.
      if (stable || rec.id === 179176517 || rec.id === 182783342 || rec.id === 30286191 || rec.id === 173673060) {
        roof.risers = compoundSteps(near);
        roof.farRisers = compoundSteps(far);
        if (stable && rec.id === 88192) {
          // U Generali zdroj obsahuje i svislý detail totožný se stupněm.
          // Ponechat stěnu v obou LOD, druhý líc vyřadit jen při shodě
          // všech tří vrcholů ve Float32 se skutečnou triangulací iprWall.
          const key = (t: Triangle) => t.map(p => p.map(Math.fround).join()).sort().join('/');
          const walls = new Set(roof.risers.flatMap(({ a, b, lowA, lowB }) => {
            const i: RoofPoint = [a[0], lowA, a[2]], j: RoofPoint = [b[0], lowB, b[2]];
            return [key([i, j, b]), key([i, b, a])];
          }));
          roof.details = details.filter(t => !walls.has(key(t)));
        }
      }
      return roof;
    };
    const roof = build(planes, filler);
    return stable || !roof ? roof : seatGables(roof, footprint, planes, filler, build);
  } catch {
    return null;
  }
}

/**
 * Revize 981 B: trojúhelník, který po uložení do Float32 (pozice jdou do bufferu ve světových
 * souřadnicích beze změny) splyne do úsečky nebo bodu nebo převrátí orientaci, GPU nenakreslí
 * nebo nakreslí obráceně. Takový trojúhelník je mikroplocha pod rozlišením IPR (např. slot 265,
 * OSM 604257351, 1,2·10⁻⁶ m²) a vypuštěním se obraz nezmění. Rozhoduje šířka (výška k nejdelší
 * hraně), ne plocha: pás 6 m × 0,05 mm (−4/−1) je neviditelný. Kdyby splynul trojúhelník širší než
 * 1 mm, šlo by o skutečnou díru: střecha se odmítne celá a zůstane náhrada OSM.
 */
const SLIVER_CROSS = 1e-6; // dvojnásobek plochy po zaokrouhlení, m²
const SLIVER_WIDTH = 1e-3; // m, nad tím by vypuštění bylo vidět

export function isFloat32Sliver(t: Triangle): boolean {
  const n = roofNormal(t), r = roofNormal(t.map(p => p.map(Math.fround)) as Triangle);
  return Math.hypot(...r) < SLIVER_CROSS || n[0] * r[0] + n[1] * r[1] + n[2] * r[2] <= 0;
}

function sliverWidth([a, b, c]: Triangle): number {
  const edge = Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])));
  return edge > 0 ? Math.hypot(...roofNormal([a, b, c])) / edge : 0;
}

function keepVisible(list: Triangle[]): Triangle[] | null {
  if (!list.some(isFloat32Sliver)) return list;
  const kept: Triangle[] = [];
  for (const t of list) {
    if (!isFloat32Sliver(t)) kept.push(t);
    else if (sliverWidth(t) >= SLIVER_WIDTH) return null;
  }
  return kept;
}

function dropSlivers(roof: IprRoof): IprRoof | null {
  const near = keepVisible(roof.near), far = roof.far === roof.near ? near : keepVisible(roof.far);
  const details = keepVisible(roof.details);
  if (!near?.length || !far?.length || !details) return null;
  roof.near = near;
  roof.far = far;
  roof.details = details;
  return roof;
}

/**
 * D193: štít IPR u stěny OSM. Svislý líc stupně, který leží do 0,1 m od fasády (krok mřížky IPR,
 * fasáda OSM 5 cm), patří do roviny stěny. Úzký zbytek střechy mezi lícem a stěnou je jen rozdíl
 * kresby obou zdrojů; převezme ho plocha na vnitřní straně stupně.
 */
export const GABLE_SNAP = 0.1;

/** Svislá sonda používá stejnou projekci a pořadí operací jako Three r180.
 * Skládání štítů porovnává výšky přímo, takže záleží i na zaokrouhlení zásahu. */
function meshHeight(mesh: Triangle[], x: number, z: number): number {
  const originY = 1000;
  let height = -Infinity;
  for (const triangle of mesh) {
    const [a, b, c] = triangle;
    const [nx, ny, nz] = roofNormal(triangle);
    if (!(ny > 0)) continue;
    const dx = x - a[0], dz = z - a[2];
    const alongAB = dz * (c[0] - a[0]) - dx * (c[2] - a[2]);
    const alongAC = (b[2] - a[2]) * dx - (b[0] - a[0]) * dz;
    if (alongAB < 0 || alongAC < 0 || alongAB + alongAC > ny) continue;
    const scaledDistance = dx * nx + (originY - a[1]) * ny + dz * nz;
    if (scaledDistance >= 0) height = Math.max(height, originY - scaledDistance / ny);
  }
  return height;
}

/** Stupně, jejichž normála nemíří od vyšší k nižší vykreslené ploše. */
function brokenSteps(roof: IprRoof): { step: Riser; lower: number; higher: number }[] {
  return ([[roof.near, roof.risers], [roof.far, roof.farRisers]] as const).flatMap(([mesh, steps]) => steps.flatMap(step => {
    const { a, b, nx, nz } = step, x = (a[0] + b[0]) / 2, z = (a[2] + b[2]) / 2;
    const d = probeDistance(Math.hypot(b[0] - a[0], b[2] - a[2]));
    const lower = meshHeight(mesh, x + nx * d, z + nz * d), higher = meshHeight(mesh, x - nx * d, z - nz * d);
    return Number.isFinite(lower) && higher > lower ? [] : [{ step, lower, higher }];
  }));
}

/** Pás mezi lícem stupně u fasády a fasádou a plocha, která ho převezme (nebo nic). */
function gableSliver(footprint: Polygon, patches: Patch[], { step, lower, higher }: ReturnType<typeof brokenSteps>[number]) {
  const { a, b, nx, nz } = step, len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const wall = outlines([footprint]);
  if (nearestEdge(a[0], a[2], wall).distance > GABLE_SNAP || nearestEdge(b[0], b[2], wall).distance > GABLE_SNAP) return null;
  const x = (a[0] + b[0]) / 2, z = (a[2] + b[2]) / 2, w = 2 * GABLE_SNAP;
  const out = (s: number) => !contains(x + s * nx * w, z + s * nz * w, footprint);
  // Strana ke stěně: za ní už není obrys. U úzkého výběžku obrysu rozhodne chybějící plocha.
  const side = out(1) !== out(-1) ? (out(1) ? 1 : -1) : !Number.isFinite(higher) ? -1 : !Number.isFinite(lower) ? 1 : 0;
  if (!side) return null;
  const sx = side * nx * w, sz = side * nz * w;
  const band = polygon.intersection([footprint[0]], [[[a[0], a[2]], [b[0], b[2]], [b[0] + sx, b[2] + sz], [a[0] + sx, a[2] + sz], [a[0], a[2]]]]);
  if (!band.length || area(band) > GABLE_SNAP * len) return null;
  const e = probeDistance(len), px = x - side * nx * e, pz = z - side * nz * e;
  let inner: Patch | undefined, top = -Infinity;
  for (const p of patches) {
    if (!p.shape.some(s => contains(px, pz, s))) continue;
    const y = p.height(px, pz);
    if (y > top) { top = y; inner = p; }
  }
  return inner ? { band, inner } : null;
}

/** Opakuje stavbu střechy, dokud stupně u stěn neleží v rovině fasády. Zbývá-li vadný stupeň,
 * například uvnitř střechy, ponechá původní budovu. */
function seatGables(roof: IprRoof, footprint: Polygon, planes: Plane[], filler: Patch[],
  build: (planes: Plane[], filler: Patch[]) => IprRoof | null): IprRoof | null {
  let current: IprRoof | null = roof;
  for (let pass = 0; current && pass < 3; pass++) {
    const broken = brokenSteps(current);
    if (!broken.length) return current;
    let cuts = 0;
    for (const s of broken) {
      const cut = gableSliver(footprint, [...planes, ...filler], s);
      if (!cut) continue;
      const clip = <P extends Patch>(p: P): P[] => {
        const shape = polygon.difference(p.shape, cut.band);
        return shape.length ? [{ ...p, shape }] : [];
      };
      const { inner } = cut;
      planes = planes.flatMap(clip);
      filler = filler.flatMap(clip);
      if ('source' in inner) planes.push({ shape: cut.band, height: inner.height, source: (inner as Plane).source });
      else filler.push({ shape: cut.band, height: inner.height });
      cuts++;
    }
    if (!cuts) break;
    current = build(planes, filler);
  }
  return current && !brokenSteps(current).length ? current : null;
}

/** Je-li výplň u boku AB rozdělená dlouhými úhlopříčkami z A, horní
 * kóta B se může uplatnit jen v nepatrném klínu. V konvexních dvojicích
 * výplně přepneme AC na BD, až horní plocha dosáhne za líc stupně.
 * Společná síť obou LOD zachová všechny vrcholy i celý obvod výplně. */
function supportStep(roof: IprRoof, strip: Triangle[], { a, b, nx, nz }: Riser) {
  const first = strip.find(t => t.includes(a) && t.includes(b));
  if (!first) return;
  const x = (a[0] + b[0]) / 2, z = (a[2] + b[2]) / 2;
  const d = Math.min(0.015, Math.hypot(b[0] - a[0], b[2] - a[2]) / 5);
  const height = ([p, q, r]: Triangle, offset: number) => {
    const px = x + nx * offset, pz = z + nz * offset;
    const edge = (u: RoofPoint, v: RoofPoint) =>
      (u[2] - pz) * (v[0] - px) - (u[0] - px) * (v[2] - pz);
    const s = edge(q, r), t = edge(r, p), u = edge(p, q);
    if (s < 0 || t < 0 || u < 0) return -Infinity;
    // Interpolace rozdílů zachová přesnou kótu vodorovné plochy.
    return p[1] + (t * (q[1] - p[1]) + u * (r[1] - p[1])) / (s + t + u);
  };
  if (Number.isFinite(height(first, -d))) return;
  let lower = -Infinity;
  for (const mesh of [roof.near, roof.far]) {
    const low = Math.max(...mesh.map(t => height(t, d)));
    const high = Math.max(...mesh.map(t => height(t, -d)));
    if (!Number.isFinite(low) || !Number.isFinite(high) || high > low) return;
    lower = Math.max(lower, low);
  }

  // Soused musí sdílet oba vrcholy přímo z triangulace téže výplně.
  // Při nejednoznačnosti nebo převrácení zahodíme celý návrh.
  const changes = new Map<Triangle, Triangle>();
  let face = first;
  while (!Number.isFinite(height(face, -d))) {
    const c = face.find(p => p !== a && p !== b)!;
    const adjacent = strip.filter(t => t !== first && !changes.has(t) && t.includes(a) && t.includes(c));
    if (adjacent.length !== 1) return;
    const other = adjacent[0], next = other.find(p => p !== a && p !== c)!;
    const back = other.map(p => p === a ? b : p) as Triangle;
    face = face.map(p => p === c ? next : p) as Triangle;
    for (const tri of [face, back]) {
      if (roofNormal(tri)[1] < 1e-6 || roofNormal(tri.map(p => p.map(Math.fround)) as Triangle)[1] <= 0) return;
    }
    changes.set(other, back);
  }
  if (!(height(face, -d) > lower)) return;
  changes.set(first, face);
  for (const tri of changes.keys()) if (!roof.near.includes(tri) || !roof.far.includes(tri)) return;
  for (const [tri, replacement] of changes) tri.splice(0, 3, ...replacement);
}
