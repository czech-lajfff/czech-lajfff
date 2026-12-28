// Revize 981 C: sonda hřebene čte indexované trojúhelníky, ne jen nejbližší vrchol.
import { BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { packLodPositions } from '../../src/world/Buildings';
import { makeHasRidge, RIDGE_TOLERANCE } from '../dev/lib/ipr-ridge.mjs';

// Sedlová střecha 20 m × 8 m s hřebenem ve výšce 30 m nad osou z = −805; před ní 4 prázdné vrcholy
// a jeden trojúhelník, jako by šlo o další geometrii v dávce s absolutními indexy.
const roof = () => {
  const p = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    1000, 26, -801, 1020, 26, -801, 1020, 30, -805, 1000, 30, -805,
    1000, 26, -809, 1020, 26, -809,
  ];
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(p), 3));
  g.setIndex([0, 1, 2, 4, 5, 6, 4, 6, 7, 7, 6, 9, 7, 9, 8]);
  return g;
};

describe('Sonda hřebene IPR', () => {
  const has = makeHasRidge(RIDGE_TOLERANCE), g = roof(), range = { indexStart: 3, indexCount: 12 };
  it('najde hřeben uprostřed dlouhé hrany bez blízkého vrcholu', () => {
    expect(has(g, range, [1010, 30, -805])).toBe(true);
    expect(has(g, null, [1010.05, 29.98, -805.03])).toBe(true);
  });
  it('odmítne bod nad krytinou, mimo střechu a mimo rozsah indexů', () => {
    expect(has(g, range, [1010, 30.1, -805])).toBe(false);
    expect(has(g, range, [1030, 30, -805])).toBe(false);
    expect(has(g, { indexStart: 0, indexCount: 3 }, [1010, 30, -805])).toBe(false);
  });
  it('v bloku LOD dekóduje pozice Int16 na metry', () => {
    const packed = packLodPositions(roof()), p = packed.getAttribute('position');
    expect(has.xyz(p, 6)).toEqual([1020, 30, -805]);
    expect(has(packed, range, [1010, 30, -805])).toBe(true);
    expect(has(packed, range, [1010, 30.1, -805])).toBe(false);
  });
});
