// Nezávislé sondy v místních metrech. Trojúhelníky [x,y,z], stanoviště [x,z].
// Žádné svařování hran ani extrapolace střech přes chybějící obrys.
import polygon from 'polygon-clipping';
import { asPolygon, cross, multiArea } from './geometry.mjs';

const plan = ([x, , z]) => [x, z];
const side = ([x, z], [u, v], [a, b]) => (u - x) * (b - z) - (v - z) * (a - x);

export function profileHeight(surface, point) {
  const values = [];
  for (const t of surface) {
    const [a, b, c] = t.map(plan);
    const det = side(a, b, c);
    if (Math.abs(det) < 1e-10) continue; // stěna, ne deska
    const weights = [side(b, c, point), side(c, a, point), side(a, b, point)].map(v => v / det);
    if (weights.every(w => w >= -1e-8)) values.push(weights.reduce((y, w, i) => y + w * t[i][1], 0));
  }
  // Hrana stupně může nést dvě různé kóty. Nepředstírat jedinou.
  if (!values.length || Math.max(...values) - Math.min(...values) > 1e-5) return null;
  return values[0];
}

// Na původních deskách požadujeme totožné konce v půdorysu, po jedné
// incidenci z každého domu, protilehlé vnitřky. Nekombinovat části IPR3.
export function sharedEdges(left, right) {
  const edges = new Map();
  for (const [house, surface] of [left, right].entries()) for (const t of surface) {
    for (let i = 0; i < 3; i++) {
      let a = t[i], b = t[(i + 1) % 3];
      if (a[0] > b[0] || (a[0] === b[0] && a[2] > b[2])) [a, b] = [b, a];
      const key = [plan(a), plan(b)].join();
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push({ house, a, b, side: side(plan(a), plan(b), plan(t[(i + 2) % 3])) });
    }
  }
  const result = [];
  for (const entries of edges.values()) {
    if (entries.length !== 2) continue;
    const [l, r] = entries;
    if (l.house === r.house || l.side * r.side >= 0) continue;
    const ends = ['a', 'b'].map(k => ({ xz: plan(l[k]), y: [l[k][1], r[k][1]], delta: r[k][1] - l[k][1] }));
    result.push(ends);
  }
  return result;
}

export function slope(t) {
  const [x, y, z] = cross(t);
  return Math.atan2(Math.hypot(x, z), Math.abs(y)) * 180 / Math.PI;
}

// Nestačí poloha těžiště: celý průmět musí ležet mimo sjednocení vstupu.
export function steepStrips(surface, coverage) {
  return surface.filter(t => slope(t) > 80 && Math.abs(cross(t)[1]) > 1e-10).map(t => {
    const patch = asPolygon(t.map(plan));
    const area = multiArea(patch);
    const shared = multiArea(polygon.intersection(patch, coverage));
    const lengths = t.map(([x, , z], i) => {
      const [u, , v] = t[(i + 1) % 3];
      return Math.hypot(x - u, z - v);
    });
    const length = Math.max(...lengths), i = lengths.indexOf(length);
    // Řez kolmo na nejdelší stranu od ní až k protějšímu vrcholu.
    const a = t[i], b = t[(i + 1) % 3], peak = t[(i + 2) % 3];
    const u = ((peak[0] - a[0]) * (b[0] - a[0]) + (peak[2] - a[2]) * (b[2] - a[2])) / (length * length);
    const foot = a.map((v, k) => v + u * (b[k] - v));
    return { points: t, angle: slope(t), area, width: 2 * area / length, foot, peak, shared,
      filler: area > 0 && shared / area < 1e-6 };
  });
}

// Změna výšky napříč překryvem, ne mezi dvěma střechami. Vzorkujeme
// kolmo k první hraně včetně obou konců. Bez společné osy není znám schod.
export function overlapProfile(wall, surface, count = 1000) {
  const { from, to, length, towardB, offset } = wall;
  if (!Number.isInteger(count) || count < 1) throw new Error('Neplatné dělení řezu.');
  if (wall.exact || offset.some(d => d > 1e-8) || !offset.some(d => d < 0))
    throw new Error('Není jednoznačný přesah obrysů.');
  const samples = Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count;
    const width = -(offset[0] * (1 - t) + offset[1] * t);
    const p = from.map((a, k) => a + t * (to[k] - a));
    const q = p.map((a, k) => a - width * towardB[k]);
    const a = profileHeight(surface, p), b = profileHeight(surface, q);
    return { s: t * length, width, delta: a === null || b === null ? null : b - a };
  });
  const known = samples.filter(p => p.delta !== null);
  return { samples: samples.length, widest: samples[offset[0] < offset[1] ? 0 : count], unknown: samples.length - known.length,
    largest: known.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0] ?? null };
}
