import { buildRoadTile } from '../../src/roads/roadGeometry';
import { inManesPath } from '../../src/world/manesPath';
import { MANES_FRAME } from '../../src/world/manesBridgeLayout';
import { FOOTWAY_LIFT } from '../../src/roads/surfaceLevels';
import { readFileSync } from 'node:fs';
import { Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { worldNear } from '../lib/worldNear';

const read = (file: string) => readFileSync('public/data/' + file);

it.each(['sever–jih', 'jih–sever'])('pod Mánesovým mostem projde těleso bez skoku a zbývá 2,2 m (%s)', direction => {
  const b = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, b);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, b.bbox, new RiverMask(b.water, readRiver(), b.bbox), 1);
  const br = new Bridges(worldNear(b, { minX: -710, minZ: -270, maxX: -690, maxZ: -240 }), terrain);
  const col = new Collision(terrain, br);
  const roads = decodeTile(read('world/t_-2_-1.bin')).roads;
  const path = (id: number) => Array.from(roads.find(r => r.id === id)!.p);
  // Ulice podél Klárova a oba nástupy mostovky zůstávají mimo zářez.
  const quay = path(27122510);
  for (let i = 0; i + 3 < quay.length; i += 2) {
    for (let k = 0; k <= 50; k++) {
      const x = quay[i] + (quay[i+2] - quay[i]) * k / 50;
      const z = quay[i+1] + (quay[i+3] - quay[i+1]) * k / 50;
      expect(inManesPath(x, z)).toBe(false);
    }
  }
  for (const s of [0, MANES_FRAME.length]) {
    const { x, z } = MANES_FRAME.at(s);
    expect(inManesPath(x, z)).toBe(false);
  }
  const pathStart = path(1150751902)[1];
  const line = [...path(1135711048).slice(-10,-2), ...path(1150751902), ...path(28701759).slice(2,8)];
  const p: number[] = [];
  if (direction === 'sever–jih') p.push(...line);
  else for (let i = line.length - 2; i >= 0; i -= 2) p.push(line[i], line[i + 1]);
  br.updateVisibility(new Vector3(-701, 2, -253));
  const ray = new Raycaster(), up = new Vector3(0, 1, 0);
  let min = Infinity, hits = 0, step = 0, blocked = 0;
  for (const off of [-0.85, 0, 0.85]) {
    let last = terrain.heightAt(p[0], p[1]);
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i+2] - p[i], dz = p[i+3] - p[i+1], length = Math.hypot(dx,dz), n = Math.ceil(4 * length);
      for (let j = 0; j <= n; j++) {
        const x = p[i] + dx*j/n + off*dz/length, z = p[i+1] + dz*j/n - off*dx/length;
        const g = col.groundAt(x, z, last);
        if (j || i) step = Math.max(step, Math.abs(g.y - last));
        last = g.y;
        if (g.bridge || g.water || col.resolve(x,z,0.3,last,1.8).hit) blocked++;
        if (Math.min(p[i + 1], p[i + 3]) !== pathStart) continue;
        ray.set(new Vector3(x, -10, z), up);
        const hit = ray.intersectObject(br.group, true)[0];
        if (hit) { hits++; min = Math.min(min, hit.point.y - last - FOOTWAY_LIFT); }
      }
    }
  }
  console.log({ min, hits, step, blocked });
  expect(hits).toBeGreaterThan(150);
  expect(min).toBeGreaterThanOrEqual(2.2);
  expect(blocked).toBe(0);
  expect(step).toBeLessThan(0.15);
});

const westCrossing = (() => {
  const b = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, b);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, b.bbox, new RiverMask(b.water, readRiver(), b.bbox), 1);
  const br = new Bridges(b, terrain), col = new Collision(terrain, br);
  const roads = decodeTile(read('world/t_-2_-1.bin')).roads;
  col.addTile('-2,-1', [], roads);
  return { col, roads };
})();

it('z Klárova na chodník 195740885 a zpět se dá přejít krokem 27 cm', () => {
  const { col, roads } = westCrossing;
  // Západní přístup 198611878 a chodník mostu 195740885 mají společný uzel.
  const west = roads.find(r => r.id === 198611878)!.p;
  const east = roads.find(r => r.id === 195740885)!.p;
  for (const dir of [-1, 1]) for (let phase = 0; phase < 27; phase++) {
    let y: number | undefined;
    for (let i = -20; i <= 20; i++) {
      const s = dir * (i * 0.27 + phase / 100);
      const dx = (s < 0 ? west[2] : east[east.length - 4]) - west[0];
      const dz = (s < 0 ? west[3] : east[east.length - 3]) - west[1];
      const t = Math.abs(s) / Math.hypot(dx, dz);
      const x = west[0] + dx * t, z = west[1] + dz * t;
      const next: number = col.groundAt(x, z, y).y;
      if (y !== undefined && next - y > 0.65) throw Error(`Schod u ${x}, ${z}: ${y} → ${next}`);
      y = next;
    }
  }
});

it('oba okraje cyklostezky v jižním ústí mají společné vrcholy', () => {
  const roads = decodeTile(read('world/t_-2_-1.bin')).roads.filter(r => r.id === 1150751902 || r.id === 28701759);
  const geo = buildRoadTile({
    rect: { minX: -1000, minZ: -500, maxX: -500, maxZ: 0 }, roads, rails: [], way: () => undefined,
    junctions: new Map(), crossings: [], stops: [], height: () => 0,
  });
  const ends = new Map<string, number>();
  for (const g of geo) if (g) {
    for (let i = 0; i < g.position.length; i += 3) {
      const x = g.position[i], z = g.position[i + 2];
      if (Math.hypot(x + 705.2, z + 243) > 1.3) continue;
      const key = [x, g.position[i + 1], z].join(',');
      ends.set(key, (ends.get(key) ?? 0) + 1);
    }
  }
  expect([...ends.values()]).toEqual([2, 2]);
});
