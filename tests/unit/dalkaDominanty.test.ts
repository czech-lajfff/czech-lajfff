import { NIGHT_MODEL_PANE } from '../../src/world/shopRooms';
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { COVER } from '../../src/world/roofDetails';
import { VITUS_STONE } from '../../src/world/landmarkRules';
import { simplifyLodList, buildLodGeometry, buildWalkableRoofSupport, buildTileQuadrants, buildingStyle } from '../../src/world/buildingGeometry';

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
  expect(geo.detail).toBeUndefined();
  expect(tower).toMatchObject({ name: 'Strakova akademie', roof: 'dome', rc: 'copper', h: 32 });
});

it('tři báně Strakovy akademie mají i v přehledu stejný plášť bez oken a výšku podle OSM', () => {
  for (const [id, tz, height] of [[456174853, -2, 32], [754257849, -1, 23], [754257850, -2, 23]]) {
    const buf = readFileSync(`public/data/world/t_-2_${tz}.bin`);
    const rec = decodeTile(Uint8Array.from(buf).buffer).buildings.find(b => b.id === id)!;
    const info = { rec, base: 6, top: 6 + rec.h };
    const near = buildTileQuadrants([info], () => false, 0, 0)[0]!;
    const far = buildLodGeometry(simplifyLodList([{ b: rec, base: 6, tx: -2, tz }], 400))!;
    expect(near.position.slice(0, far.position.length)).toEqual(far.position);
    expect(near.color.slice(0, far.color.length)).toEqual(far.color);
    expect(near.extra.every((v, i) => i % 4 !== 2 || v === 0 || v === COVER.copper || v === NIGHT_MODEL_PANE)).toBe(true);
    expect(far.extra.every((v, i) => v === [-2, tz, 1, 0][i % 4])).toBe(true);
    const support = buildWalkableRoofSupport(info)!;
    expect(Math.max(...support.filter((_, i) => i % 3 === 1))).toBeCloseTo(height + 6);
    for (const points of [near.position, far.position]) {
      const levels = points.filter((_, i) => i % 3 === 1);
      expect(levels).toContain(height + 6);
      expect(Math.max(...levels)).toBeCloseTo(height + 6 + (id === 456174853 ? 1.4 : 0));
    }
  }
});

it('dvorní část Strakovy akademie má omítku a krytinu křídel i bez jména v přehledu', () => {
  const tile = (z: number) => decodeTile(Uint8Array.from(readFileSync(`public/data/world/t_-2_${z}.bin`)).buffer);
  const court = tile(-1).buildings.find(b => b.id === 480200018)!;
  const wing = tile(-2).buildings.find(b => b.id === 19797198)!;
  expect(court.name).toBe('Strakova akademie');
  const { facade, roof } = buildingStyle(wing);
  expect(buildingStyle({ ...court, name: undefined })).toMatchObject({ facade, roof, covering: 'slate' });
});
