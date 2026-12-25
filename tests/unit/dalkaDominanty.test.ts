import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { VITUS_STONE } from '../../src/world/landmarkRules';
import { buildTileQuadrants, buildingStyle } from '../../src/world/buildingGeometry';

it('loď katedrály má i bez jména LOD stejný kámen jako věže, okolní pískovec ne', () => {
  const part = { id: 565398669, c: 'sand', h: 55, p: [0, 0, 5, 0, 5, 8, 0, 8] };
  expect(buildingStyle(part).facade).toBe(VITUS_STONE);
  expect(buildingStyle({ ...part, id: 1 }).facade).not.toBe(VITUS_STONE);
});

it('dominantou vpravo od osy kamery 07 je vyšší kopule Strakovy akademie', () => {
  const buf = readFileSync('public/data/world/t_-2_-2.bin');
  const tower = decodeTile(Uint8Array.from(buf).buffer).buildings.find(b => b.id === 456174853);
  const [x, z] = toLocal(50.093508, 14.412539), [tx, tz] = toLocal(50.088, 14.413);
  const p = tower!.p;
  let cx = 0, cz = 0;
  for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; }
  const dx = cx * 2 / p.length - x, dz = cz * 2 / p.length - z;
  expect(Math.hypot(dx, dz)).toBeCloseTo(170.5, 0);
  const right = Math.atan2(tx - x, tz - z) - Math.atan2(dx, dz);
  expect(right * 180 / Math.PI).toBeCloseTo(17, 0);
  const geo = buildTileQuadrants([{ rec: tower!, top: tower!.h, base: 0 }], () => false, 0, 0)[0]!;
  expect(geo.index.length - geo.detail!.start).toBe(20 * 3);
  expect(tower).toMatchObject({ name: 'Strakova akademie', roof: 'dome', rc: 'copper', h: 32 });
});
