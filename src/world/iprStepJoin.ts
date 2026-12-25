import { IPR3_QUANTIZATION, type RoofPoint } from '../data/ipr3dCodec.mjs';
import type { IprRoof } from './iprRoof';

type Triangle = IprRoof['near'][number];
type Step = IprRoof['risers'][number];
const eps = 1e-6;
const minRise = .16; // stejně jako u risersFor, v polovině hrany
const equal = (x: number, y: number) => Math.abs(x - y) < eps && Math.fround(x) === Math.fround(y);
const same = (p: RoofPoint, q: RoofPoint) => equal(p[0], q[0]) && equal(p[2], q[2]);
const at = ([x, , z]: RoofPoint, y: number): RoofPoint => [x, y, z];
const forward = (face: Triangle, p: RoofPoint, q: RoofPoint) => face[(face.indexOf(p) + 1) % 3] === q;

// Líc určuje orientovaná horní hrana skutečné krytiny (všechny desky míří vzhůru).
function wall(face: Triangle, a: RoofPoint, b: RoofPoint, lowA: number, lowB: number): Step {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const len = Math.hypot(dx, dz) * (forward(face, a, b) ? 1 : -1);
  return { a, b, lowA, lowB, nx: -dz / len, nz: dx / len };
}

/** Vějíř výplně ABC, ACD, ADE mezi vodorovnou hranou AB a nižší
 * deskou CD. Po kvantování mohou být od sebe jen zlomek kroku.
 * V A končí další, vyšší stupeň. Spojit jeho horní kótu rovnou s CD
 * by prořízlo pás napříč oběma výškovými úrovněmi.
 *
 * Je-li i okap E v úrovni AB, lze po celé šířce pásu pokračovat
 * v této kótě. Bok vyššího stupně pak končí v E, nikoli v B.
 * Mění se pouze napojení výplně, nikdy bod zaměřené desky. */
export function joinStepFan(roof: IprRoof, strip: Triangle[], side: Step): void {
  const { a: b, b: a, lowB: y } = side;
  if (!equal(b[1], y) || !equal(side.lowA, y) || (a[1] - y) / 2 < minRise) return;
  const next = (p: RoofPoint, prev?: Triangle) => {
    const faces = strip.filter(t => t !== prev && t.includes(a) && t.includes(p));
    if (faces.length === 1) return faces[0];
  };
  const third = (t: Triangle, p: RoofPoint) => t.find(q => q !== a && q !== p)!;
  const abc = next(b);
  if (!abc) return;
  const c = third(abc, b);
  if ((y - c[1]) / 2 < minRise) return;
  const acd = next(c, abc);
  if (!acd) return;
  const d = third(acd, c);
  if (!equal(c[1], d[1])) return;
  const ade = next(d, acd);
  if (!ade) return;
  const e = third(ade, d);
  if (!equal(e[1], y)) return;
  const aef = next(e, ade);
  if (!aef) return;
  const f = third(aef, e);
  if ((f[1] - a[1]) / 2 < minRise) return;

  const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
  const along = ([x, , z]: RoofPoint) => ((x - a[0]) * dx + (z - a[2]) * dz) / len;
  const gap = ([x, , z]: RoofPoint) => Math.abs((x - a[0]) * dz - (z - a[2]) * dx) / len;
  if (!(0 < along(e) && along(e) < along(d) && along(d) < along(c) && along(c) < len) ||
      [c, d, e].some(p => gap(p) > .5 / IPR3_QUANTIZATION)) return;

  // Na každé hraně musí být v obou LOD právě jedna protisměrná
  // hrana včetně obou kót. Žádné překrytí části hrany ani detail.
  const meshes = [roof.near, roof.far];
  const layers = [roof.risers, roof.farRisers];
  // Původní odhad na CD může extrapolovat sousední svah až za AB.
  // Nahradit lze jen celý bok se shodnou dolní hranou.
  const old = layers.map(steps => steps.find(s => equal(s.lowA, c[1]) && equal(s.lowB, d[1]) &&
    ((same(s.a, c) && same(s.b, d)) || (same(s.a, d) && same(s.b, c)))));
  const backed = (face: Triangle, p: RoofPoint, q: RoofPoint, hp: number, hq: number, other: Triangle | 'plate' | 'strip') => {
    const dx = q[0] - p[0], dz = q[2] - p[2], len = Math.hypot(dx, dz);
    const dist = ([x, , z]: RoofPoint) => ((x - p[0]) * dz - (z - p[2]) * dx) / len;
    const pos = ([x, , z]: RoofPoint) => ((x - p[0]) * dx + (z - p[2]) * dz) / len;
    const overlaps = (u: RoofPoint, v: RoofPoint) => Math.abs(dist(u)) < eps && Math.abs(dist(v)) < eps &&
      Math.min(len, Math.max(pos(u), pos(v))) - Math.max(0, Math.min(pos(u), pos(v))) > eps;
    if (roof.details.some(t => t.some((u, i) => overlaps(u, t[(i + 1) % 3])))) return false;
    if (layers.some((steps, i) => steps.some(s => s !== side && s !== old[i] && overlaps(s.a, s.b)))) return false;
    return meshes.every(mesh => {
      let count = 0;
      for (const t of mesh) if (t !== face) for (let i = 0; i < 3; i++) {
        const u = t[i], v = t[(i + 1) % 3];
        if (!overlaps(u, v)) continue;
        const [s, r] = forward(face, p, q) ? [v, u] : [u, v];
        if (!same(s, p) || !same(r, q) || !equal(s[1], hp) || !equal(r[1], hq)) return false;
        if (typeof other === 'string' ? strip.includes(t) !== (other === 'strip') : t !== other) return false;
        count++;
      }
      return count === 1;
    });
  };
  for (const t of [abc, acd, ade, aef]) {
    if (!meshes.every(mesh => mesh.includes(t))) return;
    const [u, v, w] = t.map(p => p.map(Math.fround));
    if ((v[2] - u[2]) * (w[0] - u[0]) <= (v[0] - u[0]) * (w[2] - u[2])) return;
  }
  if (!layers.every(steps => steps.includes(side))) return;
  if (!meshes.every(mesh => mesh.some(t => !strip.includes(t) && t.some(p => same(p, f) && equal(p[1], f[1]))))) return;
  for (const joins of [roof.joins, roof.farJoins]) {
    for (const p of [b, e]) {
      const ends = joins.flatMap(j => [j.a, j.b]).filter(q => same(p, q));
      if (ends.length !== 2 || !ends.every(q => equal(q[1], y))) return;
    }
  }
  if (!backed(abc, a, b, y, y, 'plate') || !backed(acd, c, d, c[1], d[1], 'plate') ||
      !backed(aef, a, f, a[1], a[1], 'plate') || !backed(abc, b, c, y, c[1], 'strip') ||
      !backed(ade, d, e, d[1], y, 'strip') || !backed(ade, a, e, a[1], y, aef) ||
      !backed(abc, a, c, a[1], c[1], acd) || !backed(acd, a, d, a[1], d[1], ade)) return;

  const low = at(a, y), topC = at(c, y), topD = at(d, y);
  for (const t of [abc, acd, ade]) for (let i = 0; i < 3; i++) {
    if (t[i] === a) t[i] = low;
    else if (t[i] === c) t[i] = topC;
    else if (t[i] === d) t[i] = topD;
  }
  const ends = [wall(aef, a, e, y, y), wall(aef, a, f, a[1], a[1]),
    wall(abc, b, topC, y, c[1]), wall(ade, topD, e, d[1], y)];
  layers.forEach((steps, i) => {
    const cd = wall(acd, topC, topD, c[1], d[1]);
    const previous = old[i];
    if (previous) steps[steps.indexOf(previous)] = cd;
    else steps.push(cd);
    steps.splice(steps.indexOf(side), 1, ...ends);
  });
}
