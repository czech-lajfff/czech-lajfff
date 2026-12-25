// Jednorázová sonda nad kopií ploch. Nevybírá objekty k vydání.
import { Ray, Vector3 } from 'three';
import { cross } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';

// Rozklad po dvojicích platí jen bez trojího krytí. Součet vždy kontrolujeme
// proti integrálu přes sjednocení; při vyšší násobnosti raději skončit.
export function breakdown(triangles, reference) {
  const { sum, union, overlap, gap, outside, degenerate } = coverage(triangles, reference);
  if (!triangles.length || degenerate) throw new Error('Neúplná krytina.');
  const pairs = [];
  for (const [j, b] of triangles.entries()) for (let i = 0; i < j; i++) {
    const area = coverage([triangles[i], b]).overlap;
    if (area > 1e-10) pairs.push({ i, j, area });
  }
  if (Math.abs(overlap - pairs.reduce((s, p) => s + p.area, 0)) > 1e-8) {
    throw new Error('Dvojice nevysvětlují celou násobnost.');
  }
  return { sum, union, overlap, gap, outside, pairs };
}

const same = (p, q) => p.every((v, i) => v === q[i]);
const edges = ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length], ring[(i + 2) % ring.length]]);

// Podepsaná vzdálenost uzlu od dlouhé hrany; ne vzdálenost obou konců od sebe.
export function offset(a, b, q) {
  const dx = b[0] - a[0], dz = b[2] - a[2], x = q[0] - a[0], z = q[2] - a[2];
  const length = Math.hypot(dx, dz);
  return { t: (x * dx + z * dz) / (length * length), distance: (dx * z - dz * x) / length };
}

// Stěna musí obsahovat celou horní hranu A→B a opačně vedený krátký
// dolní úsek Q→A'. Nedopočítáváme žádný protějšek za Q. P je nad Q,
// nikoli na kolmém průmětu Q do AB. Zachovat obě výšky i pořadí líců.
export function splitStep(high, low, wall) {
  const matches = [];
  const has = (a, b) => edges(wall).some(([p, q]) => same(a, p) && same(b, q));
  for (const [a, b, c] of edges(high)) for (const [q, start] of edges(low)) {
    if (a[0] !== start[0] || a[2] !== start[2] || a[1] !== b[1] || q[1] !== start[1] ||
        a[1] - q[1] < .16 || !has(a, b) || !has(q, start)) continue;
    const { t, distance } = offset(a, b, q);
    if (!(t > 0 && t < 1 && Math.abs(distance) <= .001)) continue;
    const p = [q[0], a[1], q[2]];
    const parts = [[a, p, c], [p, b, c]];
    const sign = Math.sign(cross(high)[1]);
    if (sign * cross(low)[1] <= 0 || parts.some(tri => sign * cross(tri)[1] <= 0)) continue;
    matches.push(parts);
  }
  return matches.length === 1 ? matches[0] : null;
}

// Na rozdíl od samotného pláště krytiny měříme i svislé líce celé sítě.
// Stejný oboustranný paprsek jako v #674, navíc index zásahu.
export function probe({ from, to }, triangles) {
  const [x, z] = from.xz.map((v, i) => (v + to.xz[i]) / 2);
  const y = [...from.y, ...to.y].reduce((a, b) => a + b) / 4;
  const n = new Vector3(to.xz[1] - from.xz[1], 0, from.xz[0] - to.xz[0]).normalize();
  const ray = new Ray(new Vector3(x, y, z).addScaledVector(n, -.002), n);
  const hits = [];
  for (const [index, t] of triangles.entries()) {
    const hit = ray.intersectTriangle(...t.map(p => new Vector3(...p)), false, new Vector3());
    if (hit && hit.distanceTo(ray.origin) <= .004) hits.push({ index, vertical: cross(t)[1] === 0 });
  }
  return { x, y, z, height: Math.max(from.open, to.open), length: Math.hypot(
    to.xz[0] - from.xz[0], to.xz[1] - from.xz[1]), hits };
}
