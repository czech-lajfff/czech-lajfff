import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { deckStartProblems, groundStartProblems, walk, walker, type DeckStart } from '../lib/bridgeWalk';
import { worldNear } from '../lib/worldNear';

// OSM, dlaždice, vzdálenosti po cestě v metrech a směr původní sondy.
const cases = [
  ['Barrandov', 1256320418, -3, 10, 4.5, 102.5, 1],
  ['Hlávkův most', 1342128681, 2, -3, 0, Infinity, -1],
  ['Mánesův most', 195740885, -2, -1, 0, Infinity, -1],
  ['Trojský most', 262281984, 2, -6, 0, 10, 1],
  ['Štvanická lávka', 1109599005, 3, -3, 0, Infinity, -1],
  ['cesta u x = 1164', 480943687, 2, -1, 0, 11.5, -1],
  ['cesta u x = 1168', 514804459, 2, -1, 6.5, 45.5, -1],
] as const;
const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, base);
levelStreetGround(grid);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);

it.each(cases)('%s – chodec projde bez skoku a uváznutí (%i)', (_, id, tx, tz, lo, end, dir) => {
  const tile = decodeTile(read('world/' + tileFile(tx, tz)));
  const road = tile.roads.find(r => r.id === id)!;
  const line = new Polyline(Array.from(road.p)), hi = Math.min(end, line.length);
  const local = worldNear(base, { minX: tx * 500, minZ: tz * 500, maxX: (tx + 1) * 500, maxZ: (tz + 1) * 500 });
  const collision = new Collision(terrain, new Bridges(local, terrain));
  collision.addTile(`${tx},${tz}`, [], tile.roads);
  const result = walk(walker(collision), { id, line, bridge: !!road.bridge, lo, hi }, dir);
  expect(result.steps).toBeGreaterThan(0);
  expect(result.events).toEqual([]);
});

it('výjimka pro start na mostovce, která nesedí na skutečný začátek, se ohlásí', () => {
  const line = new Polyline([0, 0, 0, 100]);
  const path = { id: 7, line, lo: 40, hi: 70 };
  const deck = () => 5;
  const forward: DeckStart = [7, 1, 0, 40, 5], back: DeckStart = [7, -1, 0, 70, 5];
  expect(deckStartProblems([path], deck, [forward, back])).toEqual([]);
  // posunutý lo i hi, pod novým začátkem je jiná deska
  expect(deckStartProblems([{ ...path, lo: 46 }], deck, [forward, back])).toEqual(['7:1: žádná trasa nezačíná na 0, 40']);
  expect(deckStartProblems([{ ...path, hi: 75 }], deck, [forward, back])).toEqual(['7:-1: žádná trasa nezačíná na 0, 70']);
  expect(deckStartProblems([{ ...path, lo: 46, hi: 75 }], deck, [forward, back]))
    .toEqual(['7:1: žádná trasa nezačíná na 0, 40', '7:-1: žádná trasa nezačíná na 0, 70']);
  expect(deckStartProblems([path], () => null, [forward])).toEqual(['7:1: na začátku není mostovka ve výšce 5']);
  expect(deckStartProblems([path], () => 7, [back])).toEqual(['7:-1: na začátku není mostovka ve výšce 5']);
});

it('start na mostovce bez mostovky skončí chybou', () => {
  const local = worldNear(base, { minX: 0, minZ: 0, maxX: 500, maxZ: 500 });
  const collision = new Collision(terrain, new Bridges(local, terrain));
  // poloha ověřeného startu 93480380, ale bez mostů v okolí
  const line = new Polyline([-555.7, 146.1, -555.7, 156.1]);
  expect(() => walk(walker(collision), { id: 93480380, line, bridge: false, lo: 0, hi: 10 }, 1)).toThrow('deckAt nevrátil desku');
});

it.each([['--compare', undefined], ['--falls', () => {}]] as const)('ověřený start %s: jen uvedený směr a jen na začátku', (_, report) => {
  const local = worldNear(base, { minX: -1000, minZ: 500, maxX: -500, maxZ: 1000 });
  const collision = new Collision(terrain, new Bridges(local, terrain));
  // 1353634449 má ověřený jen směr 1 od (-604,3; 673,8) na mostě Legií
  const x = -604.3, z = 673.8, deck = collision.bridges.deckAt(x, z)!;
  expect(deck).toBeCloseTo(6.03, 1);
  const hints = (dir: 1 | -1) => {
    const player = walker(collision), spawn = player.spawn.bind(player), got: (number | undefined)[] = [];
    player.spawn = ((px: number, pz: number, h: number, hint?: number) => { got.push(hint); spawn(px, pz, h, hint); }) as typeof player.spawn;
    // příčná stěna vynutí uváznutí a postavení uvnitř úseku
    collision.addSegs('test:zed', [{ ax: x - 10, az: z + 4 * dir, bx: x + 10, bz: z + 4 * dir, base: -100, top: 1000, topB: 1000, id: 0 }]);
    const line = new Polyline(dir === 1 ? [x, z, x, z + 10] : [x, z - 10, x, z]);
    walk(player, { id: 1353634449, line, bridge: false, lo: 0, hi: 10 }, dir, report);
    collision.addSegs('test:zed', []);
    return got;
  };
  const forward = hints(1);
  expect(forward.length).toBeGreaterThan(1);
  expect(forward[0]).toBe(deck);
  expect(forward.slice(1)).not.toContain(deck);
  expect(hints(-1)[0]).not.toBe(deck);
});

it('začátek na zemi, který nesedí na trasu nebo terén, se ohlásí', () => {
  const path = { id: 7, line: new Polyline([0, 0, 0, 100]), lo: 40, hi: 70 };
  const listed: DeckStart = [7, -1, 0, 70, 5];
  expect(groundStartProblems([path], () => 5, [listed])).toEqual([]);
  expect(groundStartProblems([{ ...path, hi: 75 }], () => 5, [listed])).toEqual(['7:-1: žádná trasa nezačíná na 0, 70']);
  expect(groundStartProblems([path], () => 7, [listed])).toEqual(['7:-1: na začátku není terén ve výšce 5']);
});

it.each([['--compare', undefined], ['--falls', () => {}]] as const)('začátek na zemi %s: jen uvedený směr a jen na začátku', (_, report) => {
  const local = worldNear(base, { minX: 3000, minZ: 4500, maxX: 4000, maxZ: 5000 });
  const collision = new Collision(terrain, new Bridges(local, terrain));
  // 168432754 má začátek na zemi jen ve směru -1 od (3576; 4691,2)
  const x = 3576, z = 4691.2, ground = terrain.heightAt(x, z);
  expect(ground).toBeCloseTo(51.32, 1);
  const hints = (dir: 1 | -1) => {
    const player = walker(collision), spawn = player.spawn.bind(player), got: (number | undefined)[] = [];
    player.spawn = ((px: number, pz: number, h: number, hint?: number) => { got.push(hint); spawn(px, pz, h, hint); }) as typeof player.spawn;
    // příčná stěna vynutí uváznutí a postavení uvnitř úseku
    collision.addSegs('test:zed', [{ ax: x - 10, az: z + 4 * dir, bx: x + 10, bz: z + 4 * dir, base: -100, top: 1000, topB: 1000, id: 0 }]);
    const line = new Polyline(dir === 1 ? [x, z, x, z + 10] : [x, z - 10, x, z]);
    walk(player, { id: 168432754, line, bridge: true, lo: 0, hi: 10 }, dir, report);
    collision.addSegs('test:zed', []);
    return got;
  };
  const back = hints(-1);
  expect(back.length).toBeGreaterThan(1);
  expect(back[0]).toBe(ground);
  expect(back.slice(1)).not.toContain(ground);
  expect(hints(1)[0]).not.toBe(ground);
});
