import { describe, expect, it } from 'vitest';
import { easeView, fitLabel, labelSpot, levelFor, MAX_LEVEL, MIN_LEVEL, miniView, overlaps, parentTile, placeLabel, placeTargetLabel, quietSpotChecks, tileMetres, tilesIn, type LabelBox, type MapView } from './mapGrid';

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
  it('výřez minimapy pokryjí dlaždice při běžné, větší, 200% i telefonní šířce', () => {
    const x = 28.94, z = 2.54, reach = 130;
    const view = miniView(x, z, reach);
    // šířka plátna mění jen měřítko; poloměr výřezu zůstává 130 m
    for (const size of [92, 116, 208, 261, 416]) {
      for (const dpr of [1, 2]) {
        const level = levelFor(size / 260 * dpr), tiles = tilesIn(view, level, world), m = tileMetres(level);
        for (let n = 0; n < 24; n++) {
          const ang = n / 24 * Math.PI * 2;
          const px = x + Math.cos(ang) * reach * .999, pz = z + Math.sin(ang) * reach * .999;
          expect(tiles.some(t => px >= t.i * m && px < (t.i + 1) * m && pz >= t.j * m && pz < (t.j + 1) * m), `${size} px, dpr ${dpr}`).toBe(true);
        }
        expect(tiles.some(t => x >= t.i * m && x < (t.i + 1) * m && z >= t.j * m && z < (t.j + 1) * m)).toBe(true);
      }
    }
  });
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
  it('popisek u kraje výřezu zůstane celý uvnitř', () => {
    const right = fitLabel(330, 40, 180, 360, 740)!;
    expect(right.box.x0).toBeGreaterThanOrEqual(0);
    expect(right.box.x1).toBeLessThanOrEqual(360);
    expect(right.tx + 180).toBeLessThanOrEqual(360);
    const left = fitLabel(20, 10, 80, 360, 740)!;
    expect(left.box.y0).toBeGreaterThanOrEqual(0);
    expect(left.box.y1).toBeLessThanOrEqual(740);
  });
  it('široký popisek nepřekryje značku a zůstane ve výřezu', () => {
    const at = fitLabel(180, 370, 200, 360, 740)!;
    expect(at.box.x0).toBeGreaterThanOrEqual(0);
    expect(at.box.x1).toBeLessThanOrEqual(360);
    expect(at.box.x0 < 188 && at.box.x1 > 172 && at.box.y0 < 378 && at.box.y1 > 362).toBe(false);
    const wide = fitLabel(180, 40, 360, 360, 740)!;
    expect(wide.box.x0).toBeGreaterThanOrEqual(0);
    expect(wide.box.x1).toBeLessThanOrEqual(360);
  });
});

const inside = (box: LabelBox, w: number, h: number) => box.x0 >= 0 && box.y0 >= 0 && box.x1 <= w && box.y1 <= h;
const freeExists = (w: number, h: number, boxW: number, boxH: number, taken: readonly LabelBox[]) => {
  for (let y0 = 3; y0 + boxH <= h - 3; y0 += 4) for (let x0 = 3; x0 + boxW <= w - 3; x0 += 4) {
    if (!overlaps(taken, { x0, y0, x1: x0 + boxW, y1: y0 + boxH })) return true;
  }
  return false;
};

it('popisek mise kolem služby zůstane ve výřezu a uhne, když je volné místo', () => {
  const textW = 42, boxH = 20, labelW = textW + 7;
  for (const view of [{ w: 360, h: 740 }, { w: 1280, h: 720 }]) {
    const anchors = [
      [view.w / 2, view.h / 2], [view.w / 2, 14], [view.w / 2, view.h - 14], [14, view.h / 2], [view.w - 14, view.h / 2],
      [14, 14], [view.w - 14, 14], [14, view.h - 14], [view.w - 14, view.h - 14],
    ] as const;
    for (const [sx, sy] of anchors) {
      const service: LabelBox = { x0: sx - 9, y0: sy - 9, x1: sx + 9 + 180, y1: sy + 9 };
      for (let dx = -40; dx <= 40; dx += 8) for (let dy = -40; dy <= 40; dy += 8) {
        const mx = sx + dx, my = sy + dy;
        if (mx < 12 || my < 12 || mx > view.w - 12 || my > view.h - 12) continue;
        const reserved = fitLabel(mx, my, textW, view.w, view.h, 8, 3, boxH)?.box;
        const own: LabelBox = reserved
          ? { x0: Math.min(mx - 11, reserved.x0), y0: Math.min(my - 11, reserved.y0), x1: Math.max(mx + 11, reserved.x1), y1: Math.max(my + 11, reserved.y1) }
          : { x0: mx - 11, y0: my - 11, x1: mx + 11, y1: my + 11 };
        const taken = [service, own];
        const at = placeTargetLabel(mx, my, textW, view.w, view.h, boxH, taken, [], own)!;
        expect(inside(at.box, view.w, view.h), `${view.w} ${sx},${sy} ${dx},${dy}`).toBe(true);
        if (freeExists(view.w, view.h, Math.min(labelW, view.w - 6), boxH, [service])) {
          expect(overlaps([service], at.box), `${view.w} ${sx},${sy} ${dx},${dy}`).toBe(false);
        }
      }
    }
  }
});

it('hledání popisku ve výřezu neprojde víc než 200 kandidátů', () => {
  const taken: LabelBox[] = [
    { x0: 191, y0: 4, x1: 391, y1: 24 },
    { x0: 191, y0: 34, x1: 391, y1: 54 },
  ];
  const own: LabelBox = { x0: 197, y0: 3, x1: 219, y1: 25 };
  const at = placeTargetLabel(208, 14, 42, 1280, 720, 20, [...taken, own], [], own)!;
  expect(quietSpotChecks).toBeGreaterThan(0);
  expect(quietSpotChecks).toBeLessThanOrEqual(200);
  expect(at.box.x0).toBeGreaterThanOrEqual(0);
  expect(at.box.y0).toBeGreaterThanOrEqual(0);
  expect(at.box.x1).toBeLessThanOrEqual(1280);
  expect(at.box.y1).toBeLessThanOrEqual(720);
  expect(overlaps(taken, at.box)).toBe(false);
});
