import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { BoatWakes, WakeTrail } from '../../src/world/boatWake';
import { LIGHT_COLS, LIGHT_ROWS, stampReflection, riverFlow, waterAtlas } from '../../src/world/waterDetail';

it('staničení roste na sever, na východ u Štvanice i zpět na západ k Troji', () => {
  const values = [[-730, 1250], [-690, -220], [900, -920], [2710, -1970], [190, -2790]].map(([x, z]) => riverFlow(x, z)[0]);
  expect(values.every((s, i) => i === 0 || s > values[i - 1])).toBe(true);
});

it('nevynechá krajní mělčinu s mostovkou mimo levý horní vzorek bloku', () => {
  const mask = { labels: Uint8Array.of(0, 0, 0, 0, 0, 1), nx: 3, nz: 2, cell: 4,
    bbox: { minX: 100, minZ: 200 }, levels: Float32Array.of(0, 1) };
  const atlas = waterAtlas(mask, { floorAt: () => 1, deckAt: () => 9 });
  expect([atlas.x, atlas.z, atlas.width, atlas.height]).toEqual([108, 200, 1, 1]);
  expect([...atlas.data]).toEqual([252, 63]);
});

it('mělčinu vztahuje k hladině úseku a desku pod vodou nepočítá', () => {
  const mask = { labels: new Uint8Array(8).fill(1), nx: 4, nz: 2, cell: 4,
    bbox: { minX: 100, minZ: 200 }, levels: new Float32Array([0, -4]) };
  const atlas = waterAtlas(mask, { floorAt: x => x < 108 ? -4 : -7, deckAt: x => x < 108 ? 2 : -5 });
  expect([...atlas.data]).toEqual([252, 252, 0, 0]);
  expect([atlas.x, atlas.z, atlas.width, atlas.height]).toEqual([100, 200, 2, 1]);
  expect([...waterAtlas().data]).toEqual([0, 0]);
});

it('stopa opisuje zatáčku, za zádí se rozestoupí a po zastavení zanikne', () => {
  const trail = new WakeTrail(), boat = {};
  for (let i = 0; i <= 30; i++) trail.update(0.1, boat, 0, i * 0.5, 0, 5, 4);
  expect(trail.strength(1, 11)).toBeGreaterThan(0.9);
  expect(trail.strength(0, 30)).toBe(0);
  trail.update(0.1, boat, 1, 15, Math.PI/2, 5, 4);
  expect(trail.points[0].x).toBe(-3);
  expect(trail.points[1].x).toBe(0);
  trail.update(6, null, 0, 0, 0, 0, 0);
  expect(trail.strength(1, 11)).toBe(0);
});

it('vzorkování nezahazuje zbytek dílčího kroku', () => {
  const trail = new WakeTrail(), boat = {};
  for (let i = 0; i <= 146; i++) trail.update(0.041, boat, 0, i * 0.041, 0, 1, 0);
  expect(trail.points[1].y).toBeLessThan(5); // před pátým intervalem
  trail.update(0.041, boat, 0, 147 * 0.041, 0, 1, 0);
  expect(trail.points[1].y).toBeGreaterThan(5.9);
});

it('couvání otočí stopu, pomalá jízda ji zeslabí a výměna lodi nespojí dva břehy', () => {
  const trail = new WakeTrail();
  trail.update(0.1, {}, 0, 0, 0, -1, 2);
  expect(trail.points[0].y).toBe(2);
  expect(trail.strength(1, 2)).toBeCloseTo(0.4);
  trail.update(0.1, {}, 20, 0, 0, 4, 2);
  expect(trail.strength(1, 2)).toBe(0);
  expect(trail.strength(21, -2)).toBe(1);
});

it('kajak a raft nechávají jen slabou stopu, motorový člun plnou', () => {
  const peak = (kind: string, raft = false) => {
    const wakes = new BoatWakes(), boat = { kind, raft, spec: { water: true }, pos: { x: 0, z: 0 }, heading: 0, speed: 5.5 };
    for (let i = 0; i <= 30; i++) {
      boat.pos.z = i * 0.55;
      wakes.update(0.1, boat as unknown as Parameters<BoatWakes['update']>[1], [], new Vector3());
    }
    return Math.max(...[0.5, 1, 1.5, 2, 2.5].map((x) => wakes.player.strength(x, 10)));
  };
  expect(peak('boat')).toBeGreaterThan(0.6);
  expect(peak('kayak')).toBeGreaterThan(0.1);
  expect(peak('kayak')).toBeLessThan(0.25);
  expect(peak('kayak', true)).toBeGreaterThan(peak('kayak'));
  expect(peak('kayak', true)).toBeLessThan(0.45);
});

it('odraz míří ke zdroji přes šev azimutu, končí před ním a nemění kanál fasád', () => {
  const data = new Uint8Array(LIGHT_COLS * LIGHT_ROWS * 2);
  stampReflection(data, 100, 0, 10, 10, 2, 1, 0);
  const at = (col: number, r: number) => (Math.floor(Math.log2(1 + r) * LIGHT_ROWS / 11) * LIGHT_COLS + col) * 2;
  for (const col of [0, LIGHT_COLS - 1]) expect(data[at(col, 50)]).toBeGreaterThan(150);
  expect(data[at(0, 50) + 1]).toBe(0);
  expect(data[at(0, 140)]).toBe(0);
  expect(data[at(LIGHT_COLS / 4, 50)]).toBe(0);
});
