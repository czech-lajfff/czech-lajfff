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
import { walk, walker } from '../lib/bridgeWalk';
import { worldNear } from '../lib/worldNear';


const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, base);
levelStreetGround(grid);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(worldNear(base, { minX: 700, minZ: -1950, maxX: 1230, maxZ: -1800 }), terrain);
const collision = new Collision(terrain, bridges);
const roads = [1, 2].flatMap(tx => decodeTile(read('world/' + tileFile(tx, -4))).roads);

it.each([42152600, 135634480, 565455991, 1249638904, 1491285727, 1491285730, 1557321878, 1414235250])('pěšina %i projde v obou směrech', id => {
  const line = new Polyline(Array.from(roads.find(r => r.id === id)!.p));
  for (const dir of [-1, 1]) {
    const result = walk(walker(collision), { id, line, bridge: false, lo: 0, hi: line.length }, dir);
    expect(result.events).toEqual([]);
  }
});

it.each([42152600, 135634480, 565455991, 1249638904, 1491285727, 1491285730, 1557321878, 599447779])('pod deskou má cesta %i volnou výšku', id => {
  const line = new Polyline(Array.from(roads.find(r => r.id === id)!.p));
  let clearance = Infinity;
  for (let s = 0; s <= line.length; s += 0.1) {
    const [x, z] = line.sample(s);
    const ground = terrain.heightAt(x, z);
    const y = collision.soffitAt(x, z, ground);
    if (y !== undefined) clearance = Math.min(clearance, y - ground);
  }
  expect(Number.isFinite(clearance)).toBe(true);
  expect(clearance).toBeGreaterThan(id === 599447779 ? 4.2 : 2);
});

it('sloupy mezi kolejemi nezasahují do cest', () => {
  const paths = roads.filter(r => !r.bridge && !r.tunnel).map(r => ({ line: new Polyline(Array.from(r.p)), half: r.w / 2 }));
  // Vedle zpevněných cest chráníme i průjezdný profil tramvaje v oblouku.
  for (const tx of [1, 2]) {
    for (const r of decodeTile(read('world/' + tileFile(tx, -4))).rails) {
      if (r.t === 'tram') paths.push({ line: new Polyline(Array.from(r.p)), half: 1.75 });
    }
  }
  const piers = bridges.supportAudit.filter(p => p.bridge === 'Bubny');
  expect(piers).toHaveLength(24);
  for (const p of piers) for (const { line, half } of paths) {
    expect(line.project(p.x, p.z).d - half).toBeGreaterThan(Math.SQRT2 * p.halfWidth);
  }
});

it('mimo viadukt se chodec neprotlačí skrz nízkou desku', () => {
  const local = worldNear(base, { minX: 550, minZ: -2560, maxX: 590, maxZ: -2530 });
  const city = new Collision(terrain, new Bridges(local, terrain));
  const player = walker(city);
  const road = decodeTile(read('world/' + tileFile(1, -6))).roads.find(r => r.id === 922224298)!;
  const line = new Polyline(Array.from(road.p));
  const [x, z] = line.sample(21.5);
  player.spawn(x, z, 0, city.streetAt(x, z).y);
  for (let i = 0; i < 120; i++) {
    const [tx, tz] = line.sample(line.project(player.pos.x, player.pos.z).s + 0.5);
    player.update(0.05, Math.atan2(tx - player.pos.x, tz - player.pos.z));
  }
  expect(line.project(player.pos.x, player.pos.z).s).toBeCloseTo(30.8, 0);
});

it.each([1419167549, 1488042434, 1124808859, 1124808860])('kolej %i navazuje na násep bez schodu', id => {
  const way = base.bridgeRails.find(r => r.id === id)!;
  const line = new Polyline(Array.from(way.p));
  const start = id === 1488042434 || id === 1124808860;
  const [x, z, h] = line.sample(start ? 0 : line.length);
  const dx = Math.sin(h) * (start ? 0.05 : -0.05), dz = Math.cos(h) * (start ? 0.05 : -0.05);
  const track = bridges.deckAt(x + dx, z + dz, undefined, id);
  expect(track).not.toBeNull();
  expect(bridges.deckAt(x - dx, z - dz, undefined, id)).toBeNull();
  expect(Math.abs(track! - terrain.heightAt(x - dx, z - dz))).toBeLessThan(0.03);
});
