// Nezávislá sonda nad indexy Float32. Jen pro jednoduchou střechu bez stupňů.
import assert from 'node:assert/strict';
import { Ray, Vector3 } from 'three';
import { asPolygon } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';

export function checkFaces(mesh, eave, far) {
  const { position, normal, index, extra } = mesh;
  const triangles = [];
  let front = 0, back = 0, down = 0;
  for (let i = 0; i < index.length; i += 3) {
    const ids = Array.from(index.subarray(i, i + 3));
    const tri = ids.map(k => new Vector3().fromArray(position, 3 * k));
    const [a, b, c] = tri;
    if (Math.min(a.y, b.y, c.y) < Math.fround(eave)) continue;
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    const n = new Vector3().fromArray(normal, 3 * ids[0]).normalize();
    if (n.y !== 0) {
      assert.ok(cross.dot(n) > 0, 'Normála svahu proti indexům');
      if (cross.y <= 0) down++;
      triangles.push(tri.map(p => p.toArray()));
      continue;
    }
    assert.ok(cross.lengthSq() > 0, 'Nulová výplň');
    if (far) assert.ok(ids.every(k => extra[4 * k + 2] === 1), 'Štít bez příznaku slepé výplně');
    const center = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    const hit = side => !!new Ray(center.clone().addScaledVector(n, side * .01), n.clone().multiplyScalar(-side))
      .intersectTriangle(a, b, c, true, new Vector3());
    const outside = hit(1);
    assert.notEqual(outside, hit(-1));
    assert.equal(outside, cross.dot(n) > 0);
    if (outside) front++;
    else back++;
  }
  return { front, back, down, triangles };
}

// Plocha průmětu neodhalí svislou spáru po sloučení rovin (#659).
// Páruj přesně v x/z, včetně opačného směru. Nepárový smí zůstat jen obvod.
export function checkHip(triangles, ring) {
  const edges = new Map();
  const key = ([x, , z]) => [x, z].join();
  for (const tri of triangles) for (const [i, a] of tri.entries()) {
    const b = tri[(i + 1) % 3], k = [key(a), key(b)].sort().join('/');
    if (!edges.has(k)) edges.set(k, []);
    edges.get(k).push([a, b]);
  }
  let pairs = 0, max = 0, perimeter = 0;
  for (const group of edges.values()) {
    const [[a, b]] = group;
    if (group.length === 1) {
      perimeter += Math.hypot(a[0] - b[0], a[2] - b[2]);
      continue;
    }
    assert.equal(group.length, 2);
    const [d, c] = group[1];
    assert.deepEqual([key(a), key(b)], [key(c), key(d)]);
    pairs++;
    max = Math.max(max, Math.abs(a[1] - c[1]), Math.abs(b[1] - d[1]));
  }
  const length = ring.reduce((s, [x, z], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    return s + Math.hypot(u - x, v - z);
  }, 0);
  assert.ok(Math.abs(perimeter - length) < .001, 'Neúplné párování');
  assert.ok(max <= .001, 'Svislá spára ' + max);
  const { gap, outside, overlap } = coverage(triangles, asPolygon(ring));
  assert.ok(Math.max(gap, outside, overlap) < .01);
  return { pairs, max, perimeter, gap, outside, overlap };
}
