// #550 · jen odečet. Souřadnice (s, n) v metrech od čela A, n doprava.
// Pro výpočty nad trojúhelníky zachováváme pořadí os [s, y, n].
import { Box3, Matrix4, Raycaster, ShapeUtils, Vector2, Vector3 } from 'three';
import poly from 'polygon-clipping';

const ringArea = ring => ShapeUtils.area(ring.map(([x, y]) => new Vector2(x, y)));
const multiArea = polys => polys.flat().reduce((sum, ring) => sum + ringArea(ring), 0);
const asPolygon = ring => [ring];

export const courses = [
  { offset: 0, slope: 0 }, { offset: -1, slope: 0 }, { offset: 1, slope: 0 },
  { offset: 0.3, slope: -0.05 }, // přibližně po korytě ZPS
];
export const reach = 8.55;

export function frame({ x, z, ux, uz, length }) {
  const local = ([a, b]) => [(a - x) * ux + (b - z) * uz, (b - z) * ux - (a - x) * uz];
  const world = ([s, n]) => [x + s * ux - n * uz, z + s * uz + n * ux];
  return { local, world, mid: length / 2 };
}

export function ends(mid, { offset, slope }, sign) {
  return [-sign * reach, sign * reach].map(n => [mid + offset + slope * n, n]);
}

// Přímý pohyb bez zatáčení. Sjednocení všech poloh obdélníku, ne jen stopa středu.
// Na zádi je i motor. Pás #705 může být širší než skutečný model.
export function sweep(path, { fore, aft, halfWidth }) {
  const [[s, n], [t, m]] = path;
  const length = Math.hypot(t - s, m - n);
  if (![s, n, t, m, length, fore, aft, halfWidth].every(Number.isFinite) ||
      Math.min(length, fore, aft, halfWidth) <= 0) throw Error('Neplatný průjezdní pás');
  const a = (t - s) / length, b = (m - n) / length;
  const corner = (d, w) => [s + a * d - b * w, n + b * d + a * w];
  return [corner(-aft, -halfWidth), corner(length + fore, -halfWidth),
    corner(length + fore, halfWidth), corner(-aft, halfWidth)];
}

// Výpočet na skutečných koncích společného intervalu; bez prodlužování břehů.
export function bankAt(line, n) {
  const [[s, a], [t, b]] = line;
  if (!(a < b && n >= a && n <= b)) throw Error('Mimo společný řez ZPS');
  return s + (t - s) * (n - a) / (b - a);
}

// Kolmá vzdálenost hran od stopy. Průmět na nekonečnou přímku je konzervativní
// i pro koncové kruhy. Po celé délce úsečky je odstup lineární.
export function bankMargin(banks, mid, { offset, slope }, radius) {
  const sides = banks.map((line, i) => line.map(([s, n]) =>
    (2 * i - 1) * (s - mid - offset - slope * n) / Math.hypot(1, slope) - radius));
  return Math.min(...sides.flat());
}

// Výška je na trojúhelníku afinní. Minimum včetně stran, švů i šikmých řezů
// leží v některém vrcholu průniku. Nekryté místo není nekonečná světlost.
export function inspect(strip, domain, triangles, level, required, measured) {
  if (!Number.isFinite(level) || !Number.isFinite(required) || required <= 0)
    throw Error('Neplatná hladina nebo obálka');
  const target = poly.intersection(asPolygon(strip), asPolygon(domain));
  let critical = null;
  const coverage = [];
  for (const tri of triangles) {
    const ring = tri.map(([s, , n]) => [s, n]);
    const det = 2 * ringArea(ring);
    if (!Number.isFinite(det) || Math.abs(det) < 1e-10 || !tri.flat().every(Number.isFinite))
      throw Error('Neplatný trojúhelník podhledu');
    const [[x, y, z], [a, b, c], [d, e, f]] = tri;
    const footprint = asPolygon(ring);
    for (const [s, n] of poly.intersection(target, footprint).flat(2)) {
      const u = ((s - x) * (f - z) - (n - z) * (d - x)) / det;
      const v = ((n - z) * (a - x) - (s - x) * (c - z)) / det;
      const gap = y + u * (b - y) + v * (e - y) - level;
      if (!critical || gap < critical.gap) critical = { s, n, gap, margin: gap - required };
    }
    coverage.push(footprint);
  }
  const missing = coverage.length ? poly.difference(target, poly.union(...coverage)) : target;
  const area = multiArea(target), unknown = multiArea(missing);
  const reasons = [];
  if (measured !== true) reasons.push('nedoložený podhled');
  if (!area) reasons.push('mimo pás');
  if (unknown > 1e-7) reasons.push('neúplné pokrytí');
  if (critical && !(critical.margin > 0)) reasons.push('nedostatečná výška');
  return { area, unknown, critical, reasons };
}

// Filtr nutných podmínek, ne povolení k průjezdu.
export function reject(profile, margin, dryArea) {
  const reasons = [...profile.reasons];
  if (!(margin > 0)) reasons.push('dotyk nebo překročení břehu');
  if (dryArea !== 0) reasons.push('mimo souvislou vodu');
  return reasons;
}

// Stejná sonda pro skutečnou hru i offline sestavenou dávku Bridges.
export function probe(route, terrain, bridges, boat, bob) {
  const { world, mid } = frame(route);
  const level = terrain.waterLevelAt(...world([mid, 0]));
  const { root } = boat.model;
  boat.setDetailed(true);
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const bounds = new Box3();
  let vertices = 0, highest = 0, widest = 0;
  // Bez větru, brázdy a řízení: |lean| <= bob / 4 (Vehicles.drive).
  const lean = bob / 4;
  root.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    const transform = inverse.clone().multiply(mesh.matrixWorld);
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const p = new Vector3().fromBufferAttribute(pos, i).applyMatrix4(transform);
      vertices++;
      bounds.expandByPoint(p);
      const angle = Math.min(lean, Math.atan2(Math.abs(p.x), p.y));
      highest = Math.max(highest, p.y * Math.cos(angle) + Math.abs(p.x) * Math.sin(angle));
      widest = Math.max(widest, Math.abs(p.x) + Math.abs(p.y) * Math.sin(lean));
    }
  });
  const hull = { vertices, radius: boat.spec.radius, fore: bounds.max.z, aft: -bounds.min.z,
    halfWidth: Math.max(1.5, widest), widest, min: bounds.min.toArray(), max: bounds.max.toArray(),
    bob, lean, required705: bounds.max.y + bob, required: highest + bob };
  bridges.updateVisibility(new Vector3(route.x, 3, route.z));
  bridges.group.updateMatrixWorld(true);
  const faces = new Map(), rays = [];
  for (let i = -15; i <= 15; i++) for (const n of [-3, 0, 3]) {
    const s = mid + i / 10;
    const [x, z] = world([s, n]);
    const ray = new Raycaster(new Vector3(x, level, z), new Vector3(0, 1, 0), 0, 10);
    const hit = ray.intersectObject(bridges.group)[0];
    if (hit?.object !== bridges.batch.mesh || !terrain.isWater(x, z) ||
        terrain.waterLevelAt(x, z) !== level || terrain.heightAt(x, z) >= level)
      throw Error('Chybí voda nebo líc v pásu #705');
    const { object, batchId, face } = hit;
    const matrix = object.getMatrixAt(batchId, new Matrix4()).premultiply(object.matrixWorld);
    faces.set([batchId, hit.faceIndex].join(':'), [face.a, face.b, face.c].map(j =>
      new Vector3().fromBufferAttribute(object.geometry.attributes.position, j).applyMatrix4(matrix).toArray()));
    rays.push({ s, n, x, z, gap: hit.point.y - level });
  }
  return { level, datum: terrain.waterLevelAsl, hull, triangles: [...faces.values()], rays };
}
