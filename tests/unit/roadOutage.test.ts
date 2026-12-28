import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { surfaceHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

it('výřez i kolize čekají na vozovku vlastní dlaždice a při jejím odebrání se vrátí (#1653)', () => {
  const base = decodeBase(readFileSync('public/data/world/base.bin')), grid = decodeTerrain(readFileSync('public/data/terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const ready = new Set<string>(), x = -358, z = -739, cam = new Vector3(x, 20, z);
  const cut = surfaceHeight(grid, x, z), raw = surfaceHeight({ ...grid, cut: undefined }, x, z);
  expect(raw - cut).toBeGreaterThan(3);
  terrain.setRoadTiles(500, (key) => ready.has(key));
  const check = (mask: number, y: number) => {
    terrain.cutUnderRoads(cam, 300);
    expect(terrain['uniforms'].uCutFar.value).toBe(mask ? 300 : 0);
    expect(terrain['uniforms'].uRoadTiles.value.w).toBe(mask);
    expect(terrain.heightAt(x, z)).toBeCloseTo(y);
    expect(terrain.drawnHeightAt(x, z)).toBeCloseTo(y);
    expect(terrain.drawnAt(x, z, y)).toBeCloseTo(y);
  };
  check(0, raw);
  ready.add('-2,-2');
  check(8, raw);
  ready.add('-1,-2');
  check(24, cut);
  ready.clear();
  check(0, raw);
  // Posluchači dlaždice přihlášení před silnicemi si výšku berou dřív, než pásy převezme RoadMeshes:
  // dokud o dlaždici nevíme, že silnice chybějí, platí výška v zářezu, jinak by si ji zapamatovali o 3 m výš.
  const missing = new Set<string>();
  terrain.setRoadTiles(500, (key) => ready.has(key), (key) => missing.has(key));
  expect(terrain.heightAt(x, z)).toBeCloseTo(cut);
  missing.add('-1,-2');
  expect(terrain.heightAt(x, z)).toBeCloseTo(raw);
  expect(surfaceHeight(grid, x, z)).toBe(cut);
});
