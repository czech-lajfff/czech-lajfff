// Nezávislé offline řezy. Souřadnice [x,y,z] v metrech, výšky v jedné soustavě.
import { Ray, Vector3 } from 'three';
import { cross, ringArea } from './geometry.mjs';

// Přímo hrany PolygonZ, bez úhlopříček triangulace. Na každé straně
// vyžadujeme i samostatnou stěnu se stejnou prostorovou hranou.
export function sourceSections(records, ids) {
  if (ids.length !== 2 || ids[0] === ids[1]) throw new Error('Zadejte dva různé objekty.');
  const edges = new Map();
  for (const { id, record, type, rings } of records) {
    if (!ids.includes(id) || !['Strecha', 'Stena'].includes(type)) continue;
    // Pro určení vnitřku stačí u měřených desek jediný jednoduchý prstenec.
    if (type === 'Strecha' && rings.length !== 1) throw new Error('Složená deska.');
    const side = Math.sign(ringArea(rings[0].map(([x, , z]) => [x, z])));
    for (const ring of rings) for (let i = 0; i < ring.length; i++) {
      let a = ring[i], b = ring[(i + 1) % ring.length];
      if (a[0] === b[0] && a[2] === b[2]) continue;
      const reverse = a[0] > b[0] || (a[0] === b[0] && a[2] > b[2]);
      if (reverse) [a, b] = [b, a];
      const key = [a[0], a[2], b[0], b[2]].join();
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push({ id, record, type, a, b, side: reverse ? -side : side });
    }
  }
  const result = [];
  for (const group of edges.values()) {
    const roofs = ids.map(id => group.filter(e => e.id === id && e.type === 'Strecha'));
    if (!roofs.every(list => list.length === 1)) continue;
    const pair = roofs.flat();
    if (pair[0].side * pair[1].side >= 0) continue;
    const walls = pair.map(r => group.filter(e => e.id === r.id && e.type === 'Stena' &&
      e.a[1] === r.a[1] && e.b[1] === r.b[1]));
    if (!walls.every(list => list.length === 1)) continue;
    const ends = ['a', 'b'].map(k => {
      const [x, , z] = pair[0][k], y = pair.map(e => e[k][1]);
      return { xz: [x, z], y, delta: y[1] - y[0] };
    });
    result.push({ roofs: pair.map(r => r.record), walls: walls.flat().map(w => w.record), ends });
  }
  return result.sort((a, b) => a.ends[0].xz[0] - b.ends[0].xz[0]);
}

// Vrací i více zásahů. Překryv ani chybějící profil nesmí vypadat jako shoda.
export function heights(surface, [x, z]) {
  const ray = new Ray(new Vector3(x, 1000, z), new Vector3(0, -1, 0));
  const values = [];
  for (const t of surface) {
    const hit = ray.intersectTriangle(...t.map(p => new Vector3(...p)), false, new Vector3());
    if (hit && !values.some(y => Math.abs(y - hit.y) < 1e-8)) values.push(hit.y);
  }
  return values.sort((a, b) => a - b);
}

// Jednostranná limita v x. Trojúhelník protínající osu dává úsek
// na obou stranách, dotyk vrcholem žádný. Nezaokrouhlovat řez podruhé.
function lines(surface, x, sign) {
  const spans = [];
  for (const t of surface) {
    if (!t.some(p => sign * (p[0] - x) > 0) || !cross(t)[1]) continue;
    const points = t.filter(p => p[0] === x);
    for (const [i, p] of t.entries()) {
      // Sdílenou hranu počítat v obou trojúhelnících od stejného konce.
      const q = t[(i + 1) % 3];
      const [a, b] = p[0] < q[0] ? [p, q] : [q, p];
      if ((a[0] - x) * (b[0] - x) >= 0) continue;
      const u = (x - a[0]) / (b[0] - a[0]);
      points.push(a.map((v, k) => v + u * (b[k] - v)));
    }
    if (points.length !== 2) continue;
    const [[, y, lo], [, h, hi]] = points.sort((a, b) => a[2] - b[2]);
    if (hi > lo) spans.push({ lo, hi, at: z => y + (h - y) * ((z - lo) / (hi - lo)) });
  }
  return spans;
}

// Rozsah se zadává nezávisle: ani chybějící oba profily nejsou úspěch.
// Mezi zlomy jsou kóty lineární. Extrém rozdílu tedy leží na konci.
export function seamSections(west, east, x, [lo, hi]) {
  if (!(hi > lo)) throw new Error('Prázdný řez.');
  const sides = [lines(west, x, -1), lines(east, x, 1)];
  const cuts = new Set([lo, hi]);
  for (const line of sides.flat()) for (const z of [line.lo, line.hi]) if (z > lo && z < hi) cuts.add(z);
  const zs = [...cuts].sort((a, b) => a - b);
  return zs.slice(1).map((end, i) => {
    const start = zs[i], mid = (start + end) / 2;
    const active = sides.map(side => side.filter(l => l.lo <= start && l.hi >= end));
    const ends = [start, end].map(z => ({ z, y: active.map(side => side.map(l => l.at(z))) }));
    const max = active.every(side => side.length === 1)
      ? Math.max(...ends.map(({ y }) => Math.abs(y[0][0] - y[1][0]))) : null;
    const rays = [heights(west, [x - .002, mid]), heights(east, [x + .002, mid])];
    return { ends, length: end - start, max, rays };
  });
}

// Krátké vodorovné paprsky proti sobě. Nejdřív z A, potom z B;
// počet líců a počet všech zásahů v každém směru zvlášť.
export function wallHits(meshes, [x, y, z], [dx, dz]) {
  const center = new Vector3(x, y, z);
  const reach = .00012;
  return [1, -1].map(sign => {
    const dir = new Vector3(sign * dx, 0, sign * dz).normalize();
    const ray = new Ray(center.clone().addScaledVector(dir, -reach), dir);
    let front = 0, all = 0;
    for (const { position, index } of meshes) for (let i = 0; i < index.length; i += 3) {
      const t = [0, 1, 2].map(j => new Vector3().fromArray(position, index[i + j] * 3));
      const hit = ray.intersectTriangle(...t, false, new Vector3());
      if (!hit || hit.distanceTo(center) > reach) continue;
      all++;
      if (ray.intersectTriangle(...t, true, new Vector3())) front++;
    }
    return { front, all };
  });
}
