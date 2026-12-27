import { cladStyle, HALL_STYLE } from '../../src/world/facade';
import { upperWindows } from '../../src/world/iprStreetWindows';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';
import { buildingGrid, buildTileQuadrants, markFreeEdges, frontageRoadGap } from '../../src/world/buildingGeometry';

it('Václavské náměstí', () => {
  const read = part => Uint8Array.from(readFileSync('public/data/' + part + '/t_0_0.bin')).buffer;
  const { buildings, roads } = decodeTile(read('world'));
  const rec = buildings.find(b => b.id === 31776143);
  const roof = fitIprRoof(rec, decodeIprTile(read('ipr-3d'), 0, 0).get(2527), 11);
  const placed = buildings.map(rec => ({ rec, base: 11, top: 11 + rec.h }));
  const house = placed.find(h => h.rec === rec);
  house.iprRoof = roof;
  const grid = buildingGrid(placed);
  markFreeEdges(placed, grid);
  const draw = () => buildTileQuadrants([house], () => false, 250, 250)[3];
  const before = draw();
  const streets = roads.filter(r => r.name && !r.bridge && !r.tunnel && r.t !== 'service');
  house.streetFront = edge => Number.isFinite(frontageRoadGap(house, edge, streets, placed, grid.boxes, true));
  const after = draw();
  expect(after.index).toEqual(before.index);
  expect(after.position).toEqual(before.position);
  const changed = [];
  for (let i = 0; i < after.extra.length; i += 4) {
    if (after.extra[i + 2] === before.extra[i + 2]) continue;
    expect(before.extra[i + 2]).toBe(0);
    expect(after.extra[i + 2]).toBeGreaterThan(5);
    changed.push(after.position[i / 4 * 3]);
  }
  expect(changed.some(x => x < 298)).toBe(true);
  expect(changed.some(x => x > 301)).toBe(true);
});

it('neotevře štít, mezeru, nízkou atiku, světlík ani stěnu do dvora', () => {
  const front = { ax: 0, az: 0, bx: 10, bz: 0, nx: 0, nz: 1, eave: 10, style: 1, street: () => true };
  const part = (x, y, u, v) => ({ a: [x, y, 0], b: [u, v, 0], nx: 0, nz: 1, eave: 10 });
  const a = part(0, 14, 4, 14), b = part(4, 14, 10, 14);
  expect(upperWindows([a, b], [front]).size).toBe(2);
  expect(upperWindows([a, b], [{ ...front, street: () => false }]).size).toBe(0);
  expect(upperWindows([a], [front]).size).toBe(0);
  expect(upperWindows([part(0, 11, 10, 11)], [front]).size).toBe(0);
  expect(upperWindows([part(0, 14, 10, 10)], [front]).size).toBe(0);
  expect(upperWindows([{ ...a, fan: { top: [a.a, [4, 18, 0], b.b] } }], [front]).size).toBe(0);
});

it('u pasáže Rokoko ponechá běžná patra, jiné průmyslové budovy zůstanou halami', () => {
  const { buildings } = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_0_1.bin')).buffer);
  const rec = buildings.find(b => b.id === 27850909);
  expect(rec.t).toBe('industrial');
  expect(cladStyle(rec, 'hall', 'flat', 1000)).toBe(0);
  expect(cladStyle({ ...rec, id: 1 }, 'hall', 'flat', 1000)).toBe(HALL_STYLE);
});
