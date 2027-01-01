import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { levelRecords, packRecords, spliceLevels, spliceWalls } from '../../tools/lib/splice-levels';
import { packLevels } from '../../src/world/streetLevels';

const data = JSON.parse(readFileSync('src/data/streetLevels.json', 'utf8')) as { upper: string; lower: string };
const node = (i: number, y: number) => ({ i, y, ground: y, raise: false });

describe('přepočet uličních výšek jen ve výřezu', () => {
  it('uložené uzly se po rozebrání a složení nezmění ani o bajt', () => {
    for (const text of [data.upper, data.lower]) expect(packRecords(levelRecords(text))).toBe(text);
  });
  it('uvnitř vezme nové uzly, venku ponechá staré', () => {
    const old = packLevels([node(1, 1), node(70000, 2), node(140000, 3)]), fresh = packLevels([node(1, 9), node(70000, 8), node(70001, 7)]);
    expect(spliceLevels(old, fresh, (i) => i >= 70000 && i < 100000)).toBe(packLevels([node(1, 1), node(70000, 8), node(70001, 7), node(140000, 3)]));
  });
  it('zídky nahradí podle klíče a seřadí po staničení', () => {
    expect(spliceWalls([13, 1, 5, 13, 2, 6], [13, 1, 50, 13, 3, 70], (k) => k !== '13,2')).toEqual([13, 1, 50, 13, 2, 6, 13, 3, 70]);
  });
});
