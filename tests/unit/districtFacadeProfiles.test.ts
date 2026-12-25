import { describe, expect, it } from 'vitest';
import type { BuildingRec } from '../../src/data/types';
import { packShopFront, planShopFront } from '../../src/world/shopFrontPlan';
import { buildLodGeometry, buildTileGeometry, buildingStyle } from '../../src/world/buildingGeometry';
import { districtBandProfile, districtHallRoofRise, isLetnaHistoricalFront } from '../../src/world/districtFacadeProfiles';
import { cladStyle, facadeStyle, HALL_STYLE } from '../../src/world/facade';
import { PROFILE_FLAG, modernFacadeProfile } from '../../src/world/modernFacadeProfile';

const rectangle = new Float32Array([0, 0, 41, 0, 41, 20, 0, 20]);
const hall: BuildingRec = { id: 24399965, p: rectangle, h: 11.8, t: 'warehouse' };
const slab: BuildingRec = { id: 49341163, p: rectangle, h: 27.4, t: 'residential', roof: 'flat' };

describe('místní typologie zástavby', () => {
  it('použije doložené římsy jen ve vybrané historické frontě', () => {
    const front = { id: 49323235, h: 24.1, t: 'residential' };
    expect(isLetnaHistoricalFront(front.id)).toBe(true);
    expect(isLetnaHistoricalFront(49323242)).toBe(false);
    expect(facadeStyle(front, 'hipped')).toBe(1);
    expect(facadeStyle(front, 'flat')).toBe(0);
  });

  it('rozliší deskový dům a zděnou halu, ostatní sklady ponechá na výchozím plášti', () => {
    expect(modernFacadeProfile(slab.id)).toBe(districtBandProfile(slab.id));
    expect(buildingStyle(slab)).toMatchObject({ kind: 'panel', roofShape: 'flat' });
    expect(districtBandProfile(hall.id)?.pierColor).toBeDefined();
    const other = { ...hall, id: 24399968 };
    const style = buildingStyle(other);
    expect(districtBandProfile(other.id)).toBeUndefined();
    expect(style.roofShape).toBe('flat');
    expect(cladStyle(other, style.kind, style.roofShape, style.area)).toBe(HALL_STYLE);
  });

  it('volí nízké sedlo jen při doloženém jednoduchém obrysu a bez značky střechy', () => {
    expect(districtHallRoofRise(hall)).toBe(3.2);
    expect(districtHallRoofRise({ ...hall, holes: [rectangle] })).toBe(0);
    expect(districtHallRoofRise({ ...hall, p: rectangle.slice(0, 6) })).toBe(0);
    expect(districtHallRoofRise({ ...hall, roof: 'flat' })).toBe(0);
    expect(buildingStyle({ ...hall, roof: 'flat' }).roofShape).toBe('flat');
  });

  it('dělí hlavní hmotu na čtyři stěny, dva štíty a dvě roviny v obou LOD', () => {
    const base = 7, top = base + hall.h;
    const near = buildTileGeometry([{ rec: hall, base, top, shopEdges: new Set([0]), shopPoints: new Map([[0, [20]]]) }], () => false)!;
    const lod = buildLodGeometry([{ b: hall, base, tx: 0, tz: 0 }], undefined, true)!;
    for (const geo of [near, lod]) {
      expect(geo.index.length / 3).toBe(14);
      const heights = Array.from(geo.position).filter((_, i) => i % 3 === 1);
      expect(Math.max(...heights)).toBeCloseTo(top);
      expect(heights.some(y => Math.abs(y - (top - 3.2)) < 0.001)).toBe(true);
    }
    const wallLengths = Array.from(near.extra).filter((_, i) => i % 4 === 2);
    expect(wallLengths).toContain(packShopFront(41, planShopFront(41, [20]))); // Parter s doloženou provozovnou ponechá výlohu.
    expect(wallLengths).toContain(4 * PROFILE_FLAG + 20);
  });
});
