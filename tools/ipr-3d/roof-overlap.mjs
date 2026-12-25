// Offline pokus, ne součást převodníku. Jednotky m, m², body [x, y, z].
import { IPR3_QUANTIZATION } from '../../src/data/ipr3dCodec.mjs';
import { TILE_SIZE, tileOf } from '../../src/data/worldCodec.mjs';
import { asPolygon, cross } from './geometry.mjs';

export const LIMIT = .01;
const ny = t => cross(t)[1];
const xz = ([x, , z]) => [x, z];

// Po ořezu se některé hrany liší na posledním bitu. Nemusíme z nich
// znovu skládat uzavřené polygony ani vrcholy přichytávat k další mřížce.
// Mezi konci a průsečíky hran je délka svislého řezu lineární, takže
// integrál v pásu je přesně šířka krát délka řezu v jeho středu.
function areas(shape, reference) {
  const segments = [], cuts = new Set();
  for (const [layer, polygons] of [shape, reference ?? []].entries()) {
    for (const [id, rings] of polygons.entries()) for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        let [a, b] = [ring[i - 1], ring[i]];
        if (a[0] === b[0]) continue;
        if (a[0] > b[0]) [a, b] = [b, a];
        const from = a[0], to = b[0];
        cuts.add(from);
        cuts.add(to);
        const z = x => a[1] + (b[1] - a[1]) * ((x - from) / (to - from));
        for (const s of segments) {
          const left = Math.max(from, s.from), right = Math.min(to, s.to);
          if (left >= right) continue;
          const u = z(left) - s.z(left), v = z(right) - s.z(right);
          if (u * v < 0) cuts.add(left + (right - left) * u / (u - v));
        }
        segments.push({ from, to, z, layer, id });
      }
    }
  }
  let union = 0, gap = 0, outside = 0;
  const xs = [...cuts].sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) {
    const left = xs[i - 1], right = xs[i], mid = (left + right) / 2;
    const active = segments.filter(s => s.from <= left && right <= s.to)
      .sort((a, b) => a.z(mid) - b.z(mid));
    const inside = [new Set(), new Set()];
    let last = 0;
    for (const { layer, id, z } of active) {
      const area = (right - left) * (z(mid) - last);
      if (inside[0].size) {
        union += area;
        if (reference && !inside[1].size) outside += area;
      } else if (inside[1].size) gap += area;
      // Sudost zvlášť pro každý polygon (otvory), ne přes celou vrstvu.
      if (!inside[layer].delete(id)) inside[layer].add(id);
      last = z(mid);
    }
    if (inside.some(s => s.size)) throw new Error('Neuzavřený řez.');
  }
  return { union, gap, outside };
}

/** Počítat i drobné průměty (před filtrem fitIprRoof) a obě orientace.
 * Referencí může být i multipolygon s otvory. Mezera se nesmí odečíst od překryvu. */
export function coverage(triangles, reference) {
  let sum = 0, degenerate = 0;
  const shapes = [];
  for (const t of triangles) {
    if (t.length !== 3 || !t.every(p => p.length === 3 && p.every(Number.isFinite))) {
      throw new Error('Neplatný trojúhelník krytiny.');
    }
    const area = Math.abs(ny(t)) / 2;
    if (!area) { degenerate++; continue; }
    sum += area;
    shapes.push(asPolygon(t.map(xz))[0]);
  }
  const { union, gap, outside } = areas(shapes, reference);
  return { shape: shapes, sum, union, overlap: Math.max(0, sum - union), gap, outside, degenerate };
}

const same = (a, b) => a[0] === b[0] && a[2] === b[2];
const edges = triangles => triangles.flatMap((t, i) => t.map((a, j) =>
  ({ i, a, b: t[(j + 1) % 3], c: t[(j + 2) % 3] })));
const reversed = (e, f) => same(e.a, f.b) && same(e.b, f.a);
const shared = (e, f) => reversed(e, f) && e.a[1] === f.b[1] && e.b[1] === f.a[1];

// Kolmý průmět do otevřeného úseku. Výška výhradně z vlastní desky.
function interior(a, b, p, distance) {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const t = ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / (dx * dx + dz * dz);
  if (!(t > 0 && t < 1) || Math.hypot(a[0] + t * dx - p[0], a[2] + t * dz - p[2]) > distance) return;
  return [p[0], a[1] + t * (b[1] - a[1]), p[2]];
}

// Úzký klín převrácený na mřížce. Smí se vyměnit jen vnitřní úhlopříčka
// stejné desky, ne zrušit vrchol na jejím obvodu nebo přeskočit výškový zlom.
function flip(triangles, i) {
  const all = edges(triangles);
  const choices = all.filter(e => e.i === i).flatMap(e => {
    const p = interior(e.a, e.b, e.c, .002);
    if (!p || Math.abs(p[1] - e.c[1]) > .001) return [];
    return all.filter(f => shared(e, f)).map(f => ({ e, f }));
  });
  if (choices.length !== 1) return false;
  const [{ e, f }] = choices;
  const [nx, normalY, nz] = cross(triangles[f.i]);
  const [dx, dy, dz] = e.c.map((v, j) => v - e.a[j]);
  if (Math.abs(dy + (nx * dx + nz * dz) / normalY) > .001) return false;
  // Obě krátké hrany musí už ve zdroji lemovat jedinou nižší desku.
  // Samotné obrácení klínu mimo styk není důvodem měnit triangulaci.
  let low;
  for (const [a, b] of [[e.b, e.c], [e.c, e.a]]) {
    const opposite = all.filter(g => reversed({ a, b }, g));
    if (opposite.length !== 1) return false;
    const [g] = opposite;
    if (low !== undefined && low !== g.b[1]) return false;
    low = g.a[1];
    if (g.b[1] > a[1] || g.a[1] > b[1] || (g.a[1] === b[1] && g.b[1] === a[1])) return false;
  }
  triangles[i] = [e.a, f.c, e.c];
  triangles[f.i] = [e.c, f.c, e.b];
  return true;
}

// Dvě protisměrné lomené čáry se společnými krajními body v XZ, ale
// s různými vnitřními uzly. V této sondě nanejvýš jeden řez na trojúhelník.
function splitSteps(triangles) {
  const all = edges(triangles);
  const rim = all.filter(e => !all.some(f => reversed(e, f)));
  const cuts = new Map();
  for (const e of rim) for (const f of rim) {
    if (e.i === f.i) continue;
    const q = same(e.a, f.b) ? f.a : same(e.b, f.a) ? f.b : null;
    if (!q) continue;
    const p = interior(e.a, e.b, q, .001);
    if (!p || Math.abs(p[1] - q[1]) < .16) continue;
    if (cuts.has(e.i)) return false;
    cuts.set(e.i, { ...e, p });
  }
  for (const { i, a, b, c, p } of cuts.values()) {
    triangles[i] = [a, p, c];
    triangles.push([p, b, c]);
  }
  // Nestačí blízkost přímek: oba díly musí mít právě jeden protějšek.
  const after = edges(triangles);
  for (const { a, b, p } of cuts.values()) {
    for (const e of [{ a, b: p }, { a: p, b }]) {
      const match = after.filter(f => reversed(e, f));
      if (match.length !== 1) return false;
      const [f] = match;
      if ((e.a[1] - f.b[1]) * (e.b[1] - f.a[1]) < 0) return false;
    }
  }
  return true;
}

/** Návrh pro jednu střechu uvnitř jedné dlaždice. Null = nic nenavrhovat,
 * nikoli schválení vstupu. Výsledek ještě musí projít skutečným kodekem a oběma LOD. */
export function proposeRoof(faces) {
  const src = faces.filter(f => f.kind === 1).map(f => f.points);
  if (!src.length) return null;
  const tile = tileOf(...xz(src[0][0]));
  if (src.flat().some(p => tileOf(...xz(p)).some((v, i) => v !== tile[i]))) return null;
  const origin = [tile[0] * TILE_SIZE, 0, tile[1] * TILE_SIZE];
  const round = (v, i) => origin[i] + Math.round((v - origin[i]) * IPR3_QUANTIZATION) / IPR3_QUANTIZATION;
  const grid = t => t.map(p => p.map(round));
  const original = coverage(src), packed = coverage(src.map(grid));
  if (original.degenerate || packed.degenerate || original.overlap >= LIMIT || packed.overlap < LIMIT) return null;

  const triangles = [...src];
  const sign = Math.sign(ny(src[0]));
  if (src.some(t => sign * ny(t) <= 0)) return null;
  for (const [i, t] of src.entries()) {
    if (sign * ny(grid(t)) < 0 && !flip(triangles, i)) return null;
  }
  if (!splitSteps(triangles)) return null;
  const rounded = triangles.map(grid);
  if (triangles.some(t => sign * ny(t) <= 0) || rounded.some(t => sign * ny(t) < .02)) return null;
  for (const [surface, reference] of [[triangles, original], [rounded, packed]]) {
    const { gap, outside, overlap } = coverage(surface, reference.shape);
    if (gap + outside + overlap > 1e-8) return null;
  }
  // LOD1 při slučování přebírá rovinu první desky. Upřednostníme
  // desky nesoucí vodorovnou horní hranu, aby se nerozpojil hřeben.
  const ridge = t => {
    const heights = grid(t).map(p => p[1]);
    return heights.filter(y => y === Math.max(...heights)).length >= 2;
  };
  triangles.sort((a, b) => Number(ridge(b)) - Number(ridge(a)));
  let i = 0;
  const result = faces.map(f => f.kind === 1 ? { ...f, points: triangles[i++] } : f);
  for (const points of triangles.slice(i)) result.push({ kind: 1, points });
  return result;
}
