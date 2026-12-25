// Pouze offline hypotéza pro #550. Bpv v metrech, pořadí [x, H, z].
// Původ a omezení: docs/IPR-PORICI-PROFIL.md. Žádné čtení volitelného IPR3.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Triangle, Vector3 } from 'three';
import { inRing, ringArea, triangulateFace } from './geometry.mjs';
import { iprToLocal } from './projection.mjs';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
// © přispěvatelé OpenStreetMap, ODbL 1.0: otisk celého dekódovaného záznamu
// včetně počátku a směru prstence, výšky a otvoru. ID_BUD viz výběr #617.
const bindings = [
  [433226393, 77169, '88a3a82e32e4ff5bc1e7fc225c151473f81310b8519929d744037b55cfdcc6d6'],
  [176619072, 77288, '2bfb09e0e60a5fd900614a36c255896f1d13b0c7bcd66eb13918a41520793559'],
  [2360967, 77367, '39a658d7a2ae858c07251b0579703fd840bdc2b64eb3028f0e98397f8e6e0529'],
];

export function bindOutlines(infos, selection) {
  return bindings.map(([id, iprId, hash]) => {
    const found = infos.filter(b => b.rec.id === id);
    assert.equal(found.length, 1, 'Chybí dům nebo se změnilo členění: ' + id);
    const [info] = found, { rec, base, passage, arcades } = info;
    assert.deepEqual(selection.filter(b => b.id === id).map(b => b.iprId), [iprId], 'Jiná vazba IPR');
    assert.ok(!passage && !arcades?.length && Number.isFinite(base), 'Průchod, podloubí nebo chybějící pata');
    assert.ok(ringArea(ring(rec.p)) > 0 && !rec.holes?.some(p => ringArea(ring(p)) >= 0), 'Jiný směr obrysu');
    assert.equal(sha(JSON.stringify(rec)), hash, 'Jiný obrys nebo vlastnosti domu: ' + id);
    return { info, iprId };
  });
}

// Kolmý průmět na společnou přímku. s roste od ulice k severu, d na východ.
export function axis([x, z], [u, v]) {
  const length = Math.hypot(u - x, v - z), dx = (u - x) / length, dz = (v - z) / length;
  assert.ok(length > 0);
  return {
    length,
    at: (s, d = 0) => [x + s * dx - d * dz, z + s * dz + d * dx],
    project: (a, b) => [(a - x) * dx + (b - z) * dz, (b - z) * dx - (a - x) * dz],
  };
}

// Strop pouze v zadaném půdorysu. Nad společnou hranou dvou dílů
// platí vyšší líc; nikdy maximum za celý dům. Odstup > 0 = extrapolace.
export function surface(rings, triangles) {
  assert.ok(triangles.length && rings.length, 'Chybí povrch');
  const planes = triangles.map(points => {
    assert.ok(points.length === 3 && points.every(p => p.length === 3 && p.every(Number.isFinite)), 'Neplatná kóta');
    const plane = new Triangle(...points.map(([x, , z]) => new Vector3(x, 0, z)));
    return { plane, heights: new Vector3(...points.map(p => p[1])) };
  }).filter(({ plane }) => plane.getArea() > 1e-6);
  assert.ok(planes.length, 'Chybí nosné plochy');
  const edges = rings.flatMap(r => r.map((p, i) => axis(p, r[(i + 1) % r.length])));
  return (x, z) => {
    assert.ok(Number.isFinite(x) && Number.isFinite(z), 'Neplatná poloha');
    const boundary = edges.some(line => {
      const [s, d] = line.project(x, z);
      return Math.abs(d) < 1e-8 && s >= -1e-8 && s <= line.length + 1e-8;
    });
    if (!boundary && (!inRing([x, z], rings[0]) || rings.slice(1).some(r => inRing([x, z], r)))) return null;
    const point = new Vector3(x, 0, z), near = new Vector3(), weights = new Vector3();
    let gap = Infinity, top = -Infinity;
    for (const { plane, heights } of planes) {
      plane.closestPointToPoint(point, near);
      const distance = point.distanceTo(near);
      if (distance > gap + 1e-8) continue;
      const h = plane.getBarycoord(near, weights).dot(heights);
      top = distance < gap - 1e-8 ? h : Math.max(top, h);
      gap = Math.min(gap, distance);
    }
    assert.ok(Number.isFinite(top) && gap < 1.5, 'Nepodložená část obrysu');
    return { top, gap };
  };
}

// Stěna s lineárním vrškem i spodkem. Nejprve oříznout na interval,
// v němž tělo (nebo paprsek) zasahuje stěnu, teprve pak hledat kontakt.
export function activeSpan({ a, b, lowA, lowB }, h, ray) {
  assert.ok([...a, ...b, lowA, lowB, h].every(Number.isFinite) && lowA <= a[1] && lowB <= b[1], 'Neplatná stěna');
  let lo = 0, hi = 1;
  function nonnegative(u, v) {
    if (u < 0 && v < 0) return false;
    if (u < 0) lo = Math.max(lo, u / (u - v));
    if (v < 0) hi = Math.min(hi, u / (u - v));
    return lo < hi;
  }
  const foot = ray ? h : h + .2, head = ray ? h : h + 1.8;
  if (!nonnegative(a[1] - foot, b[1] - foot) || !nonnegative(head - lowA, head - lowB)) return null;
  const lerp = (k, t) => a[k] + t * (b[k] - a[k]);
  return { ax: lerp(0, lo), az: lerp(2, lo), bx: lerp(0, hi), bz: lerp(2, hi) };
}

// Na 1063 zasahuje konec stupně do dvora OSM. Dělit i v otvorech,
// jinak by se uprostřed volného objemu objevil kus svislé překážky.
export function clipStep({ a, b, lowA, lowB }, rings) {
  const edge = axis([a[0], a[2]], [b[0], b[2]]);
  const cuts = [0, 1];
  for (const r of rings) {
    const points = r.map(p => edge.project(...p));
    for (const [j, [s, d]] of points.entries()) {
      const [u, v] = points[(j + 1) % points.length];
      if ((d > 0) === (v > 0)) continue;
      const t = (s + (u - s) * d / (d - v)) / edge.length;
      if (t > 0 && t < 1) cuts.push(t);
    }
  }
  cuts.sort((x, y) => x - y);
  const point = t => a.map((v, k) => v + t * (b[k] - v));
  const low = t => lowA + t * (lowB - lowA);
  const kept = [];
  for (let j = 1; j < cuts.length; ++j) {
    const x = cuts[j - 1], y = cuts[j];
    const mid = edge.at(edge.length * (x + y) / 2);
    if (y - x > 1e-8 && inRing(mid, rings[0]) && !rings.slice(1).some(r => inRing(mid, r))) {
      kept.push({ a: point(x), b: point(y), lowA: low(x), lowB: low(y) });
    }
  }
  return kept;
}

// Datový podklad © IPR Praha, CC BY 4.0. Bez Detail, bez dosazovacího
// pásu fitIprRoof. Obě strany styku přisunout zvlášť, nespojit jejich H.
export function trialProfile({ info, iprId }, raw, west, datum) {
  const faces = raw.filter(f => f.id === iprId);
  assert.ok(faces.length && faces.every(f => f.date === '200908'), 'Jiná revize IPR');
  function align([x, h, z]) {
    // Vnitřní konec schodu 1062: obrys OSM se od zdroje liší o 5 cm.
    if (iprId === 77288 && Math.hypot(x - info.rec.p[12], z - info.rec.p[13]) < .06)
      return [info.rec.p[12], h, info.rec.p[13]];
    const [s, d] = west.project(x, z);
    if (Math.abs(d) > .15 || s < -.4 || s > west.length) return [x, h, z];
    const [u, v] = west.at(s);
    return [u, h, v];
  }
  assert.equal(datum, 185.1, 'Jiná nula terénu');
  const roofs = faces.filter(f => f.type === 'Strecha').flatMap(f =>
    triangulateFace(f.rings.map(r => r.map(p => iprToLocal(p, 0)))));
  const triangles = roofs.map(t => t.map(align));
  const rings = [info.rec.p, ...info.rec.holes ?? []].map(ring);
  const at = surface(rings, triangles);
  const steps = faces.filter(f => f.type === 'Stena' && f.rings[0].every(p => p[2] > 195)).flatMap(f => {
    const ends = new Map();
    for (const p of f.rings[0]) {
      const [x, h, z] = align(iprToLocal(p, 0)), key = [x, z].join();
      if (!ends.has(key)) ends.set(key, { x, z, values: [] });
      ends.get(key).values.push(h);
    }
    assert.equal(ends.size, 2);
    const [[a, lowA], [b, lowB]] = [...ends.values()].map(({ x, z, values }) => {
      assert.equal(values.length, 2);
      return [[x, Math.max(...values), z], Math.min(...values)];
    });
    return clipStep({ a, b, lowA, lowB }, rings);
  });
  assert.equal(steps.length, ({ 77169: 0, 77288: 1, 77367: 2 })[iprId], 'Změna stupňů');
  // Offline lomená čára po nejvýše 10 cm, navíc uzly styků.
  // Jednostranné limity v uzlu stupně, žádná rampa mezi oběma výškami.
  const bottom = info.base + datum - 3;
  const edges = [];
  const vertices = [...triangles.flat(), ...steps.flatMap(({ a, b }) => [a, b])];
  for (const r of rings) for (const [i, p] of r.entries()) {
    const line = axis(p, r[(i + 1) % r.length]);
    const walls = [];
    edges.push(walls);
    const n = Math.ceil(line.length * 10);
    const cuts = Array.from({ length: n + 1 }, (_, j) => line.length * j / n);
    for (const [x, , z] of vertices) {
      const [s, d] = line.project(x, z);
      if (Math.abs(d) < 1e-7 && s > 0 && s < line.length) cuts.push(s);
    }
    cuts.sort((a, b) => a - b);
    const node = (s, side) => {
      const [x, z] = line.at(s);
      return [x, at(...line.at(s + side * 1e-7)).top, z];
    };
    for (let j = 1; j < cuts.length; ++j) {
      if (cuts[j] - cuts[j - 1] > 1e-7) walls.push({ a: node(cuts[j - 1], 1), b: node(cuts[j], -1), lowA: bottom, lowB: bottom });
    }
  }
  // Nesestavovat náhradu ze samostatných kolizních domečků.
  // Při resolve nesmí na pomocném uzlu vznikat další kruhový konec zdi.
  for (const step of steps) edges.push([step]);
  function segments(h, ray) {
    const spans = [];
    for (const edge of edges) {
      let last;
      for (const wall of edge) {
        const part = activeSpan(wall, h, ray);
        if (!part) continue;
        const top = Math.max(wall.a[1], wall.b[1]) - datum;
        if (last && Math.hypot(last.bx - part.ax, last.bz - part.az) < 1e-8) {
          last.bx = part.bx;
          last.bz = part.bz;
          last.top = Math.max(last.top, top);
        } else {
          last = { ...part, base: Math.min(wall.lowA, wall.lowB) - datum, top, id: info.rec.id };
          spans.push(last);
        }
      }
    }
    return spans;
  }
  return { at, steps, segments };
}

// Oba DMP měří povrch, nikoli identifikovanou hranu. Ani shoda
// mediánu proto nemůže dostat kótu do vydání. Rozpor se hlásí zvlášť.
export function evidenceIssues(samples) {
  assert.ok(samples.length, 'Chybí kontrolní měření');
  const issues = [];
  for (const { name, reference, stereo, laser } of samples) {
    if (!Number.isFinite(reference) || !stereo || !laser) issues.push([name, 'neúplné okolí']);
    // Právě jedna střední chyba produktu jako varovný práh,
    // nikoli mez přesnosti jednotlivého bodu či schválení kóty.
    for (const [source, stats] of [['1G', laser], ['OK', stereo]]) {
      if (!stats) continue;
      const { k, min, median, max } = stats;
      assert.ok(Number.isInteger(k) && k > 0 && [min, median, max].every(Number.isFinite)
        && min <= median && median <= max, 'Neplatný výřez ' + name);
      if (reference < min - .4 || reference > max + .4) issues.push([name, source, 'rozpor']);
      if (max - min > .8) issues.push([name, source, 'smíšené výšky']);
    }
    issues.push([name, 'chybí nezávislé zaměření konkrétní hrany']);
  }
  return issues;
}
