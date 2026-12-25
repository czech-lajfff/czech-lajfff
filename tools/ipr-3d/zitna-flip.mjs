// Jen offline, v místních metrech hry. Číslo líce je offset v indexu / 3.
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { asPolygon, cross, multiArea } from './geometry.mjs';

const same = (p, q) => p.every((v, i) => v === q[i]);
const vector = p => new Vector3(...p);
export const center = points => points.reduce((v, p) => v.add(vector(p)), new Vector3())
  .divideScalar(points.length).toArray();

export function measure(points) {
  const n = cross(points), length = Math.hypot(...n);
  return { points, projected: n[1] / 2, area: length / 2, normal: length ? n.map(v => v / length) : null };
}

export function physical({ index, position }) {
  if (!(position instanceof Float32Array) || position.length % 3 || index.length % 3) {
    throw new Error('Očekávána úplná indexovaná síť Float32.');
  }
  return Array.from({ length: index.length / 3 }, (_, face) => {
    const indices = Array.from(index.slice(3 * face, 3 * face + 3));
    const points = indices.map(i => {
      if (!Number.isInteger(i) || i < 0 || 3 * i >= position.length) throw new Error('Index mimo síť.');
      return Array.from(position.subarray(3 * i, 3 * i + 3));
    });
    return { face, indices, points };
  });
}

// Přesné 3D hrany bez tolerance; i stejný směr či více sousedů je výsledek.
export function contacts(mesh, a, b) {
  return mesh.flatMap(({ face, indices, points }) => points.flatMap((p, i) => {
    const j = (i + 1) % 3, q = points[j];
    const forward = same(p, a) && same(q, b);
    if (!forward && !(same(p, b) && same(q, a))) return [];
    return [{ face, edge: [indices[i], indices[j]], forward }];
  }));
}

// Pokus A: jediný jednoznačný uzel IPR3 na rohu OSM ještě PŘED ořezem.
// Nezaokrouhlovat celou síť, nepřesouvat žádný bod OSM, zachovat výšku.
export function alignNode(faces, x, z) {
  const matches = faces.flatMap(f => f.points).filter(p => Math.fround(p[0]) === x && Math.fround(p[2]) === z);
  const [node] = matches;
  if (!node || !matches.every(p => same(p, node))) throw new Error('Chybí jednoznačný uzel.');
  const aligned = [x, node[1], z];
  return faces.map(f => ({ ...f, points: f.points.map(p => same(p, node) ? aligned : p) }));
}

// Pokus B: pouze alternativní index pro měření průniků. ABC + BAD → DBC + CAD.
// Polohy i všechny vnější orientované hrany zůstávají. Nejde o síť k vykreslení.
export function otherDiagonal(geometry, face) {
  const mesh = physical(geometry), t = mesh[face];
  const [a, b] = t.points;
  const links = contacts(mesh, a, b);
  const mate = links.find(e => !e.forward);
  if (links.length !== 2 || !mate || !(cross(t.points)[1] < 0)) throw new Error('Nejednoznačný obrat.');
  const other = mesh[mate.face], [i, j, k] = t.indices;
  const l = other.indices.find(id => !mate.edge.includes(id));
  const index = geometry.index.slice();
  index.set([l, j, k], 3 * face);
  index.set([k, i, l], 3 * mate.face);
  const result = physical({ ...geometry, index });
  if (![other, result[face], result[mate.face]].every(f => cross(f.points)[1] > 0)) {
    throw new Error('Úhlopříčka nedává dva horní líce.');
  }
  return result;
}

// Kontrolujeme i dvojice daleko od sondy. Nulový průmět (např. zeď)
// nemůže do průniku přispět plochou, při trasování jej naopak nevynechat.
const projected = mesh => mesh.filter(f => cross(f.points)[1] !== 0);
const shape = f => [f.points.map(([x, , z]) => [x, z])];

export function overlaps(mesh) {
  const surfaces = projected(mesh);
  return surfaces.flatMap((a, i) => surfaces.slice(i + 1).flatMap(b => {
    const area = multiArea(polygon.intersection(shape(a), shape(b)));
    return area ? [{ faces: [a.face, b.face], area }] : [];
  }));
}

// projectedFootprint pro párování vyřazuje malé plochy. Tady potřebujeme
// i nejmenší klín a rozdíl množin, ne jen rozdíl součtů obsahů.
export function coverageChange(before, after, ring) {
  const cover = mesh => polygon.union(...projected(mesh).map(shape));
  const a = cover(before), b = cover(after);
  const lost = polygon.difference(a, b);
  return {
    lost: multiArea(lost),
    lostInside: multiArea(polygon.intersection(lost, asPolygon(ring))),
    added: multiArea(polygon.difference(b, a)),
  };
}

// Čtyři průchody stejnou úsečkou: od +osy, od −osy, pak totéž bez ořezu rubů.
// Vzdálenost se znaménkem je vždy vůči středu ve směru +osy.
export function trace(mesh, point, axis, radius) {
  const middle = vector(point), unit = vector(axis).normalize();
  return [true, false].flatMap(cull => [1, -1].map(sign => {
    const ray = new Ray(middle.clone().addScaledVector(unit, sign * radius), unit.clone().multiplyScalar(-sign));
    return mesh.flatMap(({ face, points }) => {
      const hit = ray.intersectTriangle(...points.map(vector), cull, new Vector3());
      if (!hit || hit.distanceTo(middle) > radius) return [];
      return [{ face, offset: hit.sub(middle).dot(unit) }];
    }).sort((a, b) => sign * (b.offset - a.offset));
  }));
}
