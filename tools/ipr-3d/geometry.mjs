import earcut from 'earcut';
import polygonClipping from 'polygon-clipping';

export const cross = ([a, b, c]) => {
  const u = b.map((v, i) => v - a[i]), v = c.map((v, i) => v - a[i]);
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
};

export function ringArea(ring) {
  // Počátek posuneme k polygonu. Méně ztráty přesnosti u malých ploch daleko od nuly.
  const [x0, z0] = ring[0] ?? [0, 0];
  return ring.reduce((sum, [x, z], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    return sum + (x - x0) * (v - z0) - (z - z0) * (u - x0);
  }, 0) / 2;
}

export function inRing([x, z], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j];
    if ((b > z) !== (d > z) && x < (c - a) * (z - b) / (d - b) + a) inside = !inside;
  }
  return inside;
}

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const norm = v => Math.hypot(...v);
const equal = (a, b) => a.every((v, i) => v === b[i]);

function newell(ring) {
  const [x0, y0, z0] = ring[0];
  const normal = [0, 0, 0];
  for (let i = 0; i < ring.length; i++) {
    const [x, y, z] = ring[i], [a, b, c] = ring[(i + 1) % ring.length];
    normal[0] += (y - b) * (z + c - 2 * z0);
    normal[1] += (z - c) * (x + a - 2 * x0);
    normal[2] += (x - a) * (y + b - 2 * y0);
  }
  return normal;
}

/** Prstenec triangulujeme v dominantní rovině obvodové desky, se zachováním děr a směru normály. */
export function triangulateFace(rings) {
  if (!rings.length || rings.some(r => r.length < 3 || r.some(p => p.length !== 3 || !p.every(Number.isFinite)))) {
    throw new Error('Prázdný prstenec nebo neplatný vrchol.');
  }
  const clean = rings.map(r => r.filter((p, i) => !equal(p, r[(i + r.length - 1) % r.length])));
  if (clean.some(r => r.length < 3)) throw new Error('Zhroucený prstenec.');
  const normals = clean.map(newell);
  const normal = normals.reduce((a, b) => norm(a) >= norm(b) ? a : b);
  const abs = normal.map(Math.abs), drop = abs.indexOf(Math.max(...abs));
  const project = p => p.filter((_, i) => i !== drop);
  const parts = clean.map((ring, i) => ({ ring, plane: ring.map(project), normal: normals[i], holes: [] }))
    .map(p => ({ ...p, area: Math.abs(ringArea(p.plane)) }))
    .sort((a, b) => b.area - a.area);
  if (parts.some(p => p.area < 1e-8)) throw new Error('Nulová plocha prstence.');

  for (const [i, part] of parts.entries()) {
    const parent = parts.slice(0, i).findLast(p => inRing(part.plane[0], p.plane));
    part.outer = !parent?.outer;
    if (parent?.outer) parent.holes.push(part);
  }
  return parts.filter(p => p.outer).flatMap(part => {
    const rings = [part, ...part.holes];
    const vertices = rings.flatMap(p => p.ring);
    const xy = rings.flatMap(p => p.plane);
    const holes = [];
    let offset = part.ring.length;
    for (const hole of part.holes) {
      holes.push(offset);
      offset += hole.ring.length;
    }
    const indices = earcut(xy.flat(), holes);
    const triangles = [];
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const corners = indices.slice(i, i + 3);
      const triangle = corners.map(j => vertices[j]);
      const n = cross(triangle);
      const faceArea = Math.abs(ringArea(corners.map(j => xy[j])));
      if (norm(n) < 1e-8 || faceArea < 1e-8) continue;
      area += faceArea;
      triangles.push(dot(n, part.normal) >= 0 ? triangle : [triangle[0], triangle[2], triangle[1]]);
    }
    const expected = part.area - part.holes.reduce((sum, h) => sum + h.area, 0);
    if (!triangles.length || Math.abs(area - expected) > Math.max(1e-7, expected * 1e-6)) {
      throw new Error('Triangulace nepokryla prstenec a jeho díry.');
    }
    return triangles;
  });
}

const closed = (ring) => [...ring, ring[0]];
export const asPolygon = (ring) => [[closed(ring)]];
export const multiArea = (p) => p.reduce((sum, rings) => sum + rings.reduce((area, ring, i) =>
  area + (i ? -1 : 1) * Math.abs(ringArea(ring)), 0), 0);
export const footprintCenter = (p) => {
  let x = 0, z = 0, area = 0;
  for (const rings of p) for (const [j, ring] of rings.entries()) {
    const [ox, oz] = ring[0];
    const direction = ringArea(ring) < 0 ? -1 : 1;
    for (let i = 1; i < ring.length - 1; i++) {
      const [a, b] = ring[i], [c, d] = ring[i + 1];
      const weight = ((a - ox) * (d - oz) - (b - oz) * (c - ox)) * direction * (j ? -1 : 1);
      area += weight;
      x += weight * (ox + a + c) / 3;
      z += weight * (oz + b + d) / 3;
    }
  }
  return [x / area, z / area];
};

export function projectedFootprint(triangles) {
  const rings = triangles.map(t => t.map(([x, , z]) => [x, z])).filter(r => Math.abs(ringArea(r)) > 0.01);
  return rings.length ? polygonClipping.union(...rings.map(r => [closed(r)])) : [];
}

export function roadFootprint(roads) {
  const strips = [];
  for (const { p, w } of roads) {
    for (let i = 2; i < p.length; i += 2) {
      const [ax, az, bx, bz] = p.slice(i - 2, i + 2), length = Math.hypot(bx - ax, bz - az);
      if (length === 0) continue;
      // Šířka desky z Bridges.ts přidává 4 m ke dvanáctimetrovému pásu vozovky.
      const hw = (w + 4) / 2, dx = (bz - az) / length, dz = (ax - bx) / length;
      const rx = dx * hw, rz = dz * hw;
      const fx = -dz * 0.15, fz = dx * 0.15; // překrytí sousedních úseků v uzlu osy
      strips.push(asPolygon([[ax + rx - fx, az + rz - fz], [bx + rx + fx, bz + rz + fz],
        [bx - rx + fx, bz - rz + fz], [ax - rx - fx, az - rz - fz]])[0]);
    }
  }
  return strips.length ? polygonClipping.union(...strips) : [];
}

export function overlap(a, b) {
  const aArea = multiArea(a), bArea = multiArea(b);
  if (!aArea || !bArea) return { iou: 0, offset: null };
  const shared = multiArea(polygonClipping.intersection(a, b));
  const [x, z] = footprintCenter(a), [u, v] = footprintCenter(b);
  return { iou: shared / (aArea + bArea - shared), offset: Math.hypot(x - u, z - v) };
}

// Odstup linií v půdorysu od hran OSM, vážený délkou. U svislé stěny měříme
// její průmět jako linii, protože plošný překryv se svislou stěnou je nulový.
export function boundaryOffset(lines, reference) {
  const edges = reference.flat(1).flatMap(r => r.slice(1).flatMap((b, i) => {
    const [x, z] = r[i], dx = b[0] - x, dz = b[1] - z;
    const size = dx * dx + dz * dz;
    return size ? [{ x, z, dx, dz, size }] : [];
  }));
  if (!edges.length) return null;
  let weighted = 0, length = 0;
  for (const ring of lines) for (let i = 1; i < ring.length; i++) {
    const [x, z] = ring[i - 1], dx = ring[i][0] - x, dz = ring[i][1] - z;
    const size = Math.hypot(dx, dz);
    if (size < 0.01) continue;
    const steps = Math.ceil(size / 2);
    for (let j = 0; j < steps; j++) {
      const t = (j + 0.5) / steps;
      const px = x + t * dx, pz = z + t * dz;
      let nearest = Infinity;
      for (const e of edges) {
        const u = Math.max(0, Math.min(1, ((px - e.x) * e.dx + (pz - e.z) * e.dz) / e.size));
        nearest = Math.min(nearest, Math.hypot(px - e.x - u * e.dx, pz - e.z - u * e.dz));
      }
      weighted += nearest * size / steps;
    }
    length += size;
  }
  return length ? weighted / length : null;
}

function sectionCenter(polygons, z) {
  let total = 0, moment = 0;
  for (const rings of polygons) {
    const cuts = [];
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const [ax, az] = ring[i - 1], [bx, bz] = ring[i];
      if ((az > z) !== (bz > z)) cuts.push(ax + (bx - ax) * (z - az) / (bz - az));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i += 2) {
      const a = cuts[i - 1], b = cuts[i];
      total += b - a;
      moment += (b * b - a * a) / 2;
    }
  }
  return total > 0.1 ? moment / total : null;
}

/** Průměrná příčná odchylka na společném úseku severojižního mostu. */
export function crossTrackOffset(a, b) {
  const values = a.flat(2).map(p => p[1]);
  const min = Math.min(...values), max = Math.max(...values);
  let sum = 0, n = 0;
  for (let z = min + 5; z < max; z += 10) {
    const x = sectionCenter(a, z), u = sectionCenter(b, z);
    if (x === null || u === null) continue;
    sum += Math.abs(x - u);
    n++;
  }
  return n ? sum / n : null;
}

function clipPlane(points, axis, bound, sign) {
  return points.flatMap((p, i) => {
    const prev = points[(i + points.length - 1) % points.length];
    const inside = (p[axis] - bound) * sign >= 0, before = (prev[axis] - bound) * sign >= 0;
    if (inside === before) return inside ? [p] : [];
    const t = (bound - prev[axis]) / (p[axis] - prev[axis]);
    const edge = p.map((v, j) => j === axis ? bound : prev[j] + t * (v - prev[j]));
    return inside ? [edge, p] : [edge];
  });
}

/** Dělí průsečnice s hranou dlaždice ve 3D, sousední dlaždice sdílí stejné koncové body. */
export function clipTriangle(triangle, [minX, minZ, maxX, maxZ]) {
  const points = clipPlane(clipPlane(clipPlane(clipPlane(triangle, 0, minX, 1),
    0, maxX, -1), 2, minZ, 1), 2, maxZ, -1);
  return points.slice(2).map((v, i) => [points[0], points[i + 1], v]).filter(t => norm(cross(t)) > 1e-8);
}

const lift = (tri, [x, z]) => {
  const [a] = tri, n = cross(tri);
  return [x, a[1] - ((x - a[0]) * n[0] + (z - a[2]) * n[2]) / n[1], z];
};

/**
 * Plochy v půdorysné oblasti (MultiPolygon polygon-clipping, D183): střechy se
 * sklonem od 0,02 přesně podle oblasti se zachovanou rovinou a směrem normály,
 * ostatní plochy celé podle těžiště. Disjunktní oblasti tak plochy nezdvojí.
 */
export function clipRegion(faces, region) {
  const inside = point => region.some(([outer, ...holes]) => inRing(point, outer) && !holes.some(h => inRing(point, h)));
  const out = [];
  for (const f of faces) {
    const n = cross(f.points);
    if (f.kind === 1 && Math.abs(n[1]) / Math.hypot(...n) >= 0.02) {
      const xz = f.points.map(([x, , z]) => [x, z]), up = Math.sign(n[1]);
      for (const polygon of polygonClipping.intersection([closed(xz)], region)) {
        const rings = polygon.map(r => r.slice(0, -1).map(p => lift(f.points, p)));
        for (const t of triangulateFace(rings)) out.push({ kind: f.kind, points: Math.sign(cross(t)[1]) === up ? t : [t[0], t[2], t[1]] });
      }
    } else if (inside([0, 2].map(i => f.points.reduce((s, p) => s + p[i], 0) / 3))) out.push(f);
  }
  return out;
}
