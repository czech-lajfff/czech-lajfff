// Pouze rozbor v paměti. Obrysy © přispěvatelé OpenStreetMap (ODbL 1.0).
import { asPolygon, cross } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';
import { partyWalls } from './party-walls.mjs';

const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);

/** Všechny možnosti návratu vlastních vrcholů, nikoli návrh spojení domů.
 * Pro tuto sondu požadujeme stejný začátek i směr obou prstenců. */
export function variants(full, coarse) {
  if (!full?.p || !coarse?.p || full.id !== coarse.id || full.holes?.length || coarse.holes?.length) return [];
  const rings = [full.p, coarse.p];
  if (rings.some(p => p.length < 6 || p.length % 2 || !p.every(Number.isFinite))) return [];
  const ring = points(full.p), keys = ring.map(String);
  const anchors = points(coarse.p).map(v => keys.indexOf(String(v)));
  if (new Set(keys).size !== ring.length || anchors[0] !== 0 ||
      anchors.some((v, i) => i && v <= anchors[i - 1])) return [];
  const omitted = ring.map((_, i) => i).filter(i => !anchors.includes(i));
  if (omitted.length > 6) throw new Error('Mimo rozsah sondy č. 12.');
  let subsets = [[]];
  for (const i of omitted) subsets = [...subsets, ...subsets.map(set => [...set, i])];
  return subsets.map(added => {
    const indices = [...anchors, ...added].sort((a, b) => a - b);
    return { added, indices, p: Float32Array.from(indices.flatMap(i => ring[i])) };
  });
}

// Vstupem je hotový plášť, nikoli vějíř z půdorysu. Stěny patří do
// nákladů i do partyWalls, ne do plošného součtu krytiny.
export function surface(rec, mesh) {
  if (!mesh) return null;
  const { position, index } = mesh;
  if (position.length % 3 || index.length % 3) throw new Error('Neúplná síť.');
  if (!position.every(Number.isFinite)) throw new Error('Neplatná poloha.');
  const roof = [];
  for (let i = 0; i < index.length; i += 3) {
    const tri = [0, 1, 2].map(j => {
      const k = index[i + j] * 3;
      if (!Number.isInteger(index[i + j]) || k < 0 || k + 2 >= position.length) throw new Error('Index mimo síť.');
      return [position[k], position[k + 1], position[k + 2]];
    });
    if (cross(tri)[1] > 0) roof.push(tri);
  }
  const footprint = asPolygon(points(rec.p));
  const { union, gap, outside, overlap } = coverage(roof, footprint);
  const bytes = [position, mesh.normal, mesh.color, mesh.extra, index].reduce((n, a) => n + a.byteLength, 0);
  return { mesh, roof, footprint, stats: {
    vertices: position.length / 3, triangles: index.length / 3, bytes,
    union, gap, outside, overlap,
  } };
}

// Průsečíky kolmice s průměty trojúhelníků. V lokálním řezu má
// každý dům jediný pás; chybí-li zásah, nelze vzdálenost určit.
function middle({ from, to, towardB: [nx, nz] }, a, b) {
  const x = (from[0] + to[0]) / 2, z = (from[1] + to[1]) / 2;
  const hits = roof => roof.flatMap(t => t.flatMap(([u, , v], i) => {
    const [r, , s] = t[(i + 1) % 3];
    const l = (u - x) * nz - (v - z) * nx, h = (r - x) * nz - (s - z) * nx;
    if ((l > 0) === (h > 0)) return [];
    const f = l / (l - h);
    return [(u - x + f * (r - u)) * nx + (v - z + f * (s - v)) * nz];
  }));
  const distance = Math.min(...hits(b)) - Math.max(...hits(a));
  return Number.isFinite(distance) ? distance : null;
}

// Nepokrytá část metrového pásu od první hrany směrem ke druhému domu.
// Na rozdíl od celkové ztráty sjednocení nezahrne tětivy na opačné straně.
export function stripGap(wall, a, b) {
  const { from, to, towardB } = wall;
  const shift = p => p.map((v, i) => v + towardB[i]);
  return coverage([...a.roof, ...b.roof], asPolygon([from, to, shift(to), shift(from)])).gap;
}

export const modes = ['00', '01', '10', '11'];

/** Řezy podle původních obrysů i pro dvojici, která se v LOD1 rozestoupila.
 * Při prohození vstupů se změní i normála řezu. Plochy jsou nezávislé na ose. */
export function sections(a, b) {
  const result = {};
  for (const mode of modes) {
    const left = a.lod[mode[0]], right = b.lod[mode[1]];
    if (!left || !right) { result[mode] = null; continue; }
    const walls = partyWalls([{ rec: a.rec, lod0: left.mesh }, { rec: b.rec, lod0: right.mesh }]);
    const spans = walls.filter(w => w.exact).flatMap(w => w.lod0);
    const both = coverage([...left.roof, ...right.roof], [...left.footprint, ...right.footprint]);
    result[mode] = {
      gap: both.gap, outside: both.outside,
      intersection: Math.max(0, left.stats.union + right.stats.union - both.union),
      middle: walls.filter(w => !w.exact).map(w => middle(w, left.roof, right.roof)),
      states: [...new Set(spans.map(s => s.state))].sort(),
      length: spans.reduce((sum, s) => sum + s.length, 0),
      open: spans.length && spans.every(s => s.state !== 'neznámý')
        ? Math.max(...spans.flatMap(s => [s.from.open, s.to.open])) : null,
    };
  }
  return result;
}
