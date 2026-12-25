// Část #550. Řezy OSM 28702005; žádné výšky pro hru. Viz docs/IPR-KAMPA-SEVER.md.
import assert from 'node:assert/strict';
import { toLocal } from '../lib/proj.mjs';
import { inRing } from './geometry.mjs';
import { krovakToWgs } from './projection.mjs';

export const local = ([e, n]) => toLocal(...krovakToWgs(e, n));

// Staničení jako v #593. Na A a B platí směr mostu; na předpolí příslušný úsek cesty.
export function route(roads) {
  function points(id) {
    const { p } = roads.find(r => r.id === id);
    return Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  }
  const bridge = points(28702005);
  assert.equal(bridge.length, 2);
  const before = points(286250086), after = points(28702004), last = points(1150751895);
  assert.deepEqual(before.at(-1), bridge[0]);
  assert.deepEqual(after[0], bridge[1]);
  assert.deepEqual(after.at(-1), last[0]);
  const path = [...before.slice(0, -1), ...bridge, ...after.slice(1), ...last.slice(1)];
  const legs = path.slice(1).map(([x, z], i) => {
    const [a, b] = path[i], length = Math.hypot(x - a, z - b);
    assert.ok(length > 0);
    return { a, b, length, u: (x - a) / length, v: (z - b) / length };
  });
  const deck = legs[before.length - 1];
  let start = -legs.slice(0, before.length - 1).reduce((sum, l) => sum + l.length, 0);
  for (const leg of legs) {
    leg.start = start;
    start += leg.length;
  }
  function frame(s) {
    const leg = s >= 0 && s <= deck.length ? deck : legs.find(l => l.start <= s && s <= l.start + l.length);
    assert.ok(leg, 'Mimo trasu');
    const { a, b, u, v } = leg;
    const x = a + u * (s - leg.start), z = b + v * (s - leg.start);
    return {
      at: n => [x - v * n, z + u * n],
      relative: ([px, pz]) => ({ ds: u * (px - x) + v * (pz - z), n: u * (pz - z) - v * (px - x) }),
    };
  }
  return { length: deck.length, frame };
}

// První skutečný výstup z plochy na každou stranu včetně vnitřních prstenců.
// Průnik jen v XY. Z ponechat výhradně u původních vrcholů, nikdy u průniku.
export function borders(rings, frame) {
  const hits = [];
  for (const ring of rings) {
    assert.deepEqual(ring[0], ring.at(-1));
    const points = ring.map(p => frame.relative(local(p)));
    for (let i = 1; i < ring.length; i++) {
      const a = points[i - 1], b = points[i];
      if ((a.ds > 0) === (b.ds > 0)) continue;
      const t = a.ds / (a.ds - b.ds);
      const n = a.n + (b.n - a.n) * t;
      const xy = ring[i - 1].slice(0, 2).map((v, j) => v + (ring[i][j] - v) * t);
      hits.push({ n, xy, vertices: [ring[i - 1], ring[i]] });
    }
  }
  const left = hits.filter(p => p.n < 0).sort((a, b) => b.n - a.n);
  const right = hits.filter(p => p.n > 0).sort((a, b) => a.n - b.n);
  if (left.length % 2 !== 1 || right.length % 2 !== 1) return null;
  return { left: left[0], right: right[0], width: right[0].n - left[0].n };
}

// Ani buňku DSM se středem uvnitř nepřijmout, může-li zasáhnout obrubu.
// Konzervativní opisná kružnice, vzdálenosti v nativním EPSG:5514.
export function inside(xy, rings, radius = 0) {
  if (rings.filter(r => inRing(xy, r)).length % 2 !== 1) return false;
  const [x, y] = xy;
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = ring[i - 1], dx = ring[i][0] - a, dy = ring[i][1] - b;
      const t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(x - a - t * dx, y - b - t * dy) <= radius) return false;
    }
  }
  return true;
}

// 1G nemá v tomto výřezu třídu 17. Třídu 6 vykazujeme jako samostatnou
// nepřímou kontrolu nad půdorysem, nikoli jako klasifikované odrazy vozovky.
export function select(points, rings, deck) {
  return points.filter(({ xy, h, source, cls, synthetic, withheld }) => {
    if (!Number.isFinite(h) || h <= 0 || synthetic || withheld) return false;
    if (source === 'ok' && cls !== (deck ? 17 : 2)) return false;
    if (source === 'laser' && cls !== (deck ? 6 : 2)) return false;
    assert.ok(['laser', 'ok', 'dsm'].includes(source));
    return inside(xy, rings, source === 'dsm' ? Math.SQRT1_2 : 0);
  });
}

// Nejbližší skutečný vzorek a rozsah, nikoliv průměr ani odhad v cíli.
export function observations(points, xy) {
  if (!points.length) return null;
  const distance = p => Math.hypot(p.xy[0] - xy[0], p.xy[1] - xy[1]);
  const p = points.reduce((a, b) => distance(a) <= distance(b) ? a : b);
  const heights = points.map(q => q.h);
  return { count: points.length, min: Math.min(...heights), max: Math.max(...heights),
    nearest: { xy: p.xy, h: p.h, distance: distance(p) } };
}
