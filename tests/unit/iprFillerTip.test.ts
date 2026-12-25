import { describe, expect, it } from 'vitest';
import type { IprFace, RoofPoint } from '../../src/data/ipr3d';
import { fitIprRoof } from '../../src/world/iprRoof';

// A uvnitř obrysu, B na konci stupně. Chybějící pás doplní až triangulace.
const a: RoofPoint = [3.96875, 10, .0625], b: RoofPoint = [4, 11, 4], low: RoofPoint = [4, 10, 4];
const west: RoofPoint = [0, 10, 4];
const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });
const bottom = face(a, low, west), top = face([0, 11, 6], b, [0, 11, 4]);

function steps(faces: IprFace[], sign = 1) {
  const rec = { id: 1, h: 10, p: Float32Array.of(4 * sign, 0, 0, 4, 0, 6, 4.04 * sign, 4) };
  const roof = fitIprRoof(rec, faces.map(({ kind, points }) => ({
    kind, points: points.map(([x, y, z]) => [sign * x, y, z]) as IprFace['points'],
  })), 0)!;
  return [roof.risers, roof.farRisers];
}

describe('Vnitřní špička výplně mezi vodorovnými deskami', () => {
  for (const sign of [1, -1]) it('uzavře bok právě jednou směrem do nižší desky, zrcadlení ' + sign, () => {
    for (const sides of steps([bottom, top], sign)) {
      expect(sides).toHaveLength(2);
      const side = sides[1];
      expect(side.a).toEqual([a[0] * sign, 10, a[2]]);
      expect(side.b).toEqual([4 * sign, 11, 4]);
      expect([side.lowA, side.lowB]).toEqual([10, 10]);
      expect(side.nx * sign).toBeLessThan(-.99);
      expect(side.nz).toBeGreaterThan(0);
    }
  });

  it('neprodlouží šikmý stupeň ani šikmou desku s vodorovnou hranou', () => {
    for (const other of [face([0, 11, 6], b, [0, 11.5, 4]), face([0, 11.5, 6], b, [0, 11, 4])]) {
      for (const sides of steps([bottom, other])) expect(sides).toHaveLength(1);
    }
  });

  it('nepřekryje svislý detail ani duplicitní dolní hranu', () => {
    for (const extra of [face(a, low, b), bottom]) {
      for (const sides of steps([bottom, top, extra])) expect(sides).toHaveLength(1);
    }
  });

  it('nepropojí přes mezeru dva úseky jedné přímky', () => {
    const first = face(a, [3.9765625, 10, 1.046875], west);
    const last = face([3.984375, 10, 2.03125], low, west);
    for (const sides of steps([first, last, top])) expect(sides).toHaveLength(1);
  });

  it('nevytvoří bok při třetí výšce v konci stupně', () => {
    const extra = face([4, 10.1, 4], [3, 10.1, 4], [3, 10.1, 3.8]);
    for (const sides of steps([bottom, top, extra])) {
      expect(sides.some(s => s.a[0] === a[0] && s.a[2] === a[2])).toBe(false);
    }
  });

  it('odmítne i jediný dotyk třetí desky uvnitř hrany před sloučením rovin', () => {
    const touch = face([3.984375, 10, 2.03125], [2, 10, 3], [3, 10, 3]);
    for (const sides of steps([bottom, touch, top])) expect(sides).toHaveLength(1);
  });

  it('odmítne dělenou hranu i částečný překryv v jediném LOD', () => {
    const mid: RoofPoint = [3.984375, 10, 2.03125];
    const last = face(mid, low, west);
    for (const first of [face(a, mid, west), bottom]) {
      for (const sides of steps([first, last, top])) expect(sides).toHaveLength(1);
    }
  });
});
