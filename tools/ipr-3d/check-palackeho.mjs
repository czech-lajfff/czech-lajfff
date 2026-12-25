// Řezy skutečnou indexovanou geometrií po převodu do Float32, nikoli výškovým modelem fitIprRoof.
import assert from 'node:assert/strict';
import { Ray, Vector3 } from 'three';
import polygon from 'polygon-clipping';
import { asPolygon, multiArea } from './geometry.mjs';

export function triangles(mesh) {
  const result = [];
  assert.equal(mesh.index.length % 3, 0);
  for (let i = 0; i < mesh.index.length; i += 3) {
    const ids = Array.from(mesh.index.subarray(i, i + 3));
    assert.ok(ids.every(j => Number.isInteger(j) && j >= 0 && 3 * j + 2 < mesh.position.length), 'Index mimo pole pozic');
    const points = ids.map(j => new Vector3().fromArray(mesh.position, j * 3));
    const [a, b, c] = points;
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    assert.ok(Number.isFinite(cross.length()) && cross.length() > 0, 'Neplatný index nebo zhroucený trojúhelník');
    result.push({ points, ids, cross });
  }
  return result;
}

export function hits(faces, origin, direction) {
  const ray = new Ray(origin, direction);
  return faces.flatMap(({ points }) => ray.intersectTriangle(...points, true, new Vector3()) ?? []);
}

export function heights(faces, x, z) {
  return hits(faces, new Vector3(x, 100, z), new Vector3(0, -1, 0)).map(p => p.y).sort((a, b) => b - a);
}

// Zvlášť spočíst díry i překryvy. Shodný součet ploch nevylučuje stejně velkou díru a dvojí vrstvu.
export function cover(faces, outline) {
  const parts = faces.map(({ points }) => asPolygon(points.map(p => [p.x, p.z])));
  const union = polygon.union(...parts);
  return {
    difference: multiArea(polygon.xor(outline, union)),
    overlap: parts.reduce((s, p) => s + multiArea(p), 0) - multiArea(union),
  };
}

export function inspectRoof(mesh, outline, eave, lod) {
  const faces = triangles(mesh);
  const roof = faces.filter(t => t.points.every(p => p.y >= eave - .0001));
  const top = roof.filter(t => t.cross.y > 0);
  const walls = roof.filter(t => t.cross.y === 0);
  const anomalies = [];
  assert.equal(top.length + walls.length, roof.length, 'Krytina obrácená dolů');
  const area = cover(top, outline);
  assert.ok(area.difference < .01 && Math.abs(area.overlap) < .01, JSON.stringify(area));
  for (const { points, ids, cross } of walls) {
    const normal = cross.clone().normalize();
    const center = points.reduce((s, v) => s.add(v), new Vector3()).divideScalar(3);
    for (const j of ids) {
      assert.ok(normal.dot(new Vector3().fromArray(mesh.normal, 3 * j)) > .999, 'Nesouhlas líce s normálou');
      if (lod) assert.equal(mesh.extra[j * 4 + 2], 1, 'LOD1: chybí slepá výplň');
      else assert.deepEqual(Array.from(mesh.extra.subarray(4 * j, 4 * j + 2)), [0, -1], 'LOD0: očekávám hladkou výplň');
    }
    for (const sign of [-1, 1]) {
      const o = center.clone().addScaledVector(normal, .002 * sign);
      const local = hits(walls, o, normal.clone().multiplyScalar(-sign)).filter(p => p.distanceTo(o) < .0022);
      assert.equal(local.length, sign > 0 ? 1 : 0, 'Nejednoznačný líc ' + center.toArray());
      const high = heights(top, o.x, o.z).some(y => y > center.y);
      if (high !== (sign < 0)) anomalies.push({ center: center.toArray(), sign, y: heights(top, o.x, o.z) });
    }
  }
  return { ...area, anomalies, walls: walls.length, top: top.length, count: faces.length };
}
