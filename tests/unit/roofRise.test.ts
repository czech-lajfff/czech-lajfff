// Okap z IPR (#1419): změřená výška střechy nahradí odhad z půdorysu v detailu i v blocích LOD.
import { expect, it } from 'vitest';
import type { BuildingRec } from '../../src/data/types';
import { buildingStyle, buildLodGeometry, buildTileGeometry, facadeRoofHeight, type PlacedBuilding } from '../../src/world/buildingGeometry';

const house = (over: Partial<BuildingRec> = {}): BuildingRec => ({ id: 61582767, t: 'house', h: 10, p: Float32Array.of(0, 0, 12, 0, 12, 9, 0, 9), ...over });
const heights = (position: ArrayLike<number>) => [...new Set(Array.from(position).filter((_, i) => i % 3 === 1).map(y => Math.round(y * 100) / 100))];

it('okap je hřeben minus změřená střecha; bez měření platí odhad', () => {
  expect(facadeRoofHeight(house({ rise: 3.9 }))).toBe(3.9);
  expect(facadeRoofHeight(house())).not.toBe(3.9);
  expect(facadeRoofHeight(house({ rise: 9 }))).toBe(6); // nejvýš 60 % výšky domu
});

it('detail i LOD mají okap ve stejné výšce', () => {
  const rec = house({ p: Float32Array.of(0, 0, 24, 0, 24, 12, 0, 12), rise: 3.9 });
  const near = buildTileGeometry([{ rec, base: 0, top: 10 } as PlacedBuilding], () => false)!;
  const far = buildLodGeometry([{ b: rec, base: 0, tx: 0, tz: 0 }], undefined, true)!;
  for (const g of [near, far]) expect(heights(g.position)).toEqual(expect.arrayContaining([6.1, 10]));
});

it('změřená plochá střecha je plochá, tvar z OSM má přednost, vysoký starý dům má střechu šikmou', () => {
  expect(facadeRoofHeight(house({ rise: 0 }))).toBe(0);
  expect(buildingStyle(house({ rise: 0 })).roofShape).toBe('flat');
  expect(buildingStyle(house({ rise: 0, roof: 'gabled' })).roofShape).toBe('gabled');
  const hotel = { t: 'hotel', h: 33, p: Float32Array.of(0, 0, 30, 0, 30, 20, 0, 20) };
  expect(buildingStyle(house(hotel)).roofShape).toBe('flat');
  expect(buildingStyle(house({ ...hotel, t: 'yes', rise: 5.4 })).roofShape).toBe('hipped');
});

it('změřený sklon od 2 m má přednost před odhadem ploché střechy z plochy a druhu domu', () => {
  const block = (over: Partial<BuildingRec>) => buildingStyle(house({ h: 15, p: Float32Array.of(0, 0, 90, 0, 90, 50, 0, 50), ...over }));
  const shop = (over: Partial<BuildingRec>) => buildingStyle(house({ t: 'commercial', h: 15, p: Float32Array.of(0, 0, 30, 0, 30, 20, 0, 20), ...over }));
  for (const st of [block({ t: 'yes' }), block({ t: 'yes', rise: 1.9 }), block({ t: 'yes', rise: 0 }), shop({}), shop({ rise: 1.9 }), shop({ roof: 'flat', rise: 4.2 })]) expect(st.roofShape).toBe('flat');
  expect(block({ t: 'yes', rise: 5.7 })).toMatchObject({ roofShape: 'hipped', covering: 'tile' });
  expect(shop({ rise: 4.2 })).toMatchObject({ roofShape: 'hipped', covering: 'tile' });
  expect(shop({ t: 'warehouse', rise: 4.4 })).toMatchObject({ kind: 'hall', roofShape: 'hipped', covering: 'metal' });
  // mimo střed je velký obchodní dům kancelář s rovnou fasádou; se změřenou šikmou střechou je starší
  const far = { p: Float32Array.of(3000, 0, 3030, 0, 3030, 20, 3000, 20) };
  expect(shop(far)).toMatchObject({ kind: 'office', roofShape: 'flat' });
  expect(shop({ ...far, rise: 5 })).toMatchObject({ kind: 'historic', roofShape: 'hipped' });
});
