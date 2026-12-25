// Jen diagnostika. Dvojice a body LAZ začínají E,N; trojúhelníky pro clipTriangle mají E,H,N.
import { asPolygon, clipTriangle, cross } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';

export function pixel(rows, west, north, step, [e, n]) {
  const i = Math.floor((e - west) / step), j = Math.floor((north - n) / step);
  const height = rows[j]?.[i];
  if (!Number.isFinite(height) || height < 100 || height > 600) throw Error('Chybí výška pixelu.');
  return { center: [west + (i + .5) * step, north - (j + .5) * step], height };
}

// Uložený řez v místních metrech je nezávislý na tom, jak zde čteme zpět E,N,H.
// Samotná vratnost téže (třeba chybné) transformace jako kontrola nestačí.
export function checkAnchor(actual, expected) {
  if (actual.length !== 3 || expected.length !== 3 || !actual.every((v, i) =>
    Number.isFinite(v) && Math.abs(v - expected[i]) <= .001)) throw Error('Nesouhlas převodu E/N/Bpv.');
}

export function heightAt(triangles, [e, n]) {
  const hits = [];
  for (const [a, b, c] of triangles) {
    const det = cross([a, b, c])[1];
    if (Math.abs(det) < 1e-10) continue;
    const p = [e, 0, n];
    const u = cross([a, p, c])[1] / det, v = cross([a, b, p])[1] / det;
    if (Math.min(u, v, 1 - u - v) >= -1e-8) hits.push(a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]));
  }
  if (!hits.length || !hits.every(Number.isFinite) || Math.max(...hits) - Math.min(...hits) > .001) throw Error('Chybí jednoznačná deska.');
  return hits[0];
}

// Extrémy lineární funkce na průniku leží ve vrcholech, včetně nových na hraně buňky.
export function envelope(triangles, [e, n], pad = 0) {
  const r = .5 + pad, bounds = [e - r, n - r, e + r, n + r];
  const parts = triangles.flatMap(t => clipTriangle(t, bounds));
  const box = asPolygon([[e - r, n - r], [e + r, n - r], [e + r, n + r], [e - r, n + r]]);
  const { gap, overlap } = coverage(parts, box);
  const heights = parts.flat().map(p => p[1]);
  if (!heights.length) throw Error('Buňka mimo střechu.');
  return { min: Math.min(...heights), max: Math.max(...heights), gap, overlap,
    full: gap < 1e-6 && overlap < 1e-6 };
}

export function stats(values) {
  if (!values.length || !values.every(Number.isFinite)) throw Error('Chybějí platné vzorky.');
  const s = [...values].sort((a, b) => a - b), count = s.length;
  return { count, min: s[0], median: (s[(count - 1) >> 1] + s[count >> 1]) / 2, max: s.at(-1) };
}

export function inBox([e, n], [west, south, east, north]) {
  return west <= e && e < east && south < n && n <= north;
}

// Pro přesně zarovnanou metrovou buňku požadujeme všech 5 × 5 bodů DMP OK.
// Velká mezera mezi sousedními kótami varuje i tehdy, je-li nahoře jediný bod.
export function sampleCell(points, [e, n]) {
  const sites = new Set(), values = [];
  let highest;
  for (const [x, y, z] of points.filter(p => inBox(p, [e - .5, n - .5, e + .5, n + .5]))) {
    const i = (x - e) * 5, j = (y - n) * 5;
    if (Math.abs(i - Math.round(i)) > 1e-6 || Math.abs(j - Math.round(j)) > 1e-6) {
      throw Error('Posunutá síť DMP OK.');
    }
    if (!Number.isFinite(z) || z < 100 || z > 600) throw Error('Neplatná výška DMP OK.');
    if (!highest || z > highest[2]) highest = [x, y, z];
    sites.add(Math.round(i) + ',' + Math.round(j));
    values.push(z);
  }
  if (values.length !== 25 || sites.size !== 25) throw Error('Neúplná síť DMP OK.');
  values.sort((a, b) => a - b);
  const gaps = values.slice(1).map((v, i) => v - values[i]);
  const jump = Math.max(...gaps), split = gaps.indexOf(jump) + 1;
  return { ...stats(values), highest, jump, bands: jump > 1 ? [stats(values.slice(0, split)), stats(values.slice(split))] : null };
}

// Nejbližší bod sítě 0,2 m; nepřeskakovat díry ani nevybírat souseda podle výšky.
export function compareEpochs(laser, ok, triangles, box) {
  const pairs = laser.filter(p => inBox(p, box)).map(p => {
    const [e, n, h] = p;
    if (!Number.isFinite(h) || h < 100 || h > 600) throw Error('Neplatná výška 1G.');
    const x = (Math.floor(e * 5) + .5) / 5, y = (Math.floor(n * 5) + .5) / 5;
    const q = ok.find(([a, b]) => a === x && b === y);
    if (!q) throw Error('Chybí protějšek v DMP OK.');
    // Dolní mez při posunu nejbližšího vzorku o dva kroky v každé ose.
    const shiftedMin = sampleCell(ok, [x, y]).min - h;
    return { en: [e, n], shiftedMin, distance: Math.hypot(x - e, y - n), change: q[2] - h,
      oldDelta: h - heightAt(triangles, p), newDelta: q[2] - heightAt(triangles, q) };
  });
  const summary = key => stats(pairs.map(p => p[key]));
  return { box, distance: summary('distance'), change: summary('change'), shiftedMin: summary('shiftedMin'),
    oldDelta: summary('oldDelta'), newDelta: summary('newDelta'), pairs };
}
