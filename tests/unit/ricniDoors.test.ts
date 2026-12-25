import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { footSegs } from '../../src/city/StreetFurniture';
import { FURN, FURN_FOOT } from '../../src/city/furnitureModels';
import { pointInRing } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';

const { buildings, pois, furn = new Float32Array() } = decodeTile(readFileSync('public/data/world/t_-2_1.bin'));
const house = buildings.find(b => b.id === 30092188)!;

// Izolace půdorysů bez výškových rozdílů. Skutečný terén a Places ověřuje ricni-doors.mjs.
function collision(id: number) {
  const rec = buildings.find(b => b.id === id)!;
  const terrain = { bbox: { minX: -1000, minZ: 500, maxX: -500, maxZ: 1000 }, heightAt: () => 0, water: { pool: () => 0 } };
  const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  c.addTile('-2,1', [{ rec, base: 0, top: rec.h }]);
  return c;
}

for (const { id, door, outside, distant, table } of [
  { id: 3475171592, door: [-965.63, 616.14], outside: [-964.18, 615.25], distant: 530531761, table: [-963.95, 616.04] },
  { id: 6797087086, door: [-975.44, 615.23], outside: [-976.42, 613.99], distant: 530531758, table: [-975.87, 613.61] },
]) {
  const [x, z] = outside;
  it(`Čp. 563: zvenku v dosahu POI ${id}, ale přímý návrat od původní značky protíná zeď`, () => {
    const matches = pois.filter(p => p.id === id);
    expect(matches).toHaveLength(1);
    expect(matches[0].k).toBe('restaurant');
    expect(pointInRing(matches[0].x, matches[0].z, house.p)).toBe(true);
    expect(pointInRing(door[0], door[1], house.p)).toBe(true);
    expect(buildings.some(b => pointInRing(x, z, b.p))).toBe(false);
    expect(Math.hypot(x - door[0], z - door[1])).toBeLessThan(2.2);
    const c = collision(house.id);
    expect(c.freeSpot(x, z, .35, 0)).toEqual({ x, z });
    // Kroky po 5 % úsečky jsou menší než poloměr hráče.
    const [dx, dz] = [(x - door[0]) / 20, (z - door[1]) / 20];
    let [px, pz] = door;
    for (let i = 0; i < 20; i++) ({ x: px, z: pz } = c.resolve(px + dx, pz + dz, .35, 0));
    expect(pointInRing(px, pz, house.p)).toBe(true);
  });

  it(`Čp. 563: stolky zakrývají kolmý přístup k POI ${id}, vedle zůstává místo`, () => {
    const c = collision(house.id);
    expect(c.resolve(table[0], table[1], .35, 0).hit).toBe(false);
    const garden = [];
    for (let i = 0; i < furn.length; i += 4) {
      const [fx, fz, kind, angle] = furn.subarray(i, i + 4);
      if (FURN[kind] !== 'cafe_table') continue;
      const [hx, hz, h] = FURN_FOOT.cafe_table;
      garden.push(...footSegs(fx, fz, angle, hx, hz, -.3, h));
    }
    c.addSegs('garden:-2,1', garden);
    expect(c.resolve(table[0], table[1], .35, 0).hit).toBe(true);
    expect(c.resolve(x, z, .35, 0).hit).toBe(false);
  });

  it(`Izolovaný dům ${distant} přes řeku: POI ${id} zůstává venku při obou dosazích`, () => {
    const c = collision(distant);
    expect(c.resolve(x, z, .35, 0).hit).toBe(false);
    expect(c.inside(x, z, .5, 500)).toBe(false);
    expect(c.inside(x, z, .5, 400)).toBe(false);
    expect(c.freeSpot(x, z, .35, 0)).toEqual({ x, z });
  });
}
