import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildingStyle } from '../../src/world/buildingGeometry';
import { cladStyle, OFFICE_STYLE } from '../../src/world/facade';
import { plantTile } from '../../src/world/planting';
import { KIND } from '../../src/world/treeKinds';

const tile = decodeTile(readFileSync('public/data/world/t_-1_2.bin'));

it('použije kancelářský plášť na blok u Moráně v obou podrobnostech', () => {
  const overview = decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t => t.tx === -1 && t.tz === 2)!;
  for (const list of [tile.buildings, overview.buildings]) {
    const b = list.find(b => b.id === 31574112)!;
    const style = buildingStyle(b);
    expect(style.kind).toBe('office');
    expect(cladStyle(b, style.kind, style.roofShape, style.area)).toBe(OFFICE_STYLE);
    expect(style.facade).toBe('#889da8');
  }
});

it('vrba zůstává na mapovém místě a pevná řada u Moráně leží uvnitř parku', () => {
  const park = tile.areas.filter(a => a.id === 3366627);
  const height = () => 10, dry = () => false;
  const geo = plantTile(tile, 500, height, dry)!;
  const before = plantTile({ ...tile, areas: tile.areas.map(a => park.includes(a) ? { ...a, id: -1 } : a) }, 500, height, dry)!;
  const willow = tile.trees.findIndex((x, i) => i % 2 === 0 && Math.abs(x + 87.8) < .3 && Math.abs(tile.trees[i+1] - 1205.5) < .3) / 2;
  expect(willow).toBeGreaterThanOrEqual(0);
  expect(geo.infos[3*willow]).toBe(KIND.vrba);
  expect(geo.matrices[16*willow+12]).toBeCloseTo(-87.8);
  expect(geo.matrices[16*willow+14]).toBeCloseTo(1205.5);

  expect(geo.matrices.slice(0, 16*before.fixed)).toEqual(before.matrices.slice(0, 16*before.fixed));
  expect(geo.fixed - before.fixed).toBeGreaterThanOrEqual(6);
  expect(geo.fixed - before.fixed).toBeLessThanOrEqual(8);
  for (let i=before.fixed;i<geo.fixed;i++) {
    const [x, ,z] = geo.matrices.slice(16*i+12, 16*i+15);
    expect(park.some(a => pointInRing(x, z, a.p))).toBe(true);
    expect(geo.infos[3*i]).toBe(KIND.lipa);
  }
});
