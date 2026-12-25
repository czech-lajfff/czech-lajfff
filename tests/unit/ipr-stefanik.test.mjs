import { describe, expect, it } from 'vitest';
import { at, crossings, distance, hits, mainBridge, role } from '../../tools/ipr-3d/stefanik.mjs';

describe('Štefánikův most – zaměření, nikoliv náhrada profilu', () => {
  it('měří šikmou desku i podhled, nikoliv svislé stěny nebo prodloužené roviny', () => {
    const a = [0, 192, 0], b = [2, 194, 0], c = [0, 196, 2], d = [2, 198, 2];
    const faces = [[a, b, c], [c, d, b], [a, b, [0, 185, 0]], [[0, 190, 0], [0, 190, 2], [2, 190, 0]]];
    expect(hits(faces, 1, 1)).toEqual([190, 195]); // společná hrana
    expect(hits(faces, 1.5, 1.5)).toEqual([196.5]);
    expect(hits(faces, -1, 1)).toEqual([]);
  });

  it('nepovažuje uzávěr, patku ani stěnu za klenbu nebo vozovku', () => {
    expect([15504, 15524, 15530, 15538, 15540].map(role))
      .toEqual(['deck', 'soffit', 'closure', 'foot', 'side']);
    expect([15463, 15464, 15481, 15482].map(role)).toEqual(['side', 'soffit', 'soffit', 'deck']);
  });

  it('interpoluje kótu ve stanici i v protisměru a společný uzel vrátí jednou', () => {
    const line = [[20, 7, 194], [10, 5, 192], [0, 4, 192]];
    expect(crossings(line, 15)).toEqual([[15, 6, 193]]);
    expect(crossings(line, 10)).toEqual([[10, 5, 192]]);
    expect(crossings(line, 25)).toEqual([]);
  });

  it('měří k úsečce pilíře včetně zhlaví, ne k nekonečné přímce', () => {
    const wall = [[150, -10], [150, 10]];
    expect(distance({ s: 147, u: 3 }, wall)).toBe(3);
    expect(distance({ s: 147, u: -14 }, wall)).toBe(5);
  });

  it('čte desku a hladinu z herních dat na stejném místě jako prohlížeč', () => {
    const { bridges, terrain } = mainBridge();
    const p = at(143, 0);
    expect(terrain.isWater(...p)).toBe(true);
    expect(terrain.waterLevelAt(...p) + terrain.waterLevelAsl).toBeCloseTo(185.1);
    expect(bridges.deckAt(...p) + terrain.waterLevelAsl).toBeCloseTo(191.90);
    expect(bridges.deckAt(...at(143, 18))).toBeNull();
    expect(terrain.isWater(...at(-8, 0))).toBe(false);
  });
});
