// groundBeforeFit: výška pro domy u nájezdů se v mřížce ulic v zářezu počítá stejně jako bez posunutých uzlů.
import { describe, expect, it } from 'vitest';
import type { TerrainData } from '../../src/data/types';
import { groundBeforeFit } from '../../src/world/canal';
import { cutMask } from '../../src/world/streetCut';
import { levelStreetGround, type StreetLevels } from '../../src/world/streetLevels';

const N = 8;
const terrain = (ground: number): TerrainData => ({ x0: 0, z0: 0, cell: 10, nx: N, nz: N, heights: new Float32Array(N * N).fill(ground), waterLevelAsl: 0 } as unknown as TerrainData);
const mask = cutMask(Array.from({ length: 40 * 40 }, (_, k) => [k % 40, Math.floor(k / 40)]).flat())!;

describe('výška před nájezdy v zářezu ulice', () => {
  const node = 2 * N + 2;
  for (const [name, raise, was, fit, level] of [
    ['ulice zvedá na svou výšku', true, 10, 12, 11],
    ['ulice přitlačí upravený uzel', false, 10, 12, 11],
    ['upravený uzel byl pod ulicí', false, 10, 9, 11],
  ] as const) it(name, () => {
    const levels = { upper: [{ i: node, y: level, ground: level, raise }], lower: [], cut: mask } as unknown as StreetLevels;
    const plain = terrain(was), game = terrain(was);
    game.heights[node] = fit;
    levelStreetGround(plain, levels);
    levelStreetGround(game, levels);
    const before = groundBeforeFit(game, new Map([[node, was]]), levels), expected = groundBeforeFit(plain, null);
    for (const [x, z] of [[20, 20], [23, 21], [17, 26]]) expect(before(x, z)).toBeCloseTo(expected(x, z), 5);
    // v uzlu ulice je hra výš nebo níž jen tehdy, když ji nedrží pevná výška ulice
    expect(expected(20, 20)).toBeCloseTo(raise ? level : Math.min(was, level), 5);
  });
});
