import { describe, expect, it } from 'vitest';
import { DrawnStreet, type DrawnFaces } from '../../src/roads/drawnStreet';

const quad = (x0: number, x1: number, y: number): DrawnFaces => ({
  position: [x0, y, -20, x1, y, -20, x1, y, 20, x0, y, 20], index: [0, 1, 2, 0, 2, 3], minX: x0, maxX: x1, minZ: -20, maxZ: 20,
});

describe('výška nakreslené ulice', () => {
  it('vozovka, chodník a mimo silnici terén', () => {
    const s = new DrawnStreet(() => [quad(-3, 3, 10.05), quad(3, 5, 10.17)]);
    expect(s.at(0, 0, 10)).toBeCloseTo(10.05);
    expect(s.at(4, 1, 10)).toBeCloseTo(10.17);
    expect(s.at(9, 0, 10)).toBe(10);
  });
  it('most nad hlavou se nepočítá a plocha pod terénem taky ne', () => {
    const s = new DrawnStreet(() => [quad(-3, 3, 16), quad(-3, 3, 9.8)]);
    expect(s.at(0, 0, 10)).toBe(10);
  });
  it('po výměně dlaždice platí nová síť', () => {
    let y = 10.05;
    const s = new DrawnStreet(() => [quad(-3, 3, y)]);
    s.at(0, 0, 10); y = 10.2; s.clear();
    expect(s.at(0, 0, 10)).toBeCloseTo(10.2);
  });
});
