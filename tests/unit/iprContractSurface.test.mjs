import { expect, it } from 'vitest';
import { contractSurface } from '../../tools/ipr-3d/contract-surface.mjs';

const face = (...points) => ({ kind: 1, points });
const apply = input => contractSurface(input, 1000, 100);

function step() {
  const a = [0, 4, 0], p = [0, 4.001, .997], q = [0, 4.002, 1], c = [-1, 5, 0];
  return [
    face(a, p, c), face(p, q, c), face(q, [0, 5, 2], c),
    face([0, 6, 1], [0, 5, 0], [1, 7, 0]),
  ];
}

it('sjednotí dělení na stupni, ponechá oba profily a nezmění zdroj', () => {
  const input = step();
  const expected = [face(input[0].points[0], input[1].points[1], input[0].points[2]), input[2], input[3]];
  expect(apply(input)).toEqual(expected);
  expect(apply([...input].reverse())).toEqual([...expected].reverse());
  expect(input).toEqual(step());
});

it('nepřijme záměnu výšek ani protějšek, který po kvantování změní pořadí', () => {
  const input = step();
  input[3].points[0][1] = 3;
  expect(() => apply(input)).toThrow();
  input[3].points[0][1] = 4.003;
  expect(() => apply(input)).toThrow(/stupně/);
});

it('nepřemostí otvor, zlom nebo třetí stranu', () => {
  const gap = step();
  gap[0].points[1][0] = -.003;
  expect(() => apply(gap)).toThrow();
  const ridge = step();
  ridge[0].points[1][1] += .2;
  expect(() => apply(ridge)).toThrow();
  const extra = step();
  expect(() => apply([...extra, extra[3]])).toThrow();
});

it('odmítne průnik i obrácený líc', () => {
  const inside = face([.1, 5, .1], [.2, 5, .1], [.1, 5, .5]);
  expect(() => apply([...step(), inside])).toThrow(/průnik/);
  const turned = step();
  turned[0].points.reverse();
  expect(() => apply(turned)).toThrow();
});
