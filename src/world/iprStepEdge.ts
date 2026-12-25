import { IPR3_QUANTIZATION, type RoofPoint } from '../data/ipr3dCodec.mjs';
import type { IprRoof } from './iprRoof';

type Triangle = IprRoof['near'][number];
type Step = IprRoof['risers'][number];
const eps = 1e-6;
const equal = (x: number, y: number) => Math.abs(x - y) < eps && Math.fround(x) === Math.fround(y);
const same = (p: RoofPoint, q: RoofPoint) => p.every((v, i) => equal(v, q[i]));
const up = ([a, b, c]: Triangle) =>
  (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
const valid = (t: Triangle) => up(t) >= eps && up(t.map(p => p.map(Math.fround)) as Triangle) > 0;

// Přes každou jinou desku musí vést oddělující přímka. Samotná
// shoda konců hrany by nevyloučila třetí plochu uvnitř výplně.
function separates(t: Triangle, other: Triangle) {
  return t.some((a, i) => {
    const b = t[(i + 1) % 3];
    const limit = eps * Math.hypot(b[0] - a[0], b[2] - a[2]);
    return other.every(q => up([a, b, q]) <= limit);
  });
}

function overlaps(a: RoofPoint, b: RoofPoint) {
  const x = b[0] - a[0], z = b[2] - a[2], len = Math.hypot(x, z);
  const inline = ([u, , v]: RoofPoint) => Math.abs((u - a[0]) * z - (v - a[2]) * x) < len * eps;
  const along = ([u, , v]: RoofPoint) => ((u - a[0]) * x + (v - a[2]) * z) / len;
  return (p: RoofPoint, q: RoofPoint) => inline(p) && inline(q) &&
    Math.min(len, Math.max(along(p), along(q))) - Math.max(0, Math.min(along(p), along(q))) > eps;
}

/** Dvoudílný klín ABC + ACD. AB leží na nižší desce, BC na vyšší.
 * C přesahuje konec okapu AD, takže nejkratší spoj B s okapem vede
 * přes úhlopříčku AC. Rozdělit výplň na obě patra až po kolmici BP;
 * výšku P určuje výhradně původní průběh okapu. */
export function joinStepEdge(roof: IprRoof, strip: Triangle[], side: Step): void {
  const { a, b, lowB } = side;
  if (!equal(a[1], side.lowA) || !(lowB + eps < a[1] && a[1] + eps < b[1])) return;
  const adjacent = (p: RoofPoint, skip?: Triangle) => {
    const found = strip.filter(t => t !== skip && t.includes(a) && t.includes(p));
    if (found.length === 1) return found[0];
  };
  const abc = adjacent(b);
  if (!abc) return;
  const c = abc.find(p => p !== a && p !== b)!;
  const acd = adjacent(c, abc);
  if (!acd) return;
  const d = acd.find(p => p !== a && p !== c)!;
  if (!equal(b[1], c[1]) || !equal(c[1], d[1]) || !valid(abc) || !valid(acd)) return;

  const dx = d[0] - a[0], dz = d[2] - a[2];
  const project = ([x, , z]: RoofPoint) => ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz);
  const t = project(b);
  if (!(0 < t && t < 1 && project(c) > 1)) return;
  const p: RoofPoint = [a[0] + t * dx, a[1] + t * (d[1] - a[1]), a[2] + t * dz];
  const len = Math.hypot(b[0] - p[0], b[2] - p[2]);
  if (len > .5 / IPR3_QUANTIZATION) return;

  const forward = abc[(abc.indexOf(a) + 1) % 3] === b;
  if ((acd[(acd.indexOf(a) + 1) % 3] === c) !== forward) return;
  const face = (u: RoofPoint, v: RoofPoint, w: RoofPoint): Triangle => forward ? [u, v, w] : [u, w, v];
  const low: RoofPoint = [b[0], lowB, b[2]];
  const pieces = [face(a, low, p), face(p, b, d), face(d, b, c)];
  if (!pieces.every(valid)) return;

  const layers = [
    { mesh: roof.near, joins: roof.joins, steps: roof.risers },
    { mesh: roof.far, joins: roof.farJoins, steps: roof.farRisers },
  ];
  const onEave = overlaps(a, d);
  const eaves = layers.map(({ joins }) => joins.filter(j => onEave(j.a, j.b)));
  const edges = [overlaps(a, b), overlaps(b, c), overlaps(c, d), onEave, overlaps(b, p), overlaps(b, d)];
  for (const [i, { mesh, steps }] of layers.entries()) {
    if (!mesh.includes(abc) || !mesh.includes(acd) || !steps.includes(side)) return;
    const [j] = eaves[i];
    if (eaves[i].length !== 1 || !(same(j.a, a) && same(j.b, d) || same(j.a, d) && same(j.b, a))) return;

    // Na každé vnitřní hraně právě jeden protisměrný soused se
    // stejnými kótami. AB a BC musejí dokládat měřené desky.
    const backed = (u: RoofPoint, v: RoofPoint, plate: boolean) => {
      const match = overlaps(u, v);
      let count = 0;
      for (const tri of mesh) if (tri !== abc && tri !== acd) for (let k = 0; k < 3; k++) {
        const s = tri[k], r = tri[(k + 1) % 3];
        if (!match(s, r)) continue;
        if (!same(s, forward ? v : u) || !same(r, forward ? u : v) ||
            !valid(tri) || (plate && strip.includes(tri))) return false;
        count++;
      }
      return count === 1;
    };
    if (!backed(a, low, true) || !backed(b, c, true) || !backed(c, d, false)) return;
    for (const tri of mesh) if (tri !== abc && tri !== acd) {
      if (tri.some((q, k) => onEave(q, tri[(k + 1) % 3]))) return;
      if ([abc, acd].some(t => !separates(t, tri) && !separates(tri, t))) return;
    }
    if (edges.some(match => steps.some(s => s !== side && match(s.a, s.b)) ||
        roof.details.some(tri => tri.some((q, k) => match(q, tri[(k + 1) % 3]))))) return;
  }

  // Orientaci líce udává horní trojúhelník PBD. Oba LOD sdílejí
  // tytéž body řezu i po zápisu do Float32.
  const length = forward ? len : -len;
  const end = { a: p, b, lowA: p[1], lowB, nx: (p[2] - b[2]) / length, nz: (b[0] - p[0]) / length };
  layers.forEach(({ mesh, joins, steps }, i) => {
    const [j] = eaves[i];
    mesh.splice(mesh.indexOf(abc), 1, pieces[0], pieces[1]);
    mesh[mesh.indexOf(acd)] = pieces[2];
    joins.splice(joins.indexOf(j), 1, { ...j, b: p }, { ...j, a: p });
    steps[steps.indexOf(side)] = end;
  });
}
