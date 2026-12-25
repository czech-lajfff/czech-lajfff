// PolygonZ Strecha, S-JTSK [E, N, Bpv]. Vlastníkem je deska, nikoliv
// trojúhelník. Její úhlopříčky se vůbec nesmějí účastnit párování.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { stablePanel, mixedPanel } from '../../src/data/iprStable.mjs';
import { cross, ringArea, triangulateFace } from './geometry.mjs';
import { iprToLocal } from './projection.mjs';
import { uniqueDetails } from './retessellate.mjs';
import { retileJunction } from './panel-junction.mjs';
import { coverage } from './roof-overlap.mjs';

const key = p => [p[0], p[1]].join();
const reverse = (e, f) => key(e.a) === key(f.b) && key(e.b) === key(f.a);
const edges = panels => panels.flatMap((rings, owner) => rings.flatMap(r =>
  r.map((a, i) => ({ a, b: r[(i + 1) % r.length], owner, cuts: new Map() }))));

function inside(p, { a, b }) {
  const x = b[0] - a[0], z = b[1] - a[1];
  const u = p[0] - a[0], v = p[1] - a[1];
  const t = (u*x + v*z) / (x*x + z*z);
  // Dva protějšky na milimetrové mřížce, každý do půl kroku
  // v obou osách. Pouze návrh dělení, nikoli souhlas s mezerou.
  return t > 0 && t < 1 && Math.abs(u*z - v*x) <= (Math.abs(x) + Math.abs(z)) * .001 ? t : 0;
}

// Otisk před dělením. Úhlopříčky předběžného průmětu nejsou měřenou
// hranicí. Každý vrchol musí mít na své desce jediný vstup a výstup.
// Na jiné desce může mít tentýž půdorysný bod jinou kótu (stupeň).
export function cycleStamp(panels) {
  const cycles = panels.map(rings => {
    assert(rings.length);
    const seen = new Set();
    return rings.map((ring, i) => {
      assert(ring.length >= 3 && (i ? ringArea(ring) > 0 : ringArea(ring) < 0));
      for (const p of ring) {
        assert(p.length === 3 && p.every(Number.isFinite));
        assert(!seen.has(key(p)), 'Nejednoznačný uzel obvodu.');
        seen.add(key(p));
      }
      // Cyklus začínáme v lexikograficky nejmenším bodě. Směr,
      // příslušnost otvorů k desce i všechny kóty zůstanou v otisku.
      const first = ring.reduce((k, p, j) => key(p) < key(ring[k]) ? j : k, 0);
      return JSON.stringify([...ring.slice(first), ...ring.slice(0, first)]);
    }).sort();
  });
  return createHash('sha256').update(JSON.stringify(cycles.map(rs => JSON.stringify(rs)).sort())).digest('hex');
}

export function splitRings(panels, datum) {
  const source = panels.map(rs => rs.map((r, i) => {
    assert(r.length >= 3 && (i ? ringArea(r) > 0 : ringArea(r) < 0));
    return r.map(p => [...p]);
  }));
  const all = edges(source);
  const open = all.filter(e => !all.some(f => f.owner !== e.owner && reverse(e, f)));
  for (const e of open) for (const f of open) {
    if (e.owner === f.owner) continue;
    const { a, b } = e;
    if ((b[0]-a[0])*(f.b[0]-f.a[0]) + (b[1]-a[1])*(f.b[1]-f.a[1]) >= 0) continue;
    for (const [p, q, end] of [[f.a, f.b, a], [f.b, f.a, b]]) {
      const t = inside(p, e);
      if (t && (key(q) === key(end) || inside(q, e) || inside(end, f))) {
        // Převzít jen polohu zlomu. Kóta na této hraně je vždy vlastní.
        e.cuts.set(key(p), { t, p: [p[0], p[1], a[2] + t*(b[2]-a[2])] });
      }
    }
  }

  const chains = new Map(), inserted = new Set();
  for (const { a, b, cuts } of all) {
    assert(key(a) !== key(b), 'Nulová hrana.');
    const points = [...cuts.values()].sort((p, q) => p.t - q.t).map(c => c.p);
    for (const p of points) inserted.add(p);
    chains.set(a, [a, ...points]);
  }
  const result = source.map(rs => rs.map(r => r.flatMap(p => chains.get(p))));
  const segments = new Map();
  for (const e of edges(result)) {
    const id = key(e.a) + '/' + key(e.b);
    assert(!segments.has(id), 'Dvojí nárok na hranu.');
    segments.set(id, e);
  }
  const gridY = h => Math.round((h - datum) * 1000) / 1000;
  for (const { a, b, owner } of segments.values()) {
    const f = segments.get(key(b) + '/' + key(a));
    if (!f) continue;
    // Na konci styku může dál pokračovat okap nebo hrana dvora.
    // Každý vložený bod ale musí ležet na doloženém páru intervalů.
    inserted.delete(a);
    inserted.delete(b);
    assert(owner !== f.owner);
    const start = a[2] - f.b[2], end = b[2] - f.a[2];
    assert(start*end >= 0, 'Křížení kót.');
    for (const [u, v] of [[a, f.b], [b, f.a]]) {
      const delta = Math.fround(gridY(u[2])) - Math.fround(gridY(v[2]));
      assert(Math.sign(delta) === Math.sign(u[2] - v[2]), 'Zánik stupně.');
    }
  }
  assert(!inserted.size, 'Chybí protější interval.');
  return result;
}

const grid = p => p.map((c, i) => {
  const scale = i === 1 ? 1000 : 100000;
  return Math.round(c * scale) / scale;
});


// Největší možný nejslabší determinant. Při pevném jednoduchém
// obvodu musejí mít všechny podpolygony stejnou orientaci.
export function partition(r, valid) {
  const n = r.length;
  const best = Array.from({ length: n }, () => []);
  for (let i = 0; i < n-1; i++) best[i][i+1] = { score: Infinity, faces: [] };
  for (let width = 2; width < n; width++) for (let i = 0; i+width < n; i++) {
    const j = i+width;
    for (let k = i+1; k < j; k++) {
      const left = best[i][k], right = best[k][j];
      if (!left || !right) continue;
      const t = [r[i], r[k], r[j]];
      const score = Math.min(-cross(t)[1], left.score, right.score);
      if (score > (best[i][j]?.score ?? 0) && valid(t)) {
        best[i][j] = { score, faces: [...left.faces, ...right.faces, t] };
      }
    }
  }
  return best[0][n-1]?.faces;
}

export function ringPanels({ roofRings, datum, faces }, mixed = false, partitions = [], cycles, junction = false) {
  if (cycles) assert.equal(cycleStamp(roofRings), cycles, 'Změněná hranice desky.');
  const panel = mixed ? mixedPanel : stablePanel;
  const valid = t => panel(t) && panel(t.map(grid));
  const source = splitRings(roofRings, datum);
  const local = source.map(rs => rs.map(r => r.map(p => iprToLocal(p, datum))));
  // Připnuté PolygonZ, nezávisle na pořadí desek. Změnu
  // úhlopříčky povolíme jen na doloženém jednoduchém prstenci.
  const pending = new Set(partitions);
  assert(pending.size === partitions.length);
  const panels = local.flatMap((rs, i) => {
    const initial = triangulateFace(rs);
    const changed = rs.some((r, j) => r.length !== roofRings[i][j].length);
    // Otvor ponecháme původní triangulaci s otvory. Nikdy jej
    // nenahradíme jediným plným prstencem.
    const requested = pending.size && pending.delete(createHash('sha256').update(JSON.stringify(roofRings[i])).digest('hex'));
    assert(!requested || rs.length === 1);
    let ts = rs.length === 1 && (requested || changed || !initial.every(valid)) ? partition(rs[0], valid) : initial;
    if (!ts) {
      assert(junction && !requested && !changed, 'Chybí stabilní triangulace.');
      assert(initial.every(t => cross(t)[1] < 0));
      ts = initial;
    } else assert(ts.every(valid));
    // Každý orientovaný interval obvodu právě jednou, vnitřní
    // úhlopříčka jednou v každém směru. Ani kolineární uzel nesmí zmizet.
    const sides = new Set();
    for (const t of ts) for (const [j, p] of t.entries()) {
      const q = t[(j+1)%3];
      assert(!sides.has(p + '/' + q));
      sides.add(p + '/' + q);
    }
    for (const r of rs) for (const [j, p] of r.entries()) {
      assert(sides.delete(p + '/' + r[(j+1)%r.length]), 'Vynechaná hrana.');
    }
    for (const s of sides) assert(sides.has(s.split('/').reverse().join('/')));
    return ts;
  });
  assert(!pending.size, 'Chybí ověřený prstenec.');
  const skin = junction ? retileJunction(panels, faces.filter(f => f.kind === 2).map(f => f.points), valid, partition) : panels;
  for (const project of [p => p, grid, p => grid(p).map(Math.fround)]) {
    const reference = local.map(rs => rs.map(r => [...r, r[0]].map(p => {
      const [x, , z] = project(p);
      return [x, z];
    })));
    const { gap, outside, overlap } = coverage(skin.map(t => t.map(project)), reference);
    assert(gap + outside + overlap < 1e-8, 'Porušený obvod nebo překryv.');
  }
  return uniqueDetails([...skin.map(points => ({ kind: 1, points })), ...faces.filter(f => f.kind === 2)]);
}
