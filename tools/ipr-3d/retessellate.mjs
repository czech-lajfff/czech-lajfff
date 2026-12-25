import { cross } from './geometry.mjs';

const same = (a, b) => a.every((v, i) => v === b[i]);
const size = t => -cross(t)[1];
const minArea = t => Math.min(size(t), size(t.map(p => p.map(Math.fround))));
const score = t => {
  const mm = t.map(p => p.map(v => Math.round(v * 1000) / 1000));
  return Math.min(minArea(t), minArea(mm));
};
// Mez |ny| platí na nosné desce už před ořezem. Pořadí kandidátů
// určuje slabší z obou líců i v cílové milimetrové mřížce a Float32.
const MIN = .02;
// Polovina nejjemnějšího kroku Y v dávce (1 cm).
const MAX_DELTA = .005;

function alternative(t, edge, mesh, index) {
  const a = t[edge], b = t[(edge + 1) % 3], c = t[(edge + 2) % 3];
  const neighbours = [];
  for (const [j, f] of mesh.entries()) {
    if (f.kind !== 1 || j === index) continue;
    if (f.points.some((u, k) => same(u, a) && same(f.points[(k + 1) % 3], b))) return;
    const k = f.points.findIndex(u => same(u, b));
    if (k >= 0 && same(f.points[(k + 1) % 3], a)) neighbours.push({ j, d: f.points[(k + 2) % 3] });
  }
  if (neighbours.length !== 1) return;
  const [{ j, d }] = neighbours;
  const s = size(t), h = size([b, a, d]);
  // Záporné projekce řeší výhradně dřívější oprava prstence.
  // Tady musí být původní i nové rozdělení konvexní dvojice platné.
  if (s <= 0 || h <= 0) return;
  const p = [a, d, c], q = [c, d, b];
  const quality = Math.min(score(p), score(q));
  if (quality < MIN) return;
  // Na každé části rozdělené oběma úhlopříčkami je rozdíl výšek
  // lineární. V původních vrcholech je nulový, zbývá průsečík.
  const u = size(p) / (s + h);
  const height = a[1] + u * (b[1] - a[1]);
  const v = s / (s + h);
  const delta = Math.abs(height - c[1] - v * (d[1] - c[1]));
  if (delta > MAX_DELTA) return;
  return { j, p, q, quality, delta };
}

// Po každé výměně hledáme souseda v aktuální síti. Oba nové
// trojúhelníky už splňují MIN, počet vadných líců vždy klesne.
export function retessellate(mesh, errors) {
  for (let pass = 0; pass < mesh.length; pass++) {
    let changed = false;
    for (const [i, { kind, points }] of mesh.entries()) {
      if (kind !== 1 || score(points) >= MIN) continue;
      const best = [0, 1, 2].map(k => alternative(points, k, mesh, i))
        .filter(Boolean).sort((a, b) => b.quality - a.quality)[0];
      if (!best) continue;
      const error = best.delta + Math.max(errors.get(points) ?? 0, errors.get(mesh[best.j].points) ?? 0);
      if (error > MAX_DELTA) continue;
      errors.set(best.p, error);
      errors.set(best.q, error);
      mesh[i] = { kind, points: best.p };
      mesh[best.j] = { kind, points: best.q };
      changed = true;
    }
    if (!changed) break;
  }
}

// Zdvojené detaily odstraníme pouze při totožných XYZ a orientaci.
// Cyklický posun zachovává líc, obrácené pořadí musí odmítnout kodek.
export function uniqueDetails(faces) {
  const seen = new Set();
  return faces.filter(({ kind, points }) => {
    if (kind !== 2) return true;
    const key = points.map((_, i) => points.slice(i).concat(points.slice(0, i)).join()).sort()[0];
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
