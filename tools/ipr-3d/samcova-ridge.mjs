// Pouze offline: dvojice již ověřených vazeb, nikoli nový způsob párování.
// Při každé změně dostupnosti začít od původních faces, nikdy od minulé opravy.
import polygon from 'polygon-clipping';
import { asPolygon, cross, multiArea, ringArea, triangulateFace } from './geometry.mjs';

const EPS = 1e-7;
const plan = ([x, , z]) => [x, z];
const shape = tri => asPolygon(tri.map(plan));
const same = (a, b) => a.every((v, i) => v === b[i]);
const boundary = r => r.map((p, i) => [p, r[(i + 1) % r.length]]);
const containsEdge = (ring, a, b) => boundary(ring).some(([p, q]) => same(a, p) && same(b, q));
const peak = tris => Math.max(...tris.flat().map(p => p[1]));

function prepare({ rec, faces, base }, fit) {
  if (rec.holes?.length || !Number.isFinite(base) || !faces.length ||
      faces.some(f => f.kind !== 1 || Math.abs(cross(f.points)[1]) < .02 ||
        !f.points.flat().every(Number.isFinite))) return null;
  const roof = fit(rec, faces, base);
  if (!roof || roof.risers.length || roof.farRisers.length) return null;
  const p = rec.p;
  const ring = Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
  if (ringArea(ring) < 0) ring.reverse();
  const triangles = faces.map(f => f.points);
  const measured = polygon.union(...triangles.map(shape));
  if (Math.abs(multiArea(measured) - triangles.reduce((s, t) => s + multiArea(shape(t)), 0)) > EPS) return null;
  const footprint = asPolygon(ring);
  return { rec, faces, base, roof, triangles, ring, measured, footprint, gaps: polygon.difference(footprint, measured) };
}

// Úplný profil po částech, ne jen porovnání dvou konců.
function profile(joins, [x, z], [u, v]) {
  const dx = u - x, dz = v - z, len = Math.hypot(dx, dz);
  const along = ([a, , b]) => ((a - x)*dx + (b - z)*dz) / len;
  const on = ([a, , b]) => Math.abs((a - x)*dz - (b - z)*dx) < EPS * len;
  const spans = [];
  for (const { a, b } of joins) if (on(a) && on(b)) {
    const l = along(a), r = along(b);
    if (Math.max(l, r) <= EPS || Math.min(l, r) >= len - EPS) continue;
    spans.push({ lo: Math.min(l, r), hi: Math.max(l, r), at: s => a[1] + (s-l)*(b[1]-a[1])/(r-l) });
  }
  spans.sort((a, b) => a.lo - b.lo);
  let end = 0, last;
  for (const s of spans) {
    if (Math.abs(s.lo - end) > EPS || (last !== undefined && Math.abs(last - s.at(s.lo)) > EPS)) return null;
    end = s.hi;
    last = s.at(end);
  }
  if (!spans.length || Math.abs(end - len) > EPS) return null;
  return { cuts: [0, ...spans.map(s => s.hi)], at: t => spans.find(s => t <= s.hi + EPS).at(t) };
}

// Oříznout před osazením, nikoli zahodit úzké kousky až po ořezu na OSM
// (mez 0,02 pro vstupní desky). Výšky se vždy čtou z roviny dárce.
function supplement(target, donor, gap) {
  const extra = [];
  for (const t of donor.triangles) {
    const projection = shape(t);
    if (!polygon.intersection(projection, gap).length) continue;
    const remainder = polygon.difference(projection, target.measured);
    const inside = polygon.intersection(remainder, target.footprint);
    if (multiArea(polygon.difference(inside, gap)) > EPS) return null;
    const [nx, ny, nz] = cross(t), [x, y, z] = t[0];
    const lift = ([u, v]) => [u, y - (nx*(u-x) + nz*(v-z))/ny, v];
    for (const part of remainder) {
      for (const points of triangulateFace(part.map(r => r.slice(0, -1).map(lift)))) {
        if (Math.abs(cross(points)[1]) < .02) return null;
        extra.push({ points, kind: 1 });
      }
    }
  }
  return extra;
}

// Po obvodu nových desek musí být buď fasáda, nebo jediná protilehlá
// hrana ve stejné výšce či s doloženým svislým bokem. Menší trhlinu
// neléčit snížením prahu pro risersFor. Odmítnout i T-spoje.
function enclosed(added, surface, ring, steps) {
  const close = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]) < EPS;
  const outer = boundary(ring);
  const edges = surface.flatMap(boundary);
  for (const [a, b] of added.flatMap(boundary)) {
    if (outer.some(([u, v]) => {
      const dx = v[0] - u[0], dz = v[1] - u[1], length = Math.hypot(dx, dz);
      return [a, b].every(([x, , z]) => Math.abs((x - u[0])*dz - (z - u[1])*dx) < EPS * length &&
        Math.hypot(x - u[0], z - u[1]) <= length + EPS && Math.hypot(x - v[0], z - v[1]) <= length + EPS);
    })) continue;
    const opposite = edges.filter(([p, q]) => close(p, b) && close(q, a));
    if (opposite.length !== 1) return false;
    const [[d, c]] = opposite;
    if (Math.abs(a[1] - c[1]) < EPS && Math.abs(b[1] - d[1]) < EPS) continue;
    const matches = (p, q, high, low) => close(p, high) &&
      Math.abs(Math.max(p[1], q[1]) - high[1]) < EPS && Math.abs(Math.min(p[1], q[1]) - low) < EPS;
    if (!steps.some(s =>
      matches(a, c, s.a, s.lowA) && matches(b, d, s.b, s.lowB) ||
      matches(b, d, s.a, s.lowA) && matches(a, c, s.b, s.lowB))) return false;
  }
  return true;
}

function patch(target, donor, a, b, fit) {
  const gaps = target.gaps.filter(([r]) => containsEdge(r.slice(0, -1), a, b));
  if (gaps.length !== 1 || gaps[0].length !== 1) return null;
  const gap = gaps[0];
  if (polygon.difference(gap, donor.measured).length) return null;
  const ref = profile(donor.roof.joins, a, b);
  if (!ref) return null;
  const high = Math.max(...ref.cuts.map(ref.at));
  const tops = ref.cuts.filter(s => Math.abs(ref.at(s) - high) < EPS);
  if (tops.length !== 1 || high <= Math.max(ref.at(0), ref.at(ref.cuts.at(-1))) + EPS) return null;
  // Vrchol musí ležet na společné hraně dvou zaměřených svahů,
  // která končí ve shodném prostorovém vrcholu druhé střechy.
  const length = ref.cuts.at(-1);
  const p = a.map((v, i) => v + (b[i] - v)*tops[0]/length);
  const vertices = target.triangles.flat();
  const common = donor.triangles.flat().filter(q => vertices.some(v => same(v, q)));
  const support = donor.triangles.flatMap(boundary).filter(([s, e]) => {
    if (Math.abs(s[1] - high) > EPS || Math.abs(e[1] - high) > EPS) return false;
    const dx = e[0] - s[0], dz = e[2] - s[2];
    const x = p[0] - s[0], z = p[1] - s[2];
    const t = (x*dx + z*dz) / (dx*dx + dz*dz);
    return t > 0 && t < 1 && Math.hypot(x - t*dx, z - t*dz) < EPS;
  });
  if (support.length !== 2 || !support[0].every(v => support[1].some(w => same(v, w)))) return null;
  const [s, e] = support[0];
  if (!common.some(v => same(v, s) || same(v, e))) return null;
  // Společné zaměřené body i na obou stranách hřebene, ne jen náhodné křížení.
  const sides = common.filter(v => v[1] < high).map(([x, , z]) =>
    (x - s[0]) * (e[2] - s[2]) - (z - s[2]) * (e[0] - s[0]));
  if (!sides.some(d => d < -EPS) || !sides.some(d => d > EPS)) return null;
  const old = target.roof;
  for (const joins of [old.joins, old.farJoins]) {
    const before = profile(joins, a, b);
    if (!before || before.cuts.length !== 2 || high - before.at(tops[0]) < .16) return null;
  }
  const extra = supplement(target, donor, gap);
  if (!extra?.length) return null;
  const next = fit(target.rec, [...target.faces, ...extra], target.base);
  if (!next || next.eave !== old.eave || next.seamWidth > old.seamWidth + EPS) return null;

  // Výplň sdílejí oba LOD odkazem. Nepřebírat nové sloučení rovin:
  // přimíchalo by do pásu sklon původní střechy. Ostatní plochy ponechat.
  const strip = old.near.filter(t => old.far.includes(t) && multiArea(polygon.intersection(shape(t), gap)) > EPS);
  const keep = old.near.filter(t => !strip.includes(t));
  const key = t => JSON.stringify(t);
  const unchanged = new Set(keep.map(key));
  const added = next.near.filter(t => !unchanged.has(key(t)));
  const covers = tris => tris.length && Math.abs(tris.reduce((s, t) => s + multiArea(shape(t)), 0) - multiArea([gap])) < EPS &&
    multiArea(polygon.xor(polygon.union(...tris.map(shape)), gap)) < EPS;
  if (added.length + keep.length !== next.near.length || !covers(strip) || !covers(added)) return null;
  const retained = new Set(next.joins.map(key));
  const removed = old.joins.filter(j => !retained.has(key(j))).map(key);
  const farJoins = old.farJoins.filter(j => !removed.includes(key(j)));
  if (farJoins.length + removed.length !== old.farJoins.length) return null;
  const previous = new Set(old.joins.map(key));
  farJoins.push(...next.joins.filter(j => !previous.has(key(j))));
  const far = [...old.far.filter(t => !strip.includes(t)), ...added];
  if (![next.near, far].every(surface => enclosed(added, surface, target.ring, next.risers))) return null;
  if (peak(far) !== peak(old.far) || peak(next.near) !== peak(old.near)) return null;
  for (const joins of [donor.roof.farJoins, next.joins, farJoins]) {
    const after = profile(joins, a, b);
    if (!after || [...ref.cuts, ...after.cuts].some(t => Math.abs(ref.at(t) - after.at(t)) > EPS)) return null;
  }
  return { rec: target.rec, area: multiArea([gap]), iprRoof: { ...next, far, farJoins, farRisers: next.risers } };
}

/** Právě jedna dvojice v pokusu. Zamítnutí = ponechat původní samostatná osazení. */
export function proposeRidge(entries, fit) {
  if (entries.length !== 2) return null;
  try {
    const [x, y] = entries.map(e => prepare(e, fit));
    if (!x || !y) return null;
    const edges = boundary(x.ring).filter(([a, b]) => containsEdge(y.ring, b, a));
    if (edges.length !== 1) return null;
    const [[a, b]] = edges;
    const candidates = [patch(x, y, a, b, fit), patch(y, x, b, a, fit)].filter(Boolean);
    return candidates.length === 1 ? candidates[0] : null;
  } catch {
    // Neplatný průnik, degenerovaná triangulace nebo neprůkazný profil.
    return null;
  }
}
