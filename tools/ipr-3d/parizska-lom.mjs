// Izolovaný pokus 548; dočasné náhrady obou importů pouze v kopii pro měření.
// Body z world/t_-1_-1.bin: © přispěvatelé OpenStreetMap, ODbL 1.0.
import { collectIprLodEdges, restoreIprLodSeams } from '../../src/world/iprLodSeams';

const house = 37086978, block = 37086980;
const point = (x, z) => `${Math.fround(x)},${Math.fround(z)}`;
const street = point(-115.1, -192), corner = point(-115.3, -191.9);
const start = point(-109.2, -194.5), bend = point(-108.9, -193.7), end = point(-103, -196.3);
const keys = p => Array.from({ length: p.length / 2 }, (_, i) => `${p[2*i]},${p[2*i+1]}`);

// Pouze tato orientace, pořadí a rozsah revize. Ani jeden uliční konec
// není společný. Při úpravě dat je nutné znovu posoudit i přilehlé fasády.
function pair(all, full) {
  const unique = id => {
    const matches = all.filter(b => (b.id >>> 0) === id);
    if (matches.length !== 1 || matches[0].id !== id || matches[0].holes?.length) return;
    const ring = keys(matches[0].p);
    if (new Set(ring).size === ring.length) return ring;
  };
  const a = unique(house), b = unique(block);
  const path = full ? [corner, start, bend, end] : [corner, end];
  const reverse = full ? [end, bend, start, street] : [end, street];
  if (a?.length !== (full ? 10 : 6) || b?.length !== (full ? 16 : 7) ||
      !reverse.every((v, i) => a[a.length - reverse.length + i] === v) ||
      !path.every((v, i) => b[i] === v) || a.includes(corner) || b.includes(street)) return;
  // Třetí vlastník u lomu (včetně vnitřních prstenců), ani další
  // tětiva mezi dotčenými kotvami, nejsou součástí tohoto pokusu.
  const anchors = new Set([corner, street, end]);
  for (const rec of all) {
    if (rec.id === house || rec.id === block) continue;
    for (const p of [rec.p, ...(rec.holes ?? [])]) {
      const ring = keys(p);
      if (ring.includes(start) || ring.includes(bend) ||
          ring.some((v, i) => anchors.has(v) && anchors.has(ring[(i+1) % ring.length]))) return;
    }
  }
  return { a, b };
}

// Kontrola v okamžiku, kdy jsou ještě dostupné i nevybrané plné obrysy.
// Neudržovat dlaždici v paměti. Bez této kontroly lze použít jen běžnou obnovu.
const reviewed = new WeakMap();
export function collectLom(all, selected) {
  // Pokus měří samotnou protilehlou hranu před skupinovou obnovou D106.
  // Ta pro stejnou dvojici nahradí cestu celým obrysem souseda.
  const neighbours = collectIprLodEdges(all, selected);
  if (selected.length === 1 && selected[0].id === house && neighbours.has(block)) {
    const rings = pair(all, true);
    if (rings) reviewed.set(neighbours, rings);
  }
  return neighbours;
}

function subsequence(ring, full) {
  let prev = -1;
  for (const key of ring) {
    const index = full.indexOf(key);
    if (index <= prev) return false;
    prev = index;
  }
  return true;
}

export function restoreLom(coarse, neighbours, ipr) {
  const original = restoreIprLodSeams(coarse, neighbours, ipr);
  const full = reviewed.get(neighbours), a = ipr.get(house), b = neighbours.get(block);
  if (!full || original.size || ipr.size !== 1 || a?.id !== house || a.holes?.length || !b ||
      keys(a.p).join() !== full.a.join() || keys(b).join() !== full.b.join()) return original;
  const reduced = pair(coarse, false);
  if (!reduced || !subsequence(reduced.a, full.a) || !subsequence(reduced.b, full.b)) return original;

  // Vrátit první společnou kotvu z každého VLASTNÍHO obrysu ještě před
  // hledáním tětiv. Pouze do pracovní kopie, ne do vstupu pro styl a výšku.
  const split = coarse.map(rec => {
    const p = rec.p;
    if (rec.id === house) return { ...rec, p: Float32Array.of(...p.slice(0,-2), ...a.p.slice(-4)) };
    if (rec.id === block) return { ...rec, p: Float32Array.of(...b.slice(0,4), ...p.slice(2)) };
    return rec;
  });
  // Teprve teď je start–end přesná protilehlá tětiva. Krátký lom
  // obnoví nezměněný algoritmus včetně kontroly vlastnictví a jednoduchosti.
  const fixed = restoreIprLodSeams(split, neighbours, ipr);
  const expected = [corner, start, bend, ...reduced.b.slice(1)];
  return fixed.size === 1 && fixed.has(block) && keys(fixed.get(block)).join() === expected.join()
    ? fixed : original;
}
