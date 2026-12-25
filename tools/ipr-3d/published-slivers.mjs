// Pouze offline: pracujeme s indexy jednoho domu, v metrech hry.
import assert from 'node:assert/strict';
import { Ray, Vector3 } from 'three';
import { ringArea } from './geometry.mjs';

const diff = (a, b) => a.clone().sub(b);
const cross = ([a, b, c]) => diff(b, a).cross(diff(c, a));
const rounded = p => new Vector3(...p.toArray().map(Math.fround));
const vertex = (array, i) => new Vector3().fromArray(array, 3 * i);

export function measure(points) {
  const n = cross(points);
  return { area: n.length() / 2, projected: n.y / 2, normal: n.lengthSq() ? n.normalize() : null };
}

// Konec polí addIprRoof: čtveřice boků, trojice krytiny a případné detaily.
// Nepřepočítávat, kterou polovinu boku iprWall vynechal: čteme skutečný index.
// Kontrola všech pozic brání tichému posunu při změně pořadí v builderu.
export function roofFaces(g, roof, lod) {
  const { eave } = roof;
  const joins = (lod ? roof.farJoins : roof.joins).filter(({ a, b }) => Math.max(a[1], b[1]) - eave >= 0.001);
  const walls = [...joins, ...(lod ? roof.farRisers : roof.risers)];
  const cover = lod ? roof.far : roof.near;
  const source = [
    ...walls.flatMap(({ a, b, lowA = eave, lowB = eave }) => [
      [a[0], lowA, a[2]], [b[0], lowB, b[2]], b, a,
    ]),
    ...cover.flat(), ...(lod ? [] : roof.details.flat()),
  ].map(p => new Vector3(...p));
  const start = g.position.length / 3 - source.length;
  assert.ok(start >= 0);
  source.forEach((p, i) => assert.ok(rounded(p).equals(vertex(g.position, start + i))));
  const first = start + 4 * walls.length;
  const before = [], after = [];
  for (let k = 0; k < g.index.length; k += 3) {
    const indices = Array.from(g.index.subarray(k, k + 3));
    if (indices.every(i => i < start)) continue;
    const skin = indices.every(i => i >= first && i < first + cover.length * 3);
    const face = k / 3;
    before.push({ face, indices, skin, points: indices.map(i => source[i - start]) });
    after.push({ face, indices, skin, points: indices.map(i => vertex(g.position, i)) });
  }
  assert.equal(before.filter(t => t.skin).length, cover.length);
  return { before, after };
}

export function samples(points) {
  const center = points.reduce((v, p) => v.add(p), new Vector3()).divideScalar(3);
  return [center, ...points.map(p => center.clone().lerp(p, 0.5))];
}

// Pořadí +/− s ořezem rubu, +/− oboustranně. Nezapočítat vzdálenou zeď.
export function rays(faces, center, axis, radius) {
  return [true, false].flatMap(cull => [1, -1].map(sign => {
    const ray = new Ray(center.clone().addScaledVector(axis, sign * radius), axis.clone().multiplyScalar(-sign));
    return faces.flatMap(({ face, points }) => {
      const hit = ray.intersectTriangle(...points, cull, new Vector3());
      return hit && hit.distanceTo(center) < radius ? [face] : [];
    });
  }));
}

// Orientované úseky na hraně v metrech. Nulový trojúhelník nic nedrží.
// Kontrolovat vzdálenost od přímky, nikoli jen dva shodné konce.
export function edgeSpans(faces, a, b) {
  const axis = diff(b, a), length = axis.length();
  if (!length) return [];
  axis.normalize();
  const inline = p => diff(p, a).cross(axis).length() < 1e-10;
  return faces.flatMap(({ face, indices, points }) => {
    if (!cross(points).lengthSq()) return [];
    return points.flatMap((p, i) => {
      const j = (i + 1) % 3, q = points[j];
      if (!inline(p) || !inline(q)) return [];
      const s = diff(p, a).dot(axis), t = diff(q, a).dot(axis);
      const from = Math.max(0, Math.min(s, t)), to = Math.min(length, Math.max(s, t));
      return to - from > 1e-10 ? [{ face, edge: [indices[i], indices[j]], from, to, sign: Math.sign(t - s) }] : [];
    });
  });
}

// Rozdělit konvexní zbytek přímkou. Průsečík patří do obou částí.
// Tím se vyhneme opětovnému spojování téměř totožných průsečíků.
function split(ring, a, b) {
  const inside = [], outside = [];
  const side = ([x, y]) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  for (const [i, p] of ring.entries()) {
    const q = ring[(i + 1) % ring.length], s = side(p), t = side(q);
    if (s >= 0) inside.push(p);
    if (s <= 0) outside.push(p);
    if (s * t < 0) {
      const hit = p.map((v, j) => v + s / (s - t) * (q[j] - v));
      inside.push(hit);
      outside.push(hit);
    }
  }
  return { inside, outside };
}

// Kolik z původního klínu je stále pokryto? Z každého dosud volného
// kusu postupně odřízneme vnějšky tří polorovin. Zbytek je průnik.
export function coverage(points, faces, axes = ['x', 'z']) {
  const project = tri => tri.map(p => axes.map(k => p[k] - points[0][k]));
  const window = project(points), area = r => Math.abs(ringArea(r));
  const parts = [];
  let free = [window];
  for (const { face, points: tri } of faces) {
    const shape = project(tri);
    if (!area(shape)) continue;
    if (ringArea(shape) < 0) shape.reverse();
    const cut = (ring, rest) => {
      for (const [i, a] of shape.entries()) {
        const { inside, outside } = split(ring, a, shape[(i + 1) % 3]);
        if (rest && area(outside)) rest.push(outside);
        ring = inside;
      }
      return area(ring);
    };
    const shared = cut(window);
    if (!shared) continue;
    parts.push({ face, area: shared });
    const rest = [];
    for (const ring of free) cut(ring, rest);
    free = rest;
  }
  const missing = free.reduce((s, r) => s + area(r), 0);
  return { area: area(window), parts, missing, overlap: parts.reduce((s, p) => s + p.area, 0) + missing - area(window) };
}

// Výhradně zkouška odchylky normály na svislém klínu bez svislé hrany.
// Žádné převracení indexů ani obecná oprava malých ploch.
export function normalTrial(g, original, after) {
  const t = after.find(t => t.face === original.face);
  const old = measure(original.points), current = measure(t.points);
  assert.ok(original.skin && old.projected > 0 && current.projected === 0 && current.area > 0);
  assert.deepEqual(t.indices, original.indices);
  assert.deepEqual(Array.from(g.index.slice(3 * t.face, 3 * t.face + 3)), t.indices);
  const n = current.normal;
  assert.ok(n.dot(old.normal) > 0, 'Obrat líce');
  const rest = after.filter(f => f !== t);
  for (const [j, p] of t.points.entries()) {
    const i = t.indices[j], q = t.points[(j + 1) % 3];
    assert.ok(rounded(original.points[j]).equals(p) && vertex(g.position, i).equals(p));
    assert.ok(p.x !== q.x || p.z !== q.z, 'Svislá hrana');
    assert.equal(g.index.filter(k => k === i).length, 1, 'Sdílený vrchol');
    assert.ok(vertex(g.normal, i).distanceTo(old.normal) < 1e-6, 'Cizí normála');
    const spans = edgeSpans(rest, p, q);
    assert.ok(spans.length === 1 && spans[0].sign === -1 && spans[0].from === 0 &&
      Math.abs(spans[0].to - p.distanceTo(q)) < 1e-10, 'Chybí jednoznačný protějšek');
  }
  const inPlane = rest.filter(f => f.points.every(p => Math.abs(diff(p, t.points[0]).dot(n)) < 1e-10));
  const axes = Math.abs(n.x) > Math.abs(n.z) ? ['y', 'z'] : ['x', 'y'];
  assert.equal(coverage(t.points, inPlane, axes).parts.length, 0, 'Překryv');
  for (const p of samples(t.points)) {
    assert.deepEqual(rays(after, p, n, 1e-6), [[t.face], [], [t.face], [t.face]]);
  }
  const normal = g.normal.slice();
  for (const i of t.indices) n.toArray(normal, 3 * i);
  return { ...g, normal };
}
