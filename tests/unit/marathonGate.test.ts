import { expect, it } from 'vitest';
import * as THREE from 'three';
import { FENCE, barrierGeometry, CLOTH, clothGeometry, crossLift, footingLift, GATE_FOOT, GATE_POST_X, gateParts, MAT, raceClock, raceMat } from '../../src/attractions/marathonGate';
import { Marathon } from '../../src/attractions/Marathon';
import type { Attractions } from '../../src/attractions/Attractions';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { readRoads } from '../../tools/lib/road-files.mjs';
import route from '../../src/data/marathonRoute.json';

const flat = () => 0;
const slope = (x: number, z: number) => 0.03 * x - 0.02 * z;
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const tris = (g: THREE.BufferGeometry) => (g.getIndex()?.count ?? g.getAttribute('position').count) / 3;

it('hodiny měří čas od výstřelu a před startem stojí na nule', () => {
  expect(raceClock(7.6)).toBe('0:00:00');
  expect(raceClock(8)).toBe('0:00:00');
  expect(raceClock((8 * 3600 + 1) / 3600)).toBe('0:00:01');
  expect(raceClock(10 + 6 / 60 + 36 / 3600)).toBe('2:06:36');
  // každá celá sekunda se ukáže právě jednou i přes zaokrouhlení desetinné hodiny
  for (let s = 0; s < 25_000; s += 7) expect(raceClock((8 * 3600 + s) / 3600).split(':').reduce((n, v) => n * 60 + +v, 0)).toBe(s);
});

it.each([false, true])('průchod bránou zůstane volný a paty se vejdou do vyhrazeného místa (Ultra: %s)', (fine) => {
  const { metal, matte } = gateParts(flat, fine);
  for (const g of [metal, matte]) {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = Math.abs(p.getX(i)), y = p.getY(i), z = Math.abs(p.getZ(i));
      expect(Number.isFinite(x + y + z)).toBe(true);
      if (y < 3 && y > 0.05) { expect(x).toBeGreaterThan(5.25); expect(x).toBeLessThan(6.75); expect(z).toBeLessThan(1.1); }
    }
  }
  expect(box(clothGeometry(fine)).min.y).toBeGreaterThan(3.4);
  expect(CLOTH.half).toBeLessThan(GATE_POST_X);
});

it('koberec pokrývá celou šířku mezi patami a drží se svažitého povrchu', () => {
  const g = raceMat(slope, true), b = box(g), p = g.getAttribute('position') as THREE.BufferAttribute;
  expect(b.max.x - b.min.x).toBeCloseTo((GATE_POST_X - GATE_FOOT - 0.06) * 2, 3);
  expect([b.min.z, b.max.z]).toEqual([expect.closeTo(MAT.from, 3), expect.closeTo(MAT.to, 3)]);
  let top = 0;
  for (let i = 0; i < p.count; i++) {
    const d = p.getY(i) - slope(p.getX(i), p.getZ(i));
    expect(d).toBeLessThan(0.035);
    if (d > 0) top++;
  }
  expect(top).toBeGreaterThan(p.count / 2);
  // horní plochy míří nahoru
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  let down = 0;
  for (let i = 0; i < n.count; i++) if (n.getY(i) < -0.5) down++;
  expect(down).toBe(0);
});

it('zábrana je dlouhá podél trati, sedí na zemi a zůstává levná', () => {
  for (const [detail, most] of [['fine', 450], ['plain', 40], ['far', 14]] as const) {
    const g = barrierGeometry(detail), b = box(g);
    expect(b.max.z - b.min.z).toBeGreaterThan(2.45);
    if (detail !== 'far') expect(b.max.x - b.min.x).toBeCloseTo(0.6, 2);
    expect(b.min.y).toBeGreaterThanOrEqual(0);
    expect(b.max.y).toBeCloseTo(1.12, 1);
    expect(tris(g)).toBeLessThanOrEqual(most);
  }
});

it('jednodušší tvar brány zůstává levný a stěny plachty míří ven', () => {
  const cost = (fine: boolean) => { const { metal, matte } = gateParts(flat, fine); return tris(metal) + tris(matte) + tris(clothGeometry(fine)); };
  expect(cost(false)).toBeLessThan(1000);
  expect(cost(true)).toBeLessThan(16_000);
  const g = clothGeometry(false), p = g.getAttribute('position'), n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) expect(Math.sign(n.getZ(i))).toBe(Math.sign(p.getZ(i)));
});

it('zábrana stojí na vykresleném povrchu: vozovka, chodník jen na své straně, pěší zóna a most', () => {
  const road = { cls: 'tertiary', half: 4, bridge: false };
  expect(footingLift({ ...road, dist: 3, walk: false })).toBeCloseTo(0.052);
  expect(footingLift({ ...road, dist: 4.8, walk: true })).toBeCloseTo(0.172);
  expect(footingLift({ ...road, dist: 4.8, walk: false })).toBe(0);
  expect(footingLift({ ...road, dist: 6.5, walk: true })).toBe(0);
  expect(footingLift({ ...road, cls: 'pedestrian', dist: 2, walk: false })).toBe(0.05);
  expect(footingLift({ ...road, dist: 4.8, walk: true, bridge: true })).toBe(0);
});

it('koberec se zvedne už před hranou pěšího pásu, dál od něj leží na zemi', () => {
  const lift = crossLift((x) => (Math.abs(x) <= 2 ? 0.05 : 0));
  expect([0, 2, 2.4, -2.4].map(lift)).toEqual([0.05, 0.05, 0.05, 0.05]);
  expect([3.4, -5, 7.9].map(lift)).toEqual([0, 0, 0]);
});

/** Maraton na skutečném grafu, bez kolizí a s jedinou dlaždicí, na které jde měnit zaparkovaná auta. */
async function flatMarathon() {
  const graph = new RoadGraph(readRoads()), pos = { x: 0, z: 0 };
  const tile = { key: '0', tx: 0, tz: 0, rect: { minX: 0, minZ: 0, maxX: 1, maxZ: 1 }, data: { roads: [], pois: [], areas: [], cars: undefined as Float32Array | undefined } };
  let id = 0;
  const a = {
    day: { y: 2026, m: 5, d: 3 }, hour: 8, ready: () => false,
    deps: { roadGraph: () => graph, setEventRoadClosures() {}, people: { add: () => ++id, remove() {}, setTransform() {}, setGait() {} } },
    ctx: {
      scene: new THREE.Scene(), player: { pos }, world: { tiles: { has: () => true }, tilesNear: () => [tile], onTileUnloaded: [] }, terrain: { heightAt: () => 0 },
      collision: { bridges: { deckAt: () => null }, groundAt: () => ({ y: 0, bridge: false }), inside: () => false, resolve: () => ({ hit: false }) },
    },
  };
  const m = new Marathon(a as unknown as Attractions, async () => route);
  m.positionAtKm(0);
  await Promise.resolve();
  m.positionAtKm(0);
  return { m, a, pos, tile };
}

it('odjezd zaparkovaných aut stojící bránu nepřesune, nová brána si místo najde znovu', async () => {
  const { m, tile } = await flatMarathon();
  const free = { ...m['gateCenter']().center };
  m['startFinish']!.obj = new THREE.Group();
  m['startFinish']!.dispose();
  tile.data.cars = new Float32Array([free.x, free.z, 0]);
  m['removeHazards'](tile.key);
  const moved = { ...m['gateCenter']().center };
  expect(Math.hypot(moved.x - free.x, moved.z - free.z)).toBeGreaterThan(5);
  tile.data.cars = undefined;
  m['removeHazards'](tile.key);
  expect(m['gateCenter']().center).toMatchObject({ x: moved.x, z: moved.z });
  m['startFinish']!.obj = new THREE.Group();
  m['startFinish']!.dispose();
  expect(m['gateCenter']().center).toMatchObject({ x: free.x, z: free.z });
});

it('startovní vlna ani doběh nevedou přes souvislou řadu zábran u brány', async () => {
  const { m, a, pos } = await flatMarathon(), length = m.routeLengthM / 1000;
  let nearest = Infinity, seen = 0;
  for (const [km, minutes] of [[0, [479.5, 481, 485, 490, 495]], [42.195, [606.8, 640, 750, 899]]] as const) for (const minute of minutes) {
    Object.assign(pos, m.positionAtKm(km));
    a.hour = minute / 60;
    m.update(0.1);
    // brána smí stát až 36 m po trati, když je start obsazený
    for (const shift of [0, 6, 12, 18, 24, 30, 36]) {
      const c = m.positionAtKm(shift / 1000 / length * 42.195)!, sin = Math.sin(c.h), cos = Math.cos(c.h);
      for (const r of m.runnerPositions) for (const side of [-FENCE.side, FENCE.side]) for (let i = -FENCE.each; i <= FENCE.each; i++) {
        nearest = Math.min(nearest, Math.hypot(r.x - c.x - cos * side - sin * i * FENCE.step, r.z - c.z + sin * side - cos * i * FENCE.step));
        seen++;
      }
    }
  }
  expect(seen).toBeGreaterThan(10_000);
  // blíž než 1,8 m od středu panelu by běžec zmizel
  expect(nearest).toBeGreaterThan(2.5);
}, 20_000);
