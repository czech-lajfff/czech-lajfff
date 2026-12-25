// Nezávislá diagnostika v místních metrech, bez sjednocování polygonů.
// Do hry ani do sestavení dlaždic se neimportuje.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { tileFile } from '../../src/data/worldCodec.mjs';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const files = ['t_-1_-1.bin', 't_-1_-2.bin', 't_0_-1.bin', 't_0_-2.bin'];

// IPR3 samo nenese původ ani obrys. Očekávání musí vzniknout nezávisle
// na dodaných dílech. Při chybě nevracíme ani částečnou sadu.
export function joinParts(parts, { source, footprint, slot, hashes }) {
  assert.ok([source, footprint].every(s => /^[0-9a-f]{64}$/.test(s)), 'Chybí otisk vstupu.');
  assert.equal(parts.length, files.length, 'Neúplná nebo nadbytečná sada.');
  const result = [];
  for (const file of files) {
    const matches = parts.filter(p => p.file === file);
    assert.equal(matches.length, 1, 'Chybějící nebo duplicitní díl: ' + file);
    const { tx, tz, bytes, binding } = matches[0];
    assert.equal(tileFile(tx, tz), file);
    assert.deepEqual(binding, { source, footprint, id: 6837895, iprId: 71290 });
    assert.equal(digest(bytes), hashes[file], 'Nesouhlasí otisk dílu ' + file);
    const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);
    const faces = decoded.get(slot);
    assert.ok(decoded.size === 1 && faces?.some(f => f.kind === 1) && faces.every(f => f.kind !== 3),
      'Neplatný obsah dílu ' + file);
    result.push(...faces);
  }
  return result;
}

const det = (x, z, u, v) => x * v - z * u;
const sorted = values => [...new Set(values)].sort((a, b) => a - b);
const pairs = points => points.map((a, i) => [a, points[(i + 1) % points.length]]);
const valid = (p, n) => p.length === n && p.every(Number.isFinite);

// Kontrolní součet přímo z determinantů, nikoli z řezů.
function area(ring) {
  const [u, v] = ring[0];
  return Math.abs(pairs(ring).reduce((a, [[x, z], [s, t]]) => a + det(x - u, z - v, s - u, t - v), 0)) / 2;
}

function footprintArea(rings) {
  const segments = rings.flatMap(pairs);
  const orient = ([x, z], [u, v], [s, t]) => det(u - x, v - z, s - x, t - z);
  for (const [i, [a, b]] of segments.entries()) {
    assert.ok(a[0] !== b[0] || a[1] !== b[1], 'Nulová hrana obrysu.');
    for (let j = 0; j < i; j++) {
      const [c, d] = segments[j];
      if (a === d || b === c) continue;
      if ([0, 1].some(k => Math.max(a[k], b[k]) < Math.min(c[k], d[k]) ||
        Math.max(c[k], d[k]) < Math.min(a[k], b[k]))) continue;
      assert.ok(orient(a, b, c) * orient(a, b, d) > 0 || orient(c, d, a) * orient(c, d, b) > 0,
        'Křížení nebo dotyk prstenců.');
    }
  }
  return rings.reduce((sum, ring) => {
    const [x, z] = ring[0];
    const crossings = segments.filter(([[a, b], [c, d]]) =>
      (b > z) !== (d > z) && x < a + (z - b) * (c - a) / (d - b));
    const depth = crossings.filter(([p]) => !ring.includes(p)).length;
    return sum + (depth % 2 ? -1 : 1) * area(ring);
  }, 0);
}

// Obrys = otevřené prstence [x,z], vnější první, dále sudá/lichá
// (dvůr, ostrov, otvor v ostrově). Záporné klíče patří prstencům.
function edgesOf(rings, surface, axis) {
  assert.ok(rings.length);
  const shapes = rings.map((r, i) => {
    assert.ok(r.length >= 3 && r.every(p => valid(p, 2)));
    return { key: -1 - i, points: r.map(([x, z]) => [x, 0, z]) };
  });
  for (const [key, points] of surface.entries()) {
    assert.ok(points.length === 3 && points.every(p => valid(p, 3)));
    const [[x, , z], [u, , v], [s, , t]] = points;
    assert.ok(det(u - x, v - z, s - x, t - z) !== 0, 'Nulový průmět desky.');
    shapes.push({ key, points });
  }
  return shapes.flatMap(({ key, points }) => pairs(points).map(([a, b]) => {
    if (a[axis] > b[axis]) [a, b] = [b, a];
    return { key, x: a[axis], end: b[axis], z: a[2 - axis], last: b[2 - axis], y: a[1], top: b[1] };
  }));
}

// Pořadí hran se může změnit jen ve vrcholu nebo v průsečíku.
// Souběžné úseky se rozdělí svými konci, svislé nepřidají další x.
function breaks(edges) {
  const values = edges.flatMap(e => [e.x, e.end]);
  for (const [i, a] of edges.entries()) for (let j = 0; j < i; j++) {
    const b = edges[j];
    if (a.end <= b.x || b.end <= a.x) continue;
    const dx = a.end - a.x, dz = a.last - a.z, du = b.end - b.x, dv = b.last - b.z;
    const d = det(dx, dz, du, dv);
    if (!d) continue;
    const s = det(b.x - a.x, b.z - a.z, du, dv) / d;
    const t = det(b.x - a.x, b.z - a.z, dx, dz) / d;
    if (s > 0 && s < 1 && t > 0 && t < 1) values.push(a.x + s * dx);
  }
  return sorted(values);
}

const lerp = (a, b, t) => t === 1 ? b : a + t * (b - a);
const empty = () => ({ inside: {}, hole: {}, outside: {} });
function add(hist, region, n, amount) {
  if (region === 'outside' && !n) return;
  const h = hist[region];
  h[n] = (h[n] ?? 0) + amount;
}

function totals(hist) {
  const sum = (h, min, weight = () => 1) => Object.keys(h)
    .reduce((a, k) => a + (k >= min ? h[k] * weight(+k) : 0), 0);
  const { inside, hole, outside } = hist;
  return {
    area: sum(inside, 0), covered: sum(inside, 1), missing: inside[0] ?? 0,
    multiple: sum(inside, 2), excess: sum(inside, 2, n => n - 1),
    inHoles: sum(hole, 1), beyond: sum(outside, 1),
    projectedSum: Object.values(hist).reduce((a, h) => a + sum(h, 1, n => n), 0),
    hist,
  };
}

// Otevřené buňky mezi průchody hran. Identické hrany se přepnou
// ve stejné souřadnici: sdílený okraj není dvojí krytí.
function scan(hits, visit) {
  const rings = new Set(), faces = new Set();
  hits.sort((a, b) => a.z - b.z);
  for (let i = 0; i < hits.length; i++) {
    const { key, z } = hits[i], next = hits[i + 1]?.z;
    const active = key < 0 ? rings : faces;
    if (!active.delete(key)) active.add(key);
    if (next > z) {
      assert.ok(!rings.size || rings.has(-1), 'Otvor mimo vnější prstenec.');
      visit(z, next, !rings.size ? 'outside' : rings.size % 2 ? 'inside' : 'hole', faces);
    }
  }
  assert.ok(!rings.size && !faces.size, 'Neuzavřený řez.');
}

function integrate(edges) {
  const xs = breaks(edges), hist = empty(), examples = {};
  for (let i = 1; i < xs.length; i++) {
    const l = xs[i - 1], r = xs[i], width = r - l;
    // Délka je na celém pásu afinní. Hodnota uprostřed dává přesný
    // integrál v reálné aritmetice, nejde o vzorkování v mřížce.
    const hits = [];
    for (const e of edges) if (e.x <= l && e.end >= r) {
      const t = (l - e.x + width / 2) / (e.end - e.x);
      hits.push({ key: e.key, z: lerp(e.z, e.last, t) });
    }
    scan(hits, (a, b, region, faces) => {
      const area = (b - a) * width, n = faces.size;
      add(hist, region, n, area);
      const kind = region === 'inside' ? (!n ? 'missing' : n > 1 ? 'multiple' : null) : n ? region : null;
      if (kind && (!examples[kind] || area > examples[kind].area)) {
        examples[kind] = { area, point: [l + width / 2, (a + b) / 2], faces: [...faces] };
      }
    });
  }
  return { ...totals(hist), examples };
}

// Přesně na rozhraní bereme zvlášť jednostranné limity. Deska končící
// na řezu tak nemůže zakrýt chybějící protějšek. Kóty jsou lineární.
function section(edges, at, sign) {
  const hits = [], spans = [], ends = new Map(), hist = empty();
  for (const e of edges) {
    if (!(sign < 0 ? e.x < at && at <= e.end : e.x <= at && at < e.end)) continue;
    const t = (at - e.x) / (e.end - e.x);
    hits.push({ key: e.key, z: lerp(e.z, e.last, t), y: lerp(e.y, e.top, t) });
  }
  for (const h of hits) if (h.key >= 0) {
    if (!ends.has(h.key)) ends.set(h.key, []);
    ends.get(h.key).push(h);
  }
  scan(hits, (a, b, region, faces) => {
    add(hist, region, faces.size, b - a);
    if (region !== 'outside' || faces.size) spans.push({ a, b, region, faces: [...faces] });
  });
  function heights(span, z) {
    return span.faces.map(key => {
      const [u, v] = ends.get(key);
      return lerp(u.y, v.y, (z - u.z) / (v.z - u.z));
    });
  }
  return { totals: totals(hist), spans, heights };
}

function cut(edges, at) {
  const left = section(edges, at, -1), right = section(edges, at, 1);
  const limits = sorted([...left.spans, ...right.spans].flatMap(s => [s.a, s.b]));
  const intervals = [];
  for (let i = 1; i < limits.length; i++) {
    const a = limits[i - 1], b = limits[i];
    const sides = [left, right].map(side => {
      const span = side.spans.find(s => s.a <= a && b <= s.b);
      return span ? { region: span.region, faces: span.faces, start: side.heights(span, a), end: side.heights(span, b) }
        : { region: 'outside', faces: [], start: [], end: [] };
    });
    if (sides.every(s => s.region === 'outside' && !s.faces.length)) continue;
    const [u, v] = sides;
    const delta = sides.every(s => s.region === 'inside' && s.faces.length === 1)
      ? [u.start[0] - v.start[0], u.end[0] - v.end[0]] : null;
    intervals.push({ a, b, sides, delta });
  }
  return { at, minus: left.totals, plus: right.totals, intervals };
}

export function coverage(rings, surface, x = 0, z = -500) {
  const horizontal = edgesOf(rings, surface, 0), vertical = edgesOf(rings, surface, 2);
  const footprint = footprintArea(rings);
  const sum = surface.reduce((s, t) => s + area(t.map(([x, , z]) => [x, z])), 0);
  const primary = integrate(horizontal), check = integrate(vertical);
  assert.ok(footprint > 0 && Math.abs(footprint - primary.area) < 1e-8 && Math.abs(sum - primary.projectedSum) < 1e-8,
    'Nesouhlasí kontrolní součet ploch.');
  for (const region of Object.keys(primary.hist)) {
    const a = primary.hist[region], b = check.hist[region];
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      assert.ok(Math.abs((a[key] ?? 0) - (b[key] ?? 0)) < 1e-8, 'Neshoda integrace podle os.');
    }
  }
  return { ...primary, check: check.hist, x: cut(horizontal, x), z: cut(vertical, z) };
}

// Vzdálenost k nejbližší další hraně v průmětu ve směru normály.
// Hrana procházející středem je samotné rozhraní (numerická mez 0,1 nm).
export function sideProbe(mid, normal, planes, sign) {
  const dir = normal.clone().normalize().multiplyScalar(sign);
  assert.ok(dir.y === 0 && dir.lengthSq() > 0 && Math.abs(sign) === 1);
  const eps = 1e-10;
  let width = Infinity, collinear = false;
  for (const tri of planes) for (const [a, b] of pairs(tri)) {
    const dx = b.x - a.x, dz = b.z - a.z, u = a.x - mid.x, v = a.z - mid.z;
    const d = det(dir.x, dir.z, dx, dz);
    if (!d) {
      if (Math.abs(det(u, v, dir.x, dir.z)) < eps) {
        const a = u * dir.x + v * dir.z, b = a + dx * dir.x + dz * dir.z;
        if (Math.min(a, b) > eps) width = Math.min(width, a, b);
        else if (Math.max(a, b) > eps) collinear = true;
      }
      continue;
    }
    const t = det(u, v, dir.x, dir.z) / d;
    const distance = det(u, v, dx, dz) / d;
    if (t >= 0 && t <= 1 && distance > eps) width = Math.min(width, distance);
  }
  const step = Math.min(0.002, width / 4);
  function shoot(distance) {
    const origin = mid.clone().addScaledVector(dir, distance);
    const ray = new Ray(origin.setY(100), new Vector3(0, -1, 0));
    const hits = [];
    for (const [i, tri] of planes.entries()) {
      const hit = ray.intersectTriangle(...tri, true, new Vector3());
      if (hit) hits.push({ i, dy: hit.y - mid.y });
    }
    return { hits, high: hits.some(h => h.dy > 0) };
  }
  const fixed = shoot(0.002 * normal.length()), local = shoot(step), closer = shoot(step / 2);
  const expected = sign < 0;
  const consistent = !collinear && step / 2 > eps && [local, closer].every(s => s.high === expected &&
    s.hits.length <= 1 && s.hits.every(h => Math.abs(h.dy) > eps));
  return { sign, collinear, width: Number.isFinite(width) ? width : null, step, fixed, local, closer, consistent };
}
