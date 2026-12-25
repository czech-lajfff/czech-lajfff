import { triangulateBuildingShape } from './buildingTriangulation';
import { Vector2 } from 'three';
import polygon, { type Pair } from 'polygon-clipping';
import type { RoofPoint, IprFace } from '../data/ipr3d';
import type { IprRoof } from './iprRoof';
import { roofNormal } from './iprPanelCut';
import { IPR_LOW_EAVE } from './facade';

type Triangle = IprFace['points'];
const flat = ([x, , z]: RoofPoint): Pair => [x, z];
const key = (p: number[]) => p.map(Math.fround).join();
const line = (a: Pair, b: Pair, p: Pair) =>
  (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const mix = (a: RoofPoint, b: RoofPoint, t: number) => a.map((v, i) => v + t * (b[i] - v)) as RoofPoint;
const dot = (a: RoofPoint, b: RoofPoint) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Řez svislé stěny v její vlastní rovině. Povolujeme jen jednoduchý
// obrys bez dotyku vrcholu s prodloužením této hrany.
function vertical(t: Triangle, ring: Pair[], inside: (p: RoofPoint) => boolean): Triangle[] {
  const a = flat(t[0]), b = t.map(flat).find(p => String(p) !== String(a))!;
  const m = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1;
  const axis = m * 2;
  const coords = t.map(p => p[axis]);
  const low = Math.min(...coords), high = Math.max(...coords), cuts = [low, high];
  for (let i = 1; i < ring.length; i++) {
    const p = ring[i - 1], q = ring[i], l = line(a, b, p), r = line(a, b, q);
    if (!l || !r) throw Error('Neurčitý řez svislé stěny.');
    if (l * r >= 0) continue;
    const x = p[m] + (q[m] - p[m]) * l / (l - r);
    if (x > low && x < high) cuts.push(x);
  }
  cuts.sort((x, y) => x - y);
  const out: Triangle[] = [];
  for (let i = 1; i < cuts.length; i++) {
    const lo = cuts[i - 1], hi = cuts[i];
    if (!inside(mix(t[0], t[coords.indexOf(b[m])], ((lo + hi) / 2 - a[m]) / (b[m] - a[m])))) continue;
    let r: RoofPoint[] = t;
    for (const [x, sign] of [[lo, 1], [hi, -1]]) {
      r = r.flatMap((p, j) => {
        const q = r[(j + 1) % r.length], u = p[axis] - x, v = q[axis] - x;
        return [...(u * sign >= 0 ? [p] : []), ...(u * v < 0 ? [mix(p, q, u / (u - v))] : [])];
      });
    }
    for (let j = 2; j < r.length; j++) out.push([r[0], r[j - 1], r[j]]);
  }
  return out;
}

// D164. Jedna orientovaná slupka, bez hledání jediné horní kóty
// v průmětu. Zachovat i spodní stranu převisu a protější stěny.
export function cutShell(ring: Pair[], faces: IprFace[], details: Triangle[], base: number,
  inside: (p: RoofPoint) => boolean): IprRoof {
  const mesh: Triangle[] = [];
  const boundary = new Map<string, [RoofPoint, RoofPoint]>();
  for (const { points: t } of faces) {
    const normal = roofNormal(t);
    const pieces = !normal[1] ? vertical(t, ring, inside) :
      polygon.intersection([t.map(flat)], [ring]).flatMap(rs => {
        if (rs.length !== 1) throw Error('Otvor v řezu pláště.');
        const path = rs[0].slice(0, -1);
        const vertices = path.map(([x, z]): RoofPoint => {
          const p = t.find(a => a[0] === x && a[2] === z);
          if (p) return p;
          if (Math.abs(normal[1]) < .02 && Math.hypot(normal[0], normal[2]) > 2 * Math.abs(normal[1])) throw Error('Řez strmého návratu.');
          return [x, t[0][1] - ((x - t[0][0]) * normal[0] + (z - t[0][2]) * normal[2]) / normal[1], z];
        });
        return triangulateBuildingShape(path.map(p => new Vector2(...p)), []).map(ix => {
          const tri = ix.map(i => vertices[i]) as Triangle;
          if (dot(normal, roofNormal(tri)) < 0) tri.reverse();
          return tri;
        });
      });
    for (const tri of pieces) {
      const after = roofNormal(tri.map(p => p.map(Math.fround)) as Triangle);
      if (dot(normal, after) <= 0 || Math.hypot(...after) < 1e-6) throw Error('Zánik líce pláště.');
      for (let i = 0; i < 3; i++) {
        const a = tri[i], b = tri[(i + 1) % 3], k = key(a) + '/' + key(b);
        if (boundary.has(k)) throw Error('Dvojí hrana pláště.');
        if (!boundary.delete(key(b) + '/' + key(a))) boundary.set(k, [a, b]);
      }
      mesh.push([tri[2], tri[1], tri[0]]);
    }
  }
  const joins: IprRoof['joins'] = [];
  for (const [a, b] of boundary.values()) {
    if (key(flat(a)) === key(flat(b))) continue;
    const x = b[0] - a[0], z = b[2] - a[2], l = Math.hypot(x, z);
    joins.push({ a, b, nx: z / l, nz: -x / l, exactFill: true });
  }
  // Po vzájemném vyrušení vnitřních hran musí zbýt právě jeden
  // souvislý oběh po celé délce všech stran původního půdorysu.
  const remaining = new Set(joins);
  for (let i = 1; i < ring.length; i++) {
    const p = ring[i - 1], q = ring[i];
    let end = key(p);
    while (end !== key(q)) {
      const next = [...remaining].find(j => key(flat(j.b)) === end);
      if (!next) throw Error('Neúplný obvod pláště.');
      const [x, , z] = next.a;
      if (Math.abs(line(p, q, [x, z])) > Math.hypot(q[0] - p[0], q[1] - p[1]) *
        Math.hypot(500, 500) * Number.EPSILON * 8) throw Error('Hrana mimo obvod.');
      remaining.delete(next);
      end = key([x, z]);
    }
  }
  const eave = Math.min(...joins.flatMap(j => [j.a[1], j.b[1]]));
  if (remaining.size || !(eave >= base + IPR_LOW_EAVE)) throw Error('Neplatné osazení pláště.');
  return { near: mesh, far: mesh, joins, farJoins: joins, eave, seamWidth: 0, details, risers: [], farRisers: [] };
}
