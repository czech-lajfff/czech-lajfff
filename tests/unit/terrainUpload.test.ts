import { describe, expect, it } from 'vitest';
import { uploadRows } from '../../src/world/Terrain';

describe('uploadRows', () => {
  it('nejméně 16 řádků, nejvýš zbytek textury', () => {
    expect(uploadRows(2048, 0, 2048 * 4 * 256)).toBe(256);
    expect(uploadRows(2048, 0, 100)).toBe(16);
    // rozpočet podle rezervy snímku není násobek řádků: zbytek pod 16 řádků nesmí přetéct
    expect(uploadRows(2048, 2040, 2048 * 4 * 100)).toBe(8);
    expect(uploadRows(2048, 2040, 1)).toBe(8);
  });
  it('jednokanálová maska sdílí bajtový rozpočet s barvou', () => {
    const budget = 2048 * 4 * 256;
    expect(uploadRows(2048, 0, budget, 1)).toBe(1024);
    expect(uploadRows(2048, 2000, budget, 1)).toBe(48);
  });
  it('celá textura se nahraje bez přetečení i s nepravidelným rozpočtem', () => {
    let row = 0;
    for (let i = 0; row < 1024 && i < 1000; i++) {
      const n = uploadRows(1024, row, 1024 * 4 * 37 + 123);
      expect(row + n).toBeLessThanOrEqual(1024);
      row += n;
    }
    expect(row).toBe(1024);
  });
});
