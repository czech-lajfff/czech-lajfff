import { expect, it } from 'vitest';
import { buildingStyle, buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { COVER } from '../../src/world/roofDetails';
import { FLAT_COVER } from '../../src/world/flatRoofs';
import type { IprRoof } from '../../src/world/iprRoof';

it('rozhodne pro celý trojúhelník podle normály LOD1, nikoli podle velikosti plochy', () => {
  const rec = { id: 1, h: 12, p: Float32Array.of(0, 0, 10, 0, 10, 8, 0, 8) };
  // Jednotkový sklon v řezu, různě dlouhá základna; 0,299999999 se v atributu zaokrouhlí nahoru.
  const plane = (y: number, length: number): IprRoof['far'][number] =>
    [[0, 10, 0], [0, 10, length], [y, 10 + Math.sqrt(1 - y * y), 0]];
  const far = [plane(.04, 8), plane(.29999, 8), plane(.299999999, 1), plane(.31, .1), plane(1, 8)];
  const iprRoof: IprRoof = { eave: 10, far, near: far, details: [], joins: [], farJoins: [], risers: [], farRisers: [], seamWidth: 0 };
  const info = { rec, base: 0, top: 12, iprRoof };
  const g = buildLodGeometry([{ b: rec, base: 0, tx: -2, tz: 3 }], undefined, true, new Map([[rec.id, info]]))!;
  const flags = [1, 1, 0, 0, 0];
  const walls = g.index.length - 3 * far.length;
  expect(walls).toBe(24);
  g.index.forEach((v, i) => {
    const flag = i < walls ? 0 : flags[Math.floor((i - walls) / 3)];
    expect([...g.extra.subarray(4 * v, 4 * v + 3)]).toEqual([-2, 3, flag]);
    const ny = g.normal[3 * v + 1];
    const snow = ny > 0.3 && ny < 0.999 ? -1 - (g.position[3 * v + 1] - iprRoof.eave) : 0;
    expect(g.extra[4 * v + 3]).toBe(Math.fround(snow));
  });
  const near = buildTileGeometry([info], () => false)!;
  const cover = COVER[buildingStyle(rec).covering];
  const marked = Array.from(near.index).filter(v => near.extra[4 * v + 2] === cover);
  // Vodorovná část má místo tašek hladký pás.
  const flat = Array.from(near.index).filter(v => near.extra[4 * v + 2] === FLAT_COVER.membrane);
  const points = (list: number[]) => list.flatMap(v => [...near.position.subarray(3 * v, 3 * v + 3)]);
  expect(points(marked)).toEqual(far.slice(0, 4).flat(2).map(Math.fround));
  expect(points(flat)).toEqual(far.slice(4).flat(2).map(Math.fround));
});
