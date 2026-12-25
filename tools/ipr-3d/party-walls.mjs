// Nezávislý řez indexovanou geometrií budov. Nepoužívá joins ani normály
// vrcholů: o přivrácení rozhoduje pořadí indexů, ne normála pro osvětlení.
import { ringArea } from './geometry.mjs';

const EPS = 1e-8;
const FIT = 0.0005; // m, rezerva pro Float32 v místních souřadnicích
const HEIGHT = 0.001;
const NEAR = 0.1; // pouze upozornění na blízký obrys, ne důkaz styku

function edges(rec) {
  return [rec.p, ...(rec.holes ?? [])].flatMap((p, index) => {
    const ring = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
    const side = Math.sign(ringArea(ring)) * (index ? -1 : 1);
    return ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length];
      // Jednotný směr řezu i při obrácení pořadí vrcholů.
      const forward = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
      const [[x, z], [u, v]] = forward ? [a, b] : [b, a];
      const length = Math.hypot(u - x, v - z);
      if (!side || length < FIT) return [];
      const dx = (u - x) / length, dz = (v - z) / length;
      return [{
        length, dx, dz, side: forward ? side : -side,
        point: s => [x + dx * s, z + dz * s],
        along: (px, pz) => (px - x) * dx + (pz - z) * dz,
        across: (px, pz) => (px - x) * dz - (pz - z) * dx,
      }];
    });
  });
}

function overlap(a, b) {
  const cos = a.dx * b.dx + a.dz * b.dz;
  if (Math.abs(cos) < 0.9998 || cos * a.side * b.side >= 0) return null;
  const start = a.along(...b.point(0)), end = start + cos * b.length;
  const lo = Math.max(0, Math.min(start, end)), hi = Math.min(a.length, Math.max(start, end));
  if (hi - lo < FIT) return null; // samotný roh
  const offset = [lo, hi].map(s => a.side * a.across(...b.point((s - start) / cos)));
  const distance = Math.max(...offset.map(Math.abs));
  if (distance > NEAR + FIT) return null;
  return { lo, hi, offset, exact: distance <= FIT };
}

// V rovině (s podél hrany, y) reprezentuje každou stranu trojúhelníku
// lineární funkce na uzavřeném intervalu. Svislice nemá délku v s.
function line([s, y], [t, h]) {
  if (Math.abs(t - s) < EPS) return [];
  return [{ lo: Math.min(s, t), hi: Math.max(s, t), at: x => y + (h - y) * ((x - s) / (t - s)) }];
}

function section(mesh, edge, axis) {
  const roof = [], walls = [];
  if (!mesh) return { roof, walls };
  const { position: p, index } = mesh;
  for (let i = 0; i < index.length; i += 3) {
    const points = [0, 1, 2].map(j => {
      const k = index[i + j] * 3, x = p[k], z = p[k + 2];
      return [axis.along(x, z), p[k + 1], edge.across(x, z)];
    });
    const on = points.filter(q => Math.abs(q[2]) <= FIT);
    if (on.length < 2) continue;
    const [[s, y, d], [t, h, e], [u, k, f]] = points;
    const ny = ((t - s) * (f - d) - (u - s) * (e - d)) * Math.sign(axis.dx * edge.dx + axis.dz * edge.dz);
    if (on.length === 2) {
      // Pouze horní plochy na vnitřní straně příslušného obrysu.
      if (ny > EPS && points.every(q => q[2] * edge.side <= FIT)) roof.push(...line(on[0], on[1]));
    } else if (Math.abs(ny) < EPS) {
      // Svislá stěna, ne jen úzký proužek krytiny. Kladná plocha v (s,y)
      // má líc na levé straně osy; facing +1 míří od A k B.
      const area = (t - s) * (k - y) - (u - s) * (h - y);
      if (Math.abs(area) > EPS) walls.push({
        facing: -Math.sign(area) * axis.side,
        lines: points.flatMap((p, i) => line(p, points[(i + 1) % 3])),
      });
    }
  }
  return { roof, walls };
}

// Mezi dvěma řezy se nemění pořadí výšek ani množina aktivních stran.
// Nestačí konce hran: i uvnitř se mohou křížit profily nebo hrany stěn.
function cuts(lines, lo, hi) {
  const result = [lo, hi];
  for (const [i, a] of lines.entries()) {
    for (const x of [a.lo, a.hi]) if (x > lo && x < hi) result.push(x);
    for (let j = 0; j < i; j++) {
      const b = lines[j];
      const l = Math.max(lo, a.lo, b.lo), r = Math.min(hi, a.hi, b.hi);
      if (r <= l) continue;
      const dl = a.at(l) - b.at(l), dr = a.at(r) - b.at(r);
      if (dl * dr < 0) result.push(l + (r - l) * dl / (dl - dr));
    }
  }
  return result.sort((a, b) => a - b);
}

// Délka nepokrytá sjednocením svislých řezů stěn, ne součet jejich ploch.
function uncovered(low, high, spans) {
  let gap = 0, top = low;
  for (const [bottom, end] of spans.sort((a, b) => a[0] - b[0])) {
    if (bottom > high || top >= high) break;
    gap += Math.max(0, bottom - top);
    top = Math.max(top, end);
  }
  return gap + Math.max(0, high - top);
}

function measure(a, b, axis, { lo, hi, exact }, datum) {
  const walls = [...a.walls, ...b.walls];
  const split = cuts([...a.roof, ...b.roof, ...walls.flatMap(w => w.lines)], lo, hi);
  const result = [];
  for (let i = 1; i < split.length; i++) {
    const l = split[i - 1], r = split[i], mid = (l + r) / 2;
    if (r - l < EPS) continue;
    const active = line => line.lo <= mid && mid <= line.hi;
    const profiles = [a, b].map(side => side.roof.filter(active).sort((p, q) => q.at(mid) - p.at(mid))[0]);
    const known = exact && profiles.every(Boolean);
    const higher = known ? Number(profiles[1].at(mid) > profiles[0].at(mid)) : null;
    const faces = walls.map(w => ({ facing: w.facing, sides: w.lines.filter(active) })).filter(w => w.sides.length === 2);
    const sample = s => {
      const y = profiles.map(p => p ? p.at(s) + datum : null);
      const point = { s: s - lo, xz: axis.point(s), y };
      if (!known) return point;
      const spans = faces.map(w => w.sides.map(line => line.at(s) + datum).sort((p, q) => p - q));
      const low = Math.min(...y), high = Math.max(...y);
      const front = spans.filter((_, j) => faces[j].facing === (higher ? -1 : 1));
      const open = uncovered(low, high, spans);
      return { ...point, step: high - low, open, back: uncovered(low, high, front) - open };
    };
    // I průchody tolerancí mají vlastní hranici. Na tomto intervalu jsou
    // rozdíl profilů i součty nekrytých výšek lineární.
    const from = sample(l), to = sample(r);
    const stops = [l, r];
    if (known) for (const key of ['step', 'open', 'back']) {
      const d = from[key] - HEIGHT, e = to[key] - HEIGHT;
      if (d * e < 0) stops.push(l + (r - l) * d / (d - e));
    }
    stops.sort((p, q) => p - q);
    for (let j = 1; j < stops.length; j++) {
      const start = stops[j - 1], end = stops[j];
      if (end - start < EPS) continue;
      const m = sample((start + end) / 2);
      const state = !known ? 'neznámý' : m.step <= HEIGHT ? 'shoda' : m.open > HEIGHT ? 'otevřený'
        : m.back > HEIGHT ? 'odvrácený' : 'krytý';
      result.push({ state, length: end - start, higher: state === 'shoda' ? null : higher, from: sample(start), to: sample(end) });
    }
  }
  return result;
}

/** Malý výběr {rec, tile, iprId?, lod0?, lod1?}; LOD jsou GeoArrays po jedné budově.
 * Dvojice určuje pořadí vstupů, nikoli ID nebo příslušnost k dlaždici. */
export function partyWalls(buildings, datum = 0) {
  const footprints = buildings.map(b => edges(b.rec));
  const result = [];
  for (const [j, b] of buildings.entries()) for (let i = 0; i < j; i++) {
    const a = buildings[i];
    for (const p of footprints[i]) for (const q of footprints[j]) {
      const match = overlap(p, q);
      if (!match) continue;
      const audit = lod => measure(section(a[lod], p, p), section(b[lod], q, p), p, match, datum);
      result.push({
        pair: [a, b].map(({ rec, tile, iprId }) => ({ id: rec.id, tile, iprId })),
        from: p.point(match.lo), to: p.point(match.hi), length: match.hi - match.lo,
        towardB: [p.side * p.dz, -p.side * p.dx], offset: match.offset, exact: match.exact,
        lod0: audit('lod0'), lod1: audit('lod1'),
      });
    }
  }
  return result;
}
