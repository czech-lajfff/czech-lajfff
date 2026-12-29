import { describe, expect, it } from 'vitest';
import { TrackIndex } from '../../src/city/trackIndex';
import { GridIndex } from '../../src/city/spatial';

describe('TrackIndex', () => {
  it('vrací stejné úseky ve stejném pořadí jako obecný index, pokaždé jako tytéž objekty', () => {
    const bands = new TrackIndex(40), plain = new GridIndex<object>(40);
    for (let i = 0; i < 200; i++) {
      const s = { ax: i * 3.3 - 300, az: (i % 7) * 11.5, bx: i * 3.3 - 296, bz: (i % 7) * 11.5 + 0.25, r: 2.4 };
      bands.add('mhd', s, s.ax, s.az, s.bx, s.bz);
      plain.add('mhd', { ...s }, s.ax, s.az, s.bx, s.bz);
    }
    for (const dedupe of [true, false]) for (let x = -320; x < 380; x += 47.3) {
      expect(bands.query(x, 20, 30, [], dedupe)).toEqual(plain.query(x, 20, 30, [], dedupe));
    }
    expect(bands.query(0, 0, 50)[0]).toBe(bands.query(0, 0, 50)[0]);
  });
});
