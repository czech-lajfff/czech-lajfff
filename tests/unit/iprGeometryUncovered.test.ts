// Nepokryté exporty geometrie IPR (tools/ipr-3d/geometry.mjs) na malých syntetických vstupech.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { inRing, footprintCenter, roadFootprint, overlap, asPolygon, multiArea } from '../../tools/ipr-3d/geometry.mjs';

const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
const rect = (x0: number, z0: number, x1: number, z1: number): number[][] =>
  [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

describe('geometry: inRing, footprintCenter, roadFootprint a overlap', () => {
  it('inRing rozhodne o bodě uvnitř a vně čtverce', () => {
    const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(inRing([5, 5], ring)).toBe(true);
    expect(inRing([0.1, 9.9], ring)).toBe(true);
    expect(inRing([-0.1, 5], ring)).toBe(false);
    expect(inRing([5, 10.1], ring)).toBe(false);
    expect(inRing([15, 5], ring)).toBe(false);
  });

  it('inRing správně vyhodnotí trojúhelník i vydutý roh', () => {
    const triangle = [[0, 0], [10, 0], [0, 10]];
    expect(inRing([2, 2], triangle)).toBe(true);
    expect(inRing([7, 7], triangle)).toBe(false);
    const concave = [[0, 0], [10, 0], [10, 10], [5, 5], [0, 10]];
    expect(inRing([5, 3], concave)).toBe(true);
    expect(inRing([5, 7], concave)).toBe(false);
    expect(inRing([0.5, 9], concave)).toBe(true);
    expect(inRing([2, 9], concave)).toBe(false);
  });

  it('footprintCenter vrátí střed obdélníku bez ohledu na směr ringu', () => {
    const mid = footprintCenter(asPolygon(sq));
    expect(mid[0]).toBeCloseTo(5, 8);
    expect(mid[1]).toBeCloseTo(5, 8);
    const reversed = [...sq].reverse();
    const rev = footprintCenter(asPolygon(reversed));
    expect(rev[0]).toBeCloseTo(5, 8);
    expect(rev[1]).toBeCloseTo(5, 8);
    const box = footprintCenter(asPolygon(rect(2, 4, 6, 8)));
    expect(box[0]).toBeCloseTo(4, 8);
    expect(box[1]).toBeCloseTo(6, 8);
  });

  it('footprintCenter odečte díru posunutou mimo střed obrysu', () => {
    const outer = [[0, 0], [20, 0], [20, 20], [0, 20]];
    const hole = [[2, 2], [6, 2], [6, 6], [2, 6]];
    const center = footprintCenter([[outer, hole]]);
    expect(center[0]).toBeCloseTo(10.25, 8);
    expect(center[1]).toBeCloseTo(10.25, 8);
  });

  it('roadFootprint přidá k šířce 4 m a přesahům prodlouží oba konce o 0,15 m', () => {
    const horizontal = roadFootprint([{ p: [0, 0, 10, 0], w: 6 }]);
    expect(multiArea(horizontal)).toBeCloseTo(10.3 * 10, 6);
    const center = footprintCenter(horizontal);
    expect(center[0]).toBeCloseTo(5, 6);
    expect(center[1]).toBeCloseTo(0, 6);

    const vertical = roadFootprint([{ p: [0, 0, 0, 10], w: 0 }]);
    expect(multiArea(vertical)).toBeCloseTo(10.3 * 4, 6);
    const vc = footprintCenter(vertical);
    expect(vc[0]).toBeCloseTo(0, 6);
    expect(vc[1]).toBeCloseTo(5, 6);
  });

  it('roadFootprint spojí zatáčku do jednoho půdorysu a přeskočí nulový úsek', () => {
    const bend = roadFootprint([{ p: [0, 0, 10, 0, 10, 10], w: 4 }]);
    const area = multiArea(bend);
    expect(area).toBeGreaterThan(10.3 * 8);
    expect(area).toBeLessThan(2 * 10.3 * 8);
    expect(footprintCenter(bend)[0]).toBeGreaterThan(0);
    expect(footprintCenter(bend)[1]).toBeGreaterThan(0);

    expect(roadFootprint([])).toEqual([]);
    expect(multiArea(roadFootprint([{ p: [0, 0, 0, 0], w: 6 }]))).toBe(0);
    expect(multiArea(roadFootprint([{ p: [0, 0, 10, 0, 10, 0], w: 6 }]))).toBeCloseTo(103, 6);
  });

  it('overlap spočítá IoU a odstup středů pro shodný, poloviční i vnořený půdorys', () => {
    const a = asPolygon(sq);
    const same = overlap(a, a);
    expect(same.iou).toBeCloseTo(1, 8);
    expect(same.offset).toBeCloseTo(0, 8);

    const half = overlap(asPolygon(rect(0, 0, 10, 10)), asPolygon(rect(5, 0, 15, 10)));
    expect(half.iou).toBeCloseTo(1 / 3, 8);
    expect(half.offset).toBeCloseTo(5, 8);

    const contained = overlap(asPolygon(rect(0, 0, 20, 20)), asPolygon(rect(5, 5, 15, 15)));
    expect(contained.iou).toBeCloseTo(0.25, 8);
    expect(contained.offset).toBeCloseTo(0, 8);
  });

  it('overlap vrátí nulové IoU s odstupem pro disjunktní plochy a null pro prázdný vstup', () => {
    const apart = overlap(asPolygon(rect(0, 0, 10, 10)), asPolygon(rect(30, 0, 40, 10)));
    expect(apart.iou).toBe(0);
    expect(apart.offset).toBeCloseTo(30, 8);

    expect(overlap([], asPolygon(sq))).toEqual({ iou: 0, offset: null });
    expect(overlap([], [])).toEqual({ iou: 0, offset: null });
  });
});
