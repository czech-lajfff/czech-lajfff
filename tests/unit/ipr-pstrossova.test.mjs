import { expect, it } from 'vitest';
import { gaps } from '../../tools/ipr-3d/check-pstrossova.mjs';

const a = [0, 1, 0], b = [4, 2, 0], c = [4, 1, 0];
const slopes = [[a, b, [0, 1, -2]], [c, a, [0, 1, 2]]];

it('odliší chybějící klín, líc a rub podle pořadí indexů', () => {
  expect(gaps(slopes)).toMatchObject([{ length: 4, step: [0, 1], point: [2, 1.25, 0], both: [0, 0] }]);
  expect(gaps([...slopes, [a, c, b]])).toMatchObject([{ front: 1, back: 0, both: [1, 1] }]);
  expect(gaps([...slopes, [a, b, c]])).toMatchObject([{ front: 0, back: 1, both: [1, 1] }]);
});

it('nesčítá mezery opačného znaménka ani nezapočte spojitý svah', () => {
  expect(gaps([slopes[0], [b, a, [0, 1, 2]]])).toEqual([]);
  expect(gaps([slopes[0], [c, [0, 2, 0], [0, 1, 2]]])).toMatchObject([
    { length: 2, point: [1, 1.5, 0] }, { length: 2, point: [3, 1.5, 0] },
  ]);
});
