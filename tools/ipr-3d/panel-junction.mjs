// D145. Společný přepočet vnitřku desek až po testu cílové mřížky.
// Výstup má všechny původní orientované hrany obvodu i jejich kóty.
import assert from 'node:assert/strict';
import polygon from 'polygon-clipping';
import { cross } from './geometry.mjs';

const xz = ([x, , z]) => [x, z];
const key = p => p.join();
const edge = (a, b) => key(a) + '/' + key(b);
const steps = t => t.map((p, i) => [p, t[(i + 1) % t.length]]);
const grid = p => p.map((c, i) => {
  const scale = i === 1 ? 1000 : 100000;
  return Math.round(c * scale) / scale;
});
const gpu = p => grid(p).map(Math.fround);

function height(t, [x, z]) {
  const [a, b, c] = cross(t);
  const [u, y, v] = t[0];
  return y - ((x - u) * a + (z - v) * c) / b;
}

// Rozdíl výšek je na průniku trojúhelníků afinní. Zahrnout i průsečíky
// úhlopříček, na nichž nemusí ležet žádný původní vrchol.
function closeToSource(t, source) {
  for (const project of [p => p, grid, gpu]) {
    const target = t.map(project);
    for (const old of source) {
      const area = polygon.intersection([old.map(xz)], [target.map(xz)]);
      for (const p of area.flat(2)) {
        if (Math.abs(height(old, p) - height(target, p)) > 1 / 1000) return false;
      }
    }
  }
  return true;
}

// Jediný jednoduchý cyklus. Zpětnou hranu rušíme pouze včetně Y.
// Otvor, nespojitost, dvojí nárok i stupeň uvnitř zůstávají výlukou.
function boundary(faces) {
  const edges = new Map(), next = new Map();
  for (const t of faces) {
    if (!(cross(t)[1] < 0)) return;
    for (const [a, b] of steps(t)) {
      if (edges.has(edge(a, b))) return;
      edges.set(edge(a, b), [a, b]);
    }
  }
  for (const [a, b] of edges.values()) {
    if (edges.has(edge(b, a))) continue;
    if (next.has(key(a))) return;
    next.set(key(a), b);
  }
  const first = [...next.keys()].sort()[0];
  const ring = [];
  let pos = first;
  do {
    const p = next.get(pos);
    if (!p) return;
    next.delete(pos);
    ring.push(p);
    pos = key(p);
  } while (pos !== first);
  if (!next.size && ring.length >= 3 && ring.length <= 12) return ring;
}

// Paty svislých detailů ležící na původní hraně musejí být podepřené
// po celé délce. Kontrola lineárního rozdílu na každém dílčím intervalu.
function supported(foot, faces) {
  for (const project of [p => p, grid, gpu]) {
    const [a, b] = foot.map(project);
    const intervals = [];
    for (const t of faces) {
      const tri = t.map(project);
      let lo = 0, hi = 1;
      for (const [u, v] of steps(tri)) {
        const side = p => (v[0] - u[0]) * (p[2] - u[2]) - (v[2] - u[2]) * (p[0] - u[0]);
        const l = side(a), r = side(b);
        if (l < 0 && r < 0) { hi = -1; break; }
        if (l < 0) lo = Math.max(lo, l / (l - r));
        if (r < 0) hi = Math.min(hi, l / (l - r));
      }
      if (lo >= hi) continue;
      intervals.push([lo, hi]);
      for (const u of [lo, hi]) {
        const p = u === 0 ? a : u === 1 ? b : a.map((v, i) => v + u * (b[i] - v));
        const y = height(tri, xz(p));
        if (Math.fround(y) < Math.fround(p[1]) || y - p[1] > 1 / 1000) return false;
      }
    }
    let end = 0;
    for (const [lo, hi] of intervals.sort((a, b) => a[0] - b[0])) {
      if (Math.fround(lo) > Math.fround(end)) return false;
      end = Math.max(end, hi);
    }
    if (end !== 1) return false;
  }
  return true;
}

export function retileJunction(skin, details, valid, partition) {
  const failed = skin.filter(t => !valid(t));
  assert(failed.length && failed.length <= 6, 'Neověřené okolí styku.');
  const nodes = [...new Set(failed.flat().map(key))].sort();
  const detailEdges = details.flatMap(steps);
  for (const [i, a] of nodes.entries()) for (const b of nodes.slice(i + 1)) {
    const remove = p => key(p) === a || key(p) === b;
    const patch = skin.filter(t => t.some(remove));
    if (patch.length > 14 || !failed.every(t => patch.includes(t))) continue;
    const ring = boundary(patch);
    if (!ring || ring.some(remove) || patch.length !== ring.length + 2) continue;
    const interior = patch.flat().filter(p => !ring.some(q => key(p) === key(q)));
    if (!interior.every(remove)) continue;
    const contacts = detailEdges.filter(([u, v]) => remove(u) || remove(v));
    const inside = new Set(patch.flat().map(key));
    const feet = contacts.filter(([u, v]) => inside.has(key(u)) && inside.has(key(v)));
    if (contacts.some(([u, v]) => remove(u) && !feet.flat().some(p => key(p) === key(u)))) continue;
    const ys = ring.map(p => p[1]);
    if (interior.some(p => p[1] < Math.min(...ys) || p[1] > Math.max(...ys))) continue;
    const replacement = partition(ring, t => valid(t) && closeToSource(t, patch));
    if (replacement && feet.every(foot => supported(foot, replacement))) {
      return skin.filter(t => !patch.includes(t)).concat(replacement);
    }
  }
  throw new Error('Chybí průkaz společného styku.');
}
