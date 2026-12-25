import { describe, expect, it } from 'vitest';
import { lodPairs, roofFaces, RoofPair } from '../../tools/ipr-3d/bolzanova-fallback.mjs';

const mesh = (vertices = 3, indices = 3) => ({
  near: [{}], far: { position: new Float32Array(3 * vertices), index: new Uint16Array(indices) },
});
const base = [mesh(), mesh()], ipr = [mesh(6, 6), mesh(6, 6)];
function loaded() {
  const pair = new RoofPair({ vertices: 3, indices: 3 });
  base.forEach((g, i) => pair.world(i, g));
  return pair;
}

describe('Bolzanova – jedna výměna pro 1615 i 1679', () => {
  it('nikdy nenabídne jen jeden díl 1615 ani místo něj souseda', () => {
    expect(roofFaces([1], [], [3])).toEqual([null, [3]]);
    expect(roofFaces(undefined, [2], [3])).toEqual([null, [3]]);
    expect(roofFaces([1], [2], null)).toEqual([[1, 2], null]);
  });

  it.each([0, 1])('čeká jen doplněk, první je strana %i', first => {
    const pair = loaded(), other = 1 - first, gen = pair.generation;
    expect(pair.offer(gen, first, ipr[first])).toBe('přijato');
    expect(pair.offer(gen, first, mesh())).toBe('duplicitní');
    expect(pair.view()).toEqual(base);
    expect(pair.view(true)[first]).toBe(ipr[first]);
    expect(pair.offer(gen, other, ipr[other])).toBe('přijato');
    expect(pair.view()).toEqual(ipr);
    pair.reset();
    expect(pair.view()).toEqual(base);
    expect(pair.offer(gen, other, ipr[other])).toBe('zastaralé');
  });

  it.each([0, 1])('po vyložení %i stará odpověď nedoplní ani stále přítomného souseda', side => {
    const pair = loaded(), old = pair.generation, other = 1 - side;
    pair.offer(old, side, ipr[side]);
    pair.world(side, { far: base[side].far });
    expect(pair.view()[side].near).toBeUndefined();
    expect(pair.offer(pair.generation, side, ipr[side])).toBe('bez obrysu');
    pair.world(side, base[side]);
    expect(pair.offer(old, other, ipr[other])).toBe('zastaralé');
    pair.offer(pair.generation, other, ipr[other]);
    expect(pair.view()).toEqual(base);
    pair.offer(pair.generation, side, ipr[side]);
    expect(pair.view()).toEqual(ipr);
    pair.world(side, null);
    expect(pair.view()[side]).toBeNull();
    expect(pair.view()[other]).toBe(base[other]);
  });

  it('neprohlásí prázdné kvadranty za hotovou náhradu', () => {
    const pair = loaded();
    const empty = { near: [null, null, null, null], far: mesh().far };
    expect(pair.offer(pair.generation, 1, empty)).toBe('neúplné');
    pair.world(1, empty);
    expect(pair.offer(pair.generation, 1, ipr[1])).toBe('bez obrysu');
  });

  it.each([mesh(7, 6), mesh(6, 7), { near: [{}] }, { far: mesh().far }].map(g => [g]))(
    'nepřepne ani první dům při chybě druhého (%#)', bad => {
      const pair = loaded();
      pair.offer(pair.generation, 0, ipr[0]);
      expect(pair.offer(pair.generation, 1, bad)).toBe(bad.near && bad.far ? 'rezerva' : 'neúplné');
      expect(pair.view()).toEqual(base);
    });
});

describe('Společný rastr při prolnutí obou dlaždic', () => {
  it('souhlasí s maskou 4 × 4 ve všech 289 polohách', () => {
    for (let a = 0; a <= 16; a++) for (let b = 0; b <= 16; b++) {
      const counts = { '00': 0, '01': 0, '10': 0, '11': 0 };
      for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
        const rank = 4 * (2 * ((x ^ y) & 1) + (y & 1)) + 2 * ((x >> 1) ^ (y >> 1)) + (y >> 1);
        counts[Number(rank < a) + '' + Number(rank < b)]++;
      }
      expect(lodPairs(a, b)).toEqual(counts);
    }
  });

  it('nepřijímá kroky mimo rastr', () => {
    for (const n of [-1, 17, 0.1, NaN]) expect(() => lodPairs(n, 8)).toThrow(RangeError);
  });
});
