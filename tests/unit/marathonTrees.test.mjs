import { expect, it } from 'vitest';
import { marathonTrees } from '../dev/lib/marathon-trees.mjs';

it('rozliší obě verze i parametry uvnitř adresy', () => {
  expect(marathonTrees(['vystup', '--trees=main=http://localhost:5175/,brana=http://localhost:5173/?a=b'])).toEqual([
    ['main', 'http://localhost:5175/'], ['brana', 'http://localhost:5173/?a=b'],
  ]);
});

it('nepřijme verzi bez adresy ani adresu bez názvu', () => {
  expect(marathonTrees([])).toEqual([]);
  for (const arg of ['main', 'main=', '=http://localhost:5175/']) {
    expect(() => marathonTrees(['--trees=' + arg])).toThrow('jméno=URL');
  }
});
