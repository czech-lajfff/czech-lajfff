import { describe, expect, it } from 'vitest';
import {
  gateCrossing, isTrojaSlalomSeason, slalomResult, type SlalomGate, type SlalomPoint,
} from '../../src/attractions/slalomLogic';

const gate: SlalomGate = { x: 0, z: 0, tx: 0, tz: 1, nx: 1, nz: 0, direction: 1, halfWidth: 0.6 };
const seg = (ax: number, az: number, bx: number, bz: number): [SlalomPoint, SlalomPoint] =>
  [{ x: ax, z: az }, { x: bx, z: bz }];

describe('slalomLogic brány', () => {
  it('sezóna od dubna do října včetně krajních měsíců, neceločíselné a NaN měsíce venku', () => {
    expect(isTrojaSlalomSeason(4)).toBe(true);
    expect(isTrojaSlalomSeason(10)).toBe(true);
    expect(isTrojaSlalomSeason(3)).toBe(false);
    expect(isTrojaSlalomSeason(11)).toBe(false);
    expect(isTrojaSlalomSeason(Number.NaN)).toBe(false);
    expect(isTrojaSlalomSeason(4.0)).toBe(true);
  });

  it('průjezd přesně na okraji brány (boční odchylka = halfWidth) je čistý, o chlup dál už minutí', () => {
    expect(gateCrossing(...seg(0.6, -1, 0.6, 1), gate)).toBe('clear');
    expect(gateCrossing(...seg(-0.6, -1, -0.6, 1), gate)).toBe('clear');
    expect(gateCrossing(...seg(0.61, -1, 0.61, 1), gate)).toBe('miss');
    expect(gateCrossing(...seg(-0.61, -1, -0.61, 1), gate)).toBe('miss');
  });

  it('brána v opačném směru chce jet proti proudu: proti proudu čistě, po proudu minutí', () => {
    const upstream: SlalomGate = { ...gate, direction: -1 };
    expect(gateCrossing(...seg(0, 1, 0, -1), upstream)).toBe('clear');
    expect(gateCrossing(...seg(0, -1, 0, 1), upstream)).toBe('miss');
  });

  it('začátek nebo konec přesně v rovině brány se jako průjezd nepočítá', () => {
    expect(gateCrossing(...seg(0, 0, 0, 1), gate)).toBeNull();
    expect(gateCrossing(...seg(0, -1, 0, 0), gate)).toBeNull();
    expect(gateCrossing(...seg(0, 0, 0, -1), gate)).toBeNull();
  });

  it('drobný pohyb přes rovinu pod prahem 1e-6 se nepočítá, větší ano', () => {
    expect(gateCrossing(...seg(0, -0.0000001, 0, 0.0000001), gate)).toBeNull();
    expect(gateCrossing(...seg(0, -0.001, 0, 0.001), gate)).toBe('clear');
  });

  it('šikmá brána měří boční odchylku kolmo na její tangens', () => {
    const diag: SlalomGate = {
      x: 0, z: 0, tx: Math.SQRT1_2, tz: Math.SQRT1_2, nx: -Math.SQRT1_2, nz: Math.SQRT1_2,
      direction: 1, halfWidth: 1,
    };
    const off = (d: number): [SlalomPoint, SlalomPoint] => {
      const nx = diag.nx * d, nz = diag.nz * d;
      return [
        { x: -diag.tx + nx, z: -diag.tz + nz },
        { x: diag.tx + nx, z: diag.tz + nz },
      ];
    };
    expect(gateCrossing(...off(0.5), diag)).toBe('clear');
    expect(gateCrossing(...off(1.5), diag)).toBe('miss');
  });

  it('slalomResult záporný čas i zápornou penalizaci počítá jako nulu zvlášť', () => {
    expect(slalomResult(100, -5)).toBe(100);
    expect(slalomResult(-5, 10)).toBe(10);
    expect(slalomResult(0, 0)).toBe(0);
    expect(slalomResult(63.4, 0)).toBeCloseTo(63.4, 12);
  });
});
