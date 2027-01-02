// Dávka mostů se po načtení zmenší; hrubší úrovně se pak musí vejít, jinak se celá nahraje na kartu podruhé.
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);

test('hrubší úrovně mostů se vejdou do zmenšené dávky', () => {
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const bridges = new Bridges(base, new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1));
  // druhé volání (další `Game.preload`) nesmí rezervu zdvojit
  const reserve = vi.spyOn(bridges.landmarkBatch, 'reserve');
  bridges.reserveCoarse();
  bridges.reserveCoarse();
  expect(reserve).toHaveBeenCalledTimes(1);
  bridges.landmarkBatch.trim();
  // `setGeometrySize` vymění celou geometrii dávky, proto se čte znovu přes `mesh`
  const { mesh } = bridges.landmarkBatch, position = mesh.geometry.attributes.position, index = mesh.geometry.index;
  bridges.buildCoarse(Number.MAX_SAFE_INTEGER);
  expect(mesh.geometry.attributes.position).toBe(position);
  expect(mesh.geometry.index).toBe(index);
}, 120_000);
