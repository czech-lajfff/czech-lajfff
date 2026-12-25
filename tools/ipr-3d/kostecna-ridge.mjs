// Izolovaný pokus. Nikdy neodvozovat společný hřeben jen ze shody PO kvantování.
import { IPR3_QUANTIZATION as Q } from '../../src/data/ipr3dCodec.mjs';
import polygon from 'polygon-clipping';
import { asPolygon, cross, multiArea, ringArea } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';

const EPS = 1e-8;
const xz = ([x, , z]) => [x, z];
const equal = (p, q) => p.every((v, i) => v === q[i]);
const edges = ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);
const slabs = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const outline = ({ p }) => Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
const reverse = ([a, b], [c, d]) => equal(a, d) && equal(b, c);
const length = ([x, z], [u, v]) => Math.hypot(u-x, v-z);

function wallOf(rings) {
  const [a, b] = rings.map(r => edges(ringArea(r) > 0 ? r : [...r].reverse()));
  const common = a.filter(e => b.some(f => reverse(e, f)));
  if (common.length !== 1 || polygon.intersection(...rings.map(asPolygon)).length) return;
  const [p, q] = common[0], len = length(p, q);
  if (!(len > 0)) return;
  const dx = (q[0]-p[0])/len, dz = (q[1]-p[1])/len;
  return { p, q, len,
    along: ([x, z]) => (x-p[0])*dx + (z-p[1])*dz,
    across: ([x, z]) => (x-p[0])*dz - (z-p[1])*dx };
}

// Jediná souvislá deska bez děr, schodů a T-spojů. Vnitřní hrany musejí
// mít protikus i ve výšce. Součet vnějších délek odhalí i nulové štěrbiny.
function surface(tris) {
  if (!tris.length || tris.some(t => !cross(t)[1])) return;
  const { shape, overlap } = coverage(tris);
  if (overlap > EPS) return;
  const union = polygon.union(...shape);
  if (union.length !== 1 || union[0].length !== 1) return;
  const all = tris.flatMap(t => edges(cross(t)[1] > 0 ? t : [...t].reverse()));
  const border = all.filter(e => !all.some(f => reverse(e, f)));
  const perimeter = edges(union[0][0]).reduce((s, e) => s + length(...e), 0);
  if (Math.abs(perimeter - border.reduce((s, e) => s + length(...e.map(xz)), 0)) > EPS) return;
  return { union, border, all };
}

// Dvě protisměrné hrany od okapů ke společnému vrcholu a na obou
// stranách právě jedna vodorovná vnitřní hrana v maximu. Nevyžadujeme
// koplanaritu: nepoužijeme ani milimetr roviny mimo vlastní trojúhelník.
function evidence(triangles, wall, footprints) {
  const sides = triangles.map(surface);
  if (sides.some(s => !s) || !surface(triangles.flat())) return;
  const shared = sides[0].border.filter(e => sides[1].border.some(f => reverse(e, f)));
  if (shared.length !== 2) return;
  const top = Math.max(...triangles.flat(2).map(p => p[1]));
  const peak = shared[0].find(p => p[1] === top);
  if (!peak || !shared[1].some(p => equal(p, peak))) return;
  const order = (a, b) => wall.along(xz(a)) - wall.along(xz(b));
  const [a, b] = shared.map(e => e.find(p => !equal(p, peak))).sort(order);
  if (a[1] >= top || b[1] >= top || wall.along(xz(a)) > 0 || wall.along(xz(b)) < wall.len ||
      wall.along(xz(peak)) <= 0 || wall.along(xz(peak)) >= wall.len) return;
  const offsets = [a, peak, b].map(p => wall.across(xz(p)));
  const sign = Math.sign(offsets[1]);
  if (!offsets.every(d => sign*d > 0 && Math.abs(d) < 1)) return;
  const donor = sign > 0 ? 0 : 1, receiver = 1 - donor;
  const ridges = sides.map(({ all }) => all.filter(([p, q]) => equal(p, peak) && q[1] === top &&
    all.some(e => reverse(e, [p, q]))));
  if (ridges.some(r => r.length !== 1)) return;
  const ends = ridges.map(([[, q]]) => q);
  // Nestačí plochá plošina s úhlopříčkou ve výšce maxima. Na obou
  // stranách hřebene musí oba trojúhelníky skutečně klesat.
  for (const [i, end] of ends.entries()) {
    const slopes = triangles[i].filter(t => t.some(p => equal(p, peak)) && t.some(p => equal(p, end)));
    if (slopes.length !== 2 || slopes.some(t => !t.some(p => p[1] < top))) return;
  }
  const vectors = ends.map(p => xz(p).map((v, i) => v - xz(peak)[i]));
  const cos = vectors[0].reduce((s, v, i) => s + v*vectors[1][i], 0) /
    (Math.hypot(...vectors[0]) * Math.hypot(...vectors[1]));
  if (!(cos < -.999) || wall.across(xz(ends[0])) >= 0 || wall.across(xz(ends[1])) <= 0) return;

  // Výhradně jednosměrný přesah podél této stěny. Přijímající obrys
  // po přidání pruhu nesmí potřebovat žádnou další syntetickou výplň.
  const strip = polygon.intersection(footprints[receiver], sides[donor].union);
  if (strip.length !== 1 || strip[0].length !== 1 ||
      polygon.intersection(footprints[donor], sides[receiver].union).length ||
      polygon.difference(footprints[receiver], ...sides.map(s => s.union)).length) return;
  const ring = strip[0][0];
  if (![wall.p, wall.q].every(p => ring.some(q => length(p, q) < EPS)) ||
      !ring.every(p => sign*wall.across(p) >= -EPS && Math.abs(wall.across(p)) < 1)) return;
  // Gradienty výšky desek po obou stranách dělicí čáry, ne proložení celého domu.
  const slopes = [a, b].map(end => triangles.map(tris => {
    const tri = tris.find(t => t.some(p => equal(p, peak)) && t.some(p => equal(p, end)));
    const [nx, ny, nz] = cross(tri);
    return [-nx/ny, -nz/ny];
  }));
  // Dodatečné veto pro toto úzké řešení: změna gradientu nad 1 mm/m.
  if (slopes.some(([[u, v], [x, z]]) => Math.hypot(u - x, v - z) > .001)) return;
  return { donor, peak, ends, slopes, seam: [a, peak, b], offsets, cos, area: multiArea(strip) };
}

// V LOD1 může sloučení koplanárních desek ubrat uzly. Výšky
// porovnáme ve sjednocení všech zlomů; mezi nimi je rozdíl lineární.
function continuous(roofs, wall, top) {
  const position = p => ({ s: wall.along(xz(p)), y: p[1] });
  const points = [];
  const profiles = roofs.flatMap(r => [r.joins, r.farJoins].map(joins => joins
    .filter(({ a, b }) => [a, b].every(p => Math.abs(wall.across(xz(p))) < EPS))
    .map(({ a, b }) => [position(a), position(b)].sort((u, v) => u.s - v.s))
    .sort(([a], [b]) => a.s - b.s)));
  for (const lines of profiles) {
    if (!lines.length || Math.abs(lines[0][0].s) > EPS || Math.abs(lines.at(-1)[1].s - wall.len) > EPS) return false;
    let last;
    for (const [a, b] of lines) {
      if (b.s <= a.s || (last && (Math.abs(a.s - last.s) > EPS || Math.abs(a.y - last.y) > EPS))) return false;
      points.push(a, b);
      last = b;
    }
  }
  return Math.abs(Math.max(...points.map(p => p.y)) - top) < EPS &&
    points.every(({ s, y }) => profiles.every(lines => lines.some(([a, b]) =>
      a.s - EPS <= s && s <= b.s + EPS && Math.abs(a.y + (b.y-a.y)*(s-a.s)/(b.s-a.s) - y) < EPS)));
}

/** Vstup: dva { rec, base, original: PolygonZ po triangulaci, faces: dekódované IPR3 }.
 * Při nejistotě null pro obě střechy. fit = produkční fitIprRoof, bez změny mezí. */
export function jointRidge(pair, fit) {
  if (pair.length !== 2 || pair.some(h => !h?.original || !h.faces || !h.rec || h.rec.holes?.length)) return null;
  try {
    const rings = pair.map(h => outline(h.rec)), wall = wallOf(rings);
    if (!wall) return null;
    const footprints = rings.map(asPolygon);
    const original = pair.map(h => slabs(h.original)), decoded = pair.map(h => slabs(h.faces));
    const source = evidence(original, wall, footprints), tile = evidence(decoded, wall, footprints);
    if (!source || !tile || source.donor !== tile.donor) return null;
    // Jen celé desky jedné dlaždice. Žádné vypuštěné ani nahrazené svahy.
    for (const [i, tris] of decoded.entries()) {
      if (tris.length !== original[i].length || tris.some((t, j) => t.some((p, k) =>
        p.some((v, l) => Math.abs(v - Math.round(original[i][j][k][l]*Q)/Q) > EPS)))) return null;
    }
    const donor = tile.donor, receiver = 1 - donor;
    const roofs = pair.map(h => fit(h.rec, h.faces, h.base));
    if (roofs.some(r => !r || r.seamWidth >= 1)) return null;
    const h = pair[receiver];
    // fit ořízne každou desku do původního obrysu a spočte průsečíky
    // se zdí. Detaily ani fasády dárce do druhého domu nepřenášet.
    const extra = pair[donor].faces.filter(f => f.kind === 1 && Math.abs(cross(f.points)[1]) >= .02);
    const joined = fit(h.rec, [...h.faces, ...extra], h.base);
    if (!joined || joined.eave !== roofs[receiver].eave || joined.seamWidth ||
        joined.risers.length || joined.farRisers.length) return null;
    roofs[receiver] = joined;
    return continuous(roofs, wall, tile.peak[1]) ? { source, tile, roofs } : null;
  } catch {
    // Mj. neplatné vstupy ořezu. Žádná částečná aplikace.
    return null;
  }
}
