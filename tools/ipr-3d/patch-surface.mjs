import { cross } from './geometry.mjs';
import { pairEdges } from './paired-edges.mjs';

const area = triangle => -cross(triangle)[1];
// Dvojnásobek plochy průmětu jako ve fitIprRoof, nikoli délka.
const limit = .02;
const maxFaces = 16;
const searchBudget = 120;
const key = (a, b) => a.join() + ':' + b.join();
// Nesousední hrany se nesmějí ani dotýkat. U jednoduchého prstence
// pak kladná orientace všech trojúhelníků zaručí jedno pokrytí vnitřku.
function simple(ring) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    for (let j = i + 2; j < ring.length; j++) {
      if (!i && j === ring.length - 1) continue;
      const c = ring[j], d = ring[(j + 1) % ring.length];
      if ([0, 2].some(k => Math.max(a[k], b[k]) < Math.min(c[k], d[k]) ||
          Math.max(c[k], d[k]) < Math.min(a[k], b[k]))) continue;
      if (area([a, b, c]) * area([a, b, d]) <= 0 &&
          area([c, d, a]) * area([c, d, b]) <= 0) return false;
    }
  }
  return true;
}

function quality(t, units) {
  const grid = t.map(p => p.map(v => Math.round(v * units) / units));
  return Math.min(area(t), area(grid), area(t.map(p => p.map(Math.fround))),
    area(grid.map(p => p.map(Math.fround))));
}

// V každém podřetězci maximalizujeme plochu nejslabšího líce. Vnějšímu
// obvodu zůstávají všechny hrany, včetně bodů dělení u výškového stupně.
export function triangulatePatch(ring, units) {
  const n = ring.length;
  if (n < 3 || n > maxFaces + 2) return;
  const grid = ring.map(p => p.map(v => Math.round(v * units) / units));
  for (const r of [ring, grid]) {
    if (!simple(r) || !simple(r.map(p => p.map(Math.fround)))) return;
  }
  const scores = Array.from(ring, () => new Float64Array(n));
  const split = Array.from(ring, () => new Int32Array(n));
  for (let i = 1; i < n; i++) scores[i - 1][i] = Infinity;
  for (let d = 2; d < n; d++) for (let i = 0; i + d < n; i++) {
    const j = i + d;
    for (let k = i + 1; k < j; k++) {
      const bound = Math.min(scores[i][k], scores[k][j]);
      if (bound < limit || bound <= scores[i][j]) continue;
      const value = Math.min(bound, quality([ring[i], ring[k], ring[j]], units));
      if (value >= limit && value > scores[i][j]) {
        scores[i][j] = value;
        split[i][j] = k;
      }
    }
  }
  if (!scores[0][n - 1]) return;
  const faces = [];
  function emit(i, j) {
    if (i + 1 >= j) return;
    const k = split[i][j];
    faces.push({ kind: 1, points: [ring[i], ring[k], ring[j]] });
    emit(i, k);
    emit(k, j);
  }
  emit(0, n - 1);
  return { score: scores[0][n - 1], faces };
}

function prepare(input, units, maxError) {
  const edges = new Map(), thin = new Set();
  for (const [i, f] of input.entries()) {
    if (f.kind !== 1) continue;
    const t = f.points;
    const inverted = area(t) <= 0;
    const length = Math.max(...t.map(([x, , z], j) => Math.hypot(x - t[(j + 1) % 3][0], z - t[(j + 1) % 3][2])));
    // Klín z opačné strany úsečky může vzniknout při zaokrouhlení
    // krajů i mezibodu na mm. V obou osách nejvýš dva půlkroky.
    if (inverted && !(length && -area(t) / length <= Math.SQRT2 / 1000)) continue;
    if (quality(t, units) < limit) thin.add(i);
    // Pouze pro vyhledání obvodu. Sám převrácený líc nelze vydat.
    (inverted ? [...t].reverse() : t).forEach((a, j, t) => {
      const k = key(a, t[(j + 1) % 3]);
      edges.set(k, edges.has(k) ? null : { i, point: t[(j + 2) % 3] });
    });
  }
  const done = new Set(), output = input.slice();
  for (const start of thin) {
    if (done.has(start)) continue;
    const t = input[start].points;
    const queue = [{ ids: [start], ring: area(t) > 0 ? t : [...t].reverse() }];
    const seen = new Set();
    let best;
    for (let head = 0; head < queue.length && head < searchBudget; head++) {
      const { ids, ring } = queue[head];
      if (ids.length >= maxFaces) continue;
      for (let j = 0; j < ring.length; j++) {
        const a = ring[j], b = ring[(j + 1) % ring.length];
        const e = edges.get(key(b, a));
        if (!e || !edges.get(key(a, b)) || ids.includes(e.i) || done.has(e.i)) continue;
        // Každou desku spotřebujeme nejvýš jednou. Vyměněné líce
        // ze statické mapy hran už nejsou použitelné ani jako sousedé.
        const next = [...ids, e.i].sort((a, b) => a - b);
        const id = next.join();
        if (seen.has(id)) continue;
        seen.add(id);
        if (ring.some(p => p[0] === e.point[0] && p[2] === e.point[2])) continue;
        const polygon = [...ring.slice(0, j + 1), e.point, ...ring.slice(j + 1)];
        const ref = next.map(k => input[k].points).sort((a, b) => area(b) - area(a))[0];
        if (area(ref) >= limit) {
          const [x, y, z] = ref[0], [nx, ny, nz] = cross(ref);
          // Rozdíl od roviny je na každém líci afinní. Rozpětí ve
          // vrcholech tedy omezuje rozdíl povrchů i v průsečících
          // původních a nových úhlopříček uvnitř obvodu.
          const deviation = polygon.map(([u, v, w]) => v - y + (nx * (u - x) + nz * (w - z)) / ny);
          if (Math.max(...deviation) - Math.min(...deviation) > maxError) continue;
          const trial = triangulatePatch(polygon, units);
          if (trial && (!best || trial.score > best.score)) best = { ...trial, ids: next };
        }
        if (!best) queue.push({ ids: next, ring: polygon });
      }
      if (best) break;
    }
    if (best) best.ids.forEach((k, i) => {
      output[k] = best.faces[i];
      done.add(k);
    });
  }
  return output;
}

export function patchSurface(input, units = 1000, heightScale = 10) {
  // Nejvýš krok výstupní výšky (rozdíl dvou půlkroků). Pro dm
  // držíme přísnější mez pětiny kroku i na svazích.
  const refine = faces => prepare(faces, units, Math.min(.02, 1 / heightScale));
  return pairEdges(refine(input), true, refine);
}
