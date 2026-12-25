import { retessellate, uniqueDetails } from './retessellate.mjs';
import assert from 'node:assert/strict';
import { cross } from './geometry.mjs';
import { repairSkin } from './repair-skin.mjs';

const same = (a, b) => a[0] === b[0] && a[2] === b[2];
const reverse = (e, f) => same(e.a, f.b) && same(e.b, f.a);
const edges = faces => faces.flatMap(({ kind, points }, i) => kind === 1
  ? points.map((a, j) => ({ a, b: points[(j + 1) % 3], i })) : []);

// S-JTSK v mm. Po zaokrouhlení bodu i nosné přímky připadá na
// každou osu nanejvýš dvakrát půl milimetru. Rozhodujeme jen o tom,
// zda lze doplnit zlom na stupni, ne o toleranci překryvu ploch.
function inside(p, { a, b }) {
  if (same(p, a) || same(p, b)) return;
  const x = b[0] - a[0], z = b[2] - a[2];
  const t = ((p[0] - a[0]) * x + (p[2] - a[2]) * z) / (x * x + z * z);
  if (!(t > 0 && t < 1) ||
      Math.hypot(a[0] + x * t - p[0], a[2] + z * t - p[2]) > Math.SQRT2 / 1000) return;
  // Stejný půdorys na obou stranách, ale kóta vždy z vlastní hrany.
  return { t, v: [p[0], a[1] + (b[1] - a[1]) * t, p[2]] };
}

function breaks(edge, rim) {
  const { a, b } = edge;
  const points = [];
  for (const f of rim) {
    if (edge.i === f.i || (b[0] - a[0]) * (f.b[0] - f.a[0]) +
        (b[2] - a[2]) * (f.b[2] - f.a[2]) >= 0) continue;
    // Nestačí blízkost jednoho bodu. Opačný úsek musí být celý
    // uvnitř, končit v kotvě nebo pokračovat přes druhý konec.
    for (const [p, q, end] of [[f.a, f.b, a], [f.b, f.a, b]]) {
      const m = inside(p, edge);
      if (!m || points.some(o => same(o.v, p))) continue;
      if (same(q, end) || inside(end, f) || inside(q, edge)) points.push(m);
    }
  }
  return points.sort((l, r) => l.t - r.t).map(o => o.v);
}

// Na rozdíl od jednoduchého stupně D93 mohou být vložené vrcholy
// na obou protějších stranách a kóty se v nich mohou skokem měnit.
export function pairEdges(input, improve = false, refine, checkPanel) {
  let faces = repairSkin(input);
  const errors = new Map();
  if (improve) retessellate(faces, errors);
  const original = edges(faces);
  const rim = original.filter(e => !original.some(f => reverse(e, f)));
  const inserted = [];
  for (const e of rim) {
    const { a, b } = e;
    const points = breaks(e, rim);
    if (!points.length) continue;
    // Při dělení více stran téže desky se mění protější vrchol.
    // Trojúhelník vždy hledáme znovu podle původní orientované hrany.
    const j = faces.findIndex(f => f.kind === 1 && f.points.some((v, k) =>
      v === a && f.points[(k + 1) % 3] === b));
    assert(j >= 0);
    const c = faces[j].points.find(p => p !== a && p !== b);
    const path = [a, ...points, b];
    const split = path.slice(1).map((v, k) => ({ kind: 1, points: [path[k], v, c] }));
    assert(improve || split.every(f => cross(f.points)[1] <= -.02), 'Příliš úzká část stupně.');
    const error = errors.get(faces[j].points);
    if (error) for (const f of split) errors.set(f.points, error);
    faces[j] = split[0];
    faces.push(...split.slice(1));
    for (const p of points) inserted.push({ a, b, p });
  }
  if (refine) faces = refine(faces);
  const result = edges(faces);
  for (const { a, b, p } of inserted) {
    // Po oboustranném dělení musí alespoň jeden úsek podél původní
    // hrany mít jediný přesný protějšek. Druhý může pokračovat k okapu.
    const adjacent = result.filter(e => (e.a === p || e.b === p) &&
      [e.a, e.b].every(v => v === a || v === b || inside(v, { a, b })));
    let paired = false;
    for (const e of adjacent) {
      const matches = result.filter(f => reverse(e, f));
      assert(matches.length <= 1, 'Nejednoznačný protějšek stupně.');
      if (!matches.length) continue;
      const [f] = matches;
      assert((e.a[1] - f.b[1]) * (e.b[1] - f.a[1]) >= 0, 'Křížení kót stupně.');
      paired = true;
    }
    assert(paired, 'Chybí protější část stupně.');
  }
  if (improve) {
    retessellate(faces, errors);
    assert(faces.every(f => f.kind !== 1 || (checkPanel ? checkPanel(f.points) : cross(f.points)[1] <= -.02)), 'Příliš úzký líc.');
    return uniqueDetails(faces);
  }
  return faces;
}
