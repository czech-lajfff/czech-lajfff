import { triangulateBuildingShape } from './buildingTriangulation';
import { Vector2 } from 'three';
import polygon, { type Pair, type Polygon } from 'polygon-clipping';
import type { IprFace, RoofPoint } from '../data/ipr3d';

type Triangle = IprFace['points'];
type Path = Map<Pair, Pair>;
interface Edge { a: Pair; b: Pair; cuts: Pair[] }
interface Panel { corners: Pair[]; path: Path; levels: Map<Pair, number> }

function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error('Společný řez IPR – ' + why);
}

// Počítáme z rozdílů v metrech. Pokud znaménko nelze odlišit od chyby
// součinů a odečtení, neodvozujeme z něj příslušnost k žádné desce.
function side(a: Pair, b: Pair, p: Pair) {
  const x = (b[0] - a[0]) * (p[1] - a[1]), z = (b[1] - a[1]) * (p[0] - a[0]);
  const d = x - z;
  check(Math.abs(d) > 8 * Number.EPSILON * (Math.abs(x) + Math.abs(z)), 'neurčitá strana');
  return d;
}

function inside(ring: Pair[], p: Pair) {
  let yes = false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && (side(a, b, p) > 0) === (b[1] > a[1])) yes = !yes;
  }
  return yes;
}

function signed(r: Pair[]) {
  const [x, z] = r[0];
  return r.slice(1).reduce((s, [u, v], i) => s + (r[i][0] - x) * (v - z) - (r[i][1] - z) * (u - x), 0) / 2;
}

function add(path: Path, a: Pair, b: Pair) {
  check(!path.has(a) && a !== b, 'dvojí nárok na hranu');
  path.set(a, b);
}

function loops(path: Path) {
  const rings: Pair[][] = [];
  while (path.size) {
    const first = path.keys().next().value!;
    let p = first;
    const ring: Pair[] = [];
    do {
      const q = path.get(p);
      check(q, 'neuzavřený prstenec');
      ring.push(p);
      path.delete(p);
      p = q;
    } while (p !== first);
    check(ring.length >= 3 && signed(ring) !== 0, 'nulový prstenec');
    rings.push(ring);
  }
  const polygons = rings.filter(r => signed(r) > 0).map(r => [r]);
  for (const hole of rings.filter(r => signed(r) < 0)) {
    const owners = polygons.filter(([r]) => inside(r, hole[0]));
    check(owners.length === 1, 'nepřiřazený otvor');
    owners[0].push(hole);
  }
  return polygons;
}

function interpolate(a: Pair, b: Pair, t: number): Pair {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

function parameter(a: Pair, b: Pair, p: Pair) {
  const i = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1;
  return (p[i] - a[i]) / (b[i] - a[i]);
}

function segments({ a, b, cuts }: Edge, visit: (p: Pair, q: Pair, mid: Pair) => void) {
  cuts.sort((p, q) => parameter(a, b, p) - parameter(a, b, q));
  for (let i = 1; i < cuts.length; i++) {
    const p = cuts[i - 1], q = cuts[i];
    const along = (k: number) => (Math.fround(q[k]) - Math.fround(p[k])) * (b[k] - a[k]);
    check(along(0) + along(1) > 0, 'kolaps intervalu ve Float32');
    visit(p, q, interpolate(p, q, .5));
  }
}

function intersect(e: Edge, w: Edge) {
  const { a, b } = e, { a: p, b: q } = w;
  for (const i of [0, 1]) {
    if (Math.max(a[i], b[i]) < Math.min(p[i], q[i]) || Math.max(p[i], q[i]) < Math.min(a[i], b[i])) return;
  }
  const s = side(a, b, p), t = side(a, b, q);
  if ((s > 0) === (t > 0) || (side(p, q, a) > 0) === (side(p, q, b) > 0)) return;
  // Jediný výpočet na přímce fasády pro obě kóty stupně i výplň.
  const node = interpolate(p, q, s / (s - t));
  w.cuts.push(node);
  e.cuts.push(node);
}

// Jednoduchá výplň má pevný obvod i kóty. Z přípustných triangulací
// volíme tu s nejmenším maximálním sklonem. Rekurence skládá dva kratší
// řetězce a trojúhelník, jehož vinutí musí zůstat správné i na GPU.
// Omezení počtu uzlů drží kubickou práci uvnitř workeru v mezích.
function fill(points: RoofPoint[]) {
  const n = points.length;
  const best = points.map(() => Array<{ slope: number; pivot: number } | undefined>(n));
  const gpu = points.map(p => p.map(Math.fround) as RoofPoint);
  function slope([x, y, z]: RoofPoint, b: RoofPoint, c: RoofPoint) {
    const u = b[0] - x, v = b[1] - y, w = b[2] - z;
    const r = c[0] - x, s = c[1] - y, t = c[2] - z;
    const det = u * t - w * r;
    return det > 0 ? Math.hypot(v * t - w * s, u * s - v * r) / det : Infinity;
  }
  for (let i = 1; i < n; i++) best[i - 1][i] = { slope: 0, pivot: -1 };
  for (let width = 2; width < n; width++) for (let i = 0; i + width < n; i++) {
    const j = i + width;
    for (let k = i + 1; k < j; k++) {
      const l = best[i][k], r = best[k][j];
      if (!l || !r) continue;
      const worst = Math.max(l.slope, r.slope, slope(points[i], points[k], points[j]), slope(gpu[i], gpu[k], gpu[j]));
      if (worst < (best[i][j]?.slope ?? Infinity)) best[i][j] = { slope: worst, pivot: k };
    }
  }
  const out: Triangle[] = [];
  function emit(i: number, j: number) {
    if (i + 1 >= j) return;
    const cut = best[i][j];
    check(cut, 'nestabilní výplň');
    out.push([points[i], points[j], points[cut.pivot]]);
    emit(i, cut.pivot);
    emit(cut.pivot, j);
  }
  emit(0, n - 1);
  return out;
}

function append(mesh: Triangle[], path: Path, height: (p: Pair) => number, facade?: Set<Pair>) {
  for (const rings of loops(path)) {
    const vectors = rings.map(r => r.map(([x, z]) => new Vector2(x, z)));
    const points = rings.flat().map((p): RoofPoint => [p[0], height(p), p[1]]);
    if (facade) {
      // Skutečná vnitřní díra se nesmí změnit na výplň u fasády.
      check(rings.some(r => r.some(p => facade.has(p))), 'chybí vnitřní deska');
      if (rings.length === 1 && points.length <= 64) {
        mesh.push(...fill(points));
        continue;
      }
    }
    for (const [a, b, c] of triangulateBuildingShape(vectors[0], vectors.slice(1)))
      mesh.push([points[a], points[c], points[b]]);
  }
}

export function roofNormal([a, b, c]: Triangle): RoofPoint {
  // rozepsané po složkách: volá se statisíckrát, map by pokaždé zakládal pole i funkci
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

export interface Wing {
  step?: boolean;
  tip: number;
  segments: number;
  eave: number;
  pitched: boolean;
  pos: Float32Array;
  ext: Float32Array;
  nor: Float32Array;
  index: Uint32Array;
}
export type WingSurface = Map<Triangle, { uv: Pair[]; normal: RoofPoint }>;

// Křídlo musí být celá samostatná komponenta mimo měření. Kontrola 75 %
// předchází tomuto kroku a pořád používá půdorys celého domu.
function retainWing(mesh: Triangle[], missing: Path, bounds: { a: Pair; b: Pair; panel?: Panel }[],
  tip: Pair, original: Wing, retained: Set<Pair>) {
  const part = loops(new Map(missing)).find(([outer]) => outer.includes(tip));
  check(part?.length === 1, 'neúplné křídlo nebo dvůr');
  const [ring] = part;
  const walls = new Set(bounds.filter(w => !w.panel).map(w => w.a));
  const contact: [Pair, Pair][] = [];
  for (const p of ring) {
    if (walls.has(p)) retained.add(p);
    else contact.push([p, missing.get(p)!]);
    missing.delete(p);
  }
  check(retained.size && contact.length === original.segments, 'změněný styk křídla');
  // Na jednoduchém prstenci musí všechny úseky štítu tvořit jediný běh
  // i přes počátek prstence. Každý zlom pak dostane vlastní dvojici hran.
  const ends = new Set(contact.map(([, b]) => b));
  check(contact.filter(([a]) => !ends.has(a)).length === 1, 'nesouvislý štít');
  const wing: WingSurface = new Map();
  if (!original.pitched) {
    // Původní vodorovný uzávěr má jednu afinní mapu UV.
    const z1 = Math.max(...Array.from(original.index, i => original.pos[3 * i + 2])) + 1;
    for (const t of fill(ring.map(([x, z]) => [x, original.eave, z])))
      wing.set(t, { uv: t.map(([x, , z]) => [x, z - z1]), normal: [0, 1, 0] });
  } else {
    // Přeneseme každou viditelnou část původních valeb včetně horní desky.
    // Souřadnice textury i výšku interpolujeme ve stejném trojúhelníku.
    const { index, pos, ext, nor } = original;
    for (let i = 0; i < index.length; i += 3) {
      const ids = index.subarray(i, i + 3);
      const [a, b, c] = Array.from(ids, (j): Pair => [pos[j * 3], pos[j * 3 + 2]]);
      const d = side(a, b, c);
      for (const poly of polygon.intersection([[a, b, c]], part)) {
        check(poly.length === 1, 'průnik s otvorem');
        const uv: Pair[] = [];
        const points = poly[0].slice(0, -1).map(([x, z]): RoofPoint => {
          const u = ((x - a[0]) * (c[1] - a[1]) - (z - a[1]) * (c[0] - a[0])) / d;
          const v = ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) / d;
          const at = (data: Float32Array, step: number, k: number) =>
            (1 - u - v) * data[step * ids[0] + k] + u * data[step * ids[1] + k] + v * data[step * ids[2] + k];
          uv.push([at(ext, 4, 0), at(ext, 4, 1)]);
          return [x, at(pos, 3, 1), z];
        });
        const j = 3 * ids[0];
        const normal: RoofPoint = [nor[j], nor[j + 1], nor[j + 2]];
        for (const t of fill(points)) wing.set(t, { uv: t.map(p => uv[points.indexOf(p)]), normal });
      }
    }
  }
  const key = ([x, , z]: RoofPoint) => Math.fround(x) + ',' + Math.fround(z);
  const low = new Map<string, RoofPoint>();
  for (const t of wing.keys()) for (const p of t) low.set(key(p), p);
  // Zlomy spodního profilu dělí také protější líc. Svislé uzavření
  // doplní běžný compoundSteps právě jednou nad každým intervalem.
  for (const [p, q] of contact) {
    const k = (v: Pair) => Math.fround(v[0]) + ',' + Math.fround(v[1]);
    const n = mesh.findIndex(t => t.some((a, i) => key(a) === k(p) && key(t[(i + 1) % 3]) === k(q)));
    check(n >= 0, 'chybí štít');
    const t = mesh[n], j = t.findIndex(a => key(a) === k(p));
    const a = t[j], b = t[(j + 1) % 3], c = t[(j + 2) % 3];
    for (const high of [a, b]) {
      const end = low.get(key(high));
      check(end && Math.fround(end[1]) < Math.fround(high[1]), 'chybí spodní hrana štítu');
    }
    const line: RoofPoint[] = [];
    for (const v of low.values()) {
      const u = parameter(p, q, [v[0], v[2]]);
      const [x, z] = interpolate(p, q, u);
      if (Math.fround(x) !== Math.fround(v[0]) || Math.fround(z) !== Math.fround(v[2]) || u < 0 || u > 1) continue;
      const y = a[1] + u * (b[1] - a[1]);
      check(Math.fround(v[1]) < Math.fround(y), 'křížení střech');
      if (key(v) !== key(a) && key(v) !== key(b)) line.push([v[0], y, v[2]]);
    }
    line.sort((u, v) => Math.hypot(u[0] - a[0], u[2] - a[2]) - Math.hypot(v[0] - a[0], v[2] - a[2]));
    const points = [a, ...line, b];
    mesh.splice(n, 1, ...points.slice(1).map((v, i): Triangle => [points[i], v, c]));
  }
  mesh.push(...wing.keys());
  return wing;
}

// D168. Na nízké straně doloženého stupně ponecháme původní vodorovný
// kryt. Opačnou hranu tvoří vyšší deska. Stěny ověřuje převodník a otisk
// celé sítě váže stejný řez i na dvůr. Původní líce IPR nikdy nepřepisujeme.
function retainAtStep(mesh: Triangle[], joins: { a: RoofPoint; b: RoofPoint }[],
  measured: number, target: number, original: Wing, tip: Pair, outline: Pair[]) {
  const { eave, segments } = original;
  const low = (p: RoofPoint) => Math.fround(p[1]) < Math.fround(eave);
  const xz = ([x, , z]: RoofPoint) => [x, z].join();
  const sides = new Map<string, Triangle>();
  const bottom = new Set<Triangle>();
  const area = (t: Triangle) => roofNormal(t)[1] / 2;
  let coverage = 0, gpu = 0;
  let seed: Triangle | undefined;
  for (const [i, t] of mesh.entries()) {
    if (t.some(low)) {
      check(t.every(low) && t.every(p => Math.fround(p[1]) === Math.fround(t[0][1])), 'zlom uvnitř pásu');
      bottom.add(t);
      if (t.some(p => xz(p) === tip.join())) seed = t;
    } else if (i < measured) {
      coverage += area(t);
      gpu += area(t.map(p => p.map(Math.fround)) as Triangle);
    }
    for (let j = 0; j < 3; j++) sides.set(xz(t[j]) + '/' + xz(t[(j + 1) % 3]), t);
  }
  check(seed && Math.min(coverage, gpu) >= .75 * target, 'chybí opora nebo měřené krytí');
  const seen = new Set([seed]);
  let steps = 0;
  for (const t of seen) for (let i = 0; i < 3; i++) {
    const a = t[i], b = t[(i + 1) % 3];
    const other = sides.get(xz(b) + '/' + xz(a));
    if (!other) continue; // Uzavření obou prstenců se kontroluje v cutPanels.
    if (bottom.has(other)) {
      check(Math.fround(other[0][1]) === Math.fround(a[1]), 'zakrytý stupeň');
      seen.add(other);
    } else {
      for (const p of other) if (xz(p) === xz(a) || xz(p) === xz(b))
        check(Math.fround(p[1]) > Math.fround(eave), 'zánik stupně');
      steps++;
    }
  }
  check(seen.size === bottom.size && steps === segments, 'nesouvislý pás nebo změněný štít');
  if (original.pitched) {
    // D172. Jen jedna souvislá nízká větev při obvodu. Převzít z ní
    // skutečné rohy domu a oba konce řezu, nikoli dělení staré výplně.
    const first = joins.findIndex(j => low(j.a));
    const run = joins.filter(j => low(j.a));
    check(first >= 0 && run.every((j, k) => low(j.b) && j === joins[first + k]), 'oddělené části');
    const corner = (p: RoofPoint) => outline.find(q => q[0] === p[0] && q[1] === p[2]);
    const pair = ([x, , z]: RoofPoint): Pair => [x, z];
    const path = [pair(run[0].a)];
    const edges = [run[0]];
    for (const j of run.slice(1)) {
      const p = corner(j.a);
      if (p) { path.push(p); edges.push(j); }
    }
    path.push(pair(run.at(-1)!.b));
    check(path.includes(tip) && segments === 1, 'změněná pata štítu');
    const loop: Path = new Map();
    for (const [i, p] of path.entries()) add(loop, p, path[(i + 1) % path.length]);
    mesh.splice(0, mesh.length, ...mesh.filter(t => !bottom.has(t)));
    const part = retainWing(mesh, loop, edges.map((_, i) => ({ a: path[i], b: path[i + 1] })), tip, original, new Set());
    // Valby určují kótu také na obou koncích společné hrany.
    const points = new Map([...part.keys()].flat().map(p => [xz(p), p]));
    const at = (p: Pair) => {
      const q = points.get(p.join());
      check(q, 'chybí roh původní valby');
      return q;
    };
    joins.splice(first, run.length, ...edges.map((j, i) => ({ ...j, a: at(path[i]), b: at(path[i + 1]) })));
    return part;
  }
  const wing: WingSurface = new Map();
  const z1 = Math.max(...Array.from(original.index, i => original.pos[3 * i + 2])) + 1;
  const cap = ([x, , z]: RoofPoint): RoofPoint => [x, eave, z];
  for (const [i, t] of mesh.entries()) if (bottom.has(t)) {
    const part = mesh[i] = t.map(cap) as Triangle;
    wing.set(part, { uv: part.map(([x, , z]) => [x, z - z1]), normal: [0, 1, 0] });
  }
  for (const j of joins) if (low(j.a) || low(j.b)) {
    check(low(j.a) && low(j.b), 'křížení hrany');
    j.a = cap(j.a);
    j.b = cap(j.b);
  }
  return wing;
}

/** D126. Jen pro doloženou spojitou triangulaci s otisky obou vrstev.
 * Prstenec každého líce i doplněk sestavíme z týchž orientovaných úseků.
 * Obvod jde proti hodinám, otvory po nich. Výstup má normálu vzhůru. */
export function cutPanels(footprint: Polygon, triangles: Triangle[], original?: Wing, ridgeEnd = false) {
  const nodes = new Map<string, Pair>();
  const edges = new Map<string, Edge & { left: Panel; right?: Panel }>();
  const rings = footprint.map((closed, i) => {
    const r = closed.slice(0, -1);
    return (signed(r) > 0) === (i === 0) ? r : r.reverse();
  });
  const walls = rings.flatMap(r => r.map((a, i) => {
    const b = r[(i + 1) % r.length];
    return { a, b, cuts: [a, b] };
  }));
  const panels = triangles.map(t => {
    const corners = t.map(([x, , z]) => {
      const key = x + ',' + z;
      if (!nodes.has(key)) nodes.set(key, [x, z]);
      return nodes.get(key)!;
    });
    check(signed(corners) > 0, 'vinutí desky');
    const panel: Panel = { corners, path: new Map(), levels: new Map(corners.map((p, i) => [p, t[i][1]])) };
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % 3];
      const key = [a.join(), b.join()].sort().join('/');
      const e = edges.get(key);
      if (!e) edges.set(key, { a, b, cuts: [a, b], left: panel });
      else {
        check(!e.right && e.a === b, 'překryv zdrojových hran');
        e.right = panel;
      }
    });
    return panel;
  });
  const missing: Path = new Map();
  const rim: { a: Pair; b: Pair; panel: Panel }[] = [];
  for (const e of edges.values()) {
    for (const w of walls) intersect(e, w);
    const { left, right, a, b } = e;
    for (const panel of [left, right]) if (panel) {
      const ya = panel.levels.get(a)!, yb = panel.levels.get(b)!;
      for (const p of e.cuts) if (p !== a && p !== b)
        panel.levels.set(p, ya + (yb - ya) * parameter(a, b, p));
    }
    segments(e, (p, q, m) => {
      if (!inside(rings[0], m) || rings.slice(1).some(r => inside(r, m))) return;
      add(left.path, p, q);
      if (right) add(right.path, q, p);
      else {
        add(missing, q, p);
        rim.push({ a: p, b: q, panel: left });
      }
    });
  }
  const bounds: { a: Pair; b: Pair; panel?: Panel }[] = [];
  for (const w of walls) segments(w, (a, b, m) => {
    const owners = panels.filter(t => inside(t.corners, m));
    check(owners.length <= 1, 'dvojí krytí fasády');
    const panel = owners[0];
    add(panel?.path ?? missing, a, b);
    bounds.push({ a, b, panel });
    if (panel) rim.push({ a, b, panel });
  });
  function level(panel: Panel, p: Pair) {
    if (panel.levels.has(p)) return panel.levels.get(p)!;
    const [a, b, c] = panel.corners;
    const [x, y, z] = panel.corners.map(v => panel.levels.get(v)!);
    return x + ((y - x) * side(a, p, c) + (z - x) * side(a, b, p)) / side(a, b, c);
  }
  const mesh: Triangle[] = [];
  for (const panel of panels) append(mesh, panel.path, p => level(panel, p));
  const target = rings.reduce((s, r) => s + signed(r), 0);
  const surface = () => -mesh.reduce((s, t) => s + signed(t.map(([x, , z]) => [x, z])), 0);
  check(surface() >= .75 * target, 'krytí');
  let seamWidth = 0;
  function nearest(p: Pair) {
    let best = Infinity, y = -Infinity;
    for (const { a, b, panel } of rim) {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)));
      const q = t === 0 ? a : t === 1 ? b : interpolate(a, b, t);
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d > best) continue;
      const h = t === 1 ? level(panel, b) : level(panel, a) + t * (level(panel, b) - level(panel, a));
      y = d === best ? Math.max(y, h) : h;
      best = d;
    }
    seamWidth = Math.max(seamWidth, best);
    check(best <= 5, 'šířka spáry');
    return { y, best };
  }
  const seam = (p: Pair) => nearest(p).y;
  const retained = new Set<Pair>();
  let wing = original && !original.step ? retainWing(mesh, missing, bounds, footprint[0][original.tip], original, retained) : undefined;
  const measured = mesh.length;
  append(mesh, missing, seam, new Set(bounds.filter(w => !w.panel).map(w => w.a)));
  // Vzdálenost od sjednocení úseček je 1-Lipschitz. Celý trojúhelník
  // leží do vzdálenosti nejdelší strany od každého svého vrcholu.
  // Při nejistotě dělíme jen pro důkaz, nikoliv pro kreslení.
  // Bod výplně i jeho protějšek na okraji se mohou při zápisu
  // posunout nejvýše o největší chybu vrcholu (konvexní kombinace).
  let rounding = 0;
  for (const t of mesh) for (const [x, , z] of t)
    rounding = Math.max(rounding, Math.hypot(x - Math.fround(x), z - Math.fround(z)));
  const limit = 5 - 2 * rounding;
  function within(a: Pair, b: Pair, c: Pair, depth: number): boolean {
    const edges = [[a, b, c], [b, c, a], [c, a, b]];
    const length = ([p, q]: Pair[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    const [p, q, r] = edges.sort((x, y) => length(y) - length(x))[0];
    const mid = interpolate(p, q, .5);
    const d = nearest(mid).best;
    if (d + length([p, q]) <= limit) return true;
    return depth > 0 && d <= limit && within(p, mid, r, depth - 1) && within(mid, q, r, depth - 1);
  }
  for (const t of mesh.slice(measured)) {
    const [a, b, c] = t.map(([x, , z]): Pair => [x, z]);
    check(within(a, b, c, 12), 'šířka výplně');
  }
  check(Math.abs(surface() - target) < 1e-8, 'neúplná triangulace');
  const joins = bounds.map(({ a, b, panel }) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    const point = (p: Pair): RoofPoint => [p[0], panel ? level(panel, p) : retained.has(a) ? original!.eave : seam(p), p[1]];
    return { a: point(a), b: point(b), nx: dz / length, nz: -dx / length };
  });
  // U doloženého štítu končí hřeben uvnitř obrysu. Jeho kolmý průmět
  // rozdělí pouze výplň mezi vlastní krytinou a celou hranou průčelí.
  // Plochy souseda ani jeho kóty zde nejsou vstupem.
  if (ridgeEnd) {
    const same = (p: RoofPoint, q: RoofPoint) => p.every((x, i) => x === q[i]);
    let count = 0;
    for (let i = 0; i < joins.length; i++) {
      const { a, b, nx, nz } = joins[i];
      for (let k = measured; k < mesh.length; k++) {
        const t = mesh[k], m = t.findIndex(p => same(p, b));
        if (m < 0 || !same(t[(m + 1) % 3], a)) continue;
        const p = t[(m + 2) % 3];
        if (p[1] <= Math.max(a[1], b[1]) || !mesh.slice(0, measured).some(f => f.some(q => same(p, q)))) continue;
        const dx = b[0] - a[0], dz = b[2] - a[2];
        const u = ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / (dx * dx + dz * dz);
        if (!(u > 0 && u < 1)) continue;
        const q: RoofPoint = [a[0] + dx * u, p[1], a[2] + dz * u];
        mesh.splice(k, 1, [p, b, q], [p, q, a]);
        joins.splice(i, 1, { a, b: q, nx, nz }, { a: q, b, nx, nz });
        count++;
        i++;
        break;
      }
    }
    check(count === 1 && Math.abs(surface() - target) < 1e-8, 'nejasný konec hřebene');
  }
  // Po přidání protisměrného obvodu musí zmizet každá hrana.
  // Obě úrovně schodu zůstávají oddělené, jejich křížení hlídá compoundSteps.
  const sides = new Set<string>();
  const key = ([x, , z]: RoofPoint) => Math.fround(x) + ',' + Math.fround(z);
  function consume(a: RoofPoint, b: RoofPoint) {
    const u = key(a), v = key(b);
    check(u !== v && !sides.has(u + '/' + v), 'zdvojený interval');
    if (!sides.delete(v + '/' + u)) sides.add(u + '/' + v);
  }
  for (const t of mesh) for (let i = 0; i < 3; i++) consume(t[i], t[(i + 1) % 3]);
  for (const { a, b } of joins) consume(a, b);
  check(!sides.size, 'chybí protilehlá hrana');
  if (original?.step) {
    wing = retainAtStep(mesh, joins, measured, target, original, footprint[0][original.tip], footprint[0]);
    for (const t of mesh) {
      check(roofNormal(t.map(p => p.map(Math.fround)) as Triangle)[1] > 0, 'obrácená valba');
      for (let i = 0; i < 3; i++) consume(t[i], t[(i + 1) % 3]);
    }
    for (const { a, b } of joins) consume(a, b);
    check(!sides.size, 'chybí protilehlá hrana valby');
  }
  return { mesh, joins, seamWidth, wing };
}
