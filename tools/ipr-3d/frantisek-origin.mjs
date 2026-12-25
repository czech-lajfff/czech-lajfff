// Nezávislé měření průmětů. Jedna vrstva = jeden PolygonZ (parita
// všech prstenců), po triangulaci jeden trojúhelník, nikoli jeden záznam.
import assert from 'node:assert/strict';
import { cross, inRing, ringArea } from './geometry.mjs';

const equal = (p, q) => p.every((v, i) => v === q[i]);
export const project = points => points.map(([x, , z]) => [x, z]);

// Hrany orientujeme ve směru průchodu, aby sdílená hrana měla stejný výpočet.
function edges(layers, axis) {
  return layers.flatMap(layer => layer.rings.flatMap(ring => {
    assert.ok(ring.length >= 3 && ring.every(p => p.length === 2 && p.every(Number.isFinite)));
    const uv = ring.map(p => [p[axis], p[1 - axis]]);
    return uv.flatMap(([x, y], i) => {
      let [u, v] = uv[(i + 1) % uv.length];
      if (x === u) return [];
      if (x > u) [x, y, u, v] = [u, v, x, y];
      return [{ x, y, u, v, layer, at: t => y + (v - y) * ((t - x) / (u - x)) }];
    });
  })).sort((a, b) => a.x - b.x);
}

// Mezi dvěma událostmi jsou pořadí hran i množiny vrstev konstantní,
// výška pásu je lineární. Plochu tedy určuje jediný řez přesně uprostřed.
function breaks(lines) {
  const cuts = new Set(lines.flatMap(e => [e.x, e.u]));
  for (const [i, a] of lines.entries()) {
    for (let j = i + 1; j < lines.length && lines[j].x < a.u; j++) {
      const b = lines[j], l = b.x, r = Math.min(a.u, b.u);
      const d = a.at(l) - b.at(l), e = a.at(r) - b.at(r);
      if (d * e < 0) cuts.add(l + (r - l) * d / (d - e));
    }
  }
  return [...cuts].sort((a, b) => a - b);
}

function sweep(outline, before, after, axis) {
  const layers = (items, group) => items.map(item => ({
    ...item, group, rings: item.rings ?? [project(item.points)],
  }));
  const lines = edges([...layers(outline.map(r => ({ rings: [r] })), 0),
    ...layers(before, 1), ...layers(after, 2)], axis);
  const cuts = breaks(lines);
  const histogram = {}, overlaps = new Map();
  let shift;
  const totals = { missing: 0, covered: 0, multiple: 0, excess: 0, inHoles: 0, outside: 0,
    newMultiple: 0, keptMultiple: 0, lostMultiple: 0, gained: 0, lost: 0, changedCount: 0 };
  for (let j = 1; j < cuts.length; j++) {
    const l = cuts[j - 1], r = cuts[j], x = (l + r) / 2;
    const active = lines.filter(e => e.x <= l && e.u >= r)
      .map(e => ({ y: e.at(x), layer: e.layer })).sort((a, b) => a.y - b.y);
    const sets = [new Set(), new Set(), new Set()];
    const [bounds, old, current] = sets;
    let last = 0;
    for (const { y, layer } of active) {
      const area = (y - last) * (r - l), n = current.size, m = old.size;
      if (bounds.size === 1 && area > 0) {
        histogram[n] = (histogram[n] ?? 0) + area;
        totals[n ? 'covered' : 'missing'] += area;
        if (!m && n) totals.gained += area;
        if (m && !n) totals.lost += area;
        if (m !== n) totals.changedCount += area;
        // Svědek posunu i tam, kde zůstalo právě jedno pokrytí.
        // Výběr ze středů buněk, nikoli odhad globálního maxima.
        if (!axis && m === 1 && n === 1 && area > 1e-8) {
          const [a] = old, [b] = current;
          if (a.points && b.points && a.points !== b.points) {
            const xz = [x, (last + y) / 2], from = height(a.points, xz), to = height(b.points, xz);
            const delta = Math.abs(from - to);
            if (delta > (shift?.delta ?? 1e-8)) shift = { xz, from, to, delta, ids: [a.id, b.id] };
          }
        }
        if (m > 1 && n <= 1) totals.lostMultiple += area;
        if (n > 1) {
          totals.multiple += area;
          totals.excess += area * (n - 1);
          totals[m > 1 ? 'keptMultiple' : 'newMultiple'] += area;
          const ids = [...current].map(p => p.id).sort();
          const key = ids.join('/');
          if (!overlaps.has(key)) overlaps.set(key, { ids, area: 0, maxCell: 0 });
          const item = overlaps.get(key);
          item.area += area;
          if (item.maxCell < area) {
            item.maxCell = area;
            const mid = (last + y) / 2;
            item.xz = axis ? [mid, x] : [x, mid];
            item.heights = [...current].filter(t => t.points).map(t => [t.id, height(t.points, item.xz)]);
          }
        }
      } else if (n && area > 0) totals[bounds.size ? 'inHoles' : 'outside'] += area;
      last = y;
      const set = sets[layer.group];
      if (!set.delete(layer)) set.add(layer);
    }
    assert.ok(sets.every(s => !s.size));
  }
  return { totals, histogram, shift, overlaps: [...overlaps.values()].sort((a, b) => b.area - a.area) };
}

function height(points, [x, z]) {
  const [nx, ny, nz] = cross(points), [a, b, c] = points[0];
  return b - (nx * (x - a) + nz * (z - c)) / ny;
}

/** Porovnání na společném dělení, nikoli rozdíl dvou součtů.
 * Obrys je vnější prstenec a disjunktní vnitřní otvory OSM. */
export function compareLayers(outline, before, after) {
  const a = sweep(outline, before, after, 0), b = sweep(outline, before, after, 1);
  const close = (u, v) => assert.ok(Math.abs(u - v) < 1e-8, 'Nesouhlas ploch v řezech.');
  close(a.totals.missing + a.totals.covered,
    outline.reduce((s, r, i) => s + (i ? -1 : 1) * Math.abs(ringArea(r)), 0));
  for (const k in a.totals) close(a.totals[k], b.totals[k]);
  for (const k of new Set([...Object.keys(a.histogram), ...Object.keys(b.histogram)])) {
    close(a.histogram[k] ?? 0, b.histogram[k] ?? 0);
  }
  // Ověřit i přiřazení ploch ke kombinacím, ne jen výsledný součet.
  const groups = new Map(b.overlaps.map(o => [o.ids.join('/'), o.area]));
  for (const o of a.overlaps) {
    const key = o.ids.join('/');
    close(o.area, groups.get(key) ?? 0);
    groups.delete(key);
  }
  for (const area of groups.values()) close(area, 0);
  return { ...a.totals, shift: a.shift, histogram: a.histogram, overlaps: a.overlaps.filter(o => o.area >= 1e-10) };
}

// Úseky trojúhelníků na řezu z = konst. s oddělenými jednostrannými
// limitami. Trojúhelník protínající řez poskytne obě strany.
export function section(outline, triangles, z) {
  const cuts = new Set(), spans = [];
  for (const ring of outline) for (const [i, [x, v]] of ring.entries()) {
    const [u, w] = ring[(i + 1) % ring.length];
    if (v === z) cuts.add(x);
    if ((v - z) * (w - z) < 0) cuts.add(x + (u - x) * ((z - v) / (w - v)));
  }
  for (const { points, id } of triangles) {
    const xs = [];
    for (const [i, [x, , v]] of points.entries()) {
      const [u, , w] = points[(i + 1) % 3];
      if (v === z) xs.push(x);
      if ((v - z) * (w - z) < 0) xs.push(x + (u - x) * ((z - v) / (w - v)));
    }
    if (xs.length !== 2 || xs[0] === xs[1]) continue;
    const [l, r] = xs.sort((a, b) => a - b);
    cuts.add(l); cuts.add(r);
    spans.push({ l, r, points, id });
  }
  const ends = [...cuts].sort((a, b) => a - b), intervals = [];
  let ambiguous = 0, max = null;
  for (let i = 1; i < ends.length; i++) {
    const l = ends[i - 1], r = ends[i], mid = [(l + r) / 2, z];
    if (!inRing(mid, outline[0]) || outline.slice(1).some(h => inRing(mid, h))) continue;
    const side = sign => spans.filter(s => s.l <= l && s.r >= r && s.points.some(p => (p[2] - z) * sign > 0));
    const a = side(-1), b = side(1);
    if (a.length !== 1 || b.length !== 1) { ambiguous += r - l; continue; }
    const endsAt = t => [height(t.points, [l, z]), height(t.points, [r, z])];
    const north = endsAt(a[0]), south = endsAt(b[0]);
    const mm = north.map((v, j) => 1000 * (v - south[j]));
    max = Math.max(max ?? 0, ...mm.map(Math.abs));
    intervals.push({ l, r, ids: [a[0].id, b[0].id], north, south, mm });
  }
  return { max, ambiguous, intervals };
}

// Pokus jen v paměti: když po zaokrouhlení zanikne jedna polovina
// čtyřúhelníku, vyzkoušet druhou úhlopříčku. Žádné nové vrcholy.
// Souřadnice v celočíselných jednotkách IPR3.
export function alternateFan([a, b, ...rest]) {
  if (!a || !b || rest.length || !equal(a[0], b[0]) || !equal(a[2], b[1])) return null;
  const alt = [[a[1], a[2], b[2]], [a[1], b[2], a[0]]];
  if (alt.some(t => Math.abs(cross(t)[1]) < 2)) return null;
  const sign = t => Math.sign(cross(t)[1]);
  if (sign(a) * sign(b) !== 0 || sign(alt[0]) !== sign(alt[1]) ||
      sign(alt[0]) !== (sign(a) || sign(b))) return null;
  return alt;
}

// Záporný ny zde odpovídá původní orientaci ploch Strecha. Měníme
// výhradně dvojici se společnou protisměrnou hranou téhož záznamu a dílu.
// Body po dekódování porovnáváme přesně, nikoli podle blízkosti v x/z.
export function unfold(faces) {
  const result = faces.slice(), swaps = [];
  // Jeden obrat může zpřístupnit protější vrchol dalšímu.
  // Každý úspěch zmenší počet obrácených trojúhelníků právě o jeden.
  for (let i = 0; i < result.length; i++) {
    const a = result[i];
    if (!a.flipped || a.kind !== 1 || a.record == null || a.tile == null || cross(a.points)[1] <= 0) continue;
    search: for (const [j, b] of result.entries()) {
      if (b.kind !== 1 || b.record !== a.record || b.tile !== a.tile || cross(b.points)[1] > -0.02) continue;
      for (const [k, p] of a.points.entries()) {
        const q = a.points[(k + 1) % 3], r = a.points[(k + 2) % 3];
        const m = b.points.findIndex((v, n) => equal(q, v) && equal(p, b.points[(n + 1) % 3]));
        if (m < 0) continue;
        const s = b.points[(m + 2) % 3];
        const first = [r, p, s], second = [s, q, r];
        if (cross(first)[1] > -0.02 || cross(second)[1] > -0.02) continue;
        result[i] = { ...a, points: first };
        result[j] = { ...b, points: second };
        swaps.push({ ids: [a.id, b.id], old: [p, q], diagonal: [r, s] });
        i = -1;
        break search;
      }
    }
  }
  return { result, swaps };
}
