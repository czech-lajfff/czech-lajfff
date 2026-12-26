import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { parkingDirection } from '../../src/roads/parkingDirection';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Offences } from '../../src/roads/Offences';
import { decodeRoads, encodeRoads, EDGE } from '../../src/data/roadCodec.mjs';

it('Václavské náměstí – přímý rozjezd ze stání vede po jednosměrce', () => {
  const cars = decodeTile(readFileSync('public/data/world/t_0_1.bin')).cars!;
  const i = cars.findIndex((x, i) => i % 3 === 0 && Math.hypot(x - 360.1, cars[i + 1] - 591) < .1);
  expect(i).toBeGreaterThanOrEqual(0);
  const x = cars[i], z = cars[i + 1], g = new RoadGraph(readRoads());
  const h = parkingDirection(g, x, z, cars[i + 2]);
  const s = (d: number) => g.nearest(x + d * Math.sin(h), z + d * Math.cos(h), null, 18, e => e === 86871)!.s;
  expect(g.allowed(86871, true, 'car')).toBe(true);
  expect(s(3)).toBeGreaterThan(s(0));
  expect(parkingDirection(g, x, z, h)).toBe(h);
});

const graph = new RoadGraph(decodeRoads(encodeRoads({
  nodes: [-30,30].map(x => ({ x, z: 0, flags: 0 })), names: [],
  ways: [{ speed: 30, id: 1, cls: 0, lanes: 1, w: 6, flags: 0, surf: 0, name: -1 }],
  edges: [{ a: 0, b: 1, way: 0, shape: [], flags: EDGE.CAR_F }],
})));

it('pomalý výjezd chrání jen prvních šest metrů, další protisměr už se počítá', () => {
  const o = new Offences(() => ({ y: 0, bridge: false }));
  const v = { kind: 'car', pos: { x: 0, z: 0, y: 0 }, speed: 3, slot: 'stání', home: { x: 0, z: 0 } };
  const drive = (i: number) => {
    v.pos.x = -.3 * i;
    o.update(.1, i / 10, graph, v as never, () => {});
  };
  for (let i = 0; i < 17; i++) drive(i);
  expect(o.records).toHaveLength(0);
  for (let i = 17; i < 24; i++) drive(i);
  expect(o.records.map(r => r.kind)).toEqual(['wrongWay']);
  o.update(.1, 3, graph, null, () => {});
  drive(0); drive(1);
  expect(o.records).toHaveLength(2);
});

it('kolmé místo si ponechá směr', () => {
  expect(parkingDirection(graph, 0, 3, 0)).toBe(0);
});
