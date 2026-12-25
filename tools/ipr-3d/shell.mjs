// U převisu nestačí porovnat průměty. Od základové desky vyžadujeme
// jedinou orientaci všech prstenců, každou hranu právě dvakrát.
import assert from 'node:assert/strict';
import { ringArea, triangulateFace } from './geometry.mjs';
import { iprToLocal } from './projection.mjs';

export function shellFaces({ id, shell, faces, datum }, expected) {
  assert(id === expected && shell.every(f => f.id === id));
  const parts = shell.filter(f => ['Stena', 'Strecha', 'Zakladova deska'].includes(f.type))
    .sort((a, b) => a.record - b.record);
  const feet = new Set(), edges = new Map(), reverse = new Map();
  for (const f of parts) {
    if (f.type === 'Zakladova deska') {
      reverse.set(f, ringArea(f.rings[0]) < 0);
      for (const p of f.rings.flat()) feet.add(p.join());
    }
    for (const ring of f.rings) ring.forEach((p, i) => {
      const a = p.join(), b = ring[(i + 1) % ring.length].join();
      assert(a !== b);
      const key = a < b ? a + '/' + b : b + '/' + a;
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push({ f, direction: a < b });
    });
  }
  const adjacent = new Map(parts.map(f => [f, []]));
  for (const pair of edges.values()) {
    const [a, b] = pair;
    assert(pair.length === 2 && a.f !== b.f);
    const flip = a.direction === b.direction;
    adjacent.get(a.f).push([b.f, flip]);
    adjacent.get(b.f).push([a.f, flip]);
  }
  for (const [f, back] of reverse) for (const [other, flip] of adjacent.get(f)) {
    if (reverse.has(other)) assert.equal(reverse.get(other), back !== flip);
    else reverse.set(other, back !== flip);
  }
  assert(reverse.size === parts.length && feet.size);
  const roof = [], sides = [];
  for (const f of parts) {
    const kind = f.type === 'Strecha' ? 1 : 2;
    const rings = f.rings.map(r => (reverse.get(f) ? [...r].reverse() : r).map(p => iprToLocal(p, datum)));
    // Obvod až k patě staví hra na svém obrysu. Zachovat všechny
    // měřené spojovací plochy nahoře včetně spodní strany přesahu.
    const bottom = new Set(f.rings.flat().filter(p => feet.has(p.join())).map(p => iprToLocal(p, datum).join()));
    for (const points of triangulateFace(rings)) {
      if (kind === 1) roof.push({ kind, points });
      else if (!points.some(p => bottom.has(p.join()))) sides.push({ kind, points });
    }
  }
  return [...roof, ...sides, ...faces.filter(f => f.kind === 2)];
}
