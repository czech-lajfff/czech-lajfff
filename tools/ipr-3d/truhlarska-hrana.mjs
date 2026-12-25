// Izolovaný pokus pro jednu aktivní střechu. Pouze přesná rovnost bodů
// dekódovaných z obou vrstev, žádné přichytávání blízkých hran.
import { ringArea } from './geometry.mjs';

export const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const next = (r, i) => r[(i + 1) % r.length];
const orient = ([x, z], [u, v], [a, b]) => (u - x) * (b - z) - (v - z) * (a - x);

function simple(r) {
  if (r.length < 3 || !r.flat().every(Number.isFinite) || !ringArea(r) || new Set(r.map(String)).size !== r.length) return false;
  return r.every((a, i) => {
    const b = next(r, i),
      c = next(r, i + 1);
    if (!orient(a, b, c) && (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0) return false;
    return r.every((p, j) => {
      const q = next(r, j);
      if (i === j || a === q || b === p) return true;
      return (
        [0, 1].some(k => Math.max(a[k], b[k]) < Math.min(p[k], q[k]) || Math.max(p[k], q[k]) < Math.min(a[k], b[k])) ||
        orient(a, b, p) * orient(a, b, q) > 0 ||
        orient(p, q, a) * orient(p, q, b) > 0
      );
    });
  });
}

// Každá tětiva dostane svou cestu po plném obrysu v kladné orientaci.
// Kotvy musí právě jednou obejít kruh, ne pouze existovat v množině.
function paths(full, coarse) {
  const ring = points(full.p),
    anchors = points(coarse.p);
  if (!simple(ring) || !simple(anchors)) return [];
  if (ringArea(ring) < 0) ring.reverse();
  if (ringArea(anchors) < 0) anchors.reverse();
  const indices = anchors.map(a => ring.findIndex(b => same(a, b)));
  if (indices.includes(-1)) return [];
  const n = ring.length;
  const paths = indices.map((start, i) =>
    Array.from({ length: 1 + ((next(indices, i) - start + n) % n) }, (_, j) => ring[(start + j) % n])
  );
  return paths.reduce((sum, p) => sum + p.length - 1, 0) === n ? paths : [];
}

// Kontrola obou směrů, včetně nároků jiných budov a dvorů.
function claims(records, a, b) {
  return records.flatMap(({ id, p, holes }) =>
    [p, ...(holes ?? [])].flatMap(coords => {
      const r = points(coords);
      return r.flatMap((u, i) => {
        const v = next(r, i);
        // Třetí vlastník může vést hranu i přes další mezibod.
        if (orient(a, b, u) || orient(a, b, v)) return [];
        const k = a[0] !== b[0] ? 0 : 1;
        const lo = Math.max(Math.min(a[k], b[k]), Math.min(u[k], v[k]));
        const hi = Math.min(Math.max(a[k], b[k]), Math.max(u[k], v[k]));
        return lo < hi ? [id] : [];
      });
    })
  );
}

const unique = (rows, key) => {
  const matches = rows.filter(b => (b.id >>> 0) === key);
  return matches.length === 1 ? matches[0] : null;
};

/** Užší případ než obecná oprava: celý zalomený řetězec jednoho domu
 * je na konci delší tětivy plochého souseda. Zbývá právě jedna volná
 * zdrojová hrana, tedy žádné rozhodování o dalším zjednodušení. */
export function chainPlan(full, coarse, active) {
  if (active.length !== 1) return null;
  const owner = active[0],
    house = unique(full, owner),
    short = unique(coarse, owner);
  if (!Number.isSafeInteger(owner) || house?.id !== owner || !short || house.holes?.length) return null;
  const plans = [];
  for (const chain of paths(house, short)) {
    if (chain.length < 3 || !chain.some(p => orient(chain[0], chain.at(-1), p))) continue;
    if (claims(coarse, chain[0], chain.at(-1)).length !== 1) continue;
    const ids = chain.slice(1).map((b, i) => claims(full, chain[i], b));
    const id = ids[0].find(k => k !== owner);
    if (id === undefined || !ids.every(pair => pair.length === 2 && pair.includes(id))) continue;
    const source = unique(full, id),
      block = unique(coarse, id);
    // Čtyřúhelníky mohou mít hřeben. Vyloučit také hradby a dvory.
    if (!source || source.id !== id || !block || source.holes?.length || block.t === 'city_wall' || block.p.length <= 8) continue;
    for (const path of paths(source, block)) {
      if (path.length !== chain.length + 1 || claims(coarse, path[0], path.at(-1)).length !== 1) continue;
      const offset = [0, 1].find(k => chain.every((a, i) => same(a, path[k + chain.length - 1 - i])));
      if (offset === undefined) continue;
      const free = offset ? path.slice(0, 2) : path.slice(-2);
      if (claims(full, ...free).length !== 1) continue;

      const ring = points(block.p);
      if (ringArea(ring) < 0) path.reverse();
      const start = ring.findIndex(p => same(p, path[0]));
      ring.splice(start + 1, 0, ...path.slice(1, -1));
      const after = Array.from(Float32Array.from(ring.flat()));
      if (!simple(points(after)) || Math.sign(ringArea(points(after))) !== Math.sign(ringArea(points(block.p)))) continue;
      plans.push({ owner, id, chain, free, before: Array.from(block.p), after });
    }
  }
  return plans.length === 1 ? plans[0] : null;
}

/** Jen pro testovací sestavení po výpočtu výšek. Bez osazené střechy
 * (také při chybě přenosu) zachová celý původní seznam včetně souseda. */
export function applyPlan(list, roofs, plan) {
  if (!plan || roofs?.size !== 1 || !roofs.get(plan.owner)?.iprRoof) return list;
  const matches = list.filter(({ b }) => b.id === plan.id);
  if (matches.length !== 1) return list;
  const { b } = matches[0];
  if (b.p.length !== plan.before.length || !b.p.every((v, i) => v === plan.before[i])) return list;
  return list.map(entry => (entry.b !== b ? entry : { ...entry, b: { ...b, p: Float32Array.from(plan.after) } }));
}
