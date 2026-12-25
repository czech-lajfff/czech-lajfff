import { describe, expect, it } from 'vitest';
import { buildTileGeometry, facadeRoofHeight, seatParts, type PlacedBuilding } from '../../src/world/buildingGeometry';

const square = (r: number, x = 0, z = 0) => new Float32Array([x - r, z - r, x + r, z - r, x + r, z + r, x - r, z + r]);
const place = (rec: object, base = 100): PlacedBuilding => ({ rec, base, top: base + (rec as { h: number }).h } as PlacedBuilding);

describe('části nad jehlanovou střechou', () => {
  const tower = { id: 1, t: 'yes', h: 43, roof: 'pyramidal', p: square(4.5) };
  it('dosednou na krytinu i u okraje obrysu', () => {
    const under = place(tower), lantern = place({ id: 2, t: 'roof', h: 57, minH: 38.5, roof: 'pyramidal', p: square(3) });
    seatParts([under, lantern]);
    // roh nástavce leží ve dvou třetinách cesty od vrcholu k okapu
    const roof = under.top - facadeRoofHeight(under.rec) * (3 / 4.5);
    expect(roof).toBeLessThan(138.5);
    expect(lantern.seat).toBeCloseTo(roof - 0.1, 3);
    expect(under.seat).toBeUndefined();
  });
  it('část vedle věže, pod okapem nebo nad plochou střechou se nemění', () => {
    const beside = place({ id: 3, t: 'yes', h: 57, minH: 38.5, p: square(3, 40) }), low = place({ id: 4, t: 'yes', h: 57, minH: 20, p: square(3) });
    const above = place({ id: 5, t: 'yes', h: 57, minH: 38.5, p: square(3, 80) });
    seatParts([place(tower), beside, low, place({ id: 6, t: 'yes', h: 38.5, roof: 'flat', p: square(5, 80) }), above]);
    expect([beside.seat, low.seat, above.seat]).toEqual([undefined, undefined, undefined]);
  });
  it('špička vedená jako střecha je jehlan bez svislých stěn', () => {
    const heights = (t: string) => {
      const g = buildTileGeometry([place({ id: 2, t, h: 57, minH: 38.5, roof: 'pyramidal', p: square(3) }, 0)], () => false)!;
      return { flat: Array.from({ length: g.normal.length / 3 }, (_, i) => g.normal[i * 3 + 1]).filter((y) => y === 0).length,
        y: [...new Set(Array.from({ length: g.position.length / 3 }, (_, i) => g.position[i * 3 + 1]))].sort((a, b) => a - b) };
    };
    expect(heights('roof')).toEqual({ flat: 0, y: [38.5, 57] });
    expect(heights('yes').flat).toBeGreaterThan(0);
  });
});
