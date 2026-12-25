import assert from 'node:assert/strict';
import { cross } from './geometry.mjs';
import { deviation } from './interior-fan.mjs';
import { patchSurface, triangulatePatch } from './patch-surface.mjs';
import { coverage } from './roof-overlap.mjs';

const area = triangle => -cross(triangle)[1];
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const xz = p => [p[0], p[2]].join();
const key = (p, q) => p.join() + ':' + q.join();
const edges = t => t.map((p, i) => [p, t[(i + 1) % 3]]);
const limit = .02; // dvojnásobek plochy průmětu jako ve fitIprRoof

// U přeloženého klínu nestačí stejný průmět. Jediná stabilní deska
// musí sama obsahovat celý klín ve stejné výšce i na jeho špičce.
// Nikdy neopíráme odstranění jednoho klínu o další úzký líc.
function withoutFolds(input, tolerance) {
  const bases = skin(input).filter(t => area(t) >= limit);
  return input.filter(({ kind, points: t }) => {
    if (kind !== 1 || area(t) >= 0 || area(t) <= -limit) return true;
    const support = bases.filter(u =>
      u.filter(p => t.some(q => String(p) === String(q))).length === 2 &&
      deviation(t, u) <= tolerance && coverage([u], coverage([t]).shape).gap < 1e-8);
    assert(support.length <= 1, 'Více nosných desek pod klínem.');
    return !support.length;
  });
}

// Ruší se jen opačné hrany shodné v XYZ. Vnější cesta včetně všech
// bodů na stupních musí tvořit jediný cyklus. Otvory ani rozvětvení
// proto nelze přemostit úhlopříčkou.
function boundary(group) {
  const rim = new Map(), seen = new Set();
  for (const f of group) for (const [a, b] of edges(f.points)) {
    const id = key(a, b);
    if (seen.has(id)) return;
    seen.add(id);
    if (!rim.delete(key(b, a))) rim.set(id, [a, b]);
  }
  const next = new Map([...rim.values()].map(([a, b]) => [String(a), b]));
  if (next.size !== rim.size || next.size < 3) return;
  const path = [];
  let p = rim.values().next().value[0];
  while (next.has(String(p))) {
    path.push(p);
    const id = String(p);
    p = next.get(id);
    next.delete(id);
  }
  if (!next.size && String(path[0]) === String(p) && new Set(path.map(xz)).size === path.length) return path;
}

function regroup(faces, units, tolerance) {
  const owners = new Map(), used = new Set(), added = [];
  for (const f of faces) if (f.kind === 1) for (const [a, b] of edges(f.points)) {
    const id = key(a, b);
    owners.set(id, owners.has(id) ? null : f);
  }
  const neighbours = f => edges(f.points).map(([a, b]) => owners.get(key(b, a)))
    .filter(g => g && !used.has(g));
  for (const f of faces) {
    if (f.kind !== 1 || used.has(f) || area(f.points) >= limit) continue;
    // Rovina z úzkého líce je nestabilní. V prvních dvou vrstvách
    // začínáme největším průmětem, každý bod vztahujeme k téže rovině.
    const roots = new Set(neighbours(f).flatMap(g => [g, ...neighbours(g)]));
    for (const g of [...roots].sort((a, b) => area(b.points) - area(a.points))) {
      if (area(g.points) < limit) continue;
      const [x, y, z] = g.points[0], [nx, ny, nz] = cross(g.points);
      const onPlane = p => Math.abs(p[1] - y + ((p[0] - x) * nx + (p[2] - z) * nz) / ny) <= tolerance;
      const group = new Set([g]);
      for (const h of group) for (const k of neighbours(h)) {
        if (k.points.every(onPlane)) group.add(k);
      }
      if (!group.has(f)) continue;
      const ring = boundary(group);
      const trial = ring && triangulatePatch(ring, units);
      if (!trial) continue;
      const old = skin([...group]), now = skin(trial.faces);
      if (!old.every(a => now.every(b => deviation(a, b) <= tolerance))) continue;
      const { gap, outside, overlap } = coverage(now, coverage(old).shape);
      if (!(gap + outside + overlap < 1e-8)) continue;
      for (const h of group) used.add(h);
      added.push(...trial.faces);
      break;
    }
  }
  return faces.filter(f => !used.has(f)).concat(added);
}

// Na styku dvou různých výšek porovnáváme jen průniky vnitřků.
// Rozdělující osa může být kolmá na kteroukoli ze šesti hran.
function agrees(t, u, tolerance) {
  for (const [a, b] of [[t, u], [u, t]]) {
    for (const [p, q] of edges(a)) {
      if (b.every(v => area([p, q, v]) * area(a) <= 0)) return true;
    }
  }
  return deviation(t, u) <= tolerance;
}

// V měřených datech může úzký klín pod stupněm současně ležet
// pod přímou tětivou horní desky. Ověříme obě původní kóty proti
// lomené cestě. Body okolo ní se nesmějí porovnat přes výškový skok.
function stepReference(t, source, result, tolerance) {
  const rim = result.flatMap(edges);
  const candidates = [];
  for (const [a, b] of edges(t)) {
    const c = t.find(p => p !== a && p !== b);
    const x = b[0] - a[0], z = b[2] - a[2];
    for (const [u, p] of rim) {
      if (String(u) !== String(a) || !rim.some(e => key(...e) === key(p, b))) continue;
      const s = ((p[0] - a[0]) * x + (p[2] - a[2]) * z) / (x * x + z * z);
      if (!(s > 0 && s < 1) || Math.hypot(a[0] + x * s - p[0], a[2] + z * s - p[2]) > Math.SQRT2 / 1000 ||
          Math.abs(a[1] + (b[1] - a[1]) * s - p[1]) > 1e-10) continue;
      const path = [b, p, a];
      const opposite = path.slice(1).map((v, i) => rim.filter(([l, r]) =>
        xz(l) === xz(path[i]) && xz(r) === xz(v)));
      if (!opposite.every(row => row.length === 1)) continue;
      const [l, m] = opposite[0][0], [n, r] = opposite[1][0];
      if (String(m) !== String(n)) continue;
      const low = [l, m, r];
      if (!low.every((v, i) => v[1] < path[i][1]) ||
          !source.some(f => low.every(v => f.some(q => String(q) === String(v))))) continue;
      const split = [[a, p, c], [p, b, c]];
      if (split.every(f => area(f) >= limit && deviation(f, t) <= tolerance)) candidates.push(split);
    }
  }
  assert.equal(candidates.length, 1, 'Nejednoznačná návaznost výšek.');
  return candidates[0];
}

export function planeSurface(input, units, heightScale) {
  // Jeden výstupní krok Y mezi nezávisle zaokrouhlenými profily,
  // nejvýše dva milimetry i pro hrubší cílovou mřížku.
  const tolerance = Math.min(.002, 1 / heightScale);
  const faces = regroup(withoutFolds(input, tolerance), units, tolerance);
  const result = patchSurface(faces, units, heightScale);
  const source = skin(input), target = skin(result);
  for (const t of source) {
    if (target.every(u => agrees(t, u, tolerance))) continue;
    const split = stepReference(t, source, target, tolerance);
    assert(split.every(f => target.every(u => agrees(f, u, tolerance))), 'Změna kóty vedle stupně.');
  }
  const { gap, outside, overlap } = coverage(target, coverage(source).shape);
  assert(gap + outside + overlap < 1e-8, 'Změna obvodu nebo krytí střechy.');
  return result;
}
