import { describe, expect, it } from 'vitest';
import { decodeIprTile, type IprFace, type RoofPoint } from '../../src/data/ipr3dCodec.mjs';
// @ts-expect-error Offline modul bez deklarací
import { coverage, proposeRoof } from '../../tools/ipr-3d/roof-overlap.mjs';
// @ts-expect-error Offline modul bez deklarací
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });
const project = (faces: IprFace[]) => coverage(faces.map(f => f.points));
function packed(faces: IprFace[]) {
  const [tile] = encodeTiles([{ slot: 1, faces }]);
  return decodeIprTile(Uint8Array.from(tile.bytes).buffer, 0, 0).get(1)!;
}

function checkRepair(input: IprFace[]) {
  const original = structuredClone(input);
  // Kontrolní vstup: nezávislé zaokrouhlení. Nevyžadovat chybu od produkčního kodeku.
  const rounded = input.map(f => f.points.map(p => p.map(v => Math.round(v * 10) / 10)));
  const before = coverage(rounded);
  expect(project(input).overlap).toBeLessThan(.01);
  expect(before.overlap).toBeGreaterThan(.01);
  const fixed: IprFace[] = proposeRoof(input);
  expect(fixed).not.toBeNull();
  expect(input).toEqual(original);
  expect(proposeRoof(input)).toEqual(fixed);
  const decoded = packed(fixed);
  const vertices = decoded.flatMap(f => f.points);
  for (const p of rounded.flat()) expect(vertices).toContainEqual(p);
  const result = coverage(decoded.map(f => f.points), before.shape);
  expect(result.degenerate).toBe(0);
  expect(result.overlap + result.gap + result.outside).toBeLessThan(1e-10);
  return decoded;
}

describe('Průměty střech IPR', () => {
  const a: RoofPoint = [1, 6, 2.01], b: RoofPoint = [5, 6, 2.11];
  const c: RoofPoint = [3, 6, 2.0595], d: RoofPoint = [3, 6, 4], q: RoofPoint = [3, 3, 1];
  const low = ([x, , z]: RoofPoint): RoofPoint => [x, 3, z];
  const wedge = [face(a, b, c), face(b, a, d), face(low(a), low(c), q), face(low(c), low(b), q)];

  it('přepojí převrácený klín jen na prokázaném schodu', () => {
    expect(checkRepair(wedge)).toHaveLength(4);
    expect(proposeRoof(wedge.slice(0, 2))).toBeNull();
    const ridge: RoofPoint = [3, 7, c[2]];
    expect(proposeRoof([face(a, b, ridge), ...wedge.slice(1)])).toBeNull();
  });

  it('sjednotí dělení souběžných hran, ale ne výšky desek', () => {
    const p: RoofPoint = [2.2, 6, 2.04], r: RoofPoint = [3.8, 3, 2.08];
    const fixed = checkRepair([face(b, p, d), face(p, a, d), face(low(a), r, q), face(r, low(b), q)]);
    expect(fixed).toHaveLength(6);
    for (const y of [3, 6]) {
      const points = fixed.flatMap(f => f.points);
      expect(points).toContainEqual([2.2, y, 2]);
      expect(points).toContainEqual([3.8, y, 2.1]);
    }
  });

  it('otvor není mezera; souběžné okraje bez styku se nespojí', () => {
    const ring = (a: number, b: number) => [[a, a], [b, a], [b, b], [a, b], [a, a]];
    const rect = (x: number, z: number, u: number, v: number) => [
      face([x, 4, z], [u, 4, z], [x, 4, v]), face([u, 4, z], [u, 4, v], [x, 4, v]),
    ];
    const frame = [...rect(0, 0, 3, 1), ...rect(0, 2, 3, 3), ...rect(0, 1, 1, 2), ...rect(2, 1, 3, 2)];
    const ref = [[ring(0, 3), ring(1, 2)]];
    expect(coverage(frame.map(f => f.points), ref)).toMatchObject({ union: 8, overlap: 0, gap: 0, outside: 0 });
    expect(coverage([...frame, ...rect(1, 1, 2, 2)].map(f => f.points), ref).outside).toBe(1);
    expect(proposeRoof(frame)).toBeNull();
  });

  it('stejný součet jako obrys může skrýt mezeru i překryv v různých výškách', () => {
    const t = [[0, 3, 0], [1, 3, 0], [0, 3, 1]];
    const other = t.map(([x, , z]) => [x, 8, z]).reverse();
    const square = [[[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]];
    expect(coverage([t, other], square)).toMatchObject({ sum: 1, union: .5, gap: .5, overlap: .5 });
    expect(coverage([t, other, t]).overlap).toBe(1);
  });

  it('rozdělí pás i v průsečíku uvnitř obou hran', () => {
    const first = [[0, 3, 0], [4, 3, 0], [0, 3, 4]];
    const second = [[0, 6, 0], [4, 6, 0], [4, 6, 4]];
    expect(coverage([first, second])).toMatchObject({ sum: 16, union: 12, overlap: 4 });
  });

  it('zachová detaily a nepřepojí přes hranici dlaždice', () => {
    const detail: IprFace = { kind: 2, points: [a, b, low(a)] };
    expect(proposeRoof([detail, ...wedge])[0]).toEqual(detail);
    const across = wedge.map(f => ({ ...f, points: f.points.map(([x, y, z]) => [x - 3, y, z]) }));
    expect(proposeRoof(across)).toBeNull();
  });

  it('ohlásí nulový průmět a odmítne kolaps při kvantování', () => {
    expect(coverage([[a, low(a), a]])).toMatchObject({ degenerate: 1, union: 0, sum: 0 });
    expect(proposeRoof([...wedge, face(a, [1.01, 6, 2.02], d)])).toBeNull();
    expect(() => coverage([[a, b, [NaN, 1, 1]]])).toThrow();
  });
});
