import type { RoadGraphData } from '../data/roadCodec.mjs';
import type { TileData } from '../data/types';

// Osy z OSM vůči průčelím v dlaždicích (metry). Společné uzly přesouváme
// i na navazujících chodnících, jinak by se rozešel graf s kresbou ulice.
const shifts = [
  // Konec vozovky Templové před rohem V Templu. Dál vede jen pěší průchod.
  [324.8, -2.8, 324, -6.5],
  [325.5, -0.2, 324.5, -4.9],
  // Lodecká mezi domy až k průjezdu. Zachovat pořadí uzlů příčné pěší cesty.
  [818.2, -476.1, 817.8, -477.25],
  [824.6, -478.5, 824, -480.1],
  [824.1, -479.8, 823.8, -480.6],
  [837.9, -483.5, 837.5, -484.6],
  [846.8, -486.5, 845.85, -487.38],
];
const ways = new Set([215492982, 1446593365, 1377078513, 284770819, 30066191, 1285476809, 1285476810, 1183628308]);
const shift = (x: number, z: number) => shifts.find(([a, b]) => Math.abs(x - a) < 0.05 && Math.abs(z - b) < 0.05);

export function fitNarrowTile({ tx, tz, roads, cars }: Pick<TileData, 'tx' | 'tz' | 'roads' | 'cars'>) {
  if (!(tx === 0 && (tz === 0 || tz === -1) || tx === 1 && tz === -1)) return;
  // Stání v Templové počítala původní osa. Mezi zaparkovanými auty
  // musí zůstat oba pruhy volné i pro příď a záď při rozjezdu od osy.
  if (tx === 0 && tz === -1 && cars) for (let i = 0; i < cars.length; i += 3) {
    const x = cars[i], z = cars[i + 1];
    if (Math.hypot(x - 323.8, z + 17.9) < 0.05) { cars[i] = 324.6; cars[i + 1] = -18.1; }
    if (Math.hypot(x - 319.9, z + 10.8) < 0.05) { cars[i] = 319.3; cars[i + 1] = -10.65; }
  }
  for (const { id, p } of roads) if (ways.has(id)) {
    for (let k = 0; k < p.length; k += 2) {
      const to = shift(p[k], p[k + 1]);
      if (to) { p[k] = to[2]; p[k + 1] = to[3]; }
    }
  }
}

export function fitNarrowGraph({ nodes, edges, shape, ways: w }: RoadGraphData) {
  for (let e = 0; e < edges.a.length; e++) {
    if (!ways.has(w.id[edges.way[e]])) continue;
    for (const n of [edges.a[e], edges.b[e]]) {
      const to = shift(nodes.x[n], nodes.z[n]);
      if (to) { nodes.x[n] = to[2]; nodes.z[n] = to[3]; }
    }
    let x = nodes.x[edges.a[e]], z = nodes.z[edges.a[e]], len = 0;
    for (let k = 2 * edges.shapeStart[e]; k < 2 * edges.shapeStart[e + 1]; k += 2) {
      const to = shift(shape[k], shape[k + 1]);
      if (to) { shape[k] = to[2]; shape[k + 1] = to[3]; }
      len += Math.hypot(shape[k] - x, shape[k + 1] - z);
      x = shape[k]; z = shape[k + 1];
    }
    edges.len[e] = len + Math.hypot(nodes.x[edges.b[e]] - x, nodes.z[edges.b[e]] - z);
  }
}
