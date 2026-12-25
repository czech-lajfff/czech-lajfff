// Nezávislá kontrola již indexované sítě. Souřadnice hry v metrech, y nahoru.
// Nehledá obecné T-spoje: zajímají nás celé protisměrné hrany se stejným průmětem.
import { Ray, Vector3 } from 'three';
import { cross } from './geometry.mjs';

export function gaps(triangles) {
  const edges = new Map(), result = [];
  const key = ([x, , z]) => [x, z].join(',');
  for (const t of triangles) {
    if (cross(t)[1] <= 0) continue;
    for (const [i, a] of t.entries()) {
      const b = t[(i + 1) % 3];
      const id = [key(a), key(b)].sort().join('/');
      if (!edges.has(id)) edges.set(id, []);
      edges.get(id).push([a, b]);
    }
  }
  for (const pair of edges.values()) {
    if (pair.length !== 2) continue;
    const [[a, b], [c, d]] = pair;
    if (key(a) !== key(d)) continue;
    const delta = [a[1] - d[1], b[1] - c[1]];
    if (Math.max(...delta.map(Math.abs)) <= .001) continue;
    const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
    // U horní plochy s lícem vzhůru míří levá normála hrany v x/z ven.
    const n = new Vector3(-dz, 0, dx).normalize();
    const cuts = delta[0] * delta[1] < 0 ? [0, delta[0] / (delta[0] - delta[1]), 1] : [0, 1];
    const height = s => delta[0] + s * (delta[1] - delta[0]);
    for (let i = 1; i < cuts.length; i++) {
      const u = cuts[i - 1], v = cuts[i], mid = (u + v) / 2;
      if (Math.abs(height(mid)) <= .001) continue;
      const p = new Vector3(...a).lerp(new Vector3(...b), mid);
      p.y -= height(mid) / 2;
      const normal = n.clone().multiplyScalar(Math.sign(height(mid)));
      const hits = (sign, cull) => {
        const ray = new Ray(p.clone().addScaledVector(normal, sign * .002), normal.clone().multiplyScalar(-sign));
        return triangles.filter(t => {
          const q = ray.intersectTriangle(...t.map(r => new Vector3(...r)), cull, new Vector3());
          return q && q.distanceTo(ray.origin) <= .004;
        }).length;
      };
      result.push({ pair, length: length * (v - u), step: [height(u), height(v)],
        point: p.toArray(), normal: normal.toArray(), front: hits(1, true), back: hits(-1, true),
        both: [hits(1, false), hits(-1, false)] });
    }
  }
  return result;
}
