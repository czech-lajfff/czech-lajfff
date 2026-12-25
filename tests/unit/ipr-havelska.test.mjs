import { expect, it } from 'vitest';
import { checkFaces, checkHip } from '../../tools/ipr-3d/check-havelska.mjs';

const ring = [[0, 0], [1, 0], [1, 1], [0, 1]];
const roof = gap => [
  [[0, 1, 0], [0, 1, 1], [1, 1, 1]],
  [[1, 1, 1], [1, 1, 0], [0, 1 + gap, 0]],
];

it('odliší svislou spáru od souvislé střechy se stejným průmětem', () => {
  expect(checkHip(roof(0), ring)).toMatchObject({ pairs: 1, max: 0, perimeter: 4, gap: 0 });
  expect(() => checkHip(roof(.0654), ring)).toThrow('Svislá spára');
  expect(() => checkHip(roof(0).slice(1), ring)).toThrow('Neúplné párování');
});

it('čte líc trojúhelníku z indexů a slepou výplň ze všech vrcholů', () => {
  const mesh = {
    position: Float32Array.of(0, 2, 0, 1, 2, 0, 0, 3, 0),
    normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
    index: Uint16Array.of(0, 1, 2),
    extra: Float32Array.of(0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0),
  };
  expect(checkFaces(mesh, 2, true)).toMatchObject({ front: 1, back: 0 });
  mesh.index.reverse();
  expect(checkFaces(mesh, 2, true)).toMatchObject({ front: 0, back: 1 });
  mesh.extra[6] = 0;
  expect(() => checkFaces(mesh, 2, true)).toThrow('slepé výplně');
});
