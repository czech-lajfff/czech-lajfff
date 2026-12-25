import assert from 'node:assert/strict';
import { Triangle, Vector3 } from 'three';
import { cross } from './geometry.mjs';
import { patchSurface } from './patch-surface.mjs';
import { coverage } from './roof-overlap.mjs';

const xz = p => [p[0], p[2]].join();
const key = (a, b) => xz(a) + ':' + xz(b);
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const edges = ts => ts.flatMap(t => t.map((a, i) => [a, t[(i + 1) % 3]]));
const length = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const mm = .001;

function boundary(ts) {
  const all = edges(ts), ids = new Set(all.map(([a, b]) => key(a, b)));
  return all.filter(([a, b]) => !ids.has(key(b, a)));
}

// Mezibod musí ležet na měřeném úseku i po započtení dvou půlkroků
// polohy v S-JTSK. Výšku na této straně stupně vždy určuje její hrana.
function interior(a, b, p) {
  const x = b[0] - a[0], z = b[2] - a[2];
  const t = ((p[0] - a[0]) * x + (p[2] - a[2]) * z) / (x*x + z*z);
  return t > 0 && t < 1 && Math.hypot(a[0] + x*t - p[0], a[2] + z*t - p[2]) <= Math.SQRT2 * mm;
}

// Dvě podoby rozdělení stupně. Krátká hrana p→q na konci delší
// strany, nebo vratná cesta p→r→q s týmž koncem v přesnosti zdroje.
// Předchozí hranu a→p musí po stažení krýt právě protější strana
// q→b, případně její počáteční část. Ponecháme její vlastní kótu.
function candidates(rim, tolerance) {
  const found = [];
  for (const [p, r] of rim) {
    const incoming = rim.filter(([, v]) => xz(v) === xz(p));
    if (incoming.length !== 1 || String(incoming[0][1]) !== String(p)) continue;
    const a = incoming[0][0];
    for (const q of [r, ...rim.filter(([s]) => String(s) === String(r)).map(([, v]) => v)]) {
      if (!length(p, q) || length(p, q) > tolerance || Math.abs(p[1] - q[1]) > tolerance) continue;
      // Při hledání stejného konce dvou cest přičteme skutečnou
      // chybu obou poloh v herních souřadnicích. U krátkého úseku
      // musí p ležet na přímce protější hrany mezi oběma konci.
      const rounding = length(p, p.map(Math.fround)) + length(q, q.map(Math.fround));
      if (q === r ? !interior(a, q, p) : length(p, q) > Math.SQRT2 * mm + rounding) continue;
      const opposite = rim.filter(([s, b]) => xz(s) === xz(q) &&
        (q === r ? xz(b) === xz(a) : interior(s, b, a)));
      if (opposite.length !== 1) continue;
      const [s, b] = opposite[0];
      // Skutečný stupeň musí mít na obou koncích stejné pořadí
      // výšek. Bez skoku nelze odlišit otvor od pomocného dělení.
      const dy = s[1] - q[1];
      const other = s[1] + (b[1] - s[1]) * length(q, a) / length(q, b) - a[1];
      if (Math.max(Math.abs(dy), Math.abs(other)) <= tolerance || dy * other < 0) continue;
      found.push({ p, q, a });
    }
  }
  return found;
}

// Důkaz pro celé líce, nikoli rastr vzorků. Leží-li tři vrcholy
// v okolí T jedné cílové desky, leží tam i jejich konvexní obal.
// Když se nejbližší deska mění, půlíme nejdelší hranu bez mezer.
// Neuzavřený důkaz znamená odmítnutí, i při vyčerpání počtu dělení.
function directed(source, target, tolerance) {
  const triangles = target.map(t => new Triangle(...t.map(p => new Vector3(...p))));
  const closest = new Vector3();
  let budget = 100000;
  function vertex(point) {
    const near = new Set(triangles.filter(t => t.closestPointToPoint(point, closest).distanceTo(point) <= tolerance));
    assert(near.size, 'Překročena odchylka povrchu.');
    return { point, near };
  }
  const distance = (a, b) => a.point.distanceToSquared(b.point);
  function check(a, b, c, depth) {
    assert(--budget > 0 && depth < 48, 'Neprokázané krytí povrchu.');
    for (const t of a.near) if (b.near.has(t) && c.near.has(t)) return;
    if (distance(b, c) > distance(a, b) && distance(b, c) >= distance(c, a)) [a, b, c] = [b, c, a];
    else if (distance(c, a) > distance(a, b)) [a, b, c] = [c, a, b];
    const m = vertex(a.point.clone().lerp(b.point, .5));
    check(a, m, c, depth + 1);
    check(m, b, c, depth + 1);
  }
  for (const t of source) check(...t.map(p => vertex(new Vector3(...p))), 0);
}

function topology(ts) {
  const all = edges(ts), sides = new Map(all.map(([a, b]) => [key(a, b), [a, b]]));
  assert.equal(sides.size, all.length, 'Duplicitní orientovaná hrana.');
  assert(ts.every(t => cross(t)[1] <= -.02), 'Přetočený nebo úzký líc.');
  assert(coverage(ts).overlap < 1e-8, 'Nový průnik.');
  const rim = boundary(ts), next = new Map(rim.map(([a, b]) => [xz(a), xz(b)]));
  assert(next.size === rim.length && next.size >= 3, 'Rozvětvený obvod.');
  const first = next.keys().next().value;
  let v = first;
  while (next.has(v)) {
    const k = next.get(v);
    next.delete(v);
    v = k;
  }
  assert(!next.size && v === first, 'Nesouvislý obvod nebo otvor.');
  return all.map(([a, b]) => {
    const other = sides.get(key(b, a));
    if (!other) return null;
    const x = Math.sign(a[1] - other[1][1]), y = Math.sign(b[1] - other[0][1]);
    assert(x * y >= 0, 'Křížení kót.');
    return [x, y];
  });
}

export function contractSurface(input, units, heightScale) {
  // D117: poloha v mm, kóty v cm. Dva půlkroky kóty omezují
  // celkovou prostorovou chybu od zdroje až po Float32. Pro vlastní
  // stažení rezervujeme nejvýš půl kroku v každé složce.
  assert(units === 1000 && heightScale === 100);
  const tolerance = 1 / heightScale;
  const source = skin(input), rim = boundary(source);
  const moves = candidates(rim, tolerance / 2);
  assert.equal(moves.length, 1, 'Nejednoznačná krátká hrana.');
  const [{ p, q, a }] = moves;
  const reduced = [];
  for (const f of input) {
    if (!f.points.some(v => xz(v) === xz(p))) { reduced.push(f); continue; }
    assert.equal(f.kind, 1, 'Bod nese detail.');
    const points = f.points.map(v => {
      if (xz(v) !== xz(p)) return v;
      assert.equal(String(v), String(p), 'Více výšek ve stahovaném bodě.');
      return q;
    });
    if (new Set(points.map(xz)).size === 2) {
      // Obraz staženého líce musí zůstat přesnou hranou souseda.
      const third = points.find(v => xz(v) !== xz(q));
      assert(source.some(t => t !== f.points && t.some(v => String(v) === String(third)) &&
        t.some(v => String(v) === String(q))), 'Chybí nosná deska.');
      continue;
    }
    assert(cross(points)[1] < 0 && cross(f.points)[1] < 0, 'Přetočení při stažení.');
    reduced.push({ kind: 1, points });
  }
  const output = patchSurface(reduced, units, heightScale), target = skin(output);
  const joint = edges(target).filter(([u, v]) => key(u, v) === key(q, a));
  assert(joint.length === 1 && edges(target).some(([u, v]) =>
    String(u) === String(a) && String(v) === String(q)), 'Chybí protější profil.');
  // Volná hrana musí mít původní oporu na obvodu. Dělení dlouhé
  // hrany je přípustné, předělení přes dvůr ani nová trhlina ne.
  const on = (x, y, v) => xz(v) === xz(x) || xz(v) === xz(y) || interior(x, y, v);
  for (const [u, v] of boundary(target)) {
    assert(rim.some(([x, y]) => on(x, y, u) && on(x, y, v) &&
      (y[0] - x[0]) * (v[0] - u[0]) + (y[2] - x[2]) * (v[2] - u[2]) > 0),
    'Nová volná hrana.');
  }
  const signatures = topology(target);
  const grid = target.map(t => t.map(p => p.map((c, i) => {
    const scale = i === 1 ? heightScale : units;
    return Math.round(c * scale) / scale;
  })));
  for (const mesh of [target, grid, grid.map(t => t.map(p => p.map(Math.fround)))]) {
    if (mesh !== target) assert.deepEqual(topology(mesh), signatures, 'Změna stupně po převodu.');
    directed(source, mesh, tolerance);
    directed(mesh, source, tolerance);
  }
  return output;
}
