import { cross } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';
import { pairEdges } from './paired-edges.mjs';
import { triangulatePatch } from './patch-surface.mjs';

const area = triangle => -cross(triangle)[1];
const key = point => point.join();
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const mm = .001;

// Na průniku dvou trojúhelníků je rozdíl kót afinní. Extrémy leží
// ve vrcholech uvnitř protějšku nebo v průsečících obou sad hran.
// U souběžných úseků stačí v obou směrech otestovat jejich konce.
export function deviation(t, u) {
  let max = 0;
  function compare(t, u) {
    const [nx, ny, nz] = cross(u);
    if (!ny) return false;
    for (let i = 0; i < 3; i++) {
      const p = t[i], q = t[(i + 1) % 3];
      let inside = true;
      for (let j = 0; j < 3; j++) {
        const b = u[j], c = u[(j + 1) % 3];
        const x = area([p, b, c]), y = area([q, b, c]);
        const v = area([b, p, q]), w = area([c, p, q]);
        if (x * ny > 0) inside = false;
        if (x * y > 0 || v * w > 0 || x === y || v === w) continue;
        const h = p[1] + (q[1] - p[1]) * x / (x - y);
        const k = b[1] + (c[1] - b[1]) * v / (v - w);
        max = Math.max(max, Math.abs(h - k));
      }
      if (inside) {
        const [x, y, z] = u[0];
        max = Math.max(max, Math.abs(p[1] - y + ((p[0] - x) * nx + (p[2] - z) * nz) / ny));
      }
    }
    return true;
  }
  return compare(t, u) && compare(u, t) ? max : Infinity;
}

// Některé prstence obsahují shodný klín tam i zpět. Oba výskyty
// nahradí sousední deska jen pokud ho už celý nese ve stejné výšce.
function foldedPairs(input) {
  const remove = new Set();
  for (const f of input) {
    if (f.kind !== 1 || !(area(f.points) < 0 && area(f.points) > -.02)) continue;
    const shared = g => g.points.filter(p => f.points.some(q => key(p) === key(q))).length;
    const mates = input.filter(g => g.kind === 1 && g !== f && shared(g) === 3);
    if (mates.length !== 1 || area(mates[0].points) <= 0) continue;
    const base = skin(input.filter(g => g.kind === 1 && area(g.points) >= .02 && shared(g) === 2));
    if (!base.length || !base.every(t => deviation(t, f.points) <= mm)) continue;
    if (coverage(base, coverage([f.points]).shape).gap >= 1e-8) continue;
    remove.add(f);
    remove.add(mates[0]);
  }
  return input.filter(f => !remove.has(f));
}

// Prstenec kolem P musí být jeden uzavřený cyklus v XYZ. Vnější
// hrana, otvor, stupeň nebo rozvětvení přeruší cestu. Neměníme vinutí.
function ringAround(p, faces) {
  const next = new Map();
  for (const { points } of faces) {
    const i = points.findIndex(q => key(q) === key(p));
    next.set(key(points[(i + 1) % 3]), points[(i + 2) % 3]);
  }
  if (next.size !== faces.length) return;
  const ring = [], seen = new Set();
  let b = next.values().next().value;
  while (b && !seen.has(key(b))) {
    seen.add(key(b));
    ring.push(b);
    b = next.get(key(b));
  }
  if (b && key(b) === key(ring[0]) && ring.length === faces.length) return ring;
}

function simplify(input, units) {
  const stars = new Map(), used = new Set(), added = [];
  for (const f of input) if (f.kind === 1) for (const p of f.points) {
    if (!stars.has(key(p))) stars.set(key(p), []);
    stars.get(key(p)).push(f);
  }
  for (const f of input) {
    if (f.kind !== 1 || area(f.points) >= .02 || used.has(f)) continue;
    for (const p of f.points) {
      const incident = stars.get(key(p));
      if (incident.length < 3 || incident.length > 18 || incident.some(g => used.has(g))) continue;
      const ring = ringAround(p, incident);
      if (!ring) continue;
      const trial = triangulatePatch(ring, units);
      // Nejvýše jeden krok zdroje, i když výstup ukládá Y hruběji.
      if (!trial || !incident.every(g => trial.faces.every(h => deviation(g.points, h.points) <= mm))) continue;
      const old = coverage(skin(incident));
      const { gap, outside, overlap } = coverage(skin(trial.faces), old.shape);
      if (!(old.overlap + gap + outside + overlap < 1e-8)) continue;
      for (const g of incident) used.add(g);
      added.push(...trial.faces);
      break;
    }
  }
  return input.filter(g => !used.has(g)).concat(added);
}

export function interiorFans(input, units) {
  const result = pairEdges(foldedPairs(input), true, faces => simplify(faces, units));
  const { gap, outside, overlap } = coverage(skin(result), coverage(skin(input)).shape);
  if (!(gap + outside + overlap < 1e-8)) throw new Error('Změna obvodu nebo krytí vějíře IPR.');
  return result;
}
