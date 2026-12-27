// Trolej u Štefánikova mostu ve skutečné hře: leží nad kreslenou ulicí a dělí se bez varování (#646, #1408).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { preparedTest } from '../lib/preparedTest';
import type { GameCtx } from '../../src/core/ctx';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { TramOverhead } from '../../src/transit/tramOverhead';
import { CONTACT_HEIGHT } from '../../src/transit/tramWireHeight';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { stefanikApproaches } from '../../src/world/stefanikApproaches';
import { stefanikSurfaceIds } from '../../src/world/stefanikRoadSurface';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import type { LoadedTile } from '../../src/world/WorldStream';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

type Wire = { a: [number, number, number]; b: [number, number, number] };
const read = (file: string) => readFileSync('public/data/' + file);
const world = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin')), ids = stefanikSurfaceIds(world);
fitStartTerrain(grid, world);
levelStreetGround(grid);
const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
const bridges = new Bridges({ ...world, bridges: world.bridges.filter((w) => ids.has(w.id)), bridgeRails: world.bridgeRails.filter((r) => ids.has(r.id)) }, terrain);
const collision = new Collision(terrain, bridges), roads = new RoadIndex(readRoads('public/data/roads.bin'));
const tiles = ([[0, -2], [1, -2]] as const).map(([tx, tz]) => ({ key: `${tx},${tz}`, tx, tz, data: decodeTile(read(`world/t_${tx}_${tz}.bin`)) }) as LoadedTile);
const raise = (t: LoadedTile) => collision.setRaisedRoads(t.key, raisedOf(roads.build(t.data, grid)), { minX: t.tx * 500, minZ: t.tz * 500, maxX: t.tx * 500 + 500, maxZ: t.tz * 500 + 500 });

// koleje, u kterých běh CI hlásil neověřené dělení
const IDS = [22897820, 30079447, 32548470, 416050990, 416050996, 1019203425, 1019203426, 9578182];
const inJunction = (x: number, z: number) => x >= 210 && x <= 550 && z >= -940 && z <= -830;

/** dlaždice se načtou ve zvoleném pořadí jako ve hře: nejdřív plochy ulic, pak trolej; před každou skončí krok */
function* loading(order: readonly LoadedTile[]) {
  const listeners: ((t: LoadedTile) => void)[] = [];
  const overhead = new TramOverhead({ terrain, collision, world: { onTileLoaded: listeners, onTileUnloaded: [], tilesNear: () => [], forEachTile: () => {} } } as unknown as GameCtx, stefanikApproaches(bridges.stefanik ? bridges : null));
  for (const t of tiles) collision.setRaisedRoads(t.key, null, { minX: 0, minZ: 0, maxX: 0, maxZ: 0 });
  for (const t of order) { yield; raise(t); for (const f of listeners) f(t); }
  return overhead['tiles'] as Map<string, Wire[]>;
}

function load(order: readonly LoadedTile[]) {
  const run = loading(order);
  for (;;) { const step = run.next(); if (step.done) return step.value; }
}

describe('trolej u Štefánikova mostu', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  let wires: Map<string, Wire[]>;
  beforeAll(() => { wires = load(tiles); });
  afterAll(() => warn.mockRestore());

  it('všech osm kolejí se rozdělí, žádná nezůstane neověřená', () => {
    expect(bridges.stefanik).toBeTruthy();
    const here = new Set(tiles.flatMap((t) => t.data.rails.filter((r) => r.t === 'tram' && !r.tunnel && !r.bridge && Array.from({ length: r.p.length / 2 }, (_, i) => inJunction(r.p[2 * i], r.p[2 * i + 1])).some(Boolean)).map((r) => r.id)));
    for (const id of IDS) expect(here.has(id), String(id)).toBe(true);
    expect(warn.mock.calls).toEqual([]);
  });

  it('drát visí 5,7 m nad kolejí na kreslené ulici, s odchylkou do 10 cm i mezi svými konci', () => {
    let n = 0, worst = 0, at = '', land = 0;
    for (const { a, b } of [...wires.values()].flat()) for (let i = 0; i <= 20; i++) {
      const f = i / 20, x = a[0] + (b[0] - a[0]) * f, z = a[2] + (b[2] - a[2]) * f;
      if (!inJunction(x, z)) continue;
      const wire = a[1] + (b[1] - a[1]) * f, off = Math.abs(wire - CONTACT_HEIGHT - (bridges.stefanikDeckAt(x, z) ?? collision.standAt(x, z)));
      n++;
      land = Math.max(land, wire - CONTACT_HEIGHT - terrain.heightAt(x, z));
      if (off > worst) { worst = off; at = `${x.toFixed(1)};${z.toFixed(1)}`; }
    }
    expect(n).toBeGreaterThan(2000);
    expect(land).toBeGreaterThan(4); // ulice tu opravdu stojí nad zemí
    expect(worst, at).toBeLessThan(0.1);
  });

  preparedTest('na švu dlaždic drží stejné konce v libovolném pořadí načtení', 3, function* () {
    const back = yield* loading([...tiles].reverse());
    yield;
    for (const t of tiles) expect(back.get(t.key)).toEqual(wires.get(t.key));
  });
});
