import { describe, expect, it } from 'vitest';
import { roomPlan, windowLight } from '../../src/interiors/roomPlan';

describe('půdorys běžné provozovny', () => {
  it('pro stejné dveře vrací stejný nábytek, jiné semínko změní jeho polohu', () => {
    const make = (seed: number) => roomPlan('pub', seed, [18, 19]);
    expect(make(5)).toEqual(make(5));
    expect(make(5).tables).not.toEqual(make(7).tables);
  });
  it('hloubka domu rozhoduje o počtu řad; ulička, dveře a prostor u baru zůstanou volné', () => {
    for (let seed = 0; seed < 80; seed++) {
      const small = roomPlan('pub', seed, [7, 9]);
      const big = roomPlan('pub', seed, [50, 90]);
      expect(big.tables.length).toBeGreaterThan(small.tables.length);
      for (const { W,D,tables } of [small,big]) for (const { x,z } of tables) {
        expect(Math.abs(x)-1.1).toBeGreaterThan(1);
        expect(Math.abs(x)+1.1).toBeLessThan(W/2);
        expect(z+1).toBeLessThan(D/2-.6);
        expect(z-1).toBeGreaterThan(-D/2+3.5);
      }
    }
  });
  it('světla od okna ubývá při zatažení a v noci zhasíná', () => {
    expect(windowLight(23)).toBe(0);
    expect(windowLight(12,1)).toBeGreaterThan(0);
    expect(windowLight(12,1)).toBeLessThan(windowLight(12));
  });
});
