import { describe, expect, it } from 'vitest';
import { easeView, labelSpot, levelFor, MAX_LEVEL, MIN_LEVEL, parentTile, placeLabel, tilesIn, type MapView } from './mapGrid';

const world = { minX: -6000, minZ: -5400, maxX: 6140, maxZ: 5990 };
describe('dlaždice mapy', () => {
  it('úroveň odpovídá měřítku a drží meze', () => {
    expect(levelFor(1)).toBe(0);
    expect(levelFor(.12)).toBe(3);
    expect(levelFor(100)).toBe(MIN_LEVEL);
    expect(levelFor(.001)).toBe(MAX_LEVEL);
  });
  it('pokryje výřez, nejdřív střed, a nejde mimo město', () => {
    const t = tilesIn({ minX: -600, minZ: -600, maxX: 600, maxZ: 600 }, 0, world);
    expect(t).toHaveLength(16);
    expect(Math.max(Math.abs(t[0].i + .5), Math.abs(t[0].j + .5))).toBeLessThan(1);
    expect(tilesIn({ minX: 9000, minZ: 0, maxX: 9900, maxZ: 900 }, 0, world)).toHaveLength(0);
  });
  it('rodič záporných dlaždic', () => expect(parentTile({ level: 0, i: -1, j: -3 })).toEqual({ level: 1, i: -1, j: -2 }));
});
describe('plynulé přiblížení', () => {
  it('dojede do cíle a bod pod kurzorem nehne', () => {
    const scale = (z: number) => z * .08, v: MapView = { x: 0, z: 0, zoom: 2 };
    const anchor = { atX: 100 / scale(2), atZ: -40 / scale(2), offX: 100, offY: -40 };
    const to = { x: anchor.atX - 100 / scale(8), z: anchor.atZ + 40 / scale(8), zoom: 8 };
    let steps = 0;
    while (easeView(v, to, anchor, scale, 1 / 60)) {
      expect((anchor.atX - v.x) * scale(v.zoom)).toBeCloseTo(100, 6);
      expect(++steps).toBeLessThan(80);
    }
    expect(v).toEqual(to);
  });
});
describe('popisky ulic', () => {
  it('sedí na rovném úseku a čtou se zleva doprava', () => {
    const s = labelSpot([400, 0, 0, 0], 100)!;
    expect(s).toMatchObject({ x: 200, z: 0 });
    expect(Math.abs(s.angle)).toBeCloseTo(0);
  });
  it('krátká nebo klikatá ulice popisek nedostane', () => {
    expect(labelSpot([0, 0, 50, 0], 100)).toBeNull();
    expect(labelSpot([0, 0, 50, 50, 0, 100, 50, 150], 180)).toBeNull();
  });
  it('popisky se nepřekrývají', () => {
    const taken = [{ x0: 0, y0: 0, x1: 10, y1: 10 }];
    expect(placeLabel(taken, { x0: 5, y0: 5, x1: 20, y1: 20 })).toBe(false);
    expect(placeLabel(taken, { x0: 11, y0: 0, x1: 20, y1: 10 })).toBe(true);
    expect(taken).toHaveLength(2);
  });
});
