import { describe, expect, it } from 'vitest';
import { overlapProfile, profileHeight, sharedEdges, slope, steepStrips } from '../../tools/ipr-3d/bolzanova-profile.mjs';
import { asPolygon } from '../../tools/ipr-3d/geometry.mjs';

const left = [[0, 10, 0], [0, 12, 2], [-2, 8, 0]];
const right = [[0, 11, 2], [0, 11, 0], [2, 11, 0]];
const vertical = [[0, 11, 0], [0, 12, 0], [0, 12, 2]];

describe('Příčný řez deskami', () => {
  it('interpoluje uvnitř i na hraně nezávisle na vinutí', () => {
    expect(profileHeight([left], [-.5, 1])).toBeCloseTo(10.5);
    expect(profileHeight([[...left].reverse()], [-.5, 1])).toBeCloseTo(10.5);
    expect(profileHeight([left, right], [0, 1])).toBe(11);
  });

  it('neprodlouží rovinu přes spáru a nepoužije stěnu', () => {
    expect(profileHeight([left], [.0001, 1])).toBeNull();
    expect(profileHeight([vertical], [0, 1])).toBeNull();
    expect(profileHeight([], [0, 0])).toBeNull();
  });

  it('nevybere vyšší ani průměrnou kótu přes stupeň', () => {
    expect(profileHeight([left, right], [0, 0])).toBeNull();
    expect(profileHeight([right, left], [0, 0])).toBeNull();
  });

  it('na jediné společné hraně zachová obě kóty i změnu znaménka', () => {
    expect(sharedEdges([left], [right])).toEqual([[
      { xz: [0, 0], y: [10, 11], delta: 1 }, { xz: [0, 2], y: [12, 11], delta: -1 },
    ]]);
  });

  it('odmítne i blízkou rovnoběžku, jeden společný roh či částečný styk', () => {
    expect(sharedEdges([left], [right.map(([x, y, z]) => [x + 1e-6, y, z])])).toEqual([]);
    expect(sharedEdges([left], [[[1, 11, 2], right[1], right[2]]])).toEqual([]);
    expect(sharedEdges([left], [[[0, 11, 1], right[1], right[2]]])).toEqual([]);
  });

  it('nepáruje překryv ze stejné strany, svislici ani třetí nárok', () => {
    expect(sharedEdges([left], [[right[0], right[1], [-1, 11, 0]]])).toEqual([]);
    expect(sharedEdges([left], [vertical])).toEqual([]);
    expect(sharedEdges([left, left], [right])).toEqual([]);
    expect(sharedEdges([left, right], [])).toEqual([]);
  });
});

describe('Původ pásů krytiny', () => {
  const strip = [[0, 10, 0], [0, 10, 4], [.001, 12, 1]];
  it('oddělí úzkou výplň od stěny a běžné desky', () => {
    const coverage = asPolygon([[0, 0], [0, 4], [-1, 0]]);
    const found = steepStrips([left, strip, vertical], coverage);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ filler: true, foot: [0, 10, 1], peak: strip[2], width: .001 });
    expect(found[0].angle).toBeCloseTo(89.97135);
    expect(slope([...strip].reverse())).toBe(found[0].angle);
  });

  it('ani strmou plochu s částečnou oporou neprohlásí za čistou výplň', () => {
    const coverage = asPolygon([[.0008, 0], [1, 0], [1, 4], [.0008, 4]]);
    const [found] = steepStrips([strip], coverage);
    expect(found.shared).toBeGreaterThan(0);
    expect(found.filler).toBe(false);
  });
});

describe('Citlivost na přesah v půdorysu', () => {
  const wall = { from: [0, 0], to: [0, 1], towardB: [1, 0], offset: [0, -.07], length: 1, exact: false };

  it('měří změnu kóty na téže ploše ve směru normály', () => {
    const result = overlapProfile(wall, [left], 10);
    expect(result.unknown).toBe(0);
    expect(result.largest.s).toBe(1);
    expect(result.widest.delta).toBeCloseTo(-.07);
  });

  it('na cizí straně odmítne extrapolaci', () => {
    const result = overlapProfile(wall, [right], 10);
    expect(result.unknown).toBe(10);
    expect(result.widest.delta).toBeNull();
    expect(overlapProfile(wall, [], 10).largest).toBeNull();
  });

  it('odmítne mezeru, křížení i přesný styk', () => {
    expect(() => overlapProfile({ ...wall, offset: [0, .07] }, [left])).toThrow(/přesah/);
    expect(() => overlapProfile({ ...wall, offset: [-.05, .07] }, [left])).toThrow(/přesah/);
    expect(() => overlapProfile({ ...wall, exact: true }, [left])).toThrow(/přesah/);
    expect(() => overlapProfile(wall, [left], 0)).toThrow(/dělení/);
  });
});
