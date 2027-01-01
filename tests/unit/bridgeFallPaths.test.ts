import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walk, walker } from '../lib/bridgeWalk';

const read = (file: string) => readFileSync('public/data/' + file);
let collision: Collision;
beforeAll(() => {
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  collision = new Collision(terrain, new Bridges(base, terrain));
}, 30000);

for (const [tile, id, lo, hi] of [
  ['2_-2', 951133789, 28, 66.2942335461818],
  ['2_-2', 651713502, 30.5, 37.02000356419963],
  ['-1_-2', 25401429, 0, 12],
] as const) {
  it.each([-1, 1])(`Cesta ${id} bez pádu z desky, směr %i`, dir => {
    const { p } = decodeTile(read(`world/t_${tile}.bin`)).roads.find(r => r.id === id)!;
    const line = new Polyline(Array.from(p));
    const drops: number[] = [];
    const result = walk(walker(collision), { id, lo, hi, line, bridge: false }, dir, f => drops.push(f.drop));
    expect(drops).toEqual([]);
    // Tři dřívější uváznutí z bridge-walk-known.json. Nový restart ani
    // posun mimo původní místo nesmí zakrýt pád na dalším úseku.
    const known = id === 951133789 ? (dir < 0 ? [1106.35, -827.46] : [1105.91, -828.04])
      : id === 25401429 && dir > 0 ? [-401.49, -699.90] : undefined;
    if (known && result.events.length) {
      expect(result.events).toHaveLength(1);
      const event = result.events[0];
      expect(event.type).toBe('stuck');
      expect(Math.hypot(event.x - known[0], event.z - known[1])).toBeLessThan(0.05);
    } else expect(result.events).toEqual([]);
  });
}

it('Karlův most od přístupové cesty 1234073376 přes místo původního pádu bez restartu', () => {
  const { roads } = decodeTile(read('world/t_-2_0.bin'));
  const span = roads.find(r => r.id === 132415117)!.p;
  const approach = roads.find(r => r.id === 1234073376)!.p;
  const line = new Polyline([...span, ...approach.slice(2)]);
  const player = walker(collision);
  const drops: number[] = [];
  const result = walk(player, { id: 132415117, line, lo: 0, hi: line.length, bridge: true }, -1, f => drops.push(f.drop));
  expect(drops).toEqual([]);
  expect(result.events).toEqual([]);
  expect(player.pos.x).toBeLessThan(-990);
});

it.each([-1, 1])('Štvanice mezi tunelem 651713501 a cestou 651713502 bez restartu, směr %i', dir => {
  const { roads } = decodeTile(read('world/t_2_-2.bin'));
  const path = roads.find(r => r.id === 651713502)!.p;
  const tunnel = roads.find(r => r.id === 651713501)!.p;
  expect(path.slice(-2)).toEqual(tunnel.slice(-2));
  const line = new Polyline([...path, tunnel[0], tunnel[1]]);
  const drops: number[] = [];
  const result = walk(walker(collision), { id: 651713502, line, lo: 30.5, hi: line.length, bridge: false }, dir, f => drops.push(f.drop));
  expect(drops).toEqual([]);
  expect(result.events).toEqual([]);
});

for (const [site, tile, id, halfWidth, lo] of [
  ['Chotkovy sady', '-3_-2', 163367300, 1.25, 0],
  ['Barrandovský most', '-3_10', 1256320419, 1.1, 2],
] as const) {
  const edge = halfWidth - .3;
  for (const offset of [-edge, 0, edge]) {
    it.each([-1, 1])(`${site}: schody v odstupu ${offset.toFixed(2)} m od osy, směr %i`, dir => {
      const { p } = decodeTile(read(`world/t_${tile}.bin`)).roads.find(r => r.id === id)!;
      const dx = p[p.length - 2] - p[p.length - 4], dz = p[p.length - 1] - p[p.length - 3];
      const len = Math.hypot(dx, dz);
      const line = new Polyline(Array.from(p, (v, i) => v + offset * (i % 2 ? -dx : dz) / len));
      const drops: number[] = [];
      const result = walk(walker(collision), { id, lo, hi: line.length, line, bridge: false }, dir,
        fall => drops.push(fall.drop));
      expect(result.events).toEqual([]);
      expect(drops).toEqual([]);
    });
  }
}

it.each([-1, 1])('Pěší lávka 382543672 zůstává pod Radlickou, směr %i', dir => {
  const { p } = decodeTile(read('world/t_-7_7.bin')).roads.find(r => r.id === 382543672)!;
  const line = new Polyline(Array.from(p));
  const drops: number[] = [];
  const result = walk(walker(collision), { id: 382543672, lo: 0, hi: line.length, line, bridge: true }, dir,
    fall => drops.push(fall.drop));
  expect(result.events).toEqual([]);
  expect(drops).toEqual([]);
});

for (const [id, lo, hi] of [[23018139, 118, 157.5], [23018205, 12, 59], [23018115, 142.5, 188]] as const) {
  it.each([-1, 1])(`Cesta ${id} zůstává pod mostem Barikádníků, směr %i`, dir => {
    const { p } = decodeTile(read('world/t_3_-7.bin')).roads.find(r => r.id === id)!;
    const line = new Polyline(Array.from(p));
    const drops: number[] = [];
    const result = walk(walker(collision), { id, lo, hi, line, bridge: false }, dir,
      fall => drops.push(fall.drop));
    expect(result.events).toEqual([]);
    expect(drops).toEqual([]);
  });
}

it.each([-1, 1])('Pěšina 305916013 zůstává pod trojským nájezdem, směr %i', dir => {
  const { p } = decodeTile(read('world/t_2_-6.bin')).roads.find(r => r.id === 305916013)!;
  const line = new Polyline(Array.from(p));
  const drops: number[] = [];
  const result = walk(walker(collision), { id: 305916013, lo: 0, hi: line.length, line, bridge: false }, dir,
    fall => drops.push(fall.drop));
  expect(result.events).toEqual([]);
  expect(drops).toEqual([]);
});
