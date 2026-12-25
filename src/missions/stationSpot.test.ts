import { expect, it } from 'vitest';
import type { RoadGraph } from '../roads/RoadGraph';
import { EDGE, ROAD_CLASSES, WAY } from '../data/roadCodec.mjs';
import { hedgeNear, lotAt, stationSpot, yardGround, type Lot } from './stationSpot';

/** ulice podél osy x (z = 0), stanice stojí za z = 20 a vchod má na z = 19 */
const graph = {
  adjStart: [0, 1, 2], adjEdge: [0, 0],
  d: { nodes: { x: [-200, 200], z: [0, 0], flags: [0, 0] }, edges: { way: [0], flags: [EDGE.CAR_F | EDGE.CAR_B] }, ways: { cls: [ROAD_CLASSES.indexOf('residential')], w: [7], flags: [0] } },
  edgesNear: () => [0], forEachSeg: (_: number, fn: (...p: number[]) => void) => fn(-200, 0, 200, 0, 0),
} as unknown as RoadGraph;
const ground = { groundAt: () => ({ y: 0, water: false }), resolve: () => ({ hit: false }), inside: (_: number, z: number) => z > 20 };
const site = { door: [0, 19] as const, drive: { x: 0, z: 0 } }, truck = { length: 6.8, width: 2.1 };
const slots = [{ x: 40, z: 3, h: Math.PI / 2 }, { x: -30, z: 3, h: Math.PI / 2 }];
const spot = (lot: Lot = () => null, offTracks = (_: { x: number; z: number }) => true, cars = slots, free = () => true) => stationSpot(site, truck, graph, ground, cars, free, offTracks, lot);

it('vůz stojí u vrat mimo vozovku a před domem', () => {
  const s = spot()!;
  expect(s.z).toBeGreaterThan(4.8);
  expect(s.z).toBeLessThan(19);
  expect(Math.hypot(s.x, s.z - 19)).toBeLessThan(15);
});

it('na zeleň a na koleje nepatří, zbývá nejbližší parkovací stání', () => {
  expect(spot(() => 'green')).toEqual(slots[1]);
  expect(spot(undefined, () => false)).toEqual(slots[1]);
  expect(spot(() => 'green', undefined, slots, () => false)).toBeNull();
});

it('parkoviště má přednost před bližší plochou', () => {
  const s = spot(p => p.x > 15 ? 'parking' : null)!;
  expect(s.x).toBeGreaterThan(15);
});

it('zaparkovaná auta nesmí zavřít výjezd', () => {
  const row = Array.from({ length: 33 }, (_, i) => ({ x: (i - 16) * 5, z: 5, h: Math.PI / 2 }));
  expect(row).toContainEqual(spot(undefined, undefined, row));
});

it('podklad: parkoviště přebije zeleň, průmyslový areál nevadí', () => {
  const p = [-5, -5, 5, -5, 5, 5, -5, 5], area = (k: string) => ({ id: 1, k, p }) as never;
  expect(lotAt([area('grass'), area('parking')], { x: 0, z: 0 })).toBe('parking');
  expect(lotAt([area('grass')], { x: 0, z: 0 })).toBe('green');
  expect(lotAt([area('industrial')], { x: 0, z: 0 })).toBeNull();
  expect(lotAt([area('grass')], { x: 9, z: 0 })).toBeNull();
});

it('do živého plotu ani skrz něj vůz nejede', () => {
  const hedge = [-40, 10, 40, 10, 1.2, 0];
  expect(hedgeNear(hedge, { x: 0, z: 10.5 })).toBe(true);
  expect(hedgeNear(hedge, { x: 0, z: 12 })).toBe(false);
  expect(slots).toContainEqual(spot(undefined, p => !hedgeNear(hedge, p)));
});

it('přes chodník vůz stojí, jen když u obrubníku poblízku není místo', () => {
  const at = (flags: number, door: readonly [number, number], cars = slots) => stationSpot({ ...site, door }, truck,
    { ...graph, d: { ...graph.d, ways: { ...graph.d.ways, flags: [flags] } } } as unknown as RoadGraph,
    { ...ground, inside: (_, z) => z > door[1] + 1 }, cars, () => true, () => true, () => null)!;
  // chodník končí 5,7 m od osy ulice
  expect(at(WAY.SIDEWALK_R, [0, 19]).z).toBeGreaterThan(5.7 + truck.width / 2);
  // mezi chodníkem a domem se vůz nevejde
  expect(at(WAY.SIDEWALK_R, [0, 7.5])).toEqual(slots[1]);
  expect(at(WAY.SIDEWALK_L, [0, 7.5])).not.toEqual(slots[1]);
  const over = at(WAY.SIDEWALK_R, [0, 7.5], []);
  expect(over.z).toBeLessThan(7.5);
});

it('dlouhý vůz má za zádí 14 m volna, když se tam na ploše vejde', () => {
  const deepGround = { ...ground, inside: (_: number, z: number) => z > 40 };
  const s = stationSpot({ door: [0, 36], drive: { x: 0, z: 0 } }, truck, graph, deepGround, [], () => true, () => true, () => null)!;
  const back = truck.length / 2 + 14;
  expect(s.z - Math.cos(s.h) * back).toBeLessThan(40);
  expect(Math.cos(s.h)).toBeCloseTo(-1);
});

it('vůz stojí radši čelem k ulici než podél ní, když se tam vejde', () => {
  const deep = stationSpot({ ...site, door: [0, 19] }, truck, graph, ground, slots, () => true, () => true, () => null)!;
  // ulice je na severu od stanice
  expect(Math.cos(deep.h)).toBeCloseTo(-1);
  // na mělké ploše zbývá stání podél ulice
  const shallow = stationSpot({ ...site, door: [0, 9] }, truck, graph, { ...ground, inside: (_, z) => z > 10 }, slots, () => true, () => true, () => null)!;
  expect(Math.abs(Math.sin(shallow.h))).toBeCloseTo(1);
});

it('výběr okolí stanice odpoví na každý bod stejně jako celá dlaždice', () => {
  const box = (k: string, x: number, z: number, r: number) => ({ id: 1, k, p: [x - r, z - r, x + r, z - r, x + r, z + r, x - r, z + r] }) as never;
  const tile = { areas: [box('grass', 10, 10, 15), box('parking', 20, 5, 6), box('forest', 70, 0, 12), box('grass', 300, 300, 40)], hedges: [-20, -10, 20, -10, 1.2, 0, 200, 200, 240, 200, 1.2, 0] };
  const { lot, hedged } = yardGround([0, 0], p => p.x < -40 ? undefined : tile);
  for (let x = -60; x <= 60; x += 1.5) for (let z = -60; z <= 60; z += 1.5) if (Math.hypot(x, z) <= 60) {
    expect(lot({ x, z })).toBe(x < -40 ? null : lotAt(tile.areas, { x, z }));
    expect(hedged({ x, z })).toBe(x >= -40 && hedgeNear(tile.hedges, { x, z }));
  }
});
